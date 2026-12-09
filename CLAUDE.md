# Claude Code / AI 入口

请先阅读：

- **`PROJECT_GUIDE.md`**：项目完整开发须知（新增菜单/权限、数据库、接口、部署、已知坑）。
- **`AGENTS.md`**：Next.js 版本约定 + 项目关键摘要。

最关键的几条：新增菜单只写 `conf_menu`，超级管理员角色直通，admin/user 默认不授权；写库用 `pool/conn.query`，`lib/db.ts` 的 `query()` 只用于 SELECT；平台改名要同步 `prediction_record.platform_name/channel_name`；不要自动启停 Next 服务。
