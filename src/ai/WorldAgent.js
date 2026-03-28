/**
 * WorldAgent.js
 * AI 开放世界导演：调用 LLM 生成区域内容、NPC 对话、随机事件、任务
 *
 * 核心设计：
 * 1. generateWorldConfig      - 根据玩家输入生成完整世界配置（主题/地图/角色）
 * 2. generateZone             - 动态生成区域（地形描述、NPC列表、可用事件）
 * 3. generateNpcDialog        - 根据玩家历史和 NPC 状态生成动态对话（含记忆）
 * 4. generateNpcDialogStream  - 流式版本（SSE）
 * 5. generateEventOutcome     - 根据玩家选择生成事件结果
 * 6. generateQuestFromNpc     - 根据 NPC 和世界状态生成情境任务
 *
 * 输出格式均为可解析的 JSON，后端缓存到 world_zone_cache 表
 */

// ─────────────────────────────────────────────────────────
// 公共 LLM 调用（GLM）
// ─────────────────────────────────────────────────────────

async function callGlm(apiKey, systemPrompt, userMessage, temperature = 0.85) {
  const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'glm-4-flash',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: userMessage }
      ],
      temperature,
    })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw new Error(err.error?.message || `GLM 请求失败: ${response.status}`)
  }

  const data = await response.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('WorldAgent: LLM 返回内容为空')
  return content
}

/**
 * 解析 LLM 返回的 JSON（容错处理 markdown 代码块）
 */
function parseJsonSafe(raw) {
  // 去掉 markdown 代码块包裹
  const cleaned = raw
    .replace(/^```[\w]*\n?/gm, '')
    .replace(/^```$/gm, '')
    .trim()

  // 提取第一个 JSON 对象或数组
  const firstBrace  = cleaned.indexOf('{')
  const firstBracket = cleaned.indexOf('[')

  let startIdx = -1
  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace <= firstBracket)) startIdx = firstBrace
  else if (firstBracket >= 0) startIdx = firstBracket

  if (startIdx < 0) throw new Error('WorldAgent: LLM 未返回有效 JSON')

  // 找到对应的结束括号
  const openChar  = cleaned[startIdx]
  const closeChar = openChar === '{' ? '}' : ']'
  let depth = 0
  let endIdx = -1
  for (let i = startIdx; i < cleaned.length; i++) {
    if (cleaned[i] === openChar)  depth++
    if (cleaned[i] === closeChar) { depth--; if (depth === 0) { endIdx = i; break } }
  }

  const jsonStr = endIdx >= 0 ? cleaned.slice(startIdx, endIdx + 1) : cleaned.slice(startIdx)
  return JSON.parse(jsonStr)
}

// ─────────────────────────────────────────────────────────
// 1. 生成世界配置
// ─────────────────────────────────────────────────────────

const WORLD_CONFIG_SYSTEM = `你是 AI 开放世界游戏的世界设计师。
根据玩家输入的主题，生成一份完整的世界配置 JSON。

【输出格式】只输出 JSON，不要任何说明。格式如下：
{
  "title": "世界标题",
  "theme": "世界主题关键词（如 cyberpunk / fantasy / wuxia / scifi）",
  "description": "世界观简介（2-3句）",
  "playerName": "主角默认名字",
  "playerClass": "职业（如 剑客 / 黑客 / 侦探）",
  "palette": {
    "bg": "#0a0a1a",
    "accent": "#7ecfff",
    "ground": "#1a2a1a",
    "wall": "#3a2a1a"
  },
  "startZone": "起始区域ID（英文小写，如 village_square）",
  "zones": [
    {
      "id": "village_square",
      "name": "区域名字",
      "type": "town|dungeon|field|forest|cave|city",
      "brief": "区域一句话简介",
      "exits": ["north:forest_path", "east:market"]
    }
  ],
  "globalNpcs": [
    {
      "id": "elder",
      "name": "NPC 名字",
      "role": "角色定位（如 向导 / 商人 / 敌人）",
      "trait": "性格特点（两个词）",
      "relation": 0
    }
  ],
  "startItems": ["基础武器名", "恢复道具名"]
}

【zones 要求】至少 6 个区域，形成有逻辑的地图网络。
【palette】颜色必须符合世界主题风格。`

export async function generateWorldConfig(prompt, apiKey) {
  const raw = await callGlm(
    apiKey,
    WORLD_CONFIG_SYSTEM,
    `请根据以下主题设计世界：${prompt}`,
    0.9
  )
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 2. 生成区域内容
// ─────────────────────────────────────────────────────────

const ZONE_SYSTEM = `你是 AI 开放世界游戏的区域生成器。
根据世界配置和当前区域信息，生成完整的区域内容 JSON。

【输出格式】只输出 JSON：
{
  "atmosphere": "沉浸式氛围描述（2-3句，带感官细节）",
  "landmarks": [
    { "id": "lm_1", "name": "地标名", "desc": "一句话描述", "x": 0.3, "y": 0.4 }
  ],
  "npcs": [
    {
      "id": "npc_id",
      "name": "NPC名字",
      "role": "商人|任务者|敌人|路人|信息者",
      "trait": "性格特点（两个词）",
      "greeting": "NPC初次见面的开口话（一句话，有个性，不要太热情）",
      "secretHint": "NPC隐藏的秘密或动机（一句话，供AI内部参考）",
      "quest": null
    }
  ],
  "events": [
    {
      "id": "evt_1",
      "trigger": "random|enter|interact",
      "title": "事件标题",
      "desc": "事件描述（1-2句，制造张力）",
      "choices": [
        { "text": "选择文字", "type": "combat|skill|explore|flee|negotiate" }
      ]
    }
  ],
  "ambientColor": "#hex颜色（地面/氛围主色）",
  "dangerLevel": 1
}

【规范】
- landmarks 2-4 个，x/y 为 0-1 的归一化坐标
- npcs 1-3 个，每个NPC有自己的秘密动机（secretHint），让对话更有深度
- events 2-4 个，至少含 1 个 random 触发，事件描述要有具体画面感
- dangerLevel 1-5，影响遭遇战频率
- 所有内容必须契合世界主题，避免俗套`

export async function generateZone({ worldConfig, zone, playerState, eventLog, apiKey }) {
  const userMessage = `
【世界主题】${worldConfig.theme} - ${worldConfig.description}

【当前区域】
ID: ${zone.id}
名称: ${zone.name}
类型: ${zone.type}
简介: ${zone.brief}
出口: ${(zone.exits || []).join(', ')}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
职业: ${playerState.class || worldConfig.playerClass}
HP: ${playerState.hp}/${playerState.maxHp}
等级: ${playerState.level || 1}
已访问区域: ${(playerState.visitedZones || []).slice(-5).join(', ') || '无'}
进行中任务: ${(playerState.activeQuests || []).map(q => q.title).join(', ') || '无'}

【近期事件】
${(eventLog || []).slice(-5).join('\n') || '（刚开始冒险）'}

请生成这个区域的完整内容。`.trim()

  const raw = await callGlm(apiKey, ZONE_SYSTEM, userMessage, 0.85)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 3. 生成 NPC 对话（含记忆系统）
// ─────────────────────────────────────────────────────────

const NPC_DIALOG_SYSTEM = `你是 AI 开放世界游戏的 NPC 对话生成器。
根据 NPC 信息、玩家状态、对话历史和 NPC 的记忆，生成有深度的对话。

【输出格式】只输出 JSON：
{
  "lines": [
    { "speaker": "npc名字", "text": "对话内容", "emotion": "neutral|happy|angry|sad|fear|curious|suspicious|relieved|reluctant" }
  ],
  "choices": [
    { "text": "玩家回应选项（简洁，15字以内）", "type": "quest|buy|info|bye|challenge|promise|refuse", "effect": "简述效果" }
  ],
  "relationChange": 0,
  "questProgress": null,
  "itemsForSale": null
}

【对话设计核心原则】
1. NPC 有自己的利益、恐惧、秘密——不只是信息机器
2. 如果 NPC 记得玩家（memories非空），对话必须有所体现：语气不同、主动提起、态度变化
3. 如果玩家有与该NPC相关的任务，NPC应主动问进展或有所暗示
4. 选项要有道德重量：可以是承诺、拒绝、质疑，而不只是"接受任务/告别"
5. questProgress: null 或 { questId, advance: true/false, note: "进展描述" }（仅当对话推进了任务）
6. relationChange 基于这次对话的实际互动，范围 -15 到 +15
7. 如果是商人，itemsForSale: [{ name, price, desc }]`

export async function generateNpcDialog({ worldConfig, npc, playerState, dialogHistory, npcMemories, activeQuests, apiKey }) {
  const memoriesText = (npcMemories || []).length > 0
    ? npcMemories.slice(-4).map(m => `- ${m}`).join('\n')
    : '（首次相遇）'

  const activeQuestText = (activeQuests || []).filter(q => q.npcId === npc.id || q.relatedNpcs?.includes(npc.id)).length > 0
    ? (activeQuests).filter(q => q.npcId === npc.id || q.relatedNpcs?.includes(npc.id))
        .map(q => `[${q.status}] ${q.title}: ${q.desc}`).join('\n')
    : '无'

  const userMessage = `
【世界主题】${worldConfig.theme}

【NPC 信息】
名字: ${npc.name}
角色: ${npc.role}
性格: ${npc.trait || '普通'}
NPC的秘密动机: ${npc.secretHint || '未知'}
好感度: ${npc.relation || 0}
初次台词: ${npc.greeting || '……'}

【NPC 对玩家的记忆】
${memoriesText}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
等级: ${playerState.level || 1}
与该NPC相关的任务: ${activeQuestText}
携带物品: ${(playerState.items || []).slice(0, 5).join(', ') || '无'}

【本次对话历史（最近8条）】
${(dialogHistory || []).slice(-8).map(d => `${d.speaker}: ${d.text}`).join('\n') || '（刚开始对话）'}

请续接对话，记住NPC的性格和秘密，让回应有层次感。`.trim()

  const raw = await callGlm(apiKey, NPC_DIALOG_SYSTEM, userMessage, 0.85)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 3b. 流式生成 NPC 对话（SSE 场景用）
// ─────────────────────────────────────────────────────────

/**
 * 流式生成 NPC 对话，返回完整 JSON 字符串（通过异步迭代器逐块 yield）
 * 供服务端 SSE 路由使用：
 *   for await (const chunk of generateNpcDialogStream(...)) { res.write(chunk) }
 *
 * 协议：每个 SSE data 行格式
 *   data: {"type":"delta","text":"..."}\n\n   — 增量文本
 *   data: {"type":"done","result":{...}}\n\n  — 完整解析结果（流结束时）
 *   data: {"type":"error","msg":"..."}\n\n    — 错误
 */
export async function* generateNpcDialogStream({ worldConfig, npc, playerState, dialogHistory, npcMemories, activeQuests, timeContext, crossZoneContext, apiKey }) {
  const memoriesText = (npcMemories || []).length > 0
    ? npcMemories.slice(-6).map(m => `- ${m}`).join('\n')
    : '（首次相遇）'

  const activeQuestText = (activeQuests || []).filter(q => q.npcId === npc.id || (q.relatedNpcs || []).includes(npc.id)).length > 0
    ? (activeQuests).filter(q => q.npcId === npc.id || (q.relatedNpcs || []).includes(npc.id))
        .map(q => `[${q.status}] ${q.title}: ${q.desc}`).join('\n')
    : '无'

  const userMessage = `
【世界主题】${worldConfig.theme}
【当前时间】${timeContext || ''}

【NPC 信息】
名字: ${npc.name}
角色: ${npc.role}
性格: ${npc.trait || '普通'}
NPC的秘密动机: ${npc.secretHint || '未知'}
好感度: ${npc.relation || 0}
初次台词: ${npc.greeting || '……'}

【NPC 对玩家的记忆】
${memoriesText}

【世界动态（影响周围的跨区域事件）】
${crossZoneContext || '（无可道风声）'}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
等级: ${playerState.level || 1}
与该NPC相关的任务: ${activeQuestText}
携带物品: ${(playerState.items || []).slice(0, 5).join(', ') || '无'}

【本次对话历史（最近8条）】
${(dialogHistory || []).slice(-8).map(d => `${d.speaker}: ${d.text}`).join('\n') || '（刚开始对话）'}

请续接对话。如果当前是夜晚或清晨，NPC可能情绪有迹象或更加警惕。如果周围发生了重要事件，NPC会提及这些事情。`.trim()

  const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model:  'glm-4-flash',
      stream: true,
      messages: [
        { role: 'system', content: NPC_DIALOG_SYSTEM },
        { role: 'user',   content: userMessage }
      ],
      temperature: 0.82,
    })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    yield `data: ${JSON.stringify({ type: 'error', msg: err.error?.message || `GLM 请求失败: ${response.status}` })}\n\n`
    return
  }

  // 逐块读取 SSE 流
  const reader  = response.body.getReader()
  const decoder = new TextDecoder()
  let   buffer  = ''   // 未解析完的行缓冲
  let   fullRaw = ''   // 累积完整原始文本，用于最终 JSON 解析

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })

    // 按行切割处理 SSE 数据
    const lines = buffer.split('\n')
    buffer = lines.pop()  // 最后一行可能不完整，留到下次

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed === 'data: [DONE]') continue
      if (!trimmed.startsWith('data:')) continue

      try {
        const chunk = JSON.parse(trimmed.slice(5).trim())
        const delta = chunk.choices?.[0]?.delta?.content
        if (delta) {
          fullRaw += delta
          // 实时推送增量文本给客户端
          yield `data: ${JSON.stringify({ type: 'delta', text: delta })}\n\n`
        }
      } catch {
        // 忽略无法解析的行
      }
    }
  }

  // 流结束：解析完整 JSON 并推送 done 事件
  try {
    const result = parseJsonSafe(fullRaw)
    yield `data: ${JSON.stringify({ type: 'done', result })}\n\n`
  } catch (e) {
    yield `data: ${JSON.stringify({ type: 'error', msg: `JSON 解析失败: ${e.message}`, raw: fullRaw.slice(0, 200) })}\n\n`
  }
}

// ─────────────────────────────────────────────────────────
// 4. 生成事件结果
// ─────────────────────────────────────────────────────────

const EVENT_OUTCOME_SYSTEM = `你是 AI 开放世界游戏的事件裁判。
根据事件内容和玩家选择，生成戏剧化的事件结果。

【输出格式】只输出 JSON：
{
  "narrative": "事件经过描述（2-4句，生动有画面感，结果应合理而非总是好/坏）",
  "outcome": "success|failure|partial|escape|twist",
  "effects": {
    "hpChange": 0,
    "goldChange": 0,
    "expChange": 0,
    "itemsGained": [],
    "itemsLost": [],
    "flagsSet": [],
    "relationChanges": {}
  },
  "followUp": null,
  "summary": "一句话事件摘要（用于存入事件日志）"
}

【规范】
- narrative 根据 outcome 调整情绪基调，twist 表示意外反转
- hpChange 负数=受伤，combat 类型失败通常 -10 到 -30
- goldChange 正数=获得，负数=失去；negotiate 成功可获得更多
- expChange 0-50，成功获得更多，partial 减半
- outcome "twist" 表示出乎意料的结果（可能好也可能坏）
- summary 简洁，用第三人称（"玩家xxx"）`

export async function generateEventOutcome({ worldConfig, event, choice, playerState, apiKey }) {
  const userMessage = `
【世界主题】${worldConfig.theme}

【事件】
标题: ${event.title}
描述: ${event.desc}

【玩家选择】
${choice.text}（类型: ${choice.type}）

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
职业: ${playerState.class || worldConfig.playerClass}
HP: ${playerState.hp}/${playerState.maxHp}
等级: ${playerState.level || 1}
携带物品: ${(playerState.items || []).join(', ') || '无'}

请生成这个选择的结果，结果要有合理性，偶尔可以有反转。`.trim()

  const raw = await callGlm(apiKey, EVENT_OUTCOME_SYSTEM, userMessage, 0.9)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 5. 生成关卡战斗描述（用于 Phaser 战斗场景的 ctx）
// ─────────────────────────────────────────────────────────

export async function generateCombatCtx({ worldConfig, zone, enemy, playerState, apiKey }) {
  const system = `你是战斗描述生成器。根据场景生成简洁的战斗上下文 JSON。
只输出 JSON：
{
  "difficulty": "easy|normal|hard",
  "enemyHint": "敌人外观描述（20字以内）",
  "sceneDesc": "战斗场景描述（15字以内）",
  "lastDialogue": "战斗开场旁白（一句话）",
  "reward": "奖励标识（如 gold_50 / ancient_key）"
}`

  const msg = `世界：${worldConfig.theme} | 区域：${zone.name} | 敌人：${enemy} | 玩家等级：${playerState.level || 1}`
  const raw = await callGlm(apiKey, system, msg, 0.7)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 6. 从情境生成任务（非俗套的 NPC 任务系统）
// ─────────────────────────────────────────────────────────

const QUEST_SYSTEM = `你是 AI 游戏的任务设计师。
根据 NPC 的背景、世界状态和玩家当前处境，生成一个情境化的任务。

【任务设计原则】
- 任务必须有具体原因（为什么是玩家？为什么现在？）
- 不要俗套的"去杀X个怪/收集X个材料"，要有叙事意义
- 任务可以有道德模糊性——没有绝对的对与错
- 完成方式可以多元：可以正面解决、迂回规避、甚至拒绝执行
- 奖励不一定是金币，可以是信息、人脉、或只是良心安慰

【输出格式】只输出 JSON：
{
  "id": "quest_唯一标识（英文下划线）",
  "title": "任务标题（10字以内，有张力）",
  "desc": "任务描述（2-3句，说清楚背景、目标、为什么玩家需要关心）",
  "giver": "任务发布者NPC名字",
  "npcId": "NPC的id",
  "objective": "具体目标描述（1句话，明确可操作）",
  "type": "find|deliver|investigate|negotiate|protect|choice",
  "moralNote": "道德提示（可能的两难困境，或留空）",
  "stages": [
    { "id": "stage_1", "desc": "阶段描述", "hint": "可选线索提示" }
  ],
  "reward": {
    "gold": 0,
    "exp": 30,
    "item": null,
    "relationChange": 10,
    "specialNote": "特殊奖励说明（如：获得某人信任/解锁某个区域/知道了某个秘密）"
  },
  "consequence": "如果玩家失败或拒绝，会发生什么（一句话）",
  "relatedZones": [],
  "relatedNpcs": [],
  "timeLimit": null
}`

export async function generateQuestFromNpc({ worldConfig, npc, playerState, worldState, zone, eventLog, apiKey }) {
  const userMessage = `
【世界主题】${worldConfig.theme} - ${worldConfig.description}

【任务发布 NPC】
名字: ${npc.name}
角色: ${npc.role}
性格: ${npc.trait || '普通'}
隐藏动机: ${npc.secretHint || '未知'}
与玩家好感度: ${npc.relation || 0}

【当前区域】
区域: ${zone.name}（${zone.type}）
危险等级: ${zone.dangerLevel || 1}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
职业: ${playerState.class || worldConfig.playerClass}
等级: ${playerState.level || 1}
已完成任务: ${(playerState.completedQuests || []).slice(-3).join(', ') || '无'}
进行中任务: ${(playerState.activeQuests || []).map(q => q.title).join(', ') || '无'}

【近期世界事件】
${(eventLog || []).slice(-4).join('\n') || '（刚开始冒险）'}

【全局标记】
${(worldState?.flags || []).slice(-5).join(', ') || '无'}

请生成一个与这个NPC性格、处境紧密相关的情境任务。任务要有真实的叙事逻辑。`.trim()

  const raw = await callGlm(apiKey, QUEST_SYSTEM, userMessage, 0.88)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 7. 生成叙事大纲（主线剧情骨架 + 世界事件时间轴）
// ─────────────────────────────────────────────────────────

const NARRATIVE_ARC_SYSTEM = `你是 AI 开放世界游戏的首席编剧。
根据世界配置，生成一份完整的「叙事大纲」作为游戏的隐形剧情骨架。

【设计理念】
- 大纲是骨架，不是剧本——它定义「将会发生什么」，而不是「具体怎么发生」
- 玩家不会直接看到大纲，但世界里的 NPC、事件、区域都会根据大纲的当前阶段来生成
- 玩家的行为（任务、战斗、对话选择）会推进大纲进展
- 大纲应有悬念、反转、道德困境，让世界感觉有重量

【输出格式】只输出 JSON：
{
  "title": "主线故事标题",
  "logline": "一句话概括整个故事（内核冲突+赌注）",
  "acts": [
    {
      "id": "act_1",
      "name": "幕名（如：混乱的起点）",
      "phase": 1,
      "summary": "这一幕的叙事目标（玩家需要理解/完成什么，2-3句）",
      "trigger": "进入这一幕的条件（如：完成任意2个支线、到达某区域、首次与某NPC对话）",
      "worldChange": "这一幕激活后世界有何可见变化（NPC态度、区域状态、新出现的威胁）",
      "keyNpcId": "这一幕的核心 NPC id（可以是 worldConfig.globalNpcs 里的）",
      "flagsSet": ["act1_started"],
      "completionHint": "玩家完成这一幕的标志（1句话，供LLM判断）"
    }
  ],
  "antagonist": {
    "id": "villain_id",
    "name": "主要对手名字",
    "motivation": "动机（为什么这么做？）",
    "method": "手段（如何制造威胁？）",
    "secretWeakness": "弱点（玩家需要发现的，供后期剧情用）",
    "revealAct": 2
  },
  "worldEvents": [
    {
      "id": "we_1",
      "name": "世界事件名",
      "triggerAct": 1,
      "desc": "事件描述（这个事件对世界意味着什么，1-2句）",
      "zoneEffect": "影响哪些区域或NPC（一句话）",
      "playerHook": "玩家为什么会在乎这个事件（利益/威胁/好奇）"
    }
  ],
  "factions": [
    {
      "id": "faction_id",
      "name": "势力名",
      "stance": "友好|中立|敌对",
      "goal": "这个势力想要什么（1句话）",
      "keyNpcIds": []
    }
  ],
  "mainQuestChain": [
    {
      "id": "mq_1",
      "title": "主线任务标题",
      "act": 1,
      "objective": "具体目标（可操作，1句话）",
      "rewardHint": "完成后玩家得到什么（信息/物品/人脉）",
      "unlocksMQ": "mq_2"
    }
  ],
  "endings": [
    {
      "id": "ending_good",
      "name": "结局名",
      "condition": "达成条件",
      "desc": "结局描述（2句）"
    }
  ]
}

【规范】
- acts 3-5幕，弧线完整：困境→探索→危机→高潮→尾声
- worldEvents 3-5个，每幕至少1个，随剧情推进影响世界
- factions 2-3个势力，有相互矛盾的利益
- mainQuestChain 每幕1-2个主线任务，链式解锁
- endings 至少2种结局（好/坏，或多种道德选择结局）
- 所有内容必须契合世界主题，保持内部逻辑一致`

export async function generateNarrativeArc(worldConfig, apiKey) {
  const userMessage = `
【世界配置】
标题: ${worldConfig.title}
主题: ${worldConfig.theme}
世界观: ${worldConfig.description}
玩家职业: ${worldConfig.playerClass}
起始区域: ${worldConfig.startZone}
区域列表: ${(worldConfig.zones || []).map(z => `${z.name}(${z.type})`).join('、')}
全局NPC: ${(worldConfig.globalNpcs || []).map(n => `${n.name}(${n.role})`).join('、')}

请基于这个世界设计一份完整的叙事大纲。大纲要有内在张力和主题深度，让玩家在探索中自然发现故事脉络。`.trim()

  const raw = await callGlm(apiKey, NARRATIVE_ARC_SYSTEM, userMessage, 0.88)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 8. 根据叙事大纲推进当前剧情阶段
// ─────────────────────────────────────────────────────────

/**
 * 判断玩家是否满足进入下一幕的条件，并返回应激活的新幕次
 * @param {object} narrativeArc   - 完整叙事大纲
 * @param {object} worldState     - 当前世界状态 { flags, visitedZones, ... }
 * @param {object} playerState    - 玩家状态 { completedQuests, activeQuests, level, ... }
 * @returns {{ advancedToAct: number|null, newFlags: string[] }}
 */
export function evaluateNarrativeProgress(narrativeArc, worldState, playerState) {
  if (!narrativeArc?.acts?.length) return { advancedToAct: null, newFlags: [] }

  const flags = new Set(worldState?.flags || [])
  const completedQuests = new Set((playerState?.completedQuests || []))
  const visitedZones = new Set((playerState?.visitedZones || worldState?.visitedZones || []))
  const currentActId = worldState?.currentActId || narrativeArc.acts[0]?.id

  // 找到当前幕次索引
  const currentActIdx = narrativeArc.acts.findIndex(a => a.id === currentActId)
  if (currentActIdx < 0 || currentActIdx >= narrativeArc.acts.length - 1) {
    return { advancedToAct: null, newFlags: [] }
  }

  const nextAct = narrativeArc.acts[currentActIdx + 1]
  const newFlags = []

  // 检查当前幕的 flagsSet 是否已设置（标志该幕已完成）
  const currentAct = narrativeArc.acts[currentActIdx]
  const actCompletionFlag = `${currentAct.id}_completed`

  // 自动推进逻辑：检查主线任务链
  const currentActQuests = (narrativeArc.mainQuestChain || [])
    .filter(q => q.act === currentAct.phase || q.act === currentActIdx + 1)

  const allActQuestsCompleted = currentActQuests.length > 0
    ? currentActQuests.every(q => completedQuests.has(q.id))
    : false

  // 如果该幕的主线任务全部完成，或已有完成标记，推进到下一幕
  if (allActQuestsCompleted || flags.has(actCompletionFlag)) {
    newFlags.push(`${nextAct.id}_started`)
    // 激活该幕的 flagsSet
    if (nextAct.flagsSet) nextAct.flagsSet.forEach(f => newFlags.push(f))
    return { advancedToAct: currentActIdx + 2, newFlags, nextActId: nextAct.id }
  }

  return { advancedToAct: null, newFlags: [] }
}

/**
 * 从大纲中提取当前阶段的上下文摘要（注入到 zone/NPC/event prompt）
 * @param {object} narrativeArc
 * @param {object} worldState  - 含 currentActId, flags
 * @returns {string}           - 简洁的叙事上下文文本
 */
export function getNarrativeContext(narrativeArc, worldState) {
  if (!narrativeArc?.acts?.length) return ''

  const flags = new Set(worldState?.flags || [])
  const currentActId = worldState?.currentActId || narrativeArc.acts[0]?.id
  const currentAct = narrativeArc.acts.find(a => a.id === currentActId)
    || narrativeArc.acts[0]

  const antagonist = narrativeArc.antagonist
  const activeWorldEvents = (narrativeArc.worldEvents || [])
    .filter(e => {
      const triggerPhase = e.triggerAct
      const currentPhase = currentAct?.phase || 1
      return triggerPhase <= currentPhase
    })
    .slice(-3)

  const activeFactions = (narrativeArc.factions || [])
    .map(f => `${f.name}（${f.stance}）: ${f.goal}`)
    .join('；')

  const pendingMainQuests = (narrativeArc.mainQuestChain || [])
    .filter(q => {
      const qPhase = q.act
      const currentPhase = currentAct?.phase || 1
      return qPhase === currentPhase && !flags.has(`${q.id}_completed`)
    })
    .map(q => `[主线] ${q.title}: ${q.objective}`)
    .join('\n')

  return `
【当前故事阶段: ${currentAct.name}（第${currentAct.phase}幕/共${narrativeArc.acts.length}幕）】
主线：${narrativeArc.logline || ''}
本幕目标：${currentAct.summary}
本幕世界变化：${currentAct.worldChange}

【主要对手】${antagonist ? `${antagonist.name} — ${antagonist.motivation}` : '（尚未揭示）'}

【当前活跃的世界事件】
${activeWorldEvents.map(e => `- ${e.name}: ${e.desc}`).join('\n') || '（暂无）'}

【势力格局】${activeFactions || '（未知）'}

【待完成主线任务】
${pendingMainQuests || '（暂无，继续探索）'}`.trim()
}

// ─────────────────────────────────────────────────────────
// 2b. 流式生成区域内容（SSE）
// ─────────────────────────────────────────────────────────

/**
 * 流式生成区域内容
 * 协议：
 *   data: {"type":"delta","text":"..."}\n\n   — 增量文本
 *   data: {"type":"partial","result":{...}}\n\n — 部分结果（可用于先渲染）
 *   data: {"type":"done","result":{...}}\n\n  — 完整结果
 *   data: {"type":"error","msg":"..."}\n\n    — 错误
 */
export async function* generateZoneStream({ worldConfig, zone, playerState, eventLog, narrativeContext, timeContext, crossZoneContext, apiKey }) {
  const userMessage = `
【世界主题】${worldConfig.theme} - ${worldConfig.description}
${timeContext ? `【当前时间】${timeContext}` : ''}

【当前区域】
ID: ${zone.id}
名称: ${zone.name}
类型: ${zone.type}
简介: ${zone.brief}
出口: ${(zone.exits || []).join(', ')}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
职业: ${playerState.class || worldConfig.playerClass}
HP: ${playerState.hp}/${playerState.maxHp}
等级: ${playerState.level || 1}
已访问区域: ${(playerState.visitedZones || []).slice(-5).join(', ') || '无'}
进行中任务: ${(playerState.activeQuests || []).map(q => q.title).join(', ') || '无'}

【近期事件】
${(eventLog || []).slice(-5).join('\n') || '（刚开始冒险）'}

${crossZoneContext ? `【世界动态（影响此地的跨区域事件）】\n${crossZoneContext}` : ''}

${narrativeContext ? `【叙事上下文】\n${narrativeContext}` : ''}

请生成这个区域的完整内容。如果当前时间是夜晚，区域描述应更阴暗，某些事件概率调整。如果有世界动态，NPC 台词或区域状态应有所体现。`.trim()

  const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model:  'glm-4-flash',
      stream: true,
      messages: [
        { role: 'system', content: ZONE_SYSTEM },
        { role: 'user',   content: userMessage }
      ],
      temperature: 0.85,
    })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    yield `data: ${JSON.stringify({ type: 'error', msg: err.error?.message || `GLM 请求失败: ${response.status}` })}\n\n`
    return
  }

  const reader  = response.body.getReader()
  const decoder = new TextDecoder()
  let   buffer  = ''
  let   fullRaw = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed === 'data: [DONE]') continue
      if (!trimmed.startsWith('data:')) continue

      try {
        const chunk = JSON.parse(trimmed.slice(5).trim())
        const delta = chunk.choices?.[0]?.delta?.content
        if (delta) {
          fullRaw += delta
          yield `data: ${JSON.stringify({ type: 'delta', text: delta })}\n\n`
        }
      } catch {}
    }
  }

  // 流结束：解析完整 JSON
  try {
    const result = parseJsonSafe(fullRaw)
    yield `data: ${JSON.stringify({ type: 'done', result })}\n\n`
  } catch (e) {
    yield `data: ${JSON.stringify({ type: 'error', msg: `JSON 解析失败: ${e.message}`, raw: fullRaw.slice(0, 200) })}\n\n`
  }
}
