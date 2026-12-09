import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '..', '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL');
const outName = 'lottery_09_整合版-手机端菜单-平台排序-登录检查扩展.sql';

const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
const bodyAfterUse = (text) => {
  const marker = 'USE lottery;';
  const at = text.indexOf(marker);
  if (at < 0) throw new Error('USE lottery; not found');
  return text.slice(at + marker.length).trim();
};

const archive = '_archive-整合前脚本-20261117';
const mobileAndSort = read(`${archive}/lottery_09_手机端菜单与平台排序.sql`);
const audit = read(`${archive}/lottery_10-登录检查操作审计.sql`);
const tabs = read(`${archive}/lottery_17-登录检查Tab权限.sql`);

const header = `-- ============================================================
-- lottery_09 整合升级脚本（已执行 01~08 后执行一次）
--
-- 本文件合并原 09 / 10 / 17 三个脚本，避免升级时漏执行：
--   1. 手机端菜单历史标记统一（mobile_visible）
--   2. 5 个来源 sheet 的平台排序号（113 行）
--   3. 登录检查操作审计表 conf_user_action_log
--   4. 登录检查 5 个页内 Tab 权限 + 已有页面授权回填
--
-- 说明：
--   - 幂等，可重复执行；只更新上述数据并新增审计表，不改现有表结构。
--   - 平台排序段会先清空 5 个 sheet 的 plat_sort_no，再按清单回填；
--     未列入清单的栏目排序号会变为空（排在最后）。
--   - 执行前建议备份 conf_menu / conf_user_menu / platform_info。
--   - 手机端权限已与电脑端统一，不依赖 mobile_visible；该段仅为历史标记统一。
--   - 07/08 会把部分页面 mobile_visible 重置为 0，如需保留标记，请在 07/08 之后执行。
-- 应用：
--   node scripts/apply_sql_file.mjs "${outName}"
-- ============================================================
SET NAMES utf8mb4;
USE lottery;
`;

const auditSection = `
-- ============================================================
-- 以下为原 lottery_10：登录检查操作审计
-- 只新增审计表，不改现有账号/会话/日志表
-- ============================================================
${bodyAfterUse(audit)}
`;

const tabsSection = `
-- ============================================================
-- 以下为原 lottery_17：登录检查 5 个页内 Tab 权限
-- 页面 code: config.loginCheck
-- Tab code: config.loginCheck.{overview|accounts|logs|sessions|audit}
-- 幂等：只补菜单定义和已有页面授权用户的 Tab 授权，不改其它权限
-- ============================================================
${bodyAfterUse(tabs)}
`;

const combined = `${header}\n${bodyAfterUse(mobileAndSort)}\n${auditSection}\n${tabsSection}`;
const outPath = path.join(dir, outName);
fs.writeFileSync(outPath, combined, 'utf8');

const unionRows = (combined.match(/UNION ALL/g) || []).length + 1;
console.log(JSON.stringify({
  outPath,
  bytes: Buffer.byteLength(combined, 'utf8'),
  lines: combined.split('\n').length,
  platformSortRows: unionRows,
  hasActionLog: combined.includes('CREATE TABLE IF NOT EXISTS `conf_user_action_log`'),
  hasTabPermissions: combined.includes("'config.loginCheck.overview'"),
}, null, 2));
