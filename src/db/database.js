/**
 * database.js
 * SQLite 数据库层（使用 better-sqlite3，同步 API，适合服务端使用）
 *
 * 表结构：
 *   users          - VIP 用户账号
 *   user_stories   - VIP 用户生成的故事（world.json + 初始 ink 源码）
 *   user_chapters  - VIP 用户故事的章节脚本（随游戏推进持续追加）
 *   user_saves     - VIP 用户的存档（ink state + checkpoint）
 */

import Database from 'better-sqlite3'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { mkdirSync } from 'fs'
import bcrypt from 'bcryptjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = process.env.DATA_DIR || join(__dirname, '../../data')
mkdirSync(DATA_DIR, { recursive: true })

const DB_PATH = join(DATA_DIR, 'vn.db')

let _db = null

export function getDb() {
  if (_db) return _db
  _db = new Database(DB_PATH)
  _db.pragma('journal_mode = WAL')
  _db.pragma('foreign_keys = ON')
  initSchema(_db)
  seedBuiltinUsers(_db)
  return _db
}

/** 启动时确保内置账号存在（若已存在则跳过） */
function seedBuiltinUsers(db) {
  for (const { username, password } of BUILTIN_USERS) {
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
    if (!existing) {
      const hash = bcrypt.hashSync(password, 10)
      db.prepare('INSERT INTO users (username, password) VALUES (?, ?)').run(username, hash)
      console.log(`[DB] 内置账号已创建: ${username}`)
    }
  }
}

// 内置 VIP 账号（明文密码在此配置，启动时自动 hash 写入）
const BUILTIN_USERS = [
  { username: 'spark',      password: 'sparkhorizonJUSTFORWINNER' },
  { username: '0antinomia', password: '1111111111' }
]

function initSchema(db) {
  db.exec(`
    -- VIP 用户表
    CREATE TABLE IF NOT EXISTS users (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      username   TEXT    NOT NULL UNIQUE,
      password   TEXT    NOT NULL,          -- bcrypt hash
      role       TEXT    NOT NULL DEFAULT 'vip',  -- 目前只有 vip
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    -- VIP 用户生成的故事（元数据 + 初始 ink 源码）
    CREATE TABLE IF NOT EXISTS user_stories (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug         TEXT    NOT NULL UNIQUE,  -- 唯一标识，格式同文件系统的 slug
      title        TEXT    NOT NULL,
      world_json   TEXT    NOT NULL,         -- JSON 字符串
      ink_script   TEXT    NOT NULL,         -- 完整 ink 源码（随章节推进会更新）
      ink_json     TEXT    NOT NULL,         -- 编译后的 ink JSON
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    -- VIP 用户故事的章节脚本（每生成一章就追加一条）
    CREATE TABLE IF NOT EXISTS user_chapters (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      story_id     INTEGER NOT NULL REFERENCES user_stories(id) ON DELETE CASCADE,
      chapter_num  INTEGER NOT NULL,
      chunk_script TEXT    NOT NULL,   -- 该章节新增的 ink 片段
      full_script  TEXT    NOT NULL,   -- 包含该章节的完整 ink 源码
      full_ink_json TEXT   NOT NULL,   -- 对应的编译后 ink JSON
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(story_id, chapter_num)
    );

    -- VIP 用户的存档（每个故事只保留一个存档槽）
    CREATE TABLE IF NOT EXISTS user_saves (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      story_id             INTEGER NOT NULL REFERENCES user_stories(id) ON DELETE CASCADE,
      ink_state            TEXT    NOT NULL,   -- inkjs 引擎状态 JSON
      checkpoints          TEXT    NOT NULL,   -- checkpoint 数组 JSON
      last_scene           TEXT    NOT NULL DEFAULT '',
      last_text            TEXT    NOT NULL DEFAULT '',
      id_seq               INTEGER NOT NULL DEFAULT 0,
      current_script       TEXT    NOT NULL DEFAULT '',
      current_chapter_num  INTEGER NOT NULL DEFAULT 1,
      pending_next_chapter INTEGER NOT NULL DEFAULT 2,
      saved_at             INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(user_id, story_id)
    );
  `)

  // 热迁移：为旧数据库添加新字段（已有时忽略）
  // 注意：此处直接使用传入的 db 参数，不能调用 getDb()，否则会递归
  const cols = db.prepare(`PRAGMA table_info(user_saves)`).all().map(c => c.name)
  if (!cols.includes('current_chapter_num')) {
    db.prepare(`ALTER TABLE user_saves ADD COLUMN current_chapter_num INTEGER NOT NULL DEFAULT 1`).run()
  }
  if (!cols.includes('pending_next_chapter')) {
    db.prepare(`ALTER TABLE user_saves ADD COLUMN pending_next_chapter INTEGER NOT NULL DEFAULT 2`).run()
  }
}

// ─────────────────────────────────────────────
// 用户 CRUD
// ─────────────────────────────────────────────

export const userDb = {
  findByUsername(username) {
    return getDb().prepare('SELECT * FROM users WHERE username = ?').get(username)
  },

  findById(id) {
    return getDb().prepare('SELECT id, username, role, created_at FROM users WHERE id = ?').get(id)
  },

  create(username, passwordHash) {
    const stmt = getDb().prepare(
      'INSERT INTO users (username, password) VALUES (?, ?)'
    )
    const result = stmt.run(username, passwordHash)
    return result.lastInsertRowid
  }
}

// ─────────────────────────────────────────────
// 故事 CRUD
// ─────────────────────────────────────────────

export const storyDb = {
  findBySlug(slug) {
    return getDb().prepare('SELECT * FROM user_stories WHERE slug = ?').get(slug)
  },

  findByUserId(userId) {
    return getDb().prepare(
      'SELECT id, slug, title, created_at, updated_at FROM user_stories WHERE user_id = ? ORDER BY updated_at DESC'
    ).all(userId)
  },

  findByUserIdAndSlug(userId, slug) {
    return getDb().prepare(
      'SELECT * FROM user_stories WHERE user_id = ? AND slug = ?'
    ).get(userId, slug)
  },

  create({ userId, slug, title, worldJson, inkScript, inkJson }) {
    const stmt = getDb().prepare(`
      INSERT INTO user_stories (user_id, slug, title, world_json, ink_script, ink_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    const result = stmt.run(userId, slug, title,
      typeof worldJson === 'string' ? worldJson : JSON.stringify(worldJson),
      inkScript,
      typeof inkJson === 'string' ? inkJson : JSON.stringify(inkJson)
    )
    return result.lastInsertRowid
  },

  updateScript(storyId, inkScript, inkJson) {
    getDb().prepare(`
      UPDATE user_stories SET ink_script = ?, ink_json = ?, updated_at = strftime('%s','now')
      WHERE id = ?
    `).run(inkScript, typeof inkJson === 'string' ? inkJson : JSON.stringify(inkJson), storyId)
  },

  // 列出所有用户故事（供故事库接口合并展示）
  listAll() {
    return getDb().prepare(
      'SELECT s.id, s.slug, s.title, s.world_json, s.user_id, s.created_at, u.username FROM user_stories s JOIN users u ON s.user_id = u.id ORDER BY s.updated_at DESC'
    ).all()
  }
}

// ─────────────────────────────────────────────
// 章节 CRUD
// ─────────────────────────────────────────────

export const chapterDb = {
  findByStoryAndNum(storyId, chapterNum) {
    return getDb().prepare(
      'SELECT * FROM user_chapters WHERE story_id = ? AND chapter_num = ?'
    ).get(storyId, chapterNum)
  },

  listByStory(storyId) {
    return getDb().prepare(
      'SELECT * FROM user_chapters WHERE story_id = ? ORDER BY chapter_num ASC'
    ).all(storyId)
  },

  getLatestChapter(storyId) {
    return getDb().prepare(
      'SELECT * FROM user_chapters WHERE story_id = ? ORDER BY chapter_num DESC LIMIT 1'
    ).get(storyId)
  },

  upsert({ storyId, chapterNum, chunkScript, fullScript, fullInkJson }) {
    getDb().prepare(`
      INSERT INTO user_chapters (story_id, chapter_num, chunk_script, full_script, full_ink_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(story_id, chapter_num) DO UPDATE SET
        chunk_script = excluded.chunk_script,
        full_script = excluded.full_script,
        full_ink_json = excluded.full_ink_json
    `).run(
      storyId, chapterNum, chunkScript, fullScript,
      typeof fullInkJson === 'string' ? fullInkJson : JSON.stringify(fullInkJson)
    )
  }
}

// ─────────────────────────────────────────────
// 存档 CRUD
// ─────────────────────────────────────────────

export const saveDb = {
  find(userId, storyId) {
    return getDb().prepare(
      'SELECT * FROM user_saves WHERE user_id = ? AND story_id = ?'
    ).get(userId, storyId)
  },

  upsert({ userId, storyId, inkState, checkpoints, lastScene, lastText, idSeq, currentScript,
           currentChapterNum, pendingNextChapterNum }) {
    getDb().prepare(`
      INSERT INTO user_saves
        (user_id, story_id, ink_state, checkpoints, last_scene, last_text, id_seq, current_script,
         current_chapter_num, pending_next_chapter, saved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))
      ON CONFLICT(user_id, story_id) DO UPDATE SET
        ink_state            = excluded.ink_state,
        checkpoints          = excluded.checkpoints,
        last_scene           = excluded.last_scene,
        last_text            = excluded.last_text,
        id_seq               = excluded.id_seq,
        current_script       = excluded.current_script,
        current_chapter_num  = excluded.current_chapter_num,
        pending_next_chapter = excluded.pending_next_chapter,
        saved_at             = strftime('%s','now')
    `).run(
      userId, storyId,
      typeof inkState === 'string' ? inkState : JSON.stringify(inkState),
      typeof checkpoints === 'string' ? checkpoints : JSON.stringify(checkpoints),
      lastScene || '', lastText || '', idSeq || 0,
      currentScript || '',
      currentChapterNum   || 1,
      pendingNextChapterNum || 2
    )
  }
}
