// 把系统版重点关注阈值恢复为代码内置默认值（一次性维护脚本，会写库）。
// 默认值来源：lib/insights.ts DEFAULT_INSIGHT_RULES、lib/insights/sysRules.ts EXTRA_SYS_RULES/STREAK_TYPE_RULES、
//            lib/insights/signal.ts DEFAULT_GRADE_BOUNDS、DEFAULT_SENSITIVITY='standard'。
// 执行前会把当前规则/设置备份到 backups/system-rule-defaults-backup-<时间>.json。
// 用法：node scripts/apply_system_rule_defaults.mjs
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

const BASE_DEFAULTS = [
  ['omission.number', 30], ['omission.zodiac', 30], ['omission.color', 30], ['omission.head', 30],
  ['omission.tail', 30], ['omission.wuxing', 30], ['omission.size', 30], ['omission.parity', 30],
  ['streak.hit', 25], ['streak.miss', 4],
  ['consensus.hot', 88], ['consensus.cold', 60],
  ['turning.deviation', 20], ['turning.deviation.cliff', 20],
  ['compound.omission', 30], ['calendar.position', 15], ['backtest.stoploss', 20],
  ['contrarian.minN', 30],
];
const PATTERN_DEFAULTS = {
  'pattern.zodiac': 300, 'pattern.number': 999,
  'pattern.summaryZodiac': 40, 'pattern.summaryNumber': 150,
  'pattern.summaryColor': 10, 'pattern.summaryWuxing': 15,
};
const STREAK_TYPE_DEFAULTS = Object.fromEntries([
  ['9肖', 15, 3], ['8肖', 18, 4], ['7肖', 20, 5], ['6肖', 22, 6], ['4肖', 25, 8],
  ['大小', 9, 6], ['单双', 9, 6], ['波色', 10, 6], ['家野', 8, 6],
].map(([t, hit, miss]) => [t, { hit, miss, enabled: true }]));
const BOUNDS = JSON.stringify({ low: { watch: 90, high: 130 }, standard: { watch: 75, high: 110 }, high: { watch: 50, high: 100 } });

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});

const settingKeys = [
  'sys_insight_sensitivity', 'sys_insight_grade_bounds', 'sys_contrarian_rule',
  'sys_pattern_rules', 'sys_streak_type_rules',
];

try {
  // 1) 备份当前配置
  const [rulesBefore] = await conn.query(`SELECT * FROM conf_insight_rule_sys ORDER BY id`);
  const [settingsBefore] = await conn.query(
    `SELECT setting_key, setting_value FROM conf_system_setting
      WHERE setting_key IN (?) OR setting_key LIKE 'sys_pattern_rule.%'`,
    [settingKeys],
  );
  const backupDir = path.join(root, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const backupFile = path.join(backupDir, `system-rule-defaults-backup-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify({ rules: rulesBefore, settings: settingsBefore }, null, 2));
  console.log(`backup: ${backupFile}`);

  // 2) 事务内恢复默认值
  await conn.beginTransaction();
  for (const [key, threshold] of BASE_DEFAULTS) {
    await conn.query(
      `UPDATE conf_insight_rule_sys
          SET threshold = ?, enabled = 1, updated_by = NULL
        WHERE rule_key = ?`,
      [threshold, key],
    );
  }
  for (const [key, threshold] of Object.entries(PATTERN_DEFAULTS)) {
    await conn.query(
      `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
       VALUES (?, ?, NULL) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = NULL`,
      [`sys_pattern_rule.${key}`, JSON.stringify({ threshold, enabled: true })],
    );
  }
  const settingRows = [
    ['sys_insight_sensitivity', 'standard'],
    ['sys_insight_grade_bounds', BOUNDS],
    ['sys_contrarian_rule', JSON.stringify({ minN: 30, enabled: true, signalsOnly: 1 })],
    ['sys_streak_type_rules', JSON.stringify(STREAK_TYPE_DEFAULTS)],
  ];
  for (const [key, value] of settingRows) {
    await conn.query(
      `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
       VALUES (?, ?, NULL) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = NULL`,
      [key, value],
    );
  }
  await conn.commit();

  // 3) 回读校验
  const [rulesAfter] = await conn.query(
    `SELECT rule_key, threshold, enabled FROM conf_insight_rule_sys
      WHERE rule_key <> 'consensus.divergence' ORDER BY sort_order, id`,
  );
  const [settingsAfter] = await conn.query(
    `SELECT setting_key, setting_value FROM conf_system_setting
      WHERE setting_key IN (?) OR setting_key LIKE 'sys_pattern_rule.%' ORDER BY setting_key`,
    [settingKeys],
  );
  console.log('\n== conf_insight_rule_sys ==');
  for (const r of rulesAfter) console.log(`${r.rule_key}\t${r.threshold}\t${r.enabled}`);
  console.log('\n== conf_system_setting ==');
  for (const r of settingsAfter) console.log(`${r.setting_key}\t${r.setting_value}`);
  console.log('\ndone: 系统版阈值已恢复为内置默认值');
} catch (e) {
  await conn.rollback().catch(() => {});
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
