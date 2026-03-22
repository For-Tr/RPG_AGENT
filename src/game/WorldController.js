/**
 * WorldController.js
 * AI 开放世界游戏控制器
 *
 * 职责：
 * 1. 管理玩家状态（HP / 物品 / 等级 / 经验）
 * 2. 管理世界状态（已访问区域 / NPC 关系 / 全局标记）
 * 3. 协调 WorldScene ↔ WorldAgent ↔ Server API
 * 4. 处理区域切换（加载/缓存区域内容）
 * 5. 处理事件（NPC 对话 / 随机事件 / 战斗）
 * 6. 自动存档与读档
 *
 * 使用方式：
 *   const ctrl = new WorldController({ gameSlug, worldConfig, initialSave, apiKey, apiBase, onStatusChange })
 *   const phaserGame = await ctrl.launch(mountEl)   // 返回 Phaser.Game 实例
 *   await ctrl.destroy()
 */

import { createWorldScene } from './scenes/WorldScene.js'
import { GameLauncher } from './GameLauncher.js'

const API_BASE = import.meta.env.VITE_BASE?.replace(/\/$/, '') || ''

export class WorldController {
  /**
   * @param {object} options
   * @param {string}   options.gameSlug        - 游戏 slug（用于 API 请求）
   * @param {number}   options.gameId          - 数据库中的游戏 ID（用于区域缓存）
   * @param {object}   options.worldConfig     - 世界配置（由 WorldAgent.generateWorldConfig 生成）
   * @param {object}   options.initialSave     - 初始存档（null = 新游戏）
   * @param {string}   options.apiKey          - GLM API Key
   * @param {string}   options.token           - 用户 JWT Token（用于 API 认证）
   * @param {function} options.onStatusChange  - (msg) => void 状态提示回调
   * @param {function} options.onReturnToLobby - () => void 返回大厅回调
   * @param {object}   options.zoneCaches      - 服务端预加载的区域缓存 { zoneId: zoneData }
   */
  constructor({
    gameSlug, gameId, worldConfig, initialSave,
    apiKey, token,
    onStatusChange = () => {},
    onReturnToLobby = () => {},
    zoneCaches = {}
  }) {
    this._slug          = gameSlug
    this._gameId        = gameId
    this._worldConfig   = worldConfig
    this._apiKey        = apiKey
    this._token         = token
    this._onStatus      = onStatusChange
    this._onReturnLobby = onReturnToLobby

    // ── 玩家状态 ────────────────────────────────
    this._playerState = this._initPlayerState(initialSave, worldConfig)

    // ── 世界状态 ────────────────────────────────
    this._worldState = initialSave?.worldState
      ? (typeof initialSave.worldState === 'string'
          ? JSON.parse(initialSave.worldState)
          : initialSave.worldState)
      : { visitedZones: [], npcRelations: {}, flags: [] }

    // ── 事件日志 ────────────────────────────────
    this._eventLog = initialSave?.eventLog
      ? (typeof initialSave.eventLog === 'string'
          ? JSON.parse(initialSave.eventLog)
          : initialSave.eventLog)
      : []

    // ── 当前区域 ────────────────────────────────
    this._currentZoneId = initialSave?.currentZone || worldConfig.startZone || 'start'

    // ── 区域内容缓存（内存 + 服务端预热）──────────
    this._zoneCaches = { ...zoneCaches }

    // ── Phaser 实例 ──────────────────────────────
    this._phaserGame = null
    this._scene      = null

    // ── 存档节流（防止频繁写库）─────────────────
    this._saveTimer = null

    // ── 错误恢复 ──────────────────────────────────
    this._retryCount = 0
    this._maxRetries = 3
    this._lastValidZone = null
  }

  // ─────────────────────────────────────────────
  // 初始化玩家状态
  // ─────────────────────────────────────────────

  _initPlayerState(save, worldConfig) {
    const base = {
      name:             worldConfig.playerName || '探险者',
      class:            worldConfig.playerClass || '冒险者',
      level:            1,
      exp:              0,
      expToNext:        100,
      hp:               100,
      maxHp:            100,
      gold:             50,
      items:            [...(worldConfig.startItems || [])],
      visitedZones:     [],
      completedQuests:  [],
    }

    if (!save?.playerState) return base

    const saved = typeof save.playerState === 'string'
      ? JSON.parse(save.playerState)
      : save.playerState

    return { ...base, ...saved }
  }

  // ─────────────────────────────────────────────
  // 启动游戏（挂载 Phaser）
  // ─────────────────────────────────────────────

  async launch(overlayEl) {
    this._onStatus('⚔ 准备进入世界…')

    // 加载当前区域内容
    const zoneData = await this._loadZone(this._currentZoneId)

    const currentZoneMeta = this._getZoneMeta(this._currentZoneId)

    // 懒加载 Phaser
    const Phaser = await import('phaser').then(m => m.default)

    return new Promise((resolve) => {
      if (overlayEl) {
        overlayEl.style.display = 'flex'
        overlayEl.style.opacity = '0'
        requestAnimationFrame(() => {
          overlayEl.style.transition = 'opacity 0.3s ease'
          overlayEl.style.opacity = '1'
        })
      }

      const WorldSceneClass = createWorldScene(Phaser)

      const buildScene = (zoneId, zoneData, zoneMeta) => {
        // 标记已访问
        if (!this._worldState.visitedZones.includes(zoneId)) {
          this._worldState.visitedZones.push(zoneId)
          if (!this._playerState.visitedZones.includes(zoneId)) {
            this._playerState.visitedZones.push(zoneId)
          }
        }

        return new WorldSceneClass({
          worldConfig:  this._worldConfig,
          zone:         zoneMeta,
          zoneData:     zoneData,
          playerState:  this._playerState,

          // 区域切换
          onZoneChange: (targetId, dir) => this._handleZoneChange(targetId, dir),

          // 事件处理（NPC对话/随机事件/战斗）
          onEvent: (eventData, callback) => this._handleEvent(eventData, callback),

          // 战斗回调
          onBattle: (combatCtx) => this._handleBattle(combatCtx),

          // 存档
          onSave: () => this._triggerSave(),

          // 打开菜单
          onOpenMenu: () => this._showMenu(resolve),
        })
      }

      this._scene = buildScene(this._currentZoneId, zoneData, currentZoneMeta)

      // world-canvas-mount 高度 = 全屏 - 顶栏 44px，宽度全屏
      const canvasW = window.innerWidth
      const canvasH = window.innerHeight - 44
      // 背景色：优先用区域的 ambientColor，降级用 palette.bg，再降级用偏暖深色
      const bgColor = zoneData?.ambientColor
        || this._worldConfig.palette?.bg
        || '#0d0a07'

      this._phaserGame = new Phaser.Game({
        type:            Phaser.AUTO,
        width:           canvasW,
        height:          canvasH,
        backgroundColor: bgColor,
        parent:          'world-canvas-mount',
        scene:           [this._scene],
        scale: {
          mode:       Phaser.Scale.NONE,   // 不缩放，1:1 像素对应
          autoCenter: Phaser.Scale.NO_CENTER
        },
        physics: {
          default: 'arcade',
          arcade:  { gravity: { y: 0 }, debug: false }
        }
      })

      this._onStatus('')

      // 存档区域切换处理
      this._buildSceneCallback = buildScene
      this._phaserResolve      = resolve
      this._phaserPhaser       = Phaser
    })
  }

  // ─────────────────────────────────────────────
  // 区域切换
  // ─────────────────────────────────────────────

  async _handleZoneChange(targetZoneId, dir) {
    // 保存当前位置作为回退点
    this._lastValidZone = {
      zoneId: this._currentZoneId,
      dir,
      playerState: { ...this._playerState }
    }

    this._onStatus(`🚪 前往 ${targetZoneId}…`)
    this._currentZoneId = targetZoneId

    try {
      await this._performZoneTransition(targetZoneId)
      this._retryCount = 0  // 成功后重置重试计数
    } catch (e) {
      console.error('[WorldController] 区域切换失败:', e)
      this._handleZoneChangeError(e, targetZoneId)
    }
  }

  async _performZoneTransition(targetZoneId) {
    const zoneMeta = this._getZoneMeta(targetZoneId)

    // ── 显示区域切换加载动画 ──────────────────────
    this._showZoneTransitionOverlay(zoneMeta)

    const zoneData = await this._loadZone(targetZoneId)

    // 销毁旧场景，创建新场景
    if (this._phaserGame && this._phaserPhaser) {
      this._phaserGame.destroy(true)
      this._phaserGame = null
    }

    // 记录世界状态
    if (!this._worldState.visitedZones.includes(targetZoneId)) {
      this._worldState.visitedZones.push(targetZoneId)
    }
    this._addEventLog(`进入了 ${zoneMeta.name}`)

    // 触发自动存档
    this._triggerSave()

    // 短暂延迟确保清理完成
    await new Promise(resolve => setTimeout(resolve, 80))

    const Phaser = this._phaserPhaser
    this._scene = this._buildSceneCallback(targetZoneId, zoneData, zoneMeta)

    // world-canvas-mount 高度 = 全屏 - 顶栏 44px，宽度全屏
    const canvasW2 = window.innerWidth
    const canvasH2 = window.innerHeight - 44
    // 背景色：优先用区域的 ambientColor，降级用 palette.bg，再降级用偏暖深色
    const bgColor2 = zoneData?.ambientColor
      || this._worldConfig.palette?.bg
      || '#0d0a07'

    this._phaserGame = new Phaser.Game({
      type:            Phaser.AUTO,
      width:           canvasW2,
      height:          canvasH2,
      backgroundColor: bgColor2,
      parent:          'world-canvas-mount',
      scene:           [this._scene],
      scale: {
        mode:       Phaser.Scale.NONE,   // 不缩放，1:1 像素对应
        autoCenter: Phaser.Scale.NO_CENTER
      },
      physics: {
        default: 'arcade',
        arcade:  { gravity: { y: 0 }, debug: false }
      }
    })

    // 延迟隐藏加载动画（等待 Phaser 场景初始化渲染）
    setTimeout(() => this._hideZoneTransitionOverlay(), 650)

    this._onStatus('')
  }

  // ─────────────────────────────────────────────
  // 区域切换加载动画（DOM 层）
  // ─────────────────────────────────────────────

  _showZoneTransitionOverlay(zoneMeta) {
    // 移除旧的 overlay（防止重复）
    this._hideZoneTransitionOverlay()

    const overlay = document.createElement('div')
    overlay.id = 'zone-transition-overlay'

    const accentColor = this._worldConfig?.palette?.accent || '#7ecfff'
    const zoneName    = zoneMeta?.name || '未知区域'
    const zoneType    = zoneMeta?.type || 'field'

    // 根据区域类型选择图标
    const zoneIcons = {
      town:    '🏘',
      city:    '🏙',
      forest:  '🌲',
      dungeon: '🏚',
      cave:    '🕳',
      field:   '🌾',
    }
    const icon = zoneIcons[zoneType] || '🗺'

    // 加载提示文字（随机选一句）
    const loadingHints = [
      'AI 正在构建世界…',
      '生成区域内容…',
      '召唤 NPC 中…',
      '编织命运之线…',
      '探索未知领域…',
    ]
    const hint = loadingHints[Math.floor(Math.random() * loadingHints.length)]

    overlay.style.cssText = `
      position: absolute;
      inset: 0;
      z-index: 500;
      background: rgba(5, 5, 20, 0.96);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 18px;
      opacity: 0;
      transition: opacity 0.25s ease;
      pointer-events: all;
      font-family: serif, sans-serif;
    `

    overlay.innerHTML = `
      <div style="font-size: 52px; line-height: 1; animation: zone-icon-pulse 1.5s ease-in-out infinite;">${icon}</div>
      <div style="font-size: 22px; color: ${accentColor}; letter-spacing: 0.12em; text-shadow: 0 0 20px ${accentColor}88;">${zoneName}</div>
      <div style="font-size: 13px; color: rgba(180,200,255,0.5); letter-spacing: 0.06em;">${hint}</div>
      <div style="
        width: 180px; height: 3px;
        background: rgba(255,255,255,0.08);
        border-radius: 2px;
        overflow: hidden;
        margin-top: 8px;
      ">
        <div id="zone-loading-bar" style="
          height: 100%;
          width: 0%;
          background: linear-gradient(90deg, ${accentColor}44, ${accentColor}, ${accentColor}44);
          border-radius: 2px;
          transition: width 0.1s linear;
          box-shadow: 0 0 8px ${accentColor};
        "></div>
      </div>
      <style>
        @keyframes zone-icon-pulse {
          0%, 100% { transform: scale(1) translateY(0); opacity: 0.85; }
          50% { transform: scale(1.08) translateY(-4px); opacity: 1; }
        }
      </style>
    `

    // 挂载到 world-canvas-mount（在 topbar 下面）
    const mountEl = document.getElementById('world-canvas-mount')
    if (mountEl) {
      mountEl.appendChild(overlay)
    } else {
      document.getElementById('world-screen')?.appendChild(overlay)
    }

    // 淡入
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { overlay.style.opacity = '1' })
    })

    // 进度条动画
    let progress = 0
    this._transitionBarTimer = setInterval(() => {
      progress = Math.min(progress + Math.random() * 8 + 2, 88)
      const bar = document.getElementById('zone-loading-bar')
      if (bar) bar.style.width = progress + '%'
    }, 120)
  }

  _hideZoneTransitionOverlay() {
    if (this._transitionBarTimer) {
      clearInterval(this._transitionBarTimer)
      this._transitionBarTimer = null
    }

    const overlay = document.getElementById('zone-transition-overlay')
    if (!overlay) return

    // 进度条冲到 100%
    const bar = document.getElementById('zone-loading-bar')
    if (bar) bar.style.width = '100%'

    // 淡出后移除
    overlay.style.transition = 'opacity 0.35s ease'
    overlay.style.opacity = '0'
    setTimeout(() => overlay.remove(), 380)
  }

  async _handleZoneChangeError(error, failedZoneId) {
    this._retryCount++

    if (this._retryCount <= this._maxRetries) {
      this._onStatus(`⚠ 区域加载失败，正在重试 (${this._retryCount}/${this._maxRetries})…`)

      // 清除失败的缓存
      delete this._zoneCaches[failedZoneId]

      // 短暂等待后重试
      await new Promise(resolve => setTimeout(resolve, 1500))

      try {
        await this._performZoneTransition(failedZoneId)
        this._retryCount = 0
        return
      } catch (e) {
        return this._handleZoneChangeError(e, failedZoneId)
      }
    }

    // 重试耗尽，尝试回退
    if (this._lastValidZone && this._lastValidZone.zoneId !== failedZoneId) {
      this._onStatus('⚠ 无法到达目标区域，返回上一区域…')
      this._currentZoneId = this._lastValidZone.zoneId

      // 恢复玩家状态
      Object.assign(this._playerState, this._lastValidZone.playerState)

      await new Promise(resolve => setTimeout(resolve, 1000))

      try {
        await this._performZoneTransition(this._lastValidZone.zoneId)
        this._retryCount = 0
        return
      } catch (e) {
        console.error('[WorldController] 回退失败:', e)
      }
    }

    // 完全失败，显示错误并保留当前场景
    this._onStatus(`❌ 区域加载失败: ${error.message}`)
    this._showErrorToast(`无法进入 ${failedZoneId}，请稍后重试`)

    // 5秒后清除错误提示
    setTimeout(() => this._onStatus(''), 5000)
  }

  _showErrorToast(msg) {
    // 尝试在当前场景中显示 Toast
    if (this._scene?._showToast) {
      this._scene._showToast(msg)
    }
  }

  // ─────────────────────────────────────────────
  // 加载区域内容（内存缓存 → API 缓存 → LLM 生成）
  // ─────────────────────────────────────────────

  async _loadZone(zoneId) {
    // 1. 内存缓存
    if (this._zoneCaches[zoneId]) {
      return this._zoneCaches[zoneId]
    }

    // 2. 服务端缓存 / LLM 生成
    const zoneMeta = this._getZoneMeta(zoneId)

    this._onStatus(`🌍 AI 正在生成「${zoneMeta?.name || zoneId}」区域…`)

    // 超时处理
    const timeout = 300000  // 30秒超时
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout)

    try {
      const headers = { 'Content-Type': 'application/json' }
      if (this._token) headers['Authorization'] = `Bearer ${this._token}`

      const res = await fetch(`${API_BASE}/api/world/zone`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug:         this._slug,
          gameId:       this._gameId,
          zoneId,
          zone:         zoneMeta,
          worldConfig:  this._worldConfig,
          playerState:  this._playerState,
          eventLog:     this._eventLog.slice(-10),
          apiKey:       this._apiKey,
        }),
        signal: controller.signal
      })

      clearTimeout(timeoutId)

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || `HTTP ${res.status}`)
      }

      const zoneData = await res.json()

      // 验证返回数据结构
      if (!this._validateZoneData(zoneData)) {
        console.warn('[WorldController] 区域数据格式异常，使用降级内容')
        const fallback = this._fallbackZoneData(zoneMeta)
        this._zoneCaches[zoneId] = fallback
        return fallback
      }

      this._zoneCaches[zoneId] = zoneData
      return zoneData

    } catch (e) {
      clearTimeout(timeoutId)

      if (e.name === 'AbortError') {
        console.warn('[WorldController] 区域加载超时')
        throw new Error('区域加载超时，请检查网络连接')
      }

      console.warn('[WorldController] 区域加载失败，使用默认内容:', e.message)
      // 降级：使用基础内容
      const fallback = this._fallbackZoneData(zoneMeta)
      this._zoneCaches[zoneId] = fallback
      return fallback
    }
  }

  _validateZoneData(data) {
    if (!data || typeof data !== 'object') return false
    // 至少需要 atmosphere 字段
    if (!data.atmosphere) return false
    // npcs 和 events 应该是数组
    if (data.npcs && !Array.isArray(data.npcs)) return false
    if (data.events && !Array.isArray(data.events)) return false
    if (data.landmarks && !Array.isArray(data.landmarks)) return false
    return true
  }

  _fallbackZoneData(zoneMeta) {
    const zoneType = zoneMeta?.type || 'field'

    // 根据区域类型生成不同的降级内容
    const typeNpcs = {
      town: [
        { id: 'fallback_npc_1', name: '路人甲', role: '路人', greeting: '今天天气真不错。' },
        { id: 'fallback_npc_2', name: '商人', role: '商人', greeting: '需要买点什么吗？' }
      ],
      city: [
        { id: 'fallback_npc_1', name: '守卫', role: '路人', greeting: '注意安全。' },
        { id: 'fallback_npc_2', name: '旅人', role: '向导', greeting: '这里有很多故事。' }
      ],
      forest: [
        { id: 'fallback_npc_1', name: '樵夫', role: '路人', greeting: '森林深处危险。' }
      ],
      dungeon: [
        { id: 'fallback_npc_1', name: '探险者', role: '向导', greeting: '小心陷阱！' }
      ],
      default: []
    }

    const typeEvents = {
      dungeon: [
        {
          id: 'fallback_trap',
          trigger: 'random',
          title: '陷阱！',
          desc: '你踩到了隐藏的机关。',
          choices: [
            { text: '闪避！', type: 'skill' },
            { text: '硬抗', type: 'combat' }
          ]
        }
      ],
      forest: [
        {
          id: 'fallback_encounter',
          trigger: 'random',
          title: '野兽出没',
          desc: '草丛中传来沙沙声…',
          choices: [
            { text: '悄悄绕过', type: 'explore' },
            { text: '准备战斗', type: 'combat' }
          ]
        }
      ],
      default: [
        {
          id: 'fallback_event',
          trigger: 'random',
          title: '神秘遭遇',
          desc: '一阵风吹过，隐约听到远处的声响…',
          choices: [
            { text: '警惕地靠近', type: 'explore' },
            { text: '保持距离', type: 'flee' }
          ]
        }
      ]
    }

    return {
      atmosphere: `${zoneMeta?.name || '未知区域'}，空气中弥漫着${zoneType === 'dungeon' ? '阴冷的' : zoneType === 'forest' ? '清新的' : '神秘的'}气息。`,
      landmarks: zoneType === 'town' || zoneType === 'city'
        ? [{ id: 'fallback_landmark', name: '广场', desc: '城镇中心', x: 0.5, y: 0.5 }]
        : [],
      npcs: typeNpcs[zoneType] || typeNpcs.default,
      events: typeEvents[zoneType] || typeEvents.default,
      ambientColor: zoneType === 'dungeon' ? '#1a1a2a' : zoneType === 'forest' ? '#2a4a2a' : '#334455',
      dangerLevel: zoneType === 'dungeon' ? 3 : zoneType === 'forest' ? 2 : 1
    }
  }

  // ─────────────────────────────────────────────
  // 事件处理
  // ─────────────────────────────────────────────

  async _handleEvent(eventData, callback) {
    const { type } = eventData

    if (type === 'npc_dialog') {
      // NPC 对话：请求 LLM 生成回应
      await this._handleNpcDialog(eventData, callback)

    } else if (type === 'npc_choice') {
      // 玩家选择了 NPC 对话选项
      await this._handleNpcChoice(eventData)

    } else if (type === 'event_choice') {
      // 玩家选择了随机事件选项
      await this._handleEventChoice(eventData)
    }
  }

  async _handleNpcDialog(eventData, callback) {
    const { npc, dialogHistory } = eventData

    try {
      const headers = { 'Content-Type': 'application/json' }
      if (this._token) headers['Authorization'] = `Bearer ${this._token}`

      const res = await fetch(`${API_BASE}/api/world/npc-dialog-stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug:          this._slug,
          worldConfig:   this._worldConfig,
          npc,
          playerState:   this._playerState,
          dialogHistory: dialogHistory || [],
          apiKey:        this._apiKey,
        })
      })

      if (!res.ok) throw new Error('对话生成失败')

      // ── SSE 流式读取 ──────────────────────────────────────
      const reader  = res.body.getReader()
      const decoder = new TextDecoder()
      let   sseBuffer = ''
      let   streamDeltaText = ''  // 累积原始文本，实时推给 UI

      // 通知 Scene 开始流式模式（传入特殊标记）
      callback && callback({ _streamStart: true, npc })

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        sseBuffer += decoder.decode(value, { stream: true })
        const lines = sseBuffer.split('\n')
        sseBuffer = lines.pop()  // 保留不完整的最后一行

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed || !trimmed.startsWith('data:')) continue
          const dataStr = trimmed.slice(5).trim()
          if (dataStr === '[DONE]') continue

          try {
            const msg = JSON.parse(dataStr)

            if (msg.type === 'delta') {
              // 增量文本：实时推给 UI 打字
              streamDeltaText += msg.text
              callback && callback({ _streamDelta: true, text: msg.text, fullText: streamDeltaText })

            } else if (msg.type === 'done') {
              // 流结束：推送完整结构化结果（含 choices、relationChange 等）
              const result = msg.result
              if (result.relationChange) {
                const key = npc.id
                this._worldState.npcRelations[key] = (this._worldState.npcRelations[key] || 0) + result.relationChange
              }
              callback && callback({ _streamDone: true, result })

            } else if (msg.type === 'error') {
              throw new Error(msg.msg || '流式对话出错')
            }
          } catch (parseErr) {
            // 忽略无法解析的 SSE 行
          }
        }
      }

    } catch (e) {
      console.warn('[WorldController] NPC 对话失败:', e.message)
      callback && callback({
        _streamDone: true,
        result: {
          lines:   [{ speaker: npc.name, text: npc.greeting || '……', emotion: 'neutral' }],
          choices: [{ text: '再见', type: 'bye' }],
          relationChange: 0
        }
      })
    }
  }

  async _handleNpcChoice(eventData) {
    const { npc, choice } = eventData

    if (choice.type === 'bye') return

    if (choice.type === 'challenge') {
      // 触发战斗
      this._addEventLog(`向 ${npc.name} 发起了挑战`)
      await this._handleBattle({
        gameId:       'battle',
        difficulty:   'normal',
        reward:       'npc_drop',
        storyTitle:   this._worldConfig.title,
        playerName:   this._playerState.name,
        playerColor:  this._worldConfig.palette?.accent || '#4488ff',
        enemyHint:    npc.name,
        sceneDesc:    this._getZoneMeta(this._currentZoneId)?.name || '战场',
        lastDialogue: `与 ${npc.name} 的冲突爆发！`,
        worldTheme:   this._worldConfig.theme,
      })
    } else {
      // 记录选择
      this._addEventLog(`与 ${npc.name} 交谈：${choice.text}`)
      this._triggerSave()
    }
  }

  async _handleEventChoice(eventData) {
    const { event, choice } = eventData

    if (choice.type === 'combat') {
      // 转化为战斗
      this._addEventLog(`${event.title}：选择了战斗`)
      await this._handleBattle({
        gameId:       'battle',
        difficulty:   this._getZoneMeta(this._currentZoneId)?.dangerLevel > 3 ? 'hard' : 'normal',
        reward:       'event_reward',
        storyTitle:   this._worldConfig.title,
        playerName:   this._playerState.name,
        playerColor:  this._worldConfig.palette?.accent || '#4488ff',
        enemyHint:    event.title + '中的对手',
        sceneDesc:    this._getZoneMeta(this._currentZoneId)?.name || '战场',
        lastDialogue: event.desc,
        worldTheme:   this._worldConfig.theme,
      })
      return
    }

    // flee / close / bye 等"关闭"类型：直接记录日志，不调用 LLM
    // 这些选项来自结果面板的"继续探索"，不能再次触发 event-outcome，否则会死循环
    if (choice.type === 'flee' || choice.type === 'close' || choice.type === 'bye') {
      this._addEventLog(`${event.title}：${choice.text}`)
      return
    }

    // 其他事件类型：请求 LLM 生成结果
    this._onStatus('⚡ 处理事件中…')
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (this._token) headers['Authorization'] = `Bearer ${this._token}`

      const res = await fetch(`${API_BASE}/api/world/event-outcome`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug:        this._slug,
          worldConfig: this._worldConfig,
          event,
          choice,
          playerState: this._playerState,
          apiKey:      this._apiKey,
        })
      })

      if (!res.ok) throw new Error('事件处理失败')
      const outcome = await res.json()

      // 应用效果
      this._applyEventEffects(outcome.effects)
      this._addEventLog(outcome.summary || `${event.title}：${choice.text}`)

      // 在场景中显示叙述文字
      if (this._scene?.showEvent) {
        this._scene.showEvent({
          title: '结果',
          desc:  outcome.narrative || '事件结束。',
          choices: [{ text: '继续探索', type: 'flee' }]
        })
      }

      this._onStatus('')
      this._triggerSave()
    } catch (e) {
      console.warn('[WorldController] 事件处理失败:', e.message)
      this._onStatus('')
    }
  }

  _applyEventEffects(effects) {
    if (!effects) return

    if (effects.hpChange) {
      this._playerState.hp = Math.max(0, Math.min(
        this._playerState.maxHp,
        this._playerState.hp + effects.hpChange
      ))
    }
    if (effects.goldChange) {
      this._playerState.gold = Math.max(0, (this._playerState.gold || 0) + effects.goldChange)
    }
    if (effects.expChange) {
      this._addExp(effects.expChange)
    }
    if (effects.itemsGained?.length) {
      this._playerState.items.push(...effects.itemsGained)
    }
    if (effects.itemsLost?.length) {
      this._playerState.items = this._playerState.items.filter(
        item => !effects.itemsLost.includes(item)
      )
    }
    if (effects.flagsSet?.length) {
      for (const flag of effects.flagsSet) {
        if (!this._worldState.flags.includes(flag)) this._worldState.flags.push(flag)
      }
    }
  }

  _addExp(amount) {
    if (!amount) return
    this._playerState.exp = (this._playerState.exp || 0) + amount

    // 升级检查
    while (this._playerState.exp >= this._playerState.expToNext) {
      this._playerState.exp -= this._playerState.expToNext
      this._playerState.level = (this._playerState.level || 1) + 1
      this._playerState.maxHp += 10
      this._playerState.hp = this._playerState.maxHp
      this._playerState.expToNext = Math.round(this._playerState.expToNext * 1.4)
      this._addEventLog(`升级到 Lv.${this._playerState.level}！`)
    }
  }

  // ─────────────────────────────────────────────
  // 战斗（复用现有 GameLauncher）
  // ─────────────────────────────────────────────

  async _handleBattle(combatCtx) {
    if (!this._phaserGame) return

    // 暂停当前世界场景
    this._phaserGame.destroy(true)
    this._phaserGame = null

    try {
      // 通过现有 GameLauncher 启动战斗（支持 LLM 生成场景）
      let sceneCode = ''
      if (this._apiKey) {
        try {
          const headers = { 'Content-Type': 'application/json' }
          if (this._token) headers['Authorization'] = `Bearer ${this._token}`
          const res = await fetch(`${API_BASE}/api/game/gen-scene`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              ctx: combatCtx,
              apiKey: this._apiKey,
              slug: this._slug,
              cacheKey: `world_${this._currentZoneId}_${combatCtx.gameId}`
            })
          })
          if (res.ok) {
            const data = await res.json()
            sceneCode = data.sceneCode || ''
          }
        } catch (e) {
          console.warn('[WorldController] 战斗场景生成失败:', e.message)
        }
      }

      const result = await GameLauncher.launchDynamic({ sceneCode, ctx: combatCtx })

      // 根据战斗结果更新玩家状态
      this._applyBattleResult(result, combatCtx)

    } catch (e) {
      console.error('[WorldController] 战斗失败:', e)
    }

    // 重新进入世界
    await this._relaunchWorld()
  }

  _applyBattleResult(result, combatCtx) {
    const { outcome, data } = result || {}

    // 简单的随机工具函数（不依赖全局 Phaser）
    const randBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min

    if (outcome === 'win') {
      this._addEventLog(`⚔ 战胜了 ${combatCtx.enemyHint}！`)
      this._addExp(randBetween(20, 60))
      this._playerState.gold = (this._playerState.gold || 0) + randBetween(10, 30)
    } else if (outcome === 'lose') {
      this._addEventLog(`💀 被 ${combatCtx.enemyHint} 击败…`)
      this._playerState.hp = Math.max(1, Math.floor(this._playerState.maxHp * 0.3))
    }

    if (data?.playerHp) {
      this._playerState.hp = Math.max(1, data.playerHp)
    }

    this._triggerSave()
  }

  async _relaunchWorld() {
    const zoneData = await this._loadZone(this._currentZoneId)
    const zoneMeta = this._getZoneMeta(this._currentZoneId)

    const Phaser = this._phaserPhaser
    this._scene = this._buildSceneCallback(this._currentZoneId, zoneData, zoneMeta)

    // world-canvas-mount 高度 = 全屏 - 顶栏 44px，宽度全屏
    const canvasW3 = window.innerWidth
    const canvasH3 = window.innerHeight - 44
    // 背景色：优先用区域的 ambientColor，降级用 palette.bg，再降级用偏暖深色
    const bgColor3 = zoneData?.ambientColor
      || this._worldConfig.palette?.bg
      || '#0d0a07'

    this._phaserGame = new Phaser.Game({
      type:            Phaser.AUTO,
      width:           canvasW3,
      height:          canvasH3,
      backgroundColor: bgColor3,
      parent:          'world-canvas-mount',
      scene:           [this._scene],
      scale: {
        mode:       Phaser.Scale.NONE,   // 不缩放，1:1 像素对应
        autoCenter: Phaser.Scale.NO_CENTER
      },
      physics: {
        default: 'arcade',
        arcade:  { gravity: { y: 0 }, debug: false }
      }
    })
  }

  // ─────────────────────────────────────────────
  // 存档
  // ─────────────────────────────────────────────

  _triggerSave() {
    // 节流：1 秒内只存一次
    clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => this._doSave(), 1000)
  }

  async _doSave() {
    if (!this._token) return

    try {
      const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this._token}` }
      await fetch(`${API_BASE}/api/world/save`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug:        this._slug,
          playerState: this._playerState,
          worldState:  this._worldState,
          eventLog:    this._eventLog.slice(-50),   // 只保留最近 50 条
          currentZone: this._currentZoneId,
        })
      })
    } catch (e) {
      console.warn('[WorldController] 存档失败:', e.message)
    }
  }

  // ─────────────────────────────────────────────
  // 辅助工具
  // ─────────────────────────────────────────────

  _getZoneMeta(zoneId) {
    return (this._worldConfig.zones || []).find(z => z.id === zoneId) || {
      id:     zoneId,
      name:   zoneId,
      type:   'field',
      brief:  '神秘区域',
      exits:  []
    }
  }

  _addEventLog(msg) {
    const ts = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    this._eventLog.push(`[${ts}] ${msg}`)
    if (this._eventLog.length > 100) this._eventLog.shift()
  }

  // ─────────────────────────────────────────────
  // 菜单系统
  // ─────────────────────────────────────────────

  _showMenu(resolve) {
    // 简单的菜单：返回大厅或继续游戏
    const menuEl = document.createElement('div')
    menuEl.className = 'world-menu-overlay'
    menuEl.innerHTML = `
      <div class="world-menu-card">
        <h3>游戏菜单</h3>
        <button id="menu-continue">继续探索</button>
        <button id="menu-save">保存进度</button>
        <button id="menu-lobby">返回大厅</button>
      </div>
    `
    menuEl.style.cssText = `
      position: fixed; top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0,0,0,0.7);
      display: flex; align-items: center; justify-content: center;
      z-index: 1000;
    `
    const cardStyle = `
      background: linear-gradient(145deg, #0a0a1a, #1a1a2a);
      border: 2px solid ${this._worldConfig?.palette?.accent || '#7ecfff'};
      border-radius: 12px;
      padding: 24px 32px;
      text-align: center;
      min-width: 220px;
    `
    menuEl.querySelector('.world-menu-card').style.cssText = cardStyle
    menuEl.querySelector('h3').style.cssText = `
      color: ${this._worldConfig?.palette?.accent || '#7ecfff'};
      margin: 0 0 16px 0;
      font-size: 18px;
    `
    const btnStyle = `
      display: block; width: 100%; margin: 8px 0;
      padding: 10px 16px;
      background: rgba(50,70,100,0.6);
      border: 1px solid rgba(100,130,180,0.5);
      border-radius: 6px;
      color: #c8d8f0;
      cursor: pointer;
      font-size: 14px;
    `
    menuEl.querySelectorAll('button').forEach(btn => btn.style.cssText = btnStyle)

    document.body.appendChild(menuEl)

    menuEl.querySelector('#menu-continue').onclick = () => {
      menuEl.remove()
    }

    menuEl.querySelector('#menu-save').onclick = async () => {
      await this._doSave()
      const tip = document.createElement('div')
      tip.textContent = '✓ 存档成功'
      tip.style.cssText = `
        position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
        background: rgba(0,100,50,0.9); color: #fff; padding: 12px 24px;
        border-radius: 8px; z-index: 1001;
      `
      document.body.appendChild(tip)
      setTimeout(() => tip.remove(), 1500)
    }

    menuEl.querySelector('#menu-lobby').onclick = () => {
      menuEl.remove()
      this._triggerSave()
      this.destroy()
      this._onReturnLobby()
      resolve('lobby')
    }

    // 点击背景关闭
    menuEl.onclick = (e) => {
      if (e.target === menuEl) menuEl.remove()
    }
  }

  destroy() {
    clearTimeout(this._saveTimer)
    clearTimeout(this._retryTimer)
    if (this._phaserGame) {
      this._phaserGame.destroy(true)
      this._phaserGame = null
    }
    this._scene = null
    this._zoneCaches = {}
  }

  // 获取当前存档快照（供外部读取）
  getSaveSnapshot() {
    return {
      playerState: this._playerState,
      worldState:  this._worldState,
      eventLog:    this._eventLog,
      currentZone: this._currentZoneId,
    }
  }
}
