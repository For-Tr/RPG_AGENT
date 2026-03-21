/**
 * main.js
 * 应用入口：故事库展示、游戏启动
 * prod 环境：仅保留故事库，移除所有 AI 生成入口
 */

import { GameController } from './engine/GameController.js'

// API 路径前缀：prod 部署在 /mvp 子路由下，dev 直接在根路径
const API_BASE = import.meta.env.VITE_BASE?.replace(/\/$/, '') || ''

// ─────────────────────────────────────────────────────────
// DOM 引用
// ─────────────────────────────────────────────────────────

const launchScreen    = document.getElementById('launch-screen')
const gameScreen      = document.getElementById('game-screen')
const btnSave         = document.getElementById('btn-save')
const btnLoad         = document.getElementById('btn-load')
const btnAuto         = document.getElementById('btn-auto')
const btnBackLaunch   = document.getElementById('btn-back-launch')
const btnHistory      = document.getElementById('btn-history')
const btnHistoryClose = document.getElementById('btn-history-close')
const historyPanel    = document.getElementById('history-panel')
const historyListEl   = document.getElementById('history-list')
const storyListEl     = document.getElementById('story-list')
const libraryCountEl  = document.getElementById('library-count')

// AI 相关 DOM（prod 环境整块移除）
const btnGenerate    = document.getElementById('btn-generate')
const storyPromptEl  = document.getElementById('story-prompt')
const apiKeyEl       = document.getElementById('api-key')
const generateStatus = document.getElementById('generate-status')

// prod 环境：移除 AI 生成区块 DOM
if (import.meta.env.PROD) {
  document.getElementById('ai-divider')?.remove()
  document.getElementById('ai-form')?.remove()
}

const gameElements = {
  screen:          gameScreen,
  background:      document.getElementById('background'),
  effectOverlay:   document.getElementById('effect-overlay'),
  characters: {
    left:   document.getElementById('char-left'),
    center: document.getElementById('char-center'),
    right:  document.getElementById('char-right')
  },
  speakerName:     document.getElementById('speaker-name'),
  dialogText:      document.getElementById('dialog-text'),
  choiceContainer: document.getElementById('choice-container')
}

// ─────────────────────────────────────────────────────────
// 全局状态
// ─────────────────────────────────────────────────────────

let controller    = null
let autoPlayTimer = null
let isAutoPlay    = false

// ─────────────────────────────────────────────────────────
// 故事库
// ─────────────────────────────────────────────────────────

async function loadStoryList() {
  try {
    const res = await fetch(`${API_BASE}/api/stories`)
    if (!res.ok) throw new Error('接口异常')
    const list = await res.json()

    libraryCountEl.textContent = `${list.length} 个故事`

    if (list.length === 0) {
      storyListEl.innerHTML = import.meta.env.PROD
        ? '<div class="story-empty">暂无故事</div>'
        : '<div class="story-empty">还没有故事，AI 生成第一个吧 ✨</div>'
      return
    }

    storyListEl.innerHTML = ''
    for (const story of list) {
      storyListEl.appendChild(createStoryCard(story))
    }
  } catch (e) {
    storyListEl.innerHTML = `<div class="story-empty">加载失败: ${e.message}</div>`
  }
}

function createStoryCard(story) {
  const card = document.createElement('div')
  card.className = 'story-card'
  card.dataset.slug = story.slug

  const isBuiltin = story.createdAt === null
  const badge = isBuiltin ? '内置' : '已保存'

  card.innerHTML = `
    <span class="story-card-badge">${badge}</span>
    <div class="story-card-title">${escapeHtml(story.title)}</div>
    <div class="story-card-desc">${escapeHtml(story.description || '暂无简介')}</div>
  `

  card.addEventListener('click', () => playStoryBySlug(story.slug, story.title))
  return card
}

async function playStoryBySlug(slug, title) {
  setStatus(`加载《${title}》…`)

  document.querySelectorAll('.story-card').forEach(c => c.style.pointerEvents = 'none')
  if (btnGenerate) btnGenerate.disabled = true

  try {
    const [worldRes, inkJsonRes] = await Promise.all([
      fetch(`${API_BASE}/stories/${slug}.world.json`),
      fetch(`${API_BASE}/stories/${slug}.ink.json`)
    ])

    if (!worldRes.ok || !inkJsonRes.ok) throw new Error('故事文件加载失败')

    const world   = await worldRes.json()
    const inkJson = await inkJsonRes.json()

    await startGame(world, inkJson)
  } catch (e) {
    setStatus(`❌ ${e.message}`, true)
    document.querySelectorAll('.story-card').forEach(c => c.style.pointerEvents = '')
    if (btnGenerate) btnGenerate.disabled = false
  }
}

// ─────────────────────────────────────────────────────────
// 启动游戏
// ─────────────────────────────────────────────────────────

async function startGame(world, inkJson) {
  if (controller) controller.destroy()
  controller = new GameController(world, inkJson, gameElements)

  // 历史面板更新回调
  controller.onCheckpointUpdate = (checkpoints) => {
    renderHistoryPanel(checkpoints)
  }

  await controller.init()

  launchScreen.classList.add('hidden')
  gameScreen.classList.remove('hidden')

  // 重置历史面板
  historyPanel.classList.add('hidden')
  renderHistoryPanel([])

  controller.start()
}

// ─────────────────────────────────────────────────────────
// 历史面板渲染
// ─────────────────────────────────────────────────────────

function renderHistoryPanel(checkpoints) {
  if (!historyListEl) return

  if (checkpoints.length === 0) {
    historyListEl.innerHTML = '<div class="history-empty">还没有选择记录</div>'
    return
  }

  historyListEl.innerHTML = ''

  for (const cp of checkpoints) {
    const item = document.createElement('div')
    const isChosen = cp.chosenIndex >= 0
    item.className = `history-item ${isChosen ? 'chosen' : ''}`

    // 截断上下文文本
    const ctxText = truncate(cp.contextText, 28)

    // 选项列表
    const choicesHtml = cp.choices.map((c, i) => {
      const isSel = i === cp.chosenIndex
      const cls   = isChosen
        ? (isSel ? 'selected' : '')
        : 'pending'
      return `<div class="history-choice-opt ${cls}">${isSel ? '▶ ' : ''}${escapeHtml(truncate(c.text, 26))}</div>`
    }).join('')

    item.innerHTML = `
      <div class="history-item-inner">
        <span class="history-dot"></span>
        <div class="history-item-body">
          ${ctxText ? `<div class="history-context">${escapeHtml(ctxText)}</div>` : ''}
          <div class="history-choices">${choicesHtml}</div>
          ${!isChosen ? '' : '<div class="history-rewind-hint">↩ 点击回溯重选</div>'}
        </div>
      </div>
    `

    // 已做出选择的节点可以回溯
    if (isChosen) {
      item.addEventListener('click', () => {
        historyPanel.classList.add('hidden')
        controller?.rewindTo(cp.id)
      })
    }

    historyListEl.appendChild(item)
  }

  // 滚动到底部，显示最新节点
  historyListEl.scrollTop = historyListEl.scrollHeight
}

// ─────────────────────────────────────────────────────────
// 事件绑定
// ─────────────────────────────────────────────────────────

// 历史面板开关
btnHistory.addEventListener('click', () => {
  historyPanel.classList.toggle('hidden')
})
btnHistoryClose.addEventListener('click', () => {
  historyPanel.classList.add('hidden')
})

// AI 生成（仅 dev 环境注册，懒加载模块避免顶层 await）
if (!import.meta.env.PROD && btnGenerate) {
  btnGenerate.addEventListener('click', async () => {
    const prompt = storyPromptEl.value.trim()
    const apiKey = apiKeyEl.value.trim()

    if (!prompt) { setStatus('❌ 请输入故事设定', true); return }
    if (!apiKey) { setStatus('❌ 请输入智谱 API Key', true); return }

    btnGenerate.disabled = true
    document.querySelectorAll('.story-card').forEach(c => c.style.pointerEvents = 'none')

    try {
      const { generateStory } = await import('./ai/generate.js')
      const { worldJson, inkJson, slug } = await generateStory(
        prompt,
        apiKey,
        (msg) => setStatus(msg)
      )

      if (inkJson) {
        await loadStoryList()
        await startGame(worldJson, inkJson)
      } else {
        setStatus('编译中（不保存）…')
        const compileRes = await fetch('/api/compile-ink', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: worldJson.story?.inkScript || '' })
        })
        if (!compileRes.ok) throw new Error('Ink 编译失败，请重试')
        const fallbackJson = await compileRes.json()
        await startGame(worldJson, fallbackJson)
      }
    } catch (e) {
      setStatus(`❌ ${e.message}`, true)
      btnGenerate.disabled = false
      document.querySelectorAll('.story-card').forEach(c => c.style.pointerEvents = '')
    }
  })
}

// 存档
btnSave.addEventListener('click', () => {
  if (!controller) return
  localStorage.setItem('vn_save', controller.save())
  showToast('已存档 ✓')
})

// 读档
btnLoad.addEventListener('click', () => {
  if (!controller) return
  const state = localStorage.getItem('vn_save')
  if (!state) { showToast('没有存档'); return }
  controller.load(state)
  showToast('已读档 ✓')
})

// 自动播放
btnAuto.addEventListener('click', () => {
  isAutoPlay = !isAutoPlay
  btnAuto.style.color = isAutoPlay ? '#7ecfff' : ''
  if (isAutoPlay) autoPlay()
  else clearTimeout(autoPlayTimer)
})

function autoPlay() {
  if (!isAutoPlay) return
  document.querySelector('.continue-btn')?.click()
  autoPlayTimer = setTimeout(autoPlay, 2500)
}

// 返回启动画面
btnBackLaunch.addEventListener('click', () => {
  isAutoPlay = false
  clearTimeout(autoPlayTimer)
  if (controller) { controller.destroy(); controller = null }

  historyPanel.classList.add('hidden')
  gameScreen.classList.add('hidden')
  launchScreen.classList.remove('hidden')
  generateStatus?.classList.add('hidden')
  if (btnGenerate) btnGenerate.disabled = false
  document.querySelectorAll('.story-card').forEach(c => c.style.pointerEvents = '')

  gameElements.background.style.backgroundImage = ''
  gameElements.speakerName.textContent = ''
  gameElements.dialogText.textContent = ''
  gameElements.choiceContainer.innerHTML = ''
  for (const slot of Object.values(gameElements.characters)) {
    slot.style.opacity = '0'
    slot.dataset.charId = ''
  }

  loadStoryList()
})

// ─────────────────────────────────────────────────────────
// 工具函数
// ─────────────────────────────────────────────────────────

function setStatus(msg, isError = false) {
  if (!generateStatus) return
  generateStatus.classList.remove('hidden')
  generateStatus.textContent = msg
  generateStatus.style.color = isError ? '#ff7777' : '#7ecfff'
  generateStatus.style.background = isError ? 'rgba(255,80,80,0.1)' : 'rgba(80,150,255,0.1)'
}

function showToast(msg) {
  const toast = document.createElement('div')
  toast.textContent = msg
  toast.style.cssText = `
    position:fixed;top:1rem;left:50%;transform:translateX(-50%);
    background:rgba(10,10,30,0.9);color:#7ecfff;
    padding:0.5rem 1.5rem;border-radius:50px;
    border:1px solid rgba(120,180,255,0.3);
    font-family:var(--font-ui,sans-serif);font-size:0.85rem;
    z-index:999;transition:opacity 0.3s;
  `
  document.body.appendChild(toast)
  setTimeout(() => { toast.style.opacity = '0' }, 1500)
  setTimeout(() => toast.remove(), 1800)
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function truncate(str, maxLen) {
  if (!str) return ''
  const s = String(str)
  return s.length > maxLen ? s.slice(0, maxLen) + '…' : s
}

// ─────────────────────────────────────────────────────────
// 初始化
// ─────────────────────────────────────────────────────────

loadStoryList()
