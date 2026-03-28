/**
 * server.js
 * 生产环境服务器（Express）
 *
 * 公开接口（无需登录）：
 *   GET  /mvp/api/stories          故事库列表（内置 + 所有 VIP 生成）
 *   GET  /mvp/stories/*            故事文件（内置故事的静态 JSON）
 *
 * 认证接口（注册已禁用，账号由管理员内置）：
 *   POST /mvp/api/auth/login       登录，返回 JWT
 *   GET  /mvp/api/auth/me          获取当前登录用户信息
 *
 * VIP 接口（需要 Authorization: Bearer <token>）：
 *   POST /mvp/api/vip/save-story          保存 AI 生成的故事
 *   GET  /mvp/api/vip/stories             VIP 自己的故事列表
 *   GET  /mvp/api/vip/stories/:slug       加载某个故事（world + inkJson）
 *   POST /mvp/api/vip/generate-chapter    生成下一章并持久化
 *   POST /mvp/api/vip/save                存档
 *   GET  /mvp/api/vip/load/:slug          读档
 *
 * 启动：node src/server.js
 * 环境变量：
 *   PORT=3000          监听端口（默认 3000）
 *   STORIES_DIR        内置故事存储目录（默认 <项目根>/stories）
 *   DATA_DIR           数据库目录（默认 <项目根>/data）
 *   JWT_SECRET         JWT 密钥（生产环境必须设置）
 */

import express from 'express'
import { createReadStream, existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import bcrypt from 'bcryptjs'
import { signToken, requireAuth, extractUser } from './auth/middleware.js'
import { userDb, storyDb, chapterDb, saveDb, gameSceneDb, worldGameDb, narrativeDb, battleCacheDb } from './db/database.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT        = join(__dirname, '..')
const DIST        = join(ROOT, 'dist')
const STORIES_DIR = process.env.STORIES_DIR || join(ROOT, 'stories')
const PORT        = process.env.PORT || 3000
const BASE        = '/mvp'

mkdirSync(STORIES_DIR, { recursive: true })

// 用 Node 原生 require 加载 inkjs/full，避免 ESM 转换破坏 Compiler 内部原型链
const _require = createRequire(import.meta.url)
function getInkCompiler() {
  const inkFull = _require('inkjs/full')
  return inkFull.Compiler || inkFull.default?.Compiler
}

/**
 * Ink 脚本清洗 & 修复（服务端版）
 * 与 vite.config.js > fixInkScript 保持同步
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
    // ── 修复 4：最后一个 knot 缺少 -> DONE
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
  const aVars = [...script.matchAll(/^~\s*(\w+)\s*=/gm)].map(m => m[1])
  const INK_KEYWORDS = new Set(['true','false','not','and','or','else','END','DONE','return','temp','ref'])
  const cVars = [...script.matchAll(/\{\s*([a-zA-Z_]\w*)\s*(?:==|!=|>=|<=|>|<|:)/g)]
    .map(m => m[1])
    .filter(v => !INK_KEYWORDS.has(v))
  const allMissing = [...new Set([...aVars, ...cVars, ...ENGINE_VARS])]
    .filter(v => !dVars.has(v))
  if (allMissing.length === 0) return script
  return allMissing.map(v => `VAR ${v} = ""`).join('\n') + '\n' + script
}

const app = express()

// ── 中间件 ────────────────────────────────────────────────

app.use(express.json({ limit: '10mb' }))

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-auth-token')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

// ── 认证接口 ───────────────────────────────────────────────

// POST /mvp/api/auth/register  ── 已禁用，账号由管理员内置
app.post(`${BASE}/api/auth/register`, (req, res) => {
  res.status(403).json({ error: '注册已关闭，请联系管理员获取账号' })
})

// POST /mvp/api/auth/login
app.post(`${BASE}/api/auth/login`, async (req, res) => {
  try {
    const { username, password } = req.body
    if (!username || !password) return res.status(400).json({ error: '用户名和密码不能为空' })

    const user = userDb.findByUsername(username)
    if (!user) return res.status(401).json({ error: '用户名或密码错误' })

    const match = await bcrypt.compare(password, user.password)
    if (!match) return res.status(401).json({ error: '用户名或密码错误' })

    const token = signToken({ id: user.id, username: user.username, role: user.role })
    res.json({ token, user: { id: user.id, username: user.username, role: user.role } })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/auth/me
app.get(`${BASE}/api/auth/me`, (req, res) => {
  const user = extractUser(req)
  if (!user) return res.status(401).json({ error: '未登录' })
  const dbUser = userDb.findById(user.id)
  if (!dbUser) return res.status(404).json({ error: '用户不存在' })
  res.json({ user: dbUser })
})

// ── 公开故事库接口 ─────────────────────────────────────────

// GET /mvp/api/stories  返回内置故事 + VIP 生成故事
// 规则：登录用户可见自己全部 + 他人公开；游客只见公开 VIP 故事
app.get(`${BASE}/api/stories`, (req, res) => {
  try {
    const currentUser = extractUser(req)   // null = 游客

    // 内置故事（文件系统）
    const files      = readdirSync(STORIES_DIR)
    const worldFiles = files.filter(f => f.endsWith('.world.json'))
    const builtinList = worldFiles.map(f => {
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
          createdAt:   isNaN(ts) ? null : ts,
          source:      'builtin'
        }
      } catch { return null }
    }).filter(Boolean)

    // VIP 生成故事（数据库）
    // 游客：仅公开；登录用户：自己全部 + 他人公开
    const dbStories = storyDb.listAll()
      .filter(s => {
        if (s.is_public === 1) return true                          // 公开的所有人可见
        if (currentUser && s.user_id === currentUser.id) return true // 自己的私有也可见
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

    const list = [...dbStories, ...builtinList]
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

// ── /mvp/stories/*  内置故事静态文件 ─────────────────────

app.get(`${BASE}/stories/*`, (req, res) => {
  const filePath = join(STORIES_DIR, decodeURIComponent(req.params[0]))
  if (!existsSync(filePath)) return res.status(404).json({ error: 'Not found' })
  const mime = filePath.endsWith('.json') ? 'application/json' : 'text/plain'
  res.setHeader('Content-Type', mime)
  createReadStream(filePath).pipe(res)
})

// ── 公开故事接口（游客可访问）────────────────────────────

// GET /mvp/api/public/stories/:slug
// 返回公开 VIP 故事的完整内容（world + inkJson + 最新章节 + 游戏场景缓存）
// 游客无需登录，但故事必须被 VIP 设为公开
app.get(`${BASE}/api/public/stories/:slug`, (req, res) => {
  try {
    const story = storyDb.findPublicBySlug(req.params.slug)
    if (!story) return res.status(404).json({ error: '故事不存在或未公开' })

    // 取最新章节（如有）
    const latestChapter  = chapterDb.getLatestChapter(story.id)
    const currentScript  = latestChapter ? latestChapter.full_script  : story.ink_script
    const currentInkJson = latestChapter ? latestChapter.full_ink_json : story.ink_json

    // 取所有游戏场景缓存（让游客无需 apiKey 也能游玩已生成的游戏场景）
    const sceneCaches = gameSceneDb.listByStory(story.id)
    const sceneMap = {}
    for (const sc of sceneCaches) sceneMap[sc.cache_key] = sc.scene_code

    res.json({
      slug:        story.slug,
      title:       story.title,
      worldJson:   JSON.parse(story.world_json),
      inkJson:     JSON.parse(currentInkJson),
      inkScript:   currentScript,
      storyId:     story.id,
      maxChapter:  latestChapter ? latestChapter.chapter_num : 1,
      sceneCache:  sceneMap   // { [cacheKey]: sceneCode }
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── VIP 故事接口 ──────────────────────────────────────────

// POST /mvp/api/vip/save-story  保存 AI 生成的故事到数据库
app.post(`${BASE}/api/vip/save-story`, requireAuth, async (req, res) => {
  try {
    const { worldJson, inkScript, inkJson, slug } = req.body
    if (!worldJson || !inkScript) return res.status(400).json({ error: '缺少 worldJson 或 inkScript' })

    const userId = req.user.id
    const title  = (typeof worldJson === 'object' ? worldJson : JSON.parse(worldJson)).meta?.title || '无题'
    const finalSlug = slug || (title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '_').slice(0, 30) + '_' + Date.now())

    // 检查是否已存在（同 slug 则更新）
    const existing = storyDb.findByUserIdAndSlug(userId, finalSlug)
    if (existing) {
      storyDb.updateScript(existing.id,
        typeof inkScript === 'string' ? inkScript : JSON.stringify(inkScript),
        typeof inkJson === 'string' ? inkJson : JSON.stringify(inkJson)
      )
      return res.json({ slug: finalSlug, storyId: existing.id })
    }

    const storyId = storyDb.create({
      userId,
      slug: finalSlug,
      title,
      worldJson,
      inkScript: typeof inkScript === 'string' ? inkScript : JSON.stringify(inkScript),
      inkJson: typeof inkJson === 'string' ? inkJson : JSON.stringify(inkJson)
    })

    res.json({ slug: finalSlug, storyId })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/vip/stories  VIP 自己的故事列表
app.get(`${BASE}/api/vip/stories`, requireAuth, (req, res) => {
  try {
    const stories = storyDb.findByUserId(req.user.id)
    res.json(stories)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/vip/stories/:slug  加载某个故事（world + inkJson + 最新章节脚本）
app.get(`${BASE}/api/vip/stories/:slug`, requireAuth, (req, res) => {
  try {
    const story = storyDb.findByUserIdAndSlug(req.user.id, req.params.slug)
    if (!story) return res.status(404).json({ error: '故事不存在' })

    // 获取最新章节（如果有）
    const latestChapter = chapterDb.getLatestChapter(story.id)
    const currentScript  = latestChapter ? latestChapter.full_script  : story.ink_script
    const currentInkJson = latestChapter ? latestChapter.full_ink_json : story.ink_json

    // 附带场景缓存（VIP 重进故事时可直接恢复已生成的游戏场景）
    const sceneCaches = gameSceneDb.listByStory(story.id)
    const sceneCache  = {}
    for (const sc of sceneCaches) sceneCache[sc.cache_key] = sc.scene_code

    res.json({
      slug:        story.slug,
      title:       story.title,
      worldJson:   JSON.parse(story.world_json),
      inkJson:     JSON.parse(currentInkJson),
      inkScript:   currentScript,
      storyId:     story.id,
      maxChapter:  latestChapter ? latestChapter.chapter_num : 1,
      isPublic:    story.is_public === 1,
      sceneCache   // { [cacheKey]: sceneCode }
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/vip/generate-chapter  生成并持久化章节
app.post(`${BASE}/api/vip/generate-chapter`, requireAuth, async (req, res) => {
  try {
    const { chapterNum, worldJson, prevSummary, choiceMade, storyHistory, apiKey, slug, currentScript } = req.body
    if (!chapterNum || !worldJson) return res.status(400).json({ error: '缺少 chapterNum 或 worldJson' })
    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey' })

    const { generateChapter } = await import('./ai/generate.js')
    const chunkScript = await generateChapter({
      chapterNum,
      worldJson: typeof worldJson === 'string' ? JSON.parse(worldJson) : worldJson,
      prevSummary: prevSummary || '',
      choiceMade:  choiceMade  || '（玩家尚未选择）',
      storyHistory: storyHistory || [],
      apiKey,
      onProgress: () => {}
    })

    // 拼接完整脚本并修复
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
      const compileErrors = errs.length > 0 ? errs : [compileEx.message]
      console.error('[vip/generate-chapter] 编译异常:', compileEx.message)
      console.error('[vip/generate-chapter] 脚本片段（末200字）:', compileSrc.slice(-200))
      return res.status(500).json({
        error: `Ink 编译失败: ${compileEx.message}`,
        compileErrors,
        chunkScript,
        compileSrc: compileSrc.slice(-500)
      })
    }

    let inkJsonStr = null
    if (!errs.length && story) {
      inkJsonStr = story.ToJson()
    }

    // 持久化到数据库
    if (slug) {
      const userId  = req.user.id
      const dbStory = storyDb.findByUserIdAndSlug(userId, slug)
      if (dbStory && inkJsonStr) {
        chapterDb.upsert({
          storyId:     dbStory.id,
          chapterNum,
          chunkScript,
          fullScript:  compileSrc,
          fullInkJson: inkJsonStr
        })
        storyDb.updateScript(dbStory.id, compileSrc, inkJsonStr)
      }
    }

    // 返回 compileSrc（服务端拼接+修复后的完整脚本），客户端用它更新 currentScript
    // 避免客户端自己拼接与服务端不一致
    res.json({ chunkScript, inkJsonStr, compileSrc, compileErrors: errs })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/vip/save  存档到数据库
app.post(`${BASE}/api/vip/save`, requireAuth, (req, res) => {
  try {
    const { slug, inkState, checkpoints, lastScene, lastText, idSeq, currentScript,
            currentChapterNum, pendingNextChapterNum } = req.body
    if (!slug) return res.status(400).json({ error: '缺少 slug' })

    const userId  = req.user.id
    const dbStory = storyDb.findByUserIdAndSlug(userId, slug)
    if (!dbStory) return res.status(404).json({ error: '故事不存在' })

    saveDb.upsert({
      userId, storyId: dbStory.id,
      inkState, checkpoints, lastScene, lastText, idSeq, currentScript,
      currentChapterNum, pendingNextChapterNum
    })

    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/vip/load/:slug  读档
app.get(`${BASE}/api/vip/load/:slug`, requireAuth, (req, res) => {
  try {
    const userId  = req.user.id
    const dbStory = storyDb.findByUserIdAndSlug(userId, req.params.slug)
    if (!dbStory) return res.status(404).json({ error: '故事不存在' })

    const save = saveDb.find(userId, dbStory.id)
    if (!save) return res.status(404).json({ error: '没有存档' })

    res.json({
      inkState:            JSON.parse(save.ink_state),
      checkpoints:         JSON.parse(save.checkpoints),
      lastScene:           save.last_scene,
      lastText:            save.last_text,
      idSeq:               save.id_seq,
      currentScript:       save.current_script,
      currentChapterNum:   save.current_chapter_num   || 1,
      pendingNextChapter:  save.pending_next_chapter  || 2,
      savedAt:             save.saved_at
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/vip/publish/:slug  公开故事（游客可访问）
app.post(`${BASE}/api/vip/publish/:slug`, requireAuth, (req, res) => {
  try {
    const story = storyDb.findByUserIdAndSlug(req.user.id, req.params.slug)
    if (!story) return res.status(404).json({ error: '故事不存在' })
    storyDb.setPublic(story.id, true)
    res.json({ ok: true, isPublic: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/vip/unpublish/:slug  取消公开
app.post(`${BASE}/api/vip/unpublish/:slug`, requireAuth, (req, res) => {
  try {
    const story = storyDb.findByUserIdAndSlug(req.user.id, req.params.slug)
    if (!story) return res.status(404).json({ error: '故事不存在' })
    storyDb.setPublic(story.id, false)
    res.json({ ok: true, isPublic: false })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── /mvp/api/compile-ink  编译 Ink 源码（VIP 接口）────────

app.post(`${BASE}/api/compile-ink`, async (req, res) => {
  try {
    const { source } = req.body
    if (!source) return res.status(400).json({ error: '缺少 source 字段' })

    // 预处理：与 vite.config.js 开发版保持一致
    const fixedSource = source
      .replace(/(#\s*scene:\s*)(\d+)/g, '$1scene_$2')
      .replace(/(#\s*character:\s*)(\d+)/g, '$1char_$2')
      .replace(/^((?!\s*\*\s)(?!\s*->\s*\w)(?!\s*===).+?)\s+(-> \w+)\s*$/gm, '$1\n$2')
      .replace(/(===\s*\w+\s*===)[ \t]+(->\s*\w+)/g, '$1\n$2')
      .replace(/(===\s*\w+\s*===)\s*$/, '$1\n-> DONE\n')
      .replace(/(===\s*\w+\s*===\s*\n)(\s*)(===)/gm, '$1-> DONE\n\n$2$3')

    // 自动补全缺失的 VAR 声明
    const assignedVars = [...fixedSource.matchAll(/^~\s*(\w+)\s*=/gm)].map(m => m[1])
    const declaredVars = new Set([...fixedSource.matchAll(/^VAR\s+(\w+)\s*=/gm)].map(m => m[1]))
    const missingVars  = [...new Set(assignedVars)].filter(v => !declaredVars.has(v))
    let compileSrc = fixedSource
    if (missingVars.length > 0) {
      compileSrc = missingVars.map(v => `VAR ${v} = ""`).join('\n') + '\n' + fixedSource
    }

    const Compiler = getInkCompiler()
    const compileErrors = []
    let story
    try {
      const compiler = new Compiler(compileSrc, {
        errorHandler: (msg, type) => { if (type === 2) compileErrors.push(msg) }
      })
      story = compiler.Compile()
    } catch (compileEx) {
      return res.status(500).json({ error: compileEx.message, compileErrors: [compileEx.message] })
    }
    if (compileErrors.length > 0) {
      return res.status(500).json({ error: compileErrors.join('; '), compileErrors })
    }
    res.json(story.ToJson())
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/generate-chapter  非 VIP 公开生成接口（不持久化，不需要登录）
app.post(`${BASE}/api/generate-chapter`, async (req, res) => {
  try {
    const { chapterNum, worldJson, prevSummary, choiceMade, storyHistory, apiKey, currentScript } = req.body
    if (!chapterNum || !worldJson) return res.status(400).json({ error: '缺少 chapterNum 或 worldJson' })
    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey' })

    const { generateChapter } = await import('./ai/generate.js')
    const chunkScript = await generateChapter({
      chapterNum,
      worldJson: typeof worldJson === 'string' ? JSON.parse(worldJson) : worldJson,
      prevSummary:  prevSummary  || '',
      choiceMade:   choiceMade   || '（玩家尚未选择）',
      storyHistory: storyHistory || [],
      apiKey,
      onProgress: () => {}
    })

    const rawFull  = (currentScript || '').trimEnd() + '\n\n' + chunkScript.trim()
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
      const compileErrors = errs.length > 0 ? errs : [compileEx.message]
      console.error('[generate-chapter] 编译异常:', compileEx.message)
      return res.status(500).json({
        error: `Ink 编译失败: ${compileEx.message}`,
        compileErrors,
        chunkScript,
        compileSrc: compileSrc.slice(-500)
      })
    }

    const inkJsonStr = (!errs.length && story) ? story.ToJson() : null
    res.json({ chunkScript, inkJsonStr, compileSrc, compileErrors: errs })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── /mvp/api/game/gen-scene  GameScene Agent（prod）────────
// 接收战斗上下文，调用 LLM 生成 Phaser Scene 代码字符串
// v2: 优先走 DSL 路径（缓存 → 模板 → LLM），大幅降低 token 消耗

app.post(`${BASE}/api/game/gen-scene`, async (req, res) => {
  try {
    const { ctx, apiKey, slug, cacheKey, useDSL } = req.body
    if (!ctx) return res.status(400).json({ error: '缺少 ctx 字段' })

    // ── 新路径：DSL 模式（默认启用）────────────────────────────────
    if (useDSL !== false) {
      const { generateGameScene, getBattleTemplate, dslToScene } = await import('./ai/gameSceneAgent.js')

      // 1. 优先使用快速模板（零延迟）
      if (ctx.useTemplate !== false) {
        const template = getBattleTemplate(ctx.worldTheme)
        const sceneCode = dslToScene(template, ctx)
        return res.json({ sceneCode, fromTemplate: true })
      }

      // 2. 调用 LLM 生成 DSL → Scene Code
      if (!apiKey) {
        // 无 apiKey 也用模板
        const template = getBattleTemplate(ctx.worldTheme)
        const sceneCode = dslToScene(template, ctx)
        return res.json({ sceneCode, fromTemplate: true })
      }

      const sceneCode = await generateGameScene(ctx, apiKey)
      res.json({ sceneCode, fromDSL: true })
      return
    }

    // ── 旧路径：代码生成模式（useDSL=false 时走这里，保持兼容）────────
    // 优先查数据库缓存
    if (slug && cacheKey) {
      const dbStory = storyDb.findBySlug(slug)
      if (dbStory) {
        const cached = gameSceneDb.find(dbStory.id, cacheKey)
        if (cached) {
          console.info(`[gen-scene] 命中数据库缓存: ${slug}/${cacheKey}`)
          return res.json({ sceneCode: cached.scene_code, fromCache: true })
        }
      }
    }

    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey 字段（无缓存时必需）' })

    const useTemplate = ctx.useTemplate !== false
    const { generateGameSceneFast } = await import('./ai/gameSceneAgent.js')
    const sceneCode = await generateGameSceneFast(ctx, apiKey, useTemplate)

    if (sceneCode && slug && cacheKey) {
      try {
        const dbStory = storyDb.findBySlug(slug)
        if (dbStory) {
          gameSceneDb.upsert(dbStory.id, cacheKey, sceneCode)
          console.info(`[gen-scene] 已持久化场景缓存: ${slug}/${cacheKey}`)
        }
      } catch (cacheErr) {
        console.warn('[gen-scene] 场景缓存写入失败:', cacheErr.message)
      }
    }

    res.json({ sceneCode, fromCache: false })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ══════════════════════════════════════════════════════════
// AI 开放世界游戏 API
// ══════════════════════════════════════════════════════════

// POST /mvp/api/world/create  创建开放世界游戏（VIP）
app.post(`${BASE}/api/world/create`, requireAuth, async (req, res) => {
  try {
    const { prompt, apiKey } = req.body
    if (!prompt) return res.status(400).json({ error: '缺少 prompt 字段' })
    if (!apiKey)  return res.status(400).json({ error: '缺少 apiKey 字段' })

    const { generateWorldConfig } = await import('./ai/WorldAgent.js')
    const worldConfig = await generateWorldConfig(prompt, apiKey)

    const title    = worldConfig.title || '未命名世界'
    const genre    = worldConfig.theme || 'fantasy'
    const slug     = title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '_').slice(0, 30) + '_' + Date.now()
    const userId   = req.user.id

    const existing = worldGameDb.findByUserIdAndSlug(userId, slug)
    let gameId, finalSlug
    if (existing) {
      gameId = existing.id; finalSlug = slug
    } else {
      gameId = worldGameDb.create({ userId, slug, title, genre, worldConfig }); finalSlug = slug
    }

    res.json({ slug: finalSlug, gameId, worldConfig })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/world/list  游戏列表（登录用户看自己的+公开；游客只看公开）
app.get(`${BASE}/api/world/list`, (req, res) => {
  try {
    const currentUser = extractUser(req)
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

    res.json(filtered)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/world/load/:slug  加载游戏配置+存档+区域缓存
app.get(`${BASE}/api/world/load/:slug`, (req, res) => {
  try {
    const currentUser = extractUser(req)
    const game        = worldGameDb.findBySlug(req.params.slug)

    if (!game) return res.status(404).json({ error: '游戏不存在' })
    if (game.is_public !== 1 && (!currentUser || game.user_id !== currentUser.id)) {
      return res.status(403).json({ error: '无权访问此游戏' })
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

    // 一并返回叙事大纲（如果已生成）
    const narrativeData = narrativeDb.get(game.id)
    const narrative = narrativeData ? {
      narrativeArc:  narrativeData.narrativeArc,
      currentActId:  narrativeData.currentActId,
      completedMQs:  narrativeData.completedMQs,
    } : null

    res.json({ slug: game.slug, gameId: game.id, title: game.title, genre: game.genre, worldConfig, save, zoneCaches, narrative })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/zone  加载或 LLM 生成区域内容
app.post(`${BASE}/api/world/zone`, async (req, res) => {
  try {
    const { gameId, zoneId, zone, worldConfig, playerState, eventLog, narrativeContext, apiKey } = req.body
    if (!zoneId || !worldConfig) return res.status(400).json({ error: '缺少 zoneId 或 worldConfig' })

    if (gameId) {
      const cached = worldGameDb.getZoneCache(gameId, zoneId)
      if (cached) {
        console.info(`[world/zone] 缓存命中: ${zoneId}`)
        return res.json(cached)
      }
    }

    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey（无缓存时必需）' })

    const { generateZone } = await import('./ai/WorldAgent.js')
    const zoneData = await generateZone({
      worldConfig,
      zone: zone || { id: zoneId, name: zoneId, type: 'field', brief: '', exits: [] },
      playerState: playerState || {}, eventLog: eventLog || [], narrativeContext, apiKey
    })

    if (gameId) {
      try { worldGameDb.setZoneCache(gameId, zoneId, zoneData) } catch (e) {
        console.warn('[world/zone] 缓存写入失败:', e.message)
      }
    }

    res.json(zoneData)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/zone-stream  区域内容流式生成（SSE）
app.post(`${BASE}/api/world/zone-stream`, async (req, res) => {
  try {
    const { gameId, zoneId, zone, worldConfig, playerState, eventLog, narrativeContext, timeContext, crossZoneContext, apiKey } = req.body
    if (!zoneId || !worldConfig) return res.status(400).json({ error: '缺少 zoneId 或 worldConfig' })

    // 检查缓存
    if (gameId) {
      const cached = worldGameDb.getZoneCache(gameId, zoneId)
      if (cached) {
        console.info(`[world/zone-stream] 缓存命中: ${zoneId}`)
        // 直接返回缓存结果（格式化为 done 事件）
        res.writeHead(200, {
          'Content-Type':      'text/event-stream; charset=utf-8',
          'Cache-Control':     'no-cache',
          'Connection':        'keep-alive',
          'X-Accel-Buffering': 'no',
        })
        res.write(`data: ${JSON.stringify({ type: 'done', result: cached, fromCache: true })}\n\n`)
        res.end()
        return
      }
    }

    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey（无缓存时必需）' })

    res.writeHead(200, {
      'Content-Type':      'text/event-stream; charset=utf-8',
      'Cache-Control':     'no-cache',
      'Connection':        'keep-alive',
      'X-Accel-Buffering': 'no',
    })

    const { generateZoneStream } = await import('./ai/WorldAgent.js')
    let finalResult = null

    for await (const chunk of generateZoneStream({
      worldConfig,
      zone: zone || { id: zoneId, name: zoneId, type: 'field', brief: '', exits: [] },
      playerState: playerState || {},
      eventLog: eventLog || [],
      narrativeContext,
      timeContext,
      crossZoneContext,
      apiKey
    })) {
      res.write(chunk)

      // 提取最终结果用于缓存
      try {
        const data = JSON.parse(chunk.replace('data: ', '').trim())
        if (data.type === 'done') finalResult = data.result
      } catch {}
    }

    // 缓存结果
    if (gameId && finalResult) {
      try {
        worldGameDb.setZoneCache(gameId, zoneId, finalResult)
        console.info(`[world/zone-stream] 已缓存: ${zoneId}`)
      } catch (e) {
        console.warn('[world/zone-stream] 缓存写入失败:', e.message)
      }
    }

    res.end()
  } catch (e) {
    try {
      res.write(`data: ${JSON.stringify({ type: 'error', msg: e.message })}\n\n`)
      res.end()
    } catch {}
  }
})

// POST /mvp/api/world/npc-dialog  LLM 生成 NPC 对话（非流式，保留兼容）
app.post(`${BASE}/api/world/npc-dialog`, async (req, res) => {
  try {
    const { worldConfig, npc, playerState, dialogHistory, apiKey } = req.body
    if (!npc || !worldConfig || !apiKey) return res.status(400).json({ error: '缺少必要字段' })
    const { generateNpcDialog } = await import('./ai/WorldAgent.js')
    const dialog = await generateNpcDialog({ worldConfig, npc, playerState, dialogHistory, apiKey })
    res.json(dialog)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/npc-dialog-stream  NPC 对话 SSE 流式（含记忆 + 任务上下文）
app.post(`${BASE}/api/world/npc-dialog-stream`, async (req, res) => {
  try {
    const { worldConfig, npc, playerState, dialogHistory, npcMemories, activeQuests, timeContext, crossZoneContext, apiKey } = req.body
    if (!npc || !worldConfig || !apiKey) return res.status(400).json({ error: '缺少必要字段' })

    res.writeHead(200, {
      'Content-Type':      'text/event-stream; charset=utf-8',
      'Cache-Control':     'no-cache',
      'Connection':        'keep-alive',
      'X-Accel-Buffering': 'no',
    })

    const { generateNpcDialogStream } = await import('./ai/WorldAgent.js')
    for await (const chunk of generateNpcDialogStream({ worldConfig, npc, playerState, dialogHistory, npcMemories, activeQuests, timeContext, crossZoneContext, apiKey })) {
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

// POST /mvp/api/world/gen-quest  AI 生成情境任务
app.post(`${BASE}/api/world/gen-quest`, async (req, res) => {
  try {
    const { worldConfig, npc, playerState, worldState, zone, eventLog, apiKey } = req.body
    if (!npc || !worldConfig || !apiKey) return res.status(400).json({ error: '缺少必要字段' })
    const { generateQuestFromNpc } = await import('./ai/WorldAgent.js')
    const quest = await generateQuestFromNpc({ worldConfig, npc, playerState, worldState, zone, eventLog, apiKey })
    res.json(quest)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/event-outcome  LLM 生成事件结果
app.post(`${BASE}/api/world/event-outcome`, async (req, res) => {
  try {
    const { worldConfig, event, choice, playerState, apiKey } = req.body
    if (!event || !choice || !worldConfig || !apiKey) return res.status(400).json({ error: '缺少必要字段' })
    const { generateEventOutcome } = await import('./ai/WorldAgent.js')
    const outcome = await generateEventOutcome({ worldConfig, event, choice, playerState, apiKey })
    res.json(outcome)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ══════════════════════════════════════════════════════════
// 叙事大纲 API（NarrativeArc）
// ══════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════
// 战斗 DSL 缓存 API（BattleDSL）
// ══════════════════════════════════════════════════════════

// POST /mvp/api/world/battle-pregenerate  批量预生成战斗 DSL（进入区域后后台调用）
app.post(`${BASE}/api/world/battle-pregenerate`, async (req, res) => {
  try {
    const { gameId, count, worldTheme, apiKey } = req.body
    if (!gameId) return res.status(400).json({ error: '缺少 gameId' })
    const n = Math.min(count || 5, 10) // 一次最多预生成 10 个

    const { generateBattleDSL, getBattleTemplate } = await import('./ai/gameSceneAgent.js')
    const results = []

    for (let i = 0; i < n; i++) {
      const cacheKey = `battle_${Date.now()}_${i}`
      let dsl

      // 优先使用内置模板（零延迟）
      if (!apiKey || Math.random() < 0.3) {
        dsl = getBattleTemplate(worldTheme || 'fantasy')
      } else {
        // 调用 LLM 生成 DSL
        try {
          dsl = await generateBattleDSL({ worldTheme, difficulty: 'normal' }, apiKey)
        } catch (e) {
          console.warn('[battle-pregenerate] LLM 调用失败，使用模板:', e.message)
          dsl = getBattleTemplate(worldTheme || 'fantasy')
        }
      }

      battleCacheDb.upsert(gameId, cacheKey, dsl)
      results.push({ cacheKey, dsl })
    }

    console.info(`[battle-pregenerate] 已预生成 ${results.length} 个战斗 DSL，gameId=${gameId}`)
    res.json({ ok: true, count: results.length, results })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/world/battle-cache/:slug  获取某游戏的战斗缓存列表
app.get(`${BASE}/api/world/battle-cache/:slug`, (req, res) => {
  try {
    const game = worldGameDb.findBySlug(req.params.slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })

    const rows = battleCacheDb.listByGame(game.id)
    const caches = rows.map(r => ({ cacheKey: r.cache_key, dsl: JSON.parse(r.dsl_json) }))
    res.json(caches)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/battle-dsl  战斗 DSL 生成（优先缓存，其次模板，最后 LLM）
app.post(`${BASE}/api/world/battle-dsl`, async (req, res) => {
  try {
    const { gameId, ctx, apiKey, preferCache } = req.body
    if (!gameId) return res.status(400).json({ error: '缺少 gameId' })

    // 1. 优先从缓存随机取一个
    if (preferCache !== false) {
      const cached = battleCacheDb.getRandom(gameId)
      if (cached) {
        return res.json({ dsl: cached, fromCache: true })
      }
    }

    // 2. 无缓存时用模板
    const { generateBattleDSL, getBattleTemplate } = await import('./ai/gameSceneAgent.js')
    if (!apiKey) {
      const template = getBattleTemplate(ctx?.worldTheme || 'fantasy')
      return res.json({ dsl: template, fromTemplate: true })
    }

    // 3. 调用 LLM 生成
    const dsl = await generateBattleDSL(ctx || {}, apiKey)
    res.json({ dsl, fromLLM: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/battle-scene  完整战斗场景生成（DSL → Scene Code）
app.post(`${BASE}/api/world/battle-scene`, async (req, res) => {
  try {
    const { gameId, ctx, apiKey } = req.body
    if (!ctx) return res.status(400).json({ error: '缺少 ctx' })

    // 1. 尝试从缓存取 DSL
    let dsl = null
    if (gameId) {
      dsl = battleCacheDb.getRandom(gameId)
    }

    // 2. 无缓存时生成 DSL
    if (!dsl) {
      const { generateBattleDSL, getBattleTemplate } = await import('./ai/gameSceneAgent.js')
      if (apiKey) {
        try {
          dsl = await generateBattleDSL(ctx, apiKey)
        } catch (e) {
          console.warn('[battle-scene] DSL 生成失败，使用模板:', e.message)
          dsl = getBattleTemplate(ctx.worldTheme || 'fantasy')
        }
      } else {
        dsl = getBattleTemplate(ctx.worldTheme || 'fantasy')
      }
    }

    // 3. DSL → Scene Code
    const { dslToScene } = await import('./ai/gameSceneAgent.js')
    const sceneCode = dslToScene(dsl, ctx)

    res.json({ sceneCode, dsl, fromCache: !!gameId && !!battleCacheDb.get(gameId, 'any') })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ══════════════════════════════════════════════════════════

// POST /mvp/api/world/narrative/generate  生成叙事大纲（需登录 + apiKey）
// 在世界创建后调用，生成的大纲持久化到 world_narrative 表
app.post(`${BASE}/api/world/narrative/generate`, requireAuth, async (req, res) => {
  try {
    const { slug, apiKey } = req.body
    if (!slug)   return res.status(400).json({ error: '缺少 slug' })
    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey' })

    const game = worldGameDb.findByUserIdAndSlug(req.user.id, slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })

    // 如果已经有大纲直接返回（幂等）
    const existing = narrativeDb.get(game.id)
    if (existing) return res.json({ narrativeArc: existing.narrativeArc, currentActId: existing.currentActId, completedMQs: existing.completedMQs, cached: true })

    const worldConfig = JSON.parse(game.world_config)
    const { generateNarrativeArc } = await import('./ai/WorldAgent.js')
    const narrativeArc = await generateNarrativeArc(worldConfig, apiKey)

    // 初始幕次 = 第一幕
    const currentActId = narrativeArc.acts?.[0]?.id || ''
    narrativeDb.upsert({ gameId: game.id, narrativeArc, currentActId, completedMQs: [] })

    res.json({ narrativeArc, currentActId, completedMQs: [], cached: false })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/world/narrative/:slug  读取叙事大纲
app.get(`${BASE}/api/world/narrative/:slug`, (req, res) => {
  try {
    const currentUser = extractUser(req)
    const game        = worldGameDb.findBySlug(req.params.slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })
    if (game.is_public !== 1 && (!currentUser || game.user_id !== currentUser.id)) {
      return res.status(403).json({ error: '无权访问' })
    }

    const data = narrativeDb.get(game.id)
    if (!data) return res.status(404).json({ error: '尚未生成叙事大纲' })

    res.json(data)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/narrative/advance  推进大纲进度（完成主线任务/换幕）
app.post(`${BASE}/api/world/narrative/advance`, requireAuth, (req, res) => {
  try {
    const { slug, currentActId, completedMQs } = req.body
    if (!slug) return res.status(400).json({ error: '缺少 slug' })

    const game = worldGameDb.findByUserIdAndSlug(req.user.id, slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })

    narrativeDb.advance({ gameId: game.id, currentActId, completedMQs })
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/save  保存进度（需登录）
app.post(`${BASE}/api/world/save`, requireAuth, (req, res) => {
  try {
    const { slug, playerState, worldState, eventLog, currentZone } = req.body
    if (!slug) return res.status(400).json({ error: '缺少 slug' })
    const userId = req.user.id
    const game   = worldGameDb.findBySlug(slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })
    worldGameDb.upsertSave({ userId, gameId: game.id, playerState, worldState, eventLog, currentZone })
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ══════════════════════════════════════════════════════════
// GM Agent API
// ══════════════════════════════════════════════════════════

// POST /mvp/api/world/gm-tick  GM 决策接口（由 GMAgent 客户端调用）
app.post(`${BASE}/api/world/gm-tick`, async (req, res) => {
  try {
    const {
      apiKey, worldConfig, playerState, eventLog,
      currentZoneId, worldState, narrativeContext,
      timeContext, recentHookTypes, _forceHookType
    } = req.body

    if (!apiKey)   return res.status(400).json({ error: '缺少 apiKey' })
    if (!worldConfig) return res.status(400).json({ error: '缺少 worldConfig' })

    const { generateGMHook } = await import('./ai/GMAgent.js')
    const hook = await generateGMHook({
      worldConfig, playerState, eventLog,
      currentZoneId, worldState, narrativeContext,
      timeContext, recentHookTypes,
      apiKey, _forceHookType
    })

    res.json({ hook })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ══════════════════════════════════════════════════════════
// 内容市场 API —— .ink + .world.json 打包 / fork / 导出
// ══════════════════════════════════════════════════════════

// GET /mvp/api/market/list  内容市场列表（公开故事 + 公开世界）
app.get(`${BASE}/api/market/list`, (req, res) => {
  try {
    const currentUser = extractUser(req)

    // 公开 VIP 故事
    const stories = storyDb.listPublic().map(s => {
      const world = JSON.parse(s.world_json)
      return {
        id:          s.id,
        type:        'story',
        slug:        s.slug,
        title:       s.title,
        description: world.meta?.description || '',
        author:      s.username,
        userId:      s.user_id,
        createdAt:   s.created_at * 1000,
        isOwn:       currentUser?.id === s.user_id,
        canFork:     true
      }
    })

    // 公开开放世界
    const worlds = worldGameDb.listPublic().map(g => {
      const wc = JSON.parse(g.world_config || '{}')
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
        isOwn:       currentUser?.id === g.user_id,
        canFork:     true
      }
    })

    const list = [...stories, ...worlds].sort((a, b) => b.createdAt - a.createdAt)
    res.json(list)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/market/export/story/:slug  导出故事包（.ink + .world.json 打包）
// 游客可访问（公开故事）；已登录用户可访问自己的私有故事
app.get(`${BASE}/api/market/export/story/:slug`, (req, res) => {
  try {
    const currentUser = extractUser(req)
    const story       = storyDb.findBySlug(req.params.slug)
    if (!story) return res.status(404).json({ error: '故事不存在' })

    // 权限：公开或自己的
    if (story.is_public !== 1 && (!currentUser || story.user_id !== currentUser.id)) {
      return res.status(403).json({ error: '无权访问' })
    }

    // 取最新章节
    const latestChapter = chapterDb.getLatestChapter(story.id)
    const inkScript     = latestChapter?.full_script  || story.ink_script
    const inkJson       = latestChapter?.full_ink_json || story.ink_json

    // 返回打包数据（前端可下载或 fork）
    res.json({
      slug:        story.slug,
      title:       story.title,
      exportedAt:  Date.now(),
      format:      'rpgmaker-story-v1',
      worldJson:   JSON.parse(story.world_json),
      inkScript,
      inkJson:     JSON.parse(inkJson),
      meta: {
        originalAuthor: story.username || 'unknown',
        originalSlug:   story.slug,
        forkable:       story.is_public === 1
      }
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// GET /mvp/api/market/export/world/:slug  导出世界包（.world.json + 区域配置）
app.get(`${BASE}/api/market/export/world/:slug`, (req, res) => {
  try {
    const currentUser = extractUser(req)
    const game        = worldGameDb.findBySlug(req.params.slug)
    if (!game) return res.status(404).json({ error: '世界不存在' })

    if (game.is_public !== 1 && (!currentUser || game.user_id !== currentUser.id)) {
      return res.status(403).json({ error: '无权访问' })
    }

    // 区域缓存（地图数据）
    const zoneCaches = worldGameDb.listZoneCaches(game.id)
      .reduce((acc, r) => { acc[r.zone_id] = JSON.parse(r.zone_data); return acc }, {})

    res.json({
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
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/market/fork/story  Fork 一个公开故事（基于他人故事创建自己的副本）
app.post(`${BASE}/api/market/fork/story`, requireAuth, async (req, res) => {
  try {
    const { sourceSlug } = req.body
    if (!sourceSlug) return res.status(400).json({ error: '缺少 sourceSlug' })

    const source = storyDb.findBySlug(sourceSlug)
    if (!source)            return res.status(404).json({ error: '源故事不存在' })
    if (source.is_public !== 1) return res.status(403).json({ error: '源故事未公开，无法 fork' })

    const userId = req.user.id

    // 取最新版本
    const latestChapter = chapterDb.getLatestChapter(source.id)
    const inkScript     = latestChapter?.full_script  || source.ink_script
    const inkJson       = latestChapter?.full_ink_json || source.ink_json

    // 生成新 slug（fork_前缀 + 源slug + 时间戳）
    const newSlug = `fork_${sourceSlug.slice(0, 20)}_${Date.now()}`

    // 修改 world_json：注明 fork 来源
    const worldJson     = JSON.parse(source.world_json)
    worldJson.meta      = worldJson.meta || {}
    worldJson.meta.forkedFrom        = sourceSlug
    worldJson.meta.forkedFromAuthor  = source.username || 'unknown'
    worldJson.meta.title             = `[fork] ${worldJson.meta.title || source.title}`

    // 检查是否已经 fork 过相同故事
    const existingFork = storyDb.findByUserIdAndSlug(userId, newSlug)
    if (existingFork) return res.json({ slug: newSlug, storyId: existingFork.id, alreadyForked: true })

    const storyId = storyDb.create({
      userId,
      slug:      newSlug,
      title:     worldJson.meta.title,
      worldJson,
      inkScript,
      inkJson: typeof inkJson === 'string' ? inkJson : JSON.stringify(inkJson)
    })

    res.json({ slug: newSlug, storyId, forkedFrom: sourceSlug })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/market/fork/world  Fork 一个公开世界
app.post(`${BASE}/api/market/fork/world`, requireAuth, async (req, res) => {
  try {
    const { sourceSlug } = req.body
    if (!sourceSlug) return res.status(400).json({ error: '缺少 sourceSlug' })

    const source = worldGameDb.findBySlug(sourceSlug)
    if (!source)            return res.status(404).json({ error: '源世界不存在' })
    if (source.is_public !== 1) return res.status(403).json({ error: '源世界未公开，无法 fork' })

    const userId = req.user.id

    const worldConfig     = JSON.parse(source.world_config)
    worldConfig.forkedFrom       = sourceSlug
    worldConfig.forkedFromAuthor = source.username || 'unknown'
    const newTitle = `[fork] ${source.title}`
    const newSlug  = `fork_${sourceSlug.slice(0, 18)}_${Date.now()}`

    const gameId = worldGameDb.create({
      userId,
      slug:        newSlug,
      title:       newTitle,
      genre:       source.genre,
      worldConfig
    })

    // 复制区域缓存（加速启动）
    const zoneCaches = worldGameDb.listZoneCaches(source.id)
    for (const zc of zoneCaches) {
      try {
        worldGameDb.setZoneCache(gameId, zc.zone_id, JSON.parse(zc.zone_data))
      } catch {}
    }

    res.json({ slug: newSlug, gameId, forkedFrom: sourceSlug })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/publish/:slug  公开游戏
app.post(`${BASE}/api/world/publish/:slug`, requireAuth, (req, res) => {
  try {
    const game = worldGameDb.findByUserIdAndSlug(req.user.id, req.params.slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })
    worldGameDb.setPublic(game.id, true)
    res.json({ ok: true, isPublic: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/world/unpublish/:slug  取消公开
app.post(`${BASE}/api/world/unpublish/:slug`, requireAuth, (req, res) => {
  try {
    const game = worldGameDb.findByUserIdAndSlug(req.user.id, req.params.slug)
    if (!game) return res.status(404).json({ error: '游戏不存在' })
    worldGameDb.setPublic(game.id, false)
    res.json({ ok: true, isPublic: false })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── 前端静态文件（dist/），挂载在 /mvp/ ──────────────────

if (existsSync(DIST)) {
  app.use(BASE, express.static(DIST))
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
