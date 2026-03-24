/**
 * gameSceneAgent.js (v2 - DSL Mode)
 *
 * 让 LLM 只输出轻量级 BattleDSL JSON（约 80-120 tokens），
 * 由 BattleDSLRuntime 在前端编译为完整 Phaser Scene。
 *
 * Token 消耗对比：
 *   v1 (代码生成): System Prompt ~1200 + Output ~1200 = ~2400 tokens
 *   v2 (DSL):      System Prompt ~250  + Output ~100  = ~350 tokens
 */

import { dslToSceneCode } from '../game/BattleDSLRuntime.js'

// ─────────────────────────────────────────────────────────
// DSL 生成 Prompt（极度精简）
// ─────────────────────────────────────────────────────────

const DSL_SYSTEM_PROMPT = `你是游戏战斗场景配置生成器。根据剧情输出一个 JSON 对象。

【BattleDSL Schema】
{
  "type":   "turn"|"qte"|"parry"|"combo"|"survive",
  "theme":  "cyber"|"fantasy"|"wuxia"|"scifi"|"dark",
  "arena":  "city"|"ruins"|"dungeon"|"forest"|"void",
  "enemy": { "name":"敌人名", "shape":"human"|"beast"|"mech"|"ghost"|"boss", "hp":1.0, "atk":1.0, "special":null|"shield"|"regen" },
  "win":    "deplete"|"survive"|"escape",
  "rounds": null,
  "open":   "开场台词",
  "win_line":  "胜利台词",
  "lose_line": "失败台词"
}

【字段说明】
- type: turn=回合制, qte=快速反应, parry=弹反, combo=连击, survive=生存
- theme: 视觉主题 (cyber=霓虹蓝, fantasy=暖金, wuxia=水墨, scifi=绿科技, dark=暗紫)
- arena: 场地背景
- enemy.shape: 敌人形态
- enemy.hp: 血量倍率 0.5-3.0
- enemy.atk: 攻击倍率 0.5-2.0
- enemy.special: 特殊能力 (shield=护盾减伤, regen=回血)
- win: 胜利条件 (deplete=清空血量, survive=存活N回合)
- rounds: survive 时需要的回合数
- open/win_line/lose_line: 各≤20字

【输出规则】
只输出一行 JSON，无 markdown、无注释、无换行。`

const DSL_USER_TEMPLATE = `故事：{storyTitle}
世界观：{worldTheme}
场景：{sceneDesc}
敌人：{enemyHint}
难度：{difficulty}
前文：{lastDialogue}

请输出 BattleDSL JSON。`

// ─────────────────────────────────────────────────────────
// 调用 GLM API
// ─────────────────────────────────────────────────────────

async function callGlm(apiKey, systemPrompt, userMessage) {
  const response = await fetch('https://open.bigmodel.cn/api/coding/paas/v4/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'glm-5',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ],
      temperature: 0.7,
    })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw new Error(err.error?.message || `GLM 请求失败: ${response.status}`)
  }

  const data = await response.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('GameScene Agent 返回内容为空')
  return content
}

// ─────────────────────────────────────────────────────────
// 主函数：生成 DSL JSON
// ─────────────────────────────────────────────────────────

/**
 * 生成 BattleDSL JSON
 * @param {object} ctx - 战斗上下文
 * @param {string} apiKey - GLM API Key
 * @returns {Promise<object>} dsl - 解析后的 DSL 对象
 */
export async function generateBattleDSL(ctx, apiKey) {
  const userMessage = DSL_USER_TEMPLATE
    .replace('{storyTitle}', ctx.storyTitle || '未命名')
    .replace('{worldTheme}', ctx.worldTheme || '现代')
    .replace('{sceneDesc}', ctx.sceneDesc || '未知场景')
    .replace('{enemyHint}', ctx.enemyHint || '敌人')
    .replace('{difficulty}', ctx.difficulty || 'normal')
    .replace('{lastDialogue}', (ctx.lastDialogue || '').slice(0, 100))

  const rawOutput = await callGlm(apiKey, DSL_SYSTEM_PROMPT, userMessage)

  // 解析 JSON（可能包含 markdown 代码块）
  let jsonStr = rawOutput.trim()
  if (jsonStr.startsWith('```')) {
    jsonStr = jsonStr.replace(/^```json?\n?/i, '').replace(/\n?```$/m, '')
  }

  try {
    const dsl = JSON.parse(jsonStr)
    // 验证必要字段
    if (!dsl.type) dsl.type = 'turn'
    if (!dsl.theme) dsl.theme = 'cyber'
    if (!dsl.arena) dsl.arena = 'city'
    if (!dsl.enemy) dsl.enemy = { name: ctx.enemyHint || '敌人', shape: 'human', hp: 1, atk: 1, special: null }
    return dsl
  } catch (e) {
    console.error('[GameSceneAgent] DSL 解析失败:', e.message, '\n原始输出:', rawOutput)
    // 返回默认 DSL
    return {
      type: 'turn',
      theme: 'cyber',
      arena: 'city',
      enemy: { name: ctx.enemyHint || '敌人', shape: 'human', hp: 1, atk: 1, special: null },
      win: 'deplete',
      open: ctx.lastDialogue || '战斗开始！',
      win_line: '胜利！',
      lose_line: '失败…'
    }
  }
}

/**
 * DSL → Scene Code（供前端直接调用）
 */
export function dslToScene(dsl, ctx) {
  return dslToSceneCode(dsl, ctx)
}

// ─────────────────────────────────────────────────────────
// 兼容旧接口：generateGameScene
// ─────────────────────────────────────────────────────────

/**
 * 生成 Phaser Scene 代码（兼容旧调用方式）
 * @param {object} ctx - 战斗上下文
 * @param {string} apiKey - GLM API Key
 * @returns {Promise<string>} sceneCode - 可执行的 JS 函数体字符串
 */
export async function generateGameScene(ctx, apiKey) {
  const dsl = await generateBattleDSL(ctx, apiKey)
  return dslToSceneCode(dsl, ctx)
}

// ─────────────────────────────────────────────────────────
// 内置模板（零延迟，当缓存未命中时使用）
// ─────────────────────────────────────────────────────────

const BATTLE_TEMPLATES = {
  cyber_turn: {
    type: 'turn', theme: 'cyber', arena: 'city',
    enemy: { name: '机械守卫', shape: 'mech', hp: 1.2, atk: 1.0, special: 'shield' },
    win: 'deplete', open: '你无处可逃', win_line: '系统已瓦解', lose_line: '连接中断…'
  },
  fantasy_turn: {
    type: 'turn', theme: 'fantasy', arena: 'dungeon',
    enemy: { name: '哥布林', shape: 'beast', hp: 0.8, atk: 0.9, special: null },
    win: 'deplete', open: '入侵者！', win_line: '胜利！', lose_line: '倒下了…'
  },
  wuxia_parry: {
    type: 'parry', theme: 'wuxia', arena: 'ruins',
    enemy: { name: '暗影刺客', shape: 'human', hp: 1.0, atk: 1.2, special: null },
    win: 'deplete', open: '剑出鞘', win_line: '一击必杀', lose_line: '技不如人…'
  },
  scifi_qte: {
    type: 'qte', theme: 'scifi', arena: 'void',
    enemy: { name: '异星生物', shape: 'ghost', hp: 1.0, atk: 1.0, special: null },
    win: 'deplete', open: '危险信号', win_line: '分析完成', lose_line: '信号丢失…'
  },
  dark_survive: {
    type: 'survive', theme: 'dark', arena: 'dungeon',
    enemy: { name: '暗影之王', shape: 'boss', hp: 2.0, atk: 1.5, special: 'regen' },
    win: 'survive', rounds: 6, open: '你撑不过今晚', win_line: '黎明到来', lose_line: '被黑暗吞噬…'
  },
  fantasy_combo: {
    type: 'combo', theme: 'fantasy', arena: 'forest',
    enemy: { name: '训练木桩', shape: 'human', hp: 0.5, atk: 0.5, special: null },
    win: 'deplete', open: '展示你的技巧', win_line: '完美连击！', lose_line: '还需要练习…'
  }
}

/**
 * 根据主题获取内置模板
 */
export function getBattleTemplate(worldTheme) {
  const themeMap = {
    '赛博朋克': 'cyber_turn', 'cyber': 'cyber_turn',
    '奇幻': 'fantasy_turn', 'fantasy': 'fantasy_turn',
    '武侠': 'wuxia_parry', 'wuxia': 'wuxia_parry',
    '科幻': 'scifi_qte', 'scifi': 'scifi_qte',
    '暗黑': 'dark_survive', 'dark': 'dark_survive',
  }
  const key = themeMap[worldTheme] || 'fantasy_turn'
  return BATTLE_TEMPLATES[key]
}

/**
 * 快速生成（使用模板，零延迟）
 */
export function generateGameSceneFast(ctx) {
  const template = getBattleTemplate(ctx.worldTheme)
  const dsl = { ...template }
  if (ctx.lastDialogue) dsl.open = ctx.lastDialogue.slice(0, 20)
  if (ctx.enemyHint) dsl.enemy.name = ctx.enemyHint.slice(0, 8)
  return dslToSceneCode(dsl, ctx)
}
