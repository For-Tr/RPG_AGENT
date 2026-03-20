/**
 * Renderer.js
 * 负责将 InkEngine 输出的 Frame 渲染到 DOM
 * 纯 DOM 操作，无外部依赖
 */

export class Renderer {
  /**
   * @param {object} world  - demo.world.json 内容
   * @param {object} elements - DOM 元素引用
   */
  constructor(world, elements) {
    this.world = world
    this.el = elements

    // 当前展示状态
    this._state = {
      scene: null,
      bgm: null,
      characters: { left: null, right: null, center: null }
    }
  }

  /**
   * 处理一个 Frame，更新 UI
   * @param {object} frame - InkEngine.next() 返回的 frame
   * @param {function} onChoice - 用户选择回调 (index) => void
   */
  render(frame, onChoice) {
    // 1. 处理所有指令 tag（先处理，再显示文本）
    for (const tag of frame.tags) {
      this._applyTag(tag)
    }

    // 2. 渲染文本（解析"角色名：文本"格式）
    if (frame.text) {
      this._renderDialog(frame.text)
    }

    // 3. 渲染选项或继续按钮
    this._renderChoices(frame.choices, frame.isEnd, onChoice)
  }

  // ─────────────────────────────────────────────
  // Tag 指令处理
  // ─────────────────────────────────────────────

  _applyTag(tag) {
    switch (tag.type) {
      case 'scene':
        this._changeScene(tag.sceneId)
        break
      case 'character':
        if (tag.clear) {
          this._clearAllCharacters()
        } else {
          this._updateCharacter(tag.charId, tag.expression, tag.position)
        }
        break
      case 'bgm':
        this._changeBgm(tag.key)
        break
      case 'sfx':
        this._playSfx(tag.key)
        break
      case 'effect':
        this._playEffect(tag.name)
        break
    }
  }

  _changeScene(sceneId) {
    if (this._state.scene === sceneId) return
    this._state.scene = sceneId

    const sceneConfig = this.world.scenes?.[sceneId]
    const bgUrl = sceneConfig
      ? this.world.assets?.backgrounds?.[sceneConfig.background]
      : null

    const bg = this.el.background
    if (bgUrl) {
      bg.style.opacity = '0'
      bg.style.backgroundImage = `url(${bgUrl})`
      requestAnimationFrame(() => {
        bg.style.transition = 'opacity 0.8s ease'
        bg.style.opacity = '1'
      })
    }

    // 场景自带的 bgm
    if (sceneConfig?.bgm) {
      this._changeBgm(sceneConfig.bgm)
    }
  }

  _updateCharacter(charId, expression, position) {
    const charConfig = this.world.characters?.[charId]
    const spriteUrl = this.world.assets?.sprites?.[charId]?.[expression]
      || this.world.assets?.sprites?.[charId]?.['normal']

    const slot = this.el.characters[position]
    if (!slot) return

    this._state.characters[position] = { charId, expression }

    if (spriteUrl) {
      slot.style.backgroundImage = `url(${spriteUrl})`
      slot.style.opacity = '1'
    } else {
      // 没有素材时，用占位色块 + 角色名首字
      const name = charConfig?.name || charId
      slot.style.backgroundImage = 'none'
      slot.style.opacity = '1'
      slot.dataset.placeholder = name[0]
      slot.style.color = charConfig?.color || '#ffffff'
    }

    slot.dataset.charId = charId

    // 高亮当前说话角色，淡化其他
    this._dimOtherCharacters(position)
  }

  _clearAllCharacters() {
    for (const pos of ['left', 'right', 'center']) {
      const slot = this.el.characters[pos]
      if (slot) {
        slot.style.opacity = '0'
        slot.dataset.charId = ''
      }
    }
    this._state.characters = { left: null, right: null, center: null }
  }

  _dimOtherCharacters(activePosition) {
    for (const [pos, slot] of Object.entries(this.el.characters)) {
      if (!slot) continue
      if (pos === activePosition) {
        slot.style.filter = 'brightness(1)'
      } else if (slot.dataset.charId) {
        slot.style.filter = 'brightness(0.5)'
      }
    }
  }

  _changeBgm(key) {
    if (this._state.bgm === key) return
    this._state.bgm = key
    // 实际项目中接入 Howler.js 等音频库
    console.log(`[BGM] → ${key}`)
  }

  _playSfx(key) {
    console.log(`[SFX] → ${key}`)
  }

  _playEffect(name) {
    switch (name) {
      case 'shake':
        this.el.screen.classList.add('effect-shake')
        setTimeout(() => this.el.screen.classList.remove('effect-shake'), 500)
        break
      case 'flash':
        this.el.screen.classList.add('effect-flash')
        setTimeout(() => this.el.screen.classList.remove('effect-flash'), 300)
        break
      case 'fade':
        this.el.screen.classList.add('effect-fade')
        setTimeout(() => this.el.screen.classList.remove('effect-fade'), 800)
        break
    }
  }

  // ─────────────────────────────────────────────
  // 对话渲染
  // ─────────────────────────────────────────────

  _renderDialog(text) {
    // 解析 "角色名（状态）：文本" 格式
    // 支持：艾伦："文本"  /  艾伦（内心）："文本"  /  纯叙述文本
    const match = text.match(/^(.+?)(?:（[^）]*）)?[：:](.+)$/)

    let speakerName = ''
    let dialogText = text

    if (match) {
      speakerName = match[1].trim()
      dialogText = match[2].trim()
    }

    // 查找说话角色的颜色
    const charEntry = Object.values(this.world.characters || {}).find(
      c => c.name === speakerName
    )
    const nameColor = charEntry?.color || '#ffffff'

    this.el.speakerName.textContent = speakerName
    this.el.speakerName.style.color = nameColor

    // 打字机效果
    this._typewriterEffect(this.el.dialogText, dialogText)
  }

  _typewriterEffect(el, text, speed = 30) {
    el.textContent = ''
    let i = 0
    clearInterval(this._typeInterval)
    this._typeInterval = setInterval(() => {
      el.textContent += text[i]
      i++
      if (i >= text.length) clearInterval(this._typeInterval)
    }, speed)
  }

  // ─────────────────────────────────────────────
  // 选项/继续按钮
  // ─────────────────────────────────────────────

  _renderChoices(choices, isEnd, onChoice) {
    const container = this.el.choiceContainer
    container.innerHTML = ''

    if (isEnd) {
      const btn = document.createElement('button')
      btn.className = 'choice-btn end-btn'
      btn.textContent = '── 故事结束 ──'
      btn.disabled = true
      container.appendChild(btn)
      return
    }

    if (choices.length > 0) {
      // 有选项：显示选择按钮
      for (const choice of choices) {
        const btn = document.createElement('button')
        btn.className = 'choice-btn'
        btn.textContent = choice.text
        btn.onclick = () => onChoice(choice.index)
        container.appendChild(btn)
      }
    } else {
      // 无选项：显示继续按钮
      const btn = document.createElement('button')
      btn.className = 'choice-btn continue-btn'
      btn.textContent = '▶'
      btn.onclick = () => onChoice(null)
      container.appendChild(btn)
    }
  }
}
