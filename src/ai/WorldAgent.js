/**
 * WorldAgent.js
 * AI 开放世界导演：调用 LLM 生成区域内容、NPC 对话、随机事件
 *
 * 核心设计：
 * 1. generateWorldConfig  - 根据玩家输入生成完整世界配置（主题/地图/角色）
 * 2. generateZone         - 动态生成区域（地形描述、NPC列表、可用事件）
 * 3. generateNpcDialog    - 根据玩家历史和 NPC 状态生成动态对话
 * 4. generateEventOutcome - 根据玩家选择生成事件结果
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
      "role": "商人|任务者|敌人|路人",
      "greeting": "NPC初次见面的开口话（一句话，有个性）",
      "quest": null,
      "shopItems": null
    }
  ],
  "events": [
    {
      "id": "evt_1",
      "trigger": "random|enter|interact",
      "title": "事件标题",
      "desc": "事件描述（1-2句）",
      "choices": [
        { "text": "选择文字", "type": "combat|skill|explore|flee" }
      ]
    }
  ],
  "ambientColor": "#hex颜色（地面/氛围主色）",
  "dangerLevel": 1
}

【规范】
- landmarks 2-4 个，x/y 为 0-1 的归一化坐标
- npcs 1-3 个，role 影响 NPC 图标和行为
- events 2-4 个，至少含 1 个 random 触发
- dangerLevel 1-5，影响遭遇战频率
- 所有文字必须契合世界主题和玩家当前状态`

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
已访问区域: ${(playerState.visitedZones || []).join(', ') || '无'}

【近期事件】
${(eventLog || []).slice(-5).join('\n') || '（刚开始冒险）'}

请生成这个区域的完整内容。`.trim()

  const raw = await callGlm(apiKey, ZONE_SYSTEM, userMessage, 0.85)
  return parseJsonSafe(raw)
}

// ─────────────────────────────────────────────────────────
// 3. 生成 NPC 对话
// ─────────────────────────────────────────────────────────

const NPC_DIALOG_SYSTEM = `你是 AI 开放世界游戏的 NPC 对话生成器。
根据 NPC 信息、玩家状态和对话历史，生成自然的多轮对话。

【输出格式】只输出 JSON：
{
  "lines": [
    { "speaker": "npc名字", "text": "对话内容", "emotion": "neutral|happy|angry|sad|fear|curious" }
  ],
  "choices": [
    { "text": "玩家回应选项", "type": "quest|buy|info|bye|challenge", "effect": "简述效果" }
  ],
  "relationChange": 0,
  "questUnlocked": null,
  "itemsForSale": null
}

【规范】
- lines 1-3 条（NPC 主动说的话），有情绪变化
- choices 2-4 个，类型影响后续剧情
- relationChange 范围 -10 到 +10
- questUnlocked: null 或 { id, title, desc, reward }
- itemsForSale: null 或 [{ name, price, desc }]（商人时使用）`

export async function generateNpcDialog({ worldConfig, npc, playerState, dialogHistory, apiKey }) {
  const userMessage = `
【世界主题】${worldConfig.theme}

【NPC 信息】
名字: ${npc.name}
角色: ${npc.role}
性格: ${npc.trait || '普通'}
玩家与该 NPC 的好感度: ${npc.relation || 0}
NPC 初次台词: ${npc.greeting || '……'}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
等级: ${playerState.level || 1}
完成任务: ${(playerState.completedQuests || []).join(', ') || '无'}
携带物品: ${(playerState.items || []).join(', ') || '无'}

【对话历史（最近6条）】
${(dialogHistory || []).slice(-6).map(d => `${d.speaker}: ${d.text}`).join('\n') || '（首次对话）'}

请根据对话历史续接，尤其注意玩家最后说的话并给出合理回应。`.trim()

const raw = await callGlm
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
export async function* generateNpcDialogStream({ worldConfig, npc, playerState, dialogHistory, apiKey }) {
  const userMessage = `
【世界主题】${worldConfig.theme}

【NPC 信息】
名字: ${npc.name}
角色: ${npc.role}
性格: ${npc.trait || '普通'}
玩家与该 NPC 的好感度: ${npc.relation || 0}
NPC 初次台词: ${npc.greeting || '……'}

【玩家状态】
名字: ${playerState.name || worldConfig.playerName}
等级: ${playerState.level || 1}
完成任务: ${(playerState.completedQuests || []).join(', ') || '无'}
携带物品: ${(playerState.items || []).join(', ') || '无'}

【对话历史（最近6条）】
${(dialogHistory || []).slice(-6).map(d => `${d.speaker}: ${d.text}`).join('\n') || '（首次对话）'}

请根据对话历史续接，尤其注意玩家最后说的话并给出合理回应。`.trim()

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
      temperature: 0.8,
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
  "narrative": "事件经过描述（2-4句，生动有画面感）",
  "outcome": "success|failure|partial|escape",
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
- narrative 描述必须根据 outcome 调整情绪基调
- hpChange 负数=受伤，combat 类型失败通常 -10 到 -30
- goldChange 正数=获得，负数=失去
- expChange 0-50，成功获得更多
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

请生成这个选择的结果。`.trim()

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
