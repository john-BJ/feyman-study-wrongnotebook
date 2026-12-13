import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const server = path.join(root, 'build/server/dist')
const web = path.join(root, 'apps/web/dist')
const sourcePackage = path.join(root, 'apps/server')
const pkg = JSON.parse(fs.readFileSync(path.join(sourcePackage, 'package.json'), 'utf8'))
for (const file of [path.join(server, 'index.js'), path.join(web, 'index.html'), path.join(root, 'assets/bank/questions.json'), path.join(root, 'rdfz-runtime/server.cjs')]) {
  if (!fs.existsSync(file)) throw new Error(`缺少发布输入：${path.relative(root, file)}`)
}

// 仅收集已安装的精确依赖，不运行 deploy/install，不重新解析版本。
// 每个真实包占用独立槽位，保持 node_modules/<真实包名> 的物理布局。
// 依赖链接建在同槽位 node_modules 中，使原生库的相邻包 RPATH 仍有效。
const modules = path.join(server, 'node_modules')
fs.rmSync(modules, { recursive: true, force: true })
fs.mkdirSync(path.join(modules, 'packages'), { recursive: true })
const copied = new Map()
function resolveInstalled(from, name) {
  let directory = from
  for (;;) {
    const candidate = path.join(directory, 'node_modules', ...name.split('/'))
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate)
    const parent = path.dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}
function linkPackage(parent, name, target) {
  const link = path.join(parent, ...name.split('/'))
  fs.mkdirSync(path.dirname(link), { recursive: true })
  if (fs.existsSync(link)) {
    if (fs.realpathSync(link) !== fs.realpathSync(target)) throw new Error(`发布依赖冲突：${name}`)
    return
  }
  fs.symlinkSync(path.relative(path.dirname(link), target), link, 'dir')
}
function copyPackage(source) {
  source = fs.realpathSync(source)
  if (copied.has(source)) return copied.get(source)
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'))
  const slotModules = path.join(modules, 'packages', `p${copied.size}`, 'node_modules')
  const target = path.join(slotModules, ...manifest.name.split('/'))
  copied.set(source, target)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.cpSync(source, target, {
    recursive: true,
    dereference: true,
    filter: input => input === source || path.basename(input) !== 'node_modules',
  })
  copyDependencies(source, slotModules, manifest)
  return target
}
function copyDependencies(source, targetModules, manifest) {
  const optional = manifest.optionalDependencies || {}
  const peers = manifest.peerDependencies || {}
  const required = manifest.dependencies || {}
  const names = new Set([...Object.keys(required), ...Object.keys(optional), ...Object.keys(peers)])
  for (const name of names) {
    const installed = resolveInstalled(source, name)
    if (!installed) {
      if (Object.hasOwn(required, name) && !Object.hasOwn(optional, name)) {
        throw new Error(`已安装依赖不完整：${manifest.name || 'server'} -> ${name}`)
      }
      continue
    }
    linkPackage(targetModules, name, copyPackage(installed))
  }
}
copyDependencies(sourcePackage, modules, pkg)

fs.writeFileSync(path.join(server, 'package.json'), JSON.stringify({
  name: pkg.name,
  version: pkg.version,
  private: true,
  type: 'module',
  dependencies: pkg.dependencies,
}, null, 2) + '\n')
fs.mkdirSync(path.join(server, 'rdfz-runtime'), { recursive: true })
fs.copyFileSync(path.join(root, 'rdfz-runtime/server.cjs'), path.join(server, 'rdfz-runtime/server.cjs'))
fs.mkdirSync(path.join(server, 'assets/bank'), { recursive: true })
fs.copyFileSync(path.join(root, 'assets/bank/questions.json'), path.join(server, 'assets/bank/questions.json'))
fs.cpSync(path.join(root, 'apps/server/public/samples'), path.join(web, 'samples'), { recursive: true })
