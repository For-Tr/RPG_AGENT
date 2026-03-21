/**
 * GameLauncher.js
 * Phaser 游戏场景的统一入口
 *
 * 两种启动模式：
 *
 * 模式 A - 静态场景（旧有逻辑，降级兜底）：
 *   GameLauncher.launch({ gameId, params, world })
 *   → 从 SCENE_REGISTRY 选取内置 Scene 工厂，固定玩法
 *
 * 模式 B - 动态场景（方案 B 主路径）：
 *   GameLauncher.launchDynamic({ sceneCode, ctx })
 *   → 将 LLM 生成的 JS 代码字符串交给 SceneSandbox 执行
 *   → 失败时自动降级到 FallbackScene
 *
 * 注意：
 * - BattleScene 等静态场景文件导出工厂函数 createXxxScene(Phaser)
 * - FallbackScene 同样是工厂函数 createFallbackScene(Phaser)
 * - Phaser 是懒加载的，所有场景类必须在 Phaser import 完成后才能创建
 */

// ── 静态场景注册表（模式 A）────────────────────────────
// gameId → 动态 import 工厂函数的函数，工厂签名：(Phaser) => class extends Phaser.Scene
const SCENE_REGISTRY = {
  battle:         () => import('./scenes/BattleScene.js').then(m => m.createBattleScene),
  battle_forest:  () => import('./scenes/BattleScene.js').then(m => m.createBattleScene),
  battle_boss:    () => import('./scenes/BattleScene.js').then(m => m.createBattleScene),
  // puzzle:      () => import('./scenes/PuzzleScene.js').then(m => m.createPuzzleScene),
  // escape:      () => import('./scenes/EscapeScene.js').then(m => m.createEscapeScene),
}

class _GameLauncher {
  constructor() {
    this._phaserGame = null   // 当前运行的 Phaser.Game 实例
  }

  // ─────────────────────────────────────────────
  // 模式 B：动态场景（LLM 生成代码 + 沙箱执行）
  // ─────────────────────────────────────────────

  /**
   * 使用 LLM 生成的场景代码启动游戏
   * @param {object} options
   * @param {string}  options.sceneCode  - LLM 生成的 JS 函数体字符串
   * @param {object}  options.ctx        - 传入沙箱和 FallbackScene 的战斗上下文
   * @returns {Promise<{ outcome: string, data: object }>}
   */
  async launchDynamic({ sceneCode, ctx }) {
    if (this._phaserGame) {
      this._phaserGame.destroy(true)
      this._phaserGame = null
    }

    // 并行加载：Phaser 本体 + SceneSandbox
    const [Phaser, { createSceneFromCode }] = await Promise.all([
      import('phaser').then(m => m.default),
      import('./SceneSandbox.js')
    ])

    return new Promise((resolve) => {
      const overlay = document.getElementById('game-overlay')
      this._showOverlay(overlay)

      // 重启回调：销毁当前 Phaser 实例，用同一份 sceneCode 重新建场景
      const doRestart = () => {
        console.info('[GameLauncher] 用户点击刷新，重启 LLM 场景')
        if (this._phaserGame) {
          this._phaserGame.destroy(true)
          this._phaserGame = null
        }
        _launch()
      }

      const _launch = () => {
        // 用沙箱执行 LLM 代码，失败自动降级
        const { scene, usedFallback } = createSceneFromCode(
          Phaser,
          sceneCode,
          ctx,
          (result) => this._teardown(overlay, resolve, result),
          doRestart   // ← 传入刷新按钮回调
        )

        if (usedFallback) {
          console.info('[GameLauncher] 使用 FallbackScene（LLM 场景降级）')
        }

        this._phaserGame = new Phaser.Game(this._buildConfig(Phaser, scene))
      }

      _launch()
    })
  }

  // ─────────────────────────────────────────────
  // 模式 A：静态场景（内置固定玩法，全量降级）
  // ─────────────────────────────────────────────

  /**
   * 使用内置静态场景启动游戏
   * @param {object} options
   * @param {string}  options.gameId  - 对应 SCENE_REGISTRY 的 key
   * @param {object}  options.params  - Ink tag 解析出的参数
   * @param {object}  options.world   - world.json
   * @returns {Promise<{ outcome: string, data: object }>}
   */
  async launch({ gameId, params = {}, world = {} }) {
    if (this._phaserGame) {
      this._phaserGame.destroy(true)
      this._phaserGame = null
    }

    const factoryLoader = SCENE_REGISTRY[gameId] || SCENE_REGISTRY['battle']
    if (!factoryLoader) throw new Error(`[GameLauncher] 未知 gameId: ${gameId}`)

    const [Phaser, SceneFactory] = await Promise.all([
      import('phaser').then(m => m.default),
      factoryLoader()
    ])

    return new Promise((resolve) => {
      const overlay = document.getElementById('game-overlay')
      this._showOverlay(overlay)

      const SceneClass = SceneFactory(Phaser)
      const scene = new SceneClass({
        gameId, params, world,
        onComplete: (result) => this._teardown(overlay, resolve, result)
      })

      this._phaserGame = new Phaser.Game(this._buildConfig(Phaser, scene))
    })
  }

  // ─────────────────────────────────────────────
  // 内部工具
  // ─────────────────────────────────────────────

  _buildConfig(Phaser, scene) {
    return {
      type: Phaser.AUTO,
      width:  window.innerWidth,
      height: window.innerHeight,
      backgroundColor: '#0a0a0f',
      parent: 'game-canvas-mount',
      scene: [scene],
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH
      },
      physics: {
        default: 'arcade',
        arcade: { gravity: { y: 0 }, debug: false }
      }
    }
  }

  _showOverlay(overlay) {
    if (!overlay) return
    overlay.style.display = 'flex'
    overlay.style.opacity = '0'
    requestAnimationFrame(() => {
      overlay.style.transition = 'opacity 0.3s ease'
      overlay.style.opacity = '1'
    })
  }

  _teardown(overlay, resolve, result) {
    if (overlay) {
      overlay.style.opacity = '0'
      setTimeout(() => {
        overlay.style.display = 'none'
        overlay.style.transition = ''
      }, 300)
    }
    setTimeout(() => {
      if (this._phaserGame) {
        this._phaserGame.destroy(true)
        this._phaserGame = null
      }
      resolve(result || { outcome: 'lose', data: {} })
    }, 350)
  }
}

export const GameLauncher = new _GameLauncher()
