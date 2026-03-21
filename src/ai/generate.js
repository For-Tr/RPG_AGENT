/**
 * generate.js
 * AI 生成层：分章节流式生成
 *
 * 架构：
 *   阶段1 generateWorldJson()  → world.json（角色/场景/世界观）+ 第1章 Ink
 *   阶段2 generateChapter()    → 后续章节的 Ink 片段，拼接到已有故事中
 *
 * 每章 Ink 结构：
 *   === ch1_start ===
 *   ... 剧情 ...
 *   # chapter_end: 2        ← 特殊 tag，告知引擎"本章结束，下一章编号是 2"
 *   -> ch1_end              ← 挂起等待下一章注入
 *
 *   === ch1_end ===
 *   -> ch2_start            ← 下一章注入后跳转；初始指向 __loading__
 *
 * ChapterBuffer（在 GameController 里管理）拦截 chapter_end tag，
 * 在后台预生成下一章并动态 ChoosePathString 到新章节。
 */

// ─────────────────────────────────────────────────────────
// Prompt A：仅生成 world.json（极轻量，~500 token 输出）
// ─────────────────────────────────────────────────────────

const WORLD_PROMPT = `你是视觉小说引擎的配置生成器。根据故事设定，输出一个紧凑的 world.json。

要求：
- meta: title, author, description(一句话), startScene(第一个场景key), bgm(第一个音频key)（不要写 totalChapters 字段，故事自由延伸）
- characters: 根据故事需要设置角色，每个角色：name, color(hex暖色), description(10字内)
- scenes: 根据故事需要设置场景，每个场景：background(key), bgm(key)
- assets.backgrounds: 每个background key → 真实Unsplash URL（https://images.unsplash.com/photo-数字?w=1280&q=80）
- assets.sprites: 每个角色key → { normal: "assets/sprites/角色_normal.png" }
- assets.audio: 根据场景数量配置音频key → 占位路径

只输出 JSON，不要任何说明文字。`

// ─────────────────────────────────────────────────────────
// Prompt B：仅生成第1章 Ink（约1500 token 输出）
// ─────────────────────────────────────────────────────────

const CH1_PROMPT = `你是视觉小说编剧。根据故事设定，生成第1章开场 Ink 脚本。scene/character 的 key 自行用英文短词命名（如 school、home、alice、bob）。

【格式规则】
- 第一行必须是：-> ch1_start
- 主体：=== ch1_start ===（一个场景入口，后面若需要分支写子节点）
- 对话格式：角色名：台词（不加引号）
- 旁白：直接写文字
- 场景tag：# scene: scene_key
- 角色tag：# character: 角色key 表情 位置(left/center/right)
- 选项：* [选项文字] -> 节点名
- 章末选项前一行写：# chapter_end: 2
- 各分支末尾写：-> ch1_end
- 最后必须有：=== ch1_end ===\n-> DONE

【篇幅要求】
- 控制在 30~50 行，只写开场到第一个关键选择，不要铺太长
- 最多 2 个选项分支，每个分支 3~5 行台词
- 只输出 Ink 脚本，不要任何说明文字，不要 JSON 包裹`

// ─────────────────────────────────────────────────────────
// Prompt：后续章节生成
// ─────────────────────────────────────────────────────────

function buildChapterPrompt(chapterNum, worldJson, prevSummary, choiceMade, storyHistory) {
  // 只有 world.json 里明确设置了 totalChapters 才触发最终章逻辑
  // 未设置则故事永远续写，没有硬性上限
  const totalChapters = worldJson.meta?.totalChapters
  const isLast = !!(totalChapters && chapterNum >= totalChapters)

  // 构建剧情历史链（最近 6 章，防止 prompt 过长）
  const recentHistory = (storyHistory || []).slice(-6)
  const historyText = recentHistory.length > 0
    ? recentHistory.map(h =>
        `第${h.chapterNum}章末：${h.contextText ? `【尾台：${h.contextText}】` : ''}玩家选择了「${h.choiceText}」`
      ).join('\n')
    : '（这是第一次章节切换）'

  return `你是一个专业的视觉小说编剧。正在为视觉小说《${worldJson.meta?.title || '未命名'}》续写第${chapterNum}章。

【故事世界观】
角色：${Object.entries(worldJson.characters || {}).map(([k, v]) => `${v.name}(${k})`).join('、')}
场景：${Object.keys(worldJson.scenes || {}).join('、')}

【剧情历史（按时间顺序）】
${historyText}

【本章起点：上一章末尾玩家选择了「${choiceMade}」】
上一章最后一句话：${prevSummary || '（暂无）'}

【核心要求】
1. 必须完全基于上面的历史链和当前选择向前推进剧情，禁止回到已经发生过的场景或重复已有选择
2. 本章开头直接展示「${choiceMade}」这个选择的直接后果和新发展
3. ${isLast ? '这是最终章，给出有意义的结局' : `章末制造新的关键冲突，tag 写 # chapter_end: ${chapterNum + 1}`}
4. 场景切换用 tag：# scene: scene_id（使用已有场景 id）
5. 角色出现用 tag：# character: 角色id 表情 位置
6. 对话格式：角色名：台词（不加引号），旁白直接写
7. 选项格式：* [选项文字] -> 目标节点
8. 【可选】战斗/游戏场景 tag（方案B：AI动态生成Phaser场景）
   格式：# game: <gameId> [参数键值对...]
   参数说明：
   - difficulty=easy|normal|hard      难度
   - reward=<标识>                    胜利奖励（如 keycard、sword、evidence）
   - enemy=<描述>                     敌人描述文字（供AI生成场景时用，如 "黑衣守卫队长"）
   - sceneDesc=<描述>                 当前场景氛围（如 "深夜赛博朋克仓库"）
   - theme=<关键词>                   美术风格（如 "cyberpunk"、"fantasy"、"horror"）

   重要：enemy 和 sceneDesc 越具体，AI 生成的场景越贴合剧情，必须根据当前剧情内容填写！

   战斗结束后 Ink 变量 game_result 会被设为 "win" 或 "lose"，用 {} 语法引用：
   { game_result == "win":
       角色名：你赢了！
   - else:
       角色名：你输了…
   }

   示例：
     守卫拦住了去路，双方剑拔弩张。
     # game: battle difficulty=hard reward=keycard enemy=黑衣守卫队长 sceneDesc=深夜赛博朋克仓库 theme=cyberpunk noir
     { game_result == "win":
         # character: lingxiao normal center
         凌霄蹲下，从守卫口袋摸出了门禁卡。
     - else:
         凌霄捂着伤口，不得不暂时撤退。
     }

【输出格式】
只输出本章 Ink 片段，不要任何说明文字。
片段必须以 === ch${chapterNum}_start === 开头，以 === ch${chapterNum}_end === 结尾。
${isLast ? '最后一行是 -> END，不需要 ch_end 节点和 chapter_end tag。' : `各分支最后一行都必须是 -> ch${chapterNum}_end`}

示例格式：
=== ch${chapterNum}_start ===
# scene: 某场景
旁白（直接展示上一章选择的后果）
角色名：台词

# chapter_end: ${chapterNum + 1}

* [选项A] -> ${chapterNum}a
* [选项B] -> ${chapterNum}b

=== ${chapterNum}a ===
角色名：台词
-> ch${chapterNum}_end

=== ${chapterNum}b ===
角色名：台词
-> ch${chapterNum}_end

=== ch${chapterNum}_end ===
`
}

/**
 * 清洗章节 Ink 片段（无外层 JSON，直接是纯 Ink 文本）
 */
function sanitizeChapterScript(script) {
  return script
    .replace(/[\u201c\u201d\u300c\u300d\u300e\u300f]/g, '')
    // 去掉 AI 有时加的 markdown 代码块标记
    .replace(/^```[\w]*\n?/gm, '')
    .replace(/^```$/gm, '')
    // ── 修复 0：~ if / ~ else / ~ endif → Ink 正确的条件块语法 ─
    // LLM 经常生成 C 风格的 ~ if ... ~ else ... ~ endif，但 Ink 不支持这种写法
    // 正确写法是 { condition:\n  ...\n- else:\n  ...\n}
    // 简单转换：把整段 ~ if ... ~ else ... ~ endif 块替换为 Ink 条件块
    .replace(
      /^([ \t]*)~[ \t]+if[ \t]+(.+?)\n([\s\S]*?)^[ \t]*~[ \t]+else[ \t]*\n([\s\S]*?)^[ \t]*~[ \t]+endif[ \t]*$/gm,
      (_, indent, cond, thenBody, elseBody) => {
        const thenLines = thenBody.replace(/^/gm, indent + '    ').trimEnd()
        const elseLines = elseBody.replace(/^/gm, indent + '    ').trimEnd()
        return `${indent}{ ${cond.trim()}:\n${thenLines}\n${indent}- else:\n${elseLines}\n${indent}}`
      }
    )
    // 处理无 else 的 ~ if ... ~ endif
    .replace(
      /^([ \t]*)~[ \t]+if[ \t]+(.+?)\n([\s\S]*?)^[ \t]*~[ \t]+endif[ \t]*$/gm,
      (_, indent, cond, thenBody) => {
        const thenLines = thenBody.replace(/^/gm, indent + '    ').trimEnd()
        return `${indent}{ ${cond.trim()}:\n${thenLines}\n${indent}}`
      }
    )
    // ── 修复 1：台词行末尾的 inline 跳转拆到下一行 ──────────
    // Ink 不允许普通文本行末尾直接跟 -> knot，只有选项行/gather 才行
    // 例：Vector：任务发给你了。 -> ch1_end
    //   → Vector：任务发给你了。\n-> ch1_end
    // 规则：行内有非 * 开头的内容，且末尾有 -> word，拆出来
    .replace(/^((?!\s*\*\s)(?!\s*->\s*\w)(?!\s*===).+?)\s+(-> \w+)\s*$/gm, '$1\n$2')
    // ── 修复 2：=== knot === 和跳转写在同一行 ───────────────
    // 例：=== ch1_end === -> DONE  →  === ch1_end ===\n-> DONE
    .replace(/(===\s*\w+\s*===)[ \t]+(->\ \s*\w+)/g, '$1\n$2')
    // ── 修复 3：引号包裹的跳转箭头 ─────────────────────────
    .replace(/["']\s*->\s*["'](\w+)/g, '-> $1')
    // ── 修复 4：scene/character key 用数字索引 ───────────────
    // 数字开头是非法 Ink 标识符，后续 alignKeysWithWorld 会映射到真实 key
    .replace(/(#\s*scene:\s*)(\d+)/g, '$1scene_$2')
    .replace(/(#\s*character:\s*)(\d+)/g, '$1char_$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ─────────────────────────────────────────────────────────
// 调用 GLM API
// ─────────────────────────────────────────────────────────

async function callGlm(apiKey, systemPrompt, userMessage, opts = {}) {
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
      temperature: opts.temperature ?? 0.75,
      // 不限制 max_tokens，让模型自由输出（GLM-5 reasoning 消耗大，限制反而导致截断）
      ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
      ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {})
    })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw new Error(err.error?.message || `GLM 请求失败: ${response.status}`)
  }

  const data = await response.json()
  const choice = data.choices?.[0]
  const content = choice?.message?.content

  // GLM-5 带思维链：reasoning_content 会消耗大量 token，
  // 若 finish_reason=length 且 content 为空，说明 max_tokens 不足
  if (!content) {
    const finishReason = choice?.finish_reason
    if (finishReason === 'length') {
      throw new Error('GLM-5 输出被截断（max_tokens 不足），请稍后重试')
    }
    throw new Error('AI 返回内容为空')
  }

  return content
}

// ─────────────────────────────────────────────────────────
// 阶段1：并发生成 world.json + 第1章（两个独立小请求）
// ─────────────────────────────────────────────────────────

/**
 * 并发生成 world.json 和第1章 Ink，速度约为原来的 2~3 倍
 * @param {string} userPrompt
 * @param {string} apiKey
 * @param {function} onProgress
 * @returns {{ worldJson, inkScript, inkJson, slug }}
 */
export async function generateStory(userPrompt, apiKey, onProgress) {
  onProgress?.('⚡ 并发生成世界观和第1章...')

  // 两个请求同时发出，互不等待
  const [worldContent, ch1Content] = await Promise.all([
    callGlm(
      apiKey,
      WORLD_PROMPT,
      `故事设定：${userPrompt}`,
      // GLM-5 reasoning 会消耗约 800~1200 token，content 输出约需 600 token
      // 因此 max_tokens 需设置足够大，避免 finish_reason=length 截断
      { jsonMode: true, temperature: 0.65 }
    ),
    callGlm(
      apiKey,
      CH1_PROMPT,
      `故事设定：${userPrompt}\n\n请生成第1章开场脚本。`,
      { jsonMode: false, temperature: 0.8 }
    )
  ])

  onProgress?.('解析生成结果...')

  // 解析 world.json
  let worldJson
  try {
    worldJson = JSON.parse(worldContent)
  } catch (_) {
    // 容错：尝试修复
    try {
      const fixed = worldContent.replace(/\u201c/g, '"').replace(/\u201d/g, '"')
      worldJson = JSON.parse(fixed)
    } catch (e) {
      throw new Error(`world.json 解析失败: ${e.message}`)
    }
  }

  // 清洗第1章 Ink
  let inkScript = sanitizeChapterScript(ch1Content)
  inkScript = ensureChapter1Structure(inkScript)

  // key 对齐：将 ch1 里的 scene/character key 映射到 world.json 里实际存在的 key
  inkScript = alignKeysWithWorld(inkScript, worldJson)

  // 注入到 worldJson
  worldJson.story = { inkScript }

  onProgress?.('✓ 第1章就绪！')

  return { worldJson, inkScript, inkJson: null, slug: null }
}

// ─────────────────────────────────────────────────────────
// 阶段2：生成指定章节的 Ink 片段（不保存完整文件，仅返回脚本）
// ─────────────────────────────────────────────────────────

/**
 * 生成某一章节的 Ink 脚本片段
 * @param {object} params
 * @param {number}  params.chapterNum   - 要生成的章节编号（2、3、4...）
 * @param {object}  params.worldJson    - 世界配置
 * @param {string}  params.prevSummary  - 上一章结局简述（从选择文本拼出）
 * @param {string}  params.choiceMade   - 玩家在上一章做的选择文本
 * @param {string}  params.apiKey       - GLM API Key
 * @param {function} params.onProgress
 * @returns {string} inkChunkScript - 本章节 Ink 片段文本
 */
export async function generateChapter({ chapterNum, worldJson, prevSummary, choiceMade, storyHistory, apiKey, onProgress }) {
  onProgress?.(`正在生成第${chapterNum}章...`)

  const systemPrompt = buildChapterPrompt(chapterNum, worldJson, prevSummary, choiceMade, storyHistory)

  const content = await callGlm(
    apiKey,
    systemPrompt,
    `请生成第${chapterNum}章的完整 Ink 剧情片段。`,
    { jsonMode: false, temperature: 0.8 }
  )

  const chunkScript = sanitizeChapterScript(content)

  // 确保有 ch${chapterNum}_start 节点和 ch${chapterNum}_end 节点
  // totalChapters 未设置时传 Infinity，让故事可以无限续写
  const fixed = ensureChapterStructure(chunkScript, chapterNum, worldJson.meta?.totalChapters ?? Infinity)

  onProgress?.(`第${chapterNum}章生成完毕`)
  return fixed
}

// ─────────────────────────────────────────────────────────
// 结构修复工具
// ─────────────────────────────────────────────────────────

/**
 * 确保第1章脚本有正确的结构
 */
function ensureChapter1Structure(script) {
  // 确保以 -> ch1_start 开头
  if (!/^->\s*ch1_start/.test(script)) {
    const firstKnot = script.match(/^===\s*(\w+)\s*===/m)
    if (firstKnot) {
      // 如果有其他跳转格式，替换为标准格式
      script = script.replace(/^->\s*\w+\s*\n/, '-> ch1_start\n')
      // 如果第一个 knot 不是 ch1_start，重命名
      if (firstKnot[1] !== 'ch1_start') {
        script = `-> ch1_start\n\n` + script.replace(`=== ${firstKnot[1]} ===`, '=== ch1_start ===')
      }
    } else {
      script = `-> ch1_start\n\n=== ch1_start ===\n` + script
    }
  }

  // 确保有 ch1_end 节点
  // 注意：inkjs 不允许空 knot，ch1_end 必须有至少一行内容
  // ChapterBuffer 工作时会通过 ChoosePathString 跳转，不会实际执行到 -> DONE
  if (!script.includes('=== ch1_end ===')) {
    // 找到最后一个 -> ch1_end 或者追加
    if (!script.includes('-> ch1_end')) {
      // 在最后的 -> END 之前插入 chapter_end tag 和 ch1_end 节点
      script = script.replace(/^(.*?)(-> END\s*)$/ms, '$1-> ch1_end\n\n=== ch1_end ===\n-> DONE\n')
    } else {
      script = script + '\n\n=== ch1_end ===\n-> DONE\n'
    }
  } else {
    // 节点已存在，检查是否为空（只有节点声明行，没有实际内容）
    script = script.replace(/(=== ch1_end ===\s*\n)(\s*)(===|$)/m, '$1-> DONE\n\n$2$3')
    // 如果末尾是 === ch1_end === 且后面空白直到字符串结尾
    script = script.replace(/(=== ch1_end ===)\s*$/, '$1\n-> DONE\n')
    // 修复同行写法：=== ch1_end === -> DONE  →  正确换行
    script = script.replace(/(=== ch1_end ===)[ \t]+(->)/g, '$1\n$2')
  }

  // 确保有 chapter_end tag
  if (!/# chapter_end:/i.test(script)) {
    // 在第一个选项列表前插入 tag
    script = script.replace(/(\n\* \[)/, '\n# chapter_end: 2\n\n$1')
  }

  return script
}

/**
 * 确保后续章节片段结构正确
 */
function ensureChapterStructure(script, chapterNum, totalChapters) {
  // totalChapters 为 Infinity 或 undefined/null 时，永远不触发最终章逻辑
  const isLast = totalChapters && isFinite(totalChapters) && chapterNum >= totalChapters
  const startKnot = `ch${chapterNum}_start`
  const endKnot   = `ch${chapterNum}_end`

  // 确保以正确的 knot 开头
  if (!script.includes(`=== ${startKnot} ===`)) {
    // AI 可能用了不同的命名，找到第一个 knot 强制重命名
    const firstKnotMatch = script.match(/^===\s*(\w+)\s*===/m)
    if (firstKnotMatch && firstKnotMatch[1] !== startKnot) {
      script = script.replace(`=== ${firstKnotMatch[1]} ===`, `=== ${startKnot} ===`)
    } else if (!firstKnotMatch) {
      script = `=== ${startKnot} ===\n` + script
    }
  }

  if (!isLast) {
    // 确保有 chapter_end tag
    if (!/# chapter_end:/i.test(script)) {
      script = script.replace(/(\n\* \[)/, `\n# chapter_end: ${chapterNum + 1}\n\n$1`)
    }

    // 确保有 ch_end 节点
    // 注意：inkjs 不允许空 knot，必须有至少一行内容（-> DONE 作为占位）
    if (!script.includes(`=== ${endKnot} ===`)) {
      // 确保各分支都有 -> ch_end
      if (!script.includes(`-> ${endKnot}`)) {
        // 在 -> END 前替换
        script = script.replace(/-> END/g, `-> ${endKnot}`)
      }
      script = script.trimEnd() + `\n\n=== ${endKnot} ===\n-> DONE\n`
    } else {
      // 节点已存在，确保不为空
      const emptyKnotRe = new RegExp(`(=== ${endKnot} ===\\s*\\n)(\\s*)(===|$)`, 'm')
      script = script.replace(emptyKnotRe, `$1-> DONE\n\n$2$3`)
      const trailingEmptyKnotRe = new RegExp(`(=== ${endKnot} ===)\\s*$`)
      script = script.replace(trailingEmptyKnotRe, `$1\n-> DONE\n`)
    }
  } else {
    // 最终章：确保有 -> END
    if (!script.includes('-> END')) {
      script = script.trimEnd() + '\n-> END\n'
    }
    // 移除 chapter_end tag（如果 AI 还是加了）
    script = script.replace(/# chapter_end:\s*\d+\n?/g, '')
  }

  return script
}

// ─────────────────────────────────────────────────────────
// key 对齐：将 ch1 Ink 里的 scene/character key 映射到 world.json
// ─────────────────────────────────────────────────────────

/**
 * world.json 和 ch1 Ink 并发生成，两者的 scene/character key 可能不同。
 * 策略：
 *  - 若 Ink 里用了 world 里不存在的 scene key，替换为 world 里同位置 scene key
 *  - 若 Ink 里用了 world 里不存在的 character key，替换为 world 里同位置角色 key
 *  - 同步更新 world.meta.startScene
 */
function alignKeysWithWorld(inkScript, worldJson) {
  const sceneKeys     = Object.keys(worldJson.scenes     || {})
  const characterKeys = Object.keys(worldJson.characters || {})

  if (sceneKeys.length === 0 && characterKeys.length === 0) return inkScript

  let result = inkScript

  // ── scene key 对齐 ──────────────────────────────────────
  if (sceneKeys.length > 0) {
    const inkSceneKeys = [...new Set(
      [...result.matchAll(/# scene:\s*(\w+)/g)].map(m => m[1])
    )]

    const sceneMap = {}
    inkSceneKeys.forEach((k, i) => {
      if (!worldJson.scenes[k]) {
        sceneMap[k] = sceneKeys[i % sceneKeys.length]
      }
    })

    for (const [from, to] of Object.entries(sceneMap)) {
      result = result.replace(new RegExp(`(# scene:\\s*)${from}\\b`, 'g'), `$1${to}`)
    }

    // 同步 startScene 为第一个实际出现的 scene key
    const firstSceneMatch = result.match(/# scene:\s*(\w+)/)
    if (firstSceneMatch && worldJson.meta) {
      worldJson.meta.startScene = firstSceneMatch[1]
    }
  }

  // ── character key 对齐 ──────────────────────────────────
  if (characterKeys.length > 0) {
    const inkCharKeys = [...new Set(
      [...result.matchAll(/# character:\s*(\w+)/g)]
        .map(m => m[1])
        .filter(k => k !== 'none')
    )]

    const charMap = {}
    inkCharKeys.forEach((k, i) => {
      if (!worldJson.characters[k]) {
        charMap[k] = characterKeys[i % characterKeys.length]
      }
    })

    for (const [from, to] of Object.entries(charMap)) {
      result = result.replace(
        new RegExp(`(# character:\\s*)${from}\\b`, 'g'),
        `$1${to}`
      )
    }
  }

  return result
}
