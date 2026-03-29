/**
 * main.js
 * 应用入口：故事库展示、游戏启动
 *
 * 权限划分：
 *   游客（未登录）  → 仅浏览故事库，点击内置故事即可游玩
 *   VIP（已登录）   → 全功能：AI 生成故事、章节流式生成、云端存档
 *
 * 注册已关闭，账号由管理员内置
 */

import { GameController } from './engine/GameController.js'
import { InkFlowEditor } from './engine/InkFlowEditor.js'
import {
  getUser, isLoggedIn, getToken,
  login, logout, verifySession
} from './auth/auth.js'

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

// 开放世界模式
const worldScreen       = document.getElementById('world-screen')
const worldListEl       = document.getElementById('world-list')
const worldListCountEl  = document.getElementById('world-list-count')
const worldCreateSection= document.getElementById('world-create-section')
const worldPromptEl     = document.getElementById('world-prompt')
const worldApiKeyEl     = document.getElementById('world-api-key')
const worldCreateStatus = document.getElementById('world-create-status')
const btnCreateWorld    = document.getElementById('btn-create-world')
const btnWorldBack      = document.getElementById('btn-world-back')
const worldTitleBar     = document.getElementById('world-title-bar')
const worldStatusBar    = document.getElementById('world-status-bar')
const panelVn           = document.getElementById('panel-vn')
const panelWorld        = document.getElementById('panel-world')
const panelMarket       = document.getElementById('panel-market')
const panelEditor       = document.getElementById('panel-editor')
const tabVn             = document.getElementById('tab-vn')
const tabWorld          = document.getElementById('tab-world')
const tabMarket         = document.getElementById('tab-market')
const tabEditor         = document.getElementById('tab-editor')

// 内容市场
const marketListEl      = document.getElementById('market-list')
const marketCountEl     = document.getElementById('market-count')

// Ink 编辑器
const inkFlowchartEl    = document.getElementById('ink-flowchart')
const inkPreviewCodeEl  = document.getElementById('ink-preview-code')
const editorPropsEl     = document.getElementById('editor-props')
const editorStorySelect = document.getElementById('editor-story-select')
const btnEditorNewNode  = document.getElementById('btn-editor-new-node')
const btnEditorExport   = document.getElementById('btn-editor-export')
const btnEditorImport   = document.getElementById('btn-editor-import')
const btnEditorCopy     = document.getElementById('btn-editor-copy')
const propNodeType      = document.getElementById('prop-node-type')
const propNodeContent   = document.getElementById('prop-node-content')
const propNodeSpeaker   = document.getElementById('prop-node-speaker')
const propNodeChoices   = document.getElementById('prop-node-choices')
const propChoiceGroup   = document.getElementById('prop-choice-group')
const btnPropSave       = document.getElementById('btn-prop-save')
const btnPropDelete     = document.getElementById('btn-prop-delete')

// 用户栏
const userBarGuest  = document.getElementById('user-bar-guest')
const userBarLogged = document.getElementById('user-bar-logged')
const userNameEl    = document.getElementById('user-name')
const btnOpenLogin  = document.getElementById('btn-open-login')
const btnLogout     = document.getElementById('btn-logout')

// AI 生成区（VIP 专属）
const aiSection      = document.getElementById('ai-section')
const btnGenerate    = document.getElementById('btn-generate')
const storyPromptEl  = document.getElementById('story-prompt')
const apiKeyEl       = document.getElementById('api-key')
const generateStatus = document.getElementById('generate-status')

// 认证弹窗（纯登录，无注册）
const authModal       = document.getElementById('auth-modal')
const authModalClose  = document.getElementById('auth-modal-close')
const loginUsernameEl = document.getElementById('auth-login-username')
const loginPasswordEl = document.getElementById('auth-login-password')
const loginErrorEl    = document.getElementById('auth-login-error')
const btnAuthLogin    = document.getElementById('btn-auth-login')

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
let _currentSlug  = null   // 当前故事 slug（VIP 云端存档需要）

// ─────────────────────────────────────────────────────────
// 用户栏渲染
// ─────────────────────────────────────────────────────────

function renderUserBar() {
  const user = getUser()
  if (user) {
    userBarGuest.classList.add('hidden')
    userBarLogged.classList.remove('hidden')
    userNameEl.textContent = user.username
    aiSection?.classList.remove('hidden')
  } else {
    userBarGuest.classList.remove('hidden')
    userBarLogged.classList.add('hidden')
    aiSection?.classList.add('hidden')
  }
}

// ─────────────────────────────────────────────────────────
// 认证弹窗（仅登录）
// ─────────────────────────────────────────────────────────

function openAuthModal() {
  authModal.classList.remove('hidden')
  loginErrorEl.classList.add('hidden')
  loginUsernameEl.value = ''
  loginPasswordEl.value = ''
  setTimeout(() => loginUsernameEl.focus(), 100)
}

function closeAuthModal() {
  authModal.classList.add('hidden')
  loginErrorEl.classList.add('hidden')
  loginUsernameEl.value = ''
  loginPasswordEl.value = ''
}

btnOpenLogin.addEventListener('click', openAuthModal)
authModalClose.addEventListener('click', closeAuthModal)
authModal.addEventListener('click', e => { if (e.target === authModal) closeAuthModal() })

btnAuthLogin.addEventListener('click', async () => {
  const username = loginUsernameEl.value.trim()
  const password = loginPasswordEl.value.trim()
  if (!username || !password) {
    showAuthError('请填写用户名和密码')
    return
  }
  btnAuthLogin.disabled = true
  btnAuthLogin.textContent = '登录中…'
  const result = await login(username, password)
  btnAuthLogin.disabled = false
  btnAuthLogin.textContent = '登录'
  if (result.error) {
    showAuthError(result.error)
  } else {
    closeAuthModal()
    renderUserBar()
    renderWorldCreateSection()
    loadStoryList()
    showToast(`欢迎回来，${result.user.username} ✦`)
  }
})

// Enter 快捷提交
loginPasswordEl.addEventListener('keydown', e => { if (e.key === 'Enter') btnAuthLogin.click() })
loginUsernameEl.addEventListener('keydown', e => { if (e.key === 'Enter') loginPasswordEl.focus() })

// 退出登录
btnLogout.addEventListener('click', () => {
  logout()
  renderUserBar()
  loadStoryList()
  showToast('已退出登录')
})

function showAuthError(msg) {
  loginErrorEl.textContent = msg
  loginErrorEl.classList.remove('hidden')
}

// ─────────────────────────────────────────────────────────
// 故事库
// ─────────────────────────────────────────────────────────

async function loadStoryList() {
  try {
    const headers = {}
    if (isLoggedIn()) headers['Authorization'] = `Bearer ${getToken()}`
    const res = await fetch(`${API_BASE}/api/stories`, { headers })
    if (!res.ok) throw new Error('接口异常')
    const list = await res.json()

    libraryCountEl.textContent = `${list.length} 个故事`

    if (list.length === 0) {
      storyListEl.innerHTML = isLoggedIn()
        ? '<div class="story-empty">还没有故事，AI 生成第一个吧 ✨</div>'
        : '<div class="story-empty">暂无故事</div>'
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

  const isVip      = story.source === 'vip'
  const isBuiltin  = story.createdAt === null
  const isPublic   = story.isPublic === true
  const isMyStory  = isVip && isLoggedIn() && getUser()?.id === story.userId

  const badge      = isVip ? '✦ VIP' : (isBuiltin ? '内置' : '已保存')
  const badgeClass = isVip ? 'story-card-badge story-card-badge-vip' : 'story-card-badge'

  card.innerHTML = `
    <span class="${badgeClass}">${badge}</span>
    <div class="story-card-title">${escapeHtml(story.title)}</div>
    <div class="story-card-desc">${escapeHtml(story.description || '暂无简介')}</div>
    ${story.author ? `<div class="story-card-author">by ${escapeHtml(story.author)}</div>` : ''}
  `

  // VIP 自己的故事：底部追加一条操作栏（公开开关）
  if (isMyStory) {
    const bar = document.createElement('div')
    bar.style.cssText = [
      'display:flex', 'align-items:center', 'justify-content:space-between',
      'margin-top:10px', 'padding-top:8px',
      'border-top:1px solid rgba(255,255,255,0.08)',
      'cursor:default'
    ].join(';')
    bar.addEventListener('click', e => e.stopPropagation())

    // 左侧：状态文字
    const label = document.createElement('span')
    label.style.cssText = 'font-size:0.7rem;transition:color 0.25s;user-select:none'
    const setLabel = (pub) => {
      label.textContent  = pub ? '🌐 公开' : '🔒 私有'
      label.style.color  = pub ? '#7ecfff' : 'rgba(255,255,255,0.3)'
    }
    setLabel(isPublic)

    // 右侧：Toggle Switch
    const switchWrap = document.createElement('label')
    switchWrap.title = isPublic ? '点击设为私有' : '点击公开，游客可游玩'
    switchWrap.style.cssText = [
      'position:relative', 'display:inline-flex', 'align-items:center',
      'width:36px', 'height:20px', 'cursor:pointer', 'flex-shrink:0'
    ].join(';')

    const hiddenInput = document.createElement('input')
    hiddenInput.type    = 'checkbox'
    hiddenInput.checked = isPublic
    hiddenInput.style.cssText = 'opacity:0;width:0;height:0;position:absolute'

    const track = document.createElement('span')
    const setTrack = (pub) => {
      track.style.cssText = [
        'position:absolute', 'inset:0', 'border-radius:20px',
        'transition:background 0.25s',
        `background:${pub ? '#3b9eff' : 'rgba(255,255,255,0.12)'}`
      ].join(';')
    }
    setTrack(isPublic)

    const thumb = document.createElement('span')
    const setThumb = (pub) => {
      thumb.style.cssText = [
        'position:absolute', 'top:3px', 'width:14px', 'height:14px',
        'border-radius:50%', 'background:#fff',
        'transition:left 0.25s',
        `left:${pub ? '19px' : '3px'}`
      ].join(';')
    }
    setThumb(isPublic)

    let busy = false
    switchWrap.addEventListener('click', async (e) => {
      e.stopPropagation()
      if (busy) return
      busy = true
      const nowPublic = hiddenInput.checked
      const action    = nowPublic ? 'unpublish' : 'publish'
      // 先乐观更新 UI
      hiddenInput.checked = !nowPublic
      setTrack(!nowPublic)
      setThumb(!nowPublic)
      setLabel(!nowPublic)
      switchWrap.title = !nowPublic ? '点击设为私有' : '点击公开，游客可游玩'
      try {
        const res = await fetch(`${API_BASE}/api/vip/${action}/${encodeURIComponent(story.slug)}`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${getToken()}` }
        })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '操作失败')
        showToast(!nowPublic ? '已公开，游客可游玩 🌐' : '已设为私有 🔒')
        // 静默刷新列表（不打断当前视图）
        loadStoryList()
      } catch (err) {
        // 回滚 UI
        hiddenInput.checked = nowPublic
        setTrack(nowPublic)
        setThumb(nowPublic)
        setLabel(nowPublic)
        switchWrap.title = nowPublic ? '点击设为私有' : '点击公开，游客可游玩'
        showToast(`❌ ${err.message}`)
      } finally {
        busy = false
      }
    })

    switchWrap.appendChild(hiddenInput)
    switchWrap.appendChild(track)
    switchWrap.appendChild(thumb)

    bar.appendChild(label)
    bar.appendChild(switchWrap)
    card.appendChild(bar)
  }

  card.addEventListener('click', () => {
    if (isVip) {
      playVipStory(story.slug, story.title, isPublic)
    } else {
      playStoryBySlug(story.slug, story.title)
    }
  })

  return card
}

// 加载内置故事（文件系统）
async function playStoryBySlug(slug, title) {
  setStatus(`加载《${title}》…`)
  setCardsDisabled(true)

  try {
    const [worldRes, inkJsonRes] = await Promise.all([
      fetch(`${API_BASE}/stories/${slug}.world.json`),
      fetch(`${API_BASE}/stories/${slug}.ink.json`)
    ])
    if (!worldRes.ok || !inkJsonRes.ok) throw new Error('故事文件加载失败')

    const world   = await worldRes.json()
    const inkJson = await inkJsonRes.json()

    await startGame(world, inkJson, {}, slug)
  } catch (e) {
    setStatus(`❌ ${e.message}`, true)
    setCardsDisabled(false)
  }
}

// 加载 VIP 故事（数据库）
// isPublicStory=true 时游客也可访问（走 /api/public/stories/:slug）
async function playVipStory(slug, title, isPublicStory = false) {
  const loggedIn = isLoggedIn()

  // 私有故事：必须登录
  if (!isPublicStory && !loggedIn) {
    openAuthModal()
    showToast('请先登录以游玩 VIP 故事')
    return
  }

  setStatus(`加载《${title}》…`)
  setCardsDisabled(true)

  try {
    let storyData

    if (loggedIn) {
      // VIP 自己登录：走认证接口（可获得完整 sceneCache + isPublic 状态）
      const res = await fetch(`${API_BASE}/api/vip/stories/${encodeURIComponent(slug)}`, {
        headers: { 'Authorization': `Bearer ${getToken()}` }
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || '加载故事失败')
      }
      storyData = await res.json()
    } else {
      // 游客：走公开接口（仅公开故事可访问）
      const res = await fetch(`${API_BASE}/api/public/stories/${encodeURIComponent(slug)}`)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || '故事不存在或未公开')
      }
      storyData = await res.json()
    }

    const { worldJson, inkJson, inkScript, storyId, sceneCache, maxChapter } = storyData

    const apiKey = apiKeyEl?.value.trim() || ''

    // sceneCache 注入 chapterOptions，让 GameController 预热内存缓存
    // maxChapter 告诉 GameController 已持久化到第几章，重进时直接跳转无需重新生成
    // 游客无 apiKey，但有 sceneCache + maxChapter 时仍能完整游玩已生成的内容
    const chapterOptions = {
      currentScript: inkScript || '',
      devMode:       !!(apiKey),   // 有 apiKey 才开启新章节生成模式
      slug,
      isVip:         loggedIn,
      storyId,
      sceneCache:    sceneCache || {},
      maxChapter:    maxChapter  || 1   // 已持久化的最大章节号
    }
    if (apiKey) chapterOptions.apiKey = apiKey

    await startGame(worldJson, inkJson, chapterOptions, slug)
  } catch (e) {
    setStatus(`❌ ${e.message}`, true)
    setCardsDisabled(false)
  }
}

// ─────────────────────────────────────────────────────────
// 启动游戏
// ─────────────────────────────────────────────────────────

async function startGame(world, inkJson, chapterOptions = {}, slug = '') {
  _currentSlug = slug

  if (controller) controller.destroy()
  controller = new GameController(world, inkJson, gameElements, chapterOptions)

  controller.onCheckpointUpdate = (checkpoints) => renderHistoryPanel(checkpoints)
  controller.onChapterStatus    = (msg) => showChapterStatus(msg)
  controller.onChapterChange    = (chapterNum) => showToast(`✦ 第${chapterNum}章`)

  await controller.init()

  launchScreen.classList.add('hidden')
  gameScreen.classList.remove('hidden')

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
    const item     = document.createElement('div')
    const isChosen = cp.chosenIndex >= 0
    item.className = `history-item ${isChosen ? 'chosen' : ''}`

    const ctxText     = truncate(cp.contextText, 28)
    const choicesHtml = cp.choices.map((c, i) => {
      const isSel = i === cp.chosenIndex
      const cls   = isChosen ? (isSel ? 'selected' : '') : 'pending'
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
    if (isChosen) {
      item.addEventListener('click', () => {
        historyPanel.classList.add('hidden')
        controller?.rewindTo(cp.id)
      })
    }
    historyListEl.appendChild(item)
  }
  historyListEl.scrollTop = historyListEl.scrollHeight
}

// ─────────────────────────────────────────────────────────
// 事件绑定
// ─────────────────────────────────────────────────────────

btnHistory.addEventListener('click', () => historyPanel.classList.toggle('hidden'))
btnHistoryClose.addEventListener('click', () => historyPanel.classList.add('hidden'))

// 存档：VIP 云端，游客本地
btnSave.addEventListener('click', async () => {
  if (!controller) return
  if (isLoggedIn() && _currentSlug) {
    const saveData = JSON.parse(controller.save())
    try {
      const res = await fetch(`${API_BASE}/api/vip/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`
        },
        body: JSON.stringify({ slug: _currentSlug, ...saveData })
      })
      if (res.ok) { showToast('已云端存档 ☁️✓'); return }
    } catch { /* 降级本地 */ }
    localStorage.setItem('vn_save', controller.save())
    showToast('云端存档失败，已本地存档')
  } else {
    localStorage.setItem('vn_save', controller.save())
    showToast('已存档 ✓')
  }
})

// 读档：VIP 优先云端，游客读本地
btnLoad.addEventListener('click', async () => {
  if (!controller) return
  if (isLoggedIn() && _currentSlug) {
    try {
      const res = await fetch(`${API_BASE}/api/vip/load/${encodeURIComponent(_currentSlug)}`, {
        headers: { 'Authorization': `Bearer ${getToken()}` }
      })
      if (res.ok) {
        const saveData = await res.json()
        controller.load(JSON.stringify({
          inkState:           saveData.inkState,
          checkpoints:        saveData.checkpoints,
          lastScene:          saveData.lastScene,
          lastText:           saveData.lastText,
          idSeq:              saveData.idSeq,
          currentScript:      saveData.currentScript,
          currentChapterNum:  saveData.currentChapterNum,
          pendingNextChapter: saveData.pendingNextChapter
        }))
        showToast('已读取云端存档 ☁️')
        return
      }
    } catch { /* 降级本地 */ }
  }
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
  _currentSlug = null

  historyPanel.classList.add('hidden')
  gameScreen.classList.add('hidden')
  launchScreen.classList.remove('hidden')
  generateStatus?.classList.add('hidden')
  setCardsDisabled(false)

  if (_chapterStatusEl) { _chapterStatusEl.remove(); _chapterStatusEl = null }
  clearTimeout(_chapterStatusTimer)

  gameElements.background.style.backgroundImage = ''
  gameElements.speakerName.textContent = ''
  gameElements.dialogText.textContent  = ''
  gameElements.choiceContainer.innerHTML = ''
  for (const slot of Object.values(gameElements.characters)) {
    slot.style.opacity = '0'
    slot.dataset.charId = ''
  }

  loadStoryList()
})

// AI 生成（VIP 专属，DOM 层面已通过 ai-section hidden 控制可见性）
if (btnGenerate) {
  btnGenerate.addEventListener('click', async () => {
    if (!isLoggedIn()) { openAuthModal(); return }

    const prompt = storyPromptEl.value.trim()
    const apiKey = apiKeyEl.value.trim()

    if (!prompt) { setStatus('❌ 请输入故事设定', true); return }
    if (!apiKey)  { setStatus('❌ 请输入智谱 API Key', true); return }

    btnGenerate.disabled = true
    setCardsDisabled(true)

    try {
      const { generateStory } = await import('./ai/generate.js')
      const { worldJson, inkScript, inkJson, slug } = await generateStory(
        prompt, apiKey, (msg) => setStatus(msg)
      )

      // VIP 云端持久化
      let finalSlug = slug
      try {
        const saveRes = await fetch(`${API_BASE}/api/vip/save-story`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${getToken()}`
          },
          body: JSON.stringify({ worldJson, inkScript, inkJson: inkJson ? JSON.stringify(inkJson) : null, slug })
        })
        if (saveRes.ok) {
          const saveData = await saveRes.json()
          finalSlug = saveData.slug || slug
        }
      } catch (e) {
        console.warn('[main] VIP 存故事失败:', e.message)
      }

      const chapterOptions = {
        apiKey,
        currentScript: inkScript || worldJson.story?.inkScript || '',
        devMode: true,
        slug: finalSlug,
        isVip: true
      }

      if (inkJson) {
        await loadStoryList()
        await startGame(worldJson, inkJson, chapterOptions, finalSlug)
      } else {
        setStatus('编译中（不保存）…')
        const compileRes = await fetch(`${API_BASE}/api/compile-ink`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${getToken()}`
          },
          body: JSON.stringify({ source: chapterOptions.currentScript })
        })
        if (!compileRes.ok) throw new Error('Ink 编译失败，请重试')
        const fallbackJson = await compileRes.json()
        await startGame(worldJson, fallbackJson, chapterOptions, finalSlug)
      }
    } catch (e) {
      setStatus(`❌ ${e.message}`, true)
      btnGenerate.disabled = false
      setCardsDisabled(false)
    }
  })
}

// ─────────────────────────────────────────────────────────
// 工具函数
// ─────────────────────────────────────────────────────────

function setCardsDisabled(disabled) {
  document.querySelectorAll('.story-card').forEach(c => {
    c.style.pointerEvents = disabled ? 'none' : ''
  })
  if (btnGenerate) btnGenerate.disabled = disabled
}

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

let _chapterStatusEl    = null
let _chapterStatusTimer = null

function showChapterStatus(msg) {
  if (!_chapterStatusEl) {
    _chapterStatusEl = document.createElement('div')
    _chapterStatusEl.style.cssText = `
      position:fixed;bottom:1.2rem;right:1.2rem;
      background:rgba(10,10,30,0.82);color:#a0c8ff;
      padding:0.35rem 1rem;border-radius:8px;
      border:1px solid rgba(100,160,255,0.25);
      font-family:var(--font-ui,sans-serif);font-size:0.75rem;
      z-index:980;transition:opacity 0.4s;pointer-events:none;
      max-width:220px;
    `
    document.body.appendChild(_chapterStatusEl)
  }
  _chapterStatusEl.textContent = msg
  _chapterStatusEl.style.opacity = '1'
  clearTimeout(_chapterStatusTimer)
  _chapterStatusTimer = setTimeout(() => {
    if (_chapterStatusEl) _chapterStatusEl.style.opacity = '0'
  }, 5000)
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function truncate(str, maxLen) {
  if (!str) return ''
  const s = String(str)
  return s.length > maxLen ? s.slice(0, maxLen) + '…' : s
}

// ─────────────────────────────────────────────────────────
// 模式 Tab 切换（视觉小说 ↔ 开放世界 ↔ 多人联机 ↔ 市场 ↔ 编辑器）
// ─────────────────────────────────────────────────────────

const panelMultiplayer = document.getElementById('panel-multiplayer')
const tabMultiplayer   = document.getElementById('tab-multiplayer')

let _currentMode = 'vn'

tabVn?.addEventListener('click',          () => switchMode('vn'))
tabWorld?.addEventListener('click',       () => switchMode('world'))
tabMultiplayer?.addEventListener('click', () => switchMode('multiplayer'))
tabMarket?.addEventListener('click',      () => switchMode('market'))
tabEditor?.addEventListener('click',      () => switchMode('editor'))

function switchMode(mode) {
  _currentMode = mode

  const allPanels = [panelVn, panelWorld, panelMultiplayer, panelMarket, panelEditor]
  const allTabs   = [tabVn, tabWorld, tabMultiplayer, tabMarket, tabEditor]

  allPanels.forEach(p => p?.classList.add('hidden'))
  allTabs.forEach(t => t?.classList.remove('active'))

  if (mode === 'vn') {
    panelVn?.classList.remove('hidden')
    tabVn?.classList.add('active')
  } else if (mode === 'world') {
    panelWorld?.classList.remove('hidden')
    tabWorld?.classList.add('active')
    loadWorldList()
  } else if (mode === 'multiplayer') {
    panelMultiplayer?.classList.remove('hidden')
    tabMultiplayer?.classList.add('active')
    initMultiplayerPanel()
  } else if (mode === 'market') {
    panelMarket?.classList.remove('hidden')
    tabMarket?.classList.add('active')
    loadMarketList()
  } else if (mode === 'editor') {
    panelEditor?.classList.remove('hidden')
    tabEditor?.classList.add('active')
    initEditorIfNeeded()
    populateEditorStorySelect()
  }
}

// ─────────────────────────────────────────────────────────
// 多人联机面板
// ─────────────────────────────────────────────────────────

/** @type {import('./multiplayer/MultiplayerClient.js').MultiplayerClient|null} */
let _mpClient       = null
let _mpInitialized  = false

// DOM 引用（多人面板）
const mpStatusBadge     = document.getElementById('mp-status-badge')
const mpActionsEl       = document.getElementById('mp-actions')
const mpRoomPanel       = document.getElementById('mp-room-panel')
const mpRoomCodeDisplay = document.getElementById('mp-room-code-display')
const mpRoomModeDisplay = document.getElementById('mp-room-mode-display')
const mpRoomRoleDisplay = document.getElementById('mp-room-role-display')
const mpMembersList     = document.getElementById('mp-members-list')
const mpChatLog         = document.getElementById('mp-chat-log')
const mpChatInput       = document.getElementById('mp-chat-input')
const mpErrorMsg        = document.getElementById('mp-error-msg')
const btnMpCreate       = document.getElementById('btn-mp-create')
const btnMpJoin         = document.getElementById('btn-mp-join')
const btnMpCopyCode     = document.getElementById('btn-mp-copy-code')
const btnMpSendChat     = document.getElementById('btn-mp-send-chat')
const btnMpLeave        = document.getElementById('btn-mp-leave')
const mpCreateMode      = document.getElementById('mp-create-mode')
const mpCreateGametype  = document.getElementById('mp-create-gametype')
const mpRoomCodeInput   = document.getElementById('mp-room-code-input')

/**
 * 初始化多人联机面板（懒加载：第一次切到联机 Tab 时触发）
 */
async function initMultiplayerPanel() {
  if (_mpInitialized) return
  _mpInitialized = true

  // 绑定按钮事件
  btnMpCreate?.addEventListener('click', handleMpCreate)
  btnMpJoin?.addEventListener('click',   handleMpJoin)
  btnMpLeave?.addEventListener('click',  handleMpLeave)

  btnMpCopyCode?.addEventListener('click', () => {
    const code = mpRoomCodeDisplay?.textContent?.trim()
    if (!code) return
    navigator.clipboard.writeText(code)
      .then(() => showToast('房间码已复制 ✓'))
      .catch(() => showToast('复制失败，请手动复制'))
  })

  btnMpSendChat?.addEventListener('click', handleMpSendChat)
  mpChatInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleMpSendChat() }
  })

  // 房间码输入框：自动大写
  mpRoomCodeInput?.addEventListener('input', e => {
    e.target.value = e.target.value.toUpperCase()
  })

  setMpStatus('offline')
}

/** 设置顶部连接状态徽章 */
function setMpStatus(status) {
  if (!mpStatusBadge) return
  const map = {
    offline:     { text: '未连接',  cls: 'mp-status-offline'  },
    connecting:  { text: '连接中…', cls: 'mp-status-connecting' },
    connected:   { text: '已连接',  cls: 'mp-status-connected' },
    inRoom:      { text: '房间中',  cls: 'mp-status-in-room'   },
  }
  const s = map[status] || map.offline
  mpStatusBadge.textContent = s.text
  mpStatusBadge.className   = `mp-status-badge ${s.cls}`
}

/** 显示/隐藏多人错误信息 */
function showMpError(msg) {
  if (!mpErrorMsg) return
  if (!msg) { mpErrorMsg.classList.add('hidden'); return }
  mpErrorMsg.textContent = msg
  mpErrorMsg.classList.remove('hidden')
  setTimeout(() => mpErrorMsg.classList.add('hidden'), 5000)
}

/** 进入/退出「房间中」UI 状态 */
function enterRoomUI(roomCode, mode, role) {
  mpActionsEl?.classList.add('hidden')
  mpRoomPanel?.classList.remove('hidden')

  if (mpRoomCodeDisplay) mpRoomCodeDisplay.textContent = roomCode

  const modeLabels = { 'spectator': '👁 旁观者', 'co-author': '✍️ 共同创作' }
  const roleLabels = { 'host': '🏠 房主', 'spectator': '👁 旁观者', 'co-author': '✍️ 创作者' }
  if (mpRoomModeDisplay) mpRoomModeDisplay.textContent = modeLabels[mode] || mode
  if (mpRoomRoleDisplay) mpRoomRoleDisplay.textContent = roleLabels[role] || role

  setMpStatus('inRoom')
}

function exitRoomUI() {
  mpActionsEl?.classList.remove('hidden')
  mpRoomPanel?.classList.add('hidden')
  if (mpMembersList) mpMembersList.innerHTML = ''
  if (mpChatLog)     mpChatLog.innerHTML     = ''
  setMpStatus('connected')
}

/** 渲染成员列表 */
function renderMpMembers(members = []) {
  if (!mpMembersList) return
  if (!members.length) {
    mpMembersList.innerHTML = '<div class="mp-member-empty">暂无其他成员</div>'
    return
  }
  mpMembersList.innerHTML = ''
  for (const m of members) {
    const el = document.createElement('div')
    el.className = 'mp-member-item'
    const roleIcon = m.role === 'host' ? '🏠' : (m.role === 'co-author' ? '✍️' : '👁')
    el.innerHTML = `
      <span class="mp-member-icon">${roleIcon}</span>
      <span class="mp-member-name">${escapeHtml(m.username || m.connId || '匿名')}</span>
      <span class="mp-member-role">${escapeHtml(m.role || '')}</span>
    `
    mpMembersList.appendChild(el)
  }
}

/** 追加弹幕消息 */
function appendMpChat(username, text, isSystem = false) {
  if (!mpChatLog) return
  const el = document.createElement('div')
  el.className = isSystem ? 'mp-chat-msg mp-chat-system' : 'mp-chat-msg'
  const time = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  if (isSystem) {
    el.innerHTML = `<span class="mp-chat-system-text">${escapeHtml(text)}</span>`
  } else {
    el.innerHTML = `
      <span class="mp-chat-time">${time}</span>
      <span class="mp-chat-user">${escapeHtml(username || '匿名')}</span>
      <span class="mp-chat-text">${escapeHtml(text)}</span>
    `
  }
  mpChatLog.appendChild(el)
  mpChatLog.scrollTop = mpChatLog.scrollHeight
}

/** 确保 MultiplayerClient 已连接，返回 client 实例 */
async function ensureMpConnected() {
  if (_mpClient?.isConnected) return _mpClient

  const { getMultiplayerClient } = await import('./multiplayer/MultiplayerClient.js')

  _mpClient = getMultiplayerClient({
    onConnected:    ()    => { setMpStatus('connected'); appendMpChat('', '✅ 已连接到多人服务器', true) },
    onDisconnected: ()    => { setMpStatus('connecting'); appendMpChat('', '⚠️ 与服务器断开连接，正在重连…', true) },
    onRoomJoined:   (msg) => {
      enterRoomUI(msg.roomCode, msg.mode, msg.role)
      appendMpChat('', `✅ ${msg.role === 'host' ? '房间创建成功' : '成功加入房间'} ${msg.roomCode}`, true)
      if (msg.members) renderMpMembers(msg.members)
    },
    onRoomState:    (msg) => {
      if (msg.members) renderMpMembers(msg.members)
      const joined = msg.joined ? `👋 ${msg.joined} 加入了房间` : null
      const left   = msg.left   ? `🚪 ${msg.left} 离开了房间`   : null
      if (joined) appendMpChat('', joined, true)
      if (left)   appendMpChat('', left, true)
    },
    onGameEvent:    (msg) => {
      // 旁观者：接收房主广播的游戏事件，更新本地只读展示
      const ev = msg.event || msg
      if (ev?.type === 'zone_change') {
        appendMpChat('', `🗺 玩家进入了区域：${ev.payload?.zoneName || ev.payload?.zoneId || '未知'}`, true)
      } else if (ev?.type === 'battle_result') {
        const r = ev.payload?.result
        appendMpChat('', r === 'win' ? '⚔️ 玩家赢得了战斗！' : '💀 玩家战败了…', true)
      } else if (ev?.type === 'npc_dialog') {
        appendMpChat('', `💬 ${ev.payload?.npcName || 'NPC'} 说了话`, true)
      }
    },
    onCoChoice:     (msg) => {
      appendMpChat('', `✍️ ${msg.username || '对方'} 投票了选项 ${(msg.choiceIndex ?? 0) + 1}`, true)
    },
    onCoResult:     (msg) => {
      appendMpChat('', `📊 共创结算：选项 ${(msg.winIndex ?? 0) + 1} 胜出`, true)
      // 如果当前有运行中的 WorldController，通知它执行共创结果
      if (_worldController?._handleCoResult) {
        _worldController._handleCoResult(msg)
      }
    },
    onChat:         (msg) => {
      appendMpChat(msg.username || '匿名', msg.text || '')
    },
    onHostTransfer: (msg) => {
      appendMpChat('', `🏠 你现在是房主了`, true)
      showToast('🏠 你已成为新房主')
    },
    onError:        (msg) => {
      showMpError(msg.msg || '连接出错')
    }
  })

  setMpStatus('connecting')
  await _mpClient.connect()
  return _mpClient
}

/** 创建房间 */
async function handleMpCreate() {
  if (btnMpCreate) btnMpCreate.disabled = true
  showMpError('')

  try {
    const client   = await ensureMpConnected()
    const mode     = mpCreateMode?.value     || 'spectator'
    const gameType = mpCreateGametype?.value || 'open-world'

    // 获取当前游玩中的 slug
    const slug = _worldController?._slug || _currentSlug || ''

    await client.createRoom({ mode, gameType, slug })

    // 如果有活跃的 WorldController，挂载 mp 实例以便后续广播
    if (_worldController && !_worldController._mp) {
      _worldController._mp = client
    }
  } catch (e) {
    showMpError(`创建失败：${e.message}`)
  } finally {
    if (btnMpCreate) btnMpCreate.disabled = false
  }
}

/** 加入房间 */
async function handleMpJoin() {
  const code = mpRoomCodeInput?.value.trim().toUpperCase()
  if (!code || code.length < 4) { showMpError('请输入有效的房间码'); return }

  if (btnMpJoin) btnMpJoin.disabled = true
  showMpError('')

  try {
    const client = await ensureMpConnected()
    await client.joinRoom(code)
  } catch (e) {
    showMpError(`加入失败：${e.message}`)
  } finally {
    if (btnMpJoin) btnMpJoin.disabled = false
  }
}

/** 离开房间 */
function handleMpLeave() {
  if (!_mpClient) return
  _mpClient.leaveRoom()
  exitRoomUI()
  showToast('已离开房间')
  // 解除 WorldController 与 mp 的绑定
  if (_worldController) _worldController._mp = null
}

/** 发送弹幕 */
function handleMpSendChat() {
  const text = mpChatInput?.value.trim()
  if (!text || !_mpClient?.isConnected) return
  _mpClient.sendChat(text)
  appendMpChat(getUser()?.username || '我', text)
  if (mpChatInput) mpChatInput.value = ''
}

// ─────────────────────────────────────────────────────────
// 开放世界 - 游戏列表
// ─────────────────────────────────────────────────────────

async function loadWorldList() {
  if (!worldListEl) return

  // 骨架屏占位
  worldListEl.innerHTML = [1, 2, 3].map(() =>
    '<div class="world-skeleton" style="grid-column:auto"></div>'
  ).join('')

  try {
    const headers = {}
    if (isLoggedIn()) headers['Authorization'] = `Bearer ${getToken()}`
    const res = await fetch(`${API_BASE}/api/world/list`, { headers })
    if (!res.ok) throw new Error('接口异常')
    const list = await res.json()

    if (worldListCountEl) worldListCountEl.textContent = `${list.length} 个世界`

    // 同步更新 VIP 创建入口可见性
    renderWorldCreateSection()

    if (list.length === 0) {
      worldListEl.innerHTML = isLoggedIn()
        ? '<div class="story-empty">还没有世界，AI 生成第一个吧 🌍</div>'
        : '<div class="story-empty">暂无公开的开放世界</div>'
      return
    }

    worldListEl.innerHTML = ''
    for (const game of list) {
      worldListEl.appendChild(createWorldCard(game))
    }
  } catch (e) {
    worldListEl.innerHTML = `<div class="story-empty">加载失败: ${e.message}</div>`
  }
}

// 游戏风格对应的图标和颜色
const GENRE_META = {
  fantasy:   { icon: '⚔', color: '#d4af37', accent: '#9a6aff' },
  cyberpunk: { icon: '⚡', color: '#00ffcc', accent: '#ff2a6d' },
  scifi:     { icon: '🚀', color: '#4af',    accent: '#2af' },
  wuxia:     { icon: '🗡',  color: '#ff8c42', accent: '#ff4444' },
  modern:    { icon: '🏙',  color: '#7ecfff', accent: '#4af'   },
  horror:    { icon: '💀',  color: '#cc2222', accent: '#8a0000' },
}

function createWorldCard(game) {
  const card = document.createElement('div')
  card.className = 'story-card world-card'
  card.dataset.slug = game.slug

  const meta     = GENRE_META[game.genre] || GENRE_META.fantasy
  const isMyGame = isLoggedIn() && getUser()?.id === game.userId

  card.innerHTML = `
    <span class="story-card-badge story-card-badge-world">${meta.icon} 开放世界</span>
    <div class="story-card-title">${escapeHtml(game.title)}</div>
    <div class="story-card-desc">${escapeHtml(game.description || game.genre || '探索无限世界')}</div>
    ${game.author ? `<div class="story-card-author">by ${escapeHtml(game.author)}</div>` : ''}
    <div class="world-card-genre" style="color:${meta.color}">${escapeHtml(game.genre || 'fantasy')}</div>
  `

  // 自己的游戏：添加公开控制开关
  if (isMyGame) {
    const bar = document.createElement('div')
    bar.style.cssText = [
      'display:flex', 'align-items:center', 'justify-content:space-between',
      'margin-top:10px', 'padding-top:8px',
      'border-top:1px solid rgba(255,255,255,0.08)',
      'cursor:default'
    ].join(';')
    bar.addEventListener('click', e => e.stopPropagation())

    const label = document.createElement('span')
    label.style.cssText = 'font-size:0.7rem;transition:color 0.25s;user-select:none'
    const setLabel = (pub) => {
      label.textContent = pub ? '🌐 公开' : '🔒 私有'
      label.style.color = pub ? '#7ecfff' : 'rgba(255,255,255,0.3)'
    }
    setLabel(game.isPublic)

    const switchWrap = document.createElement('label')
    switchWrap.style.cssText = 'position:relative;display:inline-flex;align-items:center;width:36px;height:20px;cursor:pointer;flex-shrink:0'
    switchWrap.title = game.isPublic ? '点击设为私有' : '点击公开'

    const input = document.createElement('input')
    input.type = 'checkbox'; input.checked = game.isPublic
    input.style.cssText = 'opacity:0;width:0;height:0;position:absolute'

    const track = document.createElement('span')
    const thumb = document.createElement('span')
    const setTrack = (pub) => {
      track.style.cssText = `position:absolute;inset:0;border-radius:20px;transition:background 0.25s;background:${pub ? '#3b9eff' : 'rgba(255,255,255,0.12)'}`
    }
    const setThumb = (pub) => {
      thumb.style.cssText = `position:absolute;top:3px;width:14px;height:14px;border-radius:50%;background:#fff;transition:left 0.25s;left:${pub ? '19px' : '3px'}`
    }
    setTrack(game.isPublic); setThumb(game.isPublic)

    let busy = false
    switchWrap.addEventListener('click', async (e) => {
      e.stopPropagation()
      if (busy) return
      busy = true
      const nowPub = input.checked
      const action = nowPub ? 'unpublish' : 'publish'
      input.checked = !nowPub
      setTrack(!nowPub); setThumb(!nowPub); setLabel(!nowPub)
      try {
        const res = await fetch(`${API_BASE}/api/world/${action}/${encodeURIComponent(game.slug)}`, {
          method: 'POST', headers: { 'Authorization': `Bearer ${getToken()}` }
        })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '操作失败')
        showToast(!nowPub ? '已公开 🌐' : '已设为私有 🔒')
        loadWorldList()
      } catch (err) {
        input.checked = nowPub
        setTrack(nowPub); setThumb(nowPub); setLabel(nowPub)
        showToast(`❌ ${err.message}`)
      } finally { busy = false }
    })

    switchWrap.appendChild(input); switchWrap.appendChild(track); switchWrap.appendChild(thumb)
    bar.appendChild(label); bar.appendChild(switchWrap)
    card.appendChild(bar)
  }

  card.addEventListener('click', () => playWorldGame(game.slug, game.title))

  return card
}

// ─────────────────────────────────────────────────────────
// 开放世界 - 创建游戏（VIP）
// ─────────────────────────────────────────────────────────

// VIP 登录后显示创建入口
function renderWorldCreateSection() {
  if (worldCreateSection) {
    if (isLoggedIn()) worldCreateSection.classList.remove('hidden')
    else worldCreateSection.classList.add('hidden')
  }
}

if (btnCreateWorld) {
  btnCreateWorld.addEventListener('click', async () => {
    if (!isLoggedIn()) { openAuthModal(); return }

    const prompt = worldPromptEl?.value.trim()
    const apiKey = worldApiKeyEl?.value.trim()

    if (!prompt) { setWorldStatus('❌ 请描述你的世界设定', true); return }
    if (!apiKey)  { setWorldStatus('❌ 请输入智谱 API Key', true); return }

    btnCreateWorld.disabled = true
    setWorldStatus('🌍 AI 正在创造世界…')

    try {
      const res = await fetch(`${API_BASE}/api/world/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`
        },
        body: JSON.stringify({ prompt, apiKey })
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || '世界创建失败')
      }

      const { slug, gameId, worldConfig } = await res.json()
      setWorldStatus(`✅ 《${worldConfig.title}》创建成功！`)
      showToast(`🌍 《${worldConfig.title}》已生成`)

      // 刷新列表后立即进入游戏
      await loadWorldList()
      await playWorldGame(slug, worldConfig.title)

    } catch (e) {
      setWorldStatus(`❌ ${e.message}`, true)
      btnCreateWorld.disabled = false
    }
  })
}

function setWorldStatus(msg, isError = false) {
  if (!worldCreateStatus) return
  worldCreateStatus.classList.remove('hidden')
  worldCreateStatus.textContent = msg
  worldCreateStatus.style.color = isError ? '#ff7777' : '#7ecfff'
  worldCreateStatus.style.background = isError ? 'rgba(255,80,80,0.1)' : 'rgba(80,150,255,0.1)'
}

// ─────────────────────────────────────────────────────────
// 开放世界 - 进入游戏
// ─────────────────────────────────────────────────────────

let _worldController = null

async function playWorldGame(slug, title) {
  if (worldTitleBar) worldTitleBar.textContent = `🌍 ${title}`
  if (worldStatusBar) worldStatusBar.textContent = '加载中…'

  // 显示世界屏幕
  launchScreen.classList.add('hidden')
  worldScreen?.classList.remove('hidden')

  try {
    // 加载游戏数据
    const headers = {}
    if (isLoggedIn()) headers['Authorization'] = `Bearer ${getToken()}`
    const res = await fetch(`${API_BASE}/api/world/load/${encodeURIComponent(slug)}`, { headers })

    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || '游戏加载失败')
    }

    const { gameId, worldConfig, save, zoneCaches, narrative } = await res.json()

    // 获取 API Key（优先使用 worldApiKeyEl，其次 apiKeyEl）
    const apiKey = worldApiKeyEl?.value.trim() || apiKeyEl?.value.trim() || ''

    // 销毁旧控制器
    if (_worldController) { _worldController.destroy(); _worldController = null }

    const { WorldController } = await import('./game/WorldController.js')

    _worldController = new WorldController({
      gameSlug:     slug,
      gameId,
      worldConfig,
      initialSave:  save,
      narrative,        // 叙事大纲（已生成时直接传入，无需额外请求）
      apiKey,
      token:        isLoggedIn() ? getToken() : null,
      zoneCaches:   zoneCaches || {},
      onStatusChange: (msg) => {
        if (worldStatusBar) worldStatusBar.textContent = msg
      },
      onReturnToLobby: () => returnFromWorld()
    })

    await _worldController.launch(null)

    if (worldStatusBar) worldStatusBar.textContent = ''

  } catch (e) {
    showToast(`❌ ${e.message}`)
    returnFromWorld()
  }
}

function returnFromWorld() {
  if (_worldController) { _worldController.destroy(); _worldController = null }

  worldScreen?.classList.add('hidden')
  launchScreen.classList.remove('hidden')

  // 刷新列表（存档可能更新了）
  loadWorldList()
}

// 返回大厅按钮
btnWorldBack?.addEventListener('click', () => {
  returnFromWorld()
})

// ─────────────────────────────────────────────────────────
// 内容市场
// ─────────────────────────────────────────────────────────

let _marketFilter   = 'all'   // 'all' | 'story' | 'world'
let _marketItems    = []      // 缓存完整列表

// 初始化筛选按钮
document.querySelectorAll('.market-filter').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.market-filter').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    _marketFilter = btn.dataset.filter
    renderMarketList(_marketItems)
  })
})

async function loadMarketList() {
  if (!marketListEl) return
  marketListEl.innerHTML = '<div class="story-loading">加载中…</div>'

  try {
    const headers = {}
    if (isLoggedIn()) headers['Authorization'] = `Bearer ${getToken()}`
    const res = await fetch(`${API_BASE}/api/market/list`, { headers })
    if (!res.ok) throw new Error('接口异常')
    _marketItems = await res.json()
    renderMarketList(_marketItems)
  } catch (e) {
    marketListEl.innerHTML = `<div class="story-empty">加载失败: ${e.message}</div>`
  }
}

function renderMarketList(items) {
  if (!marketListEl) return

  const filtered = _marketFilter === 'all'
    ? items
    : items.filter(i => i.type === _marketFilter)

  if (marketCountEl) marketCountEl.textContent = `${filtered.length} 个内容`

  if (filtered.length === 0) {
    marketListEl.innerHTML = '<div class="story-empty">暂无内容</div>'
    return
  }

  marketListEl.innerHTML = ''
  for (const item of filtered) {
    marketListEl.appendChild(createMarketCard(item))
  }
}

function createMarketCard(item) {
  const card = document.createElement('div')
  card.className = 'story-card'

  const typeIcon  = item.type === 'story' ? '📖' : '🌍'
  const typeLabel = item.type === 'story' ? '故事' : '世界'
  const isFork    = !!(item.meta?.forkedFrom || item.worldConfig?.forkedFrom)

  card.innerHTML = `
    <span class="story-card-badge">${typeIcon} ${typeLabel}</span>
    ${isFork ? '<span class="market-badge-fork">fork</span>' : ''}
    <div class="story-card-title">${escapeHtml(item.title)}</div>
    <div class="story-card-desc">${escapeHtml(item.description || '暂无简介')}</div>
    ${item.author ? `<div class="story-card-author">by ${escapeHtml(item.author)}</div>` : ''}
    <div class="market-card-actions">
      <button class="btn-market-action" data-action="play" title="游玩">▶ 游玩</button>
      <button class="btn-market-action" data-action="export" title="导出包">⬇ 导出</button>
      ${isLoggedIn() && item.canFork ? `<button class="btn-market-action fork" data-action="fork" title="Fork 到我的库">⑂ Fork</button>` : ''}
    </div>
  `

  // 游玩
  card.querySelector('[data-action="play"]')?.addEventListener('click', (e) => {
    e.stopPropagation()
    if (item.type === 'story') {
      switchMode('vn')
      playVipStory(item.slug, item.title, true)
    } else {
      switchMode('world')
      playWorldGame(item.slug, item.title)
    }
  })

  // 导出包
  card.querySelector('[data-action="export"]')?.addEventListener('click', async (e) => {
    e.stopPropagation()
    try {
      const url = item.type === 'story'
        ? `${API_BASE}/api/market/export/story/${encodeURIComponent(item.slug)}`
        : `${API_BASE}/api/market/export/world/${encodeURIComponent(item.slug)}`
      const headers = {}
      if (isLoggedIn()) headers['Authorization'] = `Bearer ${getToken()}`
      const res = await fetch(url, { headers })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '导出失败')
      const data = await res.json()

      // 触发浏览器下载
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const a    = document.createElement('a')
      a.href     = URL.createObjectURL(blob)
      a.download = `${item.slug}.${item.type === 'story' ? 'story' : 'world'}.json`
      a.click()
      URL.revokeObjectURL(a.href)
      showToast(`✅ 已导出《${item.title}》`)
    } catch (err) {
      showToast(`❌ ${err.message}`)
    }
  })

  // Fork
  card.querySelector('[data-action="fork"]')?.addEventListener('click', async (e) => {
    e.stopPropagation()
    if (!isLoggedIn()) { openAuthModal(); return }
    try {
      const url = item.type === 'story'
        ? `${API_BASE}/api/market/fork/story`
        : `${API_BASE}/api/market/fork/world`
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`
        },
        body: JSON.stringify({ sourceSlug: item.slug })
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Fork 失败')
      const data = await res.json()
      if (data.alreadyForked) {
        showToast('已经 Fork 过了，可在故事库/世界中找到')
      } else {
        showToast(`✅ Fork 成功！已添加到你的${item.type === 'story' ? '故事库' : '世界'}`)
      }
      // 刷新列表
      if (item.type === 'story') loadStoryList()
      else loadWorldList()
    } catch (err) {
      showToast(`❌ ${err.message}`)
    }
  })

  return card
}

// ─────────────────────────────────────────────────────────
// Ink 脚本编辑器
// ─────────────────────────────────────────────────────────

let _inkEditor = null   // InkFlowEditor 实例

function initEditorIfNeeded() {
  if (_inkEditor) return   // 已初始化

  if (!inkFlowchartEl || !inkPreviewCodeEl) return

  // 清空占位内容
  inkFlowchartEl.innerHTML = ''

  _inkEditor = new InkFlowEditor({
    container:        inkFlowchartEl,
    inkPreviewEl:     inkPreviewCodeEl,
    onScriptChange:   (_script) => {
      // 预览已在 InkFlowEditor 内部更新，无需额外处理
    }
  })

  // 节点选中 → 显示属性面板
  _inkEditor.onNodeSelect = (node) => {
    if (!node) {
      editorPropsEl?.classList.add('hidden')
      return
    }
    editorPropsEl?.classList.remove('hidden')
    if (propNodeType)      propNodeType.value    = node.type    || 'dialog'
    if (propNodeContent)   propNodeContent.value  = node.content || ''
    if (propNodeSpeaker)   propNodeSpeaker.value  = node.speaker || ''
    if (propNodeChoices)   propNodeChoices.value  = (node.choices || []).join('\n')
    updateChoiceGroupVisibility()
  }

  // 节点类型变化
  propNodeType?.addEventListener('change', updateChoiceGroupVisibility)

  // 保存节点
  btnPropSave?.addEventListener('click', () => {
    const node = _inkEditor.getSelectedNode()
    if (!node) return
    const choices = (propNodeChoices?.value || '')
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
    _inkEditor.updateNode(node.id, {
      type:    propNodeType?.value    || 'dialog',
      content: propNodeContent?.value || '',
      speaker: propNodeSpeaker?.value || '',
      choices
    })
    showToast('节点已保存 ✓')
  })

  // 删除节点
  btnPropDelete?.addEventListener('click', () => {
    const node = _inkEditor.getSelectedNode()
    if (!node) return
    _inkEditor.deleteNode(node.id)
    editorPropsEl?.classList.add('hidden')
    showToast('节点已删除')
  })

  // 新建节点
  btnEditorNewNode?.addEventListener('click', () => {
    const id = _inkEditor.addNode({ type: 'dialog', content: '新节点', x: 100, y: 80 })
    // 自动选中新节点
    _inkEditor._selectNode(id)
    showToast('已添加节点')
  })

  // 导出 Ink 脚本
  btnEditorExport?.addEventListener('click', () => {
    const script = _inkEditor.toInkScript()
    const blob   = new Blob([script], { type: 'text/plain' })
    const a      = document.createElement('a')
    a.href       = URL.createObjectURL(blob)
    a.download   = 'story.ink'
    a.click()
    URL.revokeObjectURL(a.href)
    showToast('Ink 脚本已导出 ⬇')
  })

  // 导入 Ink 脚本
  btnEditorImport?.addEventListener('click', () => {
    const input = document.createElement('input')
    input.type  = 'file'
    input.accept = '.ink,.txt'
    input.addEventListener('change', (e) => {
      const file = e.target.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = (ev) => {
        const text = ev.target?.result || ''
        _inkEditor.importFromInkScript(text)
        showToast(`已导入《${file.name}》`)
      }
      reader.readAsText(file)
    })
    input.click()
  })

  // 复制脚本
  btnEditorCopy?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(_inkEditor.toInkScript())
      showToast('已复制到剪贴板 ✓')
    } catch {
      showToast('复制失败（请手动选取）')
    }
  })

  // 故事选择器：加载 checkpoints 并导入
  editorStorySelect?.addEventListener('change', async (e) => {
    const slug = e.target.value
    if (!slug) { _inkEditor.clear(); return }

    try {
      const headers = isLoggedIn() ? { 'Authorization': `Bearer ${getToken()}` } : {}
      const res = await fetch(`${API_BASE}/api/vip/stories/${encodeURIComponent(slug)}`, { headers })
      if (!res.ok) throw new Error('加载失败')
      const data = await res.json()

      if (data.inkScript) {
        _inkEditor.importFromInkScript(data.inkScript)
        showToast(`已加载《${data.title || slug}》的脚本`)
      } else {
        showToast('该故事暂无 Ink 脚本')
        _inkEditor.clear()
      }
    } catch (err) {
      showToast(`❌ ${err.message}`)
    }
  })
}

function updateChoiceGroupVisibility() {
  if (!propChoiceGroup || !propNodeType) return
  if (propNodeType.value === 'choice') {
    propChoiceGroup.classList.remove('hidden')
  } else {
    propChoiceGroup.classList.add('hidden')
  }
}

/**
 * 填充编辑器的故事选择下拉框（VIP 故事列表）
 */
async function populateEditorStorySelect() {
  if (!editorStorySelect) return
  if (!isLoggedIn()) {
    // 保留第一个空白选项，不请求接口
    editorStorySelect.innerHTML = '<option value="">── 请先登录 ──</option>'
    return
  }

  try {
    const res = await fetch(`${API_BASE}/api/stories`, {
      headers: { 'Authorization': `Bearer ${getToken()}` }
    })
    if (!res.ok) throw new Error('列表加载失败')
    const list = await res.json()

    editorStorySelect.innerHTML = '<option value="">── 选择故事 ──</option>'
    for (const s of list) {
      const opt = document.createElement('option')
      opt.value       = s.slug
      opt.textContent = s.title
      editorStorySelect.appendChild(opt)
    }
  } catch (e) {
    editorStorySelect.innerHTML = '<option value="">加载失败</option>'
  }
}

// ─────────────────────────────────────────────────────────
// 初始化
// ─────────────────────────────────────────────────────────

async function init() {
  if (isLoggedIn()) await verifySession()
  renderUserBar()
  loadStoryList()
  renderWorldCreateSection()
}

init()
