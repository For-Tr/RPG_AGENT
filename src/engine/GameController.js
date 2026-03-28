/**
 * GameController.js
 * 游戏主控制器，串联 InkEngine 和 Renderer
 * 支持关键节点 Checkpoint 记录与回溯
 * 支持分章节流式生成（ChapterBuffer 集成）
 */

import { createEngineFromJson } from './InkEngine.js'
import { Renderer } from './Renderer.js'
import { ChapterBuffer } from './ChapterBuffer.js'

/**
 * Checkpoint 结构：
 * {
 *   id:          number,    // 自增 id
 *   snapshot:    string,    // inkjs state JSON
 *   choices:     Choice[],  // 当时的选项列表
 *   chosenIndex: number|null, // 选了哪个（-1 = 还未选择）
 *   chosenText:  string,    // 选择文本（用于历史展示）
 *   scene:       string,    // 当时场景 id
 *   contextText: string,    // 选项前最后一句对话
 * }
 */

export class GameController {
  /**
   * @param {object} world    world.json 内容
   * @param {object} inkJson  编译后的 ink JSON
   * @param {object} elements DOM 元素引用
   * @param {object} [chapterOptions]  分章节生成配置
   * @param {string}  [chapterOptions.apiKey]        GLM API Key
   * @param {string}  [chapterOptions.currentScript] 当前完整 ink 源码
   * @param {boolean} [chapterOptions.devMode]       是否开发模式
   */
  constructor(world, inkJson, elements, chapterOptions = {}) {
    this.world   = world
    this.inkJson = inkJson
    this.el      = elements

    this._engine   = null
    this._renderer = null
    this._waitingForInput = false

    // checkpoint 栈
    this._checkpoints     = []
    this._checkpointIdSeq = 0

    // 当前上下文（用于 checkpoint 快照）
    this._lastText  = ''
    this._lastScene = ''

    // 剧情历史摘要：每章结束时记录「章节号 + 玩家选择 + 选项前最后一句话」
    // 用于下一章生成时给模型提供有意义的上下文，避免模型因缺乏记忆而回到起点重复剧情
    // 结构：[{ chapterNum, choiceText, contextText }]
    this._storyHistory = []

    // 近期对话历史（用于游戏场景上下文构建）
    // 每帧有文字时追加，最多保留最近 20 条
    this._dialogueHistory = []

    // 历史面板回调
    this.onCheckpointUpdate = null   // (checkpoints) => void

    // ── 分章节生成 ──────────────────────────────────
    // 是否开启分章节模式（只有传入 apiKey 才开启）
    this._chapterMode = !!(chapterOptions.apiKey)
    this._chapterBuffer = null
    this._chapterOptions = chapterOptions

    // 当前正在播放的章节号（用于切换时传给 requestNextChapter）
    this._currentChapterNum = 1

    // 当前章节结束 tag 声明的下一章号（由 chapter_end tag 写入）
    this._pendingNextChapterNum = 2

    // 服务端已持久化的最大章节号（重新打开故事时注入）
    // inkJson 里已包含这些章节的 knot，可以直接跳转，无需重新生成
    this._preloadedMaxChapter = chapterOptions.maxChapter || 1

    // 当前是否处于“章节切换过渡”状态（等待下一章生成）
    this._awaitingChapter = false

    // 状态回调
    this.onChapterStatus = null    // (msg: string) => void
    this.onChapterChange = null    // (chapterNum: number) => void

    // 游戏场景代码预生成缓存
    // key = _makeSceneCacheKey(gameId, params), value = Promise<string>(场景代码)
    this._sceneCodeCache = new Map()

    // 从服务端返回的持久化场景缓存（游客/VIP重进时注入，key=cacheKey, value=sceneCode）
    // 在 _fetchGameSceneCode 中优先命中，完全跳过 LLM 调用
    const preloadedScenes = chapterOptions.sceneCache || {}
    for (const [key, code] of Object.entries(preloadedScenes)) {
      if (code) this._sceneCodeCache.set(key, Promise.resolve(code))
    }

    this._onKeydown = null
    this._onClick   = null
  }

  async init() {
    this._engine   = await createEngineFromJson(this.inkJson)
    // 传入世界主题，让 SVG 立绘背景随主题调色
    this._renderer = new Renderer(this.world, this.el, this.world?.theme || '')

    // 初始化 ChapterBuffer（仅在章节模式下）
    if (this._chapterMode) {
      this._chapterBuffer = new ChapterBuffer({
        worldJson:     this.world,
        currentScript: this._chapterOptions.currentScript || '',
        apiKey:        this._chapterOptions.apiKey,
        devMode:       this._chapterOptions.devMode ?? true,
        slug:          this._chapterOptions.slug   || '',
        isVip:         this._chapterOptions.isVip  ?? false,
        onChapterReady: (chapterNum, engine, inkJson, fullScript) => {
          this._onChapterReady(chapterNum, engine, inkJson, fullScript)
        },
        onStatus: (msg) => {
          this.onChapterStatus?.(msg)
        }
      })
    }

    // 先清除旧事件监听（如果有的话），再重新绑定
    this.destroy()

    this._onKeydown = (e) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        // 如果打字机还在运行，先跳过（显示全文）；否则推进剧情
        if (this._renderer?._typeFinishFn) {
          this._renderer.skipTypewriter()
        } else {
          this._advance()
        }
      }
    }
    this._onClick = (e) => {
      if (e.target.classList.contains('choice-btn')) return
      if (e.target.closest('#history-panel')) return
      // 如果打字机还在运行，先跳过（显示全文）；否则推进剧情
      if (this._renderer?._typeFinishFn) {
        this._renderer.skipTypewriter()
      } else {
        this._advance()
      }
    }

    document.addEventListener('keydown', this._onKeydown)
    this.el.screen.addEventListener('click', this._onClick)
  }

  destroy() {
    if (this._onKeydown) {
      document.removeEventListener('keydown', this._onKeydown)
      this._onKeydown = null
    }
    if (this._onClick) {
      this.el.screen.removeEventListener('click', this._onClick)
      this._onClick = null
    }
  }

  start() {
    this._checkpoints = []

    const startScene = this.world?.meta?.startScene
    if (startScene) {
      this._lastScene = startScene
      this._renderer._changeScene(startScene)
    }

    // 预生成当前章节里的所有战斗场景
    if (this._chapterOptions?.currentScript) {
      this._prefetchGameScenes(this._chapterOptions.currentScript)
    }

    this._advance()
  }

  // ─────────────────────────────────────────────
  // 推进逻辑
  // ─────────────────────────────────────────────

  _advance() {
    if (this._waitingForInput) return
    if (this._awaitingChapter) return   // 章节切换中，暂停

    const frame = this._engine.next()

    // 跳过空 frame
    if (!frame.isEnd && frame.text === '' && frame.tags.length === 0 && frame.choices.length === 0) {
      this._advance()
      return
    }

    // 从 tags 中检测事件
    const chapterEndTag = frame.tags.find(t => t.type === 'chapter_end')
    const gameTag       = frame.tags.find(t => t.type === 'game')

    // 记录当前场景
    for (const tag of frame.tags) {
      if (tag.type === 'scene') this._lastScene = tag.sceneId
    }
    if (frame.text) {
      this._lastText = frame.text
      // 追加到近期对话历史（最多保留 20 条，用于游戏场景上下文）
      this._dialogueHistory.push(frame.text)
      if (this._dialogueHistory.length > 20) this._dialogueHistory.shift()
    }

    // game tag：若当前帧有文字则先渲染，无文字则直接启动游戏场景
    if (gameTag) {
      if (frame.text) {
        this._renderer.render(frame, () => {})
      }
      this._handleGameTag(gameTag)
      return
    }

    // 有选项：在渲染前保存 checkpoint
    if (frame.choices.length > 0) {
      const cp = this._saveCheckpoint(frame)
      this._renderer.render(frame, (choiceIndex) => {
        const choiceText = frame.choices[choiceIndex]?.text || ''

        // ── chapter_end tag 处理 ─────────────────
        // 在玩家做出选择后才通知 buffer 开始预生成下一章
        // 这样 choiceText（玩家的选择）能正确传入生成请求
        if (chapterEndTag && this._chapterBuffer) {
          // 锁定本次 chapter_end 声明的下一章号
          this._pendingNextChapterNum = chapterEndTag.nextChapterNum

          // 记录本章的选择历史（供下一章 prompt 使用）
          this._storyHistory.push({
            chapterNum:  this._currentChapterNum,
            choiceText,
            contextText: this._lastText
          })

          this._chapterBuffer.onChapterEnd(
            chapterEndTag.nextChapterNum,
            choiceText,
            this._lastText,
            this._storyHistory   // 传入完整历史
          )
        } else {
          this._chapterBuffer?.onChoiceMade(choiceText)
        }

        cp.chosenIndex = choiceIndex
        cp.chosenText  = choiceText
        this._engine.choose(choiceIndex)
        this._notifyCheckpointUpdate()

        this._waitingForInput = false
        this._advance()
      })
      this._waitingForInput = true
      return
    }

    // 故事真正结束（isEnd=true 且是章节模式时也如此处理）
    if (frame.isEnd) {
      this._renderer.render(frame, () => {})
      this._waitingForInput = true
      return
    }

    // 检测到章节末尾：canContinue=false, choices=[], isEnd=false
    // 说明 inkjs 在 ch${n}_end 节点停滞，等待下一章注入
    if (!this._engine.canContinue && frame.choices.length === 0 && !frame.isEnd) {
      this._handleChapterTransition()
      return
    }

    // 正常渲染
    this._renderer.render(frame, () => {
      this._waitingForInput = false
      this._advance()
    })
  }

  // ─────────────────────────────────────────────
  // 游戏场景（Phaser 嵌入）
  // ─────────────────────────────────────────────

  /**
   * 处理 # game: <gameId> [params] tag
   *
   * 方案 B 主路径：
   * 1. 暂停 Ink 推进
   * 2. 并行触发下一章预生成
   * 3. 构建战斗上下文（ctx），POST 到 /api/game/gen-scene，
   *    让 GameScene Agent（LLM）生成 Phaser Scene 代码
   * 4. GameLauncher.launchDynamic() 在沙箱中执行代码，失败自动降级
   * 5. 游戏结束后把结果写回 Ink 变量，恢复推进
   */
  async _handleGameTag(gameTag) {
    const { gameId, params } = gameTag

    // 暂停 Ink 推进
    this._waitingForInput = true
    this._engine.pause()

    // 立刻触发下一章预生成（并行，不等游戏结束）
    if (this._chapterBuffer && !this._chapterBuffer._buffer[this._pendingNextChapterNum]) {
      this._chapterBuffer._prefetchChapter(this._pendingNextChapterNum)
    }

    try {
      // ── 构建战斗上下文（ctx）────────────────────
      const ctx = this._buildGameCtx(gameId, params)

      // ── 获取场景代码（优先读预生成缓存，12 秒超时后降级到 FallbackScene）──
      const cacheKey = this._makeSceneCacheKey(gameId, params)
      const cached   = this._sceneCodeCache.get(cacheKey)

      let sceneCodePromise
      if (cached) {
        console.info(`[GameController] 命中场景预生成缓存: ${cacheKey}`)
        this.onChapterStatus?.(`⚔️ 进入${gameId}场景（已预生成）…`)
        sceneCodePromise = cached
      } else {
        console.info(`[GameController] 缓存未命中，实时生成: ${cacheKey}`)
        this.onChapterStatus?.(`⚔️ 进入${gameId}场景，GameScene Agent 正在生成场景…`)
        sceneCodePromise = this._fetchGameSceneCode(ctx, cacheKey)
        this._sceneCodeCache.set(cacheKey, sceneCodePromise)
      }

      // 12 秒超时：超时后用空字符串触发 FallbackScene，不阻塞游戏启动
      const TIMEOUT_MS = 12000
      const timeoutP   = new Promise(resolve => setTimeout(() => resolve('__timeout__'), TIMEOUT_MS))

      // ── 并行加载 GameLauncher + 等场景代码（含超时）────────────────
      const [rawCode, { GameLauncher }] = await Promise.all([
        Promise.race([sceneCodePromise, timeoutP]),
        import('../game/GameLauncher.js')
      ])

      const sceneCode = rawCode === '__timeout__'
        ? (console.warn('[GameController] gen-scene 超时，降级 FallbackScene'), '')
        : rawCode

      // ── 启动动态场景（沙箱执行 + 自动降级）──────
      const result = await GameLauncher.launchDynamic({ sceneCode, ctx })

      // ── 结果写回 Ink 变量 ─────────────────────────
      if (result) {
        try { this._engine.setVariable('game_result', result.outcome) } catch (_) {}
        try { this._engine.setVariable('game_data',   JSON.stringify(result.data || {})) } catch (_) {}
      }
    } catch (err) {
      console.error('[GameController] 游戏场景异常:', err)
      // 完全失败时（连 FallbackScene 都挂了）用静态 launch 兜底
      try {
        const { GameLauncher } = await import('../game/GameLauncher.js')
        const result = await GameLauncher.launch({ gameId, params, world: this.world })
        if (result) {
          try { this._engine.setVariable('game_result', result.outcome) } catch (_) {}
        }
      } catch (err2) {
        console.error('[GameController] 静态降级也失败:', err2)
        try { this._engine.setVariable('game_result', 'error') } catch (_) {}
      }
    }

    // 恢复 Ink 推进
    this._engine.resume()
    this._waitingForInput = false
    this._advance()
  }

  /**
   * 构建传给 GameScene Agent 的战斗上下文
   * 从 world.json / 最近对话 / Ink tag 参数中聚合信息
   */
  _buildGameCtx(gameId, params) {
    const world = this.world || {}
    const meta  = world.meta  || {}
    const chars = world.characters || {}

    // 主角：取 world.json 里第一个 character 或用默认值
    const firstCharKey  = Object.keys(chars)[0]
    const firstChar     = chars[firstCharKey] || {}
    const playerName    = firstChar.name  || meta.protagonist || '主角'
    const playerColor   = firstChar.color || '#4488ff'

    // 敌人描述：优先读 params.enemy，再读 params.enemyDesc，再用 gameId 生成默认描述
    const enemyHint = params.enemyDesc
      || (params.enemy ? `${params.enemy}（${gameId === 'battle_boss' ? '最终BOSS' : '敌人'}）` : null)
      || (gameId === 'battle_boss' ? '强大的最终BOSS' : '神秘的对手')

    // 世界观关键词：从 meta.description 或 meta.title 推断
    const worldTheme = params.theme
      || meta.genre
      || meta.description?.slice(0, 30)
      || meta.title
      || '未知世界'

    // 最近对话记录（最近 5 条）
    const recentLog = this._dialogueHistory
      ? this._dialogueHistory.slice(-5)
      : (this._lastText ? [this._lastText] : [])

    return {
      gameId,
      difficulty:   params.difficulty  || 'normal',
      reward:       params.reward      || 'none',
      storyTitle:   meta.title         || '未命名故事',
      playerName,
      playerColor,
      enemyHint,
      sceneDesc:    params.sceneDesc   || this._lastScene || '未知场景',
      lastDialogue: this._lastText     || '战斗即将开始',
      worldTheme,
      recentLog,
    }
  }

  /**
   * 向后端 /api/game/gen-scene 请求 LLM 生成场景代码
   * 服务端优先查数据库缓存（slug + cacheKey），命中则直接返回，无需 LLM
   * 如果无缓存且无 apiKey（游客），则返回空字符串，触发 FallbackScene 降级
   *
   * @param {object} ctx       战斗上下文
   * @param {string} [cacheKey] 场景缓存 key（由调用方传入，便于服务端精确查缓存）
   */
  async _fetchGameSceneCode(ctx, cacheKey) {
    const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BASE?.replace(/\/$/, '')) || ''

    const apiKey = this._chapterOptions?.apiKey
    const slug   = this._chapterOptions?.slug || ''

    const res = await fetch(`${API_BASE}/api/game/gen-scene`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ctx, apiKey: apiKey || undefined, slug, cacheKey })
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      // 无 apiKey 且无缓存：服务端会返回 400，这里直接降级 FallbackScene
      if (res.status === 400 && !apiKey) {
        console.info('[GameController] 无 apiKey 且无缓存，使用 FallbackScene')
        return ''
      }
      throw new Error(err.error || `gen-scene 接口失败: ${res.status}`)
    }

    const data = await res.json()
    if (data.fromCache) {
      console.info(`[GameController] 命中服务端场景缓存: ${cacheKey}`)
    }
    return data.sceneCode || ''
  }

  // ─────────────────────────────────────────────
  // 游戏场景预生成
  // ─────────────────────────────────────────────

  /**
   * 生成缓存 key（gameId + 关键 params 组合）
   */
  _makeSceneCacheKey(gameId, params) {
    const p = params || {}
    return [gameId, p.difficulty || '', p.enemy || '', p.sceneDesc || '', p.theme || ''].join('|')
  }

  /**
   * 扫描 Ink 源码（字符串）里所有 # game: 行，提前发起 /api/game/gen-scene 请求
   * 结果缓存为 Promise<string>，_handleGameTag 命中时零等待
   */
  _prefetchGameScenes(inkSource) {
    if (!inkSource || !this._chapterOptions?.apiKey) return

    // 匹配所有 # game: <gameId> [key=val ...] 行
    const lineRe = /^[ \t]*#[ \t]*game:[ \t]+(\S+)([^\n]*)$/gm
    let match
    while ((match = lineRe.exec(inkSource)) !== null) {
      const gameId    = match[1]
      const paramStr  = match[2].trim()
      const params    = this._parseGameParams(paramStr)
      const cacheKey  = this._makeSceneCacheKey(gameId, params)

      if (!this._sceneCodeCache.has(cacheKey)) {
        console.info(`[GameController] 预生成场景: ${cacheKey}`)
        // 构建临时 ctx（此时对话上下文未知，但 enemy/scene/theme 等关键参数已知）
        const ctx = this._buildGameCtx(gameId, params)
        const p   = this._fetchGameSceneCode(ctx, cacheKey).catch(err => {
          console.warn(`[GameController] 预生成失败 (${cacheKey}):`, err.message)
          this._sceneCodeCache.delete(cacheKey)   // 删掉让真正到达时重试
          return ''
        })
        this._sceneCodeCache.set(cacheKey, p)
      }
    }
  }

  /**
   * 解析 game tag 参数字符串 "difficulty=hard enemy=守卫 sceneDesc=..." → 对象
   */
  _parseGameParams(paramStr) {
    const params = {}
    const re = /(\w+)=([^\s]+)/g
    let m
    while ((m = re.exec(paramStr)) !== null) {
      params[m[1]] = m[2].replace(/_/g, ' ')
    }
    return params
  }

  // ─────────────────────────────────────────────
  // 章节切换
  // ─────────────────────────────────────────────

  async _handleChapterTransition() {
    const nextNum = this._pendingNextChapterNum

    // ── 优先路径：inkJson 里已包含该章节（数据库预加载的脚本），直接跳转，无需生成 ──
    if (nextNum <= this._preloadedMaxChapter) {
      const startKnot = `ch${nextNum}_start`
      try {
        this._engine.jumpTo(startKnot)
        this._currentChapterNum     = nextNum
        this._pendingNextChapterNum = nextNum + 1
        this.onChapterChange?.(nextNum)
        this.onChapterStatus?.(`第${nextNum}章`)
        this._awaitingChapter = false
        this._waitingForInput = false
        this._advance()
        return
      } catch (e) {
        console.warn(`[GameController] 预加载章节跳转失败 ${startKnot}:`, e.message)
        // 跳转失败则继续走生成流程
      }
    }

    if (!this._chapterBuffer) {
      this._waitingForInput = true
      return
    }

    // 防止重复进入
    if (this._awaitingChapter) return
    this._awaitingChapter = true

    // 检查是否已就绪且未被消费
    const bufEntry = this._chapterBuffer._buffer[nextNum]
    const isReady  = bufEntry?.status === 'ready' && !bufEntry?._consumed

    if (isReady) {
      // 立刻切换，几乎无延迟
      const result = await this._chapterBuffer.requestNextChapter(nextNum)
      if (result) {
        await this._switchToNextChapter(nextNum, result.engine, result.fullScript)
      } else {
        this._showChapterError(nextNum)
      }
    } else {
      // 显示"生成中"提示
      this._showChapterLoadingFrame(nextNum)

      // 等待就绪（最多 90 秒）
      const result = await this._chapterBuffer.requestNextChapter(nextNum)

      this._hideChapterLoadingFrame()

      if (result) {
        await this._switchToNextChapter(nextNum, result.engine, result.fullScript)
      } else {
        this._showChapterError(nextNum)
      }
    }
  }

  /**
   * 切换到指定章节
   * @param {number} nextChapterNum  目标章节号
   * @param {object} newEngine       就绪的引擎实例
   * @param {string} fullScript      该章节对应的完整脚本
   */
  async _switchToNextChapter(nextChapterNum, newEngine, fullScript) {
    if (!newEngine) return

    const savedScene = this._lastScene

    // 替换引擎
    this._engine = newEngine

    // 更新 buffer 的 currentScript，供下一章生成时使用
    if (fullScript) {
      this._chapterBuffer.setCurrentScript(fullScript)
    }

    // 更新控制器记录的当前章节号，并推进 pending 为下一章
    this._currentChapterNum     = nextChapterNum
    this._pendingNextChapterNum = nextChapterNum + 1

    // 跳转到新章节入口
    const startKnot = `ch${nextChapterNum}_start`
    try {
      this._engine.jumpTo(startKnot)
    } catch (e) {
      console.error(`[GameController] 跳转到 ${startKnot} 失败:`, e)
      this._awaitingChapter = false
      return
    }

    // 恢复场景
    if (savedScene) {
      this._renderer._changeScene(savedScene)
    }

    this.onChapterChange?.(nextChapterNum)
    this._awaitingChapter = false

    // 继续推进剧情
    this._waitingForInput = false
    this._advance()
  }

  _showChapterLoadingFrame(nextChapterNum) {
    this.el.speakerName.textContent = ''
    this.el.dialogText.textContent  = `✦ 第${nextChapterNum}章生成中，请稍候…`
    this.el.choiceContainer.innerHTML = ''

    let dots = 0
    this._loadingInterval = setInterval(() => {
      dots = (dots + 1) % 4
      this.el.dialogText.textContent = `✦ 第${nextChapterNum}章生成中${'…'.repeat(dots) || ''}  `
    }, 500)
  }

  _hideChapterLoadingFrame() {
    if (this._loadingInterval) {
      clearInterval(this._loadingInterval)
      this._loadingInterval = null
    }
  }

  _showChapterError(nextChapterNum) {
    this._hideChapterLoadingFrame()
    this.el.dialogText.textContent = `⚠️ 第${nextChapterNum}章生成失败，请检查网络或 API Key`

    this.el.choiceContainer.innerHTML = ''
    const btn = document.createElement('button')
    btn.className = 'choice-btn'
    btn.textContent = '🔄 重试生成'
    btn.onclick = () => {
      // 清除失败的缓存，重新触发
      delete this._chapterBuffer._buffer[nextChapterNum]
      this._awaitingChapter = false
      this._handleChapterTransition()
    }
    this.el.choiceContainer.appendChild(btn)
  }

  // ─────────────────────────────────────────────
  // 章节就绪回调（来自 ChapterBuffer）
  // ─────────────────────────────────────────────

  _onChapterReady(chapterNum, engine, inkJson, fullScript) {
    // 如果玩家此时正在 loading 等待这一章，隐藏 loading 动画
    // 实际的章节切换由 requestNextChapter 的 poll 在 _handleChapterTransition 里完成
    if (this._awaitingChapter && this._pendingNextChapterNum === chapterNum) {
      this._hideChapterLoadingFrame()
    }
    // 提前预生成新章节里的战斗场景
    if (fullScript) {
      this._prefetchGameScenes(fullScript)
    }
  }

  // ─────────────────────────────────────────────
  // Checkpoint 管理
  // ─────────────────────────────────────────────

  _saveCheckpoint(frame) {
    const cp = {
      id:          ++this._checkpointIdSeq,
      snapshot:    this._engine.snapshot(),
      choices:     frame.choices,
      chosenIndex: -1,
      chosenText:  '',
      scene:       this._lastScene,
      contextText: this._lastText
    }
    this._checkpoints.push(cp)
    this._notifyCheckpointUpdate()
    return cp
  }

  _notifyCheckpointUpdate() {
    this.onCheckpointUpdate?.(this._checkpoints)
  }

  /**
   * 回溯到指定 checkpoint
   */
  rewindTo(cpId) {
    const idx = this._checkpoints.findIndex(c => c.id === cpId)
    if (idx === -1) return

    const cp = this._checkpoints[idx]

    this._checkpoints = this._checkpoints.slice(0, idx)
    this._notifyCheckpointUpdate()

    this._engine.restore(cp.snapshot)

    if (cp.scene) {
      this._renderer._changeScene(cp.scene)
    }

    this._waitingForInput = false
    this._awaitingChapter = false
    const frame = {
      text:    cp.contextText,
      tags:    [],
      choices: cp.choices,
      isEnd:   false
    }

    const newCp = this._saveCheckpoint(frame)
    this._waitingForInput = true

    this._renderer.render(frame, (choiceIndex) => {
      const choiceText = frame.choices[choiceIndex]?.text || ''
      this._chapterBuffer?.onChoiceMade(choiceText)

      newCp.chosenIndex = choiceIndex
      newCp.chosenText  = choiceText
      this._engine.choose(choiceIndex)
      this._notifyCheckpointUpdate()

      this._waitingForInput = false
      this._advance()
    })
  }

  /** 获取所有 checkpoint 的只读副本 */
  getCheckpoints() {
    return this._checkpoints.map(c => ({
      id:          c.id,
      scene:       c.scene,
      contextText: c.contextText,
      choices:     c.choices,
      chosenIndex: c.chosenIndex,
      chosenText:  c.chosenText
    }))
  }

  // ─────────────────────────────────────────────
  // 存读档
  // ─────────────────────────────────────────────

  save() {
    return JSON.stringify({
      inkState:           this._engine.getSaveState(),
      checkpoints:        this._checkpoints,
      lastScene:          this._lastScene,
      lastText:           this._lastText,
      idSeq:              this._checkpointIdSeq,
      currentScript:      this._chapterBuffer?.currentScript || '',
      currentChapterNum:  this._currentChapterNum,
      pendingNextChapter: this._pendingNextChapterNum
    })
  }

  load(json) {
    const data = JSON.parse(json)
    this._engine.loadSaveState(data.inkState)
    this._checkpoints     = data.checkpoints || []
    this._lastScene       = data.lastScene || ''
    this._lastText        = data.lastText || ''
    this._checkpointIdSeq = data.idSeq || 0

    // 恢复章节状态（修复：读档后不再从第1章重新计数）
    if (data.currentChapterNum) {
      this._currentChapterNum = data.currentChapterNum
    }
    if (data.pendingNextChapter) {
      this._pendingNextChapterNum = data.pendingNextChapter
    }

    if (this._chapterBuffer) {
      if (data.currentScript) {
        this._chapterBuffer.setCurrentScript(data.currentScript)
      }
      // 同步恢复 ChapterBuffer 的章节计数
      this._chapterBuffer.restoreChapterState(
        this._currentChapterNum,
        this._pendingNextChapterNum
      )
    }

    this._notifyCheckpointUpdate()
    if (this._lastScene) this._renderer._changeScene(this._lastScene)
    this._waitingForInput = false
    this._awaitingChapter = false
    this._advance()
  }
}
