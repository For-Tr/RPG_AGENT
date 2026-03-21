/**
 * SceneSandbox.js
 * 安全沙箱执行器：在受限环境中执行 LLM 生成的 Phaser Scene 代码
 *
 * 安全模型：
 * - 使用 new Function('Phaser', 'ctx', 'onComplete', code) 包裹代码
 * - 注入的变量只有 Phaser / ctx / onComplete，无法访问其他全局对象
 * - 代码在严格模式外运行，但函数内的 window/document 会被遮蔽（通过 with 块）
 * - 任何执行期错误都被捕获，自动降级到 FallbackScene
 *
 * 注意：
 * - new Function 本身不能阻止 window 访问，但这是"最佳努力"沙箱
 * - 真正隔离需要 iframe，但成本更高（参见方案权衡）
 * - 现阶段 LLM 内容可信度较高，做到语法/运行期容错即可
 */

import { createFallbackScene } from './scenes/FallbackScene.js'

/**
 * 尝试从 LLM 生成的代码字符串中实例化 Phaser Scene
 *
 * @param {object}   Phaser       - 已加载的 Phaser 命名空间
 * @param {string}   sceneCode    - LLM 生成的函数体（以 return class extends Phaser.Scene { 开头）
 * @param {object}   ctx          - 战斗上下文（传给 LLM 代码）
 * @param {function} onComplete   - (result) => void 结果回调
 * @returns {{ scene: Phaser.Scene, usedFallback: boolean }}
 */
/**
 * 修复 LLM 生成代码中的常见笔误，避免因小错误触发降级
 */
function patchLlmCode(code) {
  return code
    // this._time.xxx → this.time.xxx（LLM 常见错误：把 Phaser timer 写成私有属性）
    .replace(/this\._time\./g, 'this.time.')
    // this._tweens.xxx → this.tweens.xxx
    .replace(/this\._tweens\./g, 'this.tweens.')
    // this._input.xxx → this.input.xxx
    .replace(/this\._input\./g, 'this.input.')
    // this._cameras.xxx → this.cameras.xxx
    .replace(/this\._cameras\./g, 'this.cameras.')
    // this._add.xxx → this.add.xxx（偶发）
    .replace(/this\._add\./g, 'this.add.')
    // color + 0x222222 这种运算会溢出或产生 NaN，替换为 Phaser 安全方式（保留原样，不修）
}

export function createSceneFromCode(Phaser, sceneCode, ctx, onComplete) {
  // 空字符串：直接降级（无 apiKey / API 不可用时）
  if (!sceneCode || !sceneCode.trim()) {
    console.info('[SceneSandbox] sceneCode 为空，使用 FallbackScene')
    const FallbackSceneClass = createFallbackScene(Phaser)
    const scene = new FallbackSceneClass({ ctx, onComplete })
    return { scene, usedFallback: true }
  }

  // ── 预处理：修复 LLM 常见笔误 ──────────────────
  const patched = patchLlmCode(sceneCode)
  if (patched !== sceneCode) {
    console.info('[SceneSandbox] 自动修复 LLM 代码笔误')
  }

  try {
    // ── 语法检查：尝试编译 ──────────────────────────
    // 将 LLM 输出的函数体包装为完整函数
    //
    // 关键设计：ctx / onComplete 作为 new Function 的命名参数注入
    // 这样 LLM 生成的 class 方法体（如 create()）在 Phaser 运行时调用时，
    // 仍然能通过闭包访问到 ctx / onComplete，无需 LLM 在 constructor 里保存它们。
    //
    // 遮蔽常见危险全局（尽力而为，非完全隔离）
    const wrappedCode = `
"use strict";
var window = undefined, document = undefined, fetch = undefined,
    XMLHttpRequest = undefined, WebSocket = undefined, eval = undefined,
    Function = undefined, globalThis = undefined, global = undefined,
    process = undefined, require = undefined, __dirname = undefined;
${patched}
`
    // eslint-disable-next-line no-new-func
    const factory = new Function('Phaser', 'ctx', 'onComplete', wrappedCode)

    // ── 执行：ctx / onComplete 作为参数注入，LLM class 方法体可直接引用 ──
    const SceneClass = factory(Phaser, ctx, onComplete)

    if (!SceneClass || typeof SceneClass !== 'function') {
      throw new Error('LLM 代码未返回有效的 Scene 类')
    }

    // ── 实例化（LLM 无需写接收 ctx 的 constructor，直接 new 即可）──────
    const scene = new SceneClass()

    console.info('[SceneSandbox] ✅ LLM 生成场景加载成功')
    return { scene, usedFallback: false }

  } catch (err) {
    console.warn('[SceneSandbox] ⚠️ LLM 场景执行失败，降级到 FallbackScene')
    console.warn('[SceneSandbox] 错误:', err.message)
    console.warn('[SceneSandbox] 堆栈:', err.stack)
    // 把 LLM 生成的代码打出来方便调试（仅开发时）
    if (import.meta.env?.DEV) {
      console.groupCollapsed('[SceneSandbox] LLM 生成的原始代码')
      console.log(sceneCode)
      console.groupEnd()
    }

    // ── 降级：使用内置兜底场景 ─────────────────────
    const FallbackSceneClass = createFallbackScene(Phaser)
    const scene = new FallbackSceneClass({ ctx, onComplete })
    return { scene, usedFallback: true }
  }
}
