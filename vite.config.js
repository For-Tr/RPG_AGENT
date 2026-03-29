import { defineConfig } from 'vite'
import { createReadStream, existsSync, writeFileSync, readdirSync, readFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { createRequire } from 'module'
import bcrypt from 'bcryptjs'
import { signToken, extractUserFromRawReq } from './src/auth/middleware.js'
import { userDb, storyDb, chapterDb, saveDb, gameSceneDb, worldGameDb } from './src/db/database.js'

// 用 Node 原生 require 加载 inkjs/full，绕过 Vite 的 transform pipeline
// 避免 Vite 对 CJS 包的 ESM 转换破坏 Compiler 内部原型链（导致 t.Find is not a function）
const _require = createRequire(import.meta.url)
function getInkCompiler() {
  const inkFull = _require('inkjs/full')
  // CJS 包可能以 module.exports.Compiler 或 module.exports.default.Compiler 导出
  return inkFull.Compiler || inkFull.default?.Compiler
}

const STORIES_DIR = join(process.cwd(), 'stories')
mkdirSync(STORIES_DIR, { recursive: true })

/**
 * Ink 脚本清洗 & 修复（服务端版）
 * 与 generate.js > sanitizeChapterScript 保持同步
 */
function fixInkScript(script) {
  return script
    // ── 修复 0：~ if / ~ else / ~ endif → Ink 条件块语法 ─────────────
    .replace(
      /^([ \t]*)~[ \t]+if[ \t]+(.+?)\n([\s\S]*?)^[ \t]*~[ \t]+else[ \t]*\n([\s\S]*?)^[ \t]*~[ \t]+endif[ \t]*$/gm,
      (_, indent, cond, thenBody, elseBody) => {
        const thenLines = thenBody.replace(/^/gm, indent + '    ').trimEnd()
        const elseLines = elseBody.replace(/^/gm, indent + '    ').trimEnd()
        return `${indent}{ ${cond.trim()}:\n${thenLines}\n${indent}- else:\n${elseLines}\n${indent}}`
      }
    )
    .replace(
      /^([ \t]*)~[ \t]+if[ \t]+(.+?)\n([\s\S]*?)^[ \t]*~[ \t]+endif[ \t]*$/gm,
      (_, indent, cond, thenBody) => {
        const thenLines = thenBody.replace(/^/gm, indent + '    ').trimEnd()
        return `${indent}{ ${cond.trim()}:\n${thenLines}\n${indent}}`
      }
    )
    // ── 修复 1：scene/character key 用数字索引 ──────────────────────
    .replace(/(#\s*scene:\s*)(\d+)/g, '$1scene_$2')
    .replace(/(#\s*character:\s*)(\d+)/g, '$1char_$2')
    // ── 修复 2：台词行末尾 inline 跳转 → 拆到下一行 ─────────────────
    .replace(/^((?!\s*\*\s)(?!\s*->\s*\w)(?!\s*===).+?)\s+(-> \w+)\s*$/gm, '$1\n$2')
    // ── 修复 3：=== knot === 和跳转写在同一行 ───────────────────────
    .replace(/(===\s*\w+\s*===)[ \t]+(->\s*\w+)/g, '$1\n$2')
    // ── 修复 4：最后一个 knot 缺少 -> DONE ──────────────────────────
    .replace(/(===\s*\w+\s*===)\s*$/, '$1\n-> DONE\n')
    .replace(/(===\s*\w+\s*===\s*\n)(\s*)(===)/gm, '$1-> DONE\n\n$2$3')
    // ── 修复 5：多余空行 ─────────────────────────────────────────────
    .replace(/\n{3,}/g, '\n\n')
}

/**
 * 自动补全缺失 VAR 声明
 * 扫描：1) ~ var = 赋值语句  2) { var == / { var: 条件读取  3) 引擎内置变量（game_result/game_data）
 */
const ENGINE_VARS = ['game_result', 'game_data']
function autoFillVars(script) {
  const dVars = new Set([...script.matchAll(/^VAR\s+(\w+)\s*=/gm)].map(m => m[1]))
  // 赋值语句中的变量（~ var = ...）
  const aVars = [...script.matchAll(/^~\s*(\w+)\s*=/gm)].map(m => m[1])
  // 条件读取中的变量（{ var == / { var: ...），过滤掉 Ink 关键字
  const INK_KEYWORDS = new Set(['true','false','not','and','or','else','END','DONE','return','temp','ref'])
  const cVars = [...script.matchAll(/\{\s*([a-zA-Z_]\w*)\s*(?:==|!=|>=|<=|>|<|:)/g)]
    .map(m => m[1])
    .filter(v => !INK_KEYWORDS.has(v))
  // 引擎内置变量
  const allMissing = [...new Set([...aVars, ...cVars, ...ENGINE_VARS])]
    .filter(v => !dVars.has(v))
  if (allMissing.length === 0) return script
  return allMissing.map(v => `VAR ${v} = ""`).join('\n') + '\n' + script
}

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

            const Compiler = getInkCompiler()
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

            const Compiler = getInkCompiler()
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

        // ── /api/vip/save-story  VIP 保存故事（需要登录）────────
        server.middlewares.use('/api/vip/save-story', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
          if (req.method !== 'POST') return next()

          const user = devExtractUser(req)
          if (!user) return sendJson(res, 401, { error: '请先登录' })

          const body = await readBody(req)
          try {
            const { worldJson, inkScript, inkJson, slug } = JSON.parse(body)
            if (!worldJson || !inkScript) throw new Error('缺少 worldJson 或 inkScript')

            const wj = typeof worldJson === 'object' ? worldJson : JSON.parse(worldJson)
            const title = wj.meta?.title || '无题'
            const finalSlug = slug || (title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '_').slice(0, 30) + '_' + Date.now())

            const inkScriptStr = typeof inkScript === 'string' ? inkScript : JSON.stringify(inkScript)
            const inkJsonStr   = typeof inkJson   === 'string' ? inkJson   : (inkJson ? JSON.stringify(inkJson) : null)

            // ── 同时写文件系统（dev 模式）
            try {
              writeFileSync(join(STORIES_DIR, `${finalSlug}.world.json`), JSON.stringify(wj, null, 2), 'utf-8')
              writeFileSync(join(STORIES_DIR, `${finalSlug}.ink`), inkScriptStr, 'utf-8')
              if (inkJsonStr) writeFileSync(join(STORIES_DIR, `${finalSlug}.ink.json`), inkJsonStr, 'utf-8')
            } catch (e) {
              console.warn('[vip/save-story] 写文件失败:', e.message)
            }

            // ── 检查是否已存在（同 slug 则更新）
            const existing = storyDb.findByUserIdAndSlug(user.id, finalSlug)
            if (existing) {
              storyDb.updateScript(existing.id, inkScriptStr, inkJsonStr)
              return sendJson(res, 200, { slug: finalSlug, storyId: existing.id })
            }

            const storyId = storyDb.create({
              userId:    user.id,
              slug:      finalSlug,
              title,
              worldJson: wj,
              inkScript: inkScriptStr,
              inkJson:   inkJsonStr
            })

            sendJson(res, 200, { slug: finalSlug, storyId })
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
            const { chapterNum, worldJson, prevSummary, choiceMade, storyHistory, apiKey, slug, currentScript } = JSON.parse(body)
            if (!chapterNum || !worldJson) throw new Error('缺少 chapterNum 或 worldJson')
            if (!apiKey) throw new Error('缺少 apiKey')

            const { generateChapter } = await import('./src/ai/generate.js')
            const chunkScript = await generateChapter({
              chapterNum,
              worldJson,
              prevSummary: prevSummary || '',
              choiceMade:  choiceMade  || '（玩家尚未选择）',
              storyHistory: storyHistory || [],
              apiKey,
              onProgress: () => {}
            })

            // 拼接并修复
            const rawFull2 = (currentScript || '').trimEnd() + '\n\n' + chunkScript.trim()
            const fixedFull = fixInkScript(rawFull2)
            const compileSrc = autoFillVars(fixedFull)

            const Compiler = getInkCompiler()
            const errs = []
            let story
            try {
              const compiler = new Compiler(compileSrc, {
                errorHandler: (msg, type) => { if (type === 2) errs.push(msg) }
              })
              story = compiler.Compile()
            } catch (compileEx) {
              const compileErrors = errs.length > 0 ? errs : [compileEx.message]
              console.error('[generate-chapter] 编译异常:', compileEx.message)
              console.error('[generate-chapter] 脚本片段（末200字）:', compileSrc.slice(-200))
              return sendJson(res, 500, {
                error: `Ink 编译失败: ${compileEx.message}`,
                compileErrors,
                chunkScript,
                compileSrc: compileSrc.slice(-500)
              })
            }

            let inkJsonStr = null
            if (!errs.length && story) {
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

            // 返回 compileSrc（服务端拼接+修复后的完整脚本），客户端用它更新 currentScript
            // 避免客户端自己拼接与服务端不一致
            sendJson(res, 200, { chunkScript, inkJsonStr, compileSrc, compileErrors: errs })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/vip/generate-chapter  VIP 生成章节（需要登录）─
        server.middlewares.use('/api/vip/generate-chapter', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
          if (req.method !== 'POST') return next()

          const user = devExtractUser(req)
          if (!user) return sendJson(res, 401, { error: '请先登录' })

          const body = await readBody(req)
          try {
            const { chapterNum, worldJson, prevSummary, choiceMade, storyHistory, apiKey, slug, currentScript } = JSON.parse(body)
            if (!chapterNum || !worldJson) throw new Error('缺少 chapterNum 或 worldJson')
            if (!apiKey) throw new Error('缺少 apiKey')

            const { generateChapter } = await import('./src/ai/generate.js')
            const chunkScript = await generateChapter({
              chapterNum,
              worldJson,
              prevSummary: prevSummary || '',
              choiceMade:  choiceMade  || '（玩家尚未选择）',
              storyHistory: storyHistory || [],
              apiKey,
              onProgress: () => {}
            })

            // 拼接并修复
            const rawFull = (currentScript || '').trimEnd() + '\n\n' + chunkScript.trim()
            const fixedFull = fixInkScript(rawFull)
            const compileSrc = autoFillVars(fixedFull)

            const Compiler = getInkCompiler()
            const errs = []
            let story
            try {
              const compiler = new Compiler(compileSrc, {
                errorHandler: (msg, type) => { if (type === 2) errs.push(msg) }
              })
              story = compiler.Compile()
            } catch (compileEx) {
              // Compiler.Compile() 有时直接抛异常（严重语法错误），把详细信息一并返回
              const compileErrors = errs.length > 0 ? errs : [compileEx.message]
              console.error('[vip/generate-chapter] 编译异常:', compileEx.message)
              console.error('[vip/generate-chapter] 脚本片段（末200字）:', compileSrc.slice(-200))
              return sendJson(res, 500, {
                error: `Ink 编译失败: ${compileEx.message}`,
                compileErrors,
                chunkScript,    // 返回 chunk 方便调试
                compileSrc: compileSrc.slice(-500)  // 只返回末尾500字，避免响应过大
              })
            }

            if (errs.length > 0) {
              console.warn('[vip/generate-chapter] 编译警告:', errs)
            }

            let inkJsonStr = null
            if (!errs.length && story) {
              inkJsonStr = story.ToJson()
              // ── 写文件系统（dev 模式）
              if (slug) {
                try {
                  const slugPath = join(STORIES_DIR, slug)
                  writeFileSync(`${slugPath}.ink`, compileSrc, 'utf-8')
                  writeFileSync(`${slugPath}.ink.json`, inkJsonStr, 'utf-8')
                } catch (e) {
                  console.warn('[vip/generate-chapter] 写文件失败:', e.message)
                }
              }
            }

            // ── 持久化到数据库
            if (slug && inkJsonStr) {
              try {
                const dbStory = storyDb.findByUserIdAndSlug(user.id, slug)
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
                console.warn('[vip/generate-chapter] DB 持久化失败:', e.message)
              }
            }

            sendJson(res, 200, { chunkScript, inkJsonStr, compileSrc, compileErrors: errs })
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

            const sceneCaches = gameSceneDb.listByStory(story.id)
            const sceneCache  = {}
            for (const sc of sceneCaches) sceneCache[sc.cache_key] = sc.scene_code

            sendJson(res, 200, {
              slug:       story.slug,
              title:      story.title,
              worldJson:  JSON.parse(story.world_json),
              inkJson:    JSON.parse(currentInkJson),
              inkScript:  currentScript,
              storyId:    story.id,
              maxChapter: latestChapter ? latestChapter.chapter_num : 1,
              isPublic:   story.is_public === 1,
              sceneCache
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

            const { slug, inkState, checkpoints, lastScene, lastText, idSeq, currentScript,
                    currentChapterNum, pendingNextChapterNum } = JSON.parse(body)
            if (!slug) return sendJson(res, 400, { error: '缺少 slug' })

            const dbStory = storyDb.findByUserIdAndSlug(user.id, slug)
            if (!dbStory) return sendJson(res, 404, { error: '故事不存在' })

            saveDb.upsert({ userId: user.id, storyId: dbStory.id, inkState, checkpoints, lastScene, lastText, idSeq, currentScript,
                            currentChapterNum, pendingNextChapterNum })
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
              inkState:           JSON.parse(save.ink_state),
              checkpoints:        JSON.parse(save.checkpoints),
              lastScene:          save.last_scene,
              lastText:           save.last_text,
              idSeq:              save.id_seq,
              currentScript:      save.current_script,
              currentChapterNum:  save.current_chapter_num  || 1,
              pendingNextChapter: save.pending_next_chapter || 2,
              savedAt:            save.saved_at
            })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/public/stories/:slug  公开故事（游客可访问）──
        server.middlewares.use('/api/public/stories', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const slug  = decodeURIComponent(req.url.replace(/^\//, ''))
            const story = storyDb.findPublicBySlug(slug)
            if (!story) return sendJson(res, 404, { error: '故事不存在或未公开' })

            const latestChapter  = chapterDb.getLatestChapter(story.id)
            const currentScript  = latestChapter ? latestChapter.full_script   : story.ink_script
            const currentInkJson = latestChapter ? latestChapter.full_ink_json : story.ink_json

            const sceneCaches = gameSceneDb.listByStory(story.id)
            const sceneMap = {}
            for (const sc of sceneCaches) sceneMap[sc.cache_key] = sc.scene_code

            sendJson(res, 200, {
              slug:       story.slug,
              title:      story.title,
              worldJson:  JSON.parse(story.world_json),
              inkJson:    JSON.parse(currentInkJson),
              inkScript:  currentScript,
              storyId:    story.id,
              maxChapter: latestChapter ? latestChapter.chapter_num : 1,
              sceneCache: sceneMap
            })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/vip/publish/:slug & /api/vip/unpublish/:slug ──
        server.middlewares.use('/api/vip/publish', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'POST') return next()
          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })
            const slug  = decodeURIComponent(req.url.replace(/^\//, ''))
            const story = storyDb.findByUserIdAndSlug(user.id, slug)
            if (!story) return sendJson(res, 404, { error: '故事不存在' })
            storyDb.setPublic(story.id, true)
            sendJson(res, 200, { ok: true, isPublic: true })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        server.middlewares.use('/api/vip/unpublish', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'POST') return next()
          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })
            const slug  = decodeURIComponent(req.url.replace(/^\//, ''))
            const story = storyDb.findByUserIdAndSlug(user.id, slug)
            if (!story) return sendJson(res, 404, { error: '故事不存在' })
            storyDb.setPublic(story.id, false)
            sendJson(res, 200, { ok: true, isPublic: false })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/game/gen-scene  GameScene Agent（dev）─────────
        // 优先查数据库缓存，命中则直接返回；生成成功后写入缓存
        server.middlewares.use('/api/game/gen-scene', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { ctx, apiKey, slug, cacheKey } = JSON.parse(body)
            if (!ctx) return sendJson(res, 400, { error: '缺少 ctx 字段' })

            // 优先查数据库缓存
            if (slug && cacheKey) {
              const dbStory = storyDb.findBySlug(slug)
              if (dbStory) {
                const cached = gameSceneDb.find(dbStory.id, cacheKey)
                if (cached) {
                  console.info(`[dev/gen-scene] 命中数据库缓存: ${slug}/${cacheKey}`)
                  return sendJson(res, 200, { sceneCode: cached.scene_code, fromCache: true })
                }
              }
            }

            if (!apiKey) return sendJson(res, 400, { error: '缺少 apiKey 字段（无缓存时必需）' })

            const { generateGameScene } = await import('./src/ai/gameSceneAgent.js')
            const sceneCode = await generateGameScene(ctx, apiKey)

            // 生成成功后写入缓存
            if (sceneCode && slug && cacheKey) {
              try {
                const dbStory = storyDb.findBySlug(slug)
                if (dbStory) {
                  gameSceneDb.upsert(dbStory.id, cacheKey, sceneCode)
                  console.info(`[dev/gen-scene] 已持久化场景缓存: ${slug}/${cacheKey}`)
                }
              } catch (cacheErr) {
                console.warn('[dev/gen-scene] 场景缓存写入失败:', cacheErr.message)
              }
            }

            sendJson(res, 200, { sceneCode, fromCache: false })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/stories ──────────────────────────────────────
        // 规则：登录用户可见自己全部 + 他人公开；游客只见公开 VIP 故事
        server.middlewares.use('/api/stories', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'GET') return next()

          try {
            const currentUser = extractUserFromRawReq(req)   // null = 游客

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
                  author:      world.meta?.author       || '',
                  hasInk:      existsSync(inkJsonPath),
                  createdAt:   (() => { const ts = parseInt(slug.split('_').pop()); return isNaN(ts) ? null : ts })(),
                  source:      'builtin'
                }
              } catch { return null }
            }).filter(Boolean)

            // VIP 生成故事（数据库）
            // 游客：仅公开；登录用户：自己全部 + 他人公开
            let dbStories = []
            try {
              dbStories = storyDb.listAll()
                .filter(s => {
                  if (s.is_public === 1) return true
                  if (currentUser && s.user_id === currentUser.id) return true
                  return false
                })
                .map(s => {
                  const world = JSON.parse(s.world_json)
                  return {
                    slug:        s.slug,
                    title:       s.title,
                    description: world.meta?.description || '',
                    author:      s.username,
                    hasInk:      true,
                    createdAt:   s.created_at * 1000,
                    source:      'vip',
                    userId:      s.user_id,
                    isPublic:    s.is_public === 1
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

        // ══════════════════════════════════════════════════════════
        // AI 开放世界游戏 API（开发服务器）
        // ══════════════════════════════════════════════════════════

        // ── /api/world/create  创建开放世界游戏（VIP）────────────
        server.middlewares.use('/api/world/create', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const user = devExtractUser(req)
          if (!user) return sendJson(res, 401, { error: '请先登录' })

          const body = await readBody(req)
          try {
            const { prompt, apiKey } = JSON.parse(body)
            if (!prompt) return sendJson(res, 400, { error: '缺少 prompt 字段' })
            if (!apiKey)  return sendJson(res, 400, { error: '缺少 apiKey 字段' })

            const { generateWorldConfig } = await import('./src/ai/WorldAgent.js')
            const worldConfig = await generateWorldConfig(prompt, apiKey)

            const title    = worldConfig.title || '未命名世界'
            const genre    = worldConfig.theme || 'fantasy'
            const slug     = title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '_').slice(0, 30) + '_' + Date.now()
            const userId   = user.id

            const existing = worldGameDb.findByUserIdAndSlug(userId, slug)
            let gameId, finalSlug
            if (existing) {
              gameId = existing.id; finalSlug = slug
            } else {
              gameId = worldGameDb.create({ userId, slug, title, genre, worldConfig }); finalSlug = slug
            }

            sendJson(res, 200, { slug: finalSlug, gameId, worldConfig })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/list  游戏列表 ─────────────────────────────
        server.middlewares.use('/api/world/list', (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'GET') return next()

          try {
            const currentUser = devExtractUser(req)
            const allGames    = worldGameDb.listAll()

            const filtered = allGames.filter(g => {
              if (g.is_public === 1) return true
              if (currentUser && g.user_id === currentUser.id) return true
              return false
            }).map(g => {
              let wc = {}
              try { wc = JSON.parse(g.world_config || '{}') } catch {}
              return {
                slug: g.slug, title: g.title, genre: g.genre,
                description: wc.description || '',
                author: g.username, userId: g.user_id,
                isPublic: g.is_public === 1, createdAt: g.created_at * 1000
              }
            })

            sendJson(res, 200, filtered)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/load/:slug  加载游戏 ──────────────────────
        server.middlewares.use('/api/world/load', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const currentUser = devExtractUser(req)
            const slug        = decodeURIComponent(req.url.replace(/^\//, ''))
            const game        = worldGameDb.findBySlug(slug)

            if (!game) return sendJson(res, 404, { error: '游戏不存在' })
            if (game.is_public !== 1 && (!currentUser || game.user_id !== currentUser.id)) {
              return sendJson(res, 403, { error: '无权访问此游戏' })
            }

            const worldConfig = JSON.parse(game.world_config)

            let save = null
            if (currentUser) {
              const rawSave = worldGameDb.getSave(currentUser.id, game.id)
              if (rawSave) {
                save = {
                  playerState: JSON.parse(rawSave.player_state),
                  worldState:  JSON.parse(rawSave.world_state),
                  eventLog:    JSON.parse(rawSave.event_log),
                  currentZone: rawSave.current_zone,
                }
              }
            }

            const zoneCacheRows = worldGameDb.listZoneCaches(game.id)
            const zoneCaches    = {}
            for (const row of zoneCacheRows) {
              try { zoneCaches[row.zone_id] = JSON.parse(row.zone_data) } catch {}
            }

            sendJson(res, 200, { slug: game.slug, gameId: game.id, title: game.title, genre: game.genre, worldConfig, save, zoneCaches })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/zone  生成区域内容 ────────────────────────
        server.middlewares.use('/api/world/zone', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { gameId, zoneId, zone, worldConfig, playerState, eventLog, apiKey } = JSON.parse(body)
            if (!zoneId || !worldConfig) return sendJson(res, 400, { error: '缺少 zoneId 或 worldConfig' })

            if (gameId) {
              const cached = worldGameDb.getZoneCache(gameId, zoneId)
              if (cached) {
                console.info(`[dev/world/zone] 缓存命中: ${zoneId}`)
                return sendJson(res, 200, cached)
              }
            }

            if (!apiKey) return sendJson(res, 400, { error: '缺少 apiKey（无缓存时必需）' })

            const { generateZone } = await import('./src/ai/WorldAgent.js')
            const zoneData = await generateZone({
              worldConfig,
              zone: zone || { id: zoneId, name: zoneId, type: 'field', brief: '', exits: [] },
              playerState: playerState || {}, eventLog: eventLog || [], apiKey
            })

            if (gameId) {
              try { worldGameDb.setZoneCache(gameId, zoneId, zoneData) } catch (e) {
                console.warn('[dev/world/zone] 缓存写入失败:', e.message)
              }
            }

            sendJson(res, 200, zoneData)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/npc-dialog  NPC 对话（非流式，保留兼容） ───
        server.middlewares.use('/api/world/npc-dialog', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, npc, playerState, dialogHistory, apiKey } = JSON.parse(body)
            if (!npc || !worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })
            const { generateNpcDialog } = await import('./src/ai/WorldAgent.js')
            const dialog = await generateNpcDialog({ worldConfig, npc, playerState, dialogHistory, apiKey })
            sendJson(res, 200, dialog)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/npc-dialog-stream  NPC 对话 SSE 流式 ──────
        server.middlewares.use('/api/world/npc-dialog-stream', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, npc, playerState, dialogHistory, apiKey } = JSON.parse(body)
            if (!npc || !worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })

            // SSE 响应头
            res.writeHead(200, {
              'Content-Type':  'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
              'Connection':    'keep-alive',
              'X-Accel-Buffering': 'no',
            })

            const { generateNpcDialogStream } = await import('./src/ai/WorldAgent.js')
            for await (const chunk of generateNpcDialogStream({ worldConfig, npc, playerState, dialogHistory, apiKey })) {
              res.write(chunk)
            }
            res.end()
          } catch (e) {
            try {
              res.write(`data: ${JSON.stringify({ type: 'error', msg: e.message })}\n\n`)
              res.end()
            } catch {}
          }
        })

        // ── /api/world/event-outcome  事件结果 ───────────────────
        server.middlewares.use('/api/world/event-outcome', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, event, choice, playerState, apiKey } = JSON.parse(body)
            if (!event || !choice || !worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })
            const { generateEventOutcome } = await import('./src/ai/WorldAgent.js')
            const outcome = await generateEventOutcome({ worldConfig, event, choice, playerState, apiKey })
            sendJson(res, 200, outcome)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/save  保存进度 ─────────────────────────────
        server.middlewares.use('/api/world/save', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const user = devExtractUser(req)
          if (!user) return sendJson(res, 401, { error: '请先登录' })

          const body = await readBody(req)
          try {
            const { slug, playerState, worldState, eventLog, currentZone } = JSON.parse(body)
            if (!slug) return sendJson(res, 400, { error: '缺少 slug' })
            const game = worldGameDb.findBySlug(slug)
            if (!game) return sendJson(res, 404, { error: '游戏不存在' })
            worldGameDb.upsertSave({ userId: user.id, gameId: game.id, playerState, worldState, eventLog, currentZone })
            sendJson(res, 200, { ok: true })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/publish/:slug  公开游戏 ───────────────────
        server.middlewares.use('/api/world/publish', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'POST') return next()

          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })
            const slug = decodeURIComponent(req.url.replace(/^\//, ''))
            const game = worldGameDb.findByUserIdAndSlug(user.id, slug)
            if (!game) return sendJson(res, 404, { error: '游戏不存在' })
            worldGameDb.setPublic(game.id, true)
            sendJson(res, 200, { ok: true, isPublic: true })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/unpublish/:slug  取消公开 ─────────────────
        server.middlewares.use('/api/world/unpublish', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'POST') return next()

          try {
            const user = devExtractUser(req)
            if (!user) return sendJson(res, 401, { error: '请先登录' })
            const slug = decodeURIComponent(req.url.replace(/^\//, ''))
            const game = worldGameDb.findByUserIdAndSlug(user.id, slug)
            if (!game) return sendJson(res, 404, { error: '游戏不存在' })
            worldGameDb.setPublic(game.id, false)
            sendJson(res, 200, { ok: true, isPublic: false })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ══════════════════════════════════════════════════════════
        // 内容市场 API（开发服务器）
        // ══════════════════════════════════════════════════════════

        // ── /api/market/list  列出所有公开故事 + 世界 ─────────────
        server.middlewares.use('/api/market/list', (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'GET') return next()

          try {
            const currentUser = devExtractUser(req)

            const stories = storyDb.listAll()
              .filter(s => s.is_public === 1)
              .map(s => {
                let wj = {}
                try { wj = JSON.parse(s.world_json) } catch {}
                return {
                  id:          s.id,
                  type:        'story',
                  slug:        s.slug,
                  title:       s.title,
                  description: wj.meta?.description || '',
                  author:      s.username,
                  userId:      s.user_id,
                  createdAt:   s.created_at * 1000,
                  canFork:     true,
                  isOwn:       currentUser?.id === s.user_id
                }
              })

            const worlds = worldGameDb.listAll()
              .filter(g => g.is_public === 1)
              .map(g => {
                let wc = {}
                try { wc = JSON.parse(g.world_config || '{}') } catch {}
                return {
                  id:          g.id,
                  type:        'world',
                  slug:        g.slug,
                  title:       g.title,
                  description: wc.description || g.genre,
                  genre:       g.genre,
                  author:      g.username,
                  userId:      g.user_id,
                  createdAt:   g.created_at * 1000,
                  canFork:     true,
                  isOwn:       currentUser?.id === g.user_id
                }
              })

            const list = [...stories, ...worlds].sort((a, b) => b.createdAt - a.createdAt)
            sendJson(res, 200, list)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/market/export/story/:slug  导出故事包 ────────────
        server.middlewares.use('/api/market/export/story', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const currentUser = devExtractUser(req)
            const slug        = decodeURIComponent(req.url.replace(/^\//, ''))
            const story       = storyDb.findBySlug(slug)
            if (!story) return sendJson(res, 404, { error: '故事不存在' })
            if (story.is_public !== 1 && (!currentUser || story.user_id !== currentUser.id)) {
              return sendJson(res, 403, { error: '无权访问' })
            }

            const latestChapter = chapterDb.getLatestChapter(story.id)
            const inkScript     = latestChapter?.full_script  || story.ink_script
            const inkJson       = latestChapter?.full_ink_json || story.ink_json

            sendJson(res, 200, {
              slug:       story.slug,
              title:      story.title,
              exportedAt: Date.now(),
              format:     'rpgmaker-story-v1',
              worldJson:  JSON.parse(story.world_json),
              inkScript,
              inkJson:    JSON.parse(inkJson),
              meta: {
                originalAuthor: story.username || 'unknown',
                originalSlug:   story.slug,
                forkable:       story.is_public === 1
              }
            })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/market/export/world/:slug  导出世界包 ────────────
        server.middlewares.use('/api/market/export/world', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const currentUser = devExtractUser(req)
            const slug        = decodeURIComponent(req.url.replace(/^\//, ''))
            const game        = worldGameDb.findBySlug(slug)
            if (!game) return sendJson(res, 404, { error: '世界不存在' })
            if (game.is_public !== 1 && (!currentUser || game.user_id !== currentUser.id)) {
              return sendJson(res, 403, { error: '无权访问' })
            }

            const zoneCacheRows = worldGameDb.listZoneCaches(game.id)
            const zoneCaches    = {}
            for (const r of zoneCacheRows) {
              try { zoneCaches[r.zone_id] = JSON.parse(r.zone_data) } catch {}
            }

            sendJson(res, 200, {
              slug:        game.slug,
              title:       game.title,
              exportedAt:  Date.now(),
              format:      'rpgmaker-world-v1',
              worldConfig: JSON.parse(game.world_config),
              zoneCaches,
              meta: {
                originalAuthor: game.username || 'unknown',
                originalSlug:   game.slug,
                genre:          game.genre,
                forkable:       game.is_public === 1
              }
            })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/market/fork/story  Fork 故事 ────────────────────
        server.middlewares.use('/api/market/fork/story', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const user = devExtractUser(req)
          if (!user) return sendJson(res, 401, { error: '请先登录' })

          const body = await readBody(req)
          try {
            const { sourceSlug } = JSON.parse(body)
            if (!sourceSlug) return sendJson(res, 400, { error: '缺少 sourceSlug' })

            const source = storyDb.findBySlug(sourceSlug)
            if (!source)            return sendJson(res, 404, { error: '源故事不存在' })
            if (source.is_public !== 1) return sendJson(res, 403, { error: '源故事未公开，无法 fork' })

            const latestChapter = chapterDb.getLatestChapter(source.id)
            const inkScript     = latestChapter?.full_script  || source.ink_script
            const inkJson       = latestChapter?.full_ink_json || source.ink_json

            const newSlug   = `fork_${sourceSlug.slice(0, 20)}_${Date.now()}`
            const worldJson = JSON.parse(source.world_json)
            worldJson.meta  = worldJson.meta || {}
            worldJson.meta.forkedFrom       = sourceSlug
            worldJson.meta.forkedFromAuthor = source.username || 'unknown'
            worldJson.meta.title            = `[fork] ${worldJson.meta.title || source.title}`

            const existing = storyDb.findByUserIdAndSlug(user.id, newSlug)
            if (existing) return sendJson(res, 200, { slug: newSlug, storyId: existing.id, alreadyForked: true })

            const storyId = storyDb.create({
              userId:    user.id,
              slug:      newSlug,
              title:     worldJson.meta.title,
              worldJson,
              inkScript,
              inkJson:   typeof inkJson === 'string' ? inkJson : JSON.stringify(inkJson)
            })

            sendJson(res, 200, { slug: newSlug, storyId, forkedFrom: sourceSlug })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/market/fork/world  Fork 世界 ────────────────────
        server.middlewares.use('/api/market/fork/world', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const user = devExtractUser(req)
          if (!user) return sendJson(res, 401, { error: '请先登录' })

          const body = await readBody(req)
          try {
            const { sourceSlug } = JSON.parse(body)
            if (!sourceSlug) return sendJson(res, 400, { error: '缺少 sourceSlug' })

            const source = worldGameDb.findBySlug(sourceSlug)
            if (!source)            return sendJson(res, 404, { error: '源世界不存在' })
            if (source.is_public !== 1) return sendJson(res, 403, { error: '源世界未公开，无法 fork' })

            const worldConfig     = JSON.parse(source.world_config)
            worldConfig.forkedFrom       = sourceSlug
            worldConfig.forkedFromAuthor = source.username || 'unknown'
            const newTitle = `[fork] ${source.title}`
            const newSlug  = `fork_${sourceSlug.slice(0, 18)}_${Date.now()}`

            const gameId = worldGameDb.create({
              userId:      user.id,
              slug:        newSlug,
              title:       newTitle,
              genre:       source.genre,
              worldConfig
            })

            const zoneCaches = worldGameDb.listZoneCaches(source.id)
            for (const zc of zoneCaches) {
              try { worldGameDb.setZoneCache(gameId, zc.zone_id, JSON.parse(zc.zone_data)) } catch {}
            }

            sendJson(res, 200, { slug: newSlug, gameId, forkedFrom: sourceSlug })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ══════════════════════════════════════════════════════════
        // GM Agent + 战斗 + 叙事 API（开发服务器）
        // ══════════════════════════════════════════════════════════

        // ── /api/world/gm-tick  GM 决策接口 ──────────────────────
        server.middlewares.use('/api/world/gm-tick', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const payload = JSON.parse(body)
            const { generateGMHook } = await import('./src/ai/GMAgent.js')
            const hook = await generateGMHook(payload)
            sendJson(res, 200, { hook })
          } catch (e) {
            console.warn('[dev/gm-tick] GM 生成失败:', e.message)
            sendJson(res, 200, { hook: null })   // 失败时优雅降级，不阻断前端
          }
        })

        // ── /api/world/zone-stream  区域内容 SSE 流式 ────────────
        server.middlewares.use('/api/world/zone-stream', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, zone, playerState, eventLog, apiKey,
                    timeContext, crossZoneContext } = JSON.parse(body)
            if (!worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })

            res.writeHead(200, {
              'Content-Type':      'text/event-stream; charset=utf-8',
              'Cache-Control':     'no-cache',
              'Connection':        'keep-alive',
              'X-Accel-Buffering': 'no',
            })

            const { generateZoneStream } = await import('./src/ai/WorldAgent.js')
            for await (const chunk of generateZoneStream({
              worldConfig, zone, playerState, eventLog, apiKey,
              timeContext, crossZoneContext
            })) {
              res.write(chunk)
            }
            res.end()
          } catch (e) {
            try {
              res.write(`data: ${JSON.stringify({ type: 'error', msg: e.message })}\n\n`)
              res.end()
            } catch {}
          }
        })

        // ── /api/world/gen-quest  生成任务 ───────────────────────
        server.middlewares.use('/api/world/gen-quest', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, npc, playerState, zone, apiKey } = JSON.parse(body)
            if (!worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })
            const { generateQuest } = await import('./src/ai/WorldAgent.js')
            const quest = await generateQuest({ worldConfig, npc, playerState, zone, apiKey })
            sendJson(res, 200, quest)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/battle-pregenerate  批量预生成战斗 DSL ────
        server.middlewares.use('/api/world/battle-pregenerate', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, zone, playerState, count = 3, apiKey, gameId } = JSON.parse(body)
            if (!worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })
            const { generateBattleDSL } = await import('./src/ai/WorldAgent.js')

            const results = []
            for (let i = 0; i < Math.min(count, 5); i++) {
              try {
                const dsl = await generateBattleDSL({ worldConfig, zone, playerState, apiKey })
                results.push(dsl)
                if (gameId && dsl) {
                  try {
                    const cacheKey = `battle_${zone?.id || 'default'}_${i}`
                    worldGameDb.setZoneCache(gameId, cacheKey, dsl)
                  } catch {}
                }
              } catch (err) {
                console.warn(`[dev/battle-pregenerate] 第${i+1}次生成失败:`, err.message)
              }
            }

            sendJson(res, 200, { count: results.length, dsls: results })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/battle-cache/:slug  战斗缓存列表 ──────────
        server.middlewares.use('/api/world/battle-cache', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const slug = decodeURIComponent(req.url.replace(/^\//, ''))
            const game = worldGameDb.findBySlug(slug)
            if (!game) return sendJson(res, 404, { error: '游戏不存在' })

            const allCaches  = worldGameDb.listZoneCaches(game.id)
            const battleDsls = allCaches
              .filter(r => r.zone_id.startsWith('battle_'))
              .map(r => {
                try { return { key: r.zone_id, dsl: JSON.parse(r.zone_data) } } catch { return null }
              })
              .filter(Boolean)

            sendJson(res, 200, { slug, count: battleDsls.length, dsls: battleDsls })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/battle-dsl  单次生成战斗 DSL ──────────────
        server.middlewares.use('/api/world/battle-dsl', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, zone, playerState, apiKey } = JSON.parse(body)
            if (!worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })
            const { generateBattleDSL } = await import('./src/ai/WorldAgent.js')
            const dsl = await generateBattleDSL({ worldConfig, zone, playerState, apiKey })
            sendJson(res, 200, dsl)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/battle-scene  完整战斗场景（带 DSL 降级）─
        server.middlewares.use('/api/world/battle-scene', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, zone, playerState, apiKey, gameId } = JSON.parse(body)
            if (!worldConfig) return sendJson(res, 400, { error: '缺少必要字段' })

            // 尝试从缓存取 DSL
            if (gameId) {
              const allCaches = worldGameDb.listZoneCaches(gameId)
              const battleKeys = allCaches.filter(r => r.zone_id.startsWith('battle_'))
              if (battleKeys.length > 0) {
                const pick = battleKeys[Math.floor(Math.random() * battleKeys.length)]
                try {
                  const dsl = JSON.parse(pick.zone_data)
                  worldGameDb.setZoneCache(gameId, pick.zone_id, null) // 消耗此缓存
                  return sendJson(res, 200, { dsl, fromCache: true })
                } catch {}
              }
            }

            if (!apiKey) return sendJson(res, 400, { error: '缺少 apiKey（无战斗缓存时必需）' })

            const { generateBattleDSL } = await import('./src/ai/WorldAgent.js')
            const dsl = await generateBattleDSL({ worldConfig, zone, playerState, apiKey })
            sendJson(res, 200, { dsl, fromCache: false })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/narrative/generate  生成叙事大纲 ──────────
        server.middlewares.use('/api/world/narrative/generate', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { worldConfig, gameId, apiKey } = JSON.parse(body)
            if (!worldConfig || !apiKey) return sendJson(res, 400, { error: '缺少必要字段' })

            const { generateNarrative } = await import('./src/ai/WorldAgent.js')
            const narrative = await generateNarrative({ worldConfig, apiKey })

            // 如果有 gameId，持久化到 DB
            if (gameId) {
              try {
                const { narrativeDb } = await import('./src/db/database.js')
                narrativeDb.upsert(gameId, narrative)
              } catch (e) {
                console.warn('[dev/narrative/generate] narrativeDb 写入失败:', e.message)
              }
            }

            sendJson(res, 200, narrative)
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/narrative/:slug  读取叙事大纲 ─────────────
        server.middlewares.use('/api/world/narrative', async (req, res, next) => {
          if (!req.url || req.url === '/' || req.url === '') return next()
          if (req.method !== 'GET') return next()

          try {
            const slug = decodeURIComponent(req.url.replace(/^\//, ''))
            const game = worldGameDb.findBySlug(slug)
            if (!game) return sendJson(res, 404, { error: '游戏不存在' })

            const { narrativeDb } = await import('./src/db/database.js')
            const narrative = narrativeDb.find(game.id)
            if (!narrative) return sendJson(res, 404, { error: '尚未生成叙事大纲' })

            sendJson(res, 200, JSON.parse(narrative.narrative_json))
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ── /api/world/narrative/advance  推进叙事进度 ───────────
        server.middlewares.use('/api/world/narrative/advance', async (req, res, next) => {
          if (req.url !== '/' && req.url !== '') return next()
          if (req.method !== 'POST') return next()

          const body = await readBody(req)
          try {
            const { gameId, actId, summary } = JSON.parse(body)
            if (!gameId) return sendJson(res, 400, { error: '缺少 gameId' })

            const { narrativeDb } = await import('./src/db/database.js')
            const row = narrativeDb.find(gameId)
            if (!row) return sendJson(res, 404, { error: '尚未生成叙事大纲' })

            const narrative = JSON.parse(row.narrative_json)
            if (actId && narrative.acts) {
              const act = narrative.acts.find(a => a.id === actId)
              if (act) {
                act.completed  = true
                act.completedAt = Date.now()
                if (summary) act.summary = summary
              }
            }
            narrativeDb.upsert(gameId, narrative)
            sendJson(res, 200, { ok: true, narrative })
          } catch (e) {
            sendJson(res, 500, { error: e.message })
          }
        })

        // ══════════════════════════════════════════════════════════
        // 多人联机 WebSocket 服务（开发服务器）
        // 挂载在 /ws/multiplayer，由 RoomManager 处理
        // ══════════════════════════════════════════════════════════

        // 懒加载 RoomManager 并附加到 Vite 内部 HTTP server 上
        ;(async () => {
          try {
            const { RoomManager } = await import('./src/multiplayer/RoomManager.js')
            const roomManager = new RoomManager()

            // httpServer 在 Vite 内部可通过 server.httpServer 访问
            const httpServer = server.httpServer
            if (!httpServer) {
              console.warn('[dev/ws] 无法获取 httpServer，WebSocket 多人联机不可用')
              return
            }

            httpServer.on('upgrade', (req, socket, head) => {
              if (req.url === '/ws/multiplayer') {
                roomManager.handleUpgrade(req, socket, head)
              }
              // 其余 upgrade 请求（如 Vite HMR）不拦截，保持默认行为
            })

            console.log('[dev/ws] 多人联机 WebSocket 服务已启动 → ws://localhost:5173/ws/multiplayer')
          } catch (e) {
            console.warn('[dev/ws] RoomManager 加载失败（多人联机不可用）:', e.message)
          }
        })()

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
