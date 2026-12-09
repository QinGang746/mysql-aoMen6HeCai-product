<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 项目专属必读（AI 接手前先读）

完整开发须知见 **`PROJECT_GUIDE.md`**。最关键的约定：

1. 新增菜单只写 `conf_menu`，不要默认 `INSERT conf_user_menu`；超级管理员角色直通，管理员/普通用户按需在「权限配置」手动授权。
2. 角色默认页面在 `lib/auth/menus.ts`：管理员默认所有 business 页面（含配置管理业务页面，排除 system）；普通用户默认总览/历史数据/平台预测下的业务页面；新增业务页面自动进入默认。
3. 写库用 `pool.query` / `conn.query`；`lib/db.ts` 的 `query()` 只用于 SELECT。
4. 新增/修改 SQL 放上级目录 `mysql-aoMen6HeCai/2.1-DB-Init数据库SQL/lottery_XX-描述.sql`，必须幂等；用 `node scripts/apply_sql_file.mjs <文件名>` 执行。
5. `platform_info.id` 不要重排；平台改名要同步 `prediction_record.platform_name/channel_name`，事务 + 查重 + 审计。
6. `draw_history.special_*` 是 STORED 生成列，写入不要赋值。
7. 不要自动启动/重启 Next 服务；构建用 `npx next build --webpack`。
8. 不要删除旧产物/旧 SQL；重新生成用 `-vN` 副本。
9. 不要提交/打印 `.env.local` 里的数据库凭据。
10. 交付前跑 `npx tsc --noEmit`；涉及写库的逻辑用事务 + `ROLLBACK` 验证。
11. 页面每秒刷新/HMR 握手失败：检查 `next.config.ts` 的 `allowedDevOrigins` 是否包含 `localhost`/`127.0.0.1`/实际访问 IP，并确保 `proxy.ts` matcher 排除 `_next`；详见 `PROJECT_GUIDE.md` 9.1。
12. 页内 Tab / 操作权限：`conf_menu.menu_type IN ('tab','action')`，页面+子项用 `requireApiAuthAll` 双重校验；勾页面默认勾全部 Tab/操作权限；左菜单树忽略子项。操作权限可按功能拆分（如预测数据：`admin.predictions.import` 导入、`admin.predictions.edit` 增删改、`<pageCode>.export` HTML 导出）；没有权限时前端隐藏对应按钮和操作列。
13. 敏感菜单：`conf_menu.menu_scope='system'`（子项继承），用户授权只显示 business；系统权限单独存 `conf_user_system_menu`，由「系统授权」Tab 维护。业务页面变 system 后原 `conf_user_menu` 授权保留但锁定，超管显式系统授权后才放行。

详细背景、菜单地图、接口/前端约定、已知坑见 `PROJECT_GUIDE.md`。
