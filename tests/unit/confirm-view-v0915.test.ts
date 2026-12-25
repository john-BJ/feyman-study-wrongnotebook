import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('V0.9.15：确认页不再向用户展示冗长操作说明横幅，关键编辑入口保留', () => {
  const src = fs.readFileSync(path.join(ROOT, 'apps/web/src/pages/ConfirmView.tsx'), 'utf8')
  // 用户端移除的说明文案（左边原图/右边文本 + 人话版/详情引导 + 确认前不生效）
  assert.ok(!src.includes('左边原图、右边识别文本'))
  assert.ok(!src.includes('默认只展示人话版手写过程'))
  assert.ok(!src.includes('确认之前，识别结果不生效'))
  // 步骤确认的关键交互与提示仍保留
  assert.ok(src.includes('<StepCard'))
  assert.ok(src.includes('＋ 补充一步（识别漏掉的）'))
  assert.ok(src.includes('确认无误，进入批改') && src.includes('确认无误，开始复做判题'))
  // 本次不修改第二处预取提示（官方题源检索未启用），保持原样
  assert.ok(src.includes('识别期已在后台查权威题库'))
})
