# 澳门六合彩数据看板 · AI 开发必读（PROJECT_GUIDE）

> 适用目录：`E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product`
> 最后更新：2026-12-11（本次增量核实见 0.1）
> 用途：换 AI 模型/新会话接手时，先读这份文档，避免踩项目约定和历史坑。

---

## 0. 一句话项目说明

这是一个 **仅本地测试使用** 的「新澳门六合彩」模拟数据看板：Next.js 全栈单体，直连 MySQL `lottery` 库；包含开奖历史、走势/频率/遗漏分析、平台预测、开奖同步、预测 Excel 导入、登录检查、平台信息、用户与菜单权限。

是 git 仓库（3 个提交起步）；不要依赖 git 历史描述业务细节。改代码前先读本文件。

### 0.1 2026-12-11 核实的关键增量

> 本节是 12-01 之后的实际变化。下文旧章节若与本条冲突，以本节和数据库实际状态为准。

- **业务版「重点关注」已下线（lottery_29 已执行）**：`overview.insights` 及 11 行菜单全部 `status=0` 停用；`conf_insight_rule` 已清空（18 行）；`insight_sensitivity / insight_grade_bounds` KV 已删；页面 `/insights` 重定向到 `/system/insights`；`app/api/insights/*` 路由已删除；`components/insights/*Panel` 仍共用（默认 `apiBase='/api/system/insights'`）。**阈值只剩系统版一套：`conf_insight_rule_sys` + `sys_insight_*` KV。** 备份在 `backups/insights-biz-offline-backup-2026-12-11.json`（菜单 11 行 + 授权 25 行 + 规则 18 行 + KV 2 条，可整表回滚）。
- **体验改造批次1（2026-12-11，无 DB 变更）**：① 统一确认弹窗 `components/ConfirmProvider.tsx`（挂根布局，`useConfirm()` 返回 `(text, opts?) => Promise<boolean>`，与 `window.confirm` 同构），**全部 22 处原生 `window.confirm` 已替换**（8 个文件），删除/清理类带红色危险确认（`{ danger: true }`）；新页面**不要再用 `window.confirm`**，一律 `const confirm = useConfirm(); await confirm('文案', { danger: true })`。② 新增全局路由边界 `app/error.tsx`（可重试+错误详情）、`app/loading.tsx`（Suspense 兜底）、`app/not-found.tsx`。③ `components/useApi.ts` catch 区分网络失败（`fetch failed` → 「网络请求失败：请检查网络或稍后重试」）与其它异常。
- **平台信息页拆分（2026-12-11，纯重构行为不变）**：`app/config/platforms/page.tsx` 从 2093 行减到 662 行，拆出 `InfoTab.tsx`（322 行，平台信息列表 Tab，自带 useApi 查询与 toggleFocus/toggleHistSort）与 `CleanTab.tsx`（1286 行，数据清洗 Tab，全部清洗 state/函数/JSX 自含）。父级 page.tsx 保留：页级 Tab 切换、编辑/补录弹窗（predEdit 状态 + savePredEdit/deletePredEdit）、EditPlatformDialog、Snackbar。**联动方式**：CleanTab 的 `openPredEdit` 走 props（弹窗在父级）；保存/删除成功后父级 `cleanRefresh++` → CleanTab `refreshKey` 变化重载概览；CleanTab 写库后 `onRefreshMain()` → 父级 `tick++` 刷新主列表。本地 CellChip（浅色小标签）为 InfoTab/CleanTab 共用。
- **监控中心 / 推荐账本已整体移除（2026-12-11，用户决策）**：曾按 lottery_30/31 建过 `conf_monitor_event`、`conf_reco_run/item`、`conf_report` 表与 `system.monitor`/`system.reco` 菜单及 monitor_* KV，当日内全部撤销（表已 DROP、菜单/KV 已删、SQL 文件已移除、代码目录 `app/api/system/{monitor,reco}`、`app/system/{monitor,reco}`、`lib/{monitor,notify,reco}.ts` 已删）。遗留可复用的经验：mysql2 会把 JSON 列自动解析成对象（读 JSON 列不要再 `JSON.parse`）；`lib/notify.ts` 的企业微信 Webhook 发送实现如需重建可从 git 历史（提交前的会话记录）找回。
- **SQL 编号**：当前最新 `lottery_29-业务版重点关注下线与阈值清理.sql`（根目录）；**新增迁移从 30 起**。
- 本地库 12-11 实测：draw_history 最新 2026-12-10；`prediction_record` 未删除 63824；占位 2108；挂起 250；结算滞后（已开奖仍待开奖）1240 条。

### 0.1 2026-12-01 核实的关键增量

> 本节是 11-19 之后的实际变化。下文旧章节若与本条冲突，以本节和数据库实际状态为准。

- **自动采集**：新增 `/system/autofetch`（菜单 `system.autofetch`，business，挂「数据维护」），5 个 Tab（采集监控 / 数据源 / 手动采集 / 挂起区 / 任务日志）+ 执行/重试/数据源配置操作权限；代码在 `lib/fetch/*`，表 `conf_fetch_task / conf_fetch_log / conf_fetch_pending`；采集源直接读 `platform_info.plat_web_url`（`api_url` 已废弃），调度参数存 `conf_system_setting`（`autofetch_enabled / autofetch_times / autofetch_strategy`），外部 cron 打 `POST /api/system/autofetch/cron`。
- **平台提取器**：菜单 `system.entryCheck`（系统管理，system），表 `conf_entry_check_source / conf_entry_check_type / conf_entry_check_stage`；原「预测录入检查」改名「平台提取器」，`lottery_17` 落地。
- **重点关注·系统版**：`/system/insights` 现为 5 个一级分类 + 15 个视图（信号总表 / 开奖侧 6 / 预测侧 4 / 信号侧 2 / 工具侧 2）；原「预测决策」8 个 Tab 已并入，独立页 `/system/decision` 停用并重定向；权限码仍为 `system.decision.*`。2026-12-02 起「号码形态」拆为「重肖重号」+「号码对」两个 Tab，「群体智能」改名「生肖共识」并下线派系分歧。
- **数据库**：`platform_info` 已扩到 407 行 / 22 个平台名，新增 `plat_web_url / api_* / fetch_tag / plat_focus` 等字段；`prediction_record` 约 5.49 万行，`lottery_19` 加了 3 个覆盖索引。
- **菜单结构管理**：权限配置页新增第 4 个 Tab「菜单结构」（仅超管），可把二级页面移动到其它一级分组，`POST /api/config/menus/move`；第 5 个 Tab「菜单名称」（仅超管）只改 `conf_menu.title`（`PUT /api/config/menus/title`），不影响 code/路径/层级/授权。
- **SQL 编号**：实际最新为 `lottery_22-自动采集日期统计性能索引.sql`（`prediction_record` 日期导航覆盖索引），新增迁移从 23 起；文件内部标题仍写旧编号（19 内写 lottery_24），不要按内部标题判断顺序。
- **文档过期点**：本节之前 GUIDE 的 SQL 编号/菜单地图止于 11-19；上级 `数据看板项目-版本记录.md` 已补到 12-01，但部署手册的「已有库升级顺序」仍只列到 14。

---

## 1. 技术栈与运行

| 项 | 值 |
|---|---|
| 框架 | Next.js 16.4.5 App Router（`proxy.ts` 是 Next 16 的 middleware） |
| UI | React 19.3.1 + TypeScript + MUI 9 + Emotion + Tailwind 4 |
| 数据库 | MySQL 8.4.13，库名 `lottery`，`mysql2/promise` 直连，无 ORM |
| 其它 | bcryptjs、xlsx、Recharts、html2canvas-pro（长图导出） |
| 本地运行 | `npm run dev`（`next dev --webpack -p 3000`）；本机 Node 实测 v25.8.1，服务器仍按 Node 20 部署 |
| 构建 | `npx next build --webpack`（服务器必须带 `--webpack`） |
| 产物 | `output: 'standalone'`，`serverExternalPackages: ['mysql2']` |
| 服务器 | CentOS 8 / glibc 2.28 / Node ≥ 20.9 / pm2 进程名 `aomen` |
| 部署手册 | 上级目录 `mysql-aoMen6HeCai/数据看板项目-部署踩坑与升级手册.md` |
| 版本记录 | 上级目录 `mysql-aoMen6HeCai/数据看板项目-版本记录.md`（只放变更历史，不放部署步骤） |

**不要自动启动/重启 Next 服务**；构建和启动交给用户手动执行。类型检查可以跑 `npx tsc --noEmit`。

---

## 2. 最高优先级约定（新增菜单/权限）

### 2.1 新增菜单

1. 只在 `conf_menu` 插入菜单定义，**不要**默认给管理员/普通用户 `INSERT conf_user_menu`。
2. 超级管理员在 `getGrantedCodes` 里走角色直通，天然能看到所有启用菜单。
3. 角色默认权限由 `lib/auth/menus.ts` 的 `getDefaultGrantedCodes(role)` 按 `menu_scope` 动态计算：管理员 = 全部 effectiveScope=business 页面（含配置管理业务页面，排除系统管理）；普通用户 = 总览/历史数据/平台预测三组下的业务页面。**没有**写死的 `DEFAULT_ADMIN_ITEM_CODES` / `DEFAULT_USER_ITEM_CODES`；新增 business 页面自动进入默认。
4. 配置管理下的页面一般：`parent_code='group.config'`、`mobile_visible=0`、`sort_order` 接在现有项后面。
5. 菜单 SQL 放在上级目录 `../mysql-aoMen6HeCai/2.1-DB-Init数据库SQL/lottery_XX-描述.sql`（**根目录**），必须幂等；生成后不要自行移动/归档，移动由用户手动操作。
6. 应用 SQL：`node scripts/apply_sql_file.mjs lottery_XX-描述.sql`（脚本把参数拼到 `2.1-DB-Init数据库SQL` 根目录；读取 `.env.local`，不要打印凭据）。
7. 新菜单默认 `menu_scope='business'`；需要敏感保护时，由超管在「权限配置 → 系统菜单」标记，或在 SQL 中显式设为 `system`。

菜单 SQL 模板：

```sql
SET NAMES utf8mb4;
USE lottery;

INSERT INTO `conf_menu`
  (`code`, `parent_code`, `title`, `path`, `menu_type`, `sort_order`, `status`, `mobile_visible`)
VALUES
  ('config.xxx', 'group.config', 'xxx', '/config/xxx', 'item', 50, 1, 0)
ON DUPLICATE KEY UPDATE
  `parent_code`=VALUES(`parent_code`), `title`=VALUES(`title`), `path`=VALUES(`path`),
  `menu_type`=VALUES(`menu_type`), `sort_order`=VALUES(`sort_order`),
  `status`=VALUES(`status`), `mobile_visible`=VALUES(`mobile_visible`);
```

### 2.2 角色与权限的当前规则

| 角色 | 默认可见 | 权限配置能力 |
|---|---|---|
| 超级管理员 `super_admin` | 全部启用页面（含以后新增） | 可配置所有非超管用户；超管账号本身锁定（默认全部权限） |
| 管理员 `admin` | 全部 `business` 页面（含配置管理业务页面，排除系统管理） | 只能配置普通用户 |
| 普通用户 `user` | 总览、历史数据、平台预测三个分组下的业务页面 | 权限配置页只能查看；不能修改 |

- 权限配置页：`app/config/permissions/page.tsx`，超管有五个 Tab：用户授权 / 系统菜单 / 系统授权 / 菜单结构 / 菜单名称。
- 左侧菜单：`group.config`（配置管理）和 `group.system`（系统管理）默认折叠；用户展开后只在当前页面生命周期内保持。- 默认权限：`lib/auth/menus.ts` 的 `getDefaultGrantedCodes`，按 `menu_scope` 动态计算，不写死页面清单。
  - 管理员默认包含所有新增业务页面及页内功能权限。
  - 普通用户默认只包含 `group.overview / group.history / group.platform` 下的业务页面。
  - `dashboard.home` 必须是 `business`，否则总览分组对普通用户为空。
- 从未手工配置过的用户按角色默认；手工保存过之后以 `conf_user_menu` 实际授权为准。
- `getGrantedCodes(userId, role)` 的实际顺序：超管直接返回全部启用 item/tab/action → 非超管先判断是否配置过（`conf_user_menu_log` 有任意记录即算），未配置用角色默认、已配置读 `conf_user_menu` → 从结果中删除所有 effectiveScope=system 的 code（业务授权锁定）→ 再从 `conf_user_system_menu` 加回显式系统授权。系统授权不影响“是否已配置业务权限”的判断。
- 保存权限时会往 `conf_user_menu_log` 写一条 `SAVE` 标记（`menu_code='*'`），确保“取消默认权限”也能持久化。
- 保存业务权限（`replaceUserMenus`）的约束：非超管提交的 system code 会被过滤；页内 Tab/操作自动补父页面，父页面被移除时自动移除其子项；非超管保存时保留目标用户已有的系统授权；事务内全量对比后写 `SAVE / GRANT / REVOKE` 日志。
- 配置管理页面/接口不再写死“仅超管”：
  - 用户管理 API 用 `requireApiAuth(['config.users'])`。
  - 权限配置 API 用 `requireApiAuth(['config.permissions'])`。
  - 登录检查用 `config.loginCheck`，平台信息用 `config.platforms`。
- 用户管理/权限配置有角色等级保护：只能操作比自己角色低的用户；不能把用户改成同级或更高角色。
- **页内 Tab 权限**：`conf_menu.menu_type='tab'`，`parent_code` 指向页面 code，`path=NULL`；左侧菜单树只处理 `item`，会自动忽略 Tab。
  - 权限配置页在页面下显示「页内 Tab」复选框。
  - 勾选页面时默认勾选它的全部 Tab；可单独取消某个 Tab。
  - 页面 + Tab 都必须有权限；接口用 `requireApiAuthAll([pageCode, tabCode])`（`requireApiAuth` 是 OR，不能用于这种场景）。
  - `platform.focus`（重点推荐）是业务页面，管理员默认拥有，并自动带上 3 个 Tab。
- **页内操作权限（action）**：`conf_menu.menu_type='action'`，`parent_code` 指向页面 code，`path=NULL`。
  - 用于控制页面内的写操作；可以按功能拆成多个 action，例如：
    - `admin.predictions.import` → Excel 导入
    - `admin.predictions.edit` → 新增 / 编辑 / 删除
  - 勾选页面时默认勾选它的全部操作权限；可单独取消，实现“只能导入不能手工增删改”或“只能增删改不能导入”。
  - 没有对应操作权限时，前端隐藏对应按钮和操作列；写接口用 `requireApiAuthAll([pageCode, actionCode])`。
  - 既有页面授权的用户由迁移脚本补齐新增的操作权限，避免升级后突然不能操作。
- **敏感菜单（menu_scope）**：`conf_menu.menu_scope` 为 `business | system`，子项默认继承上级。
  - `group.system`「系统管理」是敏感分组；`config.loginCheck` 已移入该分组并标记为 `system`。
  - 「用户授权」树始终只返回 `business` 菜单，超管也一样；没有可见二级页面的分组自动隐藏。
  - 「系统菜单」Tab 仅超管可见，只维护 `menu_scope`（`PATCH /api/config/system-menus`，批量保存用 `PUT`）；勾选先进入本地草稿，点击「保存设置」并二次确认后才提交。
  - 「系统授权」Tab 仅超管可见，使用 `conf_user_system_menu` 单独给管理员/普通用户授予系统页面/Tab/操作；业务授权和系统授权分开保存。
  - 业务页面后来变成 `system` 时，原 `conf_user_menu` 授权保留但被锁定：非超管不可见、接口不可用；改回 `business` 后自动恢复。
  - 超管通过「系统授权」显式授权的系统菜单，被授权用户可以在侧边栏看到并使用；未显式授权的非超管看不到。
  - 敏感标记不会自动收回历史 `conf_user_menu` 授权；旧授权会进入锁定状态。
- **手机端权限**：手机端与电脑端共用同一套权限菜单，`mobile_visible` 不再参与访问控制；`lottery_09_整合版-手机端菜单-平台排序-登录检查扩展.sql` 包含可选的 mobile_visible 标记统一、5 个来源 sheet 的平台排序号数据、登录检查操作审计表和 5 个页内 Tab 权限。
- 前端菜单由 `/api/auth/me` 返回，`AuthProvider` 按 `mobileVisible` 过滤；页面路径也在前端做一次校验。`/api/auth/me` 同时返回 `permissions`（含页面、Tab、操作权限 code），`AuthProvider` 已暴露 `permissions`。
- **权限变更立即生效**：`getGrantedCodes` 以数据库为准（`lib/cache` 仅有 10 秒 TTL 兜底），**不要加长期进程内权限缓存**。Next 生产构建下不同 route bundle 可能各有一份模块状态，`clearMenuCache` 无法可靠清除其它 bundle 的缓存，会导致“取消权限后不刷新仍可使用”。前端 `AuthProvider` 现为 **60 秒轮询**，并在窗口 focus / visibilitychange 时立即刷新；权限撤销后已打开的表单/弹窗会关闭，写接口本身也会返回 403。

### 2.3 当前菜单地图（以 `conf_menu` 为准）

| 一级分组 | 二级页面（2026-12-01 实际） |
|---|---|
| 总览 `group.overview` | 首页看板 `dashboard.home`、重点关注 `overview.insights`（业务版 8 Tab，见 5.5） |
| 历史数据 `group.history` | 开奖历史、走势图、频率统计、遗漏统计 |
| 平台预测 `group.platform` | 生肖提取器、平台优劣 `platform.quality`、平台预测、历史比例 |
| 数据维护 `group.admin` | 开发中ing `platform.view`（空状态待开发）、重点推荐 `platform.focus`（预测查看/特码统计/是否上车）、预测数据（录入）`admin.predictions`、开奖数据（同步）、**自动采集 `system.autofetch`**（采集监控/数据源/手动采集/挂起区/任务日志）、**挑码工具 `admin.picker`**（按生肖/波色/大小/单双/五行/头尾/复合实时挑码） |
| 配置管理 `group.config` | 用户管理、权限配置、平台信息、号码对照 `config.numberMap` |
| 系统管理 `group.system` | 登录检查、重点关注的系统版 `system.insights`、平台提取器 `system.entryCheck`、系统自检 `system.selfcheck`（均为 `menu_scope='system'`，仅超管/系统授权可见） |

> 系统版 `/system/insights` 的一级导航为「信号总表 + 开奖侧/预测侧/信号侧/工具侧」，共 14 个视图；原「预测决策」8 Tab 已并入（权限码仍是 `system.decision.*`），独立页 `system.decision` 已停用。
> 已停用但保留行：`system.insights.overview`（总览 Tab）、`admin.settle`（命中结算）。新增/调整菜单后重新查 `conf_menu`，不要凭这份表硬编码。

---

## 3. 认证与会话

- Cookie：`lottery_session`；库里只存 token 的 SHA-256（`conf_user_session`）。
- 会话：绝对有效期默认 7 天，可在「登录检查」右上角调整为 1-30 天（`conf_system_setting.session_ttl_days`，仅影响新登录）；空闲 2 小时固定；滑动续期。
- 登录：bcrypt(12)；连续错 5 次锁 15 分钟；单 IP 10 次/分钟；1.5 秒防抖。
- 连续失败锁定只写 `login_fail_count` + `locked_until`，**不把 status 改成 3**（否则锁定过期后仍会被当成禁用）；用户列表/筛选/统计必须把 `locked_until > NOW()` 视为临时锁定。
- 同设备类型只保留一个会话（电脑 / 手机各一个）；新登录会踢掉同类型旧会话（`KICKED`）。
- 账号状态：`0 禁用 / 1 正常 / 2 待激活 / 3 锁定`；登录要求 `status=1`。
  - `status=3` 是手动锁定，登录直接拒绝，**不会** 15 分钟后自动解锁；需改回 `status=1` 或在登录检查点「解锁账号」。
  - 临时锁定保持 `status=1`，只阻止新登录；已在线会话不会因临时锁定被主动踢掉。
  - 解锁账号要同时处理 `status=1`、`login_fail_count=0`、`locked_until=NULL`，只清 `locked_until` 不够。
- 修改密码会撤销该账号其它设备会话（`PASSWORD_CHANGED`）。
- `proxy.ts` 只做“有没有登录 cookie”的乐观检查；真正的会话/权限校验在 API 和前端 `AuthProvider`。
- 不要返回 `password_hash`、`token_hash`。
- 登录页输入框使用**非受控输入 + FormData** 读取：手机密码管理器自动填充时不一定触发 React `onChange`，改回受控 `value` 会出现“点登录没反应”。

---

## 4. 数据库约定

### 4.1 核心表

| 表 | 关键点 |
|---|---|
| `lunar_calendar` | 农历年、春节、干支 |
| `draw_history` | `numbers/zodiacs/colors/wuxings` 是 JSON 数组（7 个，最后一个是特码）；`special_*` 是 **STORED 生成列，写入时不要赋值**；唯一键 `(draw_year, issue_number)` |
| `platform_info` | 平台 × 栏目；唯一键 `(plat_type, plat_name, plat_predict_name)`；**id 固定，不要重排**；预测记录通过 `platform_id` 关联；`plat_sort_no` 为手工排序号（空值最后），平台信息、平台预测栏目、历史比例、预测录入、生肖提取器、重点推荐默认按它升序。采集相关：`plat_web_url` 是采集地址（`api_url` 已废弃）、`api_enabled/api_method/api_content_label/api_per_page/api_last_*` 为接口配置、`fetch_tag` 采集能力标签、`plat_focus=1` 为重点关注平台 |
| `prediction_record` | 软删除 `deleted_at`；唯一键 `(draw_date, issue_number, platform_name, channel_name)`，**不含 source_sheet**；约 5.49 万行，`lottery_19` 加了 `idx_alive_type_date_hit / idx_platform_alive_date / idx_name_channel_alive_date / idx_hit_agg` 覆盖索引 |
| `conf_user_account` | 账号/角色/锁定/软删除；内置 `admin` 必须是 `super_admin`；内置账号不可删除/停用/降级（应用层 + 部分 DB 约束） |
| `conf_user_session` / `conf_user_login_log` | 会话与登录审计 |
| `conf_menu` / `conf_user_menu` / `conf_user_menu_log` | 菜单、业务授权、授权变更日志；`conf_menu.menu_scope` 区分业务/系统敏感菜单，子项继承上级；权限配置页可用「菜单结构」移动 `item` 的 `parent_code` |
| `conf_user_system_menu` | 超管给指定用户显式授予的系统权限；与业务授权分开存储 |
| `conf_platform_change_log` | 平台信息修改审计（改名同步历史记录） |
| `conf_selfcheck_run` | 系统自检运行记录（状态/通过/警告/失败/耗时/明细 JSON） |
| `conf_user_action_log` | 操作审计；`module` 区分 login-check/system/prediction/draw/user/permission/platform，覆盖强制下线、解锁、清空、权限保存、系统授权、菜单移动、平台增删改等 |
| `conf_system_setting` | 系统运行参数 KV：`session_ttl_days`、`insight_sensitivity`/`insight_grade_bounds`（业务版）、`sys_insight_sensitivity`/`sys_insight_grade_bounds`（系统版）、`sys_contrarian_rule`、`sys_pattern_rules`、`autofetch_enabled`/`autofetch_times`/`autofetch_strategy` |
| `conf_insight_rule` | 业务版重点关注阈值；8 组规则，超管可在 `/insights` 阈值设置调整 |
| `conf_insight_rule_sys` | 系统版重点关注阈值；与业务域完全独立，含 omission/streak/consensus/turning/compound/calendar/backtest/contrarian 组 |
| `conf_insight_default` | 系统版「恢复默认配置」的默认值快照（单行 `id=1`，`payload_json LONGTEXT` 存 rules/sensitivity/gradeBounds）；为空时回退代码默认值 |
| `conf_user_insight_rule` | 按人阈值覆盖（`user_id + scope='system'`），读取链路已生效，管理 UI 未开放；当前 0 行 |
| `conf_number_map` | 号码-波色-生肖-五行对照；按农历年存 1–49 号码，2020–2043 共 1176 行；五行按「号码×农历年」反推，不是按号码固定 |
| `conf_user_favorite` | 系统版「自选收藏」；当前 0 行 |
| `conf_pick_scheme` | 挑码工具「方案收藏」：按 `user_id` 保存 `conditions_json`（PickConditions）与保存时的 `numbers_text`；勾选多个方案可并集/交集合并取号 |
| `conf_fetch_task` / `conf_fetch_log` / `conf_fetch_pending` | 自动采集批次、日志、待确认暂存；`conf_fetch_task.trigger_type` 含 manual/cron/entrycheck |
| `conf_predict_source` | 采集数据源历史表；代码现直接读 `platform_info`，该表基本不再使用 |
| `conf_entry_check_source` / `conf_entry_check_type` / `conf_entry_check_stage` | 平台提取器的数据源、预测类型配置、预览暂存（batch_no 维度，2 小时过期） |

### 4.2 写库方式（重要）

- `lib/db.ts` 的 `query()` 只适合 **SELECT**：它直接返回 `rows`。
- `INSERT/UPDATE/DELETE` 请用 `pool.query` / `conn.query`，因为写操作返回的是 `ResultSetHeader`，对 `query()` 的返回值做数组解构会报错。
- 多表写操作使用事务：`pool.getConnection()` → `beginTransaction()` → `commit()` / `rollback()`。
- 需要防并发时用 `SELECT ... FOR UPDATE`。
- MySQL 连接开启了 `dateStrings: true`；`SUM/COUNT` 可能返回字符串，前端/接口用 `Number()` 转。
- 性能约定：`prediction_record` 自带 `draw_date`，历史比例等查询不要为了取日期再 JOIN `draw_history`；`dayNavData` / `issueFor` 的独立查询用 `Promise.all` 并行，避免串行等待。
- 聚合查询优先 SQL `GROUP BY` + 覆盖索引（`idx_hit_agg`），不要把 5 万行明细拉到 JS；系统版信号总表/明灯等重计算结果用 `lib/cache` 按 `until + userId` 缓存 30–60 秒（写入开奖/预测后最多延迟一个 TTL）。

### 4.3 平台改名

- 修改 `platform_info.plat_name` → 同步 `prediction_record.platform_name`。
- 修改 `platform_info.plat_predict_name` → 同步 `prediction_record.channel_name`。
- 同步条件：`prediction_record.platform_id = platform_info.id`；`platform_info.id` 不变。
- **不要改** `prediction_record.channel_url_name`（原始栏目路径），也不要改预测内容/命中结果/预测类型。
- 改名前后必须检查冲突：
  - `platform_info` 的 `uk_plat`。
  - 预测记录唯一键 `(draw_date, issue_number, platform_name, channel_name)`（不含类型）。
- 改名逻辑在 `app/api/config/platforms/[id]/route.ts`：事务 + 冲突检查 + 审计。
- 验证写逻辑时用事务 + `ROLLBACK`，不要直接改生产数据。

---

## 5. 主要业务规则

### 5.1 开奖数据

- 上游配置：`lib/sync/config.ts`（主用 `ls.48kjj.com:1888`，旧地址 `kj.9bkj.com:1888`）。
- 同步流程：健康检查 → 拉近期数据 → 规范化 → 与库比对（新增/有差异/异常待修复/一致/无法入库）→ 只写用户勾选期；**写入时服务端重新拉取比对，不信任前端**。
- 规范化：波色按固定号码表推算；农历年按春节表推算（不用上游 `nyear`）；生肖优先上游、缺失按号码+农历年推算；期号补 3 位。
- `draw_history.special_*` 是生成列，导入时不要写。

### 5.2 预测 Excel 导入

- 页面 `/admin/predictions` 顶部 Tab 复用 `components/PlatformTypeTabs.tsx`（与「历史比例」一致）：重点关注平台 / 全部 / 9肖 / 8肖 / 7肖 / 6肖 / 4肖 / 2肖 / 波色 / 大小 / 单双 / 家野。接口 `group` 支持 `__focus__` / `__all__`，`type` 支持预测类型过滤；重点关注追加 `platform_info.plat_focus=1`，类型/全部使用全部 5 个来源 sheet。重点关注平台为 0 时，页面首次加载会自动落到「全部」。
- 编辑弹窗：**只允许修改「预测内容、备注」**；分类/平台/期号/类型/被杀/结果均只读展示，后端 PUT 也只更新 `prediction_content / killed_content / remark`。
- 栏目地址：优先取最近预测记录的 `url_display/url_target`，为空时回退 `platform_info.plat_url_display / plat_web_url`，占位行也能展示并点击跳转。
- Excel 导入仍按平台名 + 栏目名匹配，`source_sheet` 只做首选优先级；平台分类改到「*-自动采集」sheet 后靠名称回退匹配。9肖 sheet 会优先匹配 9肖 类型，避免同名跨分类歧义。

- 只认 5 个 sheet：`9肖-精选版 / 9肖-普通版01 / 9肖-普通版02 / 4肖6肖7肖 / 其它预测`。
- 表头以 `【` 开头；日期/期号列优先按表头文字识别。
- 解析失败/跳过明细在「导入失败」tab；重复明细在「跳过数据」tab；两处都应带日期、期号，便于定位。
- 导入接口会重新校验、匹配平台、重算被杀内容、算命中/未命中，并按预测记录唯一键 upsert。
- 「其它预测」里的 4肖/2肖是“杀”语义：特码不在预测集合才算命中。
- 页内操作权限（2026-12-10）：`admin.predictions.import`（Excel 导入）、`admin.predictions.edit`（新增/编辑/删除）、`admin.predictions.csv`（导出 CSV）、`admin.predictions.fillDefault`（补默认值）、`admin.predictions.recalc`（更新结果）、`admin.predictions.export`（导出 HTML）。写接口用 `requireApiAuthAll([页面, 操作])`；`/api/predictions/recalc` 还允许 `platform.monthly` / `config.platforms`（平台预测、平台信息共用）。

### 5.3 登录检查

- 页面：`/config/login-check`，菜单 code `config.loginCheck`；已移入「系统管理」分组并标记为 `menu_scope='system'`，非超管默认不可见。
- 会话有效期：右上角「会话 N 天」可调整绝对有效期（1-30 天），保存到 `conf_system_setting.session_ttl_days`；仅影响新登录，已登录会话保留原到期时间；空闲有效期固定 2 小时。
- UI：顶部按 15% / 65% / 20% 布局（左侧标题+说明，中间 5 个浅色等宽统计块+异常提示，右侧刷新/清空+刷新时间+删除说明；左右与中间用虚线分隔）；下方 5 个 Tab（安全概览 / 账号状态 / 登录日志 / 在线会话 / 操作审计），列表区限制高度并在内部滚动，表头吸顶；筛选统一用 30px 高的搜索框、下拉和分段控件，并提供重置按钮。
- 页内 Tab 权限：`config.loginCheck.overview / accounts / logs / sessions / audit`；页面和对应 Tab 都必须授权（`requireApiAuthAll`）。Tab 定义由 `lottery_09_整合版-手机端菜单-平台排序-登录检查扩展.sql` 补齐，已有页面授权的用户会回填 5 个 Tab。
- 安全概览：近 7 天成功/失败趋势、失败原因分布、失败 Top 账号/IP、同 IP 多账号、失败后成功（30 分钟内）、风险账号；支持自动刷新 15/30/60 秒。
- 登录日志：支持近 1 小时/24 小时/7 天/30 天快捷范围、筛选条件导出 CSV。
- 数据源：`conf_user_account` + `conf_user_login_log` + `conf_user_session` + `conf_user_action_log`。
- 口径：在线=未撤销且未过期；活跃=在线且 2h 内有活动；空闲=在线但 >2h 无活动；即将过期=24h 内到期。
- 清理：右上角「清空」调用 `POST /api/config/login-check/cleanup`，删除 90 天前的会话记录和登录日志；需要 `config.loginCheck` + `config.loginCheck.audit`，仅 `admin` / `super_admin` 可用，需二次确认，并写入操作审计。
- 处置：强制下线需要 `config.loginCheck` + `config.loginCheck.sessions`；解锁/清零失败需要 `config.loginCheck` + `config.loginCheck.accounts`；均二次确认并写 `conf_user_action_log`。普通用户不可操作。
- 展示：IP 用 `normalizeIp` 统一（`::1` / `::ffff:127.0.0.1` → `127.0.0.1`）；编码异常登录名统一显示「编码异常账号」；当前登录用户 + 同设备类型的会话不允许强制下线（手机端可被电脑端踢下线）。

- 预测录入编辑弹窗的「栏目地址」优先取平台信息当前 `plat_web_url` / `plat_url_display`，平台为空才回退预测记录快照；平台信息改地址后无需改历史记录即可在编辑弹窗看到新地址。

### 5.4 平台信息

- 页面：`/config/platforms`，菜单 code `config.platforms`。
- 「来源 sheet」用页内 Tab：「全部」+ 各 sheet；初始化默认选中 `9肖-精选版`，切换到「全部」后显示所有 sheet；不显示额外文案；搜索框为 30px 紧凑控件。
- 编辑弹窗使用左标签 + 右输入的表单布局（≤600px 上下排列），输入框 32px 高、文字黑色。
- 重点推荐「是否上车」表格新增「序号」列（`plat_sort_no`）；序号、风险等级、历史连中、历史连断支持点击三态排序（升序 → 降序 → 默认）。
- 平台改名同步规则见 4.3。
- 数据清洗 Tab · 数据维护「计算历史连势」：按 `prediction_record` 已结算记录（命中/未命中，按 `platform_id + draw_date + id` 升序）重算所有平台的历史最长连中/连断，写回 `plat_hist_max_hit`（`最高N连`）/`plat_hist_max_miss`（`最高N断`）；无结算记录的平台保持原值。接口 `POST /api/config/platforms/recalc`（权限 `config.platforms`，写 `PLAT_RECALC` 审计）。
- 数据清洗 Tab · 数据维护「重算历史命中」：按玩法重新判定所有已结算记录（`lib/hit.ts` 统一口径，规则见 5.8），先 dry-run 返回不一致条数，前端确认后再写库；同时处理「待开奖」且已有开奖数据的记录（此前会漏掉）。写库后自动调用历史连势重算。接口 `POST /api/config/platforms/recalc-hit`（body `{apply:false|true}`，写 `PLAT_RECALC_HIT` 审计）。2026-12-11 起支持 `{from,to,type,scope}` 范围筛选；行查询按范围，杀肖口径反推仍用全量历史。
- 列表「历史连中 / 历史连断」表头可点击三态排序（降序 → 升序 → 默认），服务端按文案数字全局排序（跨分页），空值始终置后：`GET /api/config/platforms?sort=histHit|histMiss&dir=asc|desc`。
- 页内 Tab 权限（2026-12-11）：`config.platforms.info`（平台信息，business，用户授权）、`config.platforms.parse`（解析方案，system）、`config.platforms.clean`（数据清洗，system）；页面只渲染已授权 Tab，接口统一 `requireApiAuthAll(['config.platforms', tabCode])`。平台详情/编辑接口 `[id]` 允许 `config.platforms.info` 或 `system.autofetch.sources.edit`（自动采集编辑数据源复用）。SQL `lottery_30-平台信息Tab权限.sql` 回填已有页面授权的 info Tab；系统 Tab 需在「系统授权」显式勾选，且用户仍需在「用户授权」拥有 `config.platforms` 页面。
- 操作列新增「查看历史预测内容」（History 图标），复用 `components/PredictionHistoryDialog.tsx`；列表列宽已按 100% 重排并给「更新时间 / 操作」留白（原先合计 106% 导致两列拥挤）。平台名称搜索沿用顶部搜索框，按当前类型 Tab 过滤。
- 数据清洗 Tab · 数据维护「数据清洗」：按 `predict_type + prediction_content` 重算 `prediction_record.killed_content`（大小/单双/家野/波色/各生肖玩法），先 dry-run 再确认写库；内容无法识别、预测类型与平台信息不一致的记录只统计不改。接口 `POST /api/config/platforms/clean`（`{apply:false|true}`，写 `PLAT_DATA_CLEAN` 审计，成功后失效 `signals:` 缓存）；同口径命令行 `scripts/clean_prediction_killed.mjs [--apply]`（写库前自动备份到 `backups/`）。2026-12-11 起同样支持 `{from,to,type,scope}` 范围筛选。
- 2026-12-11 数据清洗 Tab 改为左右布局：左侧「概览 / 数据维护 / 补录与结算 / 数据检测 / 占位清理 / 同名栏目冲突」，右侧内容区。概览调用 `GET /api/config/platforms/cleanup-summary`（60s 缓存）显示总数、占位、空值、已有开奖仍待开奖、未来日期、孤儿平台、重复组合、类型不一致、停用平台历史。
- 占位清理：`POST /api/config/platforms/placeholders` 分页查询 `不确定/不明确`（日期/类型/范围/关键字筛选）；`POST /api/config/platforms/placeholders/delete` 支持按 ids 或按筛选条件批量软删除（需 `config.platforms + admin.predictions + admin.predictions.edit`，body 必须 `confirm:true`，最多 10000 条/次）。数据检测、补录列表支持勾选后调用 `DELETE /api/admin/predictions?ids=...` 批量软删除；编辑弹窗增加单条删除。
- 占位值在页面统一显示「不计」；`数据清洗/重算命中/更新结果` 均跳过占位（见 5.5 占位口径说明）。

### 5.5 重点关注 / 数据雷达

- 页面：`/insights`，菜单 code `overview.insights`，页面权限 `overview.insights`，导出权限 `overview.insights.export`。
- 数据源：`draw_history` 特码 + `prediction_record` 已结算记录；只分析特码，不读取当天未结算记录。
- 遗漏分类：号码、生肖、波色、头数、尾数、五行、大小、单双；当前库内阈值：120 / 30 / 15 / 15 / 35 / 15 / 10 / 10 期（内置兜底 30 期），可在页面右上角「阈值设置」调整（需 `overview.insights.settings` action，默认超管/被显式授权者可见）。
- 号码 ↔ 波色 ↔ 生肖：`lib/lotteryMap.ts` 统一计算；生肖按最新一期 `draw_history.lunar_year` 倒推，`1/13/25/37/49` 属于当年生肖，所以当年生肖 5 个号码、其余生肖各 4 个；波色按固定号码表（红/蓝，其余绿）。页面右上角「号码对照」可查看 1-49 全表和按生肖分组。
- 号码行显示「生肖 · 波色」，生肖/头尾行显示对应号码球；API 返回 `lunarYear`、`mapZodiac`、`numberMap`（49 条号码/波色/生肖）。
- 遗漏口径：`当前遗漏` = 截至最新一期连续未开出的期数；`平均遗漏` 只统计两次出现之间的完整间隔（不含开头和当前段）；`最大遗漏` 含开头/间隔/当前段；`历史分位` = 历史遗漏段中不超过当前值的比例。
- 状态：达到阈值 = `hit`（强提醒/提醒），未达阈值但达到阈值 75%、当前/平均 ≥ 1.8 或历史分位 ≥ 90% = `watch`（关注中）；其余不进入默认列表，可点「显示全部值」查看。
- 平台连势：按 `platform_id` 聚合；当前连势要求最近一条结算记录日期 = 最新开奖日；`平均连中/连断` 排除当前未结束段；当前库内阈值 20 连中、4 连断（内置兜底 25/4）。
- 「不确定 / 不明确」是补录占位值，不是真实预测。命中率、平台排行、预测历史等真实预测统计排除占位；**连中把占位视为非命中（会中断连中）**，**连断忽略占位（不计数、也不中断，只看真实未命中）**。页面占位行结果显示「不计」。自动结算与「更新结果」也跳过占位，不再把它刷成未命中。历史库里旧的占位 `hit_result` 可能仍是未命中，但计算层已按上述口径处理；平台信息页的「历史连中/历史连断」需点一次「计算历史连势」刷新存储值。
- 页面右侧「回本测算」只做数学模拟：`单注 =（累计亏损 + 目标盈利）÷ 净赚倍数`；赔率口径可选含本金/不含本金；不同玩法赔率不同，不能直接套用同一赔率。
- 接口：`GET /api/insights`（页面权限）；`GET/PUT /api/insights/rules`（需 `overview.insights.settings`，PUT 事务批量更新）。
- 菜单属于 `business`；未手工配置过权限的普通用户会因「总览」分组默认可见而自动拥有，已手工保存过权限的账号（包括管理员）需要在「权限配置」中手动勾选 `overview.insights` 和导出 action。
- SQL：已并入 `lottery_12-数据雷达-全量整合.sql`（`conf_insight_rule` + 8 Tab + 导出/阈值设置 action）；已有页面授权用户会回填导出 action。

### 5.6 号码对照（配置管理）

- 页面：`/config/number-map`，菜单 code `config.numberMap`，权限 `config.numberMap`。
- 数据表：`conf_number_map`，主键 `(lunar_year, num)`；2020–2043 共 24 个农历年 × 49 个号码 = 1176 行。
- 数据来源：`1.3-逻辑整理记录/波色号码对照表.xlsx`；生成脚本 `scripts/gen_number_map_sql.mjs`；建表/落库已并入 `lottery_12-数据雷达-全量整合.sql`（段A），`lottery_13-系统版升级整合.sql` 再补 `wuxing` 列并按农历年反推。号码/图例/波色点统一用 `SOFT_HEX` 浅色系（与挑码工具一致）。
- 页面只读，支持切换农历年；展示 1–49 号码 → 波色 → 生肖全表、按生肖分组、按波色分组。
- 规则：1、13、25、37、49 属于当年生肖，因此当年生肖 5 码、其余 4 码；波色固定不变，生肖跨春节按农历年切换。
- 重点关注 `/api/insights` 优先通过 `lib/numberMapDb.ts` 读取本表；表不存在时回退到 `lib/lotteryMap.ts` 内置公式。

---

- 平台预测「全部」Tab 传 `all=1`：后端取消来源 sheet 过滤，跨全部来源展示平台栏目；日期统计（预测录入/生肖提取器）统一 `allSheets: true`，与自动采集手动采集的日期条数口径一致。
- 平台预测（按月）除 `draw_history` 的行外，会按 `prediction_record` 的日期/期号补「未开奖占位行」：今天及尚未开奖的预测也会展示，开奖列留空、结果列显示「待开奖」；见 `app/api/platform/monthly/route.ts`。

### 5.7 平台提取器

- 页面：`/system/entry-check`，菜单 code `system.entryCheck`，`menu_scope='system'`（仅超管/系统授权可见）。
- 用途：按预测类型从 17图库 栏目接口采集预测 → 预览与库内差异 → 确认写库；支持 9肖/8肖/7肖/6肖/4肖/2肖/波色/大小/单双/家野。
- 页内 Tab：`system.entryCheck.fetch`（采集录入）、`system.entryCheck.check`（差异检查）、`system.entryCheck.logs`（执行记录）。
- 操作权限：`system.entryCheck.execute`（预览采集）、`system.entryCheck.apply`（确认写库）、`system.entryCheck.force`（强制覆盖差异）、`system.entryCheck.export`（预留）。
- 类型配置表 `conf_entry_check_type`：`tag_id`（栏目接口 tags 参数）、`expect_count`（生肖类期望个数）、`parser`（zodiac/color/size/parity/jiaYe）。新增类型只需插一行并补 `tag_id`。
- 预览暂存表 `conf_entry_check_stage`：按 `batch_no` 存预览结果，2 小时过期；确认写库时服务端从暂存表读，不信任前端。
- 写库口径：新增/挂起直接写；与库内不同默认跳过，勾选后 `force` 覆盖；执行记录复用 `conf_fetch_task`（`trigger_type='entrycheck'`）。
- 采集预览完成后，栏目列表**默认只勾选库中不存在的新栏目**（`authorRow.isNew`）；已存在平台默认不勾选，仍可手动勾选。
- 页面样式与自动采集一致：紧凑页面头 + 胶囊 Tab，筛选控件 30px/12px，列表表头浅蓝、正文 12px。
- 接口：`POST /api/system/entry-check/preview`、`POST /api/system/entry-check/apply`、`GET /api/system/entry-check/diffs`、`GET /api/system/entry-check/logs`、`GET /api/system/entry-check/types`。
- SQL：`lottery_17-阈值设置与平台提取器.sql`（文件内部标题写旧号 lottery_23/24）。

---

### 5.8 自动采集（系统管理 → 自动采集）

- 页面：`/system/autofetch`，菜单 `system.autofetch`，`menu_scope='business'`，挂在「数据维护」`group.admin`。
- 页内 Tab / 操作权限（2026-12-10 细化；旧 `execute / retry / config` 已停用）：
  - Tab：`system.autofetch.monitor`（采集监控）、`system.autofetch.sources`（数据源）、`system.autofetch.run`（手动采集）、`system.autofetch.pending`（挂起区）、`system.autofetch.logs`（任务日志）。
  - 操作：`system.autofetch.monitor.run`（立即采集）、`system.autofetch.monitor.schedule`（定时调度设置）、`system.autofetch.sources.api`（单个数据源接口获取）、`system.autofetch.sources.test`（试采）、`system.autofetch.sources.edit`（编辑数据源）、`system.autofetch.sources.batchOn`（批量开启）、`system.autofetch.sources.batchOff`（批量关闭）、`system.autofetch.sources.tag`（全量打标）、`system.autofetch.sources.testBatch`（试采筛选结果）、`system.autofetch.pending.operate`（挂起区操作：结算落库/强制落库/清空）、`system.autofetch.logs.cleanup`（清理 90 天前历史）。
  - 手动采集 Tab 内的获取/保存/挂起/重试操作由 `system.autofetch.run` 控制，不再单独拆分。
- 数据源：直接读 `platform_info`；采集地址 = `plat_web_url`，按 URL 形态识别两类采集：
  - `forum_api`：论坛用户页 `https://站点/#/users/{userId}/forums/{postId}`，JSON 接口，一帖一期（17图库）。
  - `topic_html` / `article`：`/topic/{id}.html` 或 `/Article/ar_content/id/{id}.html`，正文在页面脚本内，一页多期。
  - `api_url` 字段已废弃，不再读写；`api_enabled/api_method/api_content_label/api_per_page` 为接口配置。
- 调度：参数存 `conf_system_setting`：`autofetch_enabled`（当前 0=停）、`autofetch_times`（默认 `22:40,12:30`）、`autofetch_strategy`（`auto` 等）。外部 cron 触发 `POST /api/system/autofetch/cron`（超管 Cookie 或密钥）。
- 流程：拉取最新一期 → 解析/规范化 → 比对库内（新增/差异/待修复）→ 按策略保存 → 结算 → 写 `conf_fetch_task/conf_fetch_log`；待确认内容进 `conf_fetch_pending`，确认后写 `prediction_record`。
- 代码：`lib/fetch/sources.ts`（读 platform_info）、`scheduler.ts`（调度/设置）、`task.ts`（拉取与保存）、`ingest.ts`、`parser.ts`、`forumApi.ts`、`topicApi.ts`、`categoryEntry.ts`；页面 `app/system/autofetch/{page,MonitorTab,PendingTab}.tsx`。
- 接口：`/api/system/autofetch/{cron,fetch,fetch-log,pending,hold,save,monitor,sources,tasks,test,...}`，GET 用页面/Tab 权限，写操作另加 action 权限。
- 手动采集：获取近10天/月/日改为**逐栏目串行拉取**（前端每栏目调一次 `/fetch`，`log:false`），边拉边追加结果并显示进度条；整批结束调 `POST /api/system/autofetch/fetch-log` 写一条拉取任务（失败栏目也会生成 `partial/failed` 任务）。获取按钮后新增「仅补未获取」开关：开启后先调 `GET /api/system/autofetch/coverage` 查该区间已有预测数据的平台并跳过，只拉没有数据的平台。
- 左侧日期目录 `/api/system/autofetch/daynav` 用 `allSheets: true` 统计**全部来源 sheet**，与右侧列表条数一致（不再只统计 5 个 Excel sheet）。
- 右侧列表上方有单行统计块（≤30px）：按预测类型计数 + 「未录入」启用栏目数。
- 拉取区间包含今天/未来时（获取当天、近10天、当月），开奖库还没有该期日期的行会保留为「挂起」，不再被日期范围过滤掉；历史区间仍只保留已能对上开奖日期的行。试采能看到的内容，手动采集当天也能看到。
- 左侧日期目录宽度 210px，日期文字强制单行；条数三位数时不换行。
- 任务日志：支持按状态筛选（成功/部分成功/失败/进行中），表格新增「失败」列；任务明细弹窗表格 `stickyHeader` + 内部滚动，滚动时表头固定。
- 手动采集进度条支持「终止」：中断当前栏目请求并停止后续栏目，已解析行保留、不回滚；终止也会写一条 `（已终止）` 任务日志。
- 手动采集切换左侧日期：若还剩未处理（`dbStatus != 'same'`）的行，二次确认后调 `POST /api/system/autofetch/hold` 批量写入 `conf_fetch_pending`（不写 `prediction_record`），再清空结果并重新加载所选日期已入库数据；再次点击当前日期可强制刷新已入库列表。
- 手动采集「未开奖也入库」：开启后无开奖日期的行按「最新开奖日期 + 期号差」推算 `draw_date`，**仅当推算日期 ≤ 今天**才直接写 `prediction_record`（待开奖），`import_batch='estimated:<taskNo>'`；未来期继续进挂起区。开奖数据到达后 `settlePendingRecords` 先按 year+issue 校正真实日期并清标记，再结算命中。默认关闭。
- 手动更新结果：「预测数据（录入）」按当前日期、「平台预测」按当前月份提供「更新结果」按钮，调用 `POST /api/predictions/recalc`（body `{date}` 或 `{month}`），按开奖数据重算该范围 `hit_result`（含待开奖 → 命中/未命中），写 `PRED_RECALC` 审计并失效信号缓存。
- 结算口径（`lib/fetch/ingest.ts` 的 `deriveHit`）：9/8/7/6/4肖 = 特肖在内容内；2肖/杀2肖/杀4肖 = 特肖不在内容内；波色按特色、大小按特码 01-24、单双按奇偶、家野按家禽/野兽、五行按特码五行；未知类型保持「待开奖」。部分平台把「杀 N 肖」登记成普通 N肖（如 独家·精杀四肖），结算时用该平台已结算历史反推（命中主要发生在特肖不在内容里 → 杀肖口径），样本不足按跟随处理。不要再用「特肖 INSTR 内容」统一结算非生肖玩法。
- 开奖导入（`POST /api/admin/draws/import`）写库成功后会自动调用 `settlePendingRecords()`，避免「开奖结果已入库、预测仍显示待开奖」；补跑脚本 `scripts/settle_pending_predictions.mjs`（默认 dry-run，`--apply` 写库并备份）。
- 挂起区 Tab 与「预测数据（录入）」一致：`PlatformTypeTabs`（重点关注平台 / 全部 / 9肖/8肖/7肖/6肖/4肖/2肖/波色/大小/单双/家野），接口 `/pending?group=__focus__|__all__|类型` 过滤；清空全部/清空非当天仍保留。
- 采集保存并发锁：`saveReviewed` 使用**同一专用连接**执行 `GET_LOCK('autofetch_save_v2')` / `RELEASE_LOCK`；不要用 `pool.query` 分开取放，否则锁会留在池中连接上，后续保存一直报「已有保存操作在执行中」。平台提取器的 `entrycheck_v2` 同理。
- 挂起区支持「清空」：`POST /api/system/autofetch/pending/clear`（body 可带 `sheet` 只清当前来源）只删 `flushed_at IS NULL` 的挂起记录，写 `AUTOFETCH_PENDING_CLEAR` 审计；不影响已转正历史、任务日志和 `prediction_record`。
- 采集监控：移除「最近失败任务」；「平台采集状态」顶部展示今日按预测类型统计（`conf_fetch_log` 按栏目取当天最大解析数后汇总）与未录入栏目数；表格支持按平台/栏目搜索、类型、来源 sheet、今日已采/未采筛选。「立即采集」支持「仅补未获取」：跳过 `api_last_fetch_at` 为今天的栏目。立即采集改为逐栏目串行：每栏目 `/fetch`（`maxDraws:1`）后立即 `/save`（`log:false, settle:false`）入库，进度条实时更新；全部完成后统一 `/flush` 结算并调 `/fetch-log` 写一条汇总任务。

### 5.9 重点关注 · 系统版（`/system/insights`）

> 历史称「8 个 Tab」指最初的 overview/omission/streak/consensus/turning/compound/calendar/backtest。当前页面的「总览」已停用，并已并入预测决策，实际是 **5 个一级分类 + 14 个视图**；分类只是前端视觉分组，每个视图仍单独授权。

| 分类 | 视图 | 权限码 | 计算模块 / 口径 |
|---|---|---|---|
| 信号总表 | 信号总表 | `system.insights.signals` | `signalsTable.ts` 把遗漏/连势/共识/拐点/复合/明灯/重肖重号汇总拍平成号码口径行；「方案篮」不是独立 Tab，勾选行后在回本测算卡片合成覆盖号码。勾选/测算权限：`system.insights.signals` 或 `system.decision.basket` 任一即可（2026-12-06 起，避免只授信号总表时勾选框不显示）。列顺序：…阈值·达阈 → 达阈进度 → 建议 → 覆盖生肖/号码 → 成本/命中净收益 → 操作/平台地址；新增「最大遗漏」列（遗漏/复合/重肖重号/位置有值）。拐点当前值/阈值单位显示为 `%` |
| 开奖侧 | 遗漏信号 | `system.insights.omission` | `buildOmissionSignals`（8 类：号码/生肖/波色/头/尾/五行/大小/单双；只统计特码） |
| 开奖侧 | 复合遗漏 | `system.insights.compound` | `buildCompound`：生肖×波色/大小/单双，限定最新农历年，结构上不可能的组跳过 |
| 开奖侧 | 重肖重号 | `system.decision.pattern` | `pattern.ts`：重号/邻号/连号、重肖重号遗漏与汇总（原「号码形态」里的重号邻号连号迁到这里）。汇总支持 特码/特肖/特波/五行/单双/大小/家野/号头/号尾 9 类；对应阈值 `pattern.summaryParity/Size/JiaYe/Head/Tail`（默认 8/8/10/40/20） |
| 开奖侧 | 日历效应 | `system.insights.calendar` | `buildCalendar`：每月最后 3 个开奖日的生肖/波色开出率、星期×波色效应、平码 1-6 位属性遗漏 |
| 开奖侧 | 号码对 | `system.decision.cooccur` | `cooccur.ts`：49 选 7 的号码对同现，期望 `n×42/(49×48)`，卡方残差>2 视为偏离（观察工具） |
| 开奖侧 | 特码统计 | `system.insights.calendar` | 独立组件 `components/focus/SpecialStatsPanel.tsx`，复制重点推荐「特码统计」布局：关键数据一览、本月特码、连肖进度、特码各属性遗漏热度；直接请求 `/api/platform/focus?tab=stats&date=...`（stats 允许 `platform.focus.stats` 或 `system.insights.calendar`），不再用 iframe |
| 预测侧 | 平台连势 | `system.insights.streak` | `buildStreakSignals`：按 `platform_id` 连中/连断；当前连势要求最近记录日=最新开奖日 |
| 预测侧 | 生肖共识 | `system.insights.consensus` | `buildConsensus`：仅 9肖、每渠道每日至多一条；被荐占比=推荐该肖渠道数/当日渠道数；保留极热/极冷与回测统计，已下线派系分歧 |
| 预测侧 | 平台拐点 | `system.insights.turning` | `buildTurning`：长期胜率 vs 近 10/20/30 期；偏离=近10期−长期（百分点），样本<30 不评估 |
| 预测侧 | 平台评测 | `system.decision.contrarian` / `system.decision.kill` | `contrarian.ts`：相对本类型经验基线，Wilson 上界低于基线=显著明灯；`kill.ts`：2肖/4肖命中率按平台聚合 |
| 信号侧 | 信号日报 | `system.decision.daily` | `daily.ts`：对最新一期与上一开奖日各生成 SignalRow，按 key 对齐输出新增/消失/升级/降级 |
| 信号侧 | 策略回测 | `system.insights.backtest` | `backtest.ts`：连中打反、连断跟随、大热必死、盲点爆冷、复合遗漏追击；特肖赔率固定 1:9.5，期望值仅供横向比较 |
| 工具侧 | 自选收藏 | `system.decision.favorite` | `conf_user_favorite` 用户收藏 |
| 工具侧 | 数据健康 | `system.decision.health` | 最新开奖/最新预测日期、缺预测的开奖日、平台落后天数 |
| 工具侧 | 成本测算 | `system.decision.cost` | `components/decision/CostCalcPanel.tsx`：信号总表/收藏方案加入覆盖号码，按「码数 × 单注」计算成本与命中盈亏；支持加入时间筛选、管理员看全部/本人、单条删除、清理 30 天前历史、手动新增、导出 CSV；表 `conf_bet_calc_row` |

**列表「达阈进度」**（2026-12-02）：统一组件 `components/insights/GaugeBar.tsx`，参照重点推荐·连肖的刻度条压缩成表格列。已接入：
- 信号总表（按 `ratio` 达阈% + 100% 阈值线）
- 遗漏信号、复合遗漏、日历效应·位置遗漏（当前遗漏 / 阈值，红线阈值、橙虚线平均）
- 平台连势（当前连势 / 连中或连断阈值，红线阈值、橙虚线历史平均段长）
- 生肖共识（被荐占比，红虚线极热、蓝虚线极冷）
- 平台拐点（|偏离| / 阈值）
- 重肖重号（未出现期数 / 提醒阈值；汇总行用汇总阈值）
不支持同款：号码对（无阈值，看同现残差）、平台评测/策略回测（对照基线而非阈值）、信号日报（差异列表）、自选收藏/数据健康（无数值阈值）。

**平台地址列**（2026-12-02）：`lib/platformUrls.ts` 统一取 `platform_info.plat_web_url`（空时回退 `plat_url_display`）；`components/PlatformUrlLink.tsx` 固定 200px、右对齐、只显示 URL 尾部、hover 看完整地址、支持点击跳转。已接入：平台连势（栏目后）、平台拐点（平台·栏目后）、平台评测·反向明灯（平台·栏目后）、信号总表（操作后，仅平台栏目类信号有值）。信号总表「操作」列表头补文案，对象列右侧加 2px 黑色分隔线。

**信号总表 · 栏目历史预测**（2026-12-07）：连势/拐点/明灯的平台栏目对象名可点击，打开 `components/PredictionHistoryDialog.tsx`：左侧月份目录（复用预测数据录入 `side-nav/pe-day` 时间轴样式，新→旧），右侧该月预测明细（旧→新），列 = 序号 / 时间 / 期号 / 开奖结果（特码号码-生肖-五行-波色，号码球复用挑码工具精准号码样式：号码 + 生肖·五行，按波色浅底，不再附波色文字）/ 预测内容 / 结果 / 被杀 / 最大连中 / 最大连断（截至该期的历史累计，待开奖不参与连势）/ 操作；结果列截图配色黑字（命中 `#b7df8a` / 未命中 `#ffb2b2` / 待开奖 `#ffe9a8`），未命中时预测内容加灰底 `#d9d9d9`。数据接口 `GET /api/predictions/history?platformId&channel&month`，权限 `system.insights.signals` / `config.platforms` / `admin.predictions` 任一即可；`SignalRow` 新增 `platformId/platformName/channelName`。2026-12-11：占位行新增「录入」操作，小弹窗左右布局展示 URL 地址（当前平台实际地址，可点击跳转）、平台名称、栏目名称、期数（均只读），仅预测内容可输入；保存接口 `POST /api/admin/predictions/quick-entry`（需 `admin.predictions + admin.predictions.edit`），保存后重算被杀内容与命中结果，并失效信号/排行/概览缓存。平台名称/期数/URL 不允许在快捷弹窗修改，避免唯一键和开奖日期错位。
- 拐点行的「类型」标签取平台最近一条已结算预测的 `predict_type`；`allPreds` 必须同时映射 `pt/type`，否则 `buildTurning` 回退 9肖（2026-12-07 修复）。
- 成本测算（2026-12-10）：信号总表在「级别」前显示「测算」列，收藏方案在「序号」后显示「测算」列；可见性只由 Tab 权限 `system.decision.cost` 控制，状态按当前登录用户隔离（管理员在成本测算 Tab 可切「仅看本人/全部」，来源页仍只显示本人状态）。加入即落库（`conf_bet_calc_row`），再点取消；清理 30 天前历史按 `created_at`，普通用户仅本人、管理员/超管全部。

**信号总表成本/收益口径**（2026-12-01 修复）：- 成本 = 覆盖号码数 N × 单注 U。
- 命中时只有 1 注中奖，其余 N−1 注全输：命中净收益 = U × 赔率 − N×U（含本金）或 U ×（赔率+1）− N×U（不含本金）。
- 命中概率 = N ÷ 49（特码均匀假设）。
- 回本单注 = 历史亏损 ÷（赔率 − N）或 ÷（赔率+1 − N）；分母 ≤0 表示数学上无法回本。
- 顶部「含本金」开关同时作用于表格行与回本测算；N=0 时所有金额显示 `—`。

**阈值三层加载**（`lib/insights/sysRules.ts`）：
1. `conf_user_insight_rule`（`user_id + scope='system'`）按人覆盖——读取链路已生效，管理 UI 预留；
2. `conf_insight_rule_sys` 系统域默认规则（与业务 `conf_insight_rule` 完全独立）；
3. `DEFAULT_INSIGHT_RULES` 兜底（系统表为空/未建时）。

**灵敏度与分级**：
- 一期的遗漏/连势沿用 `SENSITIVITY_PRESETS`：阈值本身是提醒临界点，灵敏度只决定 watch 起点和 high 门槛；标准档=关注 75% 阈值、提醒 100%、强提醒 110% 阈值。
- 二期模块（共识/拐点/复合/日历/回测等）用 `levelAbove/levelBelow + GradeBounds`：默认严格 90/130、标准 75/110、敏锐 50/100（相对阈值 %）；边界存 `sys_insight_grade_bounds`，业务版存 `insight_grade_bounds`。
- 共识 watch 用 ±5 百分点绝对间距，因为 9肖基线约 75%，按比例缩放会把基线扫进极热/极冷。

**2026-12-02 当前生效阈值（已恢复代码内置默认）**：

| 分组 | 规则 | 值 |
|---|---|---|
| omission | 号码/生肖/波色/头数/尾数/五行/大小/单双 | 30 期（全部） |
| streak | 全局兜底连中 / 连断 | 25 / 4 |
| streak.type | 9肖 15/3 · 8肖 18/4 · 7肖 20/5 · 6肖 22/6 · 4肖 25/8 · 大小 9/6 · 单双 9/6 · 波色 10/6 · 家野 8/6 | 按类型生效 |
| consensus | 极热 / 极冷 | 88% / 60% |
| turning | 胜率火热 / 断崖 | 20 / 20 百分点 |
| compound | 二元组合 | 30 期 |
| calendar | 位置遗漏 | 15 期 |
| backtest | 倍数熔断（占本金） | 20% |
| contrarian | 明灯样本门槛 / 信号总表只收真明灯 | 30 条 / 开 |
| pattern（KV 逐键 `sys_pattern_rule.<key>`） | 单个重肖/重号、汇总重肖/重号/重波/重行 | 300/999、40/150/10/15 期 |
| 灵敏度 / 档位边界 | 标准档 · 严格 90/130 · 标准 75/110 · 敏锐 50/100 | — |

> 「恢复默认配置」读取 `GET /api/system/insights/rules` 的 `defaults`：优先取 `conf_insight_default` 快照，表为空/未建时回退代码内置默认（`DEFAULT_INSIGHT_RULES + EXTRA_SYS_RULES + STREAK_TYPE_RULES + DEFAULT_GRADE_BOUNDS`）。阈值设置弹窗的 **「存为默认值」** 按钮把当前草稿写入快照（`PUT /api/system/insights/rules/defaults`），不影响当前生效阈值；之后再点「恢复默认配置」即回到这套自定义默认。两个按钮都只改草稿，需「保存并重算」才落库生效。

> ⚠️ **已知/已修复（2026-12-02）**：
> 1. 已修复：阈值设置保存曾因 `sys_pattern_rules` 合并 JSON 325 字符 > `setting_value varchar(255)` 而整笔回滚，表现为“保存不生效 + 弹窗不关”。现改为逐键 `sys_pattern_rule.<key>` 存储，旧合并 JSON 仅作兼容读取；`contrarian.minN` 改为以 `conf_insight_rule_sys` 为准并同步 KV。
> 2. 仍存在：阈值设置弹窗的 `RULE_GROUP_ORDER` 未包含 `calendar`，所以 `calendar.position`（日历效应·位置遗漏，库内 15 期）不会出现在设置卡片里；要改只能走接口/库。补 UI 时把 calendar 加进分组顺序和 `RULE_GROUP_META` 即可。
> 3. 派系分歧 `consensus.divergence` 已从系统版/业务版计算与阈值读取中下线；库内历史行保留但被过滤，不再展示/参与计算。
> 4. 已修复（2026-12-10）：`buildStreakSignals` 曾用 `streak.type.${predict_type}`（如 `streak.type.9肖`）查规则，而规则键是 `streak.type.9x/size/parity/color/jiaye`，导致按类型阈值一直未生效、全部回退全局 20/4。现统一经 `STREAK_TYPE_KEYS` 映射，并补了大小/单双/波色/家野阈值。

### 5.10 平台优劣、平台标签与菜单结构

- **平台优劣** `/platform/quality`：菜单 `platform.quality`（业务），按预测类型/平台聚合命中率，带 Wilson 置信区间与样本徽章；默认按 `plat_sort_no`，支持「重点关注平台」`plat_focus=1` 过滤。
- **重点关注平台标签**：`platform_info.plat_focus` 由平台信息页维护，`lottery_18` 落库；平台信息、生肖提取器、平台优劣、平台预测、历史比例、重点推荐「是否上车」均可按它过滤。平台预测的「重点关注平台」Tab 不受来源 sheet 限制（`focus=1` 时跨全部 sheet），与预测数据录入的重点平台口径一致。
- **菜单结构**：权限配置第 4 个 Tab（仅超管），把 `item` 移到其它 `group`；只改 `parent_code/sort_order`，授权按 code 不变；跨 business/system 移动只改展示归属，不改变授权体系（`POST /api/config/menus/move`，写 `MENU_MOVE` 审计）。同一 Tab 支持调整一级目录与二级页面顺序（↑↓ + 保存，`POST /api/config/menus/reorder`，批量写 `sort_order`，写 `MENU_SORT` 审计）。
- **菜单名称**：权限配置第 5 个 Tab（仅超管），修改 `conf_menu.title`，只影响侧边栏/权限树显示名称；不碰 code、路径、层级、业务/系统归属与授权。`PUT /api/config/menus/title`，写 `MENU_RENAME` 审计并失效菜单树缓存。
- **权限配置页 Tab**：用户授权 / 系统菜单 / 系统授权 / 菜单结构 / 菜单名称。注意：用户授权页顶部说明文案仍写着「管理员默认不含配置管理」，与 `lib/auth/menus.ts` 当前实现（管理员默认所有 business 页面，含配置管理）不一致；以代码和「系统菜单」Tab 的权限规则速查为准。

### 5.11 挑码工具（数据维护）

- 页面：`/admin/picker`，菜单 `admin.picker`（business，只写 `conf_menu`，不默认授权）。条件模型见 `lib/picker.ts`：同一分类内多选 = OR、跨分类 = AND、复合 = 生肖 AND 波色（多条之间 OR）；`01-24` 小、`25-49` 大。
- 顶部四个 Tab：「挑码工具」= 条件按键 + 精准号码 + 备选号码；「收藏方案」= 上区块同时展示合并后的精准/备选号码球（并集/交集，可分别复制），下区块为方案表格列表（分页、当前页全选、跨页勾选、批量删除、单条载入/删除）；「号码整理」= 粘贴解析去重与覆盖分析；「成本测算」= 信号/收藏方案加入后的成本与盈亏测算（`components/decision/CostCalcPanel.tsx`，表 `conf_bet_calc_row`）。
- 页内权限（2026-12-10）：Tab `admin.picker.pick / admin.picker.schemes / admin.picker.organize / admin.picker.cost`；操作 `admin.picker.compare`（比对方案，在收藏方案 Tab 使用）。收藏方案接口需页面 `admin.picker` + Tab `admin.picker.schemes`；成本测算接口需 `admin.picker.cost`，信号加入另需 `system.insights.signals`。权限配置页在 `admin.picker.cost` 后显示「联动信号/方案测算列」标签。
- 第三个 Tab「号码整理」：粘贴多个方案的号码，宽松解析 1–49（`lib/picker.ts` 的 `parseNumberText`，支持分隔符/连续两位数字，忽略日期年份与越界），去重排序后可复制；用 `coverageOf` 展示生肖/波色/五行覆盖（当前农历年），支持带入当前精准/备选号码。
- 复制号码统一走 `lib/clipboard.ts`（Clipboard API + `textarea/execCommand` 回退），适配内网 IP / 非 HTTPS。
- 条件区 7 个分类（生肖/波色/大小/单双/五行/头数/尾数）标题右侧有「反选」：当前分类取反，未选时等于全选；复合条件不提供反选。
- 「收藏方案」：保存当前条件时同时写入精准号码与备选号码（`numbers_text/number_count`、`any_numbers_text/any_count`，按登录用户隔离，最多返回 500 条）；保存时服务端按条件重算号码，不信任前端结果。
- 成本测算（Tab `admin.picker.cost`）：信号总表「级别」前、收藏方案「序号」后的「测算」列用于加入/移出（立即落库 `conf_bet_calc_row`，按用户隔离）；成本测算 Tab 支持按加入时间筛选、管理员切「仅看本人/全部」、单条删除、清理 30 天前历史（普通本人/管理员全部，按 `created_at`）、手动新增、导出 CSV。
- 接口：`GET/POST /api/admin/picker/schemes`、`DELETE /api/admin/picker/schemes/{id}`、`POST /api/admin/picker/schemes/bulk`（均需 `admin.picker`）。
- SQL：`lottery_23-挑码方案收藏.sql`（建表）、`lottery_24-挑码方案补充备选号码.sql`（补 `any_numbers_text/any_count`）、`lottery_26-权限细化-挑码工具与自动采集.sql`（页内 Tab/操作权限，见 5.8）、`lottery_28-成本测算.sql`（建表 + 原系统 Tab）、`lottery_29-成本测算迁移到挑码工具.sql`（迁到 `admin.picker.cost`）。

## 6. 新增页面/接口的标准步骤

### 6.1 新增一个菜单页面

1. 定 menu code（如 `config.xxx`）、parent、path、sort、mobile_visible。
2. 写幂等菜单 SQL（只 `conf_menu`，不默认授权）。
3. 新建 `app/.../page.tsx`。
4. 新建 `app/api/.../route.ts`，加 `requireApiAuth(['config.xxx'])`。
5. 用 `node scripts/apply_sql_file.mjs ...` 应用 SQL。
6. 验证菜单行、`npx tsc --noEmit`。
7. 不需要改权限配置页：它从 `conf_menu` 动态读取。
8. 如果页面有**页内 Tab**：
   - 在 `conf_menu` 增加 `menu_type='tab'` 行，`parent_code` 指向页面 code，`path=NULL`。
   - 权限配置页会自动显示「页内 Tab」复选框；勾选页面默认勾全部 Tab。
   - 页面接口用 `requireApiAuthAll([pageCode, tabCode])` 双重校验，不能只用 `requireApiAuth`。
   - 前端从 `AuthProvider.permissions` 过滤 Tab，并只请求当前有权限的 Tab 数据。
9. 如果页面有**页内写操作**（如 Excel 导入、新增/编辑/删除）：
   - 在 `conf_menu` 增加 `menu_type='action'` 行，`parent_code` 指向页面 code，`path=NULL`。
   - 可以按功能拆多个 action（如 `admin.predictions.import`、`admin.predictions.edit`）。
   - 权限配置页会自动显示「操作权限」复选框；勾选页面默认勾全部操作权限。
   - 每个写接口用 `requireApiAuthAll([pageCode, actionCode])`；GET 接口仍只需页面权限。
   - 前端从 `AuthProvider.permissions` 分别判断，隐藏对应按钮、操作列等入口。

### 6.2 新增一个写接口

1. 鉴权 + 输入白名单/长度校验。
2. 写库用 `pool/conn.query`，多表用事务。
3. 不返回敏感字段。
4. 涉及历史/共享数据时写审计表。
5. 用事务 + `ROLLBACK` 的验证脚本测试，不要直接改库。

### 6.3 新增 SQL 迁移

1. 文件名：`lottery_XX-描述.sql`（放在上级目录 `../mysql-aoMen6HeCai/2.1-DB-Init数据库SQL/` **根目录**；XX 接着现有编号；当前最新为 `lottery_30-平台信息Tab权限.sql`，新增迁移从 31 开始；执行/归档移动由用户手动处理。注意 08 历史上是预测唯一键脚本，已被 07 整合，不要复用；文件内部标题可能写旧编号，以文件名和目录实际顺序为准）。
2. 开头 `SET NAMES utf8mb4; USE lottery;`。
3. 幂等：`IF NOT EXISTS`、`ON DUPLICATE KEY UPDATE`、`information_schema` 检查索引/字段。
4. 应用：`node scripts/apply_sql_file.mjs <文件名>`（文件在根目录）；归档目录里的老文件如需执行，参数用 `（人工处理）已执行的SQL/<文件名>`。
5. 验证：菜单/表/索引/数据。

---

## 7. 前端约定

- 复用小工具与样式：`useApi`、`TablePager`、`Snackbar`、`Dialog`；CSS 类 `dash-page`、`dash-card`、`pill-row`、`pill`、`pf-flabel`、`k-chip`。
- 手机断点统一 **900px**（`useIsMobile` / CSS media）。宽表必须放进 `overflow:auto` 容器；固定高度卡片在手机上改为 `height:auto`；不要默认固定宽表左侧列，否则会占满手机视口。
- 新增/修改页面至少用 **390px** 宽度检查：筛选栏可换行、表格可横向滑动、弹窗不超出视口、长列表不要把页面撑宽。
- 列表筛选/分页优先服务端；`page` 从 0 开始，接口从 1 开始（`page + 1`）。
- 配置管理页面一般桌面端使用（`mobile_visible=0`）。
- 复杂页面加信息 icon：hover 概要 + 点击完整说明（参考登录检查页）。
- **HTML 导出**：`components/ExportHtmlButton.tsx`，只在业务页面路径显示；导出当前页面筛选条件下已加载的内容，展开横竖滚动容器、隐藏筛选/操作控件，不做截图。导出按钮受 `<pageCode>.export` action 权限控制，可在权限配置的页面「操作权限」中勾选/取消。大数据页面先缩小日期/年份/期数范围，表格行数超过 3000 时禁止导出。
- 空值统一显示 `—`；时间显示到分钟或秒按场景选择。

---

## 8. 部署与安全

- 环境变量：`DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME`，只在 `.env.local`，**不要提交/打印**。
- 已有库升级（按文件名实际顺序，2026-12-10 最新）：`lottery_08_菜单权限升级-登录日志-平台信息-重点推荐.sql` → `lottery_09_整合版-手机端菜单-平台排序-登录检查扩展.sql` → `lottery_10-菜单敏感级别与系统管理分组.sql` → `lottery_11-登录会话有效期设置.sql` → `lottery_12-数据雷达-全量整合.sql` → `lottery_13-系统版升级整合.sql` → `lottery_14-预测决策-全量整合.sql` → `lottery_15-操作审计扩展.sql` → `lottery_16-自动采集与数据清洗-全量整合.sql` → `lottery_17-阈值设置与平台提取器.sql` → `lottery_18-重点关注平台标签.sql` → `lottery_19-prediction_record性能索引.sql` → `lottery_21-系统版阈值默认值-整合版.sql`（含原 20 建表 + 21 默认快照）→ `lottery_26-权限细化-挑码工具与自动采集.sql`（22~25 已归档：自动采集索引 / 挑码菜单 / 挑码方案 / 系统自检）→ `lottery_27-预测数据录入-操作权限.sql`。（新 12~26 都是整合版/增量版，按顺序执行即可；不要再执行归档目录里的旧 09 / 10 / 17，以及已并入 `lottery_08` 的原 11~15 文件。）执行前备份 `conf_menu / conf_user_menu / conf_user_menu_log / conf_user_system_menu / conf_user_session / conf_insight_rule / conf_insight_rule_sys / conf_number_map / platform_info`。
- 手机端权限与电脑端一致，直接由 `conf_user_menu` 授权控制；`lottery_09` 包含可选的 mobile_visible 统一、平台排序号更新、登录检查审计表和 5 个页内 Tab 权限。
- `lottery_10` 增加 `conf_menu.menu_scope`、创建 `group.system`「系统管理」并把 `config.loginCheck` 移入；管理员默认看不到系统敏感菜单。
- `lottery_11` 新建 `conf_system_setting` 并写入默认 `session_ttl_days=7`；登录检查右上角可调整，仅影响新登录。
- `lottery_12-数据雷达-全量整合`：整合权限规则修正/系统授权、数据雷达一期（遗漏+连势）、号码对照、平台栏目 URL 补录；新增信号灵敏度档位、`conf_insight_rule` 18 条规则、8 个 Tab 与阈值设置权限。
- `lottery_13-系统版升级整合`：`conf_number_map` 加 `wuxing`；新建 `conf_insight_rule_sys`、`conf_user_insight_rule` 与系统域 KV；新增 `/system/insights` 菜单、信号总表 Tab；停用系统版总览 Tab。
- `lottery_14-预测决策-全量整合`：日历效应复活与系统版导出 action；新建 `conf_user_favorite`；预测决策 8 Tab 并入 `system.insights`（权限码仍 `system.decision.*`）；停用独立 `system.decision` 页并回填已有授权。
- `lottery_15-操作审计扩展`：`conf_user_action_log` 加 `module` 列并回填；预测/开奖/用户/权限/平台增删改写审计。
- `lottery_16-自动采集与数据清洗-全量整合`：建 `conf_fetch_task/log/pending`、`platform_info` 接口字段、`fetch_tag`、自动采集菜单与调度设置；按栏目名同步线上平台数据、停用孤儿权限行。
- `lottery_17-阈值设置与平台提取器`：`conf_insight_rule_sys.rule_group` 扩展 `contrarian`；平台提取器菜单 + `conf_entry_check_source/type/stage`；`conf_fetch_task.trigger_type` 增加 `entrycheck`。
- `lottery_18-重点关注平台标签`：`platform_info.plat_focus` + 索引，用于各页面「重点关注平台」过滤。
- `lottery_19-prediction_record性能索引`：为 `prediction_record` 加 3 个覆盖索引 + `idx_hit_agg` 并 `ANALYZE TABLE`，配合接口侧 GROUP BY/缓存。
- `lottery_21-系统版阈值默认值-整合版`：替代原 20+21；新建单行表 `conf_insight_default`（`payload_json LONGTEXT` + `updated_by/updated_at`）并写入默认值快照。只改「恢复默认配置」用的默认值，不改变当前生效阈值；执行后在页面点「恢复默认配置 → 保存并重算」才会生效。表为空/未执行时回退代码内置默认值。
- `lottery_22-自动采集日期统计性能索引`：为 `prediction_record` 新增 `idx_alive_date_platform (deleted_at, draw_date, platform_id)` 与 `idx_alive_date_issue (deleted_at, draw_date, issue_number)` + `ANALYZE`。配合 `daynav.ts` 去掉 `platform_info` JOIN（改为按日期减去停用平台计数），自动采集日期导航三聚合从热缓存 ~1.25s 降到 ~0.17s。
- `lottery_23-挑码工具菜单`：只写 `conf_menu` 一行 `admin.picker`（数据维护，business，`/admin/picker`，排序 35），不默认授权，需在权限配置手工勾选。
- 只改代码、不改数据库/依赖：见部署手册「六 → 8. 只改代码的快速升级」，只上传改动文件，跳过 SQL 和 `npm ci`，但仍需重新构建。
- 打包：上级目录 `scripts/01-pack-release打包工具.bat` + `01-pack-release.ps1`，产物到 `2.3-项目-发版包`。
- npm 源：npmmirror；不要引用网易内网源。
- 构建前确认 swap：`free -m` / `swapon --show`；`Swap` 必须 > 0（1.7G 机器加 2G swap，否则 WASM 构建会被 OOM SIGKILL）。
- 构建：`NODE_OPTIONS=--max-old-space-size=1000 npx next build --webpack`。
- 服务器：CentOS 8 / glibc 2.28；Node 20；pm2 进程 `aomen`。
- **不要自动启动/重启服务**；构建、启动、部署由用户手动执行。
- 不要删除旧产物/旧 SQL；重新生成时用 `-vN` 副本。
- 登录/写接口注意同源、防重放、角色等级；不要信任前端传来的权限或数据。

---

## 9. 已知坑（高频）

### 9.1 Next dev 整页刷新循环 / HMR 连接失败（已发生过一次，重点）

**症状**

- 重启 `next dev` 后，浏览器页面大约每秒刷新一次。
- `.next/dev/logs/next-development.log` 每秒出现 `Download the React DevTools...` 和 `✓ Compiled in Xms`。
- 浏览器控制台反复报：
  `WebSocket connection to 'ws://<host>:3000/_next/hmr?id=...' failed: Error during WebSocket handshake: net::ERR_INVALID_HTTP_RESPONSE`
- 换 `localhost` 访问可能正常，换 `127.0.0.1` 或某个局域网 IP 就复现。

**根因**

1. `next.config.ts` 的 `allowedDevOrigins` 没包含当前访问的 hostname（典型：`127.0.0.1` 没加，只有局域网 IP）。
2. `proxy.ts` 的 matcher 把 `/_next/hmr` 也匹配进去了；虽然函数里对 `_next` 做了放行，但 matcher 最好直接排除 Next 内部路径。

**修复**

```ts
// next.config.ts
allowedDevOrigins: ['localhost', '127.0.0.1', '172.20.10.8', '192.168.31.60', '172.20.10.*', '192.168.31.*'],

// proxy.ts
export const config = {
  matcher: ['/((?!_next|__next|favicon.ico).*)'],
};
```

- 浏览器 **Ctrl + F5** 强刷，或关闭标签页重开。
- 仍不行：停掉 dev → 清理 `.next` 缓存 → `npm run dev`。
- 日志里若出现 `stale-patch expected 16.4.6 / installed 16.4.5`，说明 Next 内部版本不一致；持续复现时统一 Next 版本。

**验证**

```bash
curl -i -H "Origin: http://127.0.0.1:3000" \
  -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" \
  -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  "http://127.0.0.1:3000/_next/hmr?id=test"
```

应返回 `HTTP/1.1 101 Switching Protocols`；浏览器控制台应出现 `[HMR] connected`，dev 日志不再每秒刷编译。

**相关文件**：`next.config.ts`、`proxy.ts`、`.next/dev/logs/next-development.log`

### 9.2 其它高频坑

1. `lib/db.ts` 的 `query()` 不能用于写操作；写操作必须 `pool.query`/`conn.query`。
2. 新增菜单不要默认写 `conf_user_menu`；超管角色直通，admin/user 手动授权。
3. `platform_info.id` 不要重排；预测记录靠 `platform_id` 关联。
4. `prediction_record` 唯一键不含 `source_sheet`；平台可从不同 sheet 迁移。
5. `draw_history.special_*` 是生成列，写入不要赋值。
6. `conf_user_account.status=3` 时登录直接拒绝；解锁要同时改回 `status=1`。
7. 登录日志旧数据可能有 `device_type=NULL`，页面显示“未知”，不要当成异常删除。
8. `lottery_02` 分片文件在目录里可能叫 `lottery_02-插入数据01~05...`，README/手册可能仍写 `lottery_02-01~05`；执行前先 `ls` 看实际文件名。
9. 历史 11~15 已并入 `lottery_08`（11=登录检查，12=平台信息，13=重点推荐页内 Tab 权限 + 预测查看改名，14=预测数据操作权限，15=拆分 Excel 导入/增删改权限），不要再执行原文件；归档目录里的旧 09 / 10 / 17 也不要执行。当前已有库升级顺序：`lottery_08_菜单权限升级-登录日志-平台信息-重点推荐.sql` → `lottery_09_整合版-手机端菜单-平台排序-登录检查扩展.sql` → `lottery_10-菜单敏感级别与系统管理分组.sql` → `lottery_11-登录会话有效期设置.sql` → `lottery_12-数据雷达-全量整合.sql` → `lottery_13-系统版升级整合.sql` → `lottery_14-预测决策-全量整合.sql` → `lottery_15-操作审计扩展.sql` → `lottery_16-自动采集与数据清洗-全量整合.sql` → `lottery_17-阈值设置与平台提取器.sql` → `lottery_18-重点关注平台标签.sql` → `lottery_19-prediction_record性能索引.sql` → `lottery_19-prediction_record性能索引.sql` → `lottery_21-系统版阈值默认值-整合版.sql`（含原 20 建表 + 21 默认快照）→ `lottery_26-权限细化-挑码工具与自动采集.sql` → `lottery_27-预测数据录入-操作权限.sql` → `lottery_28-成本测算.sql` → `lottery_29-成本测算迁移到挑码工具.sql` → `lottery_30-平台信息Tab权限.sql`；新增迁移从 31 开始。
10. `app/admin/draws` 页面还在，但菜单 `admin.draws` 已在 07 中删除，侧边栏不可见；开奖数据走 `/admin/sync`。
11. 权限配置中“已手工保存过”的用户以 `conf_user_menu` 为准；`conf_user_menu_log` 的 `SAVE` 标记用于区分是否配置过。
12. 平台改名会同步大量预测记录，必须事务 + 冲突检查 + 审计；不要用普通 UPDATE 裸改。
13. 页面一直刷新/HMR WebSocket 握手失败：检查 `next.config.ts` 的 `allowedDevOrigins` 是否包含实际访问的 hostname（`localhost`、`127.0.0.1`、局域网 IP）；并确保 `proxy.ts` matcher 排除 Next 内部路径：`/((?!_next|__next|favicon.ico).*)`。仍不行时停 dev、清理 `.next` 缓存后重启。
14. `requireApiAuth(codes)` 是 **OR**；页面 + 页内 Tab / 操作权限必须用 `requireApiAuthAll`。`conf_menu.menu_type IN ('tab','action')` 的行 `path=NULL`，左侧菜单树会忽略；权限配置页只认 `getFullMenuTree` 返回的 `tabs` / `actions`。
15. 构建出现 `SIGKILL` / `Killed`：先 `free -m`、`swapon --show`、`sudo dmesg -T | tail -30`；`Swap: 0` 时加 2G swap，heap 用 `1000` 重试。不要在这台 1.7G 机器上用 1200 以上。
16. 权限变更后不刷新仍可使用：不要在 `getGrantedCodes` 加进程内缓存；Next 生产构建不同 route bundle 可能各有一份模块状态，`clearMenuCache` 清不到其它 bundle。权限必须实时查库；前端 `AuthProvider` 轮询/focus 刷新。
17. 登录检查处置动作依赖 `conf_user_action_log`；部署时必须执行 `lottery_09_整合版-手机端菜单-平台排序-登录检查扩展.sql`，否则操作审计 Tab、强制下线/解锁/清零失败会写入失败。普通用户只能查看，不能执行动作。
18. 敏感菜单不要靠前端隐藏：权限树接口、用户已有权限接口、保存权限接口都必须按 `menu_scope` 过滤/校验；非超管保存业务权限时必须保留目标用户已有的系统授权。`group.system` 下的页面固定为系统菜单。
19. Next dev 页面每秒刷新、终端日志刷屏：先确认 `next.config.ts` 已设置 `logging.browserToTerminal: false`；浏览器日志转发会放大 HMR 刷新循环。仍复现时停 dev、清理 `.next` 缓存后重启。
20. 连续登录失败临时锁定只写 `locked_until`，不改 `status`；用户列表状态、状态筛选和顶部统计要合并 `locked_until > NOW()`，不要只看 `status=3`。
21. 号码→生肖必须按农历年计算，统一用 `lib/lotteryMap.ts`；不要假设“每个生肖 4 个号码”：当年生肖（1、13、25、37、49）有 5 个，其余各 4 个；跨春节会换映射。波色也统一用 `colorOf`，不要另写红蓝号码表。
22. 自动采集的源是 `platform_info` 不是 `conf_predict_source`；`api_url` 已废弃，改 `plat_web_url` + `api_method`。采集地址形态决定解析器（forum/topic/article），加平台前先确认 URL 形态。
23. 系统版阈值保存有三条存储路径：普通规则写 `conf_insight_rule_sys`；明灯 `contrarian.minN` 以规则表为准并同步 `sys_contrarian_rule` KV；重肖重号写逐键 `sys_pattern_rule.<key>`（兼容旧 `sys_pattern_rules` 合并 JSON），开/关型 `contrarian.signalsOnly` 写 `sys_contrarian_rule.signalsOnly`。不要再把 pattern 规则合并回单个 `sys_pattern_rules` JSON——当前 pattern 规则已有 11 条，合并后必然超过 `setting_value varchar(255)` 导致整笔保存回滚。
24. 系统版「信号总表/日报」重计算有 30–60 秒缓存；改完开奖或预测后页面可能短暂不更新，刷新按钮会重新请求但缓存仍可能命中，必要时等 TTL 或重启（不要自动重启）。
25. 权限配置页顶部说明文案是旧口径（写管理员默认不含配置管理）；实际默认按 `getDefaultGrantedCodes` 动态计算。以代码和「系统菜单」的规则速查为准，不要按文案改逻辑。
26. `scripts/apply_sql_file.mjs` 把参数拼到 `2.1-DB-Init数据库SQL` 根目录；新 SQL 直接生成在根目录，调用时传文件名即可。归档目录名为 `（人工处理）已执行的SQL/`，只有需要重跑老文件时才带这个子目录，且不要替用户移动/归档。
27. 自动采集「失败：fetch failed」不是解析器问题：它是 Node fetch 在 DNS/TCP/TLS 层失败的外层错误，真实原因在 `error.cause`（常见 `ECONNRESET`）。阿里云线上访问 1588 等站点时，真实 SNI 的 TLS 握手会被 CDN 直接 RST；改用伪 SNI（`www.baidu.com`）+ 真实 `Host` 头可正常返回页面（CDN 会返回默认自签/过期证书，需 `rejectUnauthorized:false`）。`lib/fetch/topicApi.ts` 的 `fetchText` 已内置该降级通道，切换「解析方案」无效，因为请求在解析前就失败了。排查用 `scripts/probe_fetch.mjs`（会打印 cause）。

---

## 10. 关键文件索引

| 文件 | 作用 |
|---|---|
| `proxy.ts` | Next 16 middleware（登录 cookie 乐观检查） |
| `lib/db.ts` | MySQL 连接池 + `query()`（仅 SELECT） |
| `lib/auth/session.ts` | 会话、token、IP、密码哈希 |
| `lib/auth/guard.ts` | `requireApiAuth` / `getSessionUser` / `requireSuperAdmin` |
| `lib/auth/menus.ts` | 菜单树、默认授权（`getDefaultGrantedCodes`）、用户业务授权、SAVE 标记、敏感级别继承、系统授权合并 |
| `lib/auth/roles.ts` | 角色等级（超管 3 / 管理员 2 / 普通 1） |
| `app/config/permissions/page.tsx` | 权限配置页（用户授权 + 超管 5 Tab 入口） |
| `app/config/permissions/SystemMenuPanel.tsx` | 「系统菜单」Tab：草稿 + 二次确认批量保存 `menu_scope` |
| `app/config/permissions/SystemGrantPanel.tsx` | 「系统授权」Tab：超管给非超管显式授予系统页面/Tab/操作 |
| `app/config/permissions/MenuMovePanel.tsx` | 「菜单结构」Tab：移动二级菜单所属分组 + 调整一级/二级顺序（仅超管） |
| `app/config/permissions/MenuTitlePanel.tsx` | 「菜单名称」Tab：修改菜单显示名（仅超管，只改 title） |
| `app/admin/picker/page.tsx` | 挑码工具：条件筛选号码 + 方案收藏/合并取号（数据维护菜单 `admin.picker`） |
| `app/api/admin/picker/route.ts` | 挑码工具接口：按农历年返回 49 码属性 |
| `app/api/admin/picker/schemes/route.ts` | 挑码方案收藏：GET 列表 / POST 保存（按条件服务端重算号码） |
| `app/api/admin/picker/schemes/[id]/route.ts` | 挑码方案删除（仅本人） |
| `app/api/admin/picker/schemes/bulk/route.ts` | 挑码方案批量删除（仅本人，最多 500 条） |
| `app/api/config/platforms/recalc/route.ts` | 平台历史连中/连断重算（`PLAT_RECALC` 审计） |
| `app/api/config/platforms/recalc-hit/route.ts` | 按玩法重算历史命中（dry-run + apply，写 `PLAT_RECALC_HIT`） |
| `app/api/config/platforms/clean/route.ts` | 预测数据清洗：重算被杀死内容（dry-run + apply，写 `PLAT_DATA_CLEAN`） |
| `lib/predictionClean.ts` | 按玩法推导规范「被杀内容」 |
| `scripts/clean_prediction_killed.mjs` | 命令行清洗被杀内容（默认 dry-run，`--apply` 写库并备份） |
| `app/api/predictions/history/route.ts` | 平台栏目历史预测（月份 + 月度明细 + 截至该期最大连中/连断） |
| `app/api/predictions/recalc/route.ts` | 手动更新预测结果（按日期/月份，含待开奖结算） |
| `lib/selfcheck.ts` | 系统自检只读检查注册表（数据库/菜单/权限/数据/运行状态/API 鉴权） |
| `app/api/system/selfcheck/route.ts` | 系统自检 GET 最近记录 / POST 执行（仅超管） |
| `app/system/selfcheck/page.tsx` | 系统自检页面 |
| `components/PredictionHistoryDialog.tsx` | 历史预测弹窗（信号总表 / 平台信息共用） |
| `lib/hit.ts` | 命中判定共享口径（生肖跟随/杀肖、波色、大小、单双、家野、五行） |
| `lib/platformHist.ts` | 平台历史最长连中/连断计算与写回（页面按钮与命中重算共用） |
| `lib/picker.ts` | 挑码条件模型/过滤（同分类 OR、跨分类 AND、复合生肖×波色） |
| `app/api/config/system-menus/route.ts` | 超管维护菜单敏感级别（`menu_scope`，PATCH 单项 / PUT 批量） |
| `app/api/config/system-grants/route.ts` | 超管给指定用户授予/读取系统权限（`conf_user_system_menu`） |
| `app/api/config/users/[id]/menus/route.ts` | 读取/保存用户业务权限（角色等级 + 系统菜单保护 + 审计） |
| `app/api/config/menus/move/route.ts` | 移动二级菜单 `parent_code`（仅超管，写 `MENU_MOVE` 审计） |
| `components/AuthProvider.tsx` | 登录态/菜单/权限码；60 秒轮询 + focus/visibilitychange 刷新；页面路径兜底 403 |
| `components/ExportHtmlButton.tsx` | 业务页面 HTML 导出（当前筛选范围） |
| `components/PlatformUrlLink.tsx` / `lib/platformUrls.ts` | 平台地址映射与列表内 200px 右对齐链接（尾部展示 + hover 全文） |
| `lib/insights.ts` | 业务版重点关注：遗漏/平台连势纯计算、默认规则、灵敏度预设 |
| `lib/insights/signal.ts` | 二期信号分级：`levelAbove/levelBelow`、`GradeBounds`、评分 |
| `lib/insights/sysRules.ts` | 系统版阈值三层加载 + 系统域灵敏度/边界 KV + 缓存失效 |
| `lib/insights/ruleDefaultsDb.ts` | 系统版默认值快照读写（`conf_insight_default`，空表回退代码默认） |
| `lib/insights/consensus.ts` / `turning.ts` / `compound.ts` / `calendar.ts` / `backtest.ts` | 生肖共识/平台拐点/复合遗漏/日历效应/策略回测计算 |
| `lib/insights/signalsTable.ts` / `signalSnapshot.ts` | 信号总表拍平与快照（信号日报复用） |
| `lib/insights/contrarian.ts` / `kill.ts` / `daily.ts` / `pattern.ts` / `cooccur.ts` | 明灯/杀肖准确率/信号日报/重肖重号/号码对 |
| `lib/stats.ts` | Wilson 95% 置信区间 + 可靠样本阈值（30） |
| `app/system/insights/page.tsx` | 系统版重点关注页面（5 分类 13 视图 + 阈值设置） |
| `app/api/system/insights/route.ts` / `rules/route.ts` | 系统版首屏聚合 / 阈值读写（`system.insights.settings`） |
| `app/api/system/insights/rules/defaults/route.ts` | 系统版默认值快照读写（「存为默认值」/「恢复默认配置」） |
| `app/api/system/insights/smart/[scope]/route.ts` | 系统版各视图数据（signals/consensus/turning/compound/calendar/backtest） |
| `app/api/system/decision/[scope]/route.ts` | 决策视图数据（contrarian/kill/daily/basket/pattern/cooccur/health） |
| `lib/lotteryMap.ts` | 号码 ↔ 波色 ↔ 生肖/五行规则；当年生肖 5 码，其余 4 码 |
| `app/api/insights/route.ts` / `rules/route.ts` | 业务版重点关注聚合 / 阈值读写 |
| `app/insights/page.tsx` | 业务版重点关注页面（8 Tab） |
| `lib/fetch/sources.ts` / `scheduler.ts` / `task.ts` | 自动采集：数据源、调度设置、拉取与保存 |
| `app/system/autofetch/page.tsx` | 自动采集页面（监控/数据源/任务日志） |
| `app/api/system/autofetch/*` | 自动采集接口（cron/fetch/pending/save/sources/tasks…） |
| `app/system/entry-check/page.tsx` | 平台提取器页面（采集录入/差异检查/执行记录） |
| `app/api/system/entry-check/*` | 平台提取器接口（preview/apply/diffs/logs/types） |
| `app/config/number-map/page.tsx` | 配置管理 → 号码对照页面 |
| `app/api/config/number-map/route.ts` | 号码对照读取接口 |
| `lib/numberMapDb.ts` | 优先读取 `conf_number_map`，缺失时回退内置规则 |
| `app/api/config/login-check/settings/route.ts` | 登录检查读取/修改会话绝对有效期 |
| `lib/platform.ts` / `lib/entry.ts` | 平台分类/预测类型/录入规则 |
| `lib/drawImport.ts` | 开奖规范化/导入 |
| `lib/predictionExcel.ts` | 预测 Excel 解析（失败/重复明细） |
| `lib/sync/*` | 上游地址、拉取、比对、写入 |
| `lib/loginAudit.ts` | 登录检查文案/登录结论 |
| `app/api/config/*` | 配置管理接口 |
| `../mysql-aoMen6HeCai/2.1-DB-Init数据库SQL/*.sql`（上级目录根目录） | 新生成/待执行 SQL（当前最新 lottery_24 挑码方案补充备选号码）；执行后由用户手动归档 |
| `scripts/apply_sql_file.mjs` | 执行幂等 SQL 文件（参数为根目录文件名） |
| `scripts/verify_*.mjs` | 只读/事务回滚验证脚本 |

---

## 11. 交付前自检

- [ ] `npx tsc --noEmit` 通过。
- [ ] 新增/修改的 SQL 已在当前库执行并验证（菜单/表/索引/数据）。
- [ ] 新增菜单没有默认授权给 admin/user。
- [ ] 写接口有鉴权、校验、事务/回滚。
- [ ] 没有返回 `password_hash` / `token_hash` / 完整敏感信息。
- [ ] 没有自动启动/重启 Next 服务。
- [ ] 没有删除旧产物；重新生成用 `-vN`。
- [ ] SQL 编号以 `2.1-DB-Init数据库SQL/` 根目录及归档目录的实际文件为准，没有按文件内部旧标题误判顺序；新 SQL 生成在根目录，未替用户移动归档。
- [ ] 涉及系统版阈值时，普通规则与明灯/重肖重号 KV 两条存储路径都验证过，并确认缓存已失效。
- [ ] 文档/菜单/权限说明与实际一致（GUIDE 的菜单地图、SQL 最新编号、版本记录同步更新）。
