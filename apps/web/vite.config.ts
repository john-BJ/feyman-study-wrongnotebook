import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import rootPkg from '../../package.json'

/** 页面标题版本号跟根 package.json 同源，发版时不再手改遗漏（曾被落在 V0.4） */
const APP_VERSION = String((rootPkg as { version?: string }).version ?? '0.0.0')

function appVersionPlugin(): Plugin {
  return {
    name: 'inject-app-version',
    transformIndexHtml(html) {
      return html.replace(/%APP_VERSION%/g, APP_VERSION)
    },
  }
}

// rdfz.ai 托管构建由平台注入 NEXT_PUBLIC_BASE_PATH=/lesson-app/<lessonId>/；
// 自动部署/自托管时退回 BASE_PATH。同步主库时不要把这一行简化为只读 BASE_PATH，
// 否则平台构建出的 index.html 会引用 /assets/... 导致 /lesson-app/<id>/ 下资源 404 白屏。
const raw = process.env.NEXT_PUBLIC_BASE_PATH || process.env.BASE_PATH || '/'
const base = ('/' + raw.replace(/^\/+|\/+$/g, '') + '/').replace(/^\/\/$/, '/')
const bp = base === '/' ? '' : base.replace(/\/$/, '')

/** 构建指纹：SW 缓存名用它区分版本，发布新构建后旧壳自动失效 */
const BUILD_ID = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)

// 前端只与 BFF 通信；模型密钥永不下发浏览器（技术说明 §2.2 / §10.1 红线）
export default defineConfig({
  base,
  plugins: [react(), appVersionPlugin()],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  server: {
    // 监听所有网卡：方便用手机（iOS Safari / Android Chrome / 微信）在同一局域网访问做三端走查
    host: true,
    port: 5173,
    proxy: {
      [bp + '/api']: { target: 'http://127.0.0.1:8790', changeOrigin: true },
      [bp + '/samples']: { target: 'http://127.0.0.1:8790', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
})
