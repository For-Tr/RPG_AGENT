/**
 * middleware.js
 * JWT 认证辅助函数（服务端用，CommonJS 风格的辅助，供 server.js / vite.config.js 调用）
 */

import jwt from 'jsonwebtoken'

// JWT 密钥：生产环境应通过环境变量注入
export const JWT_SECRET = process.env.JWT_SECRET || 'vn-engine-secret-2025-change-in-prod'
export const JWT_EXPIRES = '30d'  // token 有效期

/**
 * 签发 JWT
 */
export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES })
}

/**
 * 验证 JWT，返回 payload 或 null
 */
export function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET)
  } catch {
    return null
  }
}

/**
 * 从 Authorization: Bearer <token> 或 x-auth-token 头提取并验证 token
 * @returns {object|null} decoded payload or null
 */
export function extractUser(req) {
  const authHeader = req.headers['authorization'] || req.headers['x-auth-token'] || ''
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : authHeader
  if (!token) return null
  return verifyToken(token)
}

/**
 * Express 中间件：要求登录（VIP）
 * 若未登录，返回 401
 */
export function requireAuth(req, res, next) {
  const user = extractUser(req)
  if (!user) {
    return res.status(401).json({ error: '请先登录' })
  }
  req.user = user
  next()
}

/**
 * Vite dev server 中间件适配版（node http IncomingMessage）
 * 返回 decoded user 或 null（由调用方处理 401）
 */
export function extractUserFromRawReq(req) {
  const authHeader = req.headers['authorization'] || req.headers['x-auth-token'] || ''
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : authHeader
  if (!token) return null
  return verifyToken(token)
}
