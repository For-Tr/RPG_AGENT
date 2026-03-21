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
    // _currentChapter：当前正在播放的章节号
    // _pendingNextChapter： chapter_end tag 声明的下一章号（由 onChapterEnd 设置）
    this._currentChapter     = 1
    this._pendingNextChapter = 2   // 由 onChapterEnd tag 写入，不由 requestNextChapter 修改
    this._lastChoiceText     = ''
    this._lastContextText    = ''
    this._storyHistory       = []  // 完整历史链：[{ chapterNum, choiceText, contextText }]

    // 预生成缓冲：{ [chapterNum]: { status, engine, fullScript, chunkScript, error } }
    this._buffer = {}

    // 是否已禁用
    this._disabled = !this.devMode || !this.apiKey
  }

  /**
   * 通知 Buffer：玩家到达了某章节的 chapter_end 节点
   * nextChapterNum 来自 Ink tag（# chapter_end: N）
   */
  onChapterEnd(nextChapterNum, choiceText, contextText, storyHistory) {
    this._pendingNextChapter = nextChapterNum
    this._lastChoiceText     = choiceText  || ''
    this._lastContextText    = contextText || ''
    this._storyHistory       = storyHistory || []

    // 提前预生成（此时玩家还在选择，异步在后台跑）
    if (!this._buffer[nextChapterNum]) {
      this._prefetchChapter(nextChapterNum)
    }
  }

  /**
   * 通知 Buffer：玩家已选了某个选项（非 chapter_end 帧时）
   */
  onChoiceMade(choiceText) {
    this._lastChoiceText = choiceText
  }

  /**
   * 玩家实际到达章节末尾，请求切换到下一章
   * 注意：此方法只负责等待章节就绪并返回引擎，
   *       _currentChapter / _pendingNextChapter 的推进由调用方（GameController）完成
   * @param {number} nextChapterNum  要切换到的章节号（由调用方明确传入，避免读错内部状态）
   * @returns {Promise<{engine, fullScript}|null>}
   */
  async requestNextChapter(nextChapterNum) {
    // 确保在等待期间不被 onChapterEnd 的 _pendingNextChapter 干扰
    const targetNum = nextChapterNum

    if (!this._buffer[targetNum]) {
      this._prefetchChapter(targetNum)
    }

    const result = await this._waitForChapter(targetNum, 90000)
    if (result) {
      // 只有成功拿到章节后，才更新当前章节号
      this._currentChapter = targetNum
      if (this._buffer[targetNum]) {
        this._buffer[targetNum]._consumed = true
      }
    }
    return result
  }

  getChapterStatus(chapterNum) {
    return this._buffer[chapterNum]?.status || 'none'
  }

  setCurrentScript(script) {
    this.currentScript = script
  }

  /**
   * 读档恢复后同步章节状态
   */
  restoreChapterState(currentChapter, nextChapter) {
    this._currentChapter     = currentChapter
    this._pendingNextChapter = nextChapter
  }

  // ─────────────────────────────────────────────
  // 内部：后台预生成
  // ─────────────────────────────────────────────

  _prefetchChapter(chapterNum) {
    if (this._disabled) return
    if (this._buffer[chapterNum]) return

    this._buffer[chapterNum] = { status: 'generating', engine: null, fullScript: null, chunkScript: null, error: null }
    this.onStatus?.(`后台生成第${chapterNum}章...`)

    this._doGenerateChapter(chapterNum).catch(err => {
      console.error(`[ChapterBuffer] 第${chapterNum}章生成失败:`, err)
      this._buffer[chapterNum] = { status: 'error', engine: null, fullScript: null, chunkScript: null, error: err.message }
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
    // 传入 currentScript（截至目前的完整脚本），服务端会在服务端拼接并编译
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        chapterNum,
        worldJson:    this.worldJson,
        prevSummary:  this._lastContextText,
        choiceMade:   this._lastChoiceText,
        storyHistory: this._storyHistory,    // 完整历史链，让模型明确知道剥情走到了哪里
        apiKey:        this.apiKey,
        slug:          this.slug,
        currentScript: this.currentScript
      })
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      // 把详细的编译错误列表也附在错误信息里，方便调试
      const detail = (err.compileErrors && err.compileErrors.length > 0)
        ? `\n编译错误：${err.compileErrors.slice(0, 3).join(' | ')}`
        : ''
      throw new Error((err.error || `第${chapterNum}章生成接口失败`) + detail)
    }

    const data = await res.json()
    const { chunkScript, inkJsonStr, compileSrc } = data
    if (!chunkScript) throw new Error('章节脚本为空')

    // ③ 优先使用服务端返回的 compileSrc（已经拼接+修复+VAR补全），
    //    回退为客户端自行拼接（保证两端一致）
    const fullScript = compileSrc || (this.currentScript.trimEnd() + '\n\n' + chunkScript.trim())

    // ④ 编译：优先使用服务端返回的 inkJsonStr，否则自行调用 compile-ink
    let inkJson
    if (inkJsonStr) {
      inkJson = inkJsonStr  // 服务端已编译，直接用，省去一次 HTTP 往返
    } else {
      inkJson = await compileInkScript(fullScript)
    }

    // ⑤ 更新当前完整脚本（只在本章成功后才更新，避免失败时脚本被污染）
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

  /**
   * 等待指定章节就绪，返回 { engine, fullScript } 或 null（超时/失败）
   */
  _waitForChapter(chapterNum, timeoutMs) {
    return new Promise((resolve) => {
      const check = () => {
        const buf = this._buffer[chapterNum]
        if (buf?.status === 'ready') {
          resolve({ engine: buf.engine, fullScript: buf.fullScript, inkJson: buf.inkJson })
          return
        }
        if (buf?.status === 'error') { resolve(null); return }
      }

      check()  // 立即检查一次

      const deadline = Date.now() + timeoutMs
      const poll = () => {
        const buf = this._buffer[chapterNum]
        if (buf?.status === 'ready') {
          resolve({ engine: buf.engine, fullScript: buf.fullScript, inkJson: buf.inkJson })
          return
        }
        if (buf?.status === 'error' || Date.now() > deadline) { resolve(null); return }
        setTimeout(poll, 300)
      }
      setTimeout(poll, 300)
    })
  }
}
