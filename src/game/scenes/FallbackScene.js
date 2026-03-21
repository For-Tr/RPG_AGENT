/**
 * FallbackScene.js
 * 内置兜底战斗场景
 *
 * 当 LLM 生成的场景代码执行失败时自动使用。
 * 由 ctx 对象驱动（不硬编码任何角色名/颜色/台词）：
 *   - ctx.playerName / ctx.playerColor
 *   - ctx.enemyHint（用于推断敌人名）
 *   - ctx.lastDialogue（开场旁白）
 *   - ctx.difficulty（难度系数）
 *   - ctx.worldTheme（决定配色方案）
 *   - ctx.reward
 *
 * 导出工厂函数 createFallbackScene(Phaser) → class extends Phaser.Scene
 */

export function createFallbackScene(Phaser) {
  return class FallbackScene extends Phaser.Scene {
    constructor({ ctx = {}, onComplete } = {}) {
      super({ key: 'FallbackScene' })
      this._ctx        = ctx
      this._onComplete = onComplete

      const diffMul = { easy: 0.7, normal: 1, hard: 1.5 }[ctx.difficulty] || 1
      this._state = {
        playerHp:    100,
        playerHpMax: 100,
        playerMp:    60,
        playerMpMax: 60,
        playerAtk:   Math.round(18 * diffMul),
        playerDef:   8,
        playerIsDefending: false,
        enemyHp:    Math.round(90 * diffMul),
        enemyHpMax: Math.round(90 * diffMul),
        enemyAtk:   Math.round(14 * diffMul),
        enemyDef:   5,
        turn:   'player',
        round:  1,
        log:    [],
      }
      this._ui = {}
    }

    // ── 颜色方案 ───────────────────────────────────
    _theme() {
      const t = (this._ctx.worldTheme || '').toLowerCase()
      if (t.includes('cyber') || t.includes('noir') || t.includes('punk')) {
        return { bg: 0x060a14, grid: 0x0d1a2e, accent: 0x00ffe0 }
      }
      if (t.includes('fanta') || t.includes('magic') || t.includes('奇幻')) {
        return { bg: 0x0d0a1a, grid: 0x1a0d2e, accent: 0xffaa33 }
      }
      if (t.includes('forest') || t.includes('nature') || t.includes('森林')) {
        return { bg: 0x080f08, grid: 0x0f1e0f, accent: 0x44ff88 }
      }
      return { bg: 0x0a0a1a, grid: 0x141428, accent: 0x8888ff }
    }

    _playerColor() {
      const hex = this._ctx.playerColor || '#4488ff'
      return parseInt(hex.replace('#', ''), 16)
    }

    _enemyName() {
      // 尝试从 enemyHint 中提取第一个中文词/英文词作为名字
      const hint = this._ctx.enemyHint || '暗影之敌'
      const match = hint.match(/[\u4e00-\u9fa5]+|[A-Za-z]+/)
      return match ? match[0] : hint.slice(0, 8)
    }

    _enemyColor() {
      const t = (this._ctx.worldTheme || '').toLowerCase()
      if (t.includes('cyber')) return 0xff2244
      if (t.includes('fanta') || t.includes('magic')) return 0xcc44ff
      return 0xff4444
    }

    // ── Phaser 生命周期 ────────────────────────────

    preload() {}

    create() {
      const W = this.scale.width
      const H = this.scale.height
      const th = this._theme()

      // 背景
      this.add.rectangle(W/2, H/2, W, H, th.bg)
      this._drawGrid(W, H, th.grid)

      // 开场旁白
      if (this._ctx.lastDialogue) {
        this.add.text(W/2, 26, this._ctx.lastDialogue, {
          fontSize: '14px', color: '#aaaacc', fontFamily: 'serif',
          wordWrap: { width: W - 80 }, align: 'center'
        }).setOrigin(0.5)
      }

      // 标题
      this.add.text(W/2, 56, '⚔ 战斗', {
        fontSize: '20px', color: '#e8e8f0', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5)

      // 构建 UI
      this._buildUI(W, H, th)

      // 开场动画
      this._showMessage(`回合 ${this._state.round} 开始！`, th.accent)
      this.time.delayedCall(1200, () => this._enableBtns())
    }

    // ── UI ─────────────────────────────────────────

    _buildUI(W, H, th) {
      const midY = H * 0.48
      const pColor = this._playerColor()
      const eColor = this._enemyColor()

      // 玩家面板（左）
      this._buildPanel(W * 0.22, midY, 'player', pColor)
      // VS
      this.add.text(W/2, midY - 10, 'VS', {
        fontSize: '42px', color: '#ff4444', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 6
      }).setOrigin(0.5).setAlpha(0.55)
      // 敌人面板（右）
      this._buildPanel(W * 0.78, midY, 'enemy', eColor)

      // 战斗日志
      this._ui.log = this.add.text(W/2, H - 145, '', {
        fontSize: '14px', color: '#cccccc', fontFamily: 'sans-serif',
        wordWrap: { width: W - 80 }, align: 'center'
      }).setOrigin(0.5)

      // 操作按钮
      this._buildBtns(W, H, th)
    }

    _buildPanel(x, y, role, color) {
      const isP = role === 'player'
      const name = isP
        ? (this._ctx.playerName || '主角')
        : this._enemyName()
      const s   = this._state
      const hp  = isP ? s.playerHp  : s.enemyHp
      const hpM = isP ? s.playerHpMax : s.enemyHpMax

      // 轮廓框
      const rect = this.add.rectangle(x, y - 30, 110, 150, color, 0.18)
        .setStrokeStyle(2, color, 0.75)

      // 名字
      this.add.text(x, y - 118, name, {
        fontSize: '16px', color: '#ffffff', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5)

      // 身形剪影
      this._drawSilhouette(x, y - 30, color, !isP)

      // HP 条
      const bW = 140, bY = y + 82
      this.add.rectangle(x, bY, bW, 12, 0x222233).setStrokeStyle(1, 0x444466)
      const bar = this.add.rectangle(x - bW/2, bY, bW, 12, color).setOrigin(0, 0.5)
      const txt = this.add.text(x, bY, `HP ${hp}/${hpM}`, {
        fontSize: '11px', color: '#ccccff', fontFamily: 'monospace'
      }).setOrigin(0.5)

      if (isP) {
        this._ui.pHpBar = bar; this._ui.pHpTxt = txt
        this._ui.pHpBarW = bW; this._ui.pRect = rect
        // MP
        const mY = bY + 20
        this.add.rectangle(x, mY, bW, 8, 0x112244).setStrokeStyle(1, 0x223355)
        const mBar = this.add.rectangle(x - bW/2, mY, bW, 8, 0x2266cc).setOrigin(0, 0.5)
        const mTxt = this.add.text(x, mY, `MP ${this._state.playerMp}/${this._state.playerMpMax}`, {
          fontSize: '10px', color: '#88aaee', fontFamily: 'monospace'
        }).setOrigin(0.5)
        this._ui.pMpBar = mBar; this._ui.pMpTxt = mTxt; this._ui.pMpBarW = bW
      } else {
        this._ui.eHpBar = bar; this._ui.eHpTxt = txt
        this._ui.eHpBarW = bW; this._ui.eRect = rect
      }
    }

    _buildBtns(W, H, th) {
      const btnY = H - 70
      const defs = [
        { key: 'attack',  label: '⚔ 攻击',  color: 0xaa2222 },
        { key: 'defend',  label: '🛡 防御',  color: 0x224499 },
        { key: 'skill',   label: '✨ 技能',  color: 0x882299 },
        { key: 'escape',  label: '🏃 逃跑',  color: 0x334433 },
      ]
      const bW = 108, bH = 44, gap = 16
      const startX = (W - (defs.length * bW + (defs.length - 1) * gap)) / 2
      this._ui.btns = {}

      defs.forEach((d, i) => {
        const bx = startX + i * (bW + gap) + bW / 2
        const bg = this.add.rectangle(bx, btnY, bW, bH, d.color, 0.82)
          .setStrokeStyle(1.5, 0xffffff, 0.25).setInteractive({ useHandCursor: true })
        const lbl = this.add.text(bx, btnY, d.label, {
          fontSize: '14px', color: '#fff', fontFamily: 'sans-serif'
        }).setOrigin(0.5)

        bg.on('pointerover', () => bg.setAlpha(1))
        bg.on('pointerout',  () => bg.setAlpha(0.82))
        bg.on('pointerdown', () => this._act(d.key))
        this._ui.btns[d.key] = { bg, lbl }
      })
      this._disableBtns()
    }

    // ── 战斗逻辑 ───────────────────────────────────

    _enableBtns() {
      if (this._state.turn !== 'player') return
      Object.values(this._ui.btns).forEach(b => b.bg.setInteractive())
    }
    _disableBtns() {
      Object.values(this._ui.btns).forEach(b => b.bg.removeInteractive())
    }

    _act(key) {
      if (this._state.turn !== 'player') return
      this._disableBtns()
      this._state.playerIsDefending = false

      const s = this._state
      const r = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a

      switch (key) {
        case 'attack': {
          const dmg = Math.max(1, s.playerAtk - s.enemyDef + r(-4, 6))
          s.enemyHp = Math.max(0, s.enemyHp - dmg)
          this._addLog(`你发动攻击，造成 ${dmg} 点伤害！`)
          this._flash(this._ui.eRect, 0xff2222)
          break
        }
        case 'defend': {
          s.playerIsDefending = true
          this._addLog('你进入防御姿态，本回合受伤减半。')
          this._flash(this._ui.pRect, 0x4488ff)
          break
        }
        case 'skill': {
          if (s.playerMp < 20) {
            this._addLog('⚠️ MP 不足！')
            this.time.delayedCall(700, () => this._enableBtns())
            return
          }
          const dmg = Math.max(1, Math.round(s.playerAtk * 1.85 - s.enemyDef + r(-3, 5)))
          s.enemyHp   = Math.max(0, s.enemyHp - dmg)
          s.playerMp  = Math.max(0, s.playerMp - 20)
          this._addLog(`✨ 技能命中，造成 ${dmg} 点伤害！`)
          this._flash(this._ui.eRect, 0xcc44ff)
          this._flash(this._ui.pRect, 0x8844ff)
          break
        }
        case 'escape': {
          const chance = this._ctx.difficulty === 'hard' ? 0.3 : 0.55
          if (Math.random() < chance) {
            this._addLog('你成功脱身！')
            this._updateUI()
            this.time.delayedCall(1000, () => this._end('escape', { escaped: true }))
          } else {
            this._addLog('逃跑失败！')
            this._updateUI()
            this.time.delayedCall(600, () => this._enemyTurn())
          }
          return
        }
      }

      this._updateUI()
      if (s.enemyHp <= 0) { this.time.delayedCall(800, () => this._end('win')); return }
      this.time.delayedCall(900, () => this._enemyTurn())
    }

    _enemyTurn() {
      const s = this._state
      s.turn = 'enemy'
      const isEnraged = s.enemyHp / s.enemyHpMax < 0.3
      const isPower   = isEnraged && Math.random() < 0.35
      const r = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a
      const def = s.playerIsDefending ? s.playerDef * 2 : s.playerDef
      let dmg = Math.max(1, Math.round((isPower ? s.enemyAtk * 1.5 : s.enemyAtk) - def + r(-3, 5)))
      s.playerHp = Math.max(0, s.playerHp - dmg)
      const name = this._enemyName()
      this._addLog(isPower ? `💥 ${name}爆发强击，造成 ${dmg} 点伤害！` : `${name}攻击你，造成 ${dmg} 点伤害！`)
      this._flash(this._ui.pRect, 0xff8844)
      this._updateUI()
      if (s.playerHp <= 0) { this.time.delayedCall(800, () => this._end('lose')); return }
      s.turn = 'player'
      s.round++
      s.playerMp = Math.min(s.playerMpMax, s.playerMp + 6)
      this._showMessage(`回合 ${s.round}`, 0xaaaaff)
      this.time.delayedCall(600, () => this._enableBtns())
    }

    _end(outcome, extra = {}) {
      this._state.turn = 'result'
      this._disableBtns()
      const isWin = outcome === 'win'
      const isEsc = outcome === 'escape'
      const msg   = isWin ? '🏆 胜利！' : isEsc ? '🏃 逃脱成功' : '💀 战败...'
      const color = isWin ? 0xffd700 : isEsc ? 0x44bb44 : 0xff4444
      const W = this.scale.width, H = this.scale.height

      this.add.rectangle(W/2, H/2, W * 0.6, 170, 0x060610, 0.96)
        .setStrokeStyle(2, color, 0.85)
      this.add.text(W/2, H/2 - 32, msg, {
        fontSize: '34px', color: `#${color.toString(16).padStart(6, '0')}`,
        fontFamily: 'serif', stroke: '#000', strokeThickness: 4
      }).setOrigin(0.5)

      const btn = this.add.rectangle(W/2, H/2 + 46, 160, 42, color, 0.9).setInteractive({ useHandCursor: true })
      this.add.text(W/2, H/2 + 46, '继续故事', { fontSize: '16px', color: '#fff', fontFamily: 'sans-serif' }).setOrigin(0.5)
      btn.on('pointerdown', () => {
        this._onComplete({
          outcome,
          data: { round: this._state.round, playerHp: this._state.playerHp, reward: isWin ? (this._ctx.reward || 'none') : 'none', escaped: !!extra.escaped }
        })
      })
    }

    // ── UI 更新 ────────────────────────────────────

    _updateUI() {
      const s = this._state
      this._ui.pHpBar.width  = this._ui.pHpBarW  * Math.max(0, s.playerHp / s.playerHpMax)
      this._ui.pHpTxt.setText(`HP ${s.playerHp}/${s.playerHpMax}`)
      this._ui.pMpBar.width  = this._ui.pMpBarW  * Math.max(0, s.playerMp / s.playerMpMax)
      this._ui.pMpTxt.setText(`MP ${s.playerMp}/${s.playerMpMax}`)
      this._ui.eHpBar.width  = this._ui.eHpBarW  * Math.max(0, s.enemyHp / s.enemyHpMax)
      this._ui.eHpTxt.setText(`HP ${s.enemyHp}/${s.enemyHpMax}`)
    }

    _addLog(text) {
      this._state.log.push(text)
      this._ui.log?.setText(this._state.log.slice(-3).join('\n'))
    }

    _showMessage(text, color = 0xffffff) {
      const W = this.scale.width, H = this.scale.height
      const t = this.add.text(W/2, H/2, text, {
        fontSize: '26px', color: `#${color.toString(16).padStart(6, '0')}`,
        fontFamily: 'serif', stroke: '#000', strokeThickness: 4, alpha: 0
      }).setOrigin(0.5).setDepth(10)
      this.tweens.add({
        targets: t, alpha: { from: 0, to: 1 }, y: { from: H/2 + 10, to: H/2 - 20 },
        duration: 400, ease: 'Power2',
        onComplete: () => this.time.delayedCall(800, () =>
          this.tweens.add({ targets: t, alpha: 0, duration: 300, onComplete: () => t.destroy() })
        )
      })
    }

    _flash(rect, color) {
      if (!rect) return
      const orig = rect.fillColor
      rect.setFillStyle(color, 0.8)
      this.time.delayedCall(240, () => rect.setFillStyle(orig, 0.18))
    }

    _drawGrid(W, H, color) {
      const g = this.add.graphics()
      g.lineStyle(1, color, 0.4)
      for (let x = 0; x < W; x += 40) { g.moveTo(x, 0); g.lineTo(x, H) }
      for (let y = 0; y < H; y += 40) { g.moveTo(0, y); g.lineTo(W, y) }
      g.strokePath()
    }

    _drawSilhouette(x, y, color, isEnemy) {
      const g = this.add.graphics()
      g.fillStyle(color, 0.5)
      g.fillCircle(x, y - 38, 20)
      g.fillStyle(color, 0.33)
      g.fillRoundedRect(x - 18, y - 16, 36, 52, 7)
      g.fillStyle(color, 0.22)
      g.fillRoundedRect(x - 16, y + 34, 13, 26, 4)
      g.fillRoundedRect(x + 3,  y + 34, 13, 26, 4)
      if (isEnemy) {
        g.fillStyle(0xff5555, 0.6)
        g.fillTriangle(x - 8, y - 55, x - 3, y - 66, x + 2, y - 55)
        g.fillTriangle(x + 6, y - 55, x + 11, y - 66, x + 18, y - 55)
      }
    }
  }
}
