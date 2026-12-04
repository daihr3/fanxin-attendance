-- =====================================================================
-- 梵欣考勤 · 多端同步数据库结构（Cloudflare D1 / SQLite）
-- 执行： wrangler d1 execute fanxin-attendance-db --remote --file=schema.sql
-- =====================================================================

-- 通用记录表：所有业务实体共用一张表，便于统一走增量同步协议
--   entity: users | attendance | payrolls | settings
--   rev   : 乐观锁版本号，每次成功写入 +1；客户端提交时携带 baseRev
--   data  : 业务对象 JSON（users 内含 passwordHash，服务端下发前会剔除）
CREATE TABLE IF NOT EXISTS records (
  entity     TEXT    NOT NULL,
  id         TEXT    NOT NULL,
  rev        INTEGER NOT NULL DEFAULT 1,
  data       TEXT    NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT    NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (entity, id)
);

CREATE INDEX IF NOT EXISTS idx_records_entity ON records(entity);

-- 变更日志：客户端用 seq 作为游标做增量拉取
CREATE TABLE IF NOT EXISTS changes (
  seq     INTEGER PRIMARY KEY AUTOINCREMENT,
  entity  TEXT    NOT NULL,
  id      TEXT    NOT NULL,
  rev     INTEGER NOT NULL,
  op      TEXT    NOT NULL,              -- upsert | delete
  data    TEXT,                          -- upsert 时为记录快照，delete 时为 NULL
  at      TEXT    NOT NULL,
  by_user TEXT
);

CREATE INDEX IF NOT EXISTS idx_changes_seq ON changes(seq);

-- 会话：服务端签发 Token，7 天有效
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  uid        TEXT NOT NULL,
  role       TEXT NOT NULL,
  device     TEXT,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);

-- 操作审计：记录每一次写入，便于追溯「谁在什么时候改了哪条」
CREATE TABLE IF NOT EXISTS audit (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,
  uid     TEXT,
  role    TEXT,
  action  TEXT NOT NULL,
  entity  TEXT,
  target  TEXT,
  detail  TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at);
