# 贡献规范

## 分支模型

| 分支 | 用途 | 说明 |
| --- | --- | --- |
| `main` | 可发布分支 | 受保护，只接受 PR；每次合并自动部署到 Cloudflare Pages |
| `feat/<scope>` | 功能开发 | 例：`feat/multi-device-sync`、`feat/payroll-export` |
| `fix/<scope>` | 缺陷修复 | 例：`fix/weekend-overtime-status` |
| `chore/<scope>` | 工程杂项 | 依赖、脚本、CI、文档 |

规则：

1. 从最新 `main` 切出，禁止直接在 `main` 上提交。
2. 一个分支只做一件事，改动尽量 < 400 行，便于评审。
3. 合并前必须 rebase 到最新 `main`，保持线性历史。
4. 合并方式使用 **Squash and merge**，一个 PR 对应 `main` 上一条提交。

## 提交信息（Conventional Commits）

```
<type>(<scope>): <subject>

<body 可选：为什么改、影响范围>

<footer 可选：BREAKING CHANGE / Closes #123>
```

**type**

| type | 含义 |
| --- | --- |
| `feat` | 新功能 |
| `fix` | 缺陷修复 |
| `refactor` | 重构（行为不变） |
| `perf` | 性能优化 |
| `docs` | 文档 |
| `test` | 测试 |
| `ci` | CI / 构建 |
| `chore` | 杂项 |

**scope**（可选）：`sync` / `attendance` / `payroll` / `auth` / `admin` / `ui` / `db`

示例：

```
feat(sync): 增加基于 rev 的乐观锁与冲突对比弹窗
fix(attendance): 周末加班不再判定迟到早退
docs(sync): 补充权限矩阵与部署步骤
```

要求：

- 主题行不超过 50 字，祈使句，结尾不加句号。
- 正文说明「为什么」，而不是复述 diff。
- 破坏性变更必须写 `BREAKING CHANGE:` 段。

## 提交前检查

```bash
# 1. 语法
for f in assets/js/*.js functions/api/*.js; do node --check "$f"; done

# 2. 本地起服务验证
wrangler pages dev . --d1 DB=fanxin-attendance-db
```

CI（`.github/workflows/ci.yml`）会对 `push` / `pull_request` 自动跑同样的检查。

## 代码约定

- 前端零依赖、无构建，脚本用普通 `<script>`（非 ES Module），保证 `file://` 可打开。
- 不使用 emoji 作图标，统一 `U.icon(name)` 内联 SVG。
- 所有写操作只改本地缓存，由 `persist()` 自动产生同步任务，**不要在业务代码里直接调 `fetch('/api/...')`**。
- 新增业务实体时，同步、权限、审计三处都要补：`records.entity` 白名单、`canRead/canWrite`、客户端 `applyRemote` 的分支。
- 涉及金额、考勤规则的改动必须补反例测试（先构造会失败的用例）。
