/**
 * NarrativeStateMachine.js
 * 统一叙事状态机 —— 将视觉小说、开放世界、战斗结果抽象为同一套状态转移机制
 *
 * 核心思路：
 *   - 每个"节点"是一个 NarrativeState，持有类型、数据、可能的转移
 *   - 转移可由：玩家选择 / 战斗结果 / NPC 对话结束 / 区域事件 / GM 钩子 触发
 *   - 外部（GameController / WorldController）通过 dispatch(event) 驱动状态机
 *   - 状态变化通过 onTransition 回调通知上层
 *
 * 状态类型 (StateType)：
 *   dialog    - 视觉小说台词帧
 *   choice    - 玩家选项节点
 *   battle    - 战斗场景
 *   zone      - 开放世界区域
 *   npc       - NPC 对话
 *   event     - 区域随机事件
 *   cutscene  - 过场动画（无需输入，自动推进）
 *   gm_hook   - GM Agent 插入的钩子
 *   end       - 故事结束
 *
 * 事件类型 (EventType)：
 *   advance        - 推进（点击/空格）
 *   choose         - 玩家选择了某选项
 *   battle_result  - 战斗结束（win/lose/flee）
 *   npc_done       - NPC 对话结束
 *   zone_enter     - 进入区域
 *   event_resolve  - 事件解决
 *   gm_inject      - GM Agent 注入情节
 *   time_tick      - 时间推进
 */

export class NarrativeStateMachine {
  /**
   * @param {object} options
   * @param {string} [options.startStateId]        初始状态 id
   * @param {function} [options.onTransition]      (from, to, event) => void
   * @param {function} [options.onGMHook]          (hook) => void  GM 注入钩子时回调
   */
  constructor({ startStateId = 'init', onTransition = null, onGMHook = null } = {}) {
    // 状态注册表
    this._states = new Map()          // id → NarrativeState
    this._currentStateId = startStateId

    // 历史堆栈（仅记录重要节点，用于 GM 获取上下文）
    this._history = []                // [{ stateId, event, timestamp }]
    this._maxHistory = 50

    // 全局变量（跨状态共享，如 flags / counters）
    this._vars = {}

    // 回调
    this.onTransition = onTransition
    this.onGMHook     = onGMHook

    // GM 注入队列
    this._gmQueue = []

    // 已注册的转移规则
    // [{ fromType, eventType, condition, toStateId, action }]
    this._rules = []
  }

  // ──────────────────────────────────────────────
  // 状态注册
  // ──────────────────────────────────────────────

  /**
   * 注册一个状态
   * @param {NarrativeState} state
   */
  register(state) {
    this._states.set(state.id, state)
    return this
  }

  /**
   * 批量注册
   */
  registerAll(states) {
    for (const s of states) this.register(s)
    return this
  }

  /**
   * 注册一条转移规则
   * @param {object} rule
   * @param {string} rule.fromType     触发规则的当前状态类型（'*' = 任意）
   * @param {string} rule.eventType    触发事件类型（'*' = 任意）
   * @param {string|null} rule.toStateId  目标状态 id（null = 由 action 决定）
   * @param {function} [rule.condition]   (currentState, event, vars) => bool
   * @param {function} [rule.action]      (currentState, event, vars, machine) => string|null  返回 toStateId 或 null
   */
  addRule(rule) {
    this._rules.push(rule)
    return this
  }

  // ──────────────────────────────────────────────
  // 运行
  // ──────────────────────────────────────────────

  get currentState() {
    return this._states.get(this._currentStateId) || null
  }

  get currentStateId() { return this._currentStateId }

  /**
   * 派发事件，驱动状态机
   * @param {object} event  { type: EventType, payload?: any }
   * @returns {NarrativeState|null}  转移后的新状态（null = 未转移）
   */
  dispatch(event) {
    const from = this.currentState
    if (!from) return null

    // 1. 先处理 GM 队列
    const gmHook = this._dequeueGM()
    if (gmHook) {
      return this._applyGMHook(gmHook, from)
    }

    // 2. 匹配转移规则
    for (const rule of this._rules) {
      if (rule.fromType !== '*' && rule.fromType !== from.type) continue
      if (rule.eventType !== '*' && rule.eventType !== event.type) continue
      if (rule.condition && !rule.condition(from, event, this._vars)) continue

      // 确定目标 id
      let toId = rule.toStateId
      if (rule.action) {
        const result = rule.action(from, event, this._vars, this)
        if (result !== undefined && result !== null) toId = result
      }

      if (toId && this._states.has(toId)) {
        return this._transition(from, toId, event)
      }
    }

    // 3. 状态内部的显式 transitions
    const nextId = from.resolveTransition(event, this._vars)
    if (nextId && this._states.has(nextId)) {
      return this._transition(from, nextId, event)
    }

    return null
  }

  /**
   * 强制跳转到指定状态（GM 或外部控制器使用）
   */
  jumpTo(stateId) {
    const from = this.currentState
    const to   = this._states.get(stateId)
    if (!to) return null
    return this._transition(from, stateId, { type: 'jump' })
  }

  // ──────────────────────────────────────────────
  // 变量
  // ──────────────────────────────────────────────

  setVar(key, value) { this._vars[key] = value }
  getVar(key, defaultVal = null) { return this._vars[key] ?? defaultVal }
  hasFlag(flag) { return !!(this._vars[flag]) }
  setFlag(flag) { this._vars[flag] = true }
  clearFlag(flag) { delete this._vars[flag] }

  /**
   * 获取给 GM Agent 的上下文摘要
   */
  getContextForGM() {
    return {
      currentStateId:   this._currentStateId,
      currentStateType: this.currentState?.type,
      currentStateData: this.currentState?.data,
      recentHistory: this._history.slice(-10).map(h => ({
        stateId:   h.stateId,
        event:     h.event?.type,
        timestamp: h.timestamp
      })),
      vars: { ...this._vars }
    }
  }

  // ──────────────────────────────────────────────
  // GM 钩子
  // ──────────────────────────────────────────────

  /**
   * GM Agent 注入一个情节钩子（下次 dispatch 时处理）
   * @param {object} hook
   * @param {string}  hook.type      'dialog'|'event'|'quest'|'branch'
   * @param {object}  hook.payload   具体内容（台词/事件描述/任务）
   * @param {number}  [hook.priority] 优先级（大的先处理）
   */
  injectGMHook(hook) {
    this._gmQueue.push({
      ...hook,
      priority:  hook.priority || 0,
      injectedAt: Date.now()
    })
    // 按优先级排序
    this._gmQueue.sort((a, b) => b.priority - a.priority)
  }

  _dequeueGM() {
    if (this._gmQueue.length === 0) return null
    return this._gmQueue.shift()
  }

  _applyGMHook(hook, fromState) {
    // 创建一个临时的 gm_hook 状态
    const hookStateId = `gm_hook_${Date.now()}`
    const hookState   = new NarrativeState(hookStateId, 'gm_hook', {
      hook,
      returnToId: fromState.id
    })
    this._states.set(hookStateId, hookState)

    this.onGMHook?.(hook)
    return this._transition(fromState, hookStateId, { type: 'gm_inject', hook })
  }

  // ──────────────────────────────────────────────
  // 内部
  // ──────────────────────────────────────────────

  _transition(from, toId, event) {
    const to = this._states.get(toId)
    if (!to) return null

    // 记录历史
    this._history.push({
      stateId:   from?.id,
      event,
      timestamp: Date.now()
    })
    if (this._history.length > this._maxHistory) this._history.shift()

    const prev = this._currentStateId
    this._currentStateId = toId

    // 执行进入/退出 hook
    from?.onExit?.(event, this._vars)
    to.onEnter?.(event, this._vars)

    this.onTransition?.(from, to, event)

    return to
  }

  /**
   * 序列化（用于存档）
   */
  serialize() {
    return {
      currentStateId: this._currentStateId,
      vars:           { ...this._vars },
      history:        this._history.slice(-20)
    }
  }

  /**
   * 从存档恢复
   */
  restore(data) {
    if (!data) return
    this._currentStateId = data.currentStateId || 'init'
    this._vars           = { ...(data.vars || {}) }
    this._history        = data.history || []
  }
}

// ──────────────────────────────────────────────────────
// NarrativeState 基类
// ──────────────────────────────────────────────────────

export class NarrativeState {
  /**
   * @param {string} id         唯一标识
   * @param {string} type       状态类型
   * @param {object} [data]     状态数据
   */
  constructor(id, type, data = {}) {
    this.id   = id
    this.type = type
    this.data = data

    // 显式转移表：{ eventType → toStateId | (event, vars) => string }
    this._transitions = {}
  }

  /**
   * 注册一个显式转移
   * @param {string} eventType
   * @param {string|function} toStateIdOrFn
   */
  on(eventType, toStateIdOrFn) {
    this._transitions[eventType] = toStateIdOrFn
    return this
  }

  /**
   * 解析转移（由状态机调用）
   */
  resolveTransition(event, vars) {
    const fn = this._transitions[event.type] || this._transitions['*']
    if (!fn) return null
    if (typeof fn === 'function') return fn(event, vars)
    return fn
  }

  /**
   * 生命周期钩子（子类可重写）
   */
  onEnter(event, vars) {}
  onExit(event, vars)  {}
}

// ──────────────────────────────────────────────────────
// 工厂方法：从 Ink 检查点列表构建 NSM
// ──────────────────────────────────────────────────────

/**
 * 从 GameController 的 checkpoints 构建一个只读的 NSM 状态图
 * 用于可视化编辑器展示
 */
export function buildNSMFromCheckpoints(checkpoints) {
  const nsm = new NarrativeStateMachine({ startStateId: 'start' })

  // 起始节点
  nsm.register(new NarrativeState('start', 'dialog', { text: '故事开始' }))

  for (const cp of checkpoints) {
    const stateId = `cp_${cp.id}`
    const state   = new NarrativeState(stateId, 'choice', {
      contextText: cp.contextText,
      choices:     cp.choices,
      chosenIndex: cp.chosenIndex,
      chosenText:  cp.chosenText,
      scene:       cp.scene
    })
    nsm.register(state)
  }

  return nsm
}

/**
 * 从 WorldController 的 zone + npc 结构构建一个开放世界 NSM
 */
export function buildNSMFromWorldConfig(worldConfig) {
  const nsm = new NarrativeStateMachine({
    startStateId: worldConfig.startZone || 'start'
  })

  const zones = worldConfig.zones || []
  for (const zone of zones) {
    const state = new NarrativeState(zone.id, 'zone', {
      name:        zone.name,
      description: zone.brief || '',
      exits:       zone.exits || [],
      npcs:        zone.npcs  || []
    })
    // 区域出口 → 自动注册转移
    for (const exit of (zone.exits || [])) {
      state.on(`zone_enter_${exit}`, exit)
    }
    nsm.register(state)
  }

  return nsm
}
