import { defineConfig } from 'vite'
import { createReadStream, existsSync, writeFileSync, readdirSync, readFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import bcrypt from 'bcryptjs'
import { signToken, extractUserFromRawReq } from './src/auth/middleware.js'
import { userDb, storyDb, chapterDb, saveDb } from './src/db/database.js'

const STORIES_DIR = join(process.cwd(), 'stories')
mkdirSync(STORIES_DIR, { recursive: true })

function sendJson(res, status, data) {
  const body = typeof data === 'string' ? data : JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,x-auth-token'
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

/** 从 dev 请求里提取登录用户，未登录返回 null */
function devExtractUser(req) {
  return extractUserFromRawReq(req)
}

/** 需要登录，未登录直接 401 */
function devRequireAuth(req, res) {
  const user = devExtractUser(req)
  if (!user) {
    sendJson(res, 401, { error: '请先登录' })
    return null
  }
  return user
}

export default defineConfig({
  root: '.',
  publicDir: 'public',
  base: process.env.VITE_BASE || '/',
  plugins: [
    {
      name: 'dev-api',
      configureServer(server) {

        // CORS preflight
        server.middlewares.use((req, res, next) => {
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-auth-token')
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
          next()
        })

        // ── /api/auth/register ── 已禁用，账号由管理员内置
        server.middlewares.use('/api/auth/register', (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()
          sendJson(res, 403, { error: '注册已关闭，请联系管理员获取账号' })
        })

        // ── /api/auth/login ───────────────────────────────────
        server.middlewares.use('/api/auth/login', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()
          const body = await readBody(req)
          try {
            const { username, password } = JSON.parse(body)
            if (!username || !password) return sendJson(res, 400, { error: '用户名和密码不能为空' })
            const user = userDb.findByUsername(username)
            if (!user) return sendJson(res, 401, { error: '用户名或密码错误' })
            const match = await bcrypt.compare(password, user.password)
            if (!match) return sendJson(res, 401, { error: '用户名或密码错误' })
            const token = signToken({ id: user.id, username: user.username, role: user.role })
            sendJson(res, 200, { token, user: { id: user.id, username: user.username, role: user.role } })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/auth/me ──────────────────────────────────────
        server.middlewares.use('/api/auth/me', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'GET') return next()
          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '未登录' })
            const { userDb: _u } = await import('./src/db/database.js')
            const dbUser = _u.findById(user.id)
            if (!dbUser) return sendJson(res, 404, { error: '用户不存在' })
            sendJson(res, 200, { user: dbUser })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/compile-ink ──────────────────────────────────
        server.middlewares.use('/api/compile-ink', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

          const body = await readBody(req)
          try {
            const { source } = JSON.parse(body)
            if (!source) throw new Error('缺少 source 字段')

            const fixedSource = source
              .replace(/(#\s*scene:\s*)(\d+)/g, '$1scene_$2')
              .replace(/(#\s*character:\s*)(\d+)/g, '$1char_$2')
              .replace(/^((?!\s*\*\s)(?!\s*->\s*\w)(?!\s*===).+?)\s+(-> \w+)\s*$/gm, '$1\n$2')
              .replace(/(===\s*\w+\s*===)[ \t]+(->\s*\w+)/g, '$1\n$2')
              .replace(/(===\s*\w+\s*===)\s*$/, '$1\n-> DONE\n')
              .replace(/(===\s*\w+\s*===\s*\n)(\s*)(===)/gm, '$1-> DONE\n\n$2$3')

            const assignedVars = [...fixedSource.matchAll(/^~\s*(\w+)\s*=/gm)].map(m => m[1])
            const declaredVars = new Set([...fixedSource.matchAll(/^VAR\s+(\w+)\s*=/gm)].map(m => m[1]))
            const missingVars  = [...new Set(assignedVars)].filter(v => !declaredVars.has(v))
            let compileSrc = fixedSource
            if (missingVars.length > 0) {
              compileSrc = missingVars.map(v => `VAR ${v} = ""`).join('\n') + '\n' + fixedSource
            }

            const { Compiler } = await import('inkjs/full')
            const compileErrors = []
            const compiler = new Compiler(compileSrc, {
              errorHandler: (msg, type) => { if (type === 2) compileErrors.push(msg) }
            })
            const story = compiler.Compile()
            if (compileErrors.length > 0) {
              sendJson(res, 500, { error: compileErrors.join('; '), compileErrors })
              return
            }
            sendJson(res, 200, story.ToJson())
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/save-story ───────────────────────────────────
        server.middlewares.use('/api/save-story', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

          const body = await readBody(req)
          try {
            const { worldJson, inkScript } = JSON.parse(body)
            if (!worldJson || !inkScript) throw new Error('缺少 worldJson 或 inkScript')

            const title = worldJson.meta?.title || 'story'
            const slug  = title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '_').slice(0, 30) + '_' + Date.now()

            const startKnotMatch  = inkScript.match(/^===\s*(\w+)\s*===/m)
            const hasTopLevelDivert = /^->\s*\w+/m.test(inkScript)
            let fixedScript = inkScript
            if (startKnotMatch && !hasTopLevelDivert) {
              const firstKnot = startKnotMatch[1]
              const insertIdx = inkScript.indexOf(`=== ${firstKnot}`)
              fixedScript = inkScript.slice(0, insertIdx) + `-> ${firstKnot}\n\n` + inkScript.slice(insertIdx)
            }

            fixedScript = fixedScript
              .replace(/(#\s*scene:\s*)(\d+)/g, '$1scene_$2')
              .replace(/(#\s*character:\s*)(\d+)/g, '$1char_$2')
              .replace(/^((?!\s*\*\s)(?!\s*->\s*\w)(?!\s*===).+?)\s+(-> \w+)\s*$/gm, '$1\n$2')
              .replace(/(===\s*\w+\s*===)[ \t]+(->\s*\w+)/g, '$1\n$2')
              .replace(/(===\s*\w+\s*===)\s*$/, '$1\n-> DONE\n')
              .replace(/(===\s*\w+\s*===\s*\n)(\s*)(===)/gm, '$1-> DONE\n\n$2$3')

            const assignedVars2 = [...fixedScript.matchAll(/^~\s*(\w+)\s*=/gm)].map(m => m[1])
            const declaredVars2 = new Set([...fixedScript.matchAll(/^VAR\s+(\w+)\s*=/gm)].map(m => m[1]))
            const missingVars2  = [...new Set(assignedVars2)].filter(v => !declaredVars2.has(v))
            if (missingVars2.length > 0) {
              fixedScript = missingVars2.map(v => `VAR ${v} = ""`).join('\n') + '\n' + fixedScript
            }

            const { Compiler } = await import('inkjs/full')
            let story
            try {
              const compileErrors = []
              const compiler = new Compiler(fixedScript, {
                errorHandler: (msg, type) => { if (type === 2) compileErrors.push(msg) }
              })
              story = compiler.Compile()
              if (compileErrors.length > 0) {
                const preview = fixedScript.split('\n').slice(0, 40).join('\n')
                sendJson(res, 500, { error: `Ink 编译失败: ${compileErrors.join('; ')}`, inkPreview: preview, compileErrors })
                return
              }
            } catch (compileErr) {
              const preview = fixedScript.split('\n').slice(0, 40).join('\n')
              sendJson(res, 500, { error: `Ink 编译失败: ${compileErr.message}`, inkPreview: preview })
              return
            }
            const inkJsonStr = story.ToJson()

            // ── 写入文件系统（dev 模式下同时保存文件）
            writeFileSync(join(STORIES_DIR, `${slug}.world.json`), JSON.stringify(worldJson, null, 2), 'utf-8')
            writeFileSync(join(STORIES_DIR, `${slug}.ink.json`), inkJsonStr, 'utf-8')
            writeFileSync(join(STORIES_DIR, `${slug}.ink`), fixedScript, 'utf-8')

            // ── 如果登录了，同时存数据库
            const currentUser = devExtractUser(req)
            let storyId = null
            if (currentUser) {
              try {
                storyId = storyDb.create({
                  userId:    currentUser.id,
                  slug,
                  title,
                  worldJson,
                  inkScript: fixedScript,
                  inkJson:   inkJsonStr
                })
              } catch { /* 若已存在则忽略 */ }
            }

            sendJson(res, 200, { slug, inkJson: JSON.parse(inkJsonStr), storyId })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/generate-chapter ─────────────────────────────
        server.middlewares.use('/api/generate-chapter', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { chapterNum, worldJson, prevSummary, choiceMade, apiKey, slug, currentScript } = JSON.parse(body)
            if (!chapterNum || !worldJson) throw new Error('缺少 chapterNum 或 worldJson')
            if (!apiKey) throw new Error('缺少 apiKey')

            const { generateChapter } = await import('./src/ai/generate.js')
            const chunkScript = await generateChapter({
              chapterNum,
              worldJson,
              prevSummary: prevSummary || '',
              choiceMade:  choiceMade  || '（玩家尚未选择）',
              apiKey,
              onProgress: () => {}
            })

            // 拼接并修复
            const fullScript = (currentScript || '').trimEnd() + '\n\n' + chunkScript.trim()
            const fixedFull  = fullScript
              .replace(/(#\s*scene:\s*)(\d+)/g, '$1scene_$2')
              .replace(/(#\s*character:\s*)(\d+)/g, '$1char_$2')
              .replace(/^((?!\s*\*\s)(?!\s*->\s*\w)(?!\s*===).+?)\s+(-> \w+)\s*$/gm, '$1\n$2')
              .replace(/(===\s*\w+\s*===)[ \t]+(->\s*\w+)/g, '$1\n$2')
              .replace(/(===\s*\w+\s*===)\s*$/, '$1\n-> DONE\n')
              .replace(/(===\s*\w+\s*===\s*\n)(\s*)(===)/gm, '$1-> DONE\n\n$2$3')

            const aVars = [...fixedFull.matchAll(/^~\s*(\w+)\s*=/gm)].map(m => m[1])
            const dVars = new Set([...fixedFull.matchAll(/^VAR\s+(\w+)\s*=/gm)].map(m => m[1]))
            const mVars = [...new Set(aVars)].filter(v => !dVars.has(v))
            const compileSrc = mVars.length > 0
              ? mVars.map(v => `VAR ${v} = ""`).join('\n') + '\n' + fixedFull
              : fixedFull

            const { Compiler } = await import('inkjs/full')
            const errs = []
            const compiler = new Compiler(compileSrc, {
              errorHandler: (msg, type) => { if (type === 2) errs.push(msg) }
            })
            const story = compiler.Compile()

            let inkJsonStr = null
            if (errs.length === 0) {
              inkJsonStr = story.ToJson()
              // ── 写文件系统（dev 模式）
              if (slug) {
                try {
                  const slugPath = join(STORIES_DIR, slug)
                  writeFileSync(`${slugPath}.ink`, compileSrc, 'utf-8')
                  writeFileSync(`${slugPath}.ink.json`, inkJsonStr, 'utf-8')
                } catch (e) {
                  console.warn('[generate-chapter] 写文件失败:', e.message)
                }
              }
            }

            // ── 持久化到数据库（如果登录了）
            const currentUser = devExtractUser(req)
            if (currentUser && slug && inkJsonStr) {
              try {
                const dbStory = storyDb.findByUserIdAndSlug(currentUser.id, slug)
                if (dbStory) {
                  chapterDb.upsert({
                    storyId:     dbStory.id,
                    chapterNum,
                    chunkScript,
                    fullScript:  compileSrc,
                    fullInkJson: inkJsonStr
                  })
                  storyDb.updateScript(dbStory.id, compileSrc, inkJsonStr)
                }
              } catch (e) {
                console.warn('[generate-chapter] DB 持久化失败:', e.message)
              }
            }

            sendJson(res, 200, { chunkScript, inkJsonStr, compileErrors: errs })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/vip/stories/:slug  加载 VIP 故事 ────────────
        server.middlewares.use('/api/vip/stories', async (req, res, next) => {
          // 只处理 /api/vip/stories/<slug>
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })

            const slug  = decodeURIComponent(req.url.replace(/^\//, ''))
            const story = storyDb.findByUserIdAndSlug(user.id, slug)
            if (!story) return sendJson(res, 404, { error: '故事不存在' })

            const latestChapter  = chapterDb.getLatestChapter(story.id)
            const currentScript  = latestChapter ? latestChapter.full_script   : story.ink_script
            const currentInkJson = latestChapter ? latestChapter.full_ink_json : story.ink_json

            sendJson(res, 200, {
              slug:       story.slug,
              title:      story.title,
              worldJson:  JSON.parse(story.world_json),
              inkJson:    JSON.parse(currentInkJson),
              inkScript:  currentScript,
              storyId:    story.id,
              maxChapter: latestChapter ? latestChapter.chapter_num : 1
            })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/vip/save  存档 ───────────────────────────────
        server.middlewares.use('/api/vip/save', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })

            const { slug, inkState, checkpoints, lastScene, lastText, idSeq, currentScript } = JSON.parse(body)
            if (!slug) return sendJson(res, 400, { error: '缺少 slug' })

            const dbStory = storyDb.findByUserIdAndSlug(user.id, slug)
            if (!dbStory) return sendJson(res, 404, { error: '故事不存在' })

            saveDb.upsert({ userId: user.id, storyId: dbStory.id, inkState, checkpoints, lastScene, lastText, idSeq, currentScript })
            sendJson(res, 200, { ok: true })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/vip/load/:slug  读档 ─────────────────────────
        server.middlewares.use('/api/vip/load', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })

            const slug    = decodeURIComponent(req.url.replace(/^\//, ''))
            const dbStory = storyDb.findByUserIdAndSlug(user.id, slug)
            if (!dbStory) return sendJson(res, 404, { error: '故事不存在' })

            const save = saveDb.find(user.id, dbStory.id)
            if (!save) return sendJson(res, 404, { error: '没有存档' })

            sendJson(res, 200, {
              inkState:      JSON.parse(save.ink_state),
              checkpoints:   JSON.parse(save.checkpoints),
              lastScene:     save.last_scene,
              lastText:      save.last_text,
              idSeq:         save.id_seq,
              currentScript: save.current_script,
              savedAt:       save.saved_at
            })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/stories ──────────────────────────────────────
        server.middlewares.use('/api/stories', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'GET') return next()

          try {
            const files      = readdirSync(STORIES_DIR)
            const worldFiles = files.filter(f => f.endsWith('.world.json'))

            const builtinList = worldFiles.map(f => {
              try {
                const world       = JSON.parse(readFileSync(join(STORIES_DIR, f), 'utf-8'))
                const slug        = f.replace('.world.json', '')
                const inkJsonPath = join(STORIES_DIR, `${slug}.ink.json`)
                return {
                  slug,
                  title:       world.meta?.title       || slug,
                  description: world.meta?.description || '',
                  author:      world.meta?.author      || '',
                  hasInk:      existsSync(inkJsonPath),
                  createdAt:   (() => { const ts = parseInt(slug.split('_').pop()); return isNaN(ts) ? null : ts })(),
                  source:      'builtin'
                }
              } catch { return null }
            }).filter(Boolean)

            // VIP 生成故事（数据库）
            let dbStories = []
            try {
              dbStories = storyDb.listAll().map(s => {
                const world = JSON.parse(s.world_json)
                return {
                  slug:        s.slug,
                  title:       s.title,
                  description: world.meta?.description || '',
                  author:      s.username,
                  hasInk:      true,
                  createdAt:   s.created_at * 1000,
                  source:      'vip',
                  userId:      s.user_id
                }
              })
            } catch { /* db 未初始化时忽略 */ }

            const list = [...dbStories, ...builtinList]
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

        // ── /stories/*  静态文件 ──────────────────────────────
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
  server: { port: 5173 },

  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'terser',
    terserOptions: {
      compress: { drop_console: true, drop_debugger: true, passes: 2 },
      mangle: { toplevel: true, keep_classnames: true, keep_fnames: false },
      format: { comments: false }
    },
    rollupOptions: {
      output: {
        entryFileNames:  'assets/[hash].js',
        chunkFileNames:  'assets/[hash].js',
        assetFileNames:  'assets/[hash].[ext]',
        manualChunks(id) {
          if (id.includes('inkjs')) return 'ink-runtime'
          if (id.includes('/ai/generate')) return 'ai-gen'
          if (id.includes('node_modules')) return 'vendor'
        }
      }
    }
  }
})
