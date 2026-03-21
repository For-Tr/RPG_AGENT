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

    // 历史面板回调
    this.onCheckpointUpdate = null   // (checkpoints) => void

    // ── 分章节生成 ──────────────────────────────────
    // 是否开启分章节模式（只有传入 apiKey 才开启）
    this._chapterMode = !!(chapterOptions.apiKey)
    this._chapterBuffer = null
    this._chapterOptions = chapterOptions

    // 当前是否处于"章节切换过渡"状态（等待下一章生成）
    this._awaitingChapter = false
    this._pendingChapterNum = 0

    // 状态回调
    this.onChapterStatus = null    // (msg: string) => void
    this.onChapterChange = null    // (chapterNum: number) => void

    this._onKeydown = null
    this._onClick   = null
  }

  async init() {
    this._engine   = await createEngineFromJson(this.inkJson)
    this._renderer = new Renderer(this.world, this.el)

    // 初始化 ChapterBuffer（仅在章节模式下）
    if (this._chapterMode) {
      this._chapterBuffer = new ChapterBuffer({
        worldJson:     this.world,
        currentScript: this._chapterOptions.currentScript || '',
        apiKey:        this._chapterOptions.apiKey,
        devMode:       this._chapterOptions.devMode ?? true,
        slug:          this._chapterOptions.slug   || '',  // 用于持久化写磁盘
        isVip:         this._chapterOptions.isVip  ?? false,
        onChapterReady: (chapterNum, engine, inkJson, fullScript) => {
          this._onChapterReady(chapterNum, engine, inkJson, fullScript)
        },
        onStatus: (msg) => {
          this.onChapterStatus?.(msg)
        }
      })
    }

    this.destroy()

    this._onKeydown = (e) => {
      if (e.code === 'Space' || e.code === 'Enter') this._advance()
    }
    this._onClick = (e) => {
      if (e.target.classList.contains('choice-btn')) return
      if (e.target.closest('#history-panel')) return
      this._advance()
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

    // 从 tags 中检测章节事件
    const chapterEndTag = frame.tags.find(t => t.type === 'chapter_end')

    // 记录当前场景
    for (const tag of frame.tags) {
      if (tag.type === 'scene') this._lastScene = tag.sceneId
    }
    if (frame.text) this._lastText = frame.text

    // 有选项：在渲染前保存 checkpoint
    if (frame.choices.length > 0) {
      const cp = this._saveCheckpoint(frame)
      this._renderer.render(frame, (choiceIndex) => {
        const choiceText = frame.choices[choiceIndex]?.text || ''

        // ── chapter_end tag 处理 ─────────────────
        // 在玩家做出选择后才通知 buffer 开始预生成下一章
        // 这样 choiceText（玩家的选择）能正确传入生成请求，避免带空选项
        if (chapterEndTag && this._chapterBuffer) {
          this._chapterBuffer.onChapterEnd(
            chapterEndTag.nextChapterNum,
            choiceText,         // 玩家选择，用于下一章生成时参考
            this._lastText
          )
        } else {
          // 没有 chapter_end tag 时，仅更新选择文本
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

    // 故事结束帧 —— 可能是章节末尾的 ch_end knot（空内容且 isEnd=false）
    // 检测是否到达 ch${n}_end 类型的节点（通过判断引擎状态）
    if (frame.isEnd && this._chapterMode && this._chapterBuffer) {
      // 真正的故事结束 → 显示结束按钮
      this._renderer.render(frame, () => {})
      this._waitingForInput = true
      return
    }

    // 检测到 chapter_end knot（此时 inkjs 会因为没有后续内容陷入停滞）
    // 当引擎 canContinue=false, choices=[] 且非 isEnd 时，判定为等待章节注入
    if (!this._engine.canContinue && frame.choices.length === 0 && !frame.isEnd) {
      this._handleChapterTransition()
      return
    }

    // 正常渲染
    this._renderer.render(frame, (choiceIndex) => {
      this._waitingForInput = false
      this._advance()
    })

    if (frame.isEnd) {
      this._waitingForInput = true
    }
  }

  // ─────────────────────────────────────────────
  // 章节切换
  // ─────────────────────────────────────────────

  async _handleChapterTransition() {
    if (!this._chapterBuffer) {
      // 非章节模式，按正常结束处理
      this._waitingForInput = true
      return
    }

    // 防止重复进入
    if (this._awaitingChapter) return
    this._awaitingChapter = true

    const nextNum = this._chapterBuffer._nextChapter

    // 检查是否已就绪且未被消费
    const buf = this._chapterBuffer._buffer[nextNum]
    const status = this._chapterBuffer.getChapterStatus(nextNum)

    if (status === 'ready' && !buf?._consumed) {
      // 立刻切换，几乎无延迟
      // 通过 requestNextChapter 更新 _currentChapter/_nextChapter，并拿到引擎
      const newEngine = await this._chapterBuffer.requestNextChapter(this._engine)
      if (newEngine) {
        await this._switchToNextChapter(nextNum, newEngine)
      } else {
        this._showChapterError(nextNum)
      }
    } else {
      // 显示"生成中"提示
      this._showChapterLoadingFrame(nextNum)

      // 等待就绪（最多 90 秒）
      const newEngine = await this._chapterBuffer.requestNextChapter(this._engine)

      this._hideChapterLoadingFrame()

      if (newEngine) {
        await this._switchToNextChapter(nextNum, newEngine)
      } else {
        // 生成失败，显示错误
        this._showChapterError(nextNum)
      }
    }
  }

  /**
   * 切换到指定章节
   * @param {number} nextChapterNum  目标章节号
   * @param {object} newEngine       requestNextChapter 返回的已消费引擎实例
   */
  async _switchToNextChapter(nextChapterNum, newEngine) {
    if (!newEngine) return

    // 保存当前状态（场景等）
    const savedScene = this._lastScene

    // 替换引擎（使用调用方传入的实例，避免再从 buffer 取二次）
    this._engine = newEngine

    // 更新 buffer 当前脚本
    const buf = this._chapterBuffer._buffer[nextChapterNum]
    if (buf?.fullScript) {
      this._chapterBuffer.setCurrentScript(buf.fullScript)
    }

    // 跳转到新章节入口
    const startKnot = `ch${nextChapterNum}_start`
    try {
      this._engine.jumpTo(startKnot)
    } catch (e) {
      console.error(`[ChapterBuffer] 跳转到 ${startKnot} 失败:`, e)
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
    // 在对话框里显示"正在生成下一章"的提示
    this.el.speakerName.textContent = ''
    this.el.dialogText.textContent  = `✦ 第${nextChapterNum}章生成中，请稍候…`
    this.el.choiceContainer.innerHTML = ''

    // 添加加载动画点点点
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

    // 添加"重试"按钮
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
    // 如果玩家此时正在 loading 等待这一章，立刻切换
    // 注：_waitForChapter 的 poll 循环也会解除等待，这里只是快速路径
    // _awaitingChapter=true 且 _nextChapter 匹配时，说明 requestNextChapter 的 poll 即将解除
    // 直接在这里隐藏 loading 帧（具体切换由 _waitForChapter resolve 后的 _handleChapterTransition 流程完成）
    if (this._awaitingChapter && this._chapterBuffer._nextChapter === chapterNum) {
      this._hideChapterLoadingFrame()
      // 不直接调用 _switchToNextChapter，让 requestNextChapter 的 poll 自然解除并完成切换
    }
    // 否则静默缓存，等玩家到达时再切换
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
      inkState:     this._engine.getSaveState(),
      checkpoints:  this._checkpoints,
      lastScene:    this._lastScene,
      lastText:     this._lastText,
      idSeq:        this._checkpointIdSeq,
      currentScript: this._chapterBuffer?.currentScript || ''
    })
  }

  load(json) {
    const data = JSON.parse(json)
    this._engine.loadSaveState(data.inkState)
    this._checkpoints     = data.checkpoints || []
    this._lastScene       = data.lastScene || ''
    this._lastText        = data.lastText || ''
    this._checkpointIdSeq = data.idSeq || 0
    if (data.currentScript && this._chapterBuffer) {
      this._chapterBuffer.setCurrentScript(data.currentScript)
    }
    this._notifyCheckpointUpdate()
    if (this._lastScene) this._renderer._changeScene(this._lastScene)
    this._waitingForInput = false
    this._awaitingChapter = false
    this._advance()
  }
}
