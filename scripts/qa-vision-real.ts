import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { env } from '../apps/server/src/env'
import { call } from '../apps/server/src/gateway/index'
import { VISION_SYSTEM, VISION_USER, parseVisionOutput } from '../apps/server/src/gateway/live'
import type { VisionOutput } from '../apps/server/src/gateway/mock'

/**
 * 真实手写照片识别验证（两张随附实拍图，不是演示样本/合成图）：
 * - 默认 `--mode=fixed`：走生产同一入口 call('vision') → liveVision（reasoning_effort=low + 单层重试 + 总预算）；
 * - `--mode=baseline`：直连智谱但不传 reasoning_effort（复现 V0.9.8 默认 max 档；单次极慢，仅用于对照记录）。
 *
 * 用法：
 *   pnpm exec tsx scripts/qa-vision-real.ts --mode=fixed --runs=3 --out=docs/verification/vision-real-fixed.json
 *   pnpm exec tsx scripts/qa-vision-real.ts --mode=baseline --timeout=175000 --out=docs/verification/vision-real-baseline.json
 */

function arg(name: string, fallback = ''): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}

const FIXTURES = [
  path.resolve('tests/fixtures/vision/real-photo-1.jpg'),
  path.resolve('tests/fixtures/vision/real-photo-2.jpg'),
]

interface RunRecord {
  image: string
  sha256: string
  bytes: number
  dims: string
  mode: 'fixed' | 'baseline'
  run: number
  started_at: string
  ms: number
  ok: boolean
  error_code?: string
  error_message?: string
  status?: number
  finish_reason?: string | null
  usage?: unknown
  content_chars?: number
  trace?: unknown
  parse_ok?: boolean
  questions?: number
  stem?: string
  stem_chars?: number
  stem_latex?: string
  stem_latex_chars?: number
  steps_count?: number
  steps_latex_count?: number
  steps?: { idx: number; text: string; latex: string | null; readable: boolean; conf: number }[]
  removed_marks_count?: number
}

async function metaOf(file: string): Promise<{ sha256: string; bytes: number; dims: string; base64: string }> {
  const buf = fs.readFileSync(file)
  const m = await sharp(buf).metadata()
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    bytes: buf.length,
    dims: `${m.width}x${m.height}`,
    base64: buf.toString('base64'),
  }
}

function summarize(meta: { sha256: string; bytes: number; dims: string }, file: string, vision: VisionOutput) {
  const q = vision.questions?.[0]
  const steps = (q?.steps ?? vision.steps ?? []).map((s) => ({
    idx: s.idx,
    text: String(s.text ?? ''),
    latex: s.latex ?? null,
    readable: Boolean(s.readable),
    conf: Math.round(Number(s.conf) * 100) / 100,
  }))
  const stem = String(q?.stem_text ?? vision.stem_text ?? '')
  const stemLatex = String(q?.stem_latex ?? '')
  return {
    image: path.basename(file),
    sha256: meta.sha256,
    bytes: meta.bytes,
    dims: meta.dims,
    questions: vision.questions?.length ?? 1,
    stem: stem.slice(0, 160),
    stem_chars: stem.length,
    stem_latex: stemLatex.slice(0, 240),
    stem_latex_chars: stemLatex.length,
    steps_count: steps.length,
    steps_latex_count: steps.filter((s) => Boolean(s.latex && s.latex.trim())).length,
    steps,
    removed_marks_count: (q?.removed_marks ?? vision.removed_marks ?? []).length,
  }
}

async function runFixed(file: string, meta: { sha256: string; bytes: number; dims: string; base64: string }, run: number): Promise<RunRecord> {
  const trace: { role: string; model: string; ms: number }[] = []
  const started = Date.now()
  try {
    const vision = await call<VisionOutput>('vision', { imageBase64: meta.base64, mime: 'image/jpeg' }, trace)
    const sum = summarize(meta, file, vision)
    return {
      image: sum.image,
      sha256: sum.sha256,
      bytes: sum.bytes,
      dims: sum.dims,
      mode: 'fixed',
      run,
      started_at: new Date(started).toISOString(),
      ms: Date.now() - started,
      ok: true,
      trace,
      parse_ok: true,
      questions: sum.questions,
      stem: sum.stem,
      stem_chars: sum.stem_chars,
      stem_latex: sum.stem_latex,
      stem_latex_chars: sum.stem_latex_chars,
      steps_count: sum.steps_count,
      steps_latex_count: sum.steps_latex_count,
      steps: sum.steps,
      removed_marks_count: sum.removed_marks_count,
    }
  } catch (e: any) {
    return {
      image: path.basename(file),
      sha256: meta.sha256,
      bytes: meta.bytes,
      dims: meta.dims,
      mode: 'fixed',
      run,
      started_at: new Date(started).toISOString(),
      ms: Date.now() - started,
      ok: false,
      error_code: e?.code,
      error_message: e?.message,
      trace,
    }
  }
}

async function runBaseline(file: string, meta: { sha256: string; bytes: number; dims: string; base64: string }, run: number, timeoutMs: number): Promise<RunRecord> {
  const started = Date.now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${env.zhipu.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.zhipu.keyGlm}` },
      body: JSON.stringify({
        model: env.zhipu.modelGlm,
        temperature: 0,
        max_tokens: 8000,
        // 故意不传 reasoning_effort：复现 V0.9.8 下智谱 GLM-5.3-Flash 默认 max 档
        messages: [
          { role: 'system', content: VISION_SYSTEM },
          {
            role: 'user',
            content: [
              { type: 'text', text: VISION_USER },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${meta.base64}` } },
            ],
          },
        ],
      }),
      signal: ctrl.signal,
    })
    const text = await res.text()
    let json: any = null
    try { json = JSON.parse(text) } catch { json = null }
    const content = typeof json?.choices?.[0]?.message?.content === 'string' ? json.choices[0].message.content : ''
    const base: RunRecord = {
      image: path.basename(file),
      sha256: meta.sha256,
      bytes: meta.bytes,
      dims: meta.dims,
      mode: 'baseline',
      run,
      started_at: new Date(started).toISOString(),
      ms: Date.now() - started,
      ok: res.ok && content.length > 0,
      status: res.status,
      finish_reason: json?.choices?.[0]?.finish_reason ?? null,
      usage: json?.usage ?? null,
      content_chars: content.length,
      parse_ok: false,
      error_code: res.ok ? (content ? undefined : 'MODEL_EMPTY_OUTPUT') : `HTTP_${res.status}`,
    }
    if (content) {
      try {
        const sum = summarize(meta, file, parseVisionOutput(content))
        Object.assign(base, {
          ok: true,
          parse_ok: true,
          questions: sum.questions,
          stem: sum.stem,
          stem_chars: sum.stem_chars,
          stem_latex: sum.stem_latex,
          stem_latex_chars: sum.stem_latex_chars,
          steps_count: sum.steps_count,
          steps_latex_count: sum.steps_latex_count,
          steps: sum.steps,
          removed_marks_count: sum.removed_marks_count,
        })
      } catch (e: any) {
        base.error_code = e?.code ?? 'PARSE_FAILED'
        base.error_message = e?.message
      }
    }
    return base
  } catch (e: any) {
    return {
      image: path.basename(file),
      sha256: meta.sha256,
      bytes: meta.bytes,
      dims: meta.dims,
      mode: 'baseline',
      run,
      started_at: new Date(started).toISOString(),
      ms: Date.now() - started,
      ok: false,
      error_code: e?.name === 'AbortError' ? 'CLIENT_TIMEOUT' : 'REQUEST_FAILED',
      error_message: e?.message,
    }
  } finally {
    clearTimeout(timer)
  }
}

const mode = arg('mode', 'fixed') === 'baseline' ? 'baseline' : 'fixed'
const runs = Math.max(1, Math.min(10, Number(arg('runs', '1')) || 1))
const imgArg = arg('img', 'all')
const indices = imgArg === '1' ? [0] : imgArg === '2' ? [1] : [0, 1]
const timeoutMs = Number(arg('timeout', '175000')) || 175000
const outFile = arg('out', '')

const results: RunRecord[] = []
for (const run of Array.from({ length: runs }, (_, i) => i + 1)) {
  for (const idx of indices) {
    const file = FIXTURES[idx]
    if (!fs.existsSync(file)) throw new Error(`缺少真实手写图夹具：${file}`)
    const meta = await metaOf(file)
    const rec = mode === 'baseline' ? await runBaseline(file, meta, run, timeoutMs) : await runFixed(file, meta, run)
    results.push(rec)
    console.log(
      JSON.stringify({
        image: rec.image,
        mode: rec.mode,
        run: rec.run,
        ms: rec.ms,
        ok: rec.ok,
        error_code: rec.error_code ?? null,
        finish_reason: rec.finish_reason ?? null,
        prompt_tokens: (rec.usage as any)?.prompt_tokens ?? null,
        completion_tokens: (rec.usage as any)?.completion_tokens ?? null,
        reasoning_tokens: (rec.usage as any)?.completion_tokens_details?.reasoning_tokens ?? null,
        content_chars: rec.content_chars ?? null,
        parse_ok: rec.parse_ok ?? null,
        steps_count: rec.steps_count ?? null,
        steps_latex_count: rec.steps_latex_count ?? null,
        removed_marks_count: rec.removed_marks_count ?? null,
        stem_chars: rec.stem_chars ?? null,
        stem_latex_chars: rec.stem_latex_chars ?? null,
      }),
    )
  }
}

if (outFile) {
  const abs = path.resolve(outFile)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, JSON.stringify({ generated_at: new Date().toISOString(), mode, runs, results }, null, 2) + '\n')
  console.error(`已写入 ${abs}`)
}
