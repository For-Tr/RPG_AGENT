/**
 * BattleScene.js
 * Phaser 回合制战斗场景
 *
 * 设计：
 * - 玩家 HP / 敌人 HP 展示在屏幕上方
 * - 底部操作栏：攻击 / 防御 / 技能 / 逃跑
 * - 回合制：玩家操作 → 敌人AI → 循环
 * - 胜利/失败后调用 this._onComplete({ outcome, data })
 *
 * 注意：
 * - 不能直接 extends Phaser.Scene（Phaser 是懒加载的，模块加载时 Phaser 尚未存在）
 * - 通过工厂函数 createBattleScene(Phaser) 在 Phaser 加载后动态生成类
 */

/**
 * 工厂函数：接收已加载的 Phaser 对象，返回 BattleScene 类
 * @param {object} Phaser - 已 import 的 Phaser 命名空间
 * @returns {class} BattleScene
 */
export function createBattleScene(Phaser) {
  return class BattleScene extends Phaser.Scene {
    /**
     * @param {object} config
     * @param {string}   config.gameId
     * @param {object}   config.params    - { difficulty, reward, enemy, ... }
     * @param {object}   config.world     - world.json
     * @param {function} config.onComplete - (result) => void
     */
    constructor({ gameId, params = {}, world = {}, onComplete }) {
      super({ key: 'BattleScene' })
      this._gameId    = gameId
      this._params    = params
      this._world     = world
      this._onComplete = onComplete

      // 从 params 读配置，给默认值
      this._difficulty = params.difficulty || 'normal'  // easy / normal / hard
      this._reward     = params.reward     || 'none'
      this._enemyId    = params.enemy      || 'default'
    }

    // ─────────────────────────────────────────────
    // Phaser 生命周期
    // ─────────────────────────────────────────────

    preload() {
      // 这里加载素材（目前用纯代码占位，有素材时替换）
      // this.load.image('hero',  'assets/sprites/hero.png')
      // this.load.image('enemy', `assets/sprites/${this._enemyId}.png`)
    }

    create() {
      const W = this.scale.width
      const H = this.scale.height

      // ── 背景 ───────────────────────────────────
      const bgColor = this._getBgColor()
      this.add.rectangle(W/2, H/2, W, H, bgColor)

      // 背景网格线（增加场景感）
      this._drawGrid(W, H)

      // ── 战斗状态初始化 ──────────────────────────
      const diffMul = { easy: 0.7, normal: 1, hard: 1.5 }[this._difficulty] || 1
      this._state = {
        playerHp:    100,
        playerHpMax: 100,
        playerMp:    60,
        playerMpMax: 60,
        playerAtk:   Math.round(18 * diffMul),
        playerDef:   8,
        playerIsDefending: false,

        enemyHp:    Math.round(80 * diffMul),
        enemyHpMax: Math.round(80 * diffMul),
        enemyAtk:   Math.round(12 * diffMul),
        enemyDef:   4,

        turn:    'player',   // 'player' | 'enemy' | 'result'
        round:   1,
        log:     []
      }

      // ── UI 绑定 ─────────────────────────────────
      this._ui = {}
      this._buildUI(W, H)

      // ── 开场动画 ────────────────────────────────
      this._showMessage(`⚔️ 战斗开始！回合 ${this._state.round}`, 0xffd700)
      this.time.delayedCall(1200, () => this._enablePlayerActions())
    }

    // ─────────────────────────────────────────────
    // UI 构建
    // ─────────────────────────────────────────────

    _buildUI(W, H) {
      const titleY   = 36
      const midY     = H * 0.5
      const bottomY  = H - 140

      // ── 标题栏 ──────────────────────────────────
      this.add.text(W/2, titleY, '⚔ 战斗', {
        fontSize: '22px', color: '#e8e8f0', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5)

      // ── 玩家区（左） ─────────────────────────────
      this._buildCharPanel(W * 0.22, midY, 'player')

      // ── VS 分割 ──────────────────────────────────
      this.add.text(W/2, midY - 20, 'VS', {
        fontSize: '48px', color: '#ff4444', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 6, alpha: 0.6
      }).setOrigin(0.5)

      // ── 敌人区（右） ─────────────────────────────
      this._buildCharPanel(W * 0.78, midY, 'enemy')

      // ── 战斗日志 ─────────────────────────────────
      this._ui.logText = this.add.text(W/2, bottomY - 60, '', {
        fontSize: '15px', color: '#ccc', fontFamily: 'sans-serif',
        wordWrap: { width: W - 60 }, align: 'center'
      }).setOrigin(0.5)

      // ── 操作按钮 ─────────────────────────────────
      this._buildActionButtons(W, H)
    }

    _buildCharPanel(x, y, role) {
      const isPlayer = role === 'player'
      const name  = isPlayer ? '你' : this._getEnemyName()
      const color = isPlayer ? 0x4488ff : 0xff4444
      const accentHex = isPlayer ? '#4af' : '#f44'

      // 角色占位图（矩形，接入真实素材时替换）
      const charRect = this.add.rectangle(x, y - 30, 100, 140, color, 0.25)
        .setStrokeStyle(2, color, 0.8)

      // 角色名字
      this.add.text(x, y - 115, name, {
        fontSize: '18px', color: '#fff', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5)

      // 角色轮廓（SVG 风格，纯代码绘制）
      this._drawCharSilhouette(x, y - 30, color, isPlayer)

      // HP 条背景
      const barW = 150
      const barY = y + 80
      this.add.rectangle(x, barY, barW, 14, 0x333344).setStrokeStyle(1, 0x555566)

      // HP 条
      const hpBar = this.add.rectangle(x - barW/2, barY, barW, 14, color).setOrigin(0, 0.5)

      // HP 文字
      const hp   = isPlayer ? this._state.playerHp  : this._state.enemyHp
      const hpMax= isPlayer ? this._state.playerHpMax: this._state.enemyHpMax
      const hpText = this.add.text(x, barY, `HP ${hp}/${hpMax}`, {
        fontSize: '12px', color: accentHex, fontFamily: 'monospace'
      }).setOrigin(0.5)

      if (isPlayer) {
        this._ui.playerHpBar  = hpBar
        this._ui.playerHpText = hpText
        this._ui.playerHpBarW = barW
        this._ui.playerRect   = charRect

        // MP 条
        const mpY = barY + 22
        this.add.rectangle(x, mpY, barW, 10, 0x223355).setStrokeStyle(1, 0x334466)
        const mpBar = this.add.rectangle(x - barW/2, mpY, barW, 10, 0x2288ff).setOrigin(0, 0.5)
        const mpText = this.add.text(x, mpY, `MP ${this._state.playerMp}/${this._state.playerMpMax}`, {
          fontSize: '11px', color: '#88aaff', fontFamily: 'monospace'
        }).setOrigin(0.5)
        this._ui.playerMpBar  = mpBar
        this._ui.playerMpText = mpText
        this._ui.playerMpBarW = barW
      } else {
        this._ui.enemyHpBar   = hpBar
        this._ui.enemyHpText  = hpText
        this._ui.enemyHpBarW  = barW
        this._ui.enemyRect    = charRect
      }
    }

    _drawCharSilhouette(x, y, color, isPlayer) {
      const g = this.add.graphics()
      const c = color

      // 头
      g.fillStyle(c, 0.5)
      g.fillCircle(x, y - 38, 22)
      // 身
      g.fillStyle(c, 0.35)
      g.fillRoundedRect(x - 20, y - 16, 40, 55, 8)
      // 腿
      g.fillStyle(c, 0.25)
      g.fillRoundedRect(x - 18, y + 36, 15, 28, 4)
      g.fillRoundedRect(x + 3,  y + 36, 15, 28, 4)

      if (!isPlayer) {
        // 敌人加上角/爪
        g.fillStyle(0xff6666, 0.6)
        g.fillTriangle(x - 10, y - 56, x - 4, y - 68, x + 2, y - 56)
        g.fillTriangle(x + 8,  y - 56, x + 14, y - 68, x + 20, y - 56)
      }
    }

    _buildActionButtons(W, H) {
      const btnY  = H - 70
      const btnW  = 110
      const btnH  = 46
      const gap   = 18
      const total = 4 * btnW + 3 * gap
      const startX = (W - total) / 2

      const actions = [
        { label: '⚔ 攻击', key: 'attack',  color: 0xcc2222 },
        { label: '🛡 防御', key: 'defend',  color: 0x2255cc },
        { label: '✨ 技能', key: 'skill',   color: 0x9922cc },
        { label: '🏃 逃跑', key: 'escape',  color: 0x446644 },
      ]

      this._ui.buttons = {}

      actions.forEach((action, i) => {
        const bx = startX + i * (btnW + gap) + btnW / 2

        const bg = this.add.rectangle(bx, btnY, btnW, btnH, action.color, 0.85)
          .setStrokeStyle(1.5, 0xffffff, 0.3)
          .setInteractive({ useHandCursor: true })

        const label = this.add.text(bx, btnY, action.label, {
          fontSize: '15px', color: '#fff', fontFamily: 'sans-serif'
        }).setOrigin(0.5)

        bg.on('pointerover',  () => bg.setAlpha(1))
        bg.on('pointerout',   () => bg.setAlpha(0.85))
        bg.on('pointerdown',  () => this._onPlayerAction(action.key))

        this._ui.buttons[action.key] = { bg, label }
      })

      this._disablePlayerActions()
    }

    // ─────────────────────────────────────────────
    // 战斗逻辑
    // ─────────────────────────────────────────────

    _enablePlayerActions() {
      if (this._state.turn !== 'player') return
      Object.values(this._ui.buttons).forEach(({ bg }) => bg.setInteractive())
    }

    _disablePlayerActions() {
      Object.values(this._ui.buttons).forEach(({ bg }) => bg.removeInteractive())
    }

    _onPlayerAction(action) {
      if (this._state.turn !== 'player') return
      this._disablePlayerActions()
      this._state.playerIsDefending = false

      switch (action) {
        case 'attack': {
          const dmg = Math.max(1, this._state.playerAtk - this._state.enemyDef + this._rand(-4, 6))
          this._state.enemyHp = Math.max(0, this._state.enemyHp - dmg)
          this._addLog(`你发动攻击，造成 ${dmg} 点伤害！`)
          this._flashRect(this._ui.enemyRect, 0xff4444)
          break
        }
        case 'defend': {
          this._state.playerIsDefending = true
          this._addLog('你进入防御姿态，本回合受伤减半。')
          this._flashRect(this._ui.playerRect, 0x4488ff)
          break
        }
        case 'skill': {
          if (this._state.playerMp < 20) {
            this._addLog('⚠️ MP 不足，无法使用技能！')
            this.time.delayedCall(800, () => this._enablePlayerActions())
            return
          }
          const dmg = Math.max(1, this._state.playerAtk * 1.8 - this._state.enemyDef + this._rand(-3, 5))
          this._state.enemyHp    = Math.max(0, this._state.enemyHp - Math.round(dmg))
          this._state.playerMp   = Math.max(0, this._state.playerMp - 20)
          this._addLog(`✨ 你释放技能，造成 ${Math.round(dmg)} 点伤害！`)
          this._flashRect(this._ui.enemyRect, 0xcc44ff)
          this._flashRect(this._ui.playerRect, 0x8844ff)
          break
        }
        case 'escape': {
          const chance = this._difficulty === 'hard' ? 0.3 : 0.6
          if (Math.random() < chance) {
            this._addLog('你成功逃脱了！')
            this.time.delayedCall(1000, () => this._endBattle('lose', { escaped: true }))
          } else {
            this._addLog('逃跑失败！')
            this.time.delayedCall(600, () => this._enemyTurn())
          }
          this._updateUI()
          return
        }
      }

      this._updateUI()

      // 检查敌人是否死亡
      if (this._state.enemyHp <= 0) {
        this.time.delayedCall(800, () => this._endBattle('win'))
        return
      }

      // 敌人回合
      this.time.delayedCall(900, () => this._enemyTurn())
    }

    _enemyTurn() {
      this._state.turn = 'enemy'

      // 敌人简单 AI：HP 低于 30% 时 30% 概率强力攻击，否则普通攻击
      const isEnraged = this._state.enemyHp / this._state.enemyHpMax < 0.3
      const isPower   = isEnraged && Math.random() < 0.35

      let dmg = isPower
        ? Math.max(1, this._state.enemyAtk * 1.5 - (this._state.playerIsDefending ? this._state.playerDef * 2 : this._state.playerDef) + this._rand(-3, 5))
        : Math.max(1, this._state.enemyAtk - (this._state.playerIsDefending ? this._state.playerDef * 2 : this._state.playerDef) + this._rand(-3, 5))

      dmg = Math.round(dmg)
      this._state.playerHp = Math.max(0, this._state.playerHp - dmg)

      const msg = isPower
        ? `💥 ${this._getEnemyName()}发动强力攻击，造成 ${dmg} 点伤害！`
        : `${this._getEnemyName()}攻击你，造成 ${dmg} 点伤害！`
      this._addLog(msg)
      this._flashRect(this._ui.playerRect, 0xff8844)

      this._updateUI()

      // 检查玩家是否死亡
      if (this._state.playerHp <= 0) {
        this.time.delayedCall(800, () => this._endBattle('lose'))
        return
      }

      // 回到玩家回合
      this._state.turn = 'player'
      this._state.round++
      this._showMessage(`回合 ${this._state.round}`, 0xaaaaff)
      // 每回合玩家恢复少量 MP
      this._state.playerMp = Math.min(this._state.playerMpMax, this._state.playerMp + 5)

      this.time.delayedCall(600, () => this._enablePlayerActions())
    }

    _endBattle(outcome, extra = {}) {
      this._state.turn = 'result'
      this._disablePlayerActions()

      const isWin = outcome === 'win'
      const msg   = isWin ? '🏆 胜利！' : (extra.escaped ? '🏃 逃脱成功' : '💀 战败...')
      const color = isWin ? 0xffd700 : 0xff4444

      // 显示结果
      const W = this.scale.width, H = this.scale.height
      this.add.rectangle(W/2, H/2, W * 0.6, 160, 0x0a0a1a, 0.95)
        .setStrokeStyle(2, color, 0.8)

      this.add.text(W/2, H/2 - 30, msg, {
        fontSize: '36px', color: `#${color.toString(16).padStart(6, '0')}`,
        fontFamily: 'serif', stroke: '#000', strokeThickness: 4
      }).setOrigin(0.5)

      // 继续按钮
      const btn = this.add.rectangle(W/2, H/2 + 44, 160, 42, color, 0.9)
        .setInteractive({ useHandCursor: true })
      this.add.text(W/2, H/2 + 44, '继续故事', {
        fontSize: '17px', color: '#fff', fontFamily: 'sans-serif'
      }).setOrigin(0.5)

      btn.on('pointerdown', () => {
        this._onComplete({
          outcome,
          data: {
            round:      this._state.round,
            playerHp:   this._state.playerHp,
            reward:     isWin ? this._reward : 'none',
            escaped:    !!extra.escaped,
            difficulty: this._difficulty
          }
        })
      })
    }

    // ─────────────────────────────────────────────
    // UI 更新
    // ─────────────────────────────────────────────

    _updateUI() {
      const s = this._state

      // 玩家 HP 条
      const pRatio = Math.max(0, s.playerHp / s.playerHpMax)
      this._ui.playerHpBar.width = this._ui.playerHpBarW * pRatio
      this._ui.playerHpText.setText(`HP ${s.playerHp}/${s.playerHpMax}`)

      // 玩家 MP 条
      const mRatio = Math.max(0, s.playerMp / s.playerMpMax)
      this._ui.playerMpBar.width = this._ui.playerMpBarW * mRatio
      this._ui.playerMpText.setText(`MP ${s.playerMp}/${s.playerMpMax}`)

      // 敌人 HP 条
      const eRatio = Math.max(0, s.enemyHp / s.enemyHpMax)
      this._ui.enemyHpBar.width = this._ui.enemyHpBarW * eRatio
      this._ui.enemyHpText.setText(`HP ${s.enemyHp}/${s.enemyHpMax}`)
    }

    _addLog(text) {
      this._state.log.push(text)
      // 只显示最近 3 条
      const recent = this._state.log.slice(-3)
      this._ui.logText?.setText(recent.join('\n'))
    }

    _showMessage(text, color = 0xffffff) {
      const W = this.scale.width, H = this.scale.height
      const t = this.add.text(W/2, H/2, text, {
        fontSize: '28px',
        color: `#${color.toString(16).padStart(6, '0')}`,
        fontFamily: 'serif',
        stroke: '#000', strokeThickness: 4,
        alpha: 0
      }).setOrigin(0.5).setDepth(10)

      this.tweens.add({
        targets: t,
        alpha: { from: 0, to: 1 },
        y: { from: H/2 + 10, to: H/2 - 20 },
        duration: 400,
        ease: 'Power2',
        onComplete: () => {
          this.time.delayedCall(800, () => {
            this.tweens.add({ targets: t, alpha: 0, duration: 300, onComplete: () => t.destroy() })
          })
        }
      })
    }

    _flashRect(rect, color) {
      if (!rect) return
      const origFill = rect.fillColor
      rect.setFillStyle(color, 0.8)
      this.time.delayedCall(250, () => rect.setFillStyle(origFill, 0.25))
    }

    _drawGrid(W, H) {
      const g = this.add.graphics()
      g.lineStyle(1, 0x222244, 0.3)
      for (let x = 0; x < W; x += 40) { g.moveTo(x, 0); g.lineTo(x, H) }
      for (let y = 0; y < H; y += 40) { g.moveTo(0, y); g.lineTo(W, y) }
      g.strokePath()
    }

    // ─────────────────────────────────────────────
    // 辅助
    // ─────────────────────────────────────────────

    _getEnemyName() {
      const nameMap = {
        default:       '暗影怪',
        battle_forest: '森林守卫',
        battle_boss:   '最终BOSS',
      }
      return nameMap[this._enemyId] || nameMap[this._gameId] || '未知敌人'
    }

    _getBgColor() {
      const map = {
        battle_forest: 0x0d1f0d,
        battle_boss:   0x1a0a0a,
        default:       0x0a0a1a,
      }
      return map[this._gameId] || map.default
    }

    _rand(min, max) {
      return Math.floor(Math.random() * (max - min + 1)) + min
    }
  }
}
