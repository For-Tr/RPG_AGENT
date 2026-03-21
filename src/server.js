/**
 * server.js
 * 生产环境服务器（Express）
 * - 提供 dist/ 前端静态文件，挂载在 /mvp/ 下
 * - 提供 /mvp/api/stories        GET  故事库列表
 * - 提供 /mvp/stories/*          GET  故事 JSON 文件
 *
 * 注：/api/save-story 和 /api/compile-ink 仅在 dev 环境（vite.config.js）提供，
 *     生产服务器不暴露任何 AI 相关接口。
 *
 * 启动：node src/server.js
 * 环境变量：
 *   PORT=3000        监听端口（默认 3000）
 *   STORIES_DIR      故事存储目录（默认 <项目根>/stories）
 */

import express from 'express'
import { createReadStream, existsSync, readdirSync, readFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT        = join(__dirname, '..')
const DIST        = join(ROOT, 'dist')
const STORIES_DIR = process.env.STORIES_DIR || join(ROOT, 'stories')
const PORT        = process.env.PORT || 3000
const BASE        = '/mvp'

mkdirSync(STORIES_DIR, { recursive: true })

const app = express()

// ── 中间件 ────────────────────────────────────────────────

app.use(express.json({ limit: '2mb' }))

// CORS
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

// ── /mvp/api/stories  GET ─────────────────────────────────

app.get(`${BASE}/api/stories`, (req, res) => {
  try {
    const files      = readdirSync(STORIES_DIR)
    const worldFiles = files.filter(f => f.endsWith('.world.json'))

    const list = worldFiles.map(f => {
      try {
        const world       = JSON.parse(readFileSync(join(STORIES_DIR, f), 'utf-8'))
        const slug        = f.replace('.world.json', '')
        const inkJsonPath = join(STORIES_DIR, `${slug}.ink.json`)
        const ts          = parseInt(slug.split('_').pop())
        return {
          slug,
          title:       world.meta?.title       || slug,
          description: world.meta?.description || '',
          author:      world.meta?.author      || '',
          hasInk:      existsSync(inkJsonPath),
          createdAt:   isNaN(ts) ? null : ts
        }
      } catch { return null }
    }).filter(Boolean)

    list.sort((a, b) => {
      if (a.createdAt === null && b.createdAt === null) return 0
      if (a.createdAt === null) return 1
      if (b.createdAt === null) return -1
      return b.createdAt - a.createdAt
    })

    res.json(list)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── /mvp/stories/*  静态故事文件 ─────────────────────────

app.get(`${BASE}/stories/*`, (req, res) => {
  const filePath = join(STORIES_DIR, decodeURIComponent(req.params[0]))
  if (!existsSync(filePath)) return res.status(404).json({ error: 'Not found' })

  const mime = filePath.endsWith('.json') ? 'application/json' : 'text/plain'
  res.setHeader('Content-Type', mime)
  createReadStream(filePath).pipe(res)
})

// ── 前端静态文件（dist/），挂载在 /mvp/ ──────────────────

if (existsSync(DIST)) {
  app.use(BASE, express.static(DIST))
  // SPA fallback：所有 /mvp/* 未匹配的路径都返回 index.html
  app.get(`${BASE}/*`, (req, res) => {
    res.sendFile(join(DIST, 'index.html'))
  })
} else {
  app.get(BASE, (req, res) => {
    res.status(503).send('前端尚未构建，请先运行 npm run build')
  })
}

// ── 启动 ──────────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🎭 视觉小说引擎已启动`)
  console.log(`   http://0.0.0.0:${PORT}${BASE}`)
  console.log(`   故事目录: ${STORIES_DIR}\n`)
})
