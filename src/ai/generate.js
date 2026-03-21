/**
 * generate.js
 * AI 生成层：接收用户的故事设定，调用 LLM 生成 world.json + ink 脚本
 * 使用智谱 GLM-5 接口（兼容 OpenAI 格式）
 * API Base: https://open.bigmodel.cn/api/coding/paas/v4
 */

// ─────────────────────────────────────────────────────────
// Prompt 模板
// ─────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `你是一个专业的视觉小说编剧和游戏设计师。
用户会给你一段故事设定，你需要生成两个内容：
1. world.json - 世界配置文件
2. story.ink - Ink 格式的剧情脚本

严格按照以下规则输出：

【world.json 规则】
- meta: 包含 title, author, description, startScene, bgm
- characters: 角色字典，每个角色有 name, sprite, color(hex), description
- scenes: 场景字典，每个场景有 background, bgm
- assets.backgrounds: 背景图 key → Unsplash图片URL（使用真实的Unsplash URL，格式：https://images.unsplash.com/photo-XXXXX?w=1280&q=80）
- assets.sprites: 角色 key → 表情 key → 占位路径（格式：assets/sprites/角色_表情.png）
- assets.audio: 音频 key → 占位路径（格式：assets/audio/名称.ogg）

【story.ink 规则】
- 脚本顶部必须有跳转入口（第一个=== 之前写 -> 第一个场景名），例如：
  -> opening
  === opening ===
- 每个场景用 === 场景名 === 定义（与 world.json 中 startScene 对应）
- 场景切换用 tag：# scene: scene_id
- 角色出现用 tag：# character: 角色id 表情 位置(left/right/center)
- 隐藏所有角色：# character: none
- 更换BGM：# bgm: audio_key
- 特效：# effect: shake/flash/fade
- ⚠️ 对话格式【重要】：角色名后面跟冒号再跟台词，台词不加任何引号，例如：
  张三：你好，我叫张三
  李四：很高兴认识你
- 旁白/叙述：直接写文字，不加角色名，不加引号
- 选择用 Ink 标准格式：* [选项文字] -> 目标场景
- 结尾用 -> END
- 变量用 VAR 声明，~ 赋值
- 剧情要有分支，至少 3 个场景，2-3 个选择节点
- 生成的剧情要有情感深度，台词自然，有戏剧张力

【输出格式】
严格按照以下 JSON 格式输出，不要有任何其他文字。
inkScript 字段中的内容必须是合法的 JSON 字符串，所有换行用 \\n 表示，不要使用任何未转义的双引号：
{
  "worldJson": { ...world.json内容... },
  "inkScript": "VAR x = 0\\n\\n-> opening\\n\\n=== opening ===\\n# scene: ...\\n旁白文字\\n角色名：台词内容\\n\\n* [选项] -> next\\n\\n=== next ===\\n..."
}
`

// ─────────────────────────────────────────────────────────
// inkScript 修复工具
// ─────────────────────────────────────────────────────────

/**
 * 尝试从损坏的 AI 返回内容中抢救出 inkScript 字符串
 * 处理 GLM-5 把中文引号当 JSON 边界截断的情况
 */
function repairAiResponse(rawContent) {
  // 先尝试标准解析
  try {
    return JSON.parse(rawContent)
  } catch (_) { /* 继续修复 */ }

  // 修复策略 1：把中文引号 " " 替换为直引号的转义 \"，再解析
  try {
    const repaired = rawContent
      .replace(/\u201c/g, '\\"')   // " → \"
      .replace(/\u201d/g, '\\"')   // " → \"
    return JSON.parse(repaired)
  } catch (_) { /* 继续 */ }

  // 修复策略 2：正则提取 worldJson 和 inkScript 两个大块
  // 先提取 inkScript（它往往在末尾，最容易被截断）
  const worldMatch = rawContent.match(/"worldJson"\s*:\s*(\{[\s\S]*?\})\s*,\s*"inkScript"/)
  const inkMatch   = rawContent.match(/"inkScript"\s*:\s*"([\s\S]*?)"(?:\s*\}?\s*)$/)

  if (worldMatch && inkMatch) {
    try {
      const worldJson  = JSON.parse(worldMatch[1])
      // inkScript 里的 \n 已经是转义过的，直接 unescape
      const inkScript  = inkMatch[1]
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
      return { worldJson, inkScript }
    } catch (_) { /* 继续 */ }
  }

  // 修复策略 3：提取 inkScript 原始块（不管后面是否截断）
  const inkRawMatch = rawContent.match(/"inkScript"\s*:\s*"([\s\S]*)/)
  const worldJson2Match = rawContent.match(/"worldJson"\s*:\s*(\{[\s\S]*?\})\s*,/)
  if (inkRawMatch && worldJson2Match) {
    try {
      const worldJson = JSON.parse(worldJson2Match[1])
      // inkScript 可能不完整，取能解析到的部分
      let inkRaw = inkRawMatch[1]
      // 去掉末尾可能残缺的 JSON 尾巴
      inkRaw = inkRaw.replace(/",?\s*\}?\s*$/, '')
      const inkScript = inkRaw
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
        // 把中文引号直接去掉（它们不是 Ink 语法的一部分）
        .replace(/[\u201c\u201d]/g, '')
      return { worldJson, inkScript }
    } catch (_) { /* 放弃 */ }
  }

  throw new Error('AI 返回格式严重损坏，无法解析，请重试')
}

/**
 * 清洗 inkScript：修复 AI 生成时常见的格式问题
 */
function sanitizeInkScript(script) {
  return script
    // 把中文引号替换掉（Ink 语法不需要引号包裹台词）
    .replace(/[\u201c\u201d\u300c\u300d\u300e\u300f]/g, '')
    // 把全角冒号 ： 后紧跟空格的台词，确保格式一致
    // （Ink 引擎只识别纯文本，冒号本身不是 Ink 语法）
    // 修复断裂的 -> 跳转（有时 AI 会在 -> 前加多余引号）
    .replace(/["']?\s*->\s*["']?(\w+)/g, ' -> $1')
    // 修复断裂的 === knot === 定义
    .replace(/["']?\s*===\s*(\w+)\s*===\s*["']?/g, '\n=== $1 ===\n')
    // 去掉行尾多余的引号
    .replace(/"\s*$/gm, '')
    // 修复 # tag: 前的多余引号
    .replace(/["']\s*(#\s*\w)/g, '$1')
    // 压缩连续超过 2 个空行
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ─────────────────────────────────────────────────────────
// 主生成函数（浏览器端）
// ─────────────────────────────────────────────────────────

/**
 * @param {string} userPrompt - 用户输入的故事设定
 * @param {string} apiKey - 智谱 API Key
 * @param {function} onProgress - 进度回调 (message: string) => void
 * @returns {{ worldJson: object, inkScript: string, inkJson: object, slug: string }}
 */
export async function generateStory(userPrompt, apiKey, onProgress) {
  onProgress?.('正在连接 GLM-5...')

  const response = await fetch('https://open.bigmodel.cn/api/coding/paas/v4/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'glm-5',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `请根据以下故事设定生成视觉小说内容：\n\n${userPrompt}` }
      ],
      temperature: 0.75,
      max_tokens: 6000,
      response_format: { type: 'json_object' }
    })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw new Error(err.error?.message || `GLM-5 请求失败: ${response.status}`)
  }

  onProgress?.('GLM-5 生成中，请稍候...')

  const data = await response.json()
  const content = data.choices?.[0]?.message?.content

  if (!content) throw new Error('AI 返回内容为空')

  onProgress?.('解析生成结果...')

  // 容错解析：处理 GLM-5 JSON 边界截断问题
  let parsed
  try {
    parsed = repairAiResponse(content)
  } catch (e) {
    throw new Error(`解析失败: ${e.message}`)
  }

  if (!parsed.worldJson || !parsed.inkScript) {
    throw new Error('生成内容不完整，请重试')
  }

  // 清洗 inkScript
  parsed.inkScript = sanitizeInkScript(parsed.inkScript)

  // 注入 inkScript 到 worldJson
  parsed.worldJson.story = { inkScript: parsed.inkScript }

  // ── 保存到服务器 ────────────────────────────────────────
  onProgress?.('编译并保存故事...')

  let inkJson = null
  let slug = null

  try {
    const saveRes = await fetch('/api/save-story', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        worldJson: parsed.worldJson,
        inkScript: parsed.inkScript
      })
    })

    if (saveRes.ok) {
      const saved = await saveRes.json()
      inkJson = saved.inkJson
      slug    = saved.slug
    } else {
      const err = await saveRes.json().catch(() => ({}))
      // 把服务端详细错误传递出来
      console.warn('[save-story] 保存失败:', err.error)
      onProgress?.(`⚠️ 保存失败: ${err.error || '未知错误'}，尝试本地编译...`)
    }
  } catch (e) {
    console.warn('[save-story] 网络错误:', e.message)
  }

  onProgress?.('生成完成！')

  return {
    worldJson: parsed.worldJson,
    inkScript: parsed.inkScript,
    inkJson,
    slug
  }
}
