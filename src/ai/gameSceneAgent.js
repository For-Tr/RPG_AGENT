/**
 * gameSceneAgent.js
 * GameScene Agent：调用 LLM 生成 Phaser Scene 代码
 *
 * 输出格式：
 *   LLM 返回一段 JavaScript 函数体字符串，
 *   签名为：function createScene(Phaser, ctx, onComplete)
 *   其中：
 *     - Phaser: 已加载的 Phaser 命名空间
 *     - ctx:    战斗上下文（见下方 CTX_SCHEMA）
 *     - onComplete: (result: { outcome, data }) => void  // 必须在游戏结束时调用
 *
 * 安全模型：
 *   - LLM 生成的代码只能访问 Phaser / ctx / onComplete 三个注入变量
 *   - 不能访问 window / document / fetch / globalThis / eval 等
 *   - SceneSandbox.js 负责执行沙箱和错误捕获
 */

// ─────────────────────────────────────────────────────────
// CTX 上下文格式（注入给 LLM 和运行时）
// ─────────────────────────────────────────────────────────

/**
 * CTX_SCHEMA（仅文档用，真正传入的是符合此结构的对象）
 * {
 *   gameId:      string,   // 'battle' | 'battle_boss' | ...
 *   difficulty:  string,   // 'easy' | 'normal' | 'hard'
 *   reward:      string,   // 胜利奖励标识，如 'keycard' 'sword'
 *   storyTitle:  string,   // 故事标题
 *   playerName:  string,   // 主角名
 *   playerColor: string,   // 主角主题色 hex
 *   enemyHint:   string,   // 敌人描述，如 '守卫队长，身着黑色铠甲'
 *   sceneDesc:   string,   // 当前场景氛围，如 '深夜的赛博朋克仓库'
 *   lastDialogue:string,   // 战斗前最后一句对话/旁白，用作战斗开场文字
 *   worldTheme:  string,   // 世界观关键词，如 'cyberpunk noir'
 *   recentLog:   string[], // 最近 3 条对话（供 LLM 理解氛围）
 * }
 */

// ─────────────────────────────────────────────────────────
// System Prompt
// ─────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `你是视觉小说游戏引擎的 GameScene Agent。
你的任务是根据当前剧情上下文，生成一段完整可运行的 Phaser 3 游戏场景代码。

【执行环境说明（非常重要）】
你生成的代码会被包裹在如下沙箱函数里执行：
  (function(Phaser, ctx, onComplete) { <你的代码> })(Phaser, ctx, onComplete)
因此：
- Phaser / ctx / onComplete 是可用的闭包变量，不需要声明
- 不要在代码开头写 "use strict"（沙箱已有，重复会报错）
- 不要写 import / export / require
- 你的代码必须以 return class extends Phaser.Scene { 开头，以 } 结尾

【constructor 规范（必须遵守）】
constructor() 里必须：
  1. 调用 super({ key: 'DynamicScene' })
  2. 将闭包变量保存到 this：
       this._ctx = ctx
       this._done = onComplete
  这样 create() 等方法里用 this._ctx / this._done 即可访问，不要在方法里直接用裸变量 ctx / onComplete

【ctx 对象的字段】（通过 this._ctx 访问）
- this._ctx.gameId:       游戏类型（如 'battle'）
- this._ctx.difficulty:   难度（'easy'/'normal'/'hard'）
- this._ctx.reward:       奖励标识
- this._ctx.playerName:   主角名字
- this._ctx.playerColor:  主角颜色（hex字符串，如 '#4488ff'）
- this._ctx.enemyHint:    敌人描述文字
- this._ctx.sceneDesc:    当前场景描述
- this._ctx.lastDialogue: 战斗前最后一句话（作为开场旁白）
- this._ctx.worldTheme:   世界观关键词
- this._ctx.storyTitle:   故事标题

【onComplete 回调】（通过 this._done 调用）
游戏结束时必须调用：this._done({ outcome: 'win'|'lose'|'escape', data: { round, playerHp, reward } })

【可用的 Phaser API】（注意：全部是 this.xxx，不是 this._xxx）
- this.add.text(x, y, str, style) / this.add.rectangle(x, y, w, h, color) / this.add.graphics() / this.add.circle(x, y, r, color)
- this.tweens.add({ targets, props, duration, yoyo, repeat, onComplete })
- this.time.delayedCall(ms, callback)   ← 注意是 this.time 不是 this._time
- this.scale.width / this.scale.height
- this.cameras.main
- this.input.on('pointerdown', cb)
- obj.setInteractive({ useHandCursor: true }) / obj.on('pointerdown', cb) / obj.on('pointerover', cb) / obj.on('pointerout', cb)
- Phaser.Math.Between(min, max)  ← 随机整数
- Phaser.Display.Color.HexStringToColor('#rrggbb').color  ← hex 转数字色值

【严禁使用】
- window、document、fetch、XMLHttpRequest、eval、globalThis、global、process、require
- import / export
- this.load.image / this.load.audio 引用外部 URL（没有资源文件）
- setTimeout / setInterval（用 this.time.delayedCall 代替）
- "use strict" 声明

【场景设计要求】
1. 必须读 this._ctx.worldTheme 和 this._ctx.sceneDesc 决定配色（赛博朋克→霓虹蓝/红，奇幻→暖金，森林→翠绿）
2. 敌人名字/颜色/形态必须契合 this._ctx.enemyHint
3. 开场台词使用 this._ctx.lastDialogue，显示在屏幕顶部
4. 难度影响数值：easy×0.7，normal×1，hard×1.5
5. 全部美术用代码绘制（graphics / rectangle / text / add.circle），禁止外部图片
6. 鼓励有独特机制：QTE、节奏、解谜、追逐、弹反——只要符合剧情氛围

【输出格式】
只输出 JavaScript 代码，不要 markdown 代码块标记、不要说明文字。
必须从 return class extends Phaser.Scene { 开始，到最后的 } 结束。

【完整示例（必须仿照此结构）】
return class extends Phaser.Scene {
  constructor() {
    super({ key: 'DynamicScene' })
    this._ctx = ctx
    this._done = onComplete
    this._state = { round: 1, playerHp: 100, enemyHp: 80, turn: 'player' }
  }
  create() {
    const W = this.scale.width, H = this.scale.height
    const diff = { easy: 0.7, normal: 1, hard: 1.5 }[this._ctx.difficulty] || 1
    this._state.enemyHp = Math.round(80 * diff)
    // 背景
    this.add.rectangle(W/2, H/2, W, H, 0x0a0a1a)
    // 开场台词
    this.add.text(W/2, 30, this._ctx.lastDialogue, { fontSize:'14px', color:'#aaaacc', wordWrap:{width:W-60} }).setOrigin(0.5)
    // 敌人区域
    this.add.text(W/2, H*0.35, this._ctx.enemyHint, { fontSize:'18px', color:'#ff4444' }).setOrigin(0.5)
    // 攻击按钮
    const btn = this.add.rectangle(W/2, H*0.75, 160, 44, 0xaa2222).setInteractive({ useHandCursor: true })
    this.add.text(W/2, H*0.75, '⚔ 攻击', { fontSize:'16px', color:'#fff' }).setOrigin(0.5)
    btn.on('pointerdown', () => this._attack())
  }
  _attack() {
    this._state.round++
    this._state.enemyHp -= 20
    if (this._state.enemyHp <= 0) {
      this._done({ outcome: 'win', data: { round: this._state.round, playerHp: this._state.playerHp, reward: this._ctx.reward || 'none' } })
    }
  }
}`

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
        { role: 'user',   content: userMessage }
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
// 主函数
// ─────────────────────────────────────────────────────────

/**
 * 生成 Phaser Scene 代码字符串
 * @param {object} ctx    - 战斗上下文（见 CTX_SCHEMA）
 * @param {string} apiKey - GLM API Key
 * @returns {Promise<string>} sceneCode - 可执行的 JS 函数体字符串
 */
export async function generateGameScene(ctx, apiKey) {
  const userMessage = `
【剧情上下文】
故事：${ctx.storyTitle || '未命名'}
世界观：${ctx.worldTheme || '现代'}
当前场景：${ctx.sceneDesc || '未知场景'}
战斗前旁白：${ctx.lastDialogue || '战斗即将开始'}

【角色信息】
主角：${ctx.playerName || '主角'}（颜色：${ctx.playerColor || '#4488ff'}）
敌人描述：${ctx.enemyHint || '神秘对手'}

【游戏参数】
类型：${ctx.gameId || 'battle'}
难度：${ctx.difficulty || 'normal'}
奖励：${ctx.reward || 'none'}

【最近剧情对话】
${(ctx.recentLog || []).slice(-3).join('\n') || '（无）'}

请根据以上上下文，生成一个沉浸感强、美术风格契合、有独特机制的 Phaser 3 游戏场景。
`.trim()

  const rawCode = await callGlm(apiKey, SYSTEM_PROMPT, userMessage)

  // ① 去掉 markdown 代码块包裹（LLM 常见输出习惯）
  let cleaned = rawCode
    .replace(/^```[\w]*\n?/gm, '')
    .replace(/^```$/gm, '')
    .trim()

  // ② 确保以 return class extends Phaser.Scene 开头
  //    LLM 有时会在前面加解释性文字，截取真正的代码部分
  const classStart = cleaned.indexOf('return class extends Phaser.Scene')
  if (classStart > 0) {
    cleaned = cleaned.slice(classStart)
  } else if (classStart === -1) {
    // 完全没有，无法修复，返回空触发 FallbackScene
    console.warn('[gameSceneAgent] LLM 输出不含 return class extends Phaser.Scene，将使用 FallbackScene')
    return ''
  }

  // ③ 去掉 "use strict" 声明（沙箱已有，重复会导致语法问题）
  cleaned = cleaned.replace(/^"use strict";\s*/gm, '').replace(/^'use strict';\s*/gm, '')

  return cleaned
}
