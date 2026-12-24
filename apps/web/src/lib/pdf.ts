import { api, type PdfRecordView } from './api'

/**
 * 归档导出的小封装：把「生成 → 等状态 → 交付」三步收成一个 Promise，
 * 让三个入口（批改页 / 台账详情 / 台账合订）共用一份逻辑。
 *
 * 交付方式分两种：
 *  - 后端有 Chrome/PDF 渲染器（status=ok）→ 下载真 PDF 文件；
 *  - 降级为可打印 HTML（rdfz 托管等无 Chrome 环境，status=html_only）→
 *    在新标签打开可打印页并自动弹出浏览器打印对话框，选「另存为 PDF」即可得到 PDF
 *    （V0.9.11 起，不再只让你下载一份 .html 文件）；
 *    新标签被弹窗拦截时回退为下载 HTML 文件，仍可手动打开后 Ctrl+P 另存为 PDF。
 */

export interface PdfOutcome {
  record: PdfRecordView
  /** true 表示本次产出为可打印 HTML（无 PDF 渲染器或渲染降级） */
  degraded: boolean
  filename: string
  /** 可打印 HTML 已在新标签打开并自动弹出打印对话框（据此另存为 PDF） */
  printed: boolean
}

export interface PdfExportOptions {
  /**
   * 点击导出时同步预开的占位标签（window.open('about:blank','_blank')）。
   * 异步生成归档后再 window.open 容易被浏览器弹窗拦截，所以由调用方在点击手势里先开好。
   */
  printWindow?: Window | null
}

async function waitReady(record: PdfRecordView): Promise<PdfRecordView> {
  let current = record
  for (let i = 0; i < 12 && (current.status === 'rendering' || current.status === 'failed'); i++) {
    if (current.status === 'failed') break
    await new Promise((resolve) => setTimeout(resolve, 600))
    current = await api.pdfMeta(current.pdf_id)
  }
  return current
}

function escapeTitle(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
}

/** 把归档 HTML 的 <title> 换成归档名：浏览器「另存为 PDF」对话框默认就用标题当文件名 */
function preparePrintable(html: string, title: string): string {
  const tagged = `<title>${escapeTitle(title)}</title>`
  if (/<title>[^<]*<\/title>/i.test(html)) return html.replace(/<title>[^<]*<\/title>/i, tagged)
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => `${m}${tagged}`)
  return tagged + html
}

function openBlankWindow(): Window | null {
  try {
    return window.open('about:blank', '_blank')
  } catch {
    return null
  }
}

/** 把可打印 HTML 写进新标签窗口并触发打印（打印对话框里选「另存为 PDF」即可保存归档 PDF） */
function writePrintable(win: Window, html: string, title: string): void {
  const doc = win.document
  doc.open()
  doc.write(preparePrintable(html, title))
  doc.close()
  try {
    win.focus()
  } catch {
    /* 个别浏览器不允许 focus，忽略 */
  }
  setTimeout(() => {
    try {
      if (!win.closed) win.print()
    } catch {
      /* 用户已关闭窗口或浏览器阻止打印，保留页面可手动 Ctrl+P */
    }
  }, 450)
}

async function finish(record: PdfRecordView, label: string, opts: PdfExportOptions = {}): Promise<PdfOutcome> {
  if (record.status === 'failed') {
    throw new Error(record.error || '归档生成失败，请重试')
  }
  if (record.status === 'ok') {
    const filename = `${label}.pdf`
    await api.pdfDownload(record.pdf_id, filename)
    try {
      opts.printWindow?.close()
    } catch {
      /* ignore */
    }
    return { record, degraded: false, filename, printed: false }
  }

  // 降级为可打印 HTML：在新标签打开并自动弹打印对话框 → 另存为 PDF
  const html = await (await api.pdfBlob(record.pdf_id)).text()
  const target = opts.printWindow && !opts.printWindow.closed ? opts.printWindow : openBlankWindow()
  if (target) {
    try {
      writePrintable(target, html, label)
      return { record, degraded: true, filename: `${label}.pdf`, printed: true }
    } catch {
      /* 写窗口失败则走下面的下载回退 */
    }
  }
  // 弹窗被拦截：回退为下载 HTML 文件（在浏览器打开后 Ctrl+P → 另存为 PDF）
  const htmlName = `${label}.html`
  await api.pdfDownload(record.pdf_id, htmlName)
  return { record, degraded: true, filename: htmlName, printed: false }
}

/** 单题导出 */
export async function exportSinglePdf(taskId: string, opts: PdfExportOptions = {}): Promise<PdfOutcome> {
  const ready = await waitReady(await api.pdfSingle(taskId))
  return finish(ready, `错题归档-${taskId.slice(-6)}`, opts)
}

/** 勾选合订 */
export async function exportBundlePdf(taskIds: string[], opts: PdfExportOptions = {}): Promise<PdfOutcome> {
  const ready = await waitReady(await api.pdfBundle({ grade_task_ids: taskIds }))
  return finish(ready, `错题归档-${taskIds.length}题`, opts)
}

/** 按当前筛选条件批量导出（不勾选时用） */
export async function exportFilteredPdf(
  filter: {
    labels?: string[]
    days?: number
    limit?: number
  },
  opts: PdfExportOptions = {},
): Promise<PdfOutcome> {
  const ready = await waitReady(await api.pdfBundle(filter))
  return finish(ready, `错题归档-${ready.scope_count}题`, opts)
}