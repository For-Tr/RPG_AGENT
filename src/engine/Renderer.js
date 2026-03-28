/**
 * Renderer.js
 * 负责将 InkEngine 输出的 Frame 渲染到 DOM
 * 纯 DOM 操作，无外部依赖
 */

export class Renderer {
  /**
   * @param {object} world       - demo.world.json 内容
   * @param {object} elements    - DOM 元素引用
   * @param {string} [worldTheme] - 世界主题（可选，影响立绘背景和氛围色调）
   */
  constructor(world, elements, worldTheme = '') {
    this.world = world
    this.el = elements
    this.worldTheme = worldTheme  // 影响 SVG 立绘背景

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
      slot.dataset.placeholder = ''
      slot.style.opacity = '1'
    } else {
      // 没有素材时，生成 SVG 卡通头像作为背景（根据 worldTheme 调氛围）
      const name = charConfig?.name || charId
      const color = charConfig?.color || '#7ecfff'
      const svgUrl = this._generateAvatarSvg(name, color, expression, this.worldTheme)
      slot.style.backgroundImage = `url("${svgUrl}")`
      slot.dataset.placeholder = ''
      slot.style.opacity = '1'
    }

    slot.dataset.charId = charId

    // 高亮当前说话角色，淡化其他
    this._dimOtherCharacters(position)
  }

  /**
   * 简单字符串哈希 → 用于从名字派生稳定的"随机"外观
   */
  _nameHash(str) {
    let h = 0
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(31, h) + str.charCodeAt(i) | 0
    }
    return Math.abs(h)
  }

  /**
   * 生成 SVG 卡通半身像作为角色占位头像
   * 每个角色根据名字哈希拥有独特的发型、服装、脸型，表情随 expression 变化
   * @param {string} name        - 角色名
   * @param {string} color       - 角色主色（hex）
   * @param {string} expression  - 表情
   * @param {string} worldTheme  - 世界主题（影响背景渐变氛围）
   * @returns {string} data URL
   */
  _generateAvatarSvg(name, color, expression = 'normal', worldTheme = '') {
    // 世界主题 → 背景渐变配色表
    const THEME_BG = {
      cyber:   ['#020c1a', '#041828', '#0a1a3a'],
      fantasy: ['#12080a', '#1e0d12', '#2a1520'],
      wuxia:   ['#06101a', '#0a1820', '#0d2030'],
      scifi:   ['#020f08', '#041808', '#051e10'],
      dark:    ['#060408', '#0c0810', '#100a18'],
      horror:  ['#0a0303', '#160505', '#200808'],
      romance: ['#1a0a14', '#241018', '#301520'],
      mystery: ['#060810', '#0a0d18', '#0e1220'],
    }
    const themeKey = (worldTheme || '').toLowerCase().split(/[\s,/]/)[0]
    const bgColors = THEME_BG[themeKey] || THEME_BG.dark
    // ── 颜色系统 ─────────────────────────────────────────────
    const hex = color.replace('#', '')
    const r = parseInt(hex.slice(0, 2), 16) || 126
    const g = parseInt(hex.slice(2, 4), 16) || 140
    const b = parseInt(hex.slice(4, 6), 16) || 200
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
    const dark  = `rgb(${clamp(r-70,0,255)},${clamp(g-70,0,255)},${clamp(b-70,0,255)})`
    const light = `rgb(${clamp(r+90,0,255)},${clamp(g+90,0,255)},${clamp(b+90,0,255)})`
    const mid   = `rgb(${clamp(r-20,0,255)},${clamp(g-20,0,255)},${clamp(b-20,0,255)})`
    const glow  = `rgba(${r},${g},${b},0.4)`
    const glowS = `rgba(${r},${g},${b},0.15)`

    // ── 基于名字哈希的外观决策 ──────────────────────────────
    const h = this._nameHash(name || '?')
    const hairStyle  = h % 5          // 0~4 五种发型
    const faceType   = (h >> 3) % 3   // 0~2 三种脸型
    const outfitType = (h >> 6) % 4   // 0~3 四种服装

    // 发色候选（5种，和主色互补或对比）
    const hairPalette = [
      dark,                                                      // 主色深色
      `rgb(${clamp(255-r,30,200)},${clamp(g-40,0,200)},30)`,   // 暖对比
      `rgb(30,${clamp(g-30,0,180)},${clamp(255-b,30,200)})`,   // 冷对比
      `rgb(40,30,40)`,                                           // 深黑紫
      `rgb(220,190,130)`,                                        // 金棕
    ]
    const hairColor = hairPalette[hairStyle]
    const hairLight = `rgba(${clamp(r+120,0,255)},${clamp(g+110,0,255)},${clamp(b+80,0,255)},0.7)`

    // 皮肤（3种肤色）
    const skinOptions = ['#f5d5b8', '#e8c5a0', '#c8956a']
    const skin     = skinOptions[(h >> 9) % 3]
    const skinDark = skin === '#f5d5b8' ? '#e0b898' : skin === '#e8c5a0' ? '#c8a070' : '#a07040'

    // ── 表情数据 ────────────────────────────────────────────
    const exprMap = {
      happy:      { brow: 'M-13,-4 Q0,-12 13,-4',  mouth: 'M-12,0 Q0,12 12,0',  eyeRy: 7, blush: 0.45 },
      smile:      { brow: 'M-13,-3 Q0,-9 13,-3',   mouth: 'M-10,0 Q0,9 10,0',   eyeRy: 8, blush: 0.3  },
      sad:        { brow: 'M-13,4 Q0,0 13,4',      mouth: 'M-10,4 Q0,-5 10,4',  eyeRy: 6, blush: 0.1  },
      angry:      { brow: 'M-13,6 Q0,0 13,6',      mouth: 'M-10,4 Q0,-3 10,4',  eyeRy: 7, blush: 0.05 },
      smug:       { brow: 'M-13,-5 Q0,-7 13,0',    mouth: 'M-10,0 Q0,7 14,-3',  eyeRy: 6, blush: 0.15 },
      smirk:      { brow: 'M-13,-3 Q0,-7 13,3',    mouth: 'M-10,2 Q2,8 14,-3',  eyeRy: 7, blush: 0.1  },
      mysterious: { brow: 'M-13,0 Q0,-5 13,0',     mouth: 'M-10,2 Q0,5 10,2',   eyeRy: 5, blush: 0.0  },
      normal:     { brow: 'M-13,-3 Q0,-7 13,-3',   mouth: 'M-10,2 Q0,5 10,2',   eyeRy: 8, blush: 0.2  },
    }
    const expr = exprMap[expression] || exprMap['normal']
    const blushOp = expr.blush
    const eyeRy = expr.eyeRy

    // ── 脸型参数 ─────────────────────────────────────────────
    const faceShapes = [
      { rx: 50, ry: 60, cy: 230 },   // 标准鹅蛋
      { rx: 46, ry: 55, cy: 232 },   // 略瘦削
      { rx: 54, ry: 56, cy: 228 },   // 略圆润
    ]
    const face = faceShapes[faceType]

    // ── 发型 SVG 片段 ─────────────────────────────────────────
    // 每种发型都分：后发、刘海、侧发
    const hairStyles = [
      // 0：长直发（及肩，两侧垂发）
      {
        back:   `<ellipse cx="100" cy="190" rx="58" ry="52" fill="${hairColor}"/>
                 <path d="M42,210 Q30,280 36,340 Q50,310 52,270 Z" fill="${hairColor}"/>
                 <path d="M158,210 Q170,280 164,340 Q150,310 148,270 Z" fill="${hairColor}"/>`,
        front:  `<path d="M44,212 Q48,155 100,152 Q152,155 156,212 Q140,182 100,180 Q60,182 44,212 Z" fill="${hairColor}"/>`,
        detail: `<path d="M56,178 Q62,162 78,160" stroke="${hairLight}" stroke-width="2" fill="none" opacity="0.6"/>`,
      },
      // 1：短发（干练，侧分）
      {
        back:   `<ellipse cx="100" cy="188" rx="56" ry="44" fill="${hairColor}"/>`,
        front:  `<path d="M46,208 Q44,158 100,154 Q160,158 158,208 Q138,178 100,176 Q62,178 46,208 Z" fill="${hairColor}"/>
                 <path d="M46,208 Q52,195 68,192 Q62,175 78,170 Z" fill="${hairColor}"/>`,
        detail: `<path d="M52,175 Q72,162 95,160" stroke="${hairLight}" stroke-width="2.5" fill="none" opacity="0.7"/>`,
      },
      // 2：双马尾
      {
        back:   `<ellipse cx="100" cy="192" rx="54" ry="46" fill="${hairColor}"/>
                 <ellipse cx="42" cy="230" rx="14" ry="36" fill="${hairColor}" transform="rotate(-8,42,230)"/>
                 <ellipse cx="158" cy="230" rx="14" ry="36" fill="${hairColor}" transform="rotate(8,158,230)"/>`,
        front:  `<path d="M46,210 Q50,158 100,155 Q150,158 154,210 Q136,183 100,181 Q64,183 46,210 Z" fill="${hairColor}"/>`,
        detail: `<circle cx="40" cy="210" r="7" fill="${color}" opacity="0.9"/>
                 <circle cx="160" cy="210" r="7" fill="${color}" opacity="0.9"/>
                 <path d="M58,176 Q68,162 84,159" stroke="${hairLight}" stroke-width="2" fill="none" opacity="0.6"/>`,
      },
      // 3：蓬松卷发
      {
        back:   `<ellipse cx="100" cy="188" rx="62" ry="50" fill="${hairColor}"/>
                 <ellipse cx="56" cy="210" rx="22" ry="40" fill="${hairColor}"/>
                 <ellipse cx="144" cy="210" rx="22" ry="40" fill="${hairColor}"/>`,
        front:  `<path d="M42,215 Q38,162 100,152 Q162,162 158,215 Q150,178 100,175 Q50,178 42,215 Z" fill="${hairColor}"/>
                 <ellipse cx="62" cy="178" rx="12" ry="10" fill="${hairColor}"/>
                 <ellipse cx="82" cy="166" rx="10" ry="9" fill="${hairColor}"/>
                 <ellipse cx="118" cy="166" rx="10" ry="9" fill="${hairColor}"/>
                 <ellipse cx="138" cy="178" rx="12" ry="10" fill="${hairColor}"/>`,
        detail: `<path d="M60,188 Q66,175 76,170" stroke="${hairLight}" stroke-width="1.5" fill="none" opacity="0.5"/>
                 <path d="M140,188 Q134,175 124,170" stroke="${hairLight}" stroke-width="1.5" fill="none" opacity="0.5"/>`,
      },
      // 4：丸子头（高马尾盘发）
      {
        back:   `<ellipse cx="100" cy="192" rx="54" ry="46" fill="${hairColor}"/>`,
        front:  `<path d="M46,210 Q50,162 100,158 Q150,162 154,210 Q136,185 100,183 Q64,185 46,210 Z" fill="${hairColor}"/>`,
        detail: `<ellipse cx="100" cy="158" rx="22" ry="20" fill="${hairColor}"/>
                 <ellipse cx="100" cy="155" rx="16" ry="14" fill="${mid}"/>
                 <ellipse cx="100" cy="153" rx="10" ry="9" fill="${hairColor}"/>
                 <path d="M88,165 Q100,170 112,165" stroke="${hairLight}" stroke-width="2" fill="none" opacity="0.6"/>`,
      },
    ]
    const hair = hairStyles[hairStyle]

    // ── 服装 SVG 片段 ─────────────────────────────────────────
    const outfits = [
      // 0：V领制服
      `<ellipse cx="100" cy="368" rx="60" ry="58" fill="${mid}" opacity="0.95"/>
       <path d="M100,295 L80,330 L100,320 L120,330 Z" fill="${dark}" opacity="0.9"/>
       <path d="M80,330 L68,355 L100,345 L132,355 L120,330 L100,320 Z" fill="${color}" opacity="0.8"/>
       <rect x="97" y="295" width="6" height="50" fill="${light}" opacity="0.6"/>`,

      // 1：高领毛衣
      `<ellipse cx="100" cy="368" rx="60" ry="58" fill="${dark}" opacity="0.9"/>
       <rect x="80" y="275" width="40" height="30" rx="12" fill="${dark}" opacity="0.95"/>
       <ellipse cx="100" cy="350" rx="52" ry="35" fill="${mid}" opacity="0.7"/>
       <path d="M60,320 Q100,315 140,320 Q138,340 100,338 Q62,340 60,320 Z" fill="${color}" opacity="0.5"/>`,

      // 2：西装/礼服
      `<ellipse cx="100" cy="368" rx="60" ry="58" fill="${dark}" opacity="0.95"/>
       <path d="M70,295 L60,380 L100,370 L140,380 L130,295 Q100,310 70,295 Z" fill="${dark}" opacity="0.95"/>
       <path d="M85,295 L78,380 L100,372 L122,380 L115,295 Z" fill="white" opacity="0.15"/>
       <path d="M100,295 L88,320 L100,315 L112,320 Z" fill="${color}" opacity="0.9"/>
       <rect x="97" y="310" width="6" height="40" fill="${color}" opacity="0.6"/>`,

      // 3：斗篷/披风
      `<ellipse cx="100" cy="368" rx="60" ry="58" fill="${mid}" opacity="0.9"/>
       <path d="M50,285 Q100,278 150,285 L165,400 Q100,388 35,400 Z" fill="${dark}" opacity="0.85"/>
       <path d="M65,290 Q100,284 135,290 L148,400 Q100,392 52,400 Z" fill="${color}" opacity="0.6"/>
       <path d="M85,285 L100,288 L115,285" stroke="${light}" stroke-width="2" fill="none" opacity="0.7"/>`,
    ]
    const outfit = outfits[outfitType]

    // ── 眼睛（上眼线风格）────────────────────────────────────
    const eyeColor = color
    const eyeLiner = dark
    const leftEye = `
  <ellipse cx="80" cy="228" rx="14" ry="${eyeRy+1}" fill="white"/>
  <ellipse cx="80" cy="229" rx="9" ry="${eyeRy}" fill="${eyeColor}"/>
  <ellipse cx="80" cy="229" rx="5.5" ry="5.5" fill="#0d0d1a"/>
  <ellipse cx="83" cy="225" rx="2.5" ry="2.5" fill="white"/>
  <ellipse cx="78" cy="227" rx="1.2" ry="1.2" fill="white" opacity="0.7"/>
  <path d="M66,${228-eyeRy+1} Q80,${228-eyeRy-3} 94,${228-eyeRy+1}" stroke="${eyeLiner}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`

    const rightEye = `
  <ellipse cx="120" cy="228" rx="14" ry="${eyeRy+1}" fill="white"/>
  <ellipse cx="120" cy="229" rx="9" ry="${eyeRy}" fill="${eyeColor}"/>
  <ellipse cx="120" cy="229" rx="5.5" ry="5.5" fill="#0d0d1a"/>
  <ellipse cx="123" cy="225" rx="2.5" ry="2.5" fill="white"/>
  <ellipse cx="118" cy="227" rx="1.2" ry="1.2" fill="white" opacity="0.7"/>
  <path d="M106,${228-eyeRy+1} Q120,${228-eyeRy-3} 134,${228-eyeRy+1}" stroke="${eyeLiner}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`

    // ── 唯一 id（防多角色同时显示时 SVG defs 冲突）────────────
    const uid = this._nameHash(name + expression) % 99999

    const initial = (name || '?')[0]

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 420" width="200" height="420">
  <defs>
    <linearGradient id="bgG${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%"   stop-color="${bgColors[0]}"/>
      <stop offset="50%"  stop-color="${bgColors[1]}"/>
      <stop offset="100%" stop-color="${bgColors[2]}"/>
    </linearGradient>
    <radialGradient id="sG${uid}" cx="50%" cy="35%" r="65%">
      <stop offset="0%" stop-color="${skin}"/>
      <stop offset="100%" stop-color="${skinDark}"/>
    </radialGradient>
    <radialGradient id="hG${uid}" cx="40%" cy="25%" r="75%">
      <stop offset="0%" stop-color="${hairLight}"/>
      <stop offset="100%" stop-color="${hairColor}"/>
    </radialGradient>
    <radialGradient id="gR${uid}" cx="50%" cy="100%" r="60%">
      <stop offset="0%" stop-color="${glow}"/>
      <stop offset="100%" stop-color="${glowS}"/>
    </radialGradient>
    <filter id="sf${uid}" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="2.5" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="gf${uid}" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
  </defs>

  <!-- 主题背景 -->
  <rect x="0" y="0" width="200" height="420" fill="url(#bgG${uid})"/>
  <!-- 主色氛围光 -->
  <ellipse cx="100" cy="420" rx="100" ry="40" fill="${glow}" opacity="0.35"/>

  <!-- 脚底光晕 -->
  <ellipse cx="100" cy="415" rx="85" ry="22" fill="url(#gR${uid})"/>

  <!-- 服装（身体） -->
  ${outfit}

  <!-- 颈部 -->
  <rect x="88" y="270" width="24" height="30" rx="9" fill="url(#sG${uid})"/>

  <!-- 头发后层 -->
  ${hair.back}

  <!-- 头部（脸） -->
  <ellipse cx="100" cy="${face.cy}" rx="${face.rx}" ry="${face.ry}" fill="url(#sG${uid})"/>

  <!-- 耳朵 -->
  <ellipse cx="${100-face.rx+4}" cy="${face.cy+5}" rx="8" ry="11" fill="${skin}"/>
  <ellipse cx="${100+face.rx-4}" cy="${face.cy+5}" rx="8" ry="11" fill="${skin}"/>
  <ellipse cx="${100-face.rx+5}" cy="${face.cy+5}" rx="4" ry="6" fill="${skinDark}" opacity="0.4"/>
  <ellipse cx="${100+face.rx-5}" cy="${face.cy+5}" rx="4" ry="6" fill="${skinDark}" opacity="0.4"/>

  <!-- 眼睛 -->
  ${leftEye}
  ${rightEye}

  <!-- 眉毛 -->
  <g transform="translate(80,${face.cy-15})" stroke="${hairColor}" stroke-width="2.8" stroke-linecap="round" fill="none">
    <path d="${expr.brow}"/>
  </g>
  <g transform="translate(120,${face.cy-15}) scale(-1,1)" stroke="${hairColor}" stroke-width="2.8" stroke-linecap="round" fill="none">
    <path d="${expr.brow}"/>
  </g>

  <!-- 鼻子 -->
  <path d="M97,${face.cy+18} Q100,${face.cy+26} 103,${face.cy+18}" stroke="${skinDark}" stroke-width="1.5" fill="none" stroke-linecap="round"/>

  <!-- 嘴巴 -->
  <g transform="translate(100,${face.cy+32})" stroke="${hairColor}" stroke-width="2.2" stroke-linecap="round" fill="none">
    <path d="${expr.mouth}"/>
  </g>

  <!-- 腮红 -->
  <ellipse cx="${100-face.rx+20}" cy="${face.cy+14}" rx="12" ry="7" fill="rgba(255,140,140,${blushOp})"/>
  <ellipse cx="${100+face.rx-20}" cy="${face.cy+14}" rx="12" ry="7" fill="rgba(255,140,140,${blushOp})"/>

  <!-- 头发前层（刘海盖在脸上） -->
  ${hair.front}
  ${hair.detail}

  <!-- 角色名角标 -->
  <circle cx="166" cy="370" r="17" fill="${dark}" opacity="0.88" filter="url(#sf${uid})"/>
  <text x="166" y="376" text-anchor="middle" font-size="15" font-family="serif" font-weight="700" fill="${light}">${initial}</text>
</svg>`

    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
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

  /**
   * 增强版打字机效果
   * - 点击对话区 / 按 Space / Enter → 立即显示全文
   * - 打字完成后显示光标闪烁
   * - 段落淡入动画
   * @param {HTMLElement} el
   * @param {string} text
   * @param {number} speed - 每字毫秒（默认 28ms）
   */
  _typewriterEffect(el, text, speed = 28) {
    // 停止上一次打字机
    this._stopTypewriter()

    el.textContent = ''
    el.style.opacity = '0'
    el.style.transition = 'opacity 0.15s ease'

    // 淡入
    requestAnimationFrame(() => {
      el.style.opacity = '1'
    })

    let i = 0
    let done = false

    const finish = () => {
      if (done) return
      done = true
      this._stopTypewriter()
      el.textContent = text
      this._showCursor(el)
    }

    // 打字机逐字输出
    this._typeInterval = setInterval(() => {
      if (i < text.length) {
        el.textContent += text[i]
        i++
      } else {
        finish()
      }
    }, speed)

    // 记录 finish 函数以供跳过
    this._typeFinishFn = finish
  }

  /** 立即完成当前打字机（用于跳过） */
  skipTypewriter() {
    if (this._typeFinishFn) {
      this._typeFinishFn()
      this._typeFinishFn = null
    }
  }

  /** 显示光标闪烁 */
  _showCursor(el) {
    this._removeCursor()
    const cursor = document.createElement('span')
    cursor.className = 'typewriter-cursor'
    cursor.textContent = '▌'
    cursor.style.cssText = `
      display: inline-block;
      animation: cursor-blink 0.9s step-end infinite;
      color: inherit;
      opacity: 0.7;
      margin-left: 1px;
      font-size: 0.85em;
    `
    el.appendChild(cursor)
    this._cursor = cursor
  }

  _removeCursor() {
    if (this._cursor) {
      try { this._cursor.remove() } catch {}
      this._cursor = null
    }
  }

  _stopTypewriter() {
    if (this._typeInterval) {
      clearInterval(this._typeInterval)
      this._typeInterval = null
    }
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
