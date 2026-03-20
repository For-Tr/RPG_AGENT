import { defineConfig } from 'vite'
import { createReadStream, existsSync, writeFileSync, readdirSync, readFileSync, mkdirSync } from 'fs'
import { join } from 'path'

const STORIES_DIR = join(process.cwd(), 'stories')

// 确保 stories 目录存在
mkdirSync(STORIES_DIR, { recursive: true })

function sendJson(res, status, data) {
  const body = typeof data === 'string' ? data : JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*'
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => resolve(body))
  })
}

export default defineConfig({
  root: '.',
  publicDir: 'public',
  plugins: [
    {
      name: 'dev-api',
      configureServer(server) {

        // ── /api/compile-ink ──────────────────────────────────
        // 编译 Ink 源码，仅返回 JSON，不存储
        server.middlewares.use('/api/compile-ink', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

          const body = await readBody(req)
          try {
            const { source } = JSON.parse(body)
            if (!source) throw new Error('缺少 source 字段')

            const { Compiler } = await import('inkjs/full')
            const compiler = new Compiler(source)
            const story = compiler.Compile()
            sendJson(res, 200, story.ToJson())
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/save-story ───────────────────────────────────
        // 保存 AI 生成的故事（world.json + ink.json）到 stories/ 目录
        server.middlewares.use('/api/save-story', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

          const body = await readBody(req)
          try {
            const { worldJson, inkScript } = JSON.parse(body)
            if (!worldJson || !inkScript) throw new Error('缺少 worldJson 或 inkScript')

            // 用时间戳生成唯一 slug
            const title = worldJson.meta?.title || 'story'
            const slug = title
              .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '_')
              .slice(0, 30) + '_' + Date.now()

            // 自动修复：若脚本缺少顶层跳转入口，自动补全
            const startKnotMatch = inkScript.match(/^===\s*(\w+)\s*===/m)
            const hasTopLevelDivert = /^->\s*\w+/m.test(inkScript)
            let fixedScript = inkScript
            if (startKnotMatch && !hasTopLevelDivert) {
              const firstKnot = startKnotMatch[1]
              // 在最后一行 VAR 声明之后插入跳转（找到第一个 === 之前的位置）
              const insertIdx = inkScript.indexOf(`=== ${firstKnot}`)
              fixedScript = inkScript.slice(0, insertIdx) + `-> ${firstKnot}\n\n` + inkScript.slice(insertIdx)
            }

            // 编译 Ink → JSON
            const { Compiler } = await import('inkjs/full')
            const compiler = new Compiler(fixedScript)
            const story = compiler.Compile()
            const inkJsonStr = story.ToJson()

            // 写入文件
            writeFileSync(join(STORIES_DIR, `${slug}.world.json`), JSON.stringify(worldJson, null, 2), 'utf-8')
            writeFileSync(join(STORIES_DIR, `${slug}.ink.json`), inkJsonStr, 'utf-8')
            writeFileSync(join(STORIES_DIR, `${slug}.ink`), inkScript, 'utf-8')

            sendJson(res, 200, { slug, inkJson: JSON.parse(inkJsonStr) })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/stories ──────────────────────────────────────
        // 返回所有已保存故事的 meta 列表
        server.middlewares.use('/api/stories', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'GET') return next()

          try {
            const files = readdirSync(STORIES_DIR)
            const worldFiles = files.filter(f => f.endsWith('.world.json'))

            const list = worldFiles.map(f => {
              try {
                const world = JSON.parse(readFileSync(join(STORIES_DIR, f), 'utf-8'))
                const slug = f.replace('.world.json', '')
                const inkJsonPath = join(STORIES_DIR, `${slug}.ink.json`)
                return {
                  slug,
                  title: world.meta?.title || slug,
                  description: world.meta?.description || '',
                  author: world.meta?.author || '',
                  hasInk: existsSync(inkJsonPath),
                  createdAt: (() => {
                    // 从 slug 末尾提取时间戳，内置故事没有时间戳
                    const ts = parseInt(slug.split('_').pop())
                    return isNaN(ts) ? null : ts
                  })()
                }
              } catch {
                return null
              }
            }).filter(Boolean)

            // 按创建时间降序，内置故事（无时间戳）排在最后
            list.sort((a, b) => {
              if (a.createdAt === null && b.createdAt === null) return 0
              if (a.createdAt === null) return 1
              if (b.createdAt === null) return -1
              return b.createdAt - a.createdAt
            })

            sendJson(res, 200, list)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /stories/* ────────────────────────────────────────
        // 静态文件服务
        server.middlewares.use('/stories', (req, res, next) => {
          const filePath = join(STORIES_DIR, decodeURIComponent(req.url))
          if (existsSync(filePath)) {
            const mime = filePath.endsWith('.json') ? 'application/json' : 'text/plain'
            res.setHeader('Content-Type', mime)
            res.setHeader('Access-Control-Allow-Origin', '*')
            createReadStream(filePath).pipe(res)
          } else {
            next()
          }
        })
      }
    }
  ],
  server: {
    port: 5173
  },
  build: {
    outDir: 'dist'
  }
})
