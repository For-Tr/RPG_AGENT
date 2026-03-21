/**
 * InkEngine.js
 * 封装 inkjs，负责剧情逻辑解析
 * 将 Ink 标签解析为引擎可理解的指令
 */

import { Story } from 'inkjs'

function parseTag(tag) {
  const trimmed = tag.trim()
  const colonIdx = trimmed.indexOf(':')
  if (colonIdx === -1) return null

  const type = trimmed.slice(0, colonIdx).trim().toLowerCase()
  const value = trimmed.slice(colonIdx + 1).trim()

  switch (type) {
    case 'scene':
      return { type: 'scene', sceneId: value }
    case 'character':
      if (value === 'none') return { type: 'character', clear: true }
      const parts = value.split(/\s+/)
      return {
        type: 'character',
        charId: parts[0] || null,
        expression: parts[1] || 'normal',
        position: parts[2] || 'center',
        clear: false
      }
    case 'bgm':
      return { type: 'bgm', key: value }
    case 'sfx':
      return { type: 'sfx', key: value }
    case 'effect':
      return { type: 'effect', name: value }
    case 'chapter_end': {
      const nextNum = parseInt(value, 10)
      return { type: 'chapter_end', nextChapterNum: isNaN(nextNum) ? 2 : nextNum }
    }
    case 'game': {
      // # game: battle_forest [difficulty=hard reward=sword]
      const [gameId, ...paramParts] = value.split(/\s+/)
      const params = {}
      for (const part of paramParts) {
        const [k, v] = part.split('=')
        if (k) params[k] = v ?? true
      }
      return { type: 'game', gameId, params }
    }
    default:
      return { type: 'unknown', raw: tag }
  }
}

export class InkEngine {
  constructor(inkJson) {
    this._story = new Story(inkJson)
  }

  get canContinue() {
    return this._story.canContinue
  }

  get choices() {
    return this._story.currentChoices.map((c, i) => ({
      index: i,
      text: c.text.trim()
    }))
  }

  next() {
    if (!this._story.canContinue && this._story.currentChoices.length === 0) {
      return { text: '', tags: [], choices: [], isEnd: true }
    }

    if (this._story.canContinue) {
      let text = ''
      let tags = []

      while (this._story.canContinue) {
        const raw = this._story.Continue()
        const currentTags = (this._story.currentTags || []).map(parseTag).filter(Boolean)
        tags = tags.concat(currentTags)

        const trimmed = raw.trim()
        if (trimmed !== '') {
          text = trimmed
          break
        }

        // game tag 附着在空文本行上，必须立即 break 暴露给 GameController
        // 否则 while 循环会跳过这一帧，导致战斗场景永远不触发
        if (currentTags.some(t => t.type === 'game')) {
          break
        }
      }

      return { text, tags, choices: this.choices, isEnd: false }
    }

    return { text: '', tags: [], choices: this.choices, isEnd: false }
  }

  choose(index) {
    this._story.ChooseChoiceIndex(index)
  }

  jumpTo(knotName) {
    this._story.ChoosePathString(knotName)
  }

  getVariable(name) {
    return this._story.variablesState[name]
  }

  /** 写入 Ink 变量（用于游戏结果回写） */
  setVariable(name, value) {
    this._story.variablesState[name] = value
  }

  /** 暂停推进（游戏场景占据期间使用） */
  pause() { this._paused = true }

  /** 恢复推进 */
  resume() { this._paused = false }

  get isPaused() { return !!this._paused }

  /** 快照当前完整状态（JSON 字符串） */
  snapshot() {
    return this._story.state.ToJson()
  }

  /** 从快照恢复 */
  restore(snapshotJson) {
    this._story.state.LoadJson(snapshotJson)
  }

  getSaveState() { return this.snapshot() }
  loadSaveState(json) { this.restore(json) }
}

export async function createEngineFromJson(inkJsonObj) {
  return new InkEngine(inkJsonObj)
}
