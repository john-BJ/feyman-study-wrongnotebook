import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { currentDataRoot } from './host'

const moduleDir = path.dirname(fileURLToPath(import.meta.url))
export const APP_ROOT = path.resolve(moduleDir, '../../..')
export const SERVER_ROOT = path.resolve(moduleDir, '..')
export const PUBLIC_SAMPLE_DIR = path.resolve('public', 'samples')
const packagedBank = path.join(moduleDir, 'assets', 'bank', 'questions.json')
const defaultBank = fs.existsSync(packagedBank) ? packagedBank : path.join(APP_ROOT, 'assets', 'bank', 'questions.json')
export const env = {
  llmTimeoutSec: 120,
  ocrTimeoutSec: 25,
  feynmanTemplateVersion: process.env.FEYNMAN_TEMPLATE_VERSION?.trim() || 'feynman-tpl-2.0.0',
  pdfTemplateVersion: 'tpl-1.0.0',
  pdfRenderVersion: 'pdf-render-1.0.0',
  bankFile: process.env.RDFZ_APPLICATION_TOKEN ? defaultBank : path.resolve(APP_ROOT, process.env.BANK_FILE?.trim() || defaultBank),
  adminToken: process.env.ADMIN_TOKEN?.trim() || '',
  basePath: process.env.BASE_PATH?.trim() || '/v4',
  adminApiPrefix: process.env.ADMIN_API_PREFIX?.trim() || '/api/admin',
  bankBackupDir: path.resolve(APP_ROOT, process.env.BANK_BACKUP_DIR?.trim() || path.join('data', 'bank', 'backups')),
  bankImportDir: path.resolve(APP_ROOT, process.env.BANK_IMPORT_DIR?.trim() || path.join('data', 'bank', 'inbox')),
  bankJobDir: path.resolve(APP_ROOT, process.env.BANK_JOB_DIR?.trim() || path.join('data', 'bank')),
  bankMaxImportMb: Number(process.env.MAX_IMPORT_MB ?? 50) || 50,
  bankMaxImportCount: Number(process.env.MAX_IMPORT_COUNT ?? 5000) || 5000,
  bankBackupKeep: Number(process.env.BACKUP_KEEP ?? 10) || 10,
}
export function ensureDirs(directory: string) {
  for (const name of ['', 'uploads', 'tasks', 'samples', 'pdf', 'audio', 'batches']) {
    fs.mkdirSync(path.join(directory, name), { recursive: true })
  }
}
export function getUploadDir(): string { return path.join(currentDataRoot(), 'uploads') }
