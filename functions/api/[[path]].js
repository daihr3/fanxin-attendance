/**
 * functions/api/[[path]].js —— 梵欣考勤服务端 API（Cloudflare Pages Functions）
 *
 * 设计要点
 * 1. 所有业务实体（users / attendance / payrolls / settings）统一存在 records 表，
 *    每行带 rev（乐观锁版本号），写入时产生一条 changes 记录，客户端用 seq 游标增量拉取。
 * 2. 鉴权：服务端签发随机 Token（sessions 表），7 天有效；密码 PBKDF2-SHA256 加盐。
 * 3. 权限：写在服务端，不依赖前端隐藏按钮。
 *    - users / payrolls / settings：仅管理员可写
 *    - attendance：管理员可写全部；员工只能写自己的记录
 *    - 读：员工只能读到自己的 users / attendance / payrolls，以及全局 settings
 * 4. 一致性：客户端提交带 baseRev，服务端 rev 已变则返回 409 + 当前服务器版本，
 *    由前端弹窗让人选择保留哪一版（详见 assets/js/sync.js）。
 */

const JSON_TYPE = { 'content-type': 'application/json; charset=utf-8' };
const TOKEN_TTL = 7 * 24 * 3600 * 1000;
const PBKDF2_ITER = 100000;
const MAX_BATCH = 50;
const PAGE_SIZE = 500;

/* ------------------------------------------------------------------ *
 * 基础工具
 * ------------------------------------------------------------------ */

function json(data, status = 200, extra) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({}, JSON_TYPE, extra || {}),
  });
}

function fail(status, code, message, details) {
  return json({ ok: false, code, message, details: details || null }, status);
}

async function readJson(request) {
  try {
    return (await request.json()) || {};
  } catch (e) {
    return {};
  }
}

function nowIso() {
  return new Date().toISOString();
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBuf(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function bufToHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** PBKDF2-SHA256 加盐摘要，格式 pbkdf2$iter$salt$hash */
async function hashPassword(password, saltHex) {
  const salt = hexToBuf(saltHex || randomHex(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITER, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2$${PBKDF2_ITER}$${bufToHex(salt)}$${bufToHex(bits)}`;
}

async function verifyPassword(password, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iter = Number(parts[1]);
  const saltHex = parts[2];
  const expected = parts[3];
  const salt = hexToBuf(saltHex);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, key, 256);
  return safeEqual(bufToHex(bits), expected);
}

/* ------------------------------------------------------------------ *
 * 数据访问辅助
 * ------------------------------------------------------------------ */

function parseData(row) {
  try {
    return row && row.data ? JSON.parse(row.data) : null;
  } catch (e) {
    return null;
  }
}

/** 下发前剔除敏感字段：密码摘要永不出网 */
function sanitize(entity, id, data) {
  if (!data) return data;
  const copy = Object.assign({}, data);
  if (entity === 'users') {
    copy.hasPassword = !!copy.passwordHash;
    delete copy.passwordHash;
  }
  return copy;
}

async function getRecord(env, entity, id) {
  return await env.DB.prepare('SELECT entity, id, rev, data, deleted FROM records WHERE entity=? AND id=?')
    .bind(entity, id)
    .first();
}

async function getUserById(env, id) {
  const row = await getRecord(env, 'users', id);
  if (!row || row.deleted) return null;
  const data = parseData(row);
  return data ? Object.assign({ id: row.id, rev: row.rev }, data) : null;
}

async function findUserByUsername(env, username) {
  const row = await env.DB.prepare(
    "SELECT id, rev, data FROM records WHERE entity='users' AND deleted=0 AND lower(json_extract(data,'$.username'))=lower(?) LIMIT 1"
  )
    .bind(username)
    .first();
  if (!row) return null;
  return Object.assign({ id: row.id, rev: row.rev }, parseData(row));
}

/* ------------------------------------------------------------------ *
 * 鉴权
 * ------------------------------------------------------------------ */

async function issueToken(env, user, request) {
  const token = randomHex(32);
  const device = (request.headers.get('User-Agent') || 'unknown').slice(0, 180);
  await env.DB.prepare(
    'INSERT INTO sessions (token, uid, role, device, created_at, expires_at, revoked) VALUES (?,?,?,?,?,?,0)'
  )
    .bind(token, user.id, user.role, device, nowIso(), Date.now() + TOKEN_TTL)
    .run();
  return token;
}

async function requireAuth(env, request) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return { error: fail(401, 'UNAUTHORIZED', '缺少登录凭证') };
  const row = await env.DB.prepare(
    'SELECT token, uid, role, expires_at, revoked FROM sessions WHERE token=?'
  )
    .bind(token)
    .first();
  if (!row || row.revoked || row.expires_at < Date.now()) {
    return { error: fail(401, 'UNAUTHORIZED', '登录状态已过期，请重新登录') };
  }
  const user = await getUserById(env, row.uid);
  if (!user) return { error: fail(401, 'UNAUTHORIZED', '账号不存在') };
  if (user.status === 'disabled') return { error: fail(403, 'DISABLED', '账号已被停用') };
  return { user, token };
}

/* ------------------------------------------------------------------ *
 * 权限矩阵
 * ------------------------------------------------------------------ */

function canRead(user, entity, id, data) {
  if (user.role === 'admin') return true;
  if (entity === 'settings') return true;
  if (entity === 'users') return id === user.id;
  if (entity === 'attendance' || entity === 'payrolls') return data && data.userId === user.id;
  return false;
}

function canWrite(user, entity, data) {
  if (user.role === 'admin') return true;
  if (entity === 'attendance') return !!data && data.userId === user.id;
  return false;
}

/* ------------------------------------------------------------------ *
 * 写入（带乐观锁 + 变更日志 + 审计）
 * ------------------------------------------------------------------ */

async function applyMutation(env, user, m) {
  const entity = String(m.entity || '');
  const id = String(m.id || '');
  const baseRev = Number(m.baseRev || 0);
  const data = m.data;

  if (!entity || !id) return { conflict: false, error: '缺少 entity / id' };
  if (!['users', 'attendance', 'payrolls', 'settings'].includes(entity)) {
    return { conflict: false, error: '未知实体 ' + entity };
  }
  if (!canWrite(user, entity, data)) return { conflict: false, error: '无权修改该数据（' + entity + '）' };

  const cur = await getRecord(env, entity, id);
  const curRev = cur && !cur.deleted ? cur.rev : 0;

  // 冲突：版本已变（或记录已被删除）
  if (baseRev !== curRev) {
    return {
      conflict: true,
      entity,
      id,
      serverRev: curRev,
      server: cur && !cur.deleted ? sanitize(entity, id, parseData(cur)) : null,
      deleted: !!(cur && cur.deleted),
    };
  }

  // 员工不允许把自己记录改成「后台修正 / 缺勤」
  if (user.role !== 'admin' && entity === 'attendance') {
    if (data && (data.source === 'manual' || data.status === 'absent')) {
      return { conflict: false, error: '员工不能标记缺勤或后台修正记录' };
    }
  }

  const nextRev = curRev + 1;
  const isDelete = !!m.deleted;
  if (isDelete && user.role !== 'admin') return { conflict: false, error: '仅管理员可删除数据' };

  const at = nowIso();
  const payload = isDelete ? null : JSON.stringify(data || {});
  const recordStmt = isDelete
    ? env.DB.prepare(
        'UPDATE records SET rev=?, deleted=1, updated_at=?, updated_by=? WHERE entity=? AND id=?'
      ).bind(nextRev, at, user.id, entity, id)
    : env.DB.prepare(
        `INSERT INTO records (entity, id, rev, data, deleted, updated_at, updated_by)
         VALUES (?,?,?,?,0,?,?)
         ON CONFLICT(entity, id) DO UPDATE SET rev=excluded.rev, data=excluded.data,
           deleted=0, updated_at=excluded.updated_at, updated_by=excluded.updated_by`
      ).bind(entity, id, nextRev, payload, at, user.id);

  const stmts = [
    recordStmt,
    env.DB.prepare('INSERT INTO changes (entity, id, rev, op, data, at, by_user) VALUES (?,?,?,?,?,?,?)').bind(
      entity,
      id,
      nextRev,
      isDelete ? 'delete' : 'upsert',
      payload,
      at,
      user.id
    ),
    env.DB.prepare('INSERT INTO audit (at, uid, role, action, entity, target, detail) VALUES (?,?,?,?,?,?,?)').bind(
      at,
      user.id,
      user.role,
      isDelete ? 'delete' : curRev === 0 ? 'create' : 'update',
      entity,
      id,
      `rev ${curRev} -> ${nextRev}`
    ),
  ];
  await env.DB.batch(stmts);
  return { conflict: false, entity, id, rev: nextRev };
}

/* ------------------------------------------------------------------ *
 * 路由
 * ------------------------------------------------------------------ */

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { allow: 'GET,POST,PATCH,DELETE,OPTIONS' } });
  }

  if (!env.DB) {
    return fail(500, 'NO_DB', '未绑定 D1 数据库：请在 Pages 项目中添加 DB 绑定');
  }

  try {
    /* ---------------- 健康检查 ---------------- */
    if (path === '/health') {
      const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM records').first();
      return json({ ok: true, records: row ? row.n : 0, time: nowIso() });
    }

    /* ---------------- 注册 ---------------- */
    if (path === '/auth/register' && method === 'POST') {
      const body = await readJson(request);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const name = String(body.name || '').trim();
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return fail(400, 'BAD_USERNAME', '账号需为 3-20 位字母、数字或下划线');
      if (password.length < 6) return fail(400, 'BAD_PASSWORD', '密码至少 6 位');
      if (!name) return fail(400, 'BAD_NAME', '请填写姓名');
      if (await findUserByUsername(env, username)) return fail(409, 'DUPLICATE', '该账号已被注册');

      const id = 'u_' + randomHex(6);
      const user = {
        username,
        passwordHash: await hashPassword(password),
        name,
        role: 'employee',
        phone: String(body.phone || '').trim(),
        email: String(body.email || '').trim(),
        department: body.department || '未分配',
        position: String(body.position || '员工').trim(),
        salaryType: 'monthly',
        baseSalary: 6000,
        hourlyRate: 40,
        hireDate: new Date().toISOString().slice(0, 10),
        status: 'active',
        createdAt: nowIso(),
      };
      const res = await applyMutation(env, { id: 'system', role: 'admin' }, { entity: 'users', id, baseRev: 0, data: user });
      if (res.error) return fail(400, 'REGISTER_FAILED', res.error);
      const token = await issueToken(env, { id, role: 'employee' }, request);
      return json({ ok: true, token, user: sanitize('users', id, user) });
    }

    /* ---------------- 登录 ---------------- */
    if (path === '/auth/login' && method === 'POST') {
      const body = await readJson(request);
      const username = String(body.username || '').trim();
      const u = await findUserByUsername(env, username);
      if (!u) return fail(404, 'NOT_FOUND', '账号不存在，请检查后重试');
      if (!(await verifyPassword(String(body.password || ''), u.passwordHash))) {
        return fail(400, 'BAD_PASSWORD', '密码错误，请重新输入');
      }
      if (body.role && u.role !== body.role) {
        return fail(403, 'ROLE_MISMATCH', body.role === 'admin' ? '该账号不是管理员账号' : '该账号不是员工账号');
      }
      if (u.status !== 'active') return fail(403, 'DISABLED', '账号已被停用，请联系管理员');
      const token = await issueToken(env, u, request);
      return json({ ok: true, token, user: sanitize('users', u.id, u) });
    }

    /* ---------------- 以下均需登录 ---------------- */
    const auth = await requireAuth(env, request);
    if (auth.error) return auth.error;
    const me = auth.user;

    if (path === '/auth/me' && method === 'GET') {
      return json({ ok: true, user: sanitize('users', me.id, me) });
    }

    if (path === '/auth/logout' && method === 'POST') {
      await env.DB.prepare('UPDATE sessions SET revoked=1 WHERE token=?').bind(auth.token).run();
      return json({ ok: true });
    }

    /* ---------------- 增量拉取 ---------------- */
    if (path === '/sync' && method === 'GET') {
      const since = Number(url.searchParams.get('since') || 0);
      const limit = Math.min(PAGE_SIZE, Number(url.searchParams.get('limit') || PAGE_SIZE));
      const rows = await env.DB.prepare(
        'SELECT seq, entity, id, rev, op, data FROM changes WHERE seq > ? ORDER BY seq ASC LIMIT ?'
      )
        .bind(since, limit)
        .all();

      const list = rows.results || [];
      const out = [];
      let cursor = since;
      for (const r of list) {
        cursor = r.seq;
        const data = r.data ? JSON.parse(r.data) : null;
        if (!canRead(me, r.entity, r.id, data)) continue; // 无权限的记录不下发
        out.push({
          seq: r.seq,
          entity: r.entity,
          id: r.id,
          rev: r.rev,
          op: r.op,
          data: sanitize(r.entity, r.id, data),
        });
      }
      return json({
        ok: true,
        cursor,
        hasMore: list.length >= limit,
        serverTime: nowIso(),
        changes: out,
      });
    }

    /* ---------------- 批量推送（乐观锁） ---------------- */
    if (path === '/sync' && method === 'POST') {
      const body = await readJson(request);
      const mutations = Array.isArray(body.mutations) ? body.mutations.slice(0, MAX_BATCH) : [];
      const applied = [];
      const conflicts = [];
      const errors = [];

      for (const m of mutations) {
        const res = await applyMutation(env, me, m);
        if (res.conflict) conflicts.push(res);
        else if (res.error) errors.push({ entity: m.entity, id: m.id, message: res.error });
        else applied.push({ entity: res.entity, id: res.id, rev: res.rev, qid: m.qid });
      }

      // 返回最新游标，客户端可在同一次请求里直接应用自己的写入
      const last = await env.DB.prepare('SELECT seq FROM changes ORDER BY seq DESC LIMIT 1').first();
      return json({ ok: true, applied, conflicts, errors, cursor: last ? last.seq : 0, serverTime: nowIso() });
    }

    /* ---------------- 修改密码 ---------------- */
    if (path === '/auth/change-password' && method === 'POST') {
      const body = await readJson(request);
      if (!(await verifyPassword(String(body.oldPassword || ''), me.passwordHash))) {
        return fail(400, 'BAD_PASSWORD', '原密码不正确');
      }
      if (String(body.newPassword || '').length < 6) return fail(400, 'BAD_PASSWORD', '新密码至少 6 位');
      const next = Object.assign({}, me, { passwordHash: await hashPassword(body.newPassword) });
      delete next.rev;
      const res = await applyMutation(env, me, { entity: 'users', id: me.id, baseRev: me.rev, data: next });
      if (res.conflict) return fail(409, 'CONFLICT', '账号信息已被其他设备修改，请刷新后重试');
      return json({ ok: true, rev: res.rev });
    }

    /* ---------------- 修改个人资料（仅白名单字段） ---------------- */
    if (path === '/auth/profile' && method === 'POST') {
      const body = await readJson(request);
      const next = Object.assign({}, me);
      delete next.rev;
      ['name', 'phone', 'email', 'position'].forEach(function (k) {
        if (body[k] !== undefined) next[k] = String(body[k]).trim();
      });
      const res = await applyMutation(env, me, { entity: 'users', id: me.id, baseRev: me.rev, data: next });
      if (res.conflict) return fail(409, 'CONFLICT', '资料刚被其他设备修改，请刷新后重试');
      if (res.error) return fail(400, 'BAD_REQUEST', res.error);
      return json({ ok: true, user: sanitize('users', me.id, next) });
    }

    /* ---------------- 找回密码（账号 + 手机号） ---------------- */
    if (path === '/auth/reset-password' && method === 'POST') {
      const body = await readJson(request);
      const u = await findUserByUsername(env, String(body.username || '').trim());
      if (!u) return fail(404, 'NOT_FOUND', '账号不存在');
      if (!u.phone || u.phone !== String(body.phone || '').trim()) {
        return fail(400, 'PHONE_MISMATCH', '手机号与账号预留信息不一致');
      }
      if (String(body.password || '').length < 6) return fail(400, 'BAD_PASSWORD', '新密码至少 6 位');
      const next = Object.assign({}, u, { passwordHash: await hashPassword(body.password) });
      delete next.rev;
      const res = await applyMutation(env, { id: 'system', role: 'admin' }, {
        entity: 'users',
        id: u.id,
        baseRev: u.rev,
        data: next,
      });
      if (res.conflict) return fail(409, 'CONFLICT', '账号信息刚被修改，请重试');
      return json({ ok: true });
    }

    /* ---------------- 会话列表（用于「我的设备」） ---------------- */
    if (path === '/auth/sessions' && method === 'GET') {
      const rows = await env.DB.prepare(
        'SELECT token, device, created_at, expires_at FROM sessions WHERE uid=? AND revoked=0 AND expires_at>? ORDER BY created_at DESC LIMIT 20'
      )
        .bind(me.id, Date.now())
        .all();
      return json({
        ok: true,
        sessions: (rows.results || []).map((s) => ({
          current: s.token === auth.token,
          device: s.device,
          createdAt: s.created_at,
          expiresAt: s.expires_at,
        })),
      });
    }

    /* ---------------- 审计日志（管理员） ---------------- */
    if (path === '/audit' && method === 'GET') {
      if (me.role !== 'admin') return fail(403, 'FORBIDDEN', '无权访问');
      const rows = await env.DB.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 50').all();
      return json({ ok: true, logs: rows.results || [] });
    }

    return fail(404, 'NOT_FOUND', '接口不存在: ' + path);
  } catch (e) {
    return fail(500, 'INTERNAL', '服务端异常：' + (e && e.message ? e.message : String(e)));
  }
}
