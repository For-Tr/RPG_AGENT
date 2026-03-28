/**
 * GMAgent.js
 * AI Game Master Agent —— 持续感知玩家状态，主动抛出情节钩子
 *
 * 工作流程：
 *   1. WorldController 在关键时刻（区域切换、战斗结束、NPC对话结束）调用 GMAgent.tick()
 *   2. GMAgent 分析当前上下文（含 NSM 叙事状态），判断是否需要注入钩子
 *   3. 如果判断需要，向 LLM（/api/world/gm-tick）请求生成一个情节"钩子"（hook）
 *   4. hook 通过 onHook 回调 → WorldController._handleGMHook() 处理
 *   5. WorldController 同时将 hook 注入 NarrativeStateMachine（injectGMHook）
 *   6. 玩家下次 dispatch 时，状态机会优先处理 GM 钩子队列
 *
 * NSM 集成说明：
 *   - GMAgent 本身不直接持有 NarrativeStateMachine 实例
 *   - 而是通过 WorldController 作为中介：
 *     · WorldController._tickGM() 向 tick() 传入 nsmContext（NSM 状态摘要）
 *     · WorldController._handleGMHook() 在处理 hook 后调用 nsm.injectGMHook()
 *   - 这样保持了 GMAgent 与 NSM 的解耦，GMAgent 只需关心 LLM 通信
 *
 * 钩子类型 (HookType)：
 *   rumor        - NPC 之间传播的谣言 / 八卦（低强度）
 *   encounter    - 路遇事件 / 神秘人物（中强度）
 *   revelation   - 重大真相揭示（高强度，用于推进主线）
 *   complication - 任务复杂化 / 转折（中高强度）
 *   opportunity  - 机遇 / 稀有资源出现（正向）
 *   threat       - 紧迫威胁 / 倒计时（紧迫）
 */

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BASE?.replace(/\/$/, '')) || ''

/**
 * GMAgent —— 在客户端运行的 GM 决策层
 * 通过 `/api/world/gm-tick` 向服务端请求 GM 决策
 */
export class GMAgent {
  /**
   * @param {object} options
   * @param {string}   options.apiKey         GLM API Key
   * @param {string}   options.slug           游戏 slug
   * @param {function} [options.onHook]       (hook) => void  收到钩子时的回调
   * @param {function} [options.onStatus]     (msg) => void   状态消息回调
   */
  constructor({ apiKey, slug, onHook = null, onStatus = null } = {}) {
    this._apiKey   = apiKey
    this._slug     = slug
    this.onHook    = onHook
    this.onStatus  = onStatus

    // 节流：避免频繁调用 GM，相邻两次至少间隔 30 秒
    this._lastTickAt = 0
    this._minInterval = 30 * 1000

    // GM 已注入的钩子历史（避免重复注入同类型）
    this._injectedHooks = []
    this._maxHookHistory = 10

    // 是否处于活跃状态
    this._active = false

    // 待触发条件统计（多个条件满足时 GM 越容易介入）
    this._triggerScore = 0
  }

  /**
   * 激活/停用 GM
   */
  activate()   { this._active = true  }
  deactivate() { this._active = false }

  /**
   * 主动增加触发分数（WorldController 在关键时刻调用）
   * score 越高，GM 越可能在下次 tick 介入
   * @param {number} delta  增加的分数
   * @param {string} reason 原因（用于 debug）
   */
  addTriggerScore(delta, reason = '') {
    this._triggerScore = Math.min(100, this._triggerScore + delta)
    if (reason) console.debug(`[GMAgent] +${delta} 分 (${reason})，当前: ${this._triggerScore}`)
  }

  /**
   * 节拍检测：WorldController 在玩家每次行动后调用
   * 如果条件满足，自动发起 GM 决策请求
   *
   * @param {object} context  当前游戏上下文
   * @param {object} context.worldConfig      世界配置
   * @param {object} context.playerState      玩家状态
   * @param {Array}  context.eventLog         事件日志
   * @param {string} context.currentZoneId    当前区域 id
   * @param {object} context.worldState       世界状态
   * @param {string} context.narrativeContext 叙事上下文
   * @param {string} context.timeContext      时间上下文
   * @param {object} [context.nsmContext]     NarrativeStateMachine 状态摘要（由 WorldController 注入）
   */
  async tick(context) {
    if (!this._active)   return
    if (!this._apiKey)   return

    const now = Date.now()
    if (now - this._lastTickAt < this._minInterval) return

    // 分数不足时不介入（节省 API 调用）
    if (this._triggerScore < 20) {
      this._triggerScore = Math.max(0, this._triggerScore - 2) // 自然衰减
      return
    }

    this._lastTickAt  = now
    this._triggerScore = 0  // 重置分数

    try {
      const hook = await this._requestGMDecision(context)
      if (hook) {
        this._injectHook(hook)
      }
    } catch (e) {
      console.warn('[GMAgent] GM 决策失败:', e.message)
    }
  }

  /**
   * 向服务端请求 GM 决策
   */
  async _requestGMDecision(context) {
    const recentHookTypes = this._injectedHooks.slice(-3).map(h => h.type)

    const res = await fetch(`${API_BASE}/api/world/gm-tick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey:          this._apiKey,
        slug:            this._slug,
        worldConfig:     context.worldConfig,
        playerState:     context.playerState,
        eventLog:        (context.eventLog || []).slice(-20),
        currentZoneId:   context.currentZoneId,
        worldState:      {
          visitedZones:   context.worldState?.visitedZones || [],
          flags:          context.worldState?.flags || [],
          crossZoneEvents:(context.worldState?.crossZoneEvents || []).slice(-5),
        },
        narrativeContext: context.narrativeContext || '',
        timeContext:      context.timeContext      || '',
        // NSM 叙事状态摘要（如有），提供给 GM 更精准的决策依据
        nsmContext:       context.nsmContext || null,
        recentHookTypes,  // 避免 GM 重复注入相同类型
      })
    })

    if (!res.ok) return null

    const data = await res.json()
    return data.hook || null
  }

  /**
   * 注入 hook（触发回调）
   */
  _injectHook(hook) {
    this._injectedHooks.push(hook)
    if (this._injectedHooks.length > this._maxHookHistory) {
      this._injectedHooks.shift()
    }

    this.onHook?.(hook)
    this.onStatus?.(`🎭 GM: ${hook.headline || hook.type}`)

    console.info('[GMAgent] 注入钩子:', hook.type, hook.headline)
  }

  /**
   * 外部直接请求 GM 介入（用于特殊时刻，如玩家长时间未移动）
   */
  async forceHook(context, hookTypeHint = null) {
    if (!this._apiKey) return

    try {
      const hook = await this._requestGMDecision({
        ...context,
        _forceHookType: hookTypeHint
      })
      if (hook) this._injectHook(hook)
    } catch (e) {
      console.warn('[GMAgent] 强制 GM 钩子失败:', e.message)
    }
  }
}

// ──────────────────────────────────────────────────────────────────
// 服务端 GM 决策逻辑（在 server.js 中作为 API 调用）
// ──────────────────────────────────────────────────────────────────

/**
 * generateGMHook —— LLM 生成情节钩子
 * 由服务端路由 /api/world/gm-tick 调用
 *
 * 返回格式：
 * {
 *   type:     'rumor'|'encounter'|'revelation'|'complication'|'opportunity'|'threat',
 *   priority: 0-10,
 *   headline: string,          // 简短标题（GM 介入提示文本）
 *   trigger:  'immediate'|'next_npc'|'next_zone'|'next_battle',
 *   content: {
 *     // 根据 type 不同，content 结构不同
 *     // rumor:     { npcId?, text }
 *     // encounter: { characterName, desc, dialogOpener }
 *     // revelation:{ subject, fact, emotion }
 *     // complication: { questId?, twist, consequence }
 *     // opportunity: { itemName?, desc, location }
 *     // threat: { enemyName?, urgency, countdown }
 *   }
 * }
 */
export async function generateGMHook({
  worldConfig, playerState, eventLog,
  currentZoneId, worldState, narrativeContext,
  timeContext, recentHookTypes = [],
  apiKey, _forceHookType = null
}) {
  // 构建 GM 系统提示
  const systemPrompt = `你是一位经验丰富的 TRPG 地下城主（DM/GM），正在主持一个 AI 驱动的开放世界 RPG 游戏。
你的职责是持续观察玩家的行动，在合适的时机主动向玩家"抛出"情节钩子，让故事保持张力和惊喜。

你抛出的钩子应该：
1. 与当前世界主题和玩家位置高度相关
2. 推动主线或支线剧情，或制造有趣的叙事张力
3. 考虑玩家当前的状态（HP、等级、已完成的任务）
4. 不要重复最近已注入的钩子类型: ${recentHookTypes.join(', ') || '（无限制）'}

返回格式必须是合法 JSON：
{
  "type": "rumor|encounter|revelation|complication|opportunity|threat",
  "priority": 1-10,
  "headline": "一句话描述（20字以内）",
  "trigger": "immediate|next_npc|next_zone|next_battle",
  "shouldInject": true,
  "content": { ... }
}

如果当前时机不适合注入钩子，返回：{ "shouldInject": false }`

  const userPrompt = `
【世界主题】${worldConfig.theme} - ${worldConfig.description || ''}
${timeContext ? `【当前时间】${timeContext}` : ''}
【玩家位置】区域: ${currentZoneId}
【玩家状态】HP ${playerState.hp}/${playerState.maxHp}，等级 ${playerState.level || 1}，金币 ${playerState.gold || 0}
【已访问区域】${(worldState.visitedZones || []).join('、') || '（仅起点）'}
【最近事件】
${(eventLog || []).slice(-8).join('\n') || '（刚开始冒险）'}
${narrativeContext ? `【叙事背景】\n${narrativeContext}` : ''}
${_forceHookType ? `【GM 提示】请优先生成类型: ${_forceHookType}` : ''}

请分析当前局势，决定是否注入钩子，以及注入什么类型的钩子。`.trim()

  const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'glm-4-flash',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: userPrompt }
      ],
      temperature:  0.9,
      max_tokens:   800,
      stream:       false,
      response_format: { type: 'json_object' }
    })
  })

  if (!response.ok) {
    throw new Error(`GM LLM 调用失败: ${response.status}`)
  }

  const data  = await response.json()
  const text  = data.choices?.[0]?.message?.content || '{}'
  let parsed

  try {
    parsed = JSON.parse(text)
  } catch {
    // 尝试提取 JSON
    const match = text.match(/\{[\s\S]+\}/)
    parsed = match ? JSON.parse(match[0]) : null
  }

  if (!parsed?.shouldInject) return null

  // 填充默认值
  return {
    type:     parsed.type     || 'rumor',
    priority: parsed.priority || 3,
    headline: parsed.headline || 'GM 介入',
    trigger:  parsed.trigger  || 'immediate',
    content:  parsed.content  || {},
    injectedAt: Date.now()
  }
}
