/**
 * V0.9.10 端到端验收（puppeteer-core + 本机 Edge + 本地 preview-mock）：
 *   A. 单图多题：上传 1 张 → 范围确认 → 识别出 3 道题 → 顶部题号圆圈导航（点击跳转 + 高亮）→
 *      逐题确认（第 1、3 题确认并批改后才录入错题本；第 2 题选择题只出答案解析不写入台账）→ 台账核对。
 *   B. 多图上传：切换「多图上传」→ 一次选 2 张 → 逐张识别进度（BatchRecognizeView）→ 汇总 6 道题 →
 *      题号圆圈跳转 → 只确认其中 1 题（其余保持待确认）→ 已确认计数 1/4。
 *   C. 回归：单图单题解答题（默认 mock）→ 确认 → 批改 → 仍自动跳转 /grade/:id，不出现「返回题目列表」。
 *   D. 移动端（390px）多题页无横向溢出。
 *
 * 运行：node node_modules/tsx/dist/cli.mjs scripts/qa-multiupload.ts
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(here, '..')
const OUT = path.join(ROOT, 'shots')
fs.mkdirSync(OUT, { recursive: true })

const BROWSER =
  process.env.BROWSER_PATH ||
  [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((p) => fs.existsSync(p)) ||
  ''
if (!BROWSER) {
  console.error('未找到 Chrome/Edge，请用 BROWSER_PATH 指定')
  process.exit(1)
}

const IMG_A = process.env.QA_IMG_A || 'C:\\Users\\reacter\\Desktop\\错题本\\测试素材-v096\\整页测试图-s1带白边-1360x1240.png'
const IMG_B = process.env.QA_IMG_B || 'C:\\Users\\reacter\\Desktop\\微信图片_20261222190438_76_451.jpg'
const IMG_C = path.join(ROOT, 'apps/server/public/samples/s1-exp-compare.png')
for (const f of [IMG_A, IMG_B, IMG_C]) {
  if (!fs.existsSync(f)) {
    console.error(`缺少测试图片：${f}`)
    process.exit(1)
  }
}

const PORT_MULTI = 8795
const PORT_SINGLE = 8796
const BASE_MULTI = `http://127.0.0.1:${PORT_MULTI}`
const BASE_SINGLE = `http://127.0.0.1:${PORT_SINGLE}`
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type RGB = [number, number, number]
function parseRgb(s: string): RGB {
  const m = s.match(/[\d.]+/g) ?? []
  return [Number(m[0] ?? 0), Number(m[1] ?? 0), Number(m[2] ?? 0)]
}
function relLum(rgb: RGB): number {
  const c = rgb.map((v) => {
    const x = v / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
function contrastRatio(a: RGB, b: RGB): number {
  const la = relLum(a)
  const lb = relLum(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const passed: string[] = []
const failed: string[] = []
function check(cond: boolean, msg: string, detail?: unknown) {
  if (cond) {
    passed.push(msg)
    console.log(`  ✓ ${msg}`)
  } else {
    failed.push(msg)
    console.log(`  ✗ ${msg}${detail === undefined ? '' : ` → ${JSON.stringify(detail)}`}`)
  }
}

function startMock(port: number, env: Record<string, string>): ChildProcess {
  const child = spawn(process.execPath, [path.join(here, 'preview-mock.mjs')], {
    cwd: ROOT,
    env: { ...process.env, PREVIEW_PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stderr?.on('data', (d) => process.stderr.write(`[mock:${port}] ${d}`))
  return child
}
async function waitMock(base: string) {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${base}/api/health`)
      if (r.ok) return
    } catch {
      /* retry */
    }
    await wait(150)
  }
  throw new Error(`mock 未就绪：${base}`)
}

async function clickVisible(page: Page, text: string, scopeSel?: string): Promise<boolean> {
  return page.evaluate(
    (t, sel) => {
      const scope: ParentNode = sel ? document.querySelector(sel) ?? document : document
      const btns = Array.from(scope.querySelectorAll('button'))
      const target = (t ?? '').replace(/\s+/g, '')
      const el = btns.find((b) => {
        const r = b.getBoundingClientRect()
        const st = getComputedStyle(b)
        const txt = (b.textContent ?? '').replace(/\s+/g, '')
        return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && txt.includes(target)
      })
      if (!el) return false
      ;(el as HTMLElement).click()
      return true
    },
    text,
    scopeSel,
  )
}

async function waitText(page: Page, text: string, timeout = 20000, scopeSel?: string) {
  await page.waitForFunction(
    (t, sel) => {
      const root = (sel ? document.querySelector(sel) : document.body) as HTMLElement | null
      if (!root) return false
      return (root.innerText || '').replace(/\s+/g, '').includes(t.replace(/\s+/g, ''))
    },
    { timeout },
    text,
    scopeSel ?? '',
  )
}

async function cardInfo(page: Page, n: number) {
  return page.evaluate((no) => {
    const el = document.getElementById(`qcard-${no}`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { text: (el as HTMLElement).innerText, top: r.top, bottom: r.bottom }
  }, n)
}

async function navInfo(page: Page) {
  return page.evaluate(() => {
    const dots = Array.from(document.querySelectorAll('.qnav-dot')) as HTMLElement[]
    return {
      count: dots.length,
      active: dots.filter((d) => d.classList.contains('active')).map((d) => d.textContent?.trim()),
      done: dots.filter((d) => d.classList.contains('done')).map((d) => d.textContent?.trim()),
      labels: dots.map((d) => d.getAttribute('aria-label')),
      countText: document.querySelector('.qnav-count')?.textContent?.replace(/\s+/g, '') ?? '',
    }
  })
}

async function confirmCurrentQuestion(page: Page, expectBackToList = true) {
  // 确认页 → 二次确认 → 批改完成（批次题在批改台内联展示 GradeView）
  await waitText(page, '确认无误，进入批改')
  check(await clickVisible(page, '确认无误，进入批改'), '确认页点击「确认无误，进入批改」')
  await waitText(page, '确认提交，开始批改')
  check(await clickVisible(page, '确认提交，开始批改'), '二次确认点击「确认提交，开始批改」')
  if (!expectBackToList) return
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('button')).some(
        (b) => b.getBoundingClientRect().width > 0 && (b.textContent ?? '').replace(/\s+/g, '').includes('返回题目列表'),
      ),
    { timeout: 20000 },
  )
}

async function measureOverflow(page: Page, label: string) {
  const m = await page.evaluate(() => ({
    inner: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  check(m.scrollWidth <= m.inner + 1, `${label}：无横向溢出（${m.inner}px，scrollWidth=${m.scrollWidth}）`, m)
}

/**
 * 启动本机 Edge/Chrome 无头实例（手动带远程调试端口），再用 puppeteer.connect 接管。
 * 说明：Edge 159 下 puppeteer.launch 的自动握手不再稳定，改用 connect(browserURL) 更稳。
 */
async function launchBrowser(port: number) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-multiupload-'))
  const child = spawn(
    BROWSER,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-sandbox',
      '--hide-scrollbars',
      '--disable-extensions',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${prof}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  let ready = false
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (r.ok) {
        ready = true
        break
      }
    } catch {
      /* retry */
    }
    await wait(150)
  }
  if (!ready) throw new Error('Edge/Chrome 远程调试端口未就绪')
  const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1 } })
  const close = async () => {
    try {
      await browser.disconnect()
    } catch {
      /* ignore */
    }
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      else child.kill('SIGKILL')
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(prof, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
  return { browser, close }
}

async function main() {
  const mockMulti = startMock(PORT_MULTI, { PREVIEW_PLAN: '3,2,4,3', PREVIEW_TASK_POLLS: '1' })
  const mockSingle = startMock(PORT_SINGLE, {})
  await waitMock(BASE_MULTI)
  await waitMock(BASE_SINGLE)

  const { browser, close: closeBrowser } = await launchBrowser(9335)

  const pageErrors: string[] = []
  const newPage = async (w = 1280, h = 900, mobile = false) => {
    const p = await browser.newPage()
    await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile })
    p.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`))
    p.on('console', (msg) => {
      if (msg.type() === 'error') pageErrors.push(`console: ${msg.text()}`)
    })
    return p
  }
  const counter = (p: Page) => {
    const c = { confirm: 0, grade: 0 }
    p.on('request', (req) => {
      if (req.method() !== 'POST') return
      const u = req.url()
      if (u.endsWith('/api/solutions/confirm')) c.confirm += 1
      if (u.endsWith('/api/grade')) c.grade += 1
    })
    return c
  }

  /* ---------------- A. 单图多题：题号圆圈导航 + 逐题确认 ---------------- */
  console.log('\n[A] 单图多题：上传 1 张 → 识别出 3 道题 → 题号跳转 → 逐题确认')
  {
    const page = await newPage()
    const c = counter(page)
    await page.goto(BASE_MULTI, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForSelector('.upload-mode-btn', { timeout: 15000 })
    const modeActive = await page.evaluate(() => document.querySelector('.upload-mode-btn.active')?.textContent?.replace(/\s+/g, '') ?? '')
    check(modeActive.includes('单图上传'), '默认是「单图上传」模式', modeActive)

    // 单图模式：3 个 file input 依次为 拍照 / 相册 / 多选（多选 hidden，单图流程用相册 input）
    const inputs = await page.$$('input[type=file]')
    check(inputs.length === 3, '上传页存在 单图相册 / 拍照 / 多图多选 三个文件入口', inputs.length)
    await inputs[1].uploadFile(IMG_A)

    // 单图模式保持原流程：先框选确认题目范围
    await waitText(page, '确认范围并开始识别')
    check(true, '单图模式先进入题目范围确认步骤（确认范围并开始识别）')
    check(await clickVisible(page, '确认范围并开始识别'), '点击「确认范围并开始识别」')
    await page.waitForSelector('.qnav', { timeout: 25000 })

    const nav = await navInfo(page)
    check(nav.count === 3, '顶部题号圆圈导航出现 3 个圆圈', nav)
    const cards = await page.evaluate(() => document.querySelectorAll('.qcard').length)
    check(cards === 3, '页面逐题展示 3 张题目卡片', cards)
    const c1 = await cardInfo(page, 1)
    const c2 = await cardInfo(page, 2)
    const c3 = await cardInfo(page, 3)
    check(Boolean(c1?.text.includes('待确认') && c1.text.includes('确认这道题')), '第 1 题初始为「待确认」，需点「确认这道题」')
    check(Boolean(c2?.text.includes('不写入错题本') && c2.text.includes('直接出答案解析')), '第 2 题（选择题）标注直接出答案解析、不写入错题本', c2?.text.slice(0, 120))
    check(Boolean(c3?.text.includes('待确认')), '第 3 题初始为「待确认」')
    await waitText(page, '选 C', 15000, '#qcard-2')
    check(true, '第 2 题自动生成答案与解析（选 C）')
    check(c.confirm === 0 && c.grade === 0, '未点确认前没有任何确认/批改请求（未确认不录入）', c)

    await page.screenshot({ path: path.join(OUT, 'v0910-A1-single-multi-nav.png'), fullPage: true })

    // 题号圆圈跳转：点 3 → 高亮 3 且卡片 3 滚到视口上部
    check(await clickVisible(page, '3', '.qnav-dots'), '点击题号圆圈 3')
    await wait(700)
    const afterJump = await navInfo(page)
    const c3b = await cardInfo(page, 3)
    check(afterJump.active.includes('3'), '题号 3 圆圈高亮（active）', afterJump.active)
    check(Boolean(c3b && c3b.top >= 20 && c3b.top < 420), '第 3 题卡片已滚动定位到视口上部', c3b?.top)

    // 逐题确认：第 1 题
    check(await clickVisible(page, '确认这道题', '#qcard-1'), '第 1 题点击「确认这道题 →」')
    await waitText(page, '第 1 题 / 共 3 题')
    check(true, '确认页显示「第 1 题 / 共 3 题」')
    check((await page.evaluate(() => document.body.innerText.includes('返回题目列表'))) === true, '确认页有「← 返回题目列表」')
    await confirmCurrentQuestion(page)
    check(c.confirm === 1 && c.grade === 1, '第 1 题确认 + 批改请求各 1 次', c)
    await waitText(page, '返回题目列表')
    check(await clickVisible(page, '返回题目列表'), '批改完成后点击「返回题目列表」')
    await page.waitForSelector('.qnav', { timeout: 15000 })
    const nav2 = await navInfo(page)
    const c1b = await cardInfo(page, 1)
    const c3c = await cardInfo(page, 3)
    check(nav2.done.join(',') === '1', '返回列表后题号 1 标记已确认（done）', nav2)
    check(Boolean(c1b?.text.includes('已确认 · 已录入错题本')), '第 1 题卡片变为「已确认 · 已录入错题本」')
    check(Boolean(c3c?.text.includes('待确认') && !c3c.text.includes('已确认 · 已录入错题本')), '未确认的第 3 题仍为「待确认」')
    check(nav2.countText.includes('已确认1/2'), '导航计数显示 已确认 1/2 题（2 道需确认）', nav2.countText)

    // 逐题确认：第 3 题
    check(await clickVisible(page, '确认这道题', '#qcard-3'), '第 3 题点击「确认这道题 →」')
    await waitText(page, '第 3 题 / 共 3 题')
    await confirmCurrentQuestion(page)
    check(c.confirm === 2 && c.grade === 2, '第 3 题再确认后累计 确认/批改 各 2 次（第 2 题未确认）', c)
    await waitText(page, '返回题目列表')
    check(await clickVisible(page, '返回题目列表'), '再次返回题目列表')
    await page.waitForSelector('.qnav', { timeout: 15000 })
    const nav3 = await navInfo(page)
    const c2b = await cardInfo(page, 2)
    check(nav3.done.join(',') === '1,3', '题号 1、3 已确认，题号 2（直答）不写入台账', nav3)
    check(Boolean(c2b?.text.includes('不写入错题本') && !c2b.text.includes('确认这道题')), '第 2 题卡片保持「不写入错题本」且无确认按钮')
    check(nav3.countText.includes('已确认2/2'), '导航计数显示 已确认 2/2 题', nav3.countText)
    await page.screenshot({ path: path.join(OUT, 'v0910-A2-single-multi-confirmed.png'), fullPage: true })

    // 台账：只有确认过的 2 道题进入错题本
    check(await clickVisible(page, '台账'), '点击底部「台账」')
    await waitText(page, '已知函数 f(x)=x^2-2x+3', 15000)
    const ledgerText = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, '')
    check(ledgerText.includes('解不等式'), '台账包含已确认的第 1、3 题（解不等式…）')
    check(!ledgerText.includes('子集个数'), '未确认的第 2 题（选择题「子集个数」）没有进入台账')
    await page.screenshot({ path: path.join(OUT, 'v0910-A3-ledger.png'), fullPage: true })
    await page.close()
  }

  /* ---------------- B. 多图上传：一次 2 张图，逐张识别，汇总 6 题 ---------------- */
  console.log('\n[B] 多图上传：切换模式 → 一次选 2 张 → 逐张识别进度 → 6 道题汇总 → 只确认 1 题')
  {
    const page = await newPage()
    const c = counter(page)
    await page.goto(BASE_MULTI, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForSelector('.upload-mode-btn', { timeout: 15000 })
    check(await clickVisible(page, '多图上传'), '点击「多图上传」模式')
    await waitText(page, '选择多张图片')
    const hint = await page.evaluate(() => document.querySelector('.dropzone')?.textContent?.replace(/\s+/g, '') ?? '')
    check(hint.includes('最多9张'), '多图模式提示一次最多 9 张', hint.slice(0, 120))

    const multiInput = await page.$('input[multiple]')
    check(Boolean(multiInput), '多图模式存在 multiple 文件输入')
    await multiInput!.uploadFile(IMG_A, IMG_B)

    // 逐张识别进度页
    await page.waitForSelector('.batch-run', { timeout: 8000 })
    const runInfo = await page.evaluate(() => ({
      text: (document.querySelector('.batch-run') as HTMLElement).innerText,
      items: document.querySelectorAll('.batch-run-item').length,
    }))
    check(runInfo.items === 2 && /正在识别第\s*\d\s*\/\s*2\s*张图片/.test(runInfo.text), '多图进度页展示 2 张图片的逐张识别进度', runInfo.text.slice(0, 160))
    await page.screenshot({ path: path.join(OUT, 'v0910-B1-batch-progress.png'), fullPage: true })

    await page.waitForSelector('.qnav', { timeout: 30000 })
    const nav = await navInfo(page)
    const cards = await page.evaluate(() => document.querySelectorAll('.qcard').length)
    check(nav.count === 6, '2 张图共识别出 6 道题：题号圆圈 6 个', nav.count)
    check(cards === 6, '6 道题各自单独展示卡片', cards)
    const c1 = await cardInfo(page, 1)
    const c3 = await cardInfo(page, 3)
    const c4 = await cardInfo(page, 4)
    check(Boolean(c1?.text.includes('第 1 张图')), '第 1 题标注来源「第 1 张图」')
    check(Boolean(c3?.text.includes('第 2 张图') && c3.text.includes('不写入错题本')), '第 3 题（第 2 张图·填空题）标注来源并按直答展示、不写入错题本', c3?.text.slice(0, 140))
    check(Boolean(c4?.text.includes('第 2 张图') && c4.text.includes('待确认')), '第 4 题（第 2 张图·解答题）为待确认')
    await waitText(page, '定义域', 15000, '#qcard-3')
    check(true, '第 3 题自动给出答案与解析')
    check(nav.countText.includes('已确认0/4'), '需逐题确认 4 道（另 2 道直答）', nav.countText)
    check(c.confirm === 0 && c.grade === 0, '多图识别完成后未自动确认/批改任何题', c)
    await page.screenshot({ path: path.join(OUT, 'v0910-B2-batch-6-cards.png'), fullPage: true })

    // 题号跳转：点 4
    check(await clickVisible(page, '4', '.qnav-dots'), '点击题号圆圈 4')
    await wait(700)
    const afterJump = await navInfo(page)
    const c4b = await cardInfo(page, 4)
    check(afterJump.active.includes('4'), '题号 4 圆圈高亮', afterJump.active)
    check(Boolean(c4b && c4b.top >= 20 && c4b.top < 420), '第 4 题卡片滚动定位到视口上部', c4b?.top)

    // 只确认第 4 题
    check(await clickVisible(page, '确认这道题', '#qcard-4'), '第 4 题点击「确认这道题 →」')
    await waitText(page, '第 4 题 / 共 6 题')
    const confirmHead = await page.evaluate(() => document.body.innerText)
    check(confirmHead.includes('来源：第 2 张图'), '确认页显示「第 4 题 / 共 6 题」+ 来源第 2 张图')
    await confirmCurrentQuestion(page)
    check(c.confirm === 1 && c.grade === 1, '多图批次中只确认了第 4 题（确认/批改各 1 次）', c)
    await waitText(page, '返回题目列表')
    check(await clickVisible(page, '返回题目列表'), '批改后返回多图题目列表')
    await page.waitForSelector('.qnav', { timeout: 15000 })
    const nav2 = await navInfo(page)
    const c4c = await cardInfo(page, 4)
    const c2 = await cardInfo(page, 2)
    check(nav2.done.join(',') === '4', '只有题号 4 标记已确认', nav2)
    check(Boolean(c4c?.text.includes('已确认 · 已录入错题本')), '第 4 题卡片变为「已确认 · 已录入错题本」')
    check(Boolean(c2?.text.includes('待确认')), '同批其他题（第 2 题）仍未确认，不自动录入')
    check(nav2.countText.includes('已确认1/4'), '导航计数显示 已确认 1/4 题', nav2.countText)
    await page.screenshot({ path: path.join(OUT, 'v0910-B3-batch-one-confirmed.png'), fullPage: true })
    await page.close()
  }

  /* ---------------- C. 回归：单图单题解答题保持原流程 ---------------- */
  console.log('\n[C] 回归：单图单题解答题（默认 mock）→ 确认 → 批改 → 自动进入 /grade/:id')
  {
    const page = await newPage()
    await page.goto(BASE_SINGLE, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForSelector('.upload-mode-btn', { timeout: 15000 })
    const inputs = await page.$$('input[type=file]')
    await inputs[1].uploadFile(IMG_A)
    await waitText(page, '确认范围并开始识别')
    check(await clickVisible(page, '确认范围并开始识别'), '单题：点击「确认范围并开始识别」')
    await waitText(page, '确认无误，进入批改', 25000)
    const confirmText = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, '')
    check(confirmText.includes('返回上一步（重拍/重选）'), '单题确认页保持「← 返回上一步（重拍/重选）」')
    check(!confirmText.includes('返回题目列表'), '单题确认页不出现批次「返回题目列表」')
    check(!confirmText.includes('左边原图、右边识别文本') && !confirmText.includes('默认只展示人话版手写过程'), 'V0.9.15：单题确认页不再展示冗长操作说明横幅')
    await confirmCurrentQuestion(page, false)
    await page.waitForFunction(() => /#\/grade\/task_grade_preview_/.test(location.href), { timeout: 20000 })
    await waitText(page, '再拍一道', 15000)
    await waitText(page, '接下来做什么', 15000)
    const actionStyles = await page.evaluate(() => {
      const wrap = document.querySelector('.next-steps') as HTMLElement | null
      if (!wrap) return null
      const buttons = Array.from(wrap.querySelectorAll('button')).map((b) => {
        const cs = getComputedStyle(b)
        return {
          text: (b.textContent ?? '').replace(/\s+/g, ''),
          disabled: (b as HTMLButtonElement).disabled,
          opacity: Number(cs.opacity),
          bg: cs.backgroundColor,
          color: cs.color,
          border: cs.borderColor,
        }
      })
      return {
        opacity: Number(getComputedStyle(wrap).opacity),
        panelBg: getComputedStyle(wrap.parentElement as HTMLElement).backgroundColor,
        buttons,
      }
    })
    check(actionStyles?.opacity === 1, 'V0.9.14.2：「接下来做什么」按钮组整体不降透明度（opacity=1）', actionStyles?.opacity)
    const panelRgb = parseRgb(actionStyles?.panelBg ?? '')
    const actionButtons = (actionStyles?.buttons ?? []).map((b) => ({
      ...b,
      textContrast: Math.round(contrastRatio(parseRgb(b.color), parseRgb(b.bg)) * 100) / 100,
      borderContrast: Math.round(contrastRatio(parseRgb(b.border), panelRgb) * 100) / 100,
    }))
    const enabledActions = actionButtons.filter((b) => !b.disabled)
    check(
      enabledActions.length >= 3 && enabledActions.every((b) => b.opacity === 1 && b.textContrast >= 4.5),
      'V0.9.14.2：可点击操作按钮满亮度且文字对比度达标（不再偏灰像禁用）',
      enabledActions,
    )
    const secondaryActions = enabledActions.filter((b) => !b.text.includes('讲给同学听'))
    check(
      secondaryActions.length >= 2 && secondaryActions.every((b) => b.borderContrast >= 1.8),
      'V0.9.14.2：次级按钮描边相对面板清晰可辨（描边对比度 ≥ 1.8）',
      secondaryActions.map((b) => ({ text: b.text, borderContrast: b.borderContrast, bg: b.bg })),
    )
    const primaryAction = actionButtons.find((b) => b.text.includes('讲给同学听'))
    check(
      primaryAction?.bg === 'rgb(153, 60, 29)' && primaryAction?.opacity === 1,
      'V0.9.14.2：主按钮保持强调色且不再被降透明度冲淡',
      primaryAction,
    )
    const url = page.url()
    check(/#\/grade\/task_grade_preview_/.test(url), '单题批改后仍自动把 task_id 写进 URL（#/grade/:id）', url)
    const gradeText = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, '')
    check(gradeText.includes('本题闭环完成') && gradeText.includes('再拍一道'), '单题批改结果显示完整（闭环完成 / 再拍一道）')
    check(!gradeText.includes('返回题目列表'), '单题批改结果页不出现批次「返回题目列表」')
    check(!gradeText.includes('自由补充') && !gradeText.includes('保存补充'), 'V0.9.15：批改页已彻底移除「自由补充」卡片')
    await page.screenshot({ path: path.join(OUT, 'v0910-C1-single-solution-grade.png'), fullPage: true })

    // V0.9.15：台账详情 vs 看解析职责分离
    check(await clickVisible(page, '台账'), '批改后点击「台账」进入台账列表')
    await page.waitForSelector('.ledger-row', { timeout: 15000 })
    check(await clickVisible(page, '详情', '.ledger-row'), '台账列表点击「详情」进入记录详情')
    await waitText(page, '本次批改分析', 15000)
    const detailText = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, '')
    check(detailText.includes('本次批改分析') && detailText.includes('判定依据'), '详情展示历史批改分析（只读）')
    check(detailText.includes('应该做的') && detailText.includes('首错步'), '详情保留首错步 / 应做步骤等历史错题分析')
    check(!detailText.includes('解题骨架') && !detailText.includes('标准答案') && !detailText.includes('自由补充'), '详情不再展示标准答案 / 解题骨架 / 自由补充')
    await page.screenshot({ path: path.join(OUT, 'v0915-ledger-detail.png'), fullPage: true })
    check(await clickVisible(page, '看解析'), '详情页点击「看解析」')
    await page.waitForFunction(() => /#\/solution\//.test(location.hash), { timeout: 10000 })
    await page.waitForSelector('.solution-view', { timeout: 15000 })
    await page.waitForSelector('.solution-view .derivation .line', { timeout: 15000 })
    const solutionHash = await page.evaluate(() => location.hash)
    check(/^#\/solution\//.test(solutionHash), '看解析进入独立 /solution/:id 标准答案页', solutionHash)
    const solutionText = (await page.evaluate(() => document.querySelector('.solution-view')?.textContent ?? '')).replace(/\s+/g, '')
    check(
      solutionText.includes('标准答案与解析') && solutionText.includes('标准答案') && solutionText.includes('标准解题步骤') && solutionText.includes('完整推导'),
      '看解析页展示标准答案 / 标准解题步骤 / 完整推导',
    )
    check(
      !solutionText.includes('逐步判定') && !solutionText.includes('本次批改分析') && !solutionText.includes('首错步') && !solutionText.includes('判定依据') && !solutionText.includes('标记错步') && !solutionText.includes('置信度'),
      '看解析页不再展示历史错题分析（首错步 / 逐步判定 / 错因 / 置信度）',
      solutionText.slice(0, 200),
    )
    check((await page.$('.solution-view .error-card')) === null, '看解析页不渲染历史批改错误卡片')
    await page.screenshot({ path: path.join(OUT, 'v0915-solution-view.png'), fullPage: true })
    check(await clickVisible(page, '返回台账'), '看解析页点击「返回台账」')
    await page.waitForSelector('.ledger-row', { timeout: 15000 })
    check(await clickVisible(page, '看解析', '.ledger-row'), '台账列表点击「看解析」')
    await page.waitForSelector('.solution-view', { timeout: 15000 })
    check(/^#\/solution\//.test(await page.evaluate(() => location.hash)), '台账列表「看解析」同样进入纯标准答案页')
    check(await clickVisible(page, '今日复习'), '点击「今日复习」')
    await page.waitForSelector('.review-row', { timeout: 15000 })
    check(await clickVisible(page, '看解析', '.review-row'), '今日复习列表点击「看解析」')
    await page.waitForSelector('.solution-view', { timeout: 15000 })
    check(/^#\/solution\//.test(await page.evaluate(() => location.hash)), '今日复习「看解析」同样进入纯标准答案页')
    await page.close()
  }

  /* ---------------- D. 移动端 390px：多题页无横向溢出 + 圆圈导航可用 ---------------- */
  console.log('\n[D] 移动端 390px：多题页布局与圆圈导航')
  {
    const page = await newPage(390, 844, true)
    await page.goto(BASE_MULTI, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForSelector('.upload-mode-btn', { timeout: 15000 })
    await measureOverflow(page, '移动端上传页')
    await page.screenshot({ path: path.join(OUT, 'v0910-D0-mobile-upload.png'), fullPage: true })
    const inputs = await page.$$('input[type=file]')
    await inputs[1].uploadFile(IMG_C)
    await waitText(page, '确认范围并开始识别')
    check(await clickVisible(page, '确认范围并开始识别'), '移动端点击「确认范围并开始识别」')
    await page.waitForSelector('.qnav', { timeout: 25000 })
    const nav = await navInfo(page)
    check(nav.count === 3, '移动端多题页同样有 3 个题号圆圈', nav.count)
    await measureOverflow(page, '移动端多题页')
    check(await clickVisible(page, '2', '.qnav-dots'), '移动端点击题号圆圈 2')
    await wait(700)
    const after = await navInfo(page)
    check(after.active.includes('2'), '移动端题号 2 高亮', after.active)
    await page.screenshot({ path: path.join(OUT, 'v0910-D1-mobile-multi-nav.png'), fullPage: false })
    await page.close()
  }

  check(pageErrors.length === 0, '全流程无页面脚本错误 / console.error', pageErrors.slice(0, 5))

  await closeBrowser()
  mockMulti.kill()
  mockSingle.kill()

  console.log(`\n结果：${passed.length} 通过，${failed.length} 失败`)
  if (failed.length) {
    console.log('失败项：')
    for (const f of failed) console.log(`  - ${f}`)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error('e2e 异常：', e)
  process.exit(1)
})