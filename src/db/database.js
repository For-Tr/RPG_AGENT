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
      is_public    INTEGER NOT NULL DEFAULT 0, -- 1=公开（游客可玩），0=私有
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    -- LLM 生成的 Phaser 游戏场景代码缓存（按故事 + 场景参数 key 存储）
    CREATE TABLE IF NOT EXISTS game_scene_cache (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      story_id     INTEGER NOT NULL REFERENCES user_stories(id) ON DELETE CASCADE,
      cache_key    TEXT    NOT NULL,   -- GameController._makeSceneCacheKey() 生成的 key
      scene_code   TEXT    NOT NULL,  -- LLM 生成的 Phaser Scene JS 代码字符串
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(story_id, cache_key)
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

    -- ── AI 开放世界游戏 ──────────────────────────────────────

    -- 开放世界游戏实例（VIP 创建）
    CREATE TABLE IF NOT EXISTS world_games (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug         TEXT    NOT NULL UNIQUE,
      title        TEXT    NOT NULL,
      genre        TEXT    NOT NULL DEFAULT 'fantasy',   -- fantasy / scifi / modern / cyberpunk
      world_config TEXT    NOT NULL,                    -- JSON: 世界配置（theme, playerName, startScene, etc.）
      is_public    INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    -- 开放世界游戏存档（玩家状态 + 世界状态）
    CREATE TABLE IF NOT EXISTS world_saves (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_id      INTEGER NOT NULL REFERENCES world_games(id) ON DELETE CASCADE,
      player_state TEXT    NOT NULL DEFAULT '{}',       -- JSON: hp, gold, items, stats
      world_state  TEXT    NOT NULL DEFAULT '{}',       -- JSON: visitedZones, npcRelations, flags
      event_log    TEXT    NOT NULL DEFAULT '[]',       -- JSON array: 历史事件摘要（供 LLM 上下文）
      current_zone TEXT    NOT NULL DEFAULT 'start',   -- 当前区域 id
      saved_at     INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(user_id, game_id)
    );

    -- LLM 生成的区域内容缓存（避免重复调用 API）
    CREATE TABLE IF NOT EXISTS world_zone_cache (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id      INTEGER NOT NULL REFERENCES world_games(id) ON DELETE CASCADE,
      zone_id      TEXT    NOT NULL,                   -- 区域标识（如 'forest_01'）
      zone_data    TEXT    NOT NULL,                   -- JSON: LLM 生成的区域描述、NPC、事件
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(game_id, zone_id)
    );

    -- AI 生成的世界叙事大纲（主线剧情骨架）
    CREATE TABLE IF NOT EXISTS world_narrative (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id         INTEGER NOT NULL REFERENCES world_games(id) ON DELETE CASCADE UNIQUE,
      narrative_json  TEXT    NOT NULL,               -- JSON: 完整叙事大纲
      current_act_id  TEXT    NOT NULL DEFAULT '',    -- 当前激活的幕次 id
      completed_mqs   TEXT    NOT NULL DEFAULT '[]',  -- JSON array: 已完成的主线任务 id 列表
      created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at      INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    -- 战斗 DSL 缓存（预生成后存储，战斗时秒级命中）
    CREATE TABLE IF NOT EXISTS world_battle_cache (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id      INTEGER NOT NULL REFERENCES world_games(id) ON DELETE CASCADE,
      cache_key    TEXT    NOT NULL,          -- 区域+主题+敌人类型 的哈希 key
      dsl_json     TEXT    NOT NULL,          -- LLM 生成的 BattleDSL JSON
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(game_id, cache_key)
    );
  `)

  // 热迁移：为旧数据库添加新字段（已有时忽略）
  // 注意：此处直接使用传入的 db 参数，不能调用 getDb()，否则会递归
  const saveCols = db.prepare(`PRAGMA table_info(user_saves)`).all().map(c => c.name)
  if (!saveCols.includes('current_chapter_num')) {
    db.prepare(`ALTER TABLE user_saves ADD COLUMN current_chapter_num INTEGER NOT NULL DEFAULT 1`).run()
  }
  if (!saveCols.includes('pending_next_chapter')) {
    db.prepare(`ALTER TABLE user_saves ADD COLUMN pending_next_chapter INTEGER NOT NULL DEFAULT 2`).run()
  }

  // 热迁移：user_stories 加 is_public 字段
  const storyCols = db.prepare(`PRAGMA table_info(user_stories)`).all().map(c => c.name)
  if (!storyCols.includes('is_public')) {
    db.prepare(`ALTER TABLE user_stories ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0`).run()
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
      'SELECT s.id, s.slug, s.title, s.world_json, s.user_id, s.is_public, s.created_at, u.username FROM user_stories s JOIN users u ON s.user_id = u.id ORDER BY s.updated_at DESC'
    ).all()
  },

  // 列出所有公开的 VIP 故事（游客可访问）
  listPublic() {
    return getDb().prepare(
      'SELECT s.id, s.slug, s.title, s.world_json, s.user_id, s.is_public, s.created_at, u.username FROM user_stories s JOIN users u ON s.user_id = u.id WHERE s.is_public = 1 ORDER BY s.updated_at DESC'
    ).all()
  },

  // 按 slug 读取公开故事（游客可访问，不验证 user_id）
  findPublicBySlug(slug) {
    return getDb().prepare(
      'SELECT * FROM user_stories WHERE slug = ? AND is_public = 1'
    ).get(slug)
  },

  // 设置公开/私有状态
  setPublic(storyId, isPublic) {
    getDb().prepare(
      `UPDATE user_stories SET is_public = ?, updated_at = strftime('%s','now') WHERE id = ?`
    ).run(isPublic ? 1 : 0, storyId)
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
// 游戏场景代码缓存 CRUD
// ─────────────────────────────────────────────

export const gameSceneDb = {
  find(storyId, cacheKey) {
    return getDb().prepare(
      'SELECT * FROM game_scene_cache WHERE story_id = ? AND cache_key = ?'
    ).get(storyId, cacheKey)
  },

  upsert(storyId, cacheKey, sceneCode) {
    getDb().prepare(`
      INSERT INTO game_scene_cache (story_id, cache_key, scene_code)
      VALUES (?, ?, ?)
      ON CONFLICT(story_id, cache_key) DO UPDATE SET
        scene_code = excluded.scene_code,
        created_at = strftime('%s','now')
    `).run(storyId, cacheKey, sceneCode)
  },

  // 读取故事下所有缓存的场景（游客游玩公开故事时批量预热用）
  listByStory(storyId) {
    return getDb().prepare(
      'SELECT cache_key, scene_code FROM game_scene_cache WHERE story_id = ?'
    ).all(storyId)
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

// ─────────────────────────────────────────────
// 开放世界游戏 CRUD
// ─────────────────────────────────────────────

export const worldGameDb = {
  // 创建游戏
  create({ userId, slug, title, genre, worldConfig }) {
    const stmt = getDb().prepare(`
      INSERT INTO world_games (user_id, slug, title, genre, world_config)
      VALUES (?, ?, ?, ?, ?)
    `)
    const result = stmt.run(
      userId, slug, title, genre || 'fantasy',
      typeof worldConfig === 'string' ? worldConfig : JSON.stringify(worldConfig)
    )
    return result.lastInsertRowid
  },

  findBySlug(slug) {
    return getDb().prepare('SELECT * FROM world_games WHERE slug = ?').get(slug)
  },

  findByUserIdAndSlug(userId, slug) {
    return getDb().prepare('SELECT * FROM world_games WHERE user_id = ? AND slug = ?').get(userId, slug)
  },

  findById(id) {
    return getDb().prepare('SELECT * FROM world_games WHERE id = ?').get(id)
  },

  listByUserId(userId) {
    return getDb().prepare(
      'SELECT id, slug, title, genre, is_public, created_at, updated_at FROM world_games WHERE user_id = ? ORDER BY updated_at DESC'
    ).all(userId)
  },

  listPublic() {
    return getDb().prepare(
      'SELECT g.id, g.slug, g.title, g.genre, g.world_config, g.is_public, g.created_at, u.username FROM world_games g JOIN users u ON g.user_id = u.id WHERE g.is_public = 1 ORDER BY g.updated_at DESC'
    ).all()
  },

  listAll() {
    return getDb().prepare(
      'SELECT g.id, g.slug, g.title, g.genre, g.world_config, g.user_id, g.is_public, g.created_at, u.username FROM world_games g JOIN users u ON g.user_id = u.id ORDER BY g.updated_at DESC'
    ).all()
  },

  setPublic(gameId, isPublic) {
    getDb().prepare(
      `UPDATE world_games SET is_public = ?, updated_at = strftime('%s','now') WHERE id = ?`
    ).run(isPublic ? 1 : 0, gameId)
  },

  // 读取存档
  getSave(userId, gameId) {
    return getDb().prepare(
      'SELECT * FROM world_saves WHERE user_id = ? AND game_id = ?'
    ).get(userId, gameId)
  },

  // 写入存档
  upsertSave({ userId, gameId, playerState, worldState, eventLog, currentZone }) {
    getDb().prepare(`
      INSERT INTO world_saves (user_id, game_id, player_state, world_state, event_log, current_zone, saved_at)
      VALUES (?, ?, ?, ?, ?, ?, strftime('%s','now'))
      ON CONFLICT(user_id, game_id) DO UPDATE SET
        player_state = excluded.player_state,
        world_state  = excluded.world_state,
        event_log    = excluded.event_log,
        current_zone = excluded.current_zone,
        saved_at     = strftime('%s','now')
    `).run(
      userId, gameId,
      typeof playerState === 'string' ? playerState : JSON.stringify(playerState),
      typeof worldState  === 'string' ? worldState  : JSON.stringify(worldState),
      typeof eventLog    === 'string' ? eventLog    : JSON.stringify(eventLog),
      currentZone || 'start'
    )
  },

  // 区域缓存
  getZoneCache(gameId, zoneId) {
    const row = getDb().prepare(
      'SELECT zone_data FROM world_zone_cache WHERE game_id = ? AND zone_id = ?'
    ).get(gameId, zoneId)
    return row ? JSON.parse(row.zone_data) : null
  },

  setZoneCache(gameId, zoneId, zoneData) {
    getDb().prepare(`
      INSERT INTO world_zone_cache (game_id, zone_id, zone_data)
      VALUES (?, ?, ?)
      ON CONFLICT(game_id, zone_id) DO UPDATE SET
        zone_data  = excluded.zone_data,
        created_at = strftime('%s','now')
    `).run(gameId, zoneId, typeof zoneData === 'string' ? zoneData : JSON.stringify(zoneData))
  },

  listZoneCaches(gameId) {
    return getDb().prepare(
      'SELECT zone_id, zone_data FROM world_zone_cache WHERE game_id = ?'
    ).all(gameId)
  }
}

// ─────────────────────────────────────────────
// 叙事大纲 CRUD
// ─────────────────────────────────────────────

export const narrativeDb = {
  /** 读取游戏的叙事大纲 */
  get(gameId) {
    const row = getDb().prepare(
      'SELECT * FROM world_narrative WHERE game_id = ?'
    ).get(gameId)
    if (!row) return null
    return {
      narrativeArc:  JSON.parse(row.narrative_json),
      currentActId:  row.current_act_id,
      completedMQs:  JSON.parse(row.completed_mqs),
      createdAt:     row.created_at,
      updatedAt:     row.updated_at,
    }
  },

  /** 创建或覆盖叙事大纲 */
  upsert({ gameId, narrativeArc, currentActId, completedMQs }) {
    const arcStr  = typeof narrativeArc === 'string' ? narrativeArc : JSON.stringify(narrativeArc)
    const mqsStr  = typeof completedMQs === 'string' ? completedMQs : JSON.stringify(completedMQs || [])
    getDb().prepare(`
      INSERT INTO world_narrative (game_id, narrative_json, current_act_id, completed_mqs)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(game_id) DO UPDATE SET
        narrative_json = excluded.narrative_json,
        current_act_id = excluded.current_act_id,
        completed_mqs  = excluded.completed_mqs,
        updated_at     = strftime('%s','now')
    `).run(gameId, arcStr, currentActId || '', mqsStr)
  },

  /** 仅推进当前幕次和已完成主线任务（不修改大纲本体） */
  advance({ gameId, currentActId, completedMQs }) {
    const mqsStr = typeof completedMQs === 'string' ? completedMQs : JSON.stringify(completedMQs || [])
    getDb().prepare(`
      UPDATE world_narrative
      SET current_act_id = ?,
          completed_mqs  = ?,
          updated_at     = strftime('%s','now')
      WHERE game_id = ?
    `).run(currentActId || '', mqsStr, gameId)
  }
}

// ─────────────────────────────────────────────
// 战斗 DSL 缓存 CRUD
// ─────────────────────────────────────────────

export const battleCacheDb = {
  /** 读取缓存 */
  get(gameId, cacheKey) {
    const row = getDb().prepare(
      'SELECT dsl_json FROM world_battle_cache WHERE game_id = ? AND cache_key = ?'
    ).get(gameId, cacheKey)
    return row ? JSON.parse(row.dsl_json) : null
  },

  /** 写入缓存 */
  upsert(gameId, cacheKey, dsl) {
    const dslStr = typeof dsl === 'string' ? dsl : JSON.stringify(dsl)
    getDb().prepare(`
      INSERT INTO world_battle_cache (game_id, cache_key, dsl_json)
      VALUES (?, ?, ?)
      ON CONFLICT(game_id, cache_key) DO UPDATE SET
        dsl_json   = excluded.dsl_json,
        created_at = strftime('%s','now')
    `).run(gameId, cacheKey, dslStr)
  },

  /** 批量写入（预生成时使用） */
  upsertBatch(gameId, items) {
    const stmt = getDb().prepare(`
      INSERT INTO world_battle_cache (game_id, cache_key, dsl_json)
      VALUES (?, ?, ?)
      ON CONFLICT(game_id, cache_key) DO UPDATE SET
        dsl_json   = excluded.dsl_json,
        created_at = strftime('%s','now')
    `)
    const insertMany = getDb().transaction((list) => {
      for (const { cacheKey, dsl } of list) {
        stmt.run(gameId, cacheKey, typeof dsl === 'string' ? dsl : JSON.stringify(dsl))
      }
    })
    insertMany(items)
  },

  /** 列出某游戏的所有缓存 */
  listByGame(gameId) {
    return getDb().prepare(
      'SELECT cache_key, dsl_json FROM world_battle_cache WHERE game_id = ?'
    ).all(gameId)
  },

  /** 随机取一个缓存（当无精确匹配时使用） */
  getRandom(gameId) {
    const row = getDb().prepare(
      'SELECT dsl_json FROM world_battle_cache WHERE game_id = ? ORDER BY RANDOM() LIMIT 1'
    ).get(gameId)
    return row ? JSON.parse(row.dsl_json) : null
  }
}

