/**
 * auth.js
 * 前端认证模块
 * - 管理 JWT token（存 localStorage）
 * - 提供 login / register / logout / getUser
 * - 提供带 token 的 fetch 封装 authFetch
 */

const TOKEN_KEY = 'vn_auth_token'
const USER_KEY  = 'vn_auth_user'

// API 路径前缀（与 main.js 保持一致）
const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BASE?.replace(/\/$/, '')) || ''

// ─────────────────────────────────────────────
// 状态管理（内存 + localStorage）
// ─────────────────────────────────────────────

let _token = localStorage.getItem(TOKEN_KEY) || null
let _user  = (() => {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null') } catch { return null }
})()

/** 当前登录用户，未登录返回 null */
export function getUser() {
  return _user
}

/** 是否已登录（VIP） */
export function isLoggedIn() {
  return !!_token && !!_user
}

/** 获取 token（供 authFetch 使用） */
export function getToken() {
  return _token
}

function _persist(token, user) {
  _token = token
  _user  = user
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, JSON.stringify(user))
  } else {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  }
}

// ─────────────────────────────────────────────
// 认证操作
// ─────────────────────────────────────────────

/**
 * 注册
 * @returns {{ user, token } | { error }}
 */
export async function register(username, password) {
  const res = await fetch(`${API_BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  })
  const data = await res.json()
  if (!res.ok) return { error: data.error || '注册失败' }
  _persist(data.token, data.user)
  return data
}

/**
 * 登录
 * @returns {{ user, token } | { error }}
 */
export async function login(username, password) {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  })
  const data = await res.json()
  if (!res.ok) return { error: data.error || '登录失败' }
  _persist(data.token, data.user)
  return data
}

/**
 * 登出
 */
export function logout() {
  _persist(null, null)
}

/**
 * 验证当前 token 是否仍然有效（可选，用于页面刷新时校验）
 * @returns {boolean}
 */
export async function verifySession() {
  if (!_token) return false
  try {
    const res = await authFetch(`${API_BASE}/api/auth/me`)
    if (!res.ok) {
      _persist(null, null)
      return false
    }
    const data = await res.json()
    _user = data.user
    localStorage.setItem(USER_KEY, JSON.stringify(_user))
    return true
  } catch {
    return false
  }
}

// ─────────────────────────────────────────────
// 带 token 的 fetch 封装
// ─────────────────────────────────────────────

/**
 * 携带 Authorization: Bearer <token> 的 fetch
 * 与原生 fetch 参数完全一致
 */
export function authFetch(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
    ...(options.body && !options.headers?.['Content-Type'] ? { 'Content-Type': 'application/json' } : {}),
    ...(options.body && typeof options.body === 'object' ? { 'Content-Type': 'application/json' } : {}),
    ...(_token ? { 'Authorization': `Bearer ${_token}` } : {})
  }
  return fetch(url, { ...options, headers })
}
