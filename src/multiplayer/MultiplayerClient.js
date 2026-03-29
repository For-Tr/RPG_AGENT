/**
 * MultiplayerClient.js
 * 前端 WebSocket 客户端封装 —— 多人联机 SDK
 *
 * 职责：
 *   1. 管理与服务端 RoomManager 的 WebSocket 连接
 *   2. 提供创建/加入/离开房间的高层 API
 *   3. 转发游戏事件（房主 → 服务器 → 旁观者）
 *   4. 接收共创投票结果、旁观者弹幕
 *   5. 自动重连 + 心跳保活
 *
 * 使用示例：
 *   const client = new MultiplayerClient({ onEvent, onRoomState, onChat })
 *   await client.connect()
 *   const { roomCode } = await client.createRoom({ mode: 'spectator', slug: 'my-world' })
 *   client.broadcastGameEvent({ type: 'zone_change', payload: { zoneId: 'forest' } })
 */

const WS_RECONNECT_DELAY = 3000    // 断线重连间隔 ms
const WS_MAX_RETRIES     = 5       // 最大重连次数
const WS_PING_TIMEOUT_MS = 60000   // 超过 60s 未收到 ping 则认为连接死亡

export class MultiplayerClient extends EventTarget {
  /**
   * @param {object} options
   * @param {string}   [options.wsUrl]          WebSocket 服务器地址（默认自动推导）
   * @param {function} [options.onConnected]    连接成功回调
   * @param {function} [options.onDisconnected] 断线回调
   * @param {function} [options.onRoomJoined]   加入/创建房间成功
   * @param {function} [options.onRoomState]    房间成员变化
   * @param {function} [options.onGameEvent]    游戏事件（旁观者接收）
   * @param {function} [options.onCoChoice]     共创对方提交投票
   * @param {function} [options.onCoResult]     共创结算结果
   * @param {function} [options.onChat]         旁观者弹幕
   * @param {function} [options.onError]        错误消息
   * @param {function} [options.onHostTransfer] 房主转移通知
   */
  constructor({
    wsUrl           = null,
    onConnected     = () => {},
    onDisconnected  = () => {},
    onRoomJoined    = () => {},
    onRoomState     = () => {},
    onGameEvent     = () => {},
    onCoChoice      = () => {},
    onCoResult      = () => {},
    onChat          = () => {},
    onError         = () => {},
    onHostTransfer  = () => {}
  } = {}) {
    super()

    this._wsUrl          = wsUrl || this._defaultWsUrl()
    this._callbacks      = { onConnected, onDisconnected, onRoomJoined, onRoomState,
                             onGameEvent, onCoChoice, onCoResult, onChat, onError, onHostTransfer }

    /** @type {WebSocket|null} */
    this._ws             = null
    this._connId         = null
    this._username       = null

    // 房间状态
    this._roomCode       = null
    this._roomMode       = null   // 'spectator' | 'co-author'
    this._myRole         = null   // 'host' | 'spectator' | 'co-author'

    // 重连
    this._retryCount     = 0
    this._reconnectTimer = null
    this._intentionalClose = false

    // 心跳
    this._pingTimer      = null

    // 待处理的 Promise（createRoom/joinRoom 会等待服务端响应）
    this._pendingRoomPromise = null
  }

  // ──────────────────────────────────────────────────────
  // 连接管理
  // ──────────────────────────────────────────────────────

  /**
   * 建立 WebSocket 连接
   * @returns {Promise<void>} 连接建立后 resolve
   */
  connect() {
    return new Promise((resolve, reject) => {
      this._intentionalClose = false

      try {
        this._ws = new WebSocket(this._wsUrl)
      } catch (e) {
        reject(new Error(`WebSocket 连接失败: ${e.message}`))
        return
      }

      this._ws.onopen = () => {
        console.log('[MultiplayerClient] WebSocket 已连接:', this._wsUrl)
        this._retryCount = 0
        this._resetPingTimer()
        resolve()
      }

      this._ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data)
          this._handleMessage(msg)
        } catch (e) {
          console.warn('[MultiplayerClient] 消息解析失败:', e)
        }
      }

      this._ws.onerror = (e) => {
        console.warn('[MultiplayerClient] WebSocket 错误')
        reject(new Error('WebSocket 连接错误'))
      }

      this._ws.onclose = () => {
        this._clearPingTimer()
        this._callbacks.onDisconnected()
        console.log('[MultiplayerClient] 连接关闭')

        if (!this._intentionalClose) {
          this._scheduleReconnect()
        }
      }
    })
  }

  /**
   * 主动断开连接
   */
  disconnect() {
    this._intentionalClose = true
    this._clearPingTimer()
    clearTimeout(this._reconnectTimer)
    if (this._ws) {
      this._ws.close()
      this._ws = null
    }
    this._roomCode = null
    this._myRole   = null
  }

  get isConnected() {
    return this._ws?.readyState === WebSocket.OPEN
  }

  get roomCode()  { return this._roomCode }
  get myRole()    { return this._myRole   }
  get roomMode()  { return this._roomMode }
  get isHost()    { return this._myRole === 'host' }
  get connId()    { return this._connId   }
  get username()  { return this._username }

  // ──────────────────────────────────────────────────────
  // 房间操作
  // ──────────────────────────────────────────────────────

  /**
   * 创建房间
   * @param {object}  opts
   * @param {string}  [opts.mode='spectator']    'spectator' | 'co-author'
   * @param {string}  [opts.gameType='open-world']
   * @param {string}  [opts.slug='']             游戏 slug
   * @returns {Promise<{ roomCode, role, members }>}
   */
  createRoom({ mode = 'spectator', gameType = 'open-world', slug = '' } = {}) {
    return this._sendAndWait('create_room', { mode, gameType, slug })
  }

  /**
   * 加入房间
   * @param {string} roomCode  6位房间码
   * @returns {Promise<{ roomCode, role, members, gameSnapshot }>}
   */
  joinRoom(roomCode) {
    return this._sendAndWait('join_room', { roomCode: roomCode?.toUpperCase() })
  }

  /**
   * 离开房间
   */
  leaveRoom() {
    this._send({ type: 'leave_room' })
    this._roomCode = null
    this._myRole   = null
    this._roomMode = null
  }

  // ──────────────────────────────────────────────────────
  // 游戏事件广播（仅 host 调用）
  // ──────────────────────────────────────────────────────

  /**
   * 广播游戏事件给所有房间成员
   * @param {object} event  如 { type: 'zone_change', payload: { zoneId: 'forest' } }
   */
  broadcastGameEvent(event) {
    if (!this.isHost) return
    this._send({ type: 'game_event', event })
  }

  /**
   * 广播状态快照（供新加入的旁观者同步）
   * 在房主游戏状态变化时定期调用
   * @param {object} snapshot  可序列化的游戏状态摘要
   */
  broadcastSnapshot(snapshot) {
    if (!this.isHost) return
    this.broadcastGameEvent({ type: 'state_snapshot', payload: snapshot })
  }

  // ──────────────────────────────────────────────────────
  // 共创投票（host + co-author 调用）
  // ──────────────────────────────────────────────────────

  /**
   * 提交共创投票
   * @param {number} choiceIndex  选项索引（0 起）
   * @param {string} choiceText   选项文本
   * @param {string} [context]    当前故事上下文摘要
   */
  submitVote({ choiceIndex, choiceText, context = '' }) {
    this._send({ type: 'co_vote', choiceIndex, choiceText, context })
  }

  // ──────────────────────────────────────────────────────
  // 旁观者弹幕
  // ──────────────────────────────────────────────────────

  /**
   * 发送旁观者弹幕
   * @param {string} text  最多100字
   */
  sendChat(text) {
    if (!text?.trim()) return
    this._send({ type: 'spectator_chat', text })
  }

  // ──────────────────────────────────────────────────────
  // 内部消息处理
  // ──────────────────────────────────────────────────────

  _handleMessage(msg) {
    this._resetPingTimer()

    switch (msg.type) {
      case 'connected':
        this._connId   = msg.connId
        this._username = msg.username
        this._callbacks.onConnected(msg)
        break

      case 'room_joined':
        this._roomCode = msg.roomCode
        this._myRole   = msg.role
        this._roomMode = msg.mode
        this._callbacks.onRoomJoined(msg)
        // 如果有待处理的 createRoom/joinRoom promise，resolve 它
        if (this._pendingRoomResolve) {
          this._pendingRoomResolve(msg)
          this._pendingRoomResolve = null
          this._pendingRoomReject  = null
        }
        break

      case 'room_state':
        this._callbacks.onRoomState(msg)
        break

      case 'game_event':
        this._callbacks.onGameEvent(msg)
        break

      case 'co_choice':
        this._callbacks.onCoChoice(msg)
        break

      case 'co_result':
        this._callbacks.onCoResult(msg)
        break

      case 'spectator_chat':
        this._callbacks.onChat(msg)
        break

      case 'host_transferred':
        this._myRole = 'host'
        this._callbacks.onHostTransfer(msg)
        break

      case 'room_closed':
        this._roomCode = null
        this._myRole   = null
        this._roomMode = null
        this._callbacks.onError({ msg: msg.note || '房间已关闭' })
        break

      case 'error':
        this._callbacks.onError(msg)
        if (this._pendingRoomReject) {
          this._pendingRoomReject(new Error(msg.msg))
          this._pendingRoomResolve = null
          this._pendingRoomReject  = null
        }
        break

      case 'ping':
        // 回复心跳
        this._send({ type: 'pong' })
        break

      default:
        // 未知消息类型，忽略
        break
    }
  }

  // ──────────────────────────────────────────────────────
  // 工具方法
  // ──────────────────────────────────────────────────────

  _send(msg) {
    if (!this.isConnected) {
      console.warn('[MultiplayerClient] 未连接，丢弃消息:', msg.type)
      return
    }
    this._ws.send(JSON.stringify(msg))
  }

  /**
   * 发送消息并等待 room_joined 响应（用于 createRoom/joinRoom）
   */
  _sendAndWait(type, payload) {
    return new Promise((resolve, reject) => {
      this._pendingRoomResolve = resolve
      this._pendingRoomReject  = reject

      // 超时保护（10s）
      const timer = setTimeout(() => {
        if (this._pendingRoomReject) {
          this._pendingRoomReject(new Error('操作超时，请检查网络或房间码'))
          this._pendingRoomResolve = null
          this._pendingRoomReject  = null
        }
      }, 10000)

      // 包装 resolve 以便同时清理 timer
      const originalResolve = resolve
      this._pendingRoomResolve = (data) => {
        clearTimeout(timer)
        originalResolve(data)
      }
      this._pendingRoomReject = (err) => {
        clearTimeout(timer)
        reject(err)
      }

      this._send({ type, ...payload })
    })
  }

  _defaultWsUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const base  = import.meta.env?.VITE_WS_BASE || `${proto}//${location.host}`
    return `${base}/ws/multiplayer`
  }

  _scheduleReconnect() {
    if (this._retryCount >= WS_MAX_RETRIES) {
      console.warn('[MultiplayerClient] 重连次数耗尽，放弃重连')
      return
    }
    this._retryCount++
    const delay = WS_RECONNECT_DELAY * this._retryCount
    console.log(`[MultiplayerClient] ${delay}ms 后尝试第 ${this._retryCount} 次重连...`)
    this._reconnectTimer = setTimeout(() => {
      this.connect().catch(() => {})
    }, delay)
  }

  _resetPingTimer() {
    this._clearPingTimer()
    this._pingTimer = setTimeout(() => {
      console.warn('[MultiplayerClient] 心跳超时，主动断开重连')
      this._ws?.close()
    }, WS_PING_TIMEOUT_MS)
  }

  _clearPingTimer() {
    if (this._pingTimer) {
      clearTimeout(this._pingTimer)
      this._pingTimer = null
    }
  }
}

// ──────────────────────────────────────────────────────
// 单例：全局唯一的多人客户端实例
// ──────────────────────────────────────────────────────

let _sharedClient = null

/**
 * 获取或创建全局共享的 MultiplayerClient 实例
 * @param {object} [options]  首次调用时传入回调配置
 * @returns {MultiplayerClient}
 */
export function getMultiplayerClient(options) {
  if (!_sharedClient) {
    _sharedClient = new MultiplayerClient(options || {})
  } else if (options) {
    // 已有实例时更新回调
    Object.assign(_sharedClient._callbacks, options)
  }
  return _sharedClient
}

/**
 * 销毁全局实例（页面卸载时调用）
 */
export function destroyMultiplayerClient() {
  _sharedClient?.disconnect()
  _sharedClient = null
}
