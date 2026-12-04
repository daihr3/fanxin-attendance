# 多端数据同步 · 设计与实现

同一份考勤/薪资数据可以在多台设备、多个标签页之间共享、更新与同步。本文说明协议、一致性策略、冲突处理、权限边界和运维方式。

---

## 1. 整体架构

```
           ┌──────────────────────────── 每一端 ────────────────────────────┐
           │  SPA（assets/js/*）                                             │
           │    ├── store.js   本地缓存 + 业务逻辑（读永远走本地）            │
           │    ├── sync.js    同步引擎：增量拉取 / 批量推送 / 队列 / 冲突     │
           │    └── sync-ui.js 状态徽标 + 冲突对比弹窗                        │
           └───────────────┬─────────────────────────────────────────────┘
                           │  /api/*（同域，无 CORS）
           ┌───────────────▼─────────────────────────────────────────────┐
           │  Pages Functions（functions/api/[[path]].js）                │
           │    ├── 鉴权：PBKDF2 密码 + 服务端签发 Token（sessions 表）     │
           │    ├── 权限：按角色 + 数据归属逐条校验                        │
           │    └── 一致性：rev 乐观锁 + changes 变更日志                  │
           └───────────────┬─────────────────────────────────────────────┘
                           │
                    ┌──────▼──────┐
                    │  D1 (SQLite) │  records / changes / sessions / audit
                    └─────────────┘
```

部署形态：**静态站点 + 同域 Functions + D1**，一套 Pages 项目即可，无需额外服务器。

---

## 2. 数据模型

所有业务实体共用一张 `records` 表，因此同步逻辑只需要写一遍：

| 字段 | 说明 |
| --- | --- |
| `entity` | `users` / `attendance` / `payrolls` / `settings` |
| `id` | 业务主键（`settings` 固定为 `default`） |
| `rev` | 乐观锁版本号，每次成功写入 +1 |
| `data` | 业务对象 JSON |
| `deleted` | 软删除标记（同步时下发 `op=delete`） |

每次写入同时追加一条 `changes`（`seq` 自增），客户端的游标就是 `seq`：

```sql
SELECT seq, entity, id, rev, op, data FROM changes WHERE seq > ? ORDER BY seq LIMIT 500
```

> 用单表 + 变更日志，而不是给每个实体建表，是为了让「同步」只有一条代码路径；业务查询量级在万级以内完全够用。

---

## 3. 同步流程

### 3.1 写入（本地优先）

1. 界面操作直接改本地缓存 → `store.js` 的 `persist()` 对比「上一次快照」，把变化的记录放进队列（`localStorage.fxatt_queue`）。
2. 30ms 后触发一次批量推送；失败不阻塞界面。
3. 服务端逐条校验 `baseRev`：
   - 相等 → 写入，`rev+1`，返回新 `rev`
   - 不等 → 返回该条冲突，附带服务器当前版本

### 3.2 拉取（增量）

- 每 4 秒一次（页面可见时才跑），页面重新可见、网络恢复、跨标签页广播都会立即触发。
- 客户端带着 `since=cursor` 拉取，只拿增量，处理完把游标推到最新。
- 拉到的记录与本地未推送改动冲突时（`server rev > 本地 baseRev`），**不覆盖本地**，转入冲突队列。

### 3.3 离线

- 队列持久化在 localStorage，刷新页面不丢。
- 网络中断时界面顶部显示「离线 · 待同步 N」，恢复后自动补传。
- 单条改动重试超过 5 次会被丢弃并提示，避免死循环。

### 3.4 跨标签页

`BroadcastChannel('fxatt-sync')` 广播 `changed`，其它标签页立即拉取；`storage` 事件兜底。

---

## 4. 冲突处理（版本号乐观锁 + 人工解决）

冲突只发生在「同一条记录被两端同时改」。系统不会静默覆盖：

1. 服务端返回 `409` + `server`（最新版本）+ `serverRev`。
2. 前端把冲突存入 `fxatt_conflicts`，状态徽标变成「冲突 N」，并弹出对比窗口。
3. 窗口逐字段列出 **我的版本 / 服务器版本** 的差异，两个选择：
   - **采用服务器版本** → 丢弃本地改动，应用服务器数据
   - **保留我的改动** → 以服务器最新 `rev` 为基线，重新提交一次
4. 未处理的冲突会一直保留，可随时点徽标重新打开。

> 为什么不用字段级 LWW：考勤/工资这类数据「静默丢一条」比「多问一句」代价大得多。人工介入只发生在真冲突，日常并发（不同记录）完全自动。

---

## 5. 权限矩阵（服务端强制）

| 实体 | 读 | 写 |
| --- | --- | --- |
| `users` | 管理员：全部；员工：仅自己 | 仅管理员（个人资料走 `/api/auth/profile` 白名单字段） |
| `attendance` | 管理员：全部；员工：仅自己 | 管理员：全部；员工：仅自己（且不能标记缺勤/后台修正） |
| `payrolls` | 管理员：全部；员工：仅自己 | 仅管理员 |
| `settings` | 所有人 | 仅管理员 |

未通过校验的写入会被拒绝并回显原因；拉取时无权限的记录根本不下发，不会出现在客户端。

---

## 6. 鉴权

- 密码：PBKDF2-SHA256，10 万次迭代，随机盐（`pbkdf2$100000$salt$hash`）。
- 会话：随机 32 字节 Token 存 `sessions` 表，7 天有效，可吊销；退出登录即 `revoked=1`。
- 前端 Token 只是凭证缓存，权限一律以服务端校验为准。
- 审计：每次写入记 `audit`（谁、何时、改了哪条、rev 变化），管理员可查 `/api/audit`。

---

## 7. 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查（也用于判断是否处于同步模式） |
| POST | `/api/auth/login` | 登录，返回 Token |
| POST | `/api/auth/register` | 员工注册 |
| POST | `/api/auth/logout` | 退出（吊销 Token） |
| GET | `/api/auth/me` | 当前用户 |
| POST | `/api/auth/profile` | 修改本人资料 |
| POST | `/api/auth/change-password` | 修改密码 |
| POST | `/api/auth/reset-password` | 找回密码（账号 + 手机号） |
| GET | `/api/auth/sessions` | 我的登录设备 |
| GET | `/api/sync?since=N` | 增量拉取 |
| POST | `/api/sync` | 批量推送（带 `baseRev`） |
| GET | `/api/audit` | 审计日志（管理员） |

请求示例：

```bash
# 拉取
curl "https://<站点>/api/sync?since=0" -H "Authorization: Bearer <token>"

# 推送（修改一条打卡记录，基线 rev=3）
curl -X POST "https://<站点>/api/sync" \
  -H "Authorization: Bearer <token>" -H "content-type: application/json" \
  -d '{"mutations":[{"entity":"attendance","id":"att_u_001_2026-12-03","baseRev":3,"data":{...}}]}'
```

---

## 8. 部署 / 运维

```bash
# 1. 建库（记录返回的 uuid）
wrangler d1 create fanxin-attendance-db

# 2. 建表
wrangler d1 execute fanxin-attendance-db --remote --file=schema.sql

# 3. 初始化演示数据（会清空现有数据）
node scripts/seed.mjs seed.sql
wrangler d1 execute fanxin-attendance-db --remote --file=seed.sql

# 4. 在 Pages 项目里绑定 D1（变量名必须是 DB）
#    Dashboard → Pages → 项目 → Settings → Bindings → D1 database → DB
```

本地开发：

```bash
wrangler pages dev . --d1 DB=fanxin-attendance-db
```

> 注意：`/api` 不存在时（例如把仓库直接丢到纯静态托管），前端会自动降级为**单机演示模式**（localStorage），不会白屏。

---

## 9. 一致性边界（明确不做的事）

- 不做实时协同编辑（非 OT/CRDT），冲突靠人工选择。
- 不与服务器时间对齐做 NTP 校正，`rev` 是唯一顺序依据。
- 不做跨账号数据共享；权限以账号为界。
- 变更日志不做压缩，演示量级足够；生产可加定期归档。
