/**
 * ChapterBuffer.js
 * 分章节流式生成的缓冲管理器
 *
 * 职责：
 * 1. 接管 GameController 的 chapter_end tag 事件
 * 2. 后台预生成下一章节的 Ink 脚本
 * 3. 将新章节片段拼接注入到运行中的 InkEngine（通过动态编译 + 热替换）
 * 4. 玩家到达章节末尾时，若下一章已就绪则无缝衔接；否则显示"生成中"loading 帧
 *
 * VIP 用户：
 * - 章节生成请求附带 Authorization token
 * - 服务端会将章节脚本持久化到数据库
 * - 重新打开故事时可从数据库恢复完整进度
 */

import { createEngineFromJson } from './InkEngine.js'
import { getToken, isLoggedIn } from '../auth/auth.js'

const API_BASE = import.meta.env.VITE_BASE?.replace(/\/$/, '') || ''

// ─────────────────────────────────────────────────────────
// 编译辅助（调用后端接口）
// ─────────────────────────────────────────────────────────

async function compileInkScript(fullScript) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${API_BASE}/api/compile-ink`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: fullScript })
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Ink 编译失败')
  }
  return res.json()   // inkJson 字符串（inkjs Story 构造函数可直接接受）
}

// ─────────────────────────────────────────────────────────
// ChapterBuffer
// ─────────────────────────────────────────────────────────

export class ChapterBuffer {
  /**
   * @param {object} options
   * @param {object}   options.worldJson      世界配置
   * @param {string}   options.currentScript  当前完整 ink 源码
   * @param {string}   options.apiKey         GLM API Key（dev 模式）
   * @param {boolean}  options.devMode        是否开发模式（有 apiKey 才生成）
   * @param {string}   [options.slug]         故事 slug（用于持久化回写）
   * @param {boolean}  [options.isVip]        是否 VIP 用户（使用数据库持久化）
   * @param {function} options.onChapterReady (chapterNum, newEngine) => void
   * @param {function} options.onStatus       (msg) => void
   */
  constructor(options) {
    this.worldJson     = options.worldJson
    this.currentScript = options.currentScript || ''
    this.apiKey        = options.apiKey        || ''
    this.devMode       = options.devMode       ?? false
    this.slug          = options.slug          || ''
    this.isVip         = options.isVip         ?? false
    this.onChapterReady = options.onChapterReady || null
    this.onStatus       = options.onStatus       || null

    // 章节状态
    this._currentChapter  = 1
    this._nextChapter     = 2
    this._lastChoiceText  = ''
    this._lastContextText = ''

    // 预生成缓冲
    this._buffer = {}

    // 是否已禁用
    this._disabled = !this.devMode || !this.apiKey
  }

  /**
   * 通知 Buffer：玩家到达了某章节的 chapter_end 节点
   */
  onChapterEnd(nextChapterNum, choiceText, contextText) {
    this._nextChapter     = nextChapterNum
    this._lastChoiceText  = choiceText  || ''
    this._lastContextText = contextText || ''

    if (!this._buffer[nextChapterNum]) {
      this._prefetchChapter(nextChapterNum)
    }
  }

  /**
   * 通知 Buffer：玩家已选了某个选项
   */
  onChoiceMade(choiceText) {
    this._lastChoiceText = choiceText
  }

  /**
   * 玩家实际到达章节末尾，请求切换到下一章
   * @returns {Promise<object|null>} 新 InkEngine 或 null
   */
  async requestNextChapter(currentEngine) {
    const nextNum = this._nextChapter
    const buf = this._buffer[nextNum]

    if (!buf) {
      this._prefetchChapter(nextNum)
    }

    const newEngine = await this._waitForChapter(nextNum, 60000)
    if (newEngine) {
      this._currentChapter = nextNum
      this._nextChapter    = nextNum + 1
      if (this._buffer[nextNum]) {
        this._buffer[nextNum]._consumed = true
      }
    }
    return newEngine
  }

  getChapterStatus(chapterNum) {
    return this._buffer[chapterNum]?.status || 'none'
  }

  setCurrentScript(script) {
    this.currentScript = script
  }

  // ─────────────────────────────────────────────
  // 内部：后台预生成
  // ─────────────────────────────────────────────

  _prefetchChapter(chapterNum) {
    if (this._disabled) return
    if (this._buffer[chapterNum]) return

    this._buffer[chapterNum] = { status: 'generating', engine: null, script: null, error: null }
    this.onStatus?.(`后台生成第${chapterNum}章...`)

    this._doGenerateChapter(chapterNum).catch(err => {
      console.error(`[ChapterBuffer] 第${chapterNum}章生成失败:`, err)
      this._buffer[chapterNum] = { status: 'error', engine: null, script: null, error: err.message }
      this.onStatus?.(`⚠️ 第${chapterNum}章生成失败: ${err.message}`)
    })
  }

  async _doGenerateChapter(chapterNum) {
    // ① 确定使用哪个接口（VIP 登录用数据库持久化接口）
    const useVipEndpoint = this.isVip && isLoggedIn()
    const endpoint = useVipEndpoint ? `${API_BASE}/api/vip/generate-chapter` : `${API_BASE}/api/generate-chapter`

    const headers = { 'Content-Type': 'application/json' }
    if (useVipEndpoint) {
      const token = getToken()
      if (token) headers['Authorization'] = `Bearer ${token}`
    }

    // ② 调用后端接口生成章节 Ink 片段
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        chapterNum,
        worldJson:     this.worldJson,
        prevSummary:   this._lastContextText,
        choiceMade:    this._lastChoiceText,
        apiKey:        this.apiKey,
        slug:          this.slug,
        currentScript: this.currentScript
      })
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || `第${chapterNum}章生成接口失败`)
    }

    const { chunkScript } = await res.json()
    if (!chunkScript) throw new Error('章节脚本为空')

    // ③ 拼接完整脚本
    const fullScript = this.currentScript.trimEnd() + '\n\n' + chunkScript.trim()

    // ④ 重新编译完整脚本
    const inkJson = await compileInkScript(fullScript)

    // ⑤ 更新当前完整脚本
    this.currentScript = fullScript

    // ⑥ 创建新引擎
    const engine = await createEngineFromJson(inkJson)

    this._buffer[chapterNum] = {
      status: 'ready',
      engine,
      inkJson,
      fullScript,
      chunkScript,
      error: null
    }

    this.onStatus?.(`第${chapterNum}章已就绪`)
    this.onChapterReady?.(chapterNum, engine, inkJson, fullScript)
  }

  _waitForChapter(chapterNum, timeoutMs) {
    return new Promise((resolve) => {
      const buf = this._buffer[chapterNum]
      if (buf?.status === 'ready') { resolve(buf.engine); return }
      if (buf?.status === 'error') { resolve(null); return }

      const deadline = Date.now() + timeoutMs
      const poll = () => {
        const b = this._buffer[chapterNum]
        if (b?.status === 'ready') { resolve(b.engine); return }
        if (b?.status === 'error' || Date.now() > deadline) { resolve(null); return }
        setTimeout(poll, 300)
      }
      setTimeout(poll, 300)
    })
  }
}
