/**
 * WorldScene.js
 * AI 开放世界 - 俯视角探索场景（Phaser 3）
 *
 * 架构：
 * - 纯代码绘制，无外部图片依赖
 * - 程序化地形生成（基于区域类型和主题色盘）
 * - WASD / 方向键 / 点击移动
 * - NPC 交互弹窗（对话面板）
 * - 事件系统（随机触发 / 地标交互）
 * - 区域过渡（出口检测 → 加载新区域）
 *
 * 调用方式（工厂函数）：
 *   const WorldSceneClass = createWorldScene(Phaser)
 *   const scene = new WorldSceneClass({ config, zoneData, playerState, onZoneChange, onEvent, onSave, onBattle })
 */

// ── 地形瓦片类型配置 ─────────────────────────────────────
const TILE_SIZE = 48

const TILE_COLORS = {
  grass:   0x2d5a27,
  ground:  0x6b4f2e,
  stone:   0x4a4a5a,
  water:   0x1a3a5c,
  sand:    0x8a7a4a,
  snow:    0xd0d8e0,
  lava:    0x8a2a00,
  dark:    0x1a1a2a,
  wood:    0x5a3a1a,
  cyber:   0x0a1a3a,
  path:    0x7a6a4a,
}

const TILE_ACCENT_COLORS = {
  grass:   0x3a7a30,
  ground:  0x8a6040,
  stone:   0x5a5a6a,
  water:   0x1e4a72,
  sand:    0xaa9a5a,
  snow:    0xe8eef5,
  lava:    0xaa3a00,
  dark:    0x252535,
  wood:    0x7a4a22,
  cyber:   0x0e2a4e,
  path:    0x9a8a5a,
}

const ZONE_TILE_MAP = {
  town:    { base: 'stone', accent: 'ground', wall: 'stone',  path: 'ground' },
  field:   { base: 'grass', accent: 'ground', wall: 'grass',  path: 'ground' },
  forest:  { base: 'grass', accent: 'grass',  wall: 'grass',  path: 'ground' },
  dungeon: { base: 'dark',  accent: 'stone',  wall: 'stone',  path: 'dark'   },
  cave:    { base: 'stone', accent: 'dark',   wall: 'stone',  path: 'dark'   },
  city:    { base: 'stone', accent: 'cyber',  wall: 'stone',  path: 'stone'  },
}

// ── 主题调色盘覆盖 ───────────────────────────────────────
const THEME_OVERRIDES = {
  cyberpunk: { base: 'cyber', accent: 'dark',  wall: 'dark',   path: 'stone' },
  wuxia:     { base: 'grass', accent: 'stone', wall: 'stone',  path: 'ground'},
  scifi:     { base: 'dark',  accent: 'cyber', wall: 'cyber',  path: 'dark'  },
}

export function createWorldScene(Phaser) {
  return class WorldScene extends Phaser.Scene {
    /**
     * @param {object} config
     * @param {object} config.worldConfig   - 世界配置（来自 WorldAgent.generateWorldConfig）
     * @param {object} config.zone          - 当前区域元数据
     * @param {object} config.zoneData      - LLM 生成的区域内容（npcs, events, landmarks, atmosphere）
     * @param {object} config.playerState   - 玩家状态
     * @param {function} config.onZoneChange  - (exitId, direction) => void
     * @param {function} config.onEvent       - (event, choice) => void
     * @param {function} config.onBattle      - (combatCtx) => void
     * @param {function} config.onSave        - (playerState) => void
     * @param {function} config.onOpenMenu    - () => void
     */
    constructor({ worldConfig, zone, zoneData, playerState,
                  onZoneChange, onEvent, onBattle, onSave, onOpenMenu }) {
      super({ key: 'WorldScene' })
      this._worldConfig  = worldConfig
      this._zone         = zone
      this._zoneData     = zoneData
      this._playerState  = { ...playerState }
      this._onZoneChange = onZoneChange || (() => {})
      this._onEvent      = onEvent      || (() => {})
      this._onBattle     = onBattle     || (() => {})
      this._onSave       = onSave       || (() => {})
      this._onOpenMenu   = onOpenMenu   || (() => {})

      // 内部状态：地图尺寸动态适配屏幕（确保地图铺满，无蓝色/黑色边框）
      // 使用 world-canvas-mount 实际尺寸（已扣除顶栏和叙事 HUD）
      const mountEl = typeof document !== 'undefined' ? document.getElementById('world-canvas-mount') : null
      const availW = mountEl?.clientWidth  || (typeof window !== 'undefined' ? window.innerWidth  : 1280)
      const availH = mountEl?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight - 92 : 868)
      this._mapW = Math.max(24, Math.ceil(availW / TILE_SIZE) + 2)   // 额外+2列确保铺满
      this._mapH = Math.max(20, Math.ceil(availH / TILE_SIZE) + 2)   // 额外+2行确保铺满
      this._tileMap    = null
      this._player     = null
      this._playerSpeed = 200
      this._cursors    = null
      this._wasd       = null
      this._npcs       = []
      this._landmarks  = []
      this._exits      = []
      this._dialogOpen = false
      this._eventOpen  = false
      this._uiLayer    = null
      this._minimap    = null
      this._ambientTimer = null
      this._walkFrame  = 0
      this._walkTimer  = 0
      this._isTransiting = false
      this._clickTarget  = null
      this._npcHitZones = []  // 用于追踪 NPC 交互区域位置

      // 粒子系统
      this._particles  = []
      this._weatherTimer = null

      // 出口冷却（防止地图边缘高频触发）
      this._exitCooldown = 0
    }

    // ─────────────────────────────────────────────
    // Phaser 生命周期
    // ─────────────────────────────────────────────

    create() {
      const W = this.scale.width
      const H = this.scale.height

      // 世界边界：地图像素尺寸至少等于 Phaser 画布，确保相机 bounds 不小于可视区
      const mapPxW = Math.max(this._mapW * TILE_SIZE, W)
      const mapPxH = Math.max(this._mapH * TILE_SIZE, H)
      this.physics.world.setBounds(0, 0, mapPxW, mapPxH)
      this.cameras.main.setBounds(0, 0, mapPxW, mapPxH)

      // ── 1. 绘制地图 ──────────────────────────────
      this._buildTileMap()
      this._drawMap()

      // ── 2. 绘制出口 ──────────────────────────────
      this._buildExits()

      // ── 3. 绘制地标 ──────────────────────────────
      this._buildLandmarks()

      // ── 4. 创建 NPC ──────────────────────────────
      this._buildNpcs()

      // ── 5. 创建玩家 ──────────────────────────────
      this._buildPlayer()

      // ── 6. 相机跟随 ──────────────────────────────
      this.cameras.main.startFollow(this._player.sprite, true, 0.08, 0.08)

      // ── 7. 输入 ──────────────────────────────────
      this._cursors = this.input.keyboard.createCursorKeys()
      this._wasd = this.input.keyboard.addKeys({
        up:    Phaser.Input.Keyboard.KeyCodes.W,
        down:  Phaser.Input.Keyboard.KeyCodes.S,
        left:  Phaser.Input.Keyboard.KeyCodes.A,
        right: Phaser.Input.Keyboard.KeyCodes.D,
        menu:  Phaser.Input.Keyboard.KeyCodes.ESCAPE,
        interact: Phaser.Input.Keyboard.KeyCodes.E,
      })

      // ── 8. HUD ────────────────────────────────────
      this._buildHud()

      // ── 9. 区域氛围文字（入场时显示）─────────────
      this._showAtmosphere()

      // ── 10. 随机事件定时器 ────────────────────────
      this._scheduleRandomEvent()

      // ── 11. 点击移动 ─────────────────────────────
      this.input.on('pointerdown', (ptr) => this._onPointerDown(ptr))

      // ── 12. 相机淡入 ─────────────────────────────
      this.cameras.main.fadeIn(500, 0, 0, 0)

      // ── 13. 区域氛围天气粒子 ─────────────────────
      this._addWeatherEffects()
    }

    update(time, delta) {
      if (this._dialogOpen || this._eventOpen || this._isTransiting) return

      // 玩家移动
      this._handlePlayerMovement(delta)

      // 出口冷却倒计时
      if (this._exitCooldown > 0) {
        this._exitCooldown -= delta
      } else {
        // 碰撞检测（出口）
        this._checkExits()
      }

      // NPC 接近检测
      this._checkNpcProximity()

      // E 键交互
      this._checkKeyInteract()

      // 走路动画
      this._updateWalkAnim(delta)

      // 小地图玩家点更新
      this.updateMinimapPlayer()

      // HUD 动态更新（HP 条）
      this._updateHudHp()
    }

    // ─────────────────────────────────────────────
    // 地图构建
    // ─────────────────────────────────────────────

    _buildTileMap() {
      const palette = this._getZonePalette()
      const map = []

      // 用噪声式伪随机生成地形（基于 zone.id 的 seed）
      const seed = this._hashStr(this._zone.id)
      const rand = this._seededRand(seed)

      for (let y = 0; y < this._mapH; y++) {
        map[y] = []
        for (let x = 0; x < this._mapW; x++) {
          // 边缘是墙
          if (x === 0 || x === this._mapW - 1 || y === 0 || y === this._mapH - 1) {
            map[y][x] = 'wall'
            continue
          }

          const r = rand()
          // 根据区域类型生成地形比例
          if (this._zone.type === 'dungeon' || this._zone.type === 'cave') {
            map[y][x] = r < 0.12 ? 'wall' : r < 0.3 ? palette.accent : palette.base
          } else if (this._zone.type === 'forest') {
            map[y][x] = r < 0.18 ? 'wall' : r < 0.4 ? palette.accent : palette.base
          } else if (this._zone.type === 'town' || this._zone.type === 'city') {
            map[y][x] = r < 0.05 ? 'wall' : palette.base
          } else {
            map[y][x] = r < 0.08 ? 'wall' : r < 0.2 ? palette.accent : palette.base
          }
        }
      }

      // 确保中央道路通畅（从入口到出口的连通路径）
      this._carvePath(map, rand)

      this._tileMap = map
    }

    _carvePath(map, rand) {
      // 从地图中心向外挖出 L 形通路
      const cx = Math.floor(this._mapW / 2)
      const cy = Math.floor(this._mapH / 2)

      for (let x = 1; x < this._mapW - 1; x++) {
        map[cy][x] = 'path'
        if (rand() < 0.4) map[cy - 1][x] = 'path'
        if (rand() < 0.4) map[cy + 1][x] = 'path'
      }
      for (let y = 1; y < this._mapH - 1; y++) {
        map[y][cx] = 'path'
        if (rand() < 0.3) map[y][cx - 1] = 'path'
        if (rand() < 0.3) map[y][cx + 1] = 'path'
      }
    }

    _drawMap() {
      const palette  = this._getZonePalette()
      const g        = this.add.graphics()
      const gWall    = this.add.graphics()
      const gDetail  = this.add.graphics()

      for (let y = 0; y < this._mapH; y++) {
        for (let x = 0; x < this._mapW; x++) {
          const tile   = this._tileMap[y][x]
          const px     = x * TILE_SIZE
          const py     = y * TILE_SIZE
          const isWall = tile === 'wall'

          // 基础颜色
          const baseColor = TILE_COLORS[tile] ?? TILE_COLORS[palette.base] ?? 0x3a5a3a
          const accentColor = TILE_ACCENT_COLORS[tile] ?? TILE_ACCENT_COLORS[palette.base] ?? 0x4a7a4a

          if (isWall) {
            // 墙体主色（深色）
            gWall.fillStyle(baseColor, 1)
            gWall.fillRect(px, py, TILE_SIZE, TILE_SIZE)

            // 墙体顶面（稍亮）
            gWall.fillStyle(accentColor, 0.6)
            gWall.fillRect(px, py, TILE_SIZE, 8)

            // 墙体右侧阴影
            gWall.fillStyle(0x000000, 0.3)
            gWall.fillRect(px + TILE_SIZE - 5, py + 8, 5, TILE_SIZE - 8)

            // 墙体底部阴影
            gWall.fillStyle(0x000000, 0.2)
            gWall.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4)

          } else {
            // 地面主色
            g.fillStyle(baseColor, 1)
            g.fillRect(px, py, TILE_SIZE, TILE_SIZE)

            // 地面变化（随机高亮块）
            const seed2 = (x * 31 + y * 17) & 0xffff
            const micro = (seed2 % 100) / 100
            if (micro < 0.15) {
              g.fillStyle(accentColor, 0.4)
              g.fillRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8)
            }

            // 地面细格线（微弱）
            g.lineStyle(0.3, 0x000000, 0.08)
            g.strokeRect(px, py, TILE_SIZE, TILE_SIZE)

            // 地面纹理细节（随机点）
            if (tile === 'grass' || tile === 'path') {
              if (micro > 0.85) {
                gDetail.fillStyle(0x000000, 0.07)
                const dotX = px + 6 + (seed2 % 30)
                const dotY = py + 6 + ((seed2 >> 4) % 30)
                gDetail.fillCircle(dotX, dotY, 2.5)
              }
            }
          }
        }
      }

      // 区域边框光晕
      const glowColor = this._hexToNum(this._zoneData?.ambientColor || '#334455')
      const gBorder = this.add.graphics()
      gBorder.lineStyle(3, glowColor, 0.5)
      gBorder.strokeRect(0, 0, this._mapW * TILE_SIZE, this._mapH * TILE_SIZE)

      // 内层边框（加强感）
      gBorder.lineStyle(1, glowColor, 0.2)
      gBorder.strokeRect(2, 2, this._mapW * TILE_SIZE - 4, this._mapH * TILE_SIZE - 4)

      // 添加环境粒子（漂浮光点）
      this._addAmbientParticles()
    }

    _addAmbientParticles() {
      const mapPxW = this._mapW * TILE_SIZE
      const mapPxH = this._mapH * TILE_SIZE
      const accentColor = this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff')

      const zoneType = this._zone.type
      const particleCount = (zoneType === 'dungeon' || zoneType === 'cave') ? 6 : 16

      for (let i = 0; i < particleCount; i++) {
        const x = Phaser.Math.Between(40, mapPxW - 40)
        const y = Phaser.Math.Between(40, mapPxH - 40)

        const tx = Math.floor(x / TILE_SIZE)
        const ty = Math.floor(y / TILE_SIZE)
        if (this._tileMap[ty]?.[tx] === 'wall') continue

        const radius = Phaser.Math.FloatBetween(1, 3.5)
        const alpha  = Phaser.Math.FloatBetween(0.15, 0.55)
        const dot = this.add.circle(x, y, radius, accentColor, alpha)
        dot.setDepth(3)

        this.tweens.add({
          targets: dot,
          alpha:   { from: 0.1, to: alpha * 1.3 },
          y:       { from: y, to: y - Phaser.Math.Between(20, 45) },
          duration: Phaser.Math.Between(2500, 5000),
          ease: 'Sine.easeInOut',
          yoyo: true,
          repeat: -1,
          delay: Phaser.Math.Between(0, 2500)
        })
      }
    }

    // ─────────────────────────────────────────────
    // 出口
    // ─────────────────────────────────────────────

    _buildExits() {
      const exits = this._zone.exits || []
      const mapPxW = this._mapW * TILE_SIZE
      const mapPxH = this._mapH * TILE_SIZE
      const accentColor = this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff')

      const POSITIONS = {
        north: { x: mapPxW / 2,    y: TILE_SIZE * 0.6,          dir: 'north' },
        south: { x: mapPxW / 2,    y: mapPxH - TILE_SIZE * 0.6, dir: 'south' },
        east:  { x: mapPxW - TILE_SIZE * 0.6, y: mapPxH / 2,    dir: 'east'  },
        west:  { x: TILE_SIZE * 0.6,          y: mapPxH / 2,     dir: 'west'  },
      }

      exits.forEach(exitStr => {
        // 格式: "north:forest_path" 或 "forest_path" (兼容)
        const [dir, targetId] = exitStr.includes(':')
          ? exitStr.split(':')
          : ['south', exitStr]

        const pos = POSITIONS[dir] || POSITIONS.south

        // 外圈（发光环）
        const gOuter = this.add.graphics().setDepth(4)
        gOuter.fillStyle(accentColor, 0.12)
        gOuter.fillCircle(pos.x, pos.y, 36)
        gOuter.lineStyle(2, accentColor, 0.5)
        gOuter.strokeCircle(pos.x, pos.y, 36)

        // 内圈（更亮）
        const gInner = this.add.graphics().setDepth(4)
        gInner.fillStyle(accentColor, 0.25)
        gInner.fillCircle(pos.x, pos.y, 22)
        gInner.lineStyle(1.5, accentColor, 0.9)
        gInner.strokeCircle(pos.x, pos.y, 22)

        // 方向箭头
        const arrows = { north: '↑', south: '↓', east: '→', west: '←' }
        const arrow  = arrows[dir] || '→'
        this.add.text(pos.x, pos.y - 10, arrow, {
          fontSize: '20px',
          color: `#${accentColor.toString(16).padStart(6, '0')}`,
          stroke: '#000', strokeThickness: 4,
          fontFamily: 'sans-serif'
        }).setOrigin(0.5).setDepth(5)

        // 目标区域名字
        const targetZone = (this._worldConfig.zones || []).find(z => z.id === targetId)
        const targetName = targetZone?.name || targetId
        this.add.text(pos.x, pos.y + 14, targetName, {
          fontSize: '10px', color: '#aaccff',
          fontFamily: 'sans-serif',
          stroke: '#000', strokeThickness: 2,
          alpha: 0.85
        }).setOrigin(0.5).setDepth(5)

        // 脉冲动画（两层同步）
        this.tweens.add({
          targets: [gOuter, gInner],
          alpha: { from: 0.6, to: 1.0 },
          scaleX: { from: 0.95, to: 1.05 },
          scaleY: { from: 0.95, to: 1.05 },
          duration: 1400,
          ease: 'Sine.easeInOut',
          yoyo: true,
          repeat: -1,
          delay: Phaser.Math.Between(0, 500)
        })

        this._exits.push({
          x: pos.x, y: pos.y, dir, targetId, radius: 32
        })
      })
    }

    // ─────────────────────────────────────────────
    // 地标
    // ─────────────────────────────────────────────

    _buildLandmarks() {
      const landmarks = this._zoneData?.landmarks || []
      const mapPxW = this._mapW * TILE_SIZE
      const mapPxH = this._mapH * TILE_SIZE

      landmarks.forEach(lm => {
        const px = Math.round((lm.x || 0.5) * mapPxW)
        const py = Math.round((lm.y || 0.5) * mapPxH)

        // 确保不在墙上
        const tx = Math.floor(px / TILE_SIZE)
        const ty = Math.floor(py / TILE_SIZE)
        if (this._tileMap[ty]?.[tx] === 'wall') return

        // 外光圈
        const gGlow = this.add.graphics().setDepth(4)
        gGlow.fillStyle(0xd4af37, 0.12)
        gGlow.fillCircle(px, py, 30)

        // 底座（六边形效果）
        const g = this.add.graphics().setDepth(5)
        g.fillStyle(0xd4af37, 0.95)
        g.fillRoundedRect(px - 18, py - 18, 36, 36, 8)
        g.lineStyle(2, 0xffffff, 0.6)
        g.strokeRoundedRect(px - 18, py - 18, 36, 36, 8)

        // 内部图标（★星形，用五边形模拟）
        g.fillStyle(0xffffff, 0.95)
        // 手动绘制五角星（Phaser Graphics 无 fillStar 原生API）
        const starR1 = 12, starR2 = 5, starN = 5
        const starPts = []
        for (let si = 0; si < starN * 2; si++) {
          const ang = (si * Math.PI / starN) - Math.PI / 2
          const r   = si % 2 === 0 ? starR1 : starR2
          starPts.push({ x: px + Math.cos(ang) * r, y: py + Math.sin(ang) * r })
        }
        g.fillPoints(starPts, true)

        // 阴影
        const gShadow = this.add.graphics().setDepth(4)
        gShadow.fillStyle(0x000000, 0.25)
        gShadow.fillEllipse(px, py + 22, 32, 10)

        // 地标名称标签（悬浮）
        const label = this.add.text(px, py + 28, lm.name || '地标', {
          fontSize: '11px', color: '#ffd700', fontFamily: 'sans-serif',
          stroke: '#000', strokeThickness: 3,
          backgroundColor: 'rgba(0,0,0,0.4)',
          padding: { x: 4, y: 2 }
        }).setOrigin(0.5).setDepth(6)

        // 悬浮动画（向上漂浮）
        this.tweens.add({
          targets: [g, label],
          y: `-=5`,
          duration: 2000,
          ease: 'Sine.easeInOut',
          yoyo: true,
          repeat: -1,
          delay: Phaser.Math.Between(0, 1000)
        })

        // 交互区域（不随动画移动，保持原位）
        const hitZone = this.add.circle(px, py, 34, 0xd4af37, 0)
          .setInteractive({ useHandCursor: true }).setDepth(6)

        hitZone.on('pointerover', () => {
          label.setStyle({ color: '#ffffaa' })
          gGlow.setAlpha(0.4)
        })
        hitZone.on('pointerout', () => {
          label.setStyle({ color: '#ffd700' })
          gGlow.setAlpha(1)
        })
        hitZone.on('pointerdown', () => {
          this._showLandmarkInfo(lm)
        })

        this._landmarks.push({ ...lm, px, py })
      })
    }

    // ─────────────────────────────────────────────
    // NPC 构建
    // ─────────────────────────────────────────────

    _buildNpcs() {
      const npcs = this._zoneData?.npcs || []
      const mapPxW = this._mapW * TILE_SIZE
      const mapPxH = this._mapH * TILE_SIZE
      const seed = this._hashStr(this._zone.id + '_npc')
      const rand = this._seededRand(seed)

      npcs.forEach((npc, i) => {
        // 随机分散位置（避开墙和中心路）
        let px, py, tx, ty
        let attempts = 0
        do {
          px = Math.round((0.2 + rand() * 0.6) * mapPxW)
          py = Math.round((0.2 + rand() * 0.6) * mapPxH)
          tx = Math.floor(px / TILE_SIZE)
          ty = Math.floor(py / TILE_SIZE)
          attempts++
        } while (this._tileMap[ty]?.[tx] === 'wall' && attempts < 20)

        // NPC 颜色方案
        const npcColors = {
          商人:    { body: 0x8b6914, hat: 0xc8950a },
          任务者:  { body: 0x1a5c8a, hat: 0x2a8aff },
          敌人:    { body: 0x8a1a1a, hat: 0xff2a2a },
          路人:    { body: 0x3a5a3a, hat: 0x5a8a5a },
          向导:    { body: 0x5a3a8a, hat: 0x9a6aff },
        }
        const colors = npcColors[npc.role] || npcColors['路人']

        // NPC 容器（便于整体移动）
        const container = this.add.container(px, py).setDepth(8)

        // 绘制 NPC 图形（相对于容器原点）
        const g = this.add.graphics()
        this._drawCharacter(g, 0, 0, colors.body, colors.hat)
        container.add(g)

        // NPC 名字（相对容器）
        const label = this.add.text(0, -34, npc.name, {
          fontSize: '11px', color: '#ffffff', fontFamily: 'sans-serif',
          stroke: '#000', strokeThickness: 3, alpha: 0.9
        }).setOrigin(0.5)
        container.add(label)

        // 角色气泡指示（角色类型图标）
        const roleIcons = { 商人: '🛒', 任务者: '❗', 敌人: '⚔', 路人: '💬', 向导: '🗺' }
        const icon = roleIcons[npc.role] || '💬'
        const iconText = this.add.text(16, -44, icon, { fontSize: '14px' }).setOrigin(0.5)
        container.add(iconText)

        // NPC 阴影
        const shadow = this.add.ellipse(0, 12, 24, 10, 0x000000, 0.3)
        container.addAt(shadow, 0)  // 阴影在最下层

        // NPC 对象（px/py 保持为普通属性，由游走动画 onUpdate 同步）
        const npcObj = {
          ...npc,
          container,    // Phaser 容器（用于移动）
          g,            // 图形对象
          label,
          baseX: px,    // 基础世界坐标 X
          baseY: py,    // 基础世界坐标 Y
          px,           // 当前实时坐标 X（由游走动画同步）
          py,           // 当前实时坐标 Y（由游走动画同步）
          dialogHistory: [],
          _hintShown: false,
          _hintText: null,
        }

        if (npc.role !== '敌人') {
          this._addNpcIdleAnim(npcObj, rand)
        }

        // 交互热区（使用 Phaser.Geom.Circle 物理检测）
        const hitZone = this.add.circle(px, py, 32, 0xffffff, 0)
          .setInteractive({ useHandCursor: true }).setDepth(9)

        hitZone.on('pointerover', () => {
          container.setAlpha(0.85)
          label.setStyle({ color: '#ffff88' })
        })
        hitZone.on('pointerout', () => {
          container.setAlpha(1)
          label.setStyle({ color: '#ffffff' })
        })
        hitZone.on('pointerdown', () => {
          if (this._dialogOpen) return
          const dist = Phaser.Math.Distance.Between(
            this._player.sprite.x, this._player.sprite.y,
            npcObj.px, npcObj.py
          )
          if (dist > 130) {
            this._showToast('走近一点再交谈…')
            return
          }
          this._openNpcDialog(npcObj)
        })

        // 存储 hitZone 以便在游走时同步位置
        npcObj._hitZone = hitZone

        this._npcs.push(npcObj)
        this._npcHitZones.push(hitZone)
      })
    }

    _drawCharacter(g, x, y, bodyColor, hatColor, facing = 'south', walkFrame = 0) {
      // 阴影层（在角色下面）
      g.fillStyle(0x000000, 0.25)
      g.fillEllipse(x, y + 14, 24, 10)

      // 腿部动画（根据 walking frame 和方向调整）
      const isWalking = walkFrame > 0
      const legOffset = isWalking ? [0, -2, 0, 2][walkFrame] : 0

      // 腿（在身体下面）
      g.fillStyle(bodyColor, 0.85)
      g.fillRoundedRect(x - 8 + legOffset, y + 10, 7, 15, 3)
      g.fillRoundedRect(x + 1 - legOffset,  y + 10, 7, 15, 3)

      // 腿部轮廓
      g.lineStyle(0.5, 0x000000, 0.25)
      g.strokeRoundedRect(x - 8 + legOffset, y + 10, 7, 15, 3)
      g.strokeRoundedRect(x + 1 - legOffset,  y + 10, 7, 15, 3)

      // 身体
      g.fillStyle(bodyColor, 1)
      g.fillRoundedRect(x - 9, y - 10, 18, 21, 5)

      // 身体高光
      g.fillStyle(0xffffff, 0.12)
      g.fillRoundedRect(x - 7, y - 8, 8, 8, 3)

      // 身体轮廓
      g.lineStyle(1, 0x000000, 0.3)
      g.strokeRoundedRect(x - 9, y - 10, 18, 21, 5)

      // 头部
      g.fillStyle(0xf5c5a0, 1)
      g.fillCircle(x, y - 21, 10)

      // 头部高光
      g.fillStyle(0xffffff, 0.2)
      g.fillCircle(x - 3, y - 24, 4)

      // 头部轮廓
      g.lineStyle(0.8, 0x000000, 0.25)
      g.strokeCircle(x, y - 21, 10)

      // 眼睛（根据方向调整位置）
      const eyeOffsets = {
        north: { left: { x: -3, y: -22 }, right: { x: 3, y: -22 }, visible: false },
        south: { left: { x: -3, y: -20 }, right: { x: 3, y: -20 }, visible: true },
        east:  { left: { x: 2, y: -21 }, right: { x: 5, y: -21 }, visible: true },
        west:  { left: { x: -5, y: -21 }, right: { x: -2, y: -21 }, visible: true }
      }
      const eyes = eyeOffsets[facing] || eyeOffsets.south
      if (eyes.visible) {
        g.fillStyle(0x222222, 1)
        g.fillCircle(x + eyes.left.x, y + eyes.left.y, 1.5)
        g.fillCircle(x + eyes.right.x, y + eyes.right.y, 1.5)
      }

      // 帽子/头发
      g.fillStyle(hatColor, 1)
      g.fillRoundedRect(x - 12, y - 33, 24, 10, 4)

      // 帽子高光
      g.fillStyle(0xffffff, 0.15)
      g.fillRoundedRect(x - 10, y - 32, 10, 4, 2)

      // 帽子轮廓
      g.lineStyle(0.8, 0x000000, 0.3)
      g.strokeRoundedRect(x - 12, y - 33, 24, 10, 4)
    }

    _addNpcIdleAnim(npc, rand) {
      // NPC 小范围随机游走
      const wanderRadius = 28
      const doWander = () => {
        if (!npc.container?.scene) return  // 防止场景销毁后继续运行

        const dx = (rand() - 0.5) * wanderRadius * 2
        const dy = (rand() - 0.5) * wanderRadius * 2

        const targetX = npc.baseX + dx
        const targetY = npc.baseY + dy

        // 检查目标是否在墙上
        const tx = Math.floor(targetX / TILE_SIZE)
        const ty = Math.floor(targetY / TILE_SIZE)
        if (this._tileMap[ty]?.[tx] === 'wall') {
          // 跳过本次游走，直接回到原位
          this.time.delayedCall(Phaser.Math.Between(500, 1500), doWander)
          return
        }

        const syncNpcPos = () => {
          npc.px = npc.container.x
          npc.py = npc.container.y
          if (npc._hitZone) npc._hitZone.setPosition(npc.px, npc.py)
        }

        this.tweens.add({
          targets: npc.container,
          x: targetX,
          y: targetY,
          duration: Phaser.Math.Between(1800, 3200),
          ease: 'Sine.easeInOut',
          onUpdate: syncNpcPos,
          onComplete: () => {
            syncNpcPos()
            // 回到基础位置
            this.tweens.add({
              targets: npc.container,
              x: npc.baseX,
              y: npc.baseY,
              duration: Phaser.Math.Between(1800, 2800),
              ease: 'Sine.easeInOut',
              delay: Phaser.Math.Between(600, 2000),
              onUpdate: syncNpcPos,
              onComplete: () => { syncNpcPos(); doWander() }
            })
          }
        })
      }

      // 错开启动时间，避免所有 NPC 同时开始游走
      this.time.delayedCall(Phaser.Math.Between(300, 1500), doWander)
    }

    // ─────────────────────────────────────────────
    // 玩家
    // ─────────────────────────────────────────────

    _buildPlayer() {
      const mapPxW = this._mapW * TILE_SIZE
      const mapPxH = this._mapH * TILE_SIZE

      // 默认玩家颜色（从世界主题衍生）
      const playerColor = this._hexToNum(this._worldConfig?.palette?.accent || '#4488ff')

      // 玩家图形容器
      const playerContainer = this.add.container(mapPxW / 2, mapPxH / 2).setDepth(12)

      const g = this.add.graphics()
      this._drawCharacter(g, 0, 0, playerColor, 0xffffff)
      playerContainer.add(g)

      // 玩家头顶光环（突出主角）
      const halo = this.add.circle(0, -38, 12, 0xffffff, 0)
        .setStrokeStyle(1.5, 0xffffff, 0.5)
      playerContainer.add(halo)

      // 玩家名字标签
      const nameTag = this.add.text(0, -52, this._playerState.name || '探险者', {
        fontSize: '12px', color: '#ffffff', fontFamily: 'sans-serif',
        stroke: '#0044aa', strokeThickness: 4
      }).setOrigin(0.5)
      playerContainer.add(nameTag)

      // 物理体（用不可见矩形作为碰撞体，跟随容器）
      const spriteGfx = this.add.rectangle(mapPxW / 2, mapPxH / 2, 14, 14, 0x000000, 0)
        .setDepth(12)
      this.physics.add.existing(spriteGfx)
      const sprite = spriteGfx
      sprite.body.setCollideWorldBounds(true)
      sprite.body.setSize(14, 14)
      sprite.body.setOffset(0, 0)

      this._player = {
        sprite,
        container: playerContainer,
        g,
        halo,
        nameTag,
        facing: 'south'
      }

      // 初始同步
      this._syncPlayerGraphics()

      // 玩家出场动画
      playerContainer.setAlpha(0)
      this.tweens.add({
        targets: playerContainer,
        alpha: 1,
        scaleX: { from: 0.5, to: 1 },
        scaleY: { from: 0.5, to: 1 },
        duration: 400,
        ease: 'Back.easeOut'
      })
    }

    _syncPlayerGraphics() {
      const { sprite, container } = this._player
      container.setPosition(sprite.x, sprite.y)
    }

    // ─────────────────────────────────────────────
    // 输入处理
    // ─────────────────────────────────────────────

    _handlePlayerMovement(delta) {
      const body  = this._player.sprite.body
      const speed = this._playerSpeed

      let vx = 0, vy = 0

      if (this._cursors.left.isDown  || this._wasd.left.isDown)  { vx = -speed; this._player.facing = 'west'  }
      if (this._cursors.right.isDown || this._wasd.right.isDown) { vx =  speed; this._player.facing = 'east'  }
      if (this._cursors.up.isDown    || this._wasd.up.isDown)    { vy = -speed; this._player.facing = 'north' }
      if (this._cursors.down.isDown  || this._wasd.down.isDown)  { vy =  speed; this._player.facing = 'south' }

      // 斜向归一化
      if (vx !== 0 && vy !== 0) { vx *= 0.707; vy *= 0.707 }

      // 墙体碰撞（手动检测瓦片）
      const nextX = this._player.sprite.x + vx * (delta / 1000)
      const nextY = this._player.sprite.y + vy * (delta / 1000)

      if (!this._isTileWall(nextX, this._player.sprite.y)) body.setVelocityX(vx)
      else body.setVelocityX(0)

      if (!this._isTileWall(this._player.sprite.x, nextY)) body.setVelocityY(vy)
      else body.setVelocityY(0)

      // 目标点移动（按键时清除点击目标）
      if (this._clickTarget && (vx !== 0 || vy !== 0)) {
        this._clickTarget = null
      }

      if (this._clickTarget) {
        const dx   = this._clickTarget.x - this._player.sprite.x
        const dy   = this._clickTarget.y - this._player.sprite.y
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist < 10) {
          this._clickTarget = null
          body.setVelocity(0, 0)
        } else {
          const norm = dist > 0 ? 1 / dist : 0
          body.setVelocity(dx * norm * speed, dy * norm * speed)
        }
      }

      this._syncPlayerGraphics()
    }

    _onPointerDown(ptr) {
      if (this._dialogOpen || this._eventOpen || this._dialogCloseCooldown) return

      // 世界坐标
      const worldX = ptr.worldX
      const worldY = ptr.worldY

      // 检查是否点击了墙
      if (this._isTileWall(worldX, worldY)) return

      this._clickTarget = { x: worldX, y: worldY }

      // 点击涟漪效果
      const ripple = this.add.circle(worldX, worldY, 6, 0xffffff, 0.5).setDepth(50)
      this.tweens.add({
        targets: ripple,
        scaleX: 3, scaleY: 3,
        alpha: 0,
        duration: 400,
        ease: 'Power2',
        onComplete: () => ripple.destroy()
      })
    }

    _isTileWall(wx, wy) {
      const tx = Math.floor(wx / TILE_SIZE)
      const ty = Math.floor(wy / TILE_SIZE)
      if (tx < 0 || tx >= this._mapW || ty < 0 || ty >= this._mapH) return true
      return this._tileMap[ty]?.[tx] === 'wall'
    }

    _updateWalkAnim(delta) {
      const body   = this._player.sprite.body
      const moving = Math.abs(body.velocity.x) > 5 || Math.abs(body.velocity.y) > 5

      if (moving) {
        this._walkTimer += delta
        if (this._walkTimer > 130) {
          this._walkTimer = 0
          this._walkFrame = (this._walkFrame + 1) % 4

          // 更自然的步态（上下+左右轻微摆动）
          const bobY = [0, -3, 0, -3][this._walkFrame]
          const bobX = [-1, 0, 1, 0][this._walkFrame]

          this._player.container.setPosition(
            this._player.sprite.x + bobX,
            this._player.sprite.y + bobY
          )
        }

        // 重绘角色以更新动画帧
        this._player.g.clear()
        this._drawCharacter(
          this._player.g, 0, 0,
          this._hexToNum(this._worldConfig?.palette?.accent || '#4488ff'),
          0xffffff,
          this._player.facing,
          this._walkFrame
        )
      } else {
        // 静止时重置为默认姿态
        if (this._walkFrame !== 0) {
          this._walkFrame = 0
          this._player.g.clear()
          this._drawCharacter(
            this._player.g, 0, 0,
            this._hexToNum(this._worldConfig?.palette?.accent || '#4488ff'),
            0xffffff,
            this._player.facing,
            0
          )
        }
      }
    }

    // ─────────────────────────────────────────────
    // E 键交互
    // ─────────────────────────────────────────────

    _checkKeyInteract() {
      if (!Phaser.Input.Keyboard.JustDown(this._wasd.interact)) return

      const px = this._player.sprite.x
      const py = this._player.sprite.y

      // 找最近的 NPC
      let nearest = null
      let nearestDist = 120

      for (const npc of this._npcs) {
        const dist = Phaser.Math.Distance.Between(px, py, npc.px, npc.py)
        if (dist < nearestDist) {
          nearestDist = dist
          nearest = npc
        }
      }

      if (nearest) {
        this._openNpcDialog(nearest)
      }
    }

    // ─────────────────────────────────────────────
    // 出口检测
    // ─────────────────────────────────────────────

    _checkExits() {
      const px = this._player.sprite.x
      const py = this._player.sprite.y

      for (const exit of this._exits) {
        const dist = Phaser.Math.Distance.Between(px, py, exit.x, exit.y)
        if (dist < exit.radius) {
          this._triggerZoneChange(exit)
          break
        }
      }
    }

    _triggerZoneChange(exit) {
      if (this._isTransiting) return
      this._isTransiting = true
      this._exitCooldown = 2000  // 2秒冷却

      // 过场效果
      this.cameras.main.flash(200, 255, 255, 255, false)
      this.cameras.main.fadeOut(600, 0, 0, 0)
      this.cameras.main.shake(300, 0.007)

      this.time.delayedCall(620, () => {
        this._onZoneChange(exit.targetId, exit.dir)
      })
    }

    // ─────────────────────────────────────────────
    // NPC 接近检测（显示交互提示）
    // ─────────────────────────────────────────────

    _checkNpcProximity() {
      const px = this._player.sprite.x
      const py = this._player.sprite.y

      for (const npc of this._npcs) {
        // 使用 getter 获取实时容器位置
        const dist = Phaser.Math.Distance.Between(px, py, npc.px, npc.py)
        const close = dist < 100

        if (close && !npc._hintShown) {
          npc._hintShown = true
          this._showHint(npc, '[E] 交谈')
        } else if (!close && npc._hintShown) {
          npc._hintShown = false
          this._hideHint(npc)
        }

        // 接近时更新提示文字位置（跟随 NPC 移动）
        if (close && npc._hintText) {
          npc._hintText.setPosition(npc.px, npc.py - 58)
        }
      }
    }

    _showHint(npc, text) {
      if (npc._hintText) npc._hintText.destroy()
      npc._hintText = this.add.text(npc.px, npc.py - 56, text, {
        fontSize: '11px', color: '#ffffaa', fontFamily: 'sans-serif',
        backgroundColor: 'rgba(0,0,0,0.75)',
        padding: { x: 7, y: 4 },
        stroke: '#886600', strokeThickness: 1
      }).setOrigin(0.5).setDepth(20)

      this.tweens.add({
        targets: npc._hintText,
        alpha: { from: 0, to: 1 },
        y: { from: npc.py - 48, to: npc.py - 56 },
        duration: 250
      })
    }

    _hideHint(npc) {
      if (npc._hintText) {
        this.tweens.add({
          targets: npc._hintText,
          alpha: 0,
          duration: 200,
          onComplete: () => { npc._hintText?.destroy(); npc._hintText = null }
        })
      }
    }

    // ─────────────────────────────────────────────
    // NPC 对话面板
    // ─────────────────────────────────────────────

    _openNpcDialog(npc) {
      this._dialogOpen = true
      this._player.sprite.body.setVelocity(0, 0)

      const W = this.scale.width
      const H = this.scale.height

      // 全屏遮罩（半透明）
      const mask = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.55)
        .setScrollFactor(0).setDepth(100)

      // 对话框（屏幕底部 42%）
      const panelH = Math.min(H * 0.44, 280)
      const panelW = Math.min(W * 0.9, 680)
      const panelY = H - panelH / 2 - 12

      const panel = this.add.rectangle(W / 2, panelY, panelW, panelH, 0x050510, 0.97)
        .setStrokeStyle(1.5, this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff'), 0.85)
        .setScrollFactor(0).setDepth(101)

      // 顶部发光条
      const topBar = this.add.rectangle(W / 2, panelY - panelH / 2 + 2, panelW, 3,
        this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff'), 0.6)
        .setScrollFactor(0).setDepth(102)

      // NPC 头像区
      const avatarX = W / 2 - panelW / 2 + 52
      const avatarY = panelY - panelH / 2 + 58

      const roleColors = {
        商人: 0x8b6914, 任务者: 0x1a5c8a, 敌人: 0x8a1a1a, 路人: 0x3a5a3a, 向导: 0x5a3a8a
      }
      const avatarColor = roleColors[npc.role] || 0x3a5a3a

      // 头像背景圆
      const avatarBg = this.add.circle(avatarX, avatarY, 34, avatarColor, 0.95)
        .setStrokeStyle(2, 0xffffff, 0.3)
        .setScrollFactor(0).setDepth(102)

      // 绘制 NPC 头像
      const avatarG = this.add.graphics().setScrollFactor(0).setDepth(103)
      this._drawCharacter(avatarG, avatarX, avatarY + 6, avatarColor, 0xffffff)

      // NPC 名字（保存引用以便销毁时清理）
      const npcNameText = this.add.text(avatarX, avatarY + 52, npc.name, {
        fontSize: '12px', color: '#aaccff', fontFamily: 'sans-serif',
        fontStyle: 'bold'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(102)

      // 角色标签（role 类型）
      const roleLabel = this.add.text(avatarX, avatarY + 67, `[${npc.role || '路人'}]`, {
        fontSize: '10px', color: 'rgba(150,180,255,0.6)', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(102)

      // 对话文字区域
      const dialogX  = W / 2 - panelW / 2 + 115
      const dialogW  = panelW - 135
      const dialogArea = this.add.text(dialogX, panelY - panelH * 0.2, '…', {
        fontSize: '14px', color: '#d8e8f8', fontFamily: 'serif',
        wordWrap: { width: dialogW - 20 }, lineSpacing: 7,
        alpha: 0.9
      }).setScrollFactor(0).setDepth(102)

      // 关闭按钮
      const closeBtn = this.add.text(W / 2 + panelW / 2 - 20, panelY - panelH / 2 + 18, '✕', {
        fontSize: '16px', color: '#666688', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(103)
        .setInteractive({ useHandCursor: true })

      closeBtn.on('pointerover', () => closeBtn.setColor('#aaaacc'))
      closeBtn.on('pointerout', () => closeBtn.setColor('#666688'))

      // 所有 UI 对象统一加入销毁列表（防止内存泄漏）
      const uiObjs = [mask, panel, topBar, avatarBg, avatarG, npcNameText, closeBtn, dialogArea, roleLabel]
      const choiceObjs = []

      const closeDialog = () => {
        this._dialogOpen = false
        // 设置短暂冷却，防止关闭对话框的 pointerdown 事件冒泡触发点击移动
        this._dialogCloseCooldown = true
        this.time.delayedCall(120, () => { this._dialogCloseCooldown = false })
        uiObjs.forEach(o => o.destroy())
        choiceObjs.forEach(o => o.destroy())
      }

      closeBtn.on('pointerdown', closeDialog)
      mask.on('pointerdown', (ptr) => {
        if (ptr.y < panelY - panelH / 2) closeDialog()
      })

      // ── 流式对话回调 ──────────────────────────────────────────
      // 协议：_streamStart → _streamDelta(多次) → _streamDone
      // ─────────────────────────────────────────────────────────

      // 光标闪烁对象（流式输出时显示）
      let cursorBlink = null
      let cursorVisible = true
      let cursorTimer = null

      const showCursor = () => {
        if (cursorBlink) cursorBlink.destroy()
        cursorBlink = this.add.text(0, 0, '▍', {
          fontSize: '14px', color: '#7ecfff', fontFamily: 'serif', alpha: 0.8
        }).setScrollFactor(0).setDepth(103)
        cursorTimer = this.time.addEvent({
          delay: 500, loop: true, callback: () => {
            cursorVisible = !cursorVisible
            if (cursorBlink?.active) cursorBlink.setAlpha(cursorVisible ? 0.8 : 0)
          }
        })
      }

      const hideCursor = () => {
        if (cursorTimer) { cursorTimer.remove(); cursorTimer = null }
        if (cursorBlink?.active) cursorBlink.destroy()
        cursorBlink = null
      }

      // 根据当前 dialogArea 文字位置更新光标位置
      const updateCursorPos = () => {
        if (!cursorBlink?.active) return
        // 估算末行位置
        const lineH   = 21   // 近似行高（14px + 7px lineSpacing）
        const text    = dialogArea.text
        const lines   = text.split('\n').length
        const cx      = dialogArea.x
        const cy      = dialogArea.y + (lines - 1) * lineH
        cursorBlink.setPosition(cx + dialogArea.width % (dialogW - 20), cy)
      }

      // 显示选项按钮的通用函数
      const showChoices = (choices) => {
        if (!this._dialogOpen) return
        const choiceStartY = panelY + panelH * 0.18

        choices.forEach((choice, i) => {
          const cy = choiceStartY + i * 42
          const typeColors = {
            quest:     0x1a3a6a,
            buy:       0x1a4a1a,
            info:      0x1a2a4a,
            bye:       0x2a2a2a,
            challenge: 0x6a1a1a,
          }
          const btnColor = typeColors[choice.type] || 0x1a2a4a

          const btn = this.add.rectangle(
            W / 2 - panelW / 2 + 115 + (panelW - 135) / 2, cy,
            panelW - 155, 36, btnColor, 0.92
          )
            .setStrokeStyle(1, 0x5566aa, 0.5)
            .setScrollFactor(0).setDepth(102)
            .setInteractive({ useHandCursor: true })

          const typeIcons = { quest: '❓', buy: '💰', info: '💬', bye: '👋', challenge: '⚔' }
          const icon = typeIcons[choice.type] || '▶'
          const btnText = this.add.text(
            W / 2 - panelW / 2 + 115 + (panelW - 135) / 2, cy,
            `${icon} ${choice.text}`, {
            fontSize: '13px', color: '#c8d8f0', fontFamily: 'sans-serif'
          }).setOrigin(0.5).setScrollFactor(0).setDepth(103)

          btn.on('pointerover', () => {
            btn.setFillStyle(0x2a3a8a, 0.98)
            btn.setStrokeStyle(1.5, 0x7a9aff, 0.8)
            btnText.setColor('#ffffff')
          })
          btn.on('pointerout', () => {
            btn.setFillStyle(btnColor, 0.92)
            btn.setStrokeStyle(1, 0x5566aa, 0.5)
            btnText.setColor('#c8d8f0')
          })
          btn.on('pointerdown', () => {
            if (choice.type === 'bye') {
              // 道别：触发 NPC 记忆保存，关闭对话框
              this._onEvent({ type: 'npc_choice', npc, choice, dialogHistory: npc.dialogHistory || [] }, null)
              closeDialogWithCursor()
              this.time.delayedCall(150, () => {
                this._showToast(`👋 ${npc.name} 向你挥手道别`)
              })
            } else {
              // ① 把玩家的选择写入对话历史
              if (!npc.dialogHistory) npc.dialogHistory = []
              npc.dialogHistory.push({ speaker: '玩家', text: choice.text, emotion: 'neutral' })

              // ② 通知后端记录（quest 类型会触发任务生成）
              this._onEvent({ type: 'npc_choice', npc, choice, dialogHistory: npc.dialogHistory }, null)

              // ③ 清除当前所有选项按钮（不关闭对话框）
              choiceObjs.forEach(o => o.destroy())
              choiceObjs.length = 0

              // ④ 对话区域显示玩家说的话 + 思考状态
              dialogArea.setText(`你：${choice.text}\n\n…`)
              hideCursor()
              showCursor()

              // ⑤ 在当前对话框内直接续接新一轮流式请求
              _rawStreamText = ''
              _lastStreamDisplay = ''
              this._onEvent({ type: 'npc_dialog', npc, dialogHistory: npc.dialogHistory }, (msg) => {
                if (!msg || !this._dialogOpen) return

                if (msg._streamStart) {
                  dialogArea.setText(`你：${choice.text}\n\n`)
                  _rawStreamText = ''
                  _lastStreamDisplay = ''
                  return
                }

                if (msg._streamDelta) {
                  _rawStreamText += msg.text
                  const displayText = this._extractDialogTextFromRaw(_rawStreamText)
                  if (displayText && displayText !== _lastStreamDisplay) {
                    _lastStreamDisplay = displayText
                    dialogArea.setText(`你：${choice.text}\n\n${displayText}`)
                    updateCursorPos()
                  }
                  return
                }

                if (msg._streamDone) {
                  hideCursor()
                  const result = msg.result
                  if (!result) { dialogArea.setText('（沉默）'); return }

                  const emotionPrefixes = {
                    happy: '（愉快）', angry: '（愤怒）', sad: '（忧伤）',
                    fear:  '（恐惧）', curious: '（好奇）', neutral: ''
                  }
                  const lines = result.lines || []
                  const fullText = lines.map(l => {
                    const pre = emotionPrefixes[l.emotion] || ''
                    return `${pre}${l.text}`
                  }).join('\n')

                  npc.dialogHistory.push(...lines)
                  dialogArea.setText(fullText)
                  this.time.delayedCall(300, () => showChoices(result.choices || []))
                  return
                }

                if (msg.lines) {
                  hideCursor()
                  const emotionPrefixes = {
                    happy: '（愉快）', angry: '（愤怒）', sad: '（忧伤）',
                    fear:  '（恐惧）', curious: '（好奇）', neutral: ''
                  }
                  const fullText = msg.lines.map(l => {
                    const pre = emotionPrefixes[l.emotion] || ''
                    return `${pre}${l.text}`
                  }).join('\n')
                  npc.dialogHistory.push(...msg.lines)
                  this._typewriterText(dialogArea, fullText, 22)
                  const typeDelay = Math.min(fullText.length * 22 + 200, 2800)
                  this.time.delayedCall(typeDelay, () => showChoices(msg.choices || []))
                }
              })
            }
          })

          choiceObjs.push(btn, btnText)
        })
      }

      // 关闭时也清理光标
      const origClose = closeDialog
      const closeDialogWithCursor = () => {
        hideCursor()
        origClose()
      }
      closeBtn.off('pointerdown')
      closeBtn.on('pointerdown', closeDialogWithCursor)
      mask.off('pointerdown')
      mask.on('pointerdown', (ptr) => {
        if (ptr.y < panelY - panelH / 2) closeDialogWithCursor()
      })

      // 流式累积的原始文本（用于最终格式化）
      let _rawStreamText = ''
      // 流式阶段已经显示的文本内容（用于结束时的无缝衔接）
      let _lastStreamDisplay = ''

      // 通知 WorldController 获取对话内容（流式）
      this._onEvent({ type: 'npc_dialog', npc, dialogHistory: npc.dialogHistory }, (msg) => {
        if (!msg) return

        // ── ① 流开始：清空对话区域，显示光标 ──────────────────
        if (msg._streamStart) {
          dialogArea.setText('')
          _rawStreamText = ''
          _lastStreamDisplay = ''
          showCursor()
          return
        }

        // ── ② 增量文本：实时提取对话内容显示 ──────────────────
        if (msg._streamDelta) {
          _rawStreamText += msg.text
          // 从已积累的原始 JSON 中实时提取 "text" 字段内容
          const displayText = this._extractDialogTextFromRaw(_rawStreamText)
          if (displayText && displayText !== _lastStreamDisplay) {
            _lastStreamDisplay = displayText
            dialogArea.setText(displayText)
            updateCursorPos()
          }
          return
        }

        // ── ③ 流结束：无缝切换为最终格式化内容 + 选项 ──────────
        if (msg._streamDone) {
          hideCursor()
          const result = msg.result
          if (!result) { dialogArea.setText('（沉默）'); return }

          const emotionPrefixes = {
            happy: '（愉快）', angry: '（愤怒）', sad: '（忧伤）',
            fear:  '（恐惧）', curious: '（好奇）', neutral: ''
          }
          const lines = result.lines || []
          const fullText = lines.map(l => {
            const pre = emotionPrefixes[l.emotion] || ''
            return `${pre}${l.text}`
          }).join('\n')

          npc.dialogHistory.push(...lines)

          // 若流式阶段已经显示了对话内容，直接无缝替换为带情绪前缀的最终版本
          // 不重新打字，避免文字"跳回清空再打"的割裂感
          if (_lastStreamDisplay && fullText) {
            dialogArea.setText(fullText)
            // 稍作停顿后立即显示选项
            this.time.delayedCall(300, () => showChoices(result.choices || []))
          } else {
            // 流式阶段没有成功提取到文本时，才使用打字机效果
            this._typewriterText(dialogArea, fullText || '（沉默）', 22)
            const typeDelay = Math.min((fullText || '').length * 22 + 200, 2800)
            this.time.delayedCall(typeDelay, () => showChoices(result.choices || []))
          }
          return
        }

        // ── 兼容旧版非流式返回（有 lines 字段） ──────────────
        if (msg.lines) {
          hideCursor()
          const emotionPrefixes = {
            happy: '（愉快）', angry: '（愤怒）', sad: '（忧伤）',
            fear:  '（恐惧）', curious: '（好奇）', neutral: ''
          }
          const fullText = msg.lines.map(l => {
            const pre = emotionPrefixes[l.emotion] || ''
            return `${pre}${l.text}`
          }).join('\n')
          npc.dialogHistory.push(...msg.lines)
          this._typewriterText(dialogArea, fullText, 22)
          const typeDelay = Math.min(fullText.length * 22 + 200, 2800)
          this.time.delayedCall(typeDelay, () => showChoices(msg.choices || []))
        }
      })

      // 入场动画
      [panel, avatarBg].forEach(o => {
        o.setAlpha(0)
        o.setY(o.y + 20)
        this.tweens.add({
          targets: o,
          alpha: 1,
          y: o.y - 20,
          duration: 280,
          ease: 'Power2.easeOut'
        })
      })
    }

    // ─────────────────────────────────────────────
    // 事件面板
    // ─────────────────────────────────────────────

    showEvent(event) {
      if (this._eventOpen) return
      this._eventOpen = true
      this._player.sprite.body.setVelocity(0, 0)

      const W = this.scale.width
      const H = this.scale.height
      const cx = W / 2   // 卡片中心 X
      const cy = H / 2   // 卡片中心 Y

      // ── 尺寸计算 ──────────────────────────────────────
      const cardW      = Math.min(520, W * 0.88)
      const choices    = event.choices || [{ text: '离开', type: 'flee' }]
      const choiceBtnH = 40
      const choiceGap  = 10
      const choicesH   = choices.length * (choiceBtnH + choiceGap) - choiceGap
      // 标题区 70px + 描述区最多 120px + 按钮区 + 60px 内边距
      const cardH      = Math.min(Math.max(260, 70 + 120 + choicesH + 60), H * 0.82)
      const cardTop    = cy - cardH / 2
      const cardLeft   = cx - cardW / 2

      // ── 全屏遮罩 ──────────────────────────────────────
      const mask = this.add.rectangle(cx, cy, W, H, 0x000000, 0)
        .setScrollFactor(0).setDepth(200).setInteractive()

      // ── 卡片背景 ──────────────────────────────────────
      const cardG = this.add.graphics().setScrollFactor(0).setDepth(201).setAlpha(0)
      cardG.fillStyle(0x080818, 0.98)
      cardG.fillRoundedRect(cardLeft, cardTop, cardW, cardH, 10)
      cardG.lineStyle(2, 0xd4af37, 0.9)
      cardG.strokeRoundedRect(cardLeft, cardTop, cardW, cardH, 10)
      // 顶部金条
      cardG.fillStyle(0xd4af37, 0.7)
      cardG.fillRoundedRect(cardLeft + 2, cardTop + 2, cardW - 4, 4, { tl: 8, tr: 8, bl: 0, br: 0 })

      // ── 事件标题 ──────────────────────────────────────
      const titleText = this.add.text(cx, cardTop + 32, `◆ ${event.title} ◆`, {
        fontSize: '17px', color: '#d4af37', fontFamily: 'serif',
        stroke: '#000', strokeThickness: 3, fontStyle: 'bold'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(202).setAlpha(0)

      // ── 分割线 ──────────────────────────────────────
      const divG = this.add.graphics().setScrollFactor(0).setDepth(202).setAlpha(0)
      divG.lineStyle(1, 0xd4af37, 0.35)
      divG.lineBetween(cx - cardW * 0.38, cardTop + 54, cx + cardW * 0.38, cardTop + 54)

      // ── 事件描述 ──────────────────────────────────────
      const descTopY = cardTop + 72
      const descText = this.add.text(cx, descTopY, event.desc, {
        fontSize: '14px', color: '#c8d8f0', fontFamily: 'serif',
        wordWrap: { width: cardW * 0.82 }, align: 'center', lineSpacing: 6
      }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(202).setAlpha(0)

      // ── 选项按钮（在描述文字下方，用固定 120px 描述区高度避免渲染前 height=0）──
      const descReservedH = 120
      const btnAreaTop    = descTopY + descReservedH + 12
      const btnW          = cardW * 0.76

      const allObjs = [mask, cardG, titleText, divG, descText]

      const uiCleanup = () => {
        allObjs.forEach(o => o.destroy())
        this._eventOpen = false
        this._dialogCloseCooldown = true
        this.time.delayedCall(120, () => { this._dialogCloseCooldown = false })
      }

      choices.forEach((choice, i) => {
        const btnCY = btnAreaTop + i * (choiceBtnH + choiceGap) + choiceBtnH / 2

        const typeColors = {
          combat:  0x5a1010, skill:   0x102040,
          explore: 0x103820, flee:    0x282828,
        }
        const btnColor = typeColors[choice.type] || 0x1a1a3a

        // 按钮背景（Graphics，用场景全局坐标）
        const btnG = this.add.graphics().setScrollFactor(0).setDepth(202).setAlpha(0)
        const drawBtn = (hovered) => {
          btnG.clear()
          btnG.fillStyle(hovered ? 0x2a3a6a : btnColor, hovered ? 1 : 0.92)
          btnG.fillRoundedRect(cx - btnW / 2, btnCY - choiceBtnH / 2, btnW, choiceBtnH, 6)
          btnG.lineStyle(hovered ? 2 : 1, hovered ? 0xd4af37 : 0x7788bb, hovered ? 0.8 : 0.5)
          btnG.strokeRoundedRect(cx - btnW / 2, btnCY - choiceBtnH / 2, btnW, choiceBtnH, 6)
        }
        drawBtn(false)

        // 热区（Rectangle，场景全局坐标，setInteractive 准确）
        const hitArea = this.add.rectangle(cx, btnCY, btnW, choiceBtnH, 0xffffff, 0)
          .setScrollFactor(0).setDepth(203).setInteractive({ useHandCursor: true })

        const typeIcons = { combat: '⚔', skill: '✨', explore: '🔍', flee: '🏃' }
        const icon = typeIcons[choice.type] || '▶'
        const btnLabel = this.add.text(cx, btnCY, `${icon} ${choice.text}`, {
          fontSize: '14px', color: '#e0e4f8', fontFamily: 'sans-serif'
        }).setOrigin(0.5).setScrollFactor(0).setDepth(204).setAlpha(0)

        hitArea.on('pointerover', () => { drawBtn(true);  btnLabel.setColor('#ffffff') })
        hitArea.on('pointerout',  () => { drawBtn(false); btnLabel.setColor('#e0e4f8') })
        hitArea.on('pointerdown', () => {
          uiCleanup()
          this._onEvent({ type: 'event_choice', event, choice }, null)
        })

        allObjs.push(btnG, hitArea, btnLabel)
      })

      // ── 淡入动画（alpha，无缩放，避免交互区域计算错位）──
      this.tweens.add({ targets: mask,    alpha: 0.72, duration: 220 })
      this.tweens.add({
        targets: [cardG, titleText, divG, descText, ...allObjs.slice(5)],
        alpha: 1, duration: 280, ease: 'Power2.easeOut', delay: 60
      })
    }

    // ─────────────────────────────────────────────
    // 地标信息面板
    // ─────────────────────────────────────────────

    _showLandmarkInfo(lm) {
      this._showToast(`⭐ ${lm.name}：${lm.desc}`)
    }

    // ─────────────────────────────────────────────
    // 任务追踪 HUD（右下角）
    // ─────────────────────────────────────────────

    _buildQuestHud(activeQuests = []) {
      const W = this.scale.width
      const H = this.scale.height

      // 先销毁旧的 HUD（updateQuestHud 时重建）
      if (this._questHudObjs) {
        this._questHudObjs.forEach(o => o?.destroy())
      }
      this._questHudObjs = []

      if (!activeQuests || activeQuests.length === 0) return

      // 最多显示 3 个任务
      const displayQuests = activeQuests.slice(0, 3)
      const lineH = 18
      const panelW = 200
      const panelH = 28 + displayQuests.length * (lineH + 4)
      const panelX = W - panelW / 2 - 12
      const panelY = H - panelH / 2 - 52  // 底部留出 52px（在操作提示之上）

      const accentNum = this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff')

      // 背景
      const bg = this.add.rectangle(panelX, panelY, panelW, panelH, 0x000000, 0.6)
        .setStrokeStyle(1, accentNum, 0.3)
        .setScrollFactor(0).setDepth(50)

      // 标题
      const title = this.add.text(
        panelX - panelW / 2 + 10,
        panelY - panelH / 2 + 8,
        '📜 任务追踪', {
          fontSize: '10px',
          color: `#${(accentNum).toString(16).padStart(6, '0')}`,
          fontFamily: 'sans-serif',
          fontStyle: 'bold'
        }
      ).setScrollFactor(0).setDepth(51)

      this._questHudObjs.push(bg, title)

      // 任务列表
      displayQuests.forEach((q, i) => {
        const qY = panelY - panelH / 2 + 26 + i * (lineH + 4)
        const stages = q.stages || []
        const progress = stages.length > 0
          ? `${Math.min(q.currentStage || 0, stages.length - 1) + 1}/${stages.length}`
          : ''

        const questLine = this.add.text(
          panelX - panelW / 2 + 10,
          qY,
          `◈ ${q.title}${progress ? ` [${progress}]` : ''}`, {
            fontSize: '10px',
            color: '#c8d8f0',
            fontFamily: 'sans-serif',
            wordWrap: { width: panelW - 20 }
          }
        ).setScrollFactor(0).setDepth(51)

        this._questHudObjs.push(questLine)
      })
    }

    updateQuestHud(activeQuests) {
      this._buildQuestHud(activeQuests || [])
    }

    // ─────────────────────────────────────────────
    // 任务接取确认面板
    // ─────────────────────────────────────────────

    showQuestOffer(quest, npc, onDecide) {
      if (this._dialogOpen || this._eventOpen) return
      this._eventOpen = true
      this._player.sprite.body.setVelocity(0, 0)

      const W = this.scale.width
      const H = this.scale.height
      const cx = W / 2
      const cy = H / 2

      const cardW = Math.min(480, W * 0.86)
      const cardH = Math.min(360, H * 0.72)
      const cardTop  = cy - cardH / 2
      const cardLeft = cx - cardW / 2

      // 遮罩
      const mask = this.add.rectangle(cx, cy, W, H, 0x000000, 0)
        .setScrollFactor(0).setDepth(200).setInteractive()

      // 卡片背景
      const cardG = this.add.graphics().setScrollFactor(0).setDepth(201).setAlpha(0)
      cardG.fillStyle(0x060c1a, 0.98)
      cardG.fillRoundedRect(cardLeft, cardTop, cardW, cardH, 10)
      cardG.lineStyle(2, 0xd4af37, 0.85)
      cardG.strokeRoundedRect(cardLeft, cardTop, cardW, cardH, 10)
      // 顶部金条
      cardG.fillStyle(0xd4af37, 0.6)
      cardG.fillRoundedRect(cardLeft + 2, cardTop + 2, cardW - 4, 4, { tl: 8, tr: 8, bl: 0, br: 0 })

      // 任务标题
      const questTitle = this.add.text(cx, cardTop + 32, `📜 ${quest.title}`, {
        fontSize: '18px', color: '#d4af37', fontFamily: 'serif',
        fontStyle: 'bold', stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5).setScrollFactor(0).setDepth(202).setAlpha(0)

      // 发布者
      const giverText = this.add.text(cx, cardTop + 56, `来自：${npc.name} [${npc.role || '路人'}]`, {
        fontSize: '11px', color: 'rgba(180,200,255,0.65)', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(202).setAlpha(0)

      // 分割线
      const divG = this.add.graphics().setScrollFactor(0).setDepth(202).setAlpha(0)
      divG.lineStyle(1, 0xd4af37, 0.25)
      divG.lineBetween(cx - cardW * 0.38, cardTop + 68, cx + cardW * 0.38, cardTop + 68)

      // 任务描述
      const descText = this.add.text(cx, cardTop + 84, quest.desc, {
        fontSize: '13px', color: '#c0d0e8', fontFamily: 'serif',
        wordWrap: { width: cardW * 0.82 }, align: 'center', lineSpacing: 6
      }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(202).setAlpha(0)

      // 目标
      const objText = this.add.text(cx, cardTop + 164, `▸ ${quest.objective}`, {
        fontSize: '12px', color: '#88c8ff', fontFamily: 'sans-serif',
        wordWrap: { width: cardW * 0.78 }, align: 'center'
      }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(202).setAlpha(0)

      // 道德提示（如果有）
      let moralText = null
      if (quest.moralNote) {
        moralText = this.add.text(cx, cardTop + 194, `⚠ ${quest.moralNote}`, {
          fontSize: '11px', color: '#cc9944', fontFamily: 'sans-serif', fontStyle: 'italic',
          wordWrap: { width: cardW * 0.78 }, align: 'center'
        }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(202).setAlpha(0)
      }

      // 奖励提示
      const reward = quest.reward || {}
      const rewardParts = []
      if (reward.gold)         rewardParts.push(`${reward.gold} 金`)
      if (reward.exp)          rewardParts.push(`${reward.exp} 经验`)
      if (reward.item)         rewardParts.push(reward.item)
      if (reward.specialNote)  rewardParts.push(reward.specialNote)
      const rewardStr = rewardParts.length > 0 ? rewardParts.join(' · ') : '仅此一次机会'

      const rewardText = this.add.text(cx, cardTop + cardH - 90, `奖励：${rewardStr}`, {
        fontSize: '11px', color: '#88dd88', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(202).setAlpha(0)

      // 接受 / 拒绝 按钮
      const btnW = cardW * 0.38
      const btnH = 40
      const btnY  = cardTop + cardH - 44

      // 接受按钮
      const acceptG = this.add.graphics().setScrollFactor(0).setDepth(202).setAlpha(0)
      const acceptHit = this.add.rectangle(cx - btnW / 2 - 8, btnY, btnW, btnH, 0xffffff, 0)
        .setScrollFactor(0).setDepth(203).setInteractive({ useHandCursor: true })
      const acceptText = this.add.text(cx - btnW / 2 - 8, btnY, '✓ 接受任务', {
        fontSize: '14px', color: '#88ff88', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(204).setAlpha(0)

      const drawAcceptBtn = (hovered) => {
        acceptG.clear()
        acceptG.fillStyle(hovered ? 0x0a3a1a : 0x061408, hovered ? 0.95 : 0.88)
        acceptG.fillRoundedRect(cx - btnW - 8, btnY - btnH / 2, btnW, btnH, 6)
        acceptG.lineStyle(hovered ? 2 : 1, hovered ? 0x44ff88 : 0x229944, hovered ? 0.9 : 0.5)
        acceptG.strokeRoundedRect(cx - btnW - 8, btnY - btnH / 2, btnW, btnH, 6)
      }
      drawAcceptBtn(false)

      // 拒绝按钮
      const refuseG = this.add.graphics().setScrollFactor(0).setDepth(202).setAlpha(0)
      const refuseHit = this.add.rectangle(cx + btnW / 2 + 8, btnY, btnW, btnH, 0xffffff, 0)
        .setScrollFactor(0).setDepth(203).setInteractive({ useHandCursor: true })
      const refuseText = this.add.text(cx + btnW / 2 + 8, btnY, '✕ 婉言谢绝', {
        fontSize: '14px', color: '#cc6666', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(204).setAlpha(0)

      const drawRefuseBtn = (hovered) => {
        refuseG.clear()
        refuseG.fillStyle(hovered ? 0x3a0a0a : 0x140606, hovered ? 0.95 : 0.88)
        refuseG.fillRoundedRect(cx + 8, btnY - btnH / 2, btnW, btnH, 6)
        refuseG.lineStyle(hovered ? 2 : 1, hovered ? 0xff5555 : 0x882222, hovered ? 0.9 : 0.5)
        refuseG.strokeRoundedRect(cx + 8, btnY - btnH / 2, btnW, btnH, 6)
      }
      drawRefuseBtn(false)

      const allObjs = [mask, cardG, questTitle, giverText, divG, descText, objText,
        rewardText, acceptG, acceptHit, acceptText, refuseG, refuseHit, refuseText]
      if (moralText) allObjs.push(moralText)

      const cleanup = () => {
        allObjs.forEach(o => o?.destroy())
        this._eventOpen = false
        this._dialogCloseCooldown = true
        this.time.delayedCall(120, () => { this._dialogCloseCooldown = false })
      }

      acceptHit.on('pointerover', () => { drawAcceptBtn(true);  acceptText.setColor('#aaffaa') })
      acceptHit.on('pointerout',  () => { drawAcceptBtn(false); acceptText.setColor('#88ff88') })
      acceptHit.on('pointerdown', () => {
        cleanup()
        onDecide && onDecide(true)
      })

      refuseHit.on('pointerover', () => { drawRefuseBtn(true);  refuseText.setColor('#ff9999') })
      refuseHit.on('pointerout',  () => { drawRefuseBtn(false); refuseText.setColor('#cc6666') })
      refuseHit.on('pointerdown', () => {
        cleanup()
        onDecide && onDecide(false)
      })

      // 淡入动画
      this.tweens.add({ targets: mask, alpha: 0.65, duration: 200 })
      this.tweens.add({
        targets: [cardG, questTitle, giverText, divG, descText, objText, rewardText,
          acceptG, acceptText, refuseG, refuseText, ...(moralText ? [moralText] : [])],
        alpha: 1, duration: 300, ease: 'Power2.easeOut', delay: 80
      })
    }

    // ─────────────────────────────────────────────
    // 任务接取通知动画
    // ─────────────────────────────────────────────

    showQuestAccepted(quest) {
      const W = this.scale.width
      const H = this.scale.height

      // 顶部滑入通知条
      const bannerBg = this.add.rectangle(W / 2, -36, W * 0.65, 44, 0x0a1e0a, 0.95)
        .setStrokeStyle(1.5, 0x44cc88, 0.8)
        .setScrollFactor(0).setDepth(300)

      const bannerText = this.add.text(W / 2, -36, `📜 新任务：${quest.title}`, {
        fontSize: '14px', color: '#88ffaa', fontFamily: 'serif', fontStyle: 'bold'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(301)

      const subText = this.add.text(W / 2, -36 + 16, quest.objective, {
        fontSize: '11px', color: 'rgba(136,220,170,0.7)', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(301)

      // 向下滑入
      const targetY = 36
      this.tweens.add({
        targets: [bannerBg, bannerText, subText],
        y: (target, key, value) => value + targetY + 36,
        duration: 380, ease: 'Power2.easeOut',
        onComplete: () => {
          // 停留后滑出
          this.time.delayedCall(3000, () => {
            this.tweens.add({
              targets: [bannerBg, bannerText, subText],
              y: (target, key, value) => value - targetY - 36,
              alpha: 0,
              duration: 350, ease: 'Power2.easeIn',
              onComplete: () => {
                bannerBg.destroy(); bannerText.destroy(); subText.destroy()
              }
            })
          })
        }
      })

      // 更新任务 HUD
      if (this._playerState) {
        this._buildQuestHud(this._playerState.activeQuests || [])
      }
    }

    // ─────────────────────────────────────────────
    // 任务完成通知动画
    // ─────────────────────────────────────────────

    showQuestCompleted(quest) {
      const W = this.scale.width
      const H = this.scale.height

      // 金色光芒
      const glow = this.add.rectangle(W / 2, H / 2, W, H, 0xd4af37, 0)
        .setScrollFactor(0).setDepth(290)
      this.tweens.add({
        targets: glow,
        alpha: { from: 0, to: 0.08 },
        duration: 200, yoyo: true, repeat: 1,
        onComplete: () => glow.destroy()
      })

      // 金色通知条
      const bannerBg = this.add.rectangle(W / 2, -36, W * 0.65, 52, 0x1a1200, 0.96)
        .setStrokeStyle(2, 0xd4af37, 0.9)
        .setScrollFactor(0).setDepth(300)

      const bannerText = this.add.text(W / 2, -36 - 8, `✦ 任务完成！`, {
        fontSize: '13px', color: '#d4af37', fontFamily: 'sans-serif', fontStyle: 'bold'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(301)

      const titleText = this.add.text(W / 2, -36 + 10, quest.title, {
        fontSize: '16px', color: '#f5e090', fontFamily: 'serif', fontStyle: 'bold'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(301)

      // 奖励显示
      const reward = quest.reward || {}
      const parts = []
      if (reward.gold) parts.push(`+${reward.gold}💰`)
      if (reward.exp)  parts.push(`+${reward.exp}经验`)
      if (reward.item) parts.push(reward.item)
      const rewardStr = parts.length > 0 ? parts.join('  ') : ''

      let rewardText = null
      if (rewardStr) {
        rewardText = this.add.text(W / 2, -36 + 26, rewardStr, {
          fontSize: '11px', color: '#88dd88', fontFamily: 'monospace'
        }).setOrigin(0.5).setScrollFactor(0).setDepth(301)
      }

      const targets = [bannerBg, bannerText, titleText, ...(rewardText ? [rewardText] : [])]
      const targetY = 40

      this.tweens.add({
        targets,
        y: (target, key, value) => value + targetY + 36,
        duration: 420, ease: 'Power2.easeOut',
        onComplete: () => {
          this.time.delayedCall(3500, () => {
            this.tweens.add({
              targets,
              y: (target, key, value) => value - targetY - 36,
              alpha: 0,
              duration: 380, ease: 'Power2.easeIn',
              onComplete: () => targets.forEach(t => t.destroy())
            })
          })
        }
      })
    }

    // ─────────────────────────────────────────────
    // HUD（抬头显示）
    // ─────────────────────────────────────────────

    _buildHud() {
      const W = this.scale.width
      const H = this.scale.height
      const ps = this._playerState
      const accentColor = this._worldConfig?.palette?.accent || '#7ecfff'
      const accentNum   = this._hexToNum(accentColor)

      // ── 左上：玩家状态面板 ─────────────────────
      const hudW = 168
      const hudH = 86
      const hudX = hudW / 2 + 10
      const hudY = hudH / 2 + 10

      // 面板背景
      const hudBg = this.add.rectangle(hudX, hudY, hudW, hudH, 0x000000, 0.6)
        .setScrollFactor(0).setDepth(50)
      hudBg.setStrokeStyle(1, accentNum, 0.4)

      // 左侧装饰竖条
      const hudAccent = this.add.rectangle(
        hudX - hudW / 2 + 3, hudY, 4, hudH - 4, accentNum, 0.7
      ).setScrollFactor(0).setDepth(51)

      // 名字 + 职业
      this.add.text(hudX - hudW / 2 + 14, hudY - hudH / 2 + 10,
        ps.name || '探险者', {
        fontSize: '13px', color: accentColor, fontFamily: 'sans-serif', fontStyle: 'bold'
      }).setScrollFactor(0).setDepth(51)

      this.add.text(hudX - hudW / 2 + 14, hudY - hudH / 2 + 26,
        `Lv.${ps.level || 1} · ${ps.class || '冒险者'}`, {
        fontSize: '10px', color: 'rgba(180,200,255,0.7)', fontFamily: 'sans-serif'
      }).setScrollFactor(0).setDepth(51)

      // HP 条背景
      const hpBgX = hudX - hudW / 2 + 14
      const hpBgY = hudY - hudH / 2 + 44
      const hpBarW = hudW - 28

      this.add.rectangle(hpBgX + hpBarW / 2, hpBgY + 5, hpBarW, 10, 0x331111)
        .setScrollFactor(0).setDepth(51)

      const hpRatio = Math.max(0, Math.min(1, ps.hp / ps.maxHp))
      this._hudHpBar = this.add.rectangle(
        hpBgX + (hpBarW * hpRatio) / 2, hpBgY + 5,
        hpBarW * hpRatio, 10,
        hpRatio > 0.5 ? 0x44bb44 : hpRatio > 0.25 ? 0xcc8822 : 0xcc2222
      ).setScrollFactor(0).setDepth(52)
      this._hudHpBarBgX   = hpBgX
      this._hudHpBarWidth = hpBarW
      this._hudHpBarY     = hpBgY + 5

      // HP 文字
      this._hudHpText = this.add.text(hpBgX, hpBgY + 18,
        `❤ ${ps.hp}/${ps.maxHp}`, {
        fontSize: '10px', color: '#ff8888', fontFamily: 'monospace'
      }).setScrollFactor(0).setDepth(52)

      // 金币
      this._hudGoldText = this.add.text(hpBgX + hpBarW - 10, hpBgY + 18,
        `💰 ${ps.gold || 0}`, {
        fontSize: '10px', color: '#ffcc66', fontFamily: 'monospace'
      }).setOrigin(1, 0).setScrollFactor(0).setDepth(52)

      // 区域名（左下）
      this.add.text(hudX - hudW / 2 + 14, hudY + hudH / 2 - 18,
        `📍 ${this._zone.name}`, {
        fontSize: '10px', color: 'rgba(160,195,255,0.75)', fontFamily: 'sans-serif'
      }).setScrollFactor(0).setDepth(51)

      // ── 右上：小地图 ──────────────────────────────
      this._buildMinimap()

      // ── 底部右侧：操作提示 ────────────────────────
      this.add.text(W - 12, H - 12,
        'WASD / 方向键移动 · 点击地图移动 · 靠近 NPC 交互', {
        fontSize: '10px',
        color: 'rgba(255,255,255,0.28)',
        fontFamily: 'sans-serif'
      }).setOrigin(1, 1).setScrollFactor(0).setDepth(50)

      // ── 任务追踪 HUD（右下角，操作提示上方）────────
      this._questHudObjs = []
      this._buildQuestHud(this._playerState?.activeQuests || [])
    }

    _updateHudHp() {
      if (!this._hudHpBar || !this._hudHpText) return
      const ps       = this._playerState
      const hpRatio  = Math.max(0, Math.min(1, ps.hp / ps.maxHp))
      const barW     = this._hudHpBarWidth * hpRatio

      this._hudHpBar.setSize(barW, 10)
      this._hudHpBar.setX(this._hudHpBarBgX + barW / 2)

      const hpColor = hpRatio > 0.5 ? 0x44bb44 : hpRatio > 0.25 ? 0xcc8822 : 0xcc2222
      this._hudHpBar.setFillStyle(hpColor)

      this._hudHpText.setText(`❤ ${ps.hp}/${ps.maxHp}`)
      if (this._hudGoldText) this._hudGoldText.setText(`💰 ${ps.gold || 0}`)
    }

    _buildMinimap() {
      const W   = this.scale.width
      const mmW = 100
      const mmH = 80
      const mmX = W - mmW / 2 - 10
      const mmY = mmH / 2 + 10

      // 小地图外框
      const mmBg = this.add.rectangle(mmX, mmY, mmW, mmH, 0x000000, 0.72)
        .setStrokeStyle(1, 0x4466aa, 0.7)
        .setScrollFactor(0).setDepth(50)

      // 小地图标题
      this.add.text(mmX, mmY - mmH / 2 - 12, '地图', {
        fontSize: '9px', color: 'rgba(150,180,255,0.5)', fontFamily: 'sans-serif'
      }).setOrigin(0.5).setScrollFactor(0).setDepth(51)

      // 绘制简化地形
      const mmG = this.add.graphics().setScrollFactor(0).setDepth(51)
      const scaleX = (mmW - 4) / this._mapW
      const scaleY = (mmH - 4) / this._mapH

      for (let y = 0; y < this._mapH; y++) {
        for (let x = 0; x < this._mapW; x++) {
          const tile = this._tileMap[y][x]
          let col
          if (tile === 'wall') col = 0x2a3a4a
          else if (tile === 'path') col = 0x4a5a3a
          else col = 0x1a3a22

          mmG.fillStyle(col, 0.9)
          mmG.fillRect(
            mmX - mmW / 2 + 2 + x * scaleX,
            mmY - mmH / 2 + 2 + y * scaleY,
            Math.max(1, scaleX - 0.5),
            Math.max(1, scaleY - 0.5)
          )
        }
      }

      // 出口点
      for (const exit of this._exits) {
        const accentColor = this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff')
        mmG.fillStyle(accentColor, 0.9)
        mmG.fillCircle(
          mmX - mmW / 2 + 2 + (exit.x / (this._mapW * TILE_SIZE)) * (mmW - 4),
          mmY - mmH / 2 + 2 + (exit.y / (this._mapH * TILE_SIZE)) * (mmH - 4),
          2.5
        )
      }

      // NPC 点（黄色）
      for (const npc of this._npcs) {
        mmG.fillStyle(0xffdd44, 1)
        mmG.fillCircle(
          mmX - mmW / 2 + 2 + (npc.px / (this._mapW * TILE_SIZE)) * (mmW - 4),
          mmY - mmH / 2 + 2 + (npc.py / (this._mapH * TILE_SIZE)) * (mmH - 4),
          1.8
        )
      }

      // 玩家点（动态，在 update 里更新）
      this._mmPlayerDot = this.add.circle(mmX, mmY, 3.5, 0x7ecfff, 1)
        .setScrollFactor(0).setDepth(52)

      // 玩家点外光晕
      this._mmPlayerGlow = this.add.circle(mmX, mmY, 6, 0x7ecfff, 0.3)
        .setScrollFactor(0).setDepth(52)

      // 存储小地图参数（供 update 使用）
      this._mmParams = { mmX, mmY, mmW, mmH }
    }

    // ─────────────────────────────────────────────
    // 随机事件系统
    // ─────────────────────────────────────────────

    _scheduleRandomEvent() {
      const events = (this._zoneData?.events || []).filter(e => e.trigger === 'random')
      if (events.length === 0) return

      const delay = Phaser.Math.Between(18000, 50000)  // 18-50秒触发
      this._ambientTimer = this.time.delayedCall(delay, () => {
        if (!this._dialogOpen && !this._eventOpen) {
          const evt = events[Phaser.Math.Between(0, events.length - 1)]
          this.showEvent(evt)
        }
        this._scheduleRandomEvent()
      })
    }

    // ─────────────────────────────────────────────
    // 区域氛围文字
    // ─────────────────────────────────────────────

    _showAtmosphere() {
      const W = this.scale.width
      const H = this.scale.height
      const text = this._zoneData?.atmosphere || this._zone.brief || ''
      if (!text) return

      // 背景遮罩
      const atmBg = this.add.rectangle(W / 2, H * 0.28, W * 0.7, 66, 0x000000, 0.55)
        .setScrollFactor(0).setDepth(80).setAlpha(0)
        .setStrokeStyle(1, this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff'), 0.2)

      const atm = this.add.text(W / 2, H * 0.28, text, {
        fontSize: '13px', color: '#c8d8f0', fontFamily: 'serif',
        wordWrap: { width: W * 0.62 }, align: 'center',
        stroke: '#000', strokeThickness: 2,
        lineSpacing: 5
      }).setOrigin(0.5).setScrollFactor(0).setDepth(81).setAlpha(0)

      this.tweens.add({
        targets: [atmBg, atm],
        alpha: { from: 0, to: 1 },
        y: { from: H * 0.3, to: H * 0.28 },
        duration: 800,
        ease: 'Power2',
        onComplete: () => {
          this.time.delayedCall(4000, () => {
            this.tweens.add({
              targets: [atmBg, atm],
              alpha: 0,
              duration: 1000,
              onComplete: () => { atmBg.destroy(); atm.destroy() }
            })
          })
        }
      })
    }

    // ─────────────────────────────────────────────
    // 工具函数
    // ─────────────────────────────────────────────

    _getZonePalette() {
      const theme = this._worldConfig?.theme?.toLowerCase() || 'fantasy'
      return THEME_OVERRIDES[theme] || ZONE_TILE_MAP[this._zone.type] || ZONE_TILE_MAP.field
    }

    _hexToNum(hex) {
      if (!hex) return 0x7ecfff
      return parseInt(hex.replace('#', ''), 16)
    }

    /**
     * 从流式 JSON 原始文本中实时提取可读对话内容
     * GLM 流式输出的是 JSON 字符串片段，例如：
     *   {"lines":[{"speaker":"老...","text":"欢迎来到...","emotion":"neutral"},{"speaker":"老...","text":"这里...
     * 本函数尝试逐步解析已积累的文本中 "text": "..." 字段，拼接为可读段落
     */
    _extractDialogTextFromRaw(raw) {
      if (!raw) return ''

      const parts = []
      // 匹配所有已完整出现的 "text":"..." 字段（包括转义字符）
      const textRegex = /"text"\s*:\s*"((?:[^"\\]|\\.)*)"/g
      let match
      while ((match = textRegex.exec(raw)) !== null) {
        // 反转义 JSON 字符串（处理 \n \t \" 等）
        try {
          const unescaped = JSON.parse(`"${match[1]}"`)
          if (unescaped.trim()) parts.push(unescaped)
        } catch {
          parts.push(match[1])
        }
      }

      if (parts.length > 0) return parts.join('\n')

      // 如果还没有完整的 "text" 字段，尝试显示正在生成的最后一行文字内容
      // 找到最后一个 "text": " 之后的内容（可能未闭合）
      const lastTextIdx = raw.lastIndexOf('"text"')
      if (lastTextIdx >= 0) {
        const afterKey = raw.slice(lastTextIdx + 6).trimStart()
        if (afterKey.startsWith(':')) {
          const afterColon = afterKey.slice(1).trimStart()
          if (afterColon.startsWith('"')) {
            // 提取引号内（未必闭合）的内容
            const inner = afterColon.slice(1)
            const endIdx = inner.indexOf('"')
            const partial = endIdx >= 0 ? inner.slice(0, endIdx) : inner
            if (partial.trim()) return partial + '…'
          }
        }
      }

      return ''
    }

    _hashStr(str) {
      let hash = 0
      for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i)
        hash = hash & hash
      }
      return Math.abs(hash)
    }

    _seededRand(seed) {
      let s = seed
      return function() {
        s = (s * 1664525 + 1013904223) & 0xffffffff
        return (s >>> 0) / 0xffffffff
      }
    }

    _typewriterText(textObj, fullText, charDelay = 25) {
      let i = 0
      const interval = this.time.addEvent({
        delay: charDelay,
        repeat: fullText.length - 1,
        callback: () => {
          i++
          textObj.setText(fullText.slice(0, i))
        }
      })
      return interval
    }

    _showToast(msg) {
      const W = this.scale.width
      const H = this.scale.height

      const toastBg = this.add.rectangle(W / 2, H * 0.12, 0, 0, 0x000000, 0.78)
        .setStrokeStyle(1, 0xaabbff, 0.3)
        .setScrollFactor(0).setDepth(999)
        .setAlpha(0)

      const toast = this.add.text(W / 2, H * 0.12, msg, {
        fontSize: '13px', color: '#ffffaa',
        fontFamily: 'sans-serif',
      }).setOrigin(0.5).setScrollFactor(0).setDepth(1000).setAlpha(0)

      // 调整背景大小适配文字
      toastBg.setSize(toast.width + 32, toast.height + 16)

      this.tweens.add({
        targets: [toastBg, toast],
        alpha: { from: 0, to: 1 },
        y: { from: H * 0.12 + 10, to: H * 0.12 },
        duration: 300,
        onComplete: () => {
          this.time.delayedCall(2200, () => {
            this.tweens.add({
              targets: [toastBg, toast],
              alpha: 0,
              duration: 450,
              onComplete: () => { toastBg.destroy(); toast.destroy() }
            })
          })
        }
      })
    }

    // HUD 玩家点更新（update 每帧调用）
    updateMinimapPlayer() {
      if (!this._mmPlayerDot || !this._mmParams) return
      const { mmX, mmY, mmW, mmH } = this._mmParams
      const px = this._player.sprite.x / (this._mapW * TILE_SIZE)
      const py = this._player.sprite.y / (this._mapH * TILE_SIZE)

      const dotX = mmX - mmW / 2 + 2 + px * (mmW - 4)
      const dotY = mmY - mmH / 2 + 2 + py * (mmH - 4)

      this._mmPlayerDot.setPosition(dotX, dotY)
      if (this._mmPlayerGlow) this._mmPlayerGlow.setPosition(dotX, dotY)
    }

    // ─────────────────────────────────────────────
    // 天气效果系统
    // ─────────────────────────────────────────────

    _addWeatherEffects() {
      const atmosphere = this._zoneData?.atmosphere?.toLowerCase() || ''
      const zoneType = this._zone.type
      const mapPxW = this._mapW * TILE_SIZE
      const mapPxH = this._mapH * TILE_SIZE
      const accentColor = this._hexToNum(this._worldConfig?.palette?.accent || '#7ecfff')

      // 根据区域类型和氛围选择天气效果
      const weatherType = this._determineWeatherType(atmosphere, zoneType)

      switch (weatherType) {
        case 'rain':
          this._createRainEffect(mapPxW, mapPxH, accentColor)
          break
        case 'snow':
          this._createSnowEffect(mapPxW, mapPxH)
          break
        case 'dust':
          this._createDustEffect(mapPxW, mapPxH, accentColor)
          break
        case 'fog':
          this._createFogEffect(mapPxW, mapPxH)
          break
        case 'embers':
          this._createEmberEffect(mapPxW, mapPxH)
          break
        case 'spores':
          this._createSporeEffect(mapPxW, mapPxH, accentColor)
          break
        default:
          // 默认：轻微的环境粒子（已在 _addAmbientParticles 中实现）
          break
      }
    }

    _determineWeatherType(atmosphere, zoneType) {
      // 根据氛围描述关键词判断
      if (atmosphere.includes('雨') || atmosphere.includes('rain') || atmosphere.includes('storm')) {
        return 'rain'
      }
      if (atmosphere.includes('雪') || atmosphere.includes('snow') || atmosphere.includes('frost')) {
        return 'snow'
      }
      if (atmosphere.includes('沙尘') || atmosphere.includes('dust') || atmosphere.includes('sand')) {
        return 'dust'
      }
      if (atmosphere.includes('雾') || atmosphere.includes('fog') || atmosphere.includes('mist')) {
        return 'fog'
      }
      if (atmosphere.includes('火山') || atmosphere.includes('lava') || zoneType === 'cave') {
        return 'embers'
      }
      if (atmosphere.includes('孢子') || atmosphere.includes('森林深处') || zoneType === 'forest') {
        return 'spores'
      }

      // 根据区域类型默认效果
      if (zoneType === 'dungeon') return 'fog'
      if (zoneType === 'cave') return 'embers'

      return null
    }

    _createRainEffect(mapW, mapH, color) {
      const raindrops = 35

      for (let i = 0; i < raindrops; i++) {
        const x = Phaser.Math.Between(0, mapW)
        const y = Phaser.Math.Between(-50, mapH)

        // 雨滴（细长线条）
        const drop = this.add.graphics().setDepth(2)
        drop.lineStyle(1.5, 0x6688cc, Phaser.Math.FloatBetween(0.25, 0.55))
        drop.lineBetween(0, 0, 0, Phaser.Math.Between(12, 22))
        drop.setPosition(x, y)

        // 下落动画
        const fallSpeed = Phaser.Math.Between(180, 320)
        const delay = Phaser.Math.Between(0, 3000)

        this.tweens.add({
          targets: drop,
          y: mapH + 50,
          duration: fallSpeed,
          delay: delay,
          repeat: -1,
          onRepeat: () => {
            drop.x = Phaser.Math.Between(0, mapW)
            drop.y = Phaser.Math.Between(-50, -10)
          }
        })

        this._particles.push(drop)
      }

      // 偶尔的闪电效果
      if (Phaser.Math.Between(1, 3) === 1) {
        this._weatherTimer = this.time.addEvent({
          delay: Phaser.Math.Between(12000, 30000),
          callback: () => {
            this._flashLightning()
          },
          loop: true
        })
      }
    }

    _flashLightning() {
      const flash = this.add.rectangle(
        this.scale.width / 2, this.scale.height / 2,
        this.scale.width, this.scale.height,
        0xffffff, 0.15
      ).setScrollFactor(0).setDepth(99)

      this.tweens.add({
        targets: flash,
        alpha: { from: 0.15, to: 0 },
        duration: 150,
        onComplete: () => flash.destroy()
      })
    }

    _createSnowEffect(mapW, mapH) {
      const snowflakes = 28

      for (let i = 0; i < snowflakes; i++) {
        const x = Phaser.Math.Between(0, mapW)
        const y = Phaser.Math.Between(-30, mapH)
        const size = Phaser.Math.FloatBetween(1.5, 4)

        const flake = this.add.circle(x, y, size, 0xffffff, Phaser.Math.FloatBetween(0.4, 0.85))
          .setDepth(2)

        // 飘落动画（左右摇摆）
        const fallDuration = Phaser.Math.Between(6000, 12000)
        const drift = Phaser.Math.FloatBetween(-80, 80)

        this.tweens.add({
          targets: flake,
          y: mapH + 30,
          x: x + drift,
          duration: fallDuration,
          delay: Phaser.Math.Between(0, 4000),
          repeat: -1,
          onRepeat: () => {
            flake.x = Phaser.Math.Between(0, mapW)
            flake.y = Phaser.Math.Between(-30, -5)
          }
        })

        // 额外的水平漂移动画
        this.tweens.add({
          targets: flake,
          x: `+=${Phaser.Math.Between(-25, 25)}`,
          duration: Phaser.Math.Between(1500, 3000),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        })

        this._particles.push(flake)
      }
    }

    _createDustEffect(mapW, mapH, color) {
      const dustCount = 20

      for (let i = 0; i < dustCount; i++) {
        const x = Phaser.Math.Between(0, mapW)
        const y = Phaser.Math.Between(0, mapH)
        const size = Phaser.Math.FloatBetween(1, 3)

        const dust = this.add.circle(x, y, size, 0xccaa77, Phaser.Math.FloatBetween(0.15, 0.4))
          .setDepth(2)

        // 水平漂移动画
        this.tweens.add({
          targets: dust,
          x: mapW + 50,
          duration: Phaser.Math.Between(8000, 18000),
          delay: Phaser.Math.Between(0, 5000),
          repeat: -1,
          onRepeat: () => {
            dust.x = -20
            dust.y = Phaser.Math.Between(0, mapH)
          }
        })

        // 垂直微小波动
        this.tweens.add({
          targets: dust,
          y: `+=${Phaser.Math.Between(-20, 20)}`,
          duration: Phaser.Math.Between(2000, 4000),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        })

        this._particles.push(dust)
      }
    }

    _createFogEffect(mapW, mapH) {
      const fogCount = 8

      for (let i = 0; i < fogCount; i++) {
        const x = Phaser.Math.Between(-100, mapW + 100)
        const y = Phaser.Math.Between(0, mapH)
        const width = Phaser.Math.Between(150, 350)
        const height = Phaser.Math.Between(60, 140)

        // 雾气（半透明椭圆）
        const fog = this.add.ellipse(x, y, width, height, 0xaabbcc, Phaser.Math.FloatBetween(0.08, 0.2))
          .setDepth(15)

        // 缓慢漂移
        this.tweens.add({
          targets: fog,
          x: mapW + 200,
          duration: Phaser.Math.Between(30000, 60000),
          delay: Phaser.Math.Between(0, 15000),
          repeat: -1,
          onRepeat: () => {
            fog.x = -200
            fog.y = Phaser.Math.Between(0, mapH)
          }
        })

        // 透明度变化
        this.tweens.add({
          targets: fog,
          alpha: { from: fog.alpha, to: fog.alpha * Phaser.Math.FloatBetween(0.5, 1.5) },
          duration: Phaser.Math.Between(5000, 10000),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        })

        this._particles.push(fog)
      }
    }

    _createEmberEffect(mapW, mapH) {
      const emberCount = 15

      for (let i = 0; i < emberCount; i++) {
        const x = Phaser.Math.Between(0, mapW)
        const y = mapH + Phaser.Math.Between(10, 100)
        const size = Phaser.Math.FloatBetween(1.5, 3.5)

        const ember = this.add.circle(x, y, size, 0xff6633, Phaser.Math.FloatBetween(0.5, 0.9))
          .setDepth(2)

        // 上升动画
        this.tweens.add({
          targets: ember,
          y: -30,
          x: `+=${Phaser.Math.Between(-40, 40)}`,
          duration: Phaser.Math.Between(5000, 10000),
          delay: Phaser.Math.Between(0, 3000),
          repeat: -1,
          onRepeat: () => {
            ember.x = Phaser.Math.Between(0, mapW)
            ember.y = mapH + Phaser.Math.Between(10, 50)
          }
        })

        // 闪烁效果
        this.tweens.add({
          targets: ember,
          alpha: { from: ember.alpha, to: ember.alpha * 0.3 },
          duration: Phaser.Math.Between(300, 800),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        })

        this._particles.push(ember)
      }
    }

    _createSporeEffect(mapW, mapH, color) {
      const sporeCount = 25

      for (let i = 0; i < sporeCount; i++) {
        const x = Phaser.Math.Between(0, mapW)
        const y = Phaser.Math.Between(0, mapH)
        const size = Phaser.Math.FloatBetween(1, 2.5)

        const spore = this.add.circle(x, y, size, 0x88cc88, Phaser.Math.FloatBetween(0.25, 0.55))
          .setDepth(2)

        // 漂浮动画
        this.tweens.add({
          targets: spore,
          y: `+=${Phaser.Math.Between(-60, -30)}`,
          x: `+=${Phaser.Math.Between(-20, 20)}`,
          duration: Phaser.Math.Between(4000, 8000),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
          delay: Phaser.Math.Between(0, 3000)
        })

        // 透明度脉动
        this.tweens.add({
          targets: spore,
          alpha: { from: 0.2, to: 0.6 },
          duration: Phaser.Math.Between(2000, 4000),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        })

        this._particles.push(spore)
      }
    }

    // 场景销毁时清理粒子
    shutdown() {
      this._particles.forEach(p => p.destroy())
      this._particles = []
      if (this._weatherTimer) this._weatherTimer.destroy()
      if (this._ambientTimer) this._ambientTimer.destroy()
    }
  }
}
