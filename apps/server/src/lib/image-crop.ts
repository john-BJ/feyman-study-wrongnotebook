import sharp from 'sharp'
import { ApiError } from './errors'
import type { BBox, RecognitionRegion } from '../types'

/**
 * 题目范围（V0.9.6）：
 * 前端「题目范围确认」页给出归一化框选区域 {x, y, w, h}（0–1，相对按 EXIF 方向摆正后的整图，
 * 与 /api/uploads 返回的 width/height 同口径）。服务端只在校验通过后裁出识别副本送视觉大模型，
 * 原图文件保持不动（原图直传口径不变）。
 */

/** 覆盖整图 ≥98% 视为「整图」 */
const FULL_AREA_RATIO = 0.98
/** 选框最小边长（占整图比例） */
const MIN_SIDE_RATIO = 0.05

export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

const invalidRegion = () =>
  new ApiError(400, 'INVALID_REGION', '题目范围无效，请重新框选', '拖动方框圈出要识别的题目区域后再点「确认范围并开始识别」')

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round4 = (v: number) => Math.round(v * 10000) / 10000

/**
 * 归一化 `region` 入参（纯函数）：
 * - 缺省 / null → 整图（source='full'）
 * - 非对象、含非有限数、夹取后过小（<0.05）→ 抛 400 INVALID_REGION
 * - 面积 ≥98% → 整图（source='full'）
 * - 其余 → 夹取到 [0,1] 后返回（source='user'）
 */
export function normalizeRegion(input: unknown): RecognitionRegion {
  const FULL: RecognitionRegion = { x: 0, y: 0, w: 1, h: 1, source: 'full' }
  if (input === undefined || input === null) return FULL
  if (typeof input !== 'object' || Array.isArray(input)) throw invalidRegion()
  const o = input as Record<string, unknown>
  const nums = [o.x, o.y, o.w, o.h].map((v) => Number(v))
  if (nums.some((n) => !Number.isFinite(n))) throw invalidRegion()
  const [rawX, rawY, rawW, rawH] = nums
  // 先按「左上角 + 宽高」夹取到整图范围内（允许负值/越界后被裁掉）
  const x1 = clamp(rawX, 0, 1)
  const y1 = clamp(rawY, 0, 1)
  const x2 = clamp(rawX + rawW, 0, 1)
  const y2 = clamp(rawY + rawH, 0, 1)
  const w = x2 - x1
  const h = y2 - y1
  if (w < MIN_SIDE_RATIO || h < MIN_SIDE_RATIO) throw invalidRegion()
  if (w * h >= FULL_AREA_RATIO) return FULL
  return { x: round4(x1), y: round4(y1), w: round4(w), h: round4(h), source: 'user' }
}

/**
 * 按归一化区域从原图裁出识别副本：
 * 1) `rotate()` 按 EXIF 摆正 → 得到与前端 <img> 展示一致的像素坐标系；
 * 2) `extract()` 按区域裁剪（像素取整并夹取，至少 1px）；
 * 3) 统一输出 JPEG(95) 作为送模型的识别副本（不写回、不替换原图）。
 */
export async function cropForRecognition(
  buf: Buffer,
  region: RecognitionRegion,
): Promise<{ buf: Buffer; mime: string; width: number; height: number }> {
  const oriented = await sharp(buf).rotate().toBuffer()
  const meta = await sharp(oriented).metadata()
  const W = meta.width ?? 0
  const H = meta.height ?? 0
  if (!W || !H) throw new ApiError(400, 'BAD_IMAGE', '图片无法解析，请重新拍摄或换一张图片')
  const left = clamp(Math.round(region.x * W), 0, Math.max(0, W - 1))
  const top = clamp(Math.round(region.y * H), 0, Math.max(0, H - 1))
  const width = clamp(Math.round(region.w * W), 1, W - left)
  const height = clamp(Math.round(region.h * H), 1, H - top)
  const out = await sharp(oriented).extract({ left, top, width, height }).jpeg({ quality: 95 }).toBuffer()
  return { buf: out, mime: 'image/jpeg', width, height }
}

/**
 * 把「裁剪副本里的像素 bbox」映射回「整图像素坐标」（纯函数，供识别结果回显对齐原图）：
 * 原图坐标 = 区域偏移 + 副本坐标 × (区域宽高 × 原图宽高 / 副本宽高)。
 * region.source!=='user' 或 bbox 为空时原样返回 null。
 */
export function createBBoxRemapper(
  region: RecognitionRegion,
  origW: number,
  origH: number,
  cropW: number,
  cropH: number,
): (b: BBox | null | undefined) => BBox | null {
  if (region.source !== 'user' || !origW || !origH || !cropW || !cropH) return (b) => b ?? null
  const sx = (region.w * origW) / cropW
  const sy = (region.h * origH) / cropH
  const ox = region.x * origW
  const oy = region.y * origH
  return (b) => {
    if (!b || b.length < 4) return null
    return [
      Math.round(ox + b[0] * sx),
      Math.round(oy + b[1] * sy),
      Math.max(1, Math.round(b[2] * sx)),
      Math.max(1, Math.round(b[3] * sy)),
    ]
  }
}