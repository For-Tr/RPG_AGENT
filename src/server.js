/**
 * server.js
 * 轻量 Node.js 服务器
 * - 提供前端静态文件服务
 * - 提供 /api/compile-ink 接口：将 Ink 源码编译为 inkjs JSON
 */

import { createServer } from 'http'
import { readFileSync, existsSync } from 'fs'
import { join, extname } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { execSync } from 'child_process'
import { tmpdir } from 'os'
import { writeFileSync, unlinkSync } from 'fs'
import { randomUUID } from 'crypto'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

const PORT = process.env.PORT || 3000

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.svg':  'image/svg+xml',
  '.ogg':  'audio/ogg',
  '.mp3':  'audio/mpeg',
  '.woff2':'font/woff2',
  '.ico':  'image/x-icon'
}

function serveStatic(res, filePath) {
  if (!existsSync(filePath)) return false
  const ext = extname(filePath)
  const mime = MIME[ext] || 'application/octet-stream'
  const content = readFileSync(filePath)
  res.writeHead(200, { 'Content-Type': mime })
  res.end(content)
  return true
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*'
  })
  res.end(body)
}

// 编译 Ink → JSON
// 依赖：inklecate（官方命令行编译器）或 inkjs 的 compiler
function compileInkSource(source) {
  // 方案一：使用 inklecate（需要安装 Mono 或 .NET）
  // 方案二：使用 inkjs 的内置编译器（推荐）
  try {
    const { Compiler } = require('inkjs/full')
    const compiler = new Compiler(source)
    return compiler.Compile().ToJson()
  } catch {
    // 动态 import fallback
    const tmp = join(tmpdir(), `${randomUUID()}.ink`)
    writeFileSync(tmp, source, 'utf-8')
    try {
      const out = execSync(`npx inkjs-compiler "${tmp}"`, { encoding: 'utf-8' })
      unlinkSync(tmp)
      return JSON.parse(out)
    } catch (e) {
      unlinkSync(tmp)
      throw new Error('Ink 编译失败: ' + e.message)
    }
  }
}

// ─────────────────────────────────────────────────────────
// HTTP 服务器
// ─────────────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const pathname = url.pathname

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' })
    res.end()
    return
  }

  // API: 编译 Ink 脚本
  if (pathname === '/api/compile-ink' && req.method === 'POST') {
    let body = ''
    req.on('data', d => body += d)
    req.on('end', () => {
      try {
        const { source } = JSON.parse(body)
        if (!source) return sendJson(res, 400, { error: '缺少 source 参数' })
        const inkJson = compileInkSource(source)
        sendJson(res, 200, inkJson)
      } catch (e) {
        sendJson(res, 500, { error: e.message })
      }
    })
    return
  }

  // 静态文件服务
  let filePath
  if (pathname === '/' || pathname === '/index.html') {
    filePath = join(ROOT, 'index.html')
  } else {
    filePath = join(ROOT, pathname)
  }

  if (!serveStatic(res, filePath)) {
    // SPA fallback
    const indexPath = join(ROOT, 'index.html')
    if (existsSync(indexPath)) {
      const content = readFileSync(indexPath)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(content)
    } else {
      res.writeHead(404)
      res.end('Not Found')
    }
  }
})

server.listen(PORT, () => {
  console.log(`\n🎭 AI 视觉小说引擎已启动`)
  console.log(`   http://localhost:${PORT}\n`)
})
