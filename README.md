# 梵欣考勤 · 员工打卡与工资核算系统

> 在线演示：https://fanxin-attendance.pages.dev/ （Cloudflare Pages）
> 备用镜像：https://daihr3.github.io/fanxin-attendance/ （GitHub Pages）
>
> 管理员 `admin / admin123` · 员工 `zhangwei / 123456`（首次打开自动生成最近两个月演示数据）

一套可直接运行的考勤 + 薪资系统，包含 **C 端员工打卡前台** 与 **B 端管理员后台**，蓝白商务风格，PC 与移动端自适应，零构建、零依赖。

> 两种运行形态：**单机演示**（纯静态，数据在 localStorage）与 **多端同步**（Cloudflare Pages Functions + D1，多设备共享同一份数据，带冲突提示与权限控制）。前端零依赖、零构建，视图层在两种形态下完全一致。

---

## 一、快速开始

### 方式 1：直接打开（最快）

双击 `index.html`。所有脚本都是普通 `<script>`（非 ES Module），不依赖 HTTP 服务，`file://` 协议下即可完整运行。

### 方式 2：本地服务器（推荐）

```bash
cd 工作打卡网
node server.js          # 打开 http://localhost:5173
# 或使用 Python
python -m http.server 5173
```

### 方式 3：GitHub Pages

仓库根目录已包含 `.nojekyll`（跳过 Jekyll 构建）。启用 Pages 时选择 **Deploy from a branch → main → / (root)**，
访问地址为 `https://<用户名>.github.io/<仓库名>/`。项目站会挂在子路径下，本项目全部使用相对路径 + hash 路由，无需任何改写。

### 方式 4：其它静态托管

把整个目录上传到腾讯云 CloudBase 静态托管 / Vercel / Nginx 即可，**无需编译、无需 Node 运行时**。
若使用 Nginx，建议加一条 SPA 回退：

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

---

## 二、演示账号

> 登录页不展示任何账号与密码，以下信息仅用于本地体验，请勿在生产环境沿用。

| 身份 | 账号 | 密码 | 说明 |
| --- | --- | --- | --- |
| 管理员 | `admin` | `admin123` | 后台全部权限 |
| 员工 | `zhangwei` | `123456` | 张伟 · 技术部 · 月薪制 9000 |
| 员工 | `lina` | `123456` | 李娜 · 市场部（含一条待审补卡） |
| 员工 | `wangqiang` | `123456` | 王强 · 运营部 · 时薪制 55 元 |
| 员工 | `liuyang` | `123456` | 刘洋 · 技术部 |

首次打开会自动生成 **最近两个月** 的考勤演示数据（含迟到、早退、缺勤、周末加班、待审补卡），今天的记录留空，方便直接体验打卡。

> 数据全部在同名 `localStorage` 键 `fxatt_db_v1` 中。后台「系统设置 → 数据管理」可导出 JSON 备份或一键重置演示数据。

---

## 三、目录结构

```
工作打卡网/
├── index.html                 # 单页入口（登录页 / 后台布局均渲染于此）
├── server.js                  # 零依赖静态服务器（可选）
├── wrangler.toml              # Cloudflare Pages + D1 配置示例
├── schema.sql                 # D1 表结构（records / changes / sessions / audit）
├── functions/api/[[path]].js  # 服务端 API：鉴权、增量同步、权限校验
├── scripts/seed.mjs           # 生成演示数据 SQL（PBKDF2 密码摘要）
├── docs/SYNC.md               # 多端同步设计说明
├── CONTRIBUTING.md            # 分支与提交规范
├── README.md
└── assets/
    ├── css/
    │   └── styles.css         # 设计系统：变量 / 组件 / 响应式 / 打印
    └── js/
        ├── utils.js           # 日期时间、金额、图标、Toast、Modal、CSV 导出
        ├── store.js           # 数据层：localStorage + Token 鉴权 + 模拟接口 FX.api
        ├── payroll.js         # 工资核算引擎（C/B 端共用同一套算法）
        ├── auth.js            # 登录 / 注册 / 找回密码
        ├── employee.js        # C 端：打卡中心、月历、记录、工资条、个人中心
        ├── admin.js           # B 端：概览、员工、考勤、工资、设置
        └── app.js             # 入口：布局壳层 + 哈希路由 + 登录态守卫
```

### 视图约定

每个页面是一个对象：`{ title, load(ctx), html(data,ctx), mount(root,data,ctx) }`

- `load` 异步取数（调 `FX.api.*`）
- `html` 返回 HTML 字符串
- `mount` 绑定事件，可返回清理函数（如打卡页的实时时钟 `setInterval`）

---

## 四、功能清单

### C 端（员工）

| 模块 | 能力 |
| --- | --- |
| 打卡中心 | 实时时钟、一键上班/下班打卡、自动判定迟到早退、今日工时、本月预计实发 |
| 月历考勤 | 日历展示每日状态（正常/迟到/早退/缺勤/补卡/休息），点击查看当日详情 |
| 补卡申请 | 选择历史日期 + 上下班时间 + 原因，提交后进入管理员审核队列 |
| 打卡记录 | 按月筛选，展示上下班时间、工时、加班、状态，支持 CSV 导出 |
| 我的工资 | 月度工资条：应发 / 扣款 / 实发、薪资参数、考勤构成，支持导出 |
| 个人中心 | 修改姓名/手机/邮箱/岗位、修改密码、本月与上月考勤统计 |

### B 端（管理员）

| 模块 | 能力 |
| --- | --- |
| 数据概览 | 在职人数、今日出勤率、待审补卡、本月人工成本；部门出勤率条形图、今日出勤明细 |
| 员工管理 | 增删改查、搜索、设置部门/岗位/入职时间/计薪方式/底薪/时薪/账号状态、重置密码 |
| 考勤管理 | 全员记录按月+员工+状态筛选、补卡审核（通过/驳回+意见）、手动修正、补录、删除、导出 |
| 工资管理 | 批量生成月度工资单、明细查看、薪资参数调整并重算、标记发放、工资表导出 |
| 系统设置 | 上下班时间、迟到/早退宽限、标准工时、午休扣除、补卡期限、加班倍率、全勤奖、扣款标准、节假日、部门、数据备份/重置 |
| 账号设置 | 修改本人姓名/岗位/手机/邮箱、修改登录密码、查看登录状态与登录有效期、退出登录 |

---

## 五、计薪口径

工资由 `assets/js/payroll.js` 统一计算，C 端「我的工资」与 B 端「工资管理」使用同一函数，口径不会分叉。

```
应发工资 = 出勤工资 + 加班费 + 全勤奖
实发工资 = 应发工资 − 迟到扣款 − 早退扣款 − 缺勤扣款
```

| 项目 | 月薪制（monthly） | 时薪制（hourly） |
| --- | --- | --- |
| 出勤工资 | 底薪 × min(1, 实际出勤 / 应出勤) | 时薪 × 正常工时 |
| 加班基数 | 时薪 > 0 ? 时薪 : 底薪 ÷ (21.75 × 8) | 时薪 |
| 缺勤日工资 | 底薪 ÷ 21.75 | 时薪 × 8 |

- **加班费** = 基数 × (工作日加班 × 1.5 + 周末加班 × 2 + 节假日加班 × 3)，倍率可在后台改。
- **加班工时判定**：工作日超出标准工时的部分计为加班；周末 / 法定节假日出勤全部计入对应倍率加班。
- **全勤奖**：当月无迟到、无早退、无缺勤，且出勤天数达到应出勤天数。
- **扣款**：迟到/早退按分钟 × 单价；缺勤按「日工资 × 天数 × 倍数」。
- **当月未结束**时，应出勤天数只统计到今天，避免月中就出现「缺勤扣款」。
- **补卡**：只有审核通过的记录才计入出勤与工资；待审核既不付出勤也不算缺勤。

> 法定节假日加班应按不低于 300% **另行支付**（当日合计不低于 400%），后台默认倍率 3 已按此口径设置，请结合实际用工制度与当地规定调整。

---

## 六、鉴权与数据结构

### Token

登录后签发 `base64(载荷).签名` 形式的 Token，载荷含 `uid / role / exp`（7 天），存于 `localStorage.fxatt_token`。

- 每次读取数据都会校验签名与过期时间（`store.js → requireUser`）
- 管理员接口额外校验 `role === 'admin'`，员工只能读取自己的考勤
- 退出登录立即清空 Token

> 纯前端实现的 Token 只能防误操作、演示权限分层，**不能替代服务端鉴权**。接后端时请改为 HttpOnly Cookie 或服务端签发的 JWT。

### 主要数据表（localStorage 内 JSON）

```js
{
  version: 1,
  users: [{
    id, username, password, name, role: 'admin'|'employee',
    phone, email, department, position,
    salaryType: 'monthly'|'hourly', baseSalary, hourlyRate,
    hireDate, status: 'active'|'disabled', createdAt
  }],
  attendance: [{
    id, userId, date: 'YYYY-MM-DD', checkIn: 'HH:mm', checkOut: 'HH:mm',
    lateMin, earlyMin, workMin, status: 'normal'|'late'|'early'|'late_early'|'makeup',
    source: 'self'|'makeup'|'manual', note, manual,
    makeup: { status:'pending'|'approved'|'rejected', reason, reviewNote, reviewedAt } | null
  }],
  payrolls: [{
    id, userId, month: 'YYYY-MM', requiredDays, presentDays, absentDays,
    normalHours, otWeekdayHours, otWeekendHours, otHolidayHours,
    basePay, hourPay, otPay, fullAttendanceBonus,
    lateDeduct, earlyDeduct, absentDeduct,
    grossPay, deductions, netPay, lines: [], status: 'draft'|'paid'
  }],
  settings: { workStart, workEnd, ..., holidays: [], departments: [] }
}
```

---

## 七、对接真实后端

1. 保留 `assets/js/store.js` 里的 `FX.api` 方法签名（参数、返回结构、错误 `code`）。
2. 把方法体从「读 localStorage」改为 `fetch('/api/...')`，例如：

```js
api.attendance.checkIn = function () {
  return fetch('/api/attendance/check-in', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + getToken() },
  }).then(r => r.json());
};
```

3. Token 改为服务端签发，前端只负责携带。
4. `payroll.js` 可以直接搬到 Node / Python 服务端复用，算法与前端完全一致。

---

## 八、已验证项

- [x] 7 个 JS 文件通过 `node --check` 语法校验
- [x] 员工登录 / 管理员登录 / 角色错配拦截
- [x] 上班打卡、下班打卡、重复打卡拦截
- [x] 补卡申请 → 管理员审核 → 工资重算闭环
- [x] 月历状态与记录列表、工资条数据一致
- [x] 工资单批量生成、参数调整重算、导出
- [x] 1280 / 768 / 390 三档宽度布局（桌面侧边栏 → 移动端底部导航）

### 多端同步验证（两台独立浏览器上下文模拟两台设备）

| 用例 | 结果 |
| --- | --- |
| 两台设备同时登录，状态徽标显示「已同步」 | 通过 |
| A 新增员工，B 不刷新 12 秒内自动出现 | 通过 |
| A / B 读到同一条记录内容一致 | 通过 |
| B 断网后修改，进入「离线 · 待同步」队列 | 通过 |
| B 恢复网络后与服务端并发修改产生冲突 → 弹窗 | 通过 |
| 冲突窗口逐字段对比「我的版本 / 服务器版本」 | 通过 |
| 选择「保留我的改动」→ 以服务器最新 rev 重提 | 通过 |
| 解决结果同步回 A 端（刷新后值一致） | 通过 |
| 员工端只能看到自己的考勤（本地缓存 0 条他人记录） | 通过 |
| 服务端越权拦截：员工改他人记录 / 改系统设置 → 拒绝 | 通过 |
| 全程 0 JS 异常 | 通过 |

接口层另有 8 项 curl 断言：登录签发 Token、增量拉取游标、正确基线写入 +1 rev、过期基线返回 409 与服务器版本、员工拉取仅含自身数据且不含密码摘要。

---

## 九、多端数据同步

同一份数据可在多台设备、多个标签页之间共享与同步，服务端使用 Cloudflare Pages Functions + D1。

| 能力 | 实现 |
| --- | --- |
| 增量同步 | 变更日志 `changes` + `seq` 游标，只传增量；每 4 秒 / 页面可见 / 网络恢复时自动拉取 |
| 写操作 | 本地优先：先改本地缓存（界面零等待），由 `persist()` 自动算出差异入队，后台批量推送 |
| 一致性 | 每条记录带 `rev`，提交携带 `baseRev`；版本不符返回 409，不静默覆盖 |
| 冲突提示 | 逐字段对比「我的版本 / 服务器版本」，由人选择保留哪一版；未处理冲突常驻提示 |
| 权限控制 | 服务端强制：员工只能读写自己的考勤与工资，员工档案/工资单/系统设置仅管理员可写 |
| 离线可用 | 队列持久化，断网可继续操作，联网自动补传；重试 5 次失败才丢弃并提示 |
| 多标签页 | BroadcastChannel 广播，其它标签页立即同步 |
| 审计 | 每次写入记录 `audit`（谁 / 何时 / 哪条 / rev 变化） |

详细协议、接口与权限矩阵见 **[docs/SYNC.md](docs/SYNC.md)**。

本地开发（需要 Workers 运行时）：

```bash
wrangler d1 create fanxin-attendance-db          # 首次
wrangler d1 execute fanxin-attendance-db --remote --file=schema.sql
node scripts/seed.mjs seed.sql
wrangler d1 execute fanxin-attendance-db --remote --file=seed.sql
wrangler pages dev . --d1 DB=fanxin-attendance-db
```

> 当站点没有 `/api`（例如纯静态托管）时，前端自动降级为单机演示模式，数据存在 localStorage，功能仍可完整体验。

## 十、浏览器支持

Chrome / Edge / Safari / Firefox 最新两个大版本，含 iOS Safari 与 Android Chrome。
使用了 `CSS Grid`、`backdrop-filter`、`env(safe-area-inset-*)`（iOS 底部安全区）等现代特性，IE 不支持。
