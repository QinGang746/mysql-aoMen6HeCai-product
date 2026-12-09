// 平台自检（只读）：菜单/平台/开奖/预测/采集 一致性盘点。不打印凭据。
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}
const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});
const q = async (sql, p) => (await conn.query(sql, p))[0];
const section = (t) => console.log(`\n== ${t} ==`);
try {
  section('菜单');
  console.log('重复 code:', await q(`SELECT code, COUNT(*) n FROM conf_menu GROUP BY code HAVING n>1`));
  console.log('重复 path:', await q(`SELECT path, COUNT(*) n FROM conf_menu WHERE path<>'' GROUP BY path HAVING n>1`));
  console.log('启用但无路径的非目录项:', await q(`SELECT code, title, path FROM conf_menu WHERE status=1 AND menu_type<>'dir' AND (path IS NULL OR path='')`));
  console.log('类型/scope 分布:', await q(`SELECT menu_scope, menu_type, COUNT(*) n FROM conf_menu GROUP BY menu_scope, menu_type`));
  console.log('父级不存在:', await q(`SELECT c.code, c.parent_code FROM conf_menu c WHERE c.parent_code<>'' AND NOT EXISTS (SELECT 1 FROM conf_menu p WHERE p.code=c.parent_code)`));

  section('业务授权');
  console.log('授权挂到不存在菜单:', await q(`SELECT COUNT(*) n FROM conf_user_menu um WHERE NOT EXISTS (SELECT 1 FROM conf_menu m WHERE m.code=um.menu_code)`));
  console.log('授权挂到停用菜单:', await q(`SELECT COUNT(*) n FROM conf_user_menu um JOIN conf_menu m ON m.code=um.menu_code WHERE m.status=0`));
  console.log('系统授权孤儿:', await q(`SELECT COUNT(*) n FROM conf_user_system_menu um WHERE NOT EXISTS (SELECT 1 FROM conf_menu m WHERE m.code=um.menu_code)`));

  section('平台信息');
  console.log('平台总数/启用/重点:', await q(`SELECT COUNT(*) n, SUM(plat_status=1) act, SUM(plat_focus=1) focus FROM platform_info WHERE deleted_at IS NULL`));
  console.log('空来源sheet:', await q(`SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND (source_sheet IS NULL OR source_sheet='')`));
  console.log('有抓取标记但无采集地址:', await q(`SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND fetch_tag IS NOT NULL AND fetch_tag<>'' AND (plat_web_url IS NULL OR plat_web_url='')`));
  console.log('来源 sheet 分布:', await q(`SELECT source_sheet, COUNT(*) n FROM platform_info WHERE deleted_at IS NULL GROUP BY source_sheet ORDER BY n DESC`));
  console.log('来源 sheet 超40字符:', await q(`SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND CHAR_LENGTH(source_sheet)>40`));
  console.log('平台名重复:', await q(`SELECT plat_name, COUNT(*) n FROM platform_info WHERE deleted_at IS NULL GROUP BY plat_name HAVING n>1 LIMIT 10`));

  section('开奖历史');
  console.log('重复 年+期:', await q(`SELECT draw_year, issue_number, COUNT(*) n FROM draw_history GROUP BY draw_year, issue_number HAVING n>1 LIMIT 10`));
  console.log('最近5期:', await q(`SELECT draw_date, draw_year, issue_number, status FROM draw_history ORDER BY draw_date DESC, id DESC LIMIT 5`));
  console.log('未来开奖日期:', await q(`SELECT COUNT(*) n FROM draw_history WHERE draw_date > CURDATE()`));
  console.log('日期为空:', await q(`SELECT COUNT(*) n FROM draw_history WHERE draw_date IS NULL`));
  console.log('号码为空:', await q(`SELECT COUNT(*) n FROM draw_history WHERE numbers IS NULL OR numbers=''`));

  section('预测记录');
  console.log('逻辑重复(平台+日期+期号+栏目):', await q(`SELECT COUNT(*) n FROM (SELECT platform_id, draw_date, issue_number, channel_name, COUNT(*) c FROM prediction_record WHERE deleted_at IS NULL GROUP BY platform_id, draw_date, issue_number, channel_name HAVING c>1) t`));
  console.log('空 draw_date:', await q(`SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND draw_date IS NULL`));
  console.log('estimated 总量/过去/未来:', await q(`SELECT COUNT(*) n, SUM(draw_date<=CURDATE()) past, SUM(draw_date>CURDATE()) future FROM prediction_record WHERE deleted_at IS NULL AND import_batch LIKE 'estimated:%'`));
  console.log('日期范围与总量:', await q(`SELECT MIN(draw_date) min_d, MAX(draw_date) max_d, COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL`));
  console.log('未知平台:', await q(`SELECT COUNT(*) n, COUNT(DISTINCT platform_id) pids FROM prediction_record p WHERE deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM platform_info i WHERE i.id=p.platform_id)`));

  section('挂起区');
  console.log('总量/未落库:', await q(`SELECT COUNT(*) n, SUM(flushed_at IS NULL) open_n FROM conf_fetch_pending`));
  console.log('孤儿平台:', await q(`SELECT COUNT(*) n FROM conf_fetch_pending pp WHERE NOT EXISTS (SELECT 1 FROM platform_info i WHERE i.id=pp.platform_id)`));
  console.log('未落库重复键:', await q(`SELECT COUNT(*) n FROM (SELECT platform_id, draw_year, draw_no, channel_name, COUNT(*) c FROM conf_fetch_pending WHERE flushed_at IS NULL GROUP BY platform_id, draw_year, draw_no, channel_name HAVING c>1) t`));
  console.log('最早未落库:', await q(`SELECT MIN(first_seen_at) a, COUNT(*) n FROM conf_fetch_pending WHERE flushed_at IS NULL`));

  section('采集任务/日志');
  console.log('任务状态:', await q(`SELECT status, COUNT(*) n FROM conf_fetch_task GROUP BY status`));
  console.log('日志 成功/失败:', await q(`SELECT SUM(error IS NULL OR error='') ok, SUM(error IS NOT NULL AND error<>'') bad, COUNT(*) n FROM conf_fetch_log`));
  console.log('最近任务:', await q(`SELECT id, trigger_type, status, inserted, updated, pending, failed, started_at FROM conf_fetch_task ORDER BY id DESC LIMIT 5`));
  console.log('日志孤儿任务:', await q(`SELECT COUNT(*) n FROM conf_fetch_log l WHERE NOT EXISTS (SELECT 1 FROM conf_fetch_task t WHERE t.id=l.task_id)`));

  section('规则/默认值');
  console.log('系统规则总数/停用:', await q(`SELECT COUNT(*) n, SUM(enabled=0) off_n FROM conf_insight_rule_sys`));
  console.log('默认快照:', await q(`SELECT id, updated_at FROM conf_insight_default`));

  section('审计');
  console.log('近3天动作:', await q(`SELECT action, COUNT(*) n FROM conf_user_action_log WHERE created_at >= DATE_SUB(NOW(), INTERVAL 3 DAY) GROUP BY action ORDER BY n DESC LIMIT 20`));
} finally {
  await conn.end();
}
