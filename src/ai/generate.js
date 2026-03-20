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
- 每个场景用 === 场景名 === 定义（与 world.json 中 startScene 对应）
- 场景切换用 tag：# scene: scene_id
- 角色出现用 tag：# character: 角色id 表情 位置(left/right/center)
- 隐藏所有角色：# character: none
- 更换BGM：# bgm: audio_key
- 特效：# effect: shake/flash/fade
- 对话格式：角色名："台词内容"
- 旁白/叙述：直接写文字，不加角色名
- 选择用 Ink 标准格式：* [选项文字] -> 目标场景
- 结尾用 -> END
- 变量用 VAR 声明，~ 赋值
- 剧情要有分支，至少 3 个场景，2-3 个选择节点
- 生成的剧情要有情感深度，台词自然，有戏剧张力

【输出格式】
严格按照以下 JSON 格式输出，不要有任何其他文字：
{
  "worldJson": { ...world.json内容... },
  "inkScript": "...完整ink脚本内容..."
}
`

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
      temperature: 0.85,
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

  let parsed
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('AI 返回格式错误，请重试')
  }

  if (!parsed.worldJson || !parsed.inkScript) {
    throw new Error('生成内容不完整，请重试')
  }

  // 注入 inkScript 到 worldJson
  parsed.worldJson.story = { inkScript: parsed.inkScript }

  // ── 保存到服务器 ────────────────────────────────────────
  onProgress?.('保存故事...')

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
      slug = saved.slug
    } else {
      const err = await saveRes.json().catch(() => ({}))
      console.warn('[save-story] 保存失败:', err.error)
    }
  } catch (e) {
    console.warn('[save-story] 网络错误:', e.message)
  }

  onProgress?.('生成完成！')

  return {
    worldJson: parsed.worldJson,
    inkScript: parsed.inkScript,
    inkJson,   // 由服务端编译好，可直接使用
    slug
  }
}
