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
  const step1 = code
    // ── 私有属性误写修复（LLM 把 Phaser 公有 manager 写成私有属性）──────────
    .replace(/this\._time\./g, 'this.time.')
    .replace(/this\._tweens\./g, 'this.tweens.')
    .replace(/this\._input\./g, 'this.input.')
    .replace(/this\._cameras\./g, 'this.cameras.')
    .replace(/this\._add\./g, 'this.add.')
    .replace(/this\._physics\./g, 'this.physics.')
    .replace(/this\._sound\./g, 'this.sound.')
    .replace(/this\._scene\./g, 'this.scene.')
    .replace(/this\._sys\./g, 'this.sys.')

    // ── Phaser API 误用修复 ──────────────────────────────────────────────────
    // circ.setRadius(n) 不存在 → circ.setScale(factor)
    // 这里只做保守修复：把 setRadius(n) 改为 setScale(1)（不知道原始半径）
    // 并在旁边加注释提示。真正的修复需要 LLM 重写，但至少不会运行时崩溃
    .replace(/\.setRadius\s*\(\s*([^)]+)\s*\)/g, (_, r) => `.setScale(1) /* setRadius(${r}) 不存在，已替换为 setScale(1) */`)

    // obj.width = n（只读属性赋值）→ obj.setScale(...)
    // 仅处理简单的 someObj.width = digit 形式
    .replace(/(\w+)\.width\s*=\s*(\d+)/g, (_, obj, val) => `${obj}.scaleX = ${val} / (${obj}.width || ${val}) /* .width 只读 */`)
    .replace(/(\w+)\.height\s*=\s*(\d+)/g, (_, obj, val) => `${obj}.scaleY = ${val} / (${obj}.height || ${val}) /* .height 只读 */`)

    // tweens.add({ strokeColor: ... }) Phaser tween 不能处理描边色，直接删掉该属性
    .replace(/strokeColor\s*:\s*[^,}]+,?/g, '/* strokeColor tween 不支持 */')

    // setTimeout / setInterval → 注释警告（无法完全替换，但让开发者看到提示）
    .replace(/\bsetTimeout\s*\(/g, 'this.time.delayedCall(/* ⚠️ 已替换 setTimeout → delayedCall */ ')
    .replace(/\bsetInterval\s*\(/g, 'this.time.addEvent(/* ⚠️ 已替换 setInterval → addEvent */ ')

    // obj.stopTweens() 不是 Phaser GameObject 的方法（Phaser 没有这个 API）
    // 正确写法是 this.tweens.killTweensOf(obj)，但 patch 阶段无法安全替换（不知道 scene 引用）
    // 改为空函数调用，避免运行期崩溃 → (() => {})()
    .replace(/\b(\w+)\.stopTweens\s*\(\s*\)/g, '(() => { /* stopTweens 不存在，已移除 */ })()')

  // ── 管道运算符 |> ──────────────────────────────────────────────────────────
  return fixPipeOperator(step1)
}

/**
 * 括号平衡算法：修复管道运算符 |>
 * expr |> (param => body)  →  ;((param) => { body })(expr)
 * LLM 偶尔输出此语法（是 TC39 stage 2 提案，new Function 不支持）
 */
function fixPipeOperator(code) {
  if (!code.includes('|>')) return code
  let result = ''
  let i = 0
  while (i < code.length) {
    const pipeIdx = code.indexOf('|>', i)
    if (pipeIdx === -1) { result += code.slice(i); break }

    const before   = code.slice(i, pipeIdx).trimEnd()
    const splitAt  = Math.max(before.lastIndexOf('\n'), before.lastIndexOf(';'))
    const exprStr  = splitAt >= 0 ? before.slice(splitAt + 1) : before
    const prefix   = splitAt >= 0 ? before.slice(0, splitAt + 1) : ''

    let j = pipeIdx + 2
    while (j < code.length && /\s/.test(code[j])) j++

    if (code[j] !== '(') { result += code.slice(i, pipeIdx + 2); i = pipeIdx + 2; continue }

    // 平衡括号找匹配的 )
    let depth = 0, arrowEnd = -1
    for (let k = j; k < code.length; k++) {
      if (code[k] === '(') depth++
      else if (code[k] === ')') { depth--; if (depth === 0) { arrowEnd = k; break } }
    }
    if (arrowEnd === -1) { result += code.slice(i, pipeIdx + 2); i = pipeIdx + 2; continue }

    const inner    = code.slice(j + 1, arrowEnd)
    const arrowIdx = inner.indexOf('=>')
    if (arrowIdx === -1) { result += code.slice(i, pipeIdx + 2); i = pipeIdx + 2; continue }

    const param = inner.slice(0, arrowIdx).trim()
    const body  = inner.slice(arrowIdx + 2).trim()
    result += prefix + `;((${param}) => { ${body} })(${exprStr.trim()})`
    i = arrowEnd + 1
  }
  return result
}

/**
 * 在游戏画布容器右上角注入一个悬浮刷新按钮（仅限 LLM 动态场景）
 * 点击后调用 onRestart()，由 GameLauncher 负责销毁旧实例并重建
 * 按钮会在场景结束时（onComplete 触发时）被自动移除
 */
function _injectRestartButton(onRestart, onCleanup) {
  const mount = document.getElementById('game-canvas-mount')
  if (!mount) return null

  const btn = document.createElement('button')
  btn.id = '_sandbox_restart_btn'
  btn.title = '重新运行场景'
  btn.innerHTML = '↺'
  btn.style.cssText = [
    'position:absolute', 'top:10px', 'right:10px', 'z-index:9999',
    'width:32px', 'height:32px', 'border-radius:50%',
    'background:rgba(0,0,0,0.45)', 'border:1px solid rgba(255,255,255,0.25)',
    'color:rgba(255,255,255,0.7)', 'font-size:18px', 'line-height:1',
    'cursor:pointer', 'display:flex', 'align-items:center', 'justify-content:center',
    'transition:background 0.15s, color 0.15s', 'padding:0', 'user-select:none'
  ].join(';')

  btn.onmouseenter = () => {
    btn.style.background = 'rgba(255,255,255,0.18)'
    btn.style.color = '#fff'
  }
  btn.onmouseleave = () => {
    btn.style.background = 'rgba(0,0,0,0.45)'
    btn.style.color = 'rgba(255,255,255,0.7)'
  }
  btn.onclick = () => {
    _removeRestartButton()
    onRestart()
  }

  // mount 需要是 relative/absolute 定位才能让按钮绝对定位生效
  if (getComputedStyle(mount).position === 'static') {
    mount.style.position = 'relative'
  }
  mount.appendChild(btn)

  // 注册清理回调（场景结束时调用）
  onCleanup(() => _removeRestartButton())
  return btn
}

function _removeRestartButton() {
  const btn = document.getElementById('_sandbox_restart_btn')
  if (btn) btn.remove()
}

export function createSceneFromCode(Phaser, sceneCode, ctx, onComplete, onRestart) {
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
    // 注意：不加 "use strict"，因为 LLM 输出的 class 语法在严格模式下仍可运行，
    // 而部分 LLM 输出的代码包含 "use strict" 的错误位置会导致 SyntaxError。
    // 通过 var 声明遮蔽危险全局变量，达到"尽力隔离"效果。
    const wrappedCode = `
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

    // ── 运行期方法级防护：所有方法异常隔离 ──────────────────────────────
    _wrapSceneMethods(scene, ctx, onComplete)

    // ── 注入刷新按钮（仅 LLM 动态场景，且调用方提供了 onRestart 时）────
    if (typeof onRestart === 'function') {
      _injectRestartButton(onRestart, (cleanupFn) => {
        // 在 scene._done 被调用时（正常结束/超时结束）触发清理
        const prevDone = scene._done
        if (typeof prevDone === 'function') {
          scene._done = function (result) {
            cleanupFn()
            return prevDone.call(this, result)
          }
        }
      })
    }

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

/**
 * 对 LLM Scene 实例的所有方法做运行期防护，防止内部事件链静默中断。
 *
 * 覆盖范围：
 * 1. Phaser 生命周期方法（preload / create / update / shutdown / destroy）
 * 2. LLM 自定义方法（实例上所有下划线开头的方法，如 _attack / _enemyTurn 等）
 *
 * 策略：
 * - 任何方法抛出异常 → 仅 console.error，不向外冒泡（避免 Phaser 崩溃）
 * - 不自动退出：玩家可通过右上角 ↺ 按钮手动刷新场景
 * - 仅保留 5min 全局超时作为最后防线
 */
function _wrapSceneMethods(scene, ctx, onComplete) {
  // ── 完成状态（防重复调用 onComplete）─────────────────────
  let completed = false
  const safeComplete = (result) => {
    if (completed) return
    completed = true
    if (globalTimer) clearTimeout(globalTimer)
    try { onComplete(result) } catch (_) {}
  }

  // ── 全局超时保底（5min）：防止游戏逻辑设计缺陷导致永远无法结束 ─
  // 仅作为最后防线，正常游戏不会触发
  const globalTimer = setTimeout(() => {
    if (!completed) {
      console.warn('[SceneSandbox] 全局超时（5min），强制退出（outcome: timeout）')
      safeComplete({ outcome: 'timeout', data: { reason: 'global_timeout' } })
    }
  }, 5 * 60 * 1000)

  // ── Phaser 生命周期方法异常隔离 ───────────────────────────
  // 仅做异常捕获，不做任何自动退出逻辑
  const LIFECYCLE = ['preload', 'create', 'update', 'shutdown', 'destroy']
  for (const name of LIFECYCLE) {
    if (typeof scene[name] !== 'function') continue
    const original = scene[name].bind(scene)
    scene[name] = function (...args) {
      try {
        return original(...args)
      } catch (err) {
        console.error(`[SceneSandbox] scene.${name}() 异常:`, err.message)
        if (import.meta.env?.DEV) console.error(err.stack)
      }
    }
  }

  // ── LLM 自定义方法异常隔离（下划线开头）─────────────────
  // 异常只打日志，不触发任何自动退出
  const proto = Object.getPrototypeOf(scene)
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (!name.startsWith('_')) continue
    if (typeof proto[name] !== 'function') continue
    const original = proto[name].bind(scene)
    scene[name] = function (...args) {
      try {
        return original(...args)
      } catch (err) {
        console.error(`[SceneSandbox] scene.${name}() 异常:`, err.message)
        if (import.meta.env?.DEV) console.error(err.stack)
      }
    }
  }

  // ── 拦截 this._done：正常结束时清理全局定时器 ────────────
  if (scene._done && typeof scene._done === 'function') {
    const originalDone = scene._done
    scene._done = function (result) {
      safeComplete(result)        // 标记 completed，清理 globalTimer
      return originalDone(result) // 触发 GameLauncher resolve
    }
  }
}
