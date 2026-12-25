import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('V0.9.14.2：批改页「接下来做什么」按钮组不再整体降透明度，可点击按钮有清晰描边与悬停态', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'apps/web/src/styles/app.css'), 'utf8')
  const css = raw.replace(/\/\*[\s\S]*?\*\//g, '')
  const block = css.match(/\.next-steps\s*\{([^}]*)\}/)
  assert.ok(block, '缺少 .next-steps 样式块')
  assert.ok(!/opacity\s*:\s*0?\.62\b/.test(block![1]), '.next-steps 不应再有 opacity:.62')
  assert.ok(/opacity\s*:\s*1\s*;/.test(block![1]), '.next-steps 应显式保持 opacity:1')

  const secondary = css.match(/\.next-steps \.btn:not\(\.btn-primary\):not\(:disabled\)\s*\{([^}]*)\}/)
  assert.ok(secondary, '缺少 .next-steps 次级按钮可点击态样式')
  assert.ok(secondary![1].includes('border-color: #b9a98b'), '次级按钮应使用更清晰的描边颜色')
  assert.ok(secondary![1].includes('color: var(--ink)'), '次级按钮文字应使用主墨色')
  assert.ok(secondary![1].includes('box-shadow'), '次级按钮应有轻微阴影提升可点击暗示')

  const hover = css.match(/\.next-steps \.btn:not\(\.btn-primary\):not\(:disabled\):hover\s*\{([^}]*)\}/)
  assert.ok(hover, '缺少 .next-steps 次级按钮悬停态样式')
  assert.ok(hover![1].includes('border-color: var(--accent-2)') && hover![1].includes('color: var(--accent)'), '悬停时应变为强调色反馈')

  // 禁用语义保留：全局 .btn:disabled 仍降透明度
  assert.ok(/\.btn:disabled\s*\{[^}]*opacity\s*:\s*0\.5/.test(css), '禁用按钮仍应保持弱化样式')

  const gradeView = fs.readFileSync(path.join(ROOT, 'apps/web/src/pages/GradeView.tsx'), 'utf8')
  assert.ok(gradeView.includes('className="next-steps"'))
  for (const label of ['讲给同学听', '现在复做一遍', '推荐同类题']) {
    assert.ok(gradeView.includes(label), `批改页应保留按钮：${label}`)
  }
})
