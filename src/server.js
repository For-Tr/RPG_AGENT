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
import bcrypt from 'bcryptjs'
import { signToken, requireAuth, extractUser } from './auth/middleware.js'
import { userDb, storyDb, chapterDb, saveDb } from './db/database.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT        = join(__dirname, '..')
const DIST        = join(ROOT, 'dist')
const STORIES_DIR = process.env.STORIES_DIR || join(ROOT, 'stories')
const PORT        = process.env.PORT || 3000
const BASE        = '/mvp'

mkdirSync(STORIES_DIR, { recursive: true })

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

// GET /mvp/api/stories  返回内置故事 + 所有 VIP 生成故事
app.get(`${BASE}/api/stories`, (req, res) => {
  try {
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
    const dbStories = storyDb.listAll().map(s => {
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

    res.json({
      slug:        story.slug,
      title:       story.title,
      worldJson:   JSON.parse(story.world_json),
      inkJson:     JSON.parse(currentInkJson),
      inkScript:   currentScript,
      storyId:     story.id,
      maxChapter:  latestChapter ? latestChapter.chapter_num : 1
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/vip/generate-chapter  生成并持久化章节
app.post(`${BASE}/api/vip/generate-chapter`, requireAuth, async (req, res) => {
  try {
    const { chapterNum, worldJson, prevSummary, choiceMade, apiKey, slug, currentScript } = req.body
    if (!chapterNum || !worldJson) return res.status(400).json({ error: '缺少 chapterNum 或 worldJson' })
    if (!apiKey) return res.status(400).json({ error: '缺少 apiKey' })

    const { generateChapter } = await import('./ai/generate.js')
    const chunkScript = await generateChapter({
      chapterNum,
      worldJson: typeof worldJson === 'string' ? JSON.parse(worldJson) : worldJson,
      prevSummary: prevSummary || '',
      choiceMade:  choiceMade  || '（玩家尚未选择）',
      apiKey,
      onProgress: () => {}
    })

    // 拼接完整脚本并编译
    const fullScript = (currentScript || '').trimEnd() + '\n\n' + chunkScript.trim()

    // 修复常见 Ink 格式问题
    const fixedFull = fullScript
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

    res.json({ chunkScript, inkJsonStr, compileErrors: errs })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// POST /mvp/api/vip/save  存档到数据库
app.post(`${BASE}/api/vip/save`, requireAuth, (req, res) => {
  try {
    const { slug, inkState, checkpoints, lastScene, lastText, idSeq, currentScript } = req.body
    if (!slug) return res.status(400).json({ error: '缺少 slug' })

    const userId  = req.user.id
    const dbStory = storyDb.findByUserIdAndSlug(userId, slug)
    if (!dbStory) return res.status(404).json({ error: '故事不存在' })

    saveDb.upsert({
      userId, storyId: dbStory.id,
      inkState, checkpoints, lastScene, lastText, idSeq, currentScript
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
      inkState:     JSON.parse(save.ink_state),
      checkpoints:  JSON.parse(save.checkpoints),
      lastScene:    save.last_scene,
      lastText:     save.last_text,
      idSeq:        save.id_seq,
      currentScript: save.current_script,
      savedAt:      save.saved_at
    })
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

    const { Compiler } = await import('inkjs/full')
    const compileErrors = []
    const compiler = new Compiler(compileSrc, {
      errorHandler: (msg, type) => { if (type === 2) compileErrors.push(msg) }
    })
    const story = compiler.Compile()
    if (compileErrors.length > 0) {
      return res.status(500).json({ error: compileErrors.join('; '), compileErrors })
    }
    res.json(story.ToJson())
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
