/**
 * RoomManager.js
 * WebSocket 多人联机 —— 服务端房间管理器
 *
 * 支持两种模式：
 *   spectator  — 旁观者模式：房主正常游玩，其他人实时看到所有游戏事件
 *   co-author  — 共同创作：两位玩家轮流影响同一个故事走向，LLM 整合双方选择
 *
 * 消息类型（server → client）：
 *   room_joined       加入房间成功，携带当前房间状态快照
 *   room_state        房间成员变化广播
 *   game_event        游戏内事件广播（区域切换/战斗/对话/GM钩子）
 *   co_choice         共创模式：另一玩家提交了选项投票
 *   co_result         共创模式：双方选择合并结果
 *   spectator_chat    旁观者弹幕消息
 *   error             错误通知
 *   ping              心跳
 *
 * 消息类型（client → server）：
 *   create_room       创建房间（携带 mode / gameSlug / worldSlug）
 *   join_room         加入房间（携带 roomCode）
 *   game_event        游戏内事件（仅 host 发送，广播给所有人）
 *   co_vote           共创投票（携带 choiceIndex / choiceText）
 *   spectator_chat    旁观者发言
 *   leave_room        离开房间
 *   pong              心跳回复
 */

import { randomBytes } from 'crypto'
import { WebSocketServer } from 'ws'

// ── 房间状态 ─────────────────────────────────────────────

/**
 * @typedef {object} Room
 * @property {string}  code          6位大写房间码
 * @property {string}  mode          'spectator' | 'co-author'
 * @property {string}  gameType      'visual-novel' | 'open-world'
 * @property {string}  slug          故事/世界 slug
 * @property {string}  hostId        房主的连接 id
 * @property {Map<string, Member>} members   所有成员
 * @property {object}  gameSnapshot  最新游戏状态快照（供新加入者同步）
 * @property {object|null} coVote    当前进行中的共创投票
 * @property {number}  createdAt
 */

/**
 * @typedef {object} Member
 * @property {string}  connId        WebSocket 连接 id
 * @property {string}  username
 * @property {string}  role          'host' | 'spectator' | 'co-author'
 * @property {object}  ws            WebSocket 实例
 * @property {number}  joinedAt
 */

const MAX_ROOM_MEMBERS = 8
const ROOM_TTL_MS      = 4 * 60 * 60 * 1000   // 4小时自动销毁
const PING_INTERVAL_MS = 25 * 1000             // 25秒心跳

export class RoomManager {
  constructor() {
    /** @type {Map<string, Room>} */
    this._rooms = new Map()

    /** @type {Map<WebSocket, {connId: string, roomCode: string|null, username: string}>} */
    this._conns = new Map()

    this._connCounter = 0

    /** @type {WebSocketServer|null} */
    this._wss = null

    // 定期清理过期房间
    setInterval(() => this._cleanExpired(), 10 * 60 * 1000)
    // 心跳
    setInterval(() => this._heartbeat(), PING_INTERVAL_MS)
  }

  // ──────────────────────────────────────────────────────
  // WebSocket 升级处理（供 Vite dev server / Express 调用）
  // ──────────────────────────────────────────────────────

  /**
   * 处理 HTTP upgrade 请求，升级为 WebSocket 连接
   * @param {import('http').IncomingMessage} req
   * @param {import('stream').Duplex} socket
   * @param {Buffer} head
   */
  handleUpgrade(req, socket, head) {
    // 懒创建 WebSocketServer
    if (!this._wss) {
      this._wss = new WebSocketServer({ noServer: true })
      this._wss.on('connection', (ws, req) => {
        // 从 req 中提取用户信息（如果有 JWT）
        const user = this._extractUserFromReq(req)
        this.onConnect(ws, user)
      })
    }

    this._wss.handleUpgrade(req, socket, head, (ws) => {
      this._wss.emit('connection', ws, req)
    })
  }

  /**
   * 从请求中提取用户信息（可选，用于 JWT 认证）
   */
  _extractUserFromReq(req) {
    // 尝试从 cookie 或 query 中提取 token
    try {
      const cookie = req.headers.cookie || ''
      const tokenMatch = cookie.match(/x-auth-token=([^;]+)/)
      if (tokenMatch) {
        // 这里可以集成 JWT 验证逻辑
        // 暂时返回 null，允许游客连接
      }
    } catch {}
    return null
  }

  // ──────────────────────────────────────────────────────
  // WebSocket 连接生命周期
  // ──────────────────────────────────────────────────────

  /**
   * 新 WebSocket 连接接入
   * @param {WebSocket} ws
   * @param {object} user   已解析的 JWT 用户（可为 null = 游客）
   */
  onConnect(ws, user) {
    const connId   = `conn_${++this._connCounter}_${Date.now()}`
    const username = user?.username || `旁观者${this._connCounter}`
    this._conns.set(ws, { connId, roomCode: null, username })

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString())
        this._handleMessage(ws, msg)
      } catch (e) {
        this._send(ws, { type: 'error', msg: '消息格式错误' })
      }
    })

    ws.on('close', () => this._onDisconnect(ws))
    ws.on('error', () => this._onDisconnect(ws))

    // 发送欢迎消息
    this._send(ws, { type: 'connected', connId, username })
  }

  // ──────────────────────────────────────────────────────
  // 消息路由
  // ──────────────────────────────────────────────────────

  _handleMessage(ws, msg) {
    const conn = this._conns.get(ws)
    if (!conn) return

    switch (msg.type) {
      case 'create_room':   return this._createRoom(ws, conn, msg)
      case 'join_room':     return this._joinRoom(ws, conn, msg)
      case 'game_event':    return this._relayGameEvent(ws, conn, msg)
      case 'co_vote':       return this._handleCoVote(ws, conn, msg)
      case 'spectator_chat':return this._relayChat(ws, conn, msg)
      case 'leave_room':    return this._leaveRoom(ws, conn)
      case 'pong':          break  // 心跳回复，不需要处理
      default:
        this._send(ws, { type: 'error', msg: `未知消息类型: ${msg.type}` })
    }
  }

  // ──────────────────────────────────────────────────────
  // 房间操作
  // ──────────────────────────────────────────────────────

  _createRoom(ws, conn, msg) {
    const { mode = 'spectator', gameType = 'open-world', slug = '' } = msg

    if (!['spectator', 'co-author'].includes(mode)) {
      return this._send(ws, { type: 'error', msg: '无效的联机模式' })
    }

    // 生成唯一房间码
    let code
    do { code = this._genCode() } while (this._rooms.has(code))

    /** @type {Room} */
    const room = {
      code,
      mode,
      gameType,
      slug,
      hostId:       conn.connId,
      members:      new Map(),
      gameSnapshot: null,
      coVote:       null,
      createdAt:    Date.now(),
      _ttlTimer:    setTimeout(() => this._destroyRoom(code), ROOM_TTL_MS)
    }

    // 房主加入
    room.members.set(conn.connId, {
      connId:   conn.connId,
      username: conn.username,
      role:     'host',
      ws,
      joinedAt: Date.now()
    })

    this._rooms.set(code, room)
    conn.roomCode = code

    this._send(ws, {
      type:     'room_joined',
      roomCode: code,
      mode,
      role:     'host',
      members:  this._serializeMembers(room)
    })

    console.log(`[RoomManager] 房间 ${code} 创建（${mode}，${gameType}，slug=${slug}）by ${conn.username}`)
  }

  _joinRoom(ws, conn, msg) {
    const { roomCode } = msg
    const room = this._rooms.get(roomCode?.toUpperCase())

    if (!room) return this._send(ws, { type: 'error', msg: `房间 ${roomCode} 不存在或已过期` })
    if (room.members.size >= MAX_ROOM_MEMBERS) {
      return this._send(ws, { type: 'error', msg: '房间已满' })
    }
    if (conn.roomCode) {
      return this._send(ws, { type: 'error', msg: '你已在另一个房间中，请先离开' })
    }

    // 分配角色
    let role
    if (room.mode === 'co-author' && room.members.size === 1) {
      role = 'co-author'   // 第二个人是共创者
    } else {
      role = 'spectator'
    }

    room.members.set(conn.connId, {
      connId:   conn.connId,
      username: conn.username,
      role,
      ws,
      joinedAt: Date.now()
    })
    conn.roomCode = room.code

    // 发送加入成功（含当前游戏快照）
    this._send(ws, {
      type:         'room_joined',
      roomCode:     room.code,
      mode:         room.mode,
      role,
      members:      this._serializeMembers(room),
      gameSnapshot: room.gameSnapshot   // 同步当前游戏状态
    })

    // 广播成员变化
    this._broadcast(room, {
      type:    'room_state',
      members: this._serializeMembers(room)
    }, conn.connId)

    console.log(`[RoomManager] ${conn.username}（${role}）加入房间 ${room.code}`)
  }

  /**
   * 房主广播游戏事件给所有成员
   * 事件包括：zone_change / npc_dialog / battle_start / battle_result /
   *           gm_hook / choice_made / chapter_advance 等
   */
  _relayGameEvent(ws, conn, msg) {
    const room = this._getRoom(conn)
    if (!room) return

    const member = room.members.get(conn.connId)
    // 只有 host 可以发送游戏事件
    if (member?.role !== 'host') {
      return this._send(ws, { type: 'error', msg: '只有房主可以发送游戏事件' })
    }

    const { event } = msg
    if (!event) return

    // 更新游戏快照（仅保留部分关键字段，避免快照过大）
    if (event.type === 'state_snapshot') {
      room.gameSnapshot = event.payload
    } else if (room.gameSnapshot && event.payload) {
      // 增量更新快照
      if (event.type === 'zone_change') room.gameSnapshot.currentZone = event.payload.zoneId
      if (event.type === 'player_state') Object.assign(room.gameSnapshot, event.payload)
    }

    // 广播给所有旁观者/共创者（不广播给自己）
    this._broadcast(room, {
      type:     'game_event',
      event,
      from:     conn.username,
      ts:       Date.now()
    }, conn.connId)
  }

  /**
   * 共创模式：玩家投票选择
   */
  _handleCoVote(ws, conn, msg) {
    const room = this._getRoom(conn)
    if (!room) return
    if (room.mode !== 'co-author') {
      return this._send(ws, { type: 'error', msg: '仅共同创作模式支持投票' })
    }

    const member = room.members.get(conn.connId)
    if (!member || !['host', 'co-author'].includes(member.role)) {
      return this._send(ws, { type: 'error', msg: '只有参与者可以投票' })
    }

    const { choiceIndex, choiceText, context } = msg

    // 初始化本轮投票
    if (!room.coVote) {
      room.coVote = {
        votes:     {},
        startedAt: Date.now(),
        context:   context || '',
        timeout:   setTimeout(() => this._resolveCoVote(room.code), 30 * 1000)
      }
    }

    room.coVote.votes[member.role] = { choiceIndex, choiceText, username: conn.username }

    // 广播投票状态
    this._broadcast(room, {
      type:     'co_choice',
      voter:    conn.username,
      role:     member.role,
      choice:   choiceText,
      voteCount: Object.keys(room.coVote.votes).length
    })

    // 两位参与者都投票了，立即结算
    const participantRoles = ['host', 'co-author']
    const allVoted = participantRoles.every(r =>
      [...room.members.values()].some(m => m.role === r) &&
      room.coVote.votes[r]
    )

    if (allVoted) {
      clearTimeout(room.coVote.timeout)
      this._resolveCoVote(room.code)
    }
  }

  /**
   * 结算共创投票，广播合并结果
   */
  _resolveCoVote(roomCode) {
    const room = this._rooms.get(roomCode)
    if (!room || !room.coVote) return

    const votes = room.coVote.votes
    const hostVote   = votes['host']
    const coVote     = votes['co-author']

    let result
    if (!coVote) {
      // 共创者未投票，使用房主选择
      result = { type: 'host_only', choice: hostVote, note: '共创者未及时投票，使用房主选择' }
    } else if (!hostVote) {
      result = { type: 'coauthor_only', choice: coVote, note: '房主未投票，使用共创者选择' }
    } else if (hostVote.choiceIndex === coVote.choiceIndex) {
      result = { type: 'consensus', choice: hostVote, note: '双方达成共识！' }
    } else {
      // 分歧：随机选一个，但告知双方（游戏内可用 GM 钩子包裹这个"命运的分岔"）
      const picked = Math.random() < 0.5 ? hostVote : coVote
      result = {
        type:    'diverge',
        choice:  picked,
        hostChoice: hostVote,
        coChoice:   coVote,
        note:    `命运的天平倾向于 ${picked.username} 的选择`
      }
    }

    this._broadcast(room, {
      type:   'co_result',
      result,
      ts:     Date.now()
    })

    room.coVote = null
  }

  /**
   * 旁观者弹幕
   */
  _relayChat(ws, conn, msg) {
    const room = this._getRoom(conn)
    if (!room) return

    const member = room.members.get(conn.connId)
    if (!member) return

    const text = (msg.text || '').trim().slice(0, 100)  // 最多100字
    if (!text) return

    this._broadcast(room, {
      type:     'spectator_chat',
      username: conn.username,
      role:     member.role,
      text,
      ts:       Date.now()
    })
  }

  _leaveRoom(ws, conn) {
    this._removeMemberFromRoom(ws, conn)
  }

  _onDisconnect(ws) {
    const conn = this._conns.get(ws)
    if (conn) {
      this._removeMemberFromRoom(ws, conn)
      this._conns.delete(ws)
    }
  }

  _removeMemberFromRoom(ws, conn) {
    if (!conn.roomCode) return
    const room = this._rooms.get(conn.roomCode)
    if (!room) return

    room.members.delete(conn.connId)
    conn.roomCode = null

    if (room.members.size === 0) {
      // 房间空了，销毁
      this._destroyRoom(room.code)
      return
    }

    // 如果房主离开，转移房主给第一个剩余成员
    if (room.hostId === conn.connId) {
      const next = room.members.values().next().value
      if (next) {
        room.hostId      = next.connId
        next.role        = 'host'
        room.members.set(next.connId, next)
        this._send(next.ws, { type: 'host_transferred', note: '上一位房主已离开，你成为了新房主' })
      }
    }

    // 广播成员变化
    this._broadcast(room, {
      type:    'room_state',
      members: this._serializeMembers(room),
      note:    `${conn.username} 已离开房间`
    })

    console.log(`[RoomManager] ${conn.username} 离开房间 ${room.code}，剩余 ${room.members.size} 人`)
  }

  // ──────────────────────────────────────────────────────
  // 工具方法
  // ──────────────────────────────────────────────────────

  /**
   * 获取连接所在房间的 Room 对象（附带错误处理）
   */
  _getRoom(conn) {
    if (!conn.roomCode) return null
    return this._rooms.get(conn.roomCode) || null
  }

  /**
   * 向所有成员广播（可排除某个 connId）
   */
  _broadcast(room, msg, excludeConnId = null) {
    const raw = JSON.stringify(msg)
    for (const member of room.members.values()) {
      if (member.connId === excludeConnId) continue
      if (member.ws.readyState === 1 /* OPEN */) {
        member.ws.send(raw)
      }
    }
  }

  _send(ws, msg) {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg))
  }

  _serializeMembers(room) {
    return [...room.members.values()].map(m => ({
      username: m.username,
      role:     m.role,
      joinedAt: m.joinedAt
    }))
  }

  _genCode() {
    // 6位大写字母+数字，去掉易混淆字符
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  }

  _destroyRoom(code) {
    const room = this._rooms.get(code)
    if (!room) return
    clearTimeout(room._ttlTimer)
    // 通知所有成员
    this._broadcast(room, { type: 'room_closed', note: '房间已关闭' })
    this._rooms.delete(code)
    console.log(`[RoomManager] 房间 ${code} 已销毁`)
  }

  _cleanExpired() {
    const now = Date.now()
    for (const [code, room] of this._rooms) {
      if (now - room.createdAt > ROOM_TTL_MS) {
        this._destroyRoom(code)
      }
    }
  }

  _heartbeat() {
    const ping = JSON.stringify({ type: 'ping', ts: Date.now() })
    for (const [ws] of this._conns) {
      if (ws.readyState === 1) ws.send(ping)
    }
  }

  // ──────────────────────────────────────────────────────
  // 查询接口（供 REST API 调用）
  // ──────────────────────────────────────────────────────

  getRoomInfo(code) {
    const room = this._rooms.get(code?.toUpperCase())
    if (!room) return null
    return {
      code:      room.code,
      mode:      room.mode,
      gameType:  room.gameType,
      slug:      room.slug,
      memberCount: room.members.size,
      members:   this._serializeMembers(room),
      createdAt: room.createdAt
    }
  }

  listRooms() {
    return [...this._rooms.values()].map(r => this.getRoomInfo(r.code))
  }
}

// 单例导出
export const roomManager = new RoomManager()
