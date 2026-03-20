/**
 * GameController.js
 * 游戏主控制器，串联 InkEngine 和 Renderer
 * 支持关键节点 Checkpoint 记录与回溯
 */

import { createEngineFromJson } from './InkEngine.js'
import { Renderer } from './Renderer.js'

/**
 * Checkpoint 结构：
 * {
 *   id:          number,    // 自增 id
 *   snapshot:    string,    // inkjs state JSON
 *   choices:     Choice[],  // 当时的选项列表
 *   chosenIndex: number|null, // 选了哪个（-1 = 还未选择，即当前节点）
 *   chosenText:  string,    // 选择文本（用于历史展示）
 *   scene:       string,    // 当时场景 id
 *   contextText: string,    // 选项前最后一句对话（用于历史展示）
 * }
 */

export class GameController {
  constructor(world, inkJson, elements) {
    this.world   = world
    this.inkJson = inkJson
    this.el      = elements

    this._engine   = null
    this._renderer = null
    this._waitingForInput = false

    // checkpoint 栈
    this._checkpoints = []
    this._checkpointIdSeq = 0

    // 当前上下文（用于 checkpoint 快照）
    this._lastText  = ''
    this._lastScene = ''

    // 历史面板回调
    this.onCheckpointUpdate = null   // (checkpoints) => void

    this._onKeydown = null
    this._onClick   = null
  }

  async init() {
    this._engine   = await createEngineFromJson(this.inkJson)
    this._renderer = new Renderer(this.world, this.el)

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

    // 如果 world.meta 指定了 startScene，提前触发场景切换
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

    const frame = this._engine.next()

    // 跳过空 frame
    if (!frame.isEnd && frame.text === '' && frame.tags.length === 0 && frame.choices.length === 0) {
      this._advance()
      return
    }

    // 记录当前场景（从 tags 里提取）
    for (const tag of frame.tags) {
      if (tag.type === 'scene') this._lastScene = tag.sceneId
    }
    if (frame.text) this._lastText = frame.text

    // 有选项：在渲染前保存 checkpoint
    if (frame.choices.length > 0) {
      const cp = this._saveCheckpoint(frame)
      this._renderer.render(frame, (choiceIndex) => {
        // 记录做了哪个选择
        cp.chosenIndex = choiceIndex
        cp.chosenText  = frame.choices[choiceIndex]?.text || ''
        this._engine.choose(choiceIndex)
        this._notifyCheckpointUpdate()

        this._waitingForInput = false
        this._advance()
      })
      this._waitingForInput = true
      return
    }

    // 无选项：正常渲染
    this._renderer.render(frame, (choiceIndex) => {
      this._waitingForInput = false
      this._advance()
    })

    if (frame.isEnd) {
      this._waitingForInput = true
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
   * 回溯到指定 checkpoint，截断其后的所有 checkpoint
   * @param {number} cpId
   */
  rewindTo(cpId) {
    const idx = this._checkpoints.findIndex(c => c.id === cpId)
    if (idx === -1) return

    const cp = this._checkpoints[idx]

    // 截断此 checkpoint 之后的历史
    this._checkpoints = this._checkpoints.slice(0, idx)
    this._notifyCheckpointUpdate()

    // 恢复引擎状态
    this._engine.restore(cp.snapshot)

    // 恢复渲染器场景（重放 tags）
    if (cp.scene) {
      this._renderer._changeScene(cp.scene)
    }

    // 重新渲染选择界面
    this._waitingForInput = false
    const frame = {
      text:    cp.contextText,
      tags:    [],
      choices: cp.choices,
      isEnd:   false
    }

    const newCp = this._saveCheckpoint(frame)
    this._waitingForInput = true

    this._renderer.render(frame, (choiceIndex) => {
      newCp.chosenIndex = choiceIndex
      newCp.chosenText  = frame.choices[choiceIndex]?.text || ''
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
      inkState:    this._engine.getSaveState(),
      checkpoints: this._checkpoints,
      lastScene:   this._lastScene,
      lastText:    this._lastText,
      idSeq:       this._checkpointIdSeq
    })
  }

  load(json) {
    const data = JSON.parse(json)
    this._engine.loadSaveState(data.inkState)
    this._checkpoints      = data.checkpoints || []
    this._lastScene        = data.lastScene || ''
    this._lastText         = data.lastText || ''
    this._checkpointIdSeq  = data.idSeq || 0
    this._notifyCheckpointUpdate()
    if (this._lastScene) this._renderer._changeScene(this._lastScene)
    this._waitingForInput = false
    this._advance()
  }
}
