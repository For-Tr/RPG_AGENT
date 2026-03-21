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

【可用的 Phaser API 白名单】（注意：全部是 this.xxx，不是 this._xxx）

▶ 添加对象（this.add.*）
  const txt  = this.add.text(x, y, '文字', { fontSize:'16px', color:'#fff', wordWrap:{width:300} })
  const rect = this.add.rectangle(x, y, width, height, 0xff0000)  // color 是数字 0xRRGGBB
  const circ = this.add.circle(x, y, radius, 0xff0000)            // ⚠️ circle 没有 setRadius()，改变大小用 setScale()
  const g    = this.add.graphics()
  g.fillStyle(0xff0000, 1); g.fillRect(x, y, w, h)
  g.lineStyle(2, 0xffffff, 1); g.strokeRect(x, y, w, h)
  g.fillCircle(x, y, r); g.strokeCircle(x, y, r)
  g.fillTriangle(x1,y1,x2,y2,x3,y3)

▶ 对象属性修改（链式可连写，但不要 |> ）
  rect.setAlpha(0.5).setDepth(10).setOrigin(0.5)
  rect.setFillStyle(0x00ff00)         // 改填充色（rectangle/circle 可用）
  rect.setStrokeStyle(2, 0xffffff)    // 改描边
  txt.setText('新文字')
  txt.setShadow(2, 2, '#000', 5)      // 阴影（仅 text）
  // ⚠️ width/height 属性只读，改尺寸用 setScale(sx, sy) 或重建

▶ 缓动动画（this.tweens.*）
  this.tweens.add({
    targets: rect,                         // 目标对象（或数组）
    alpha: { from: 0, to: 1 },            // 属性名 → 目标值 或 { from, to }
    scaleX: 1.5, y: 100,
    duration: 800,                         // 毫秒
    ease: 'Power2',                        // 'Linear'/'Power1'/'Bounce'/'Sine' 等
    delay: 200,
    yoyo: true, repeat: -1,               // -1=无限
    onComplete: () => { /* ... */ }
  })
  const tw = this.tweens.add({...})
  tw.stop()                                // 停止缓动

▶ 定时器（this.time.*）
  this.time.delayedCall(1000, () => { /* 1秒后执行 */ })  // ⚠️ 不要用 setTimeout

▶ 输入（this.input.*）
  this.input.on('pointerdown', (ptr) => { ptr.x, ptr.y })
  obj.setInteractive({ useHandCursor: true })
  obj.on('pointerdown', cb).on('pointerover', cb).on('pointerout', cb)

▶ 相机（this.cameras.*）
  this.cameras.main.shake(250, 0.02)      // 震动(ms, 强度)
  this.cameras.main.flash(300, 255,0,0)   // 闪红(ms, r,g,b)

▶ 容器（this.add.container）
  const c = this.add.container(x, y, [child1, child2])
  c.add(newChild); c.setDepth(5)
  // ⚠️ container 内子对象坐标是相对容器的

▶ 工具函数
  Phaser.Math.Between(0, 100)                               // 随机整数
  Phaser.Math.FloatBetween(0, 1)                            // 随机小数
  Phaser.Display.Color.HexStringToColor('#ff4400').color    // hex→数字

【严禁使用的 API / 模式】
  ❌ circ.setRadius(n)          → 用 circ.setScale(n/originalR)
  ❌ obj.width = 100            → width 只读，用 setScale 或 scaleX
  ❌ this.tweens.add({strokeColor: ...})  → tween 不能改描边色，手动 onUpdate 改
  ❌ tw.strokeColor = ...       → Phaser tween 属性只支持数字类型
  ❌ obj.stopTweens()           → Phaser 没有此方法，需要停止 tween 时直接忽略或用 this.tweens.killTweensOf(obj)

【严禁使用】
- window、document、fetch、XMLHttpRequest、eval、globalThis、global、process、require
- import / export
- this.load.image / this.load.audio 引用外部 URL（没有资源文件）
- setTimeout / setInterval（用 this.time.delayedCall 代替）
- "use strict" 声明
- 管道运算符 |>（JavaScript 尚未正式支持，会导致 SyntaxError；改用普通函数调用或链式赋值）
- 可选链 ?. 赋值（foo?.bar = x 非法）、顶层 await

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
/** 构建用户消息 */
function buildUserMessage(ctx) {
  return `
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
}

/**
 * 后处理 LLM 原始输出 → 清洗成可执行代码字符串
 * 返回 null 表示输出不可修复（缺少 return class extends Phaser.Scene）
 */
function cleanLlmOutput(rawCode) {
  // ① 去掉 markdown 代码块包裹
  let cleaned = rawCode
    .replace(/^```[\w]*\n?/gm, '')
    .replace(/^```$/gm, '')
    .trim()

  // ② 截取真正的代码部分（LLM 可能在前面加说明文字）
  const classStart = cleaned.indexOf('return class extends Phaser.Scene')
  if (classStart > 0) {
    cleaned = cleaned.slice(classStart)
  } else if (classStart === -1) {
    return null
  }

  // ③ 去掉 "use strict"
  cleaned = cleaned.replace(/^"use strict";\s*/gm, '').replace(/^'use strict';\s*/gm, '')

  // ④ 修复管道运算符 |>
  if (cleaned.includes('|>')) {
    let out = '', i = 0
    while (i < cleaned.length) {
      const pi = cleaned.indexOf('|>', i)
      if (pi === -1) { out += cleaned.slice(i); break }
      const before  = cleaned.slice(i, pi).trimEnd()
      const splitAt = Math.max(before.lastIndexOf('\n'), before.lastIndexOf(';'))
      const exprStr = splitAt >= 0 ? before.slice(splitAt + 1) : before
      const prefix  = splitAt >= 0 ? before.slice(0, splitAt + 1) : ''
      let j = pi + 2
      while (j < cleaned.length && /\s/.test(cleaned[j])) j++
      if (cleaned[j] !== '(') { out += cleaned.slice(i, pi + 2); i = pi + 2; continue }
      let depth = 0, arrowEnd = -1
      for (let k = j; k < cleaned.length; k++) {
        if (cleaned[k] === '(') depth++
        else if (cleaned[k] === ')') { depth--; if (depth === 0) { arrowEnd = k; break } }
      }
      if (arrowEnd === -1) { out += cleaned.slice(i, pi + 2); i = pi + 2; continue }
      const inner = cleaned.slice(j + 1, arrowEnd)
      const ai    = inner.indexOf('=>')
      if (ai === -1) { out += cleaned.slice(i, pi + 2); i = pi + 2; continue }
      const param = inner.slice(0, ai).trim()
      const body  = inner.slice(ai + 2).trim()
      out += prefix + `;((${param}) => { ${body} })(${exprStr.trim()})`
      i = arrowEnd + 1
    }
    cleaned = out
  }

  return cleaned
}

/**
 * 服务端语法自检：用 Node.js vm 模块验证生成的代码语法是否合法
 * 若合法返回 null，否则返回错误信息字符串
 */
function checkSyntax(code) {
  try {
    // Node.js 环境：用 new Function 做快速语法检查（不执行）
    // eslint-disable-next-line no-new-func
    new Function('Phaser', 'ctx', 'onComplete', `
var window=undefined,document=undefined,fetch=undefined,eval=undefined,Function=undefined;
${code}
`)
    return null  // 语法正常
  } catch (err) {
    return err.message
  }
}

export async function generateGameScene(ctx, apiKey) {
  const userMessage = buildUserMessage(ctx)
  // ── 第一次生成 ──────────────────────────────────────────
  const rawCode = await callGlm(apiKey, SYSTEM_PROMPT, userMessage)
  let cleaned = cleanLlmOutput(rawCode)

  if (!cleaned) {
    console.warn('[gameSceneAgent] 第一次生成：输出不含 return class extends Phaser.Scene')
  } else {
    const syntaxErr = checkSyntax(cleaned)
    if (syntaxErr) {
      console.warn(`[gameSceneAgent] 第一次生成：语法错误 → ${syntaxErr}`)
      cleaned = null  // 标记需要重试
    }
  }

  // ── 语法自检失败 → 带错误信息重试一次 ──────────────────
  if (!cleaned) {
    console.info('[gameSceneAgent] 触发重试...')
    try {
      const retryMessage = buildUserMessage(ctx) + `

【重要】上次生成的代码存在语法错误，请重新生成，严格遵守以下规则：
- 不使用管道运算符 |>
- 不使用 "use strict"
- 所有链式调用分开写，不要用高级语法
- 只输出代码，从 return class extends Phaser.Scene { 开始`
      const retryRaw = await callGlm(apiKey, SYSTEM_PROMPT, retryMessage)
      cleaned = cleanLlmOutput(retryRaw)

      if (cleaned) {
        const retryErr = checkSyntax(cleaned)
        if (retryErr) {
          console.warn(`[gameSceneAgent] 重试后仍有语法错误: ${retryErr}，返回空触发降级`)
          cleaned = null
        } else {
          console.info('[gameSceneAgent] ✅ 重试成功')
        }
      }
    } catch (retryEx) {
      console.warn('[gameSceneAgent] 重试调用失败:', retryEx.message)
    }
  }

  return cleaned || ''
}
