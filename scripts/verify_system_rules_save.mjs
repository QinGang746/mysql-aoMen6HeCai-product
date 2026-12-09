// 只读验证：在事务中模拟系统版阈值保存的新写入路径，最后 ROLLBACK。
// 目的：确认逐键存 pattern 规则、streak 类型 JSON、明灯 minN 更新都不会触发字段超长/约束错误。
// 用法：node scripts/verify_system_rules_save.mjs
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

const rows = [
  ['pattern.zodiac', 300], ['pattern.number', 999], ['pattern.summaryZodiac', 30],
  ['pattern.summaryNumber', 100], ['pattern.summaryColor', 10], ['pattern.summaryWuxing', 15],
];
const streak = Object.fromEntries([
  ['9肖', 15, 3], ['8肖', 18, 4], ['7肖', 20, 5], ['6肖', 22, 6], ['4肖', 25, 8],
].map(([t, hit, miss]) => [t, { hit, miss, enabled: true }]));

try {
  await conn.beginTransaction();
  for (const [key, threshold] of rows) {
    const settingKey = `sys_pattern_rule.${key}`;
    const value = JSON.stringify({ threshold, enabled: true });
    await conn.query(
      `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
       VALUES (?, ?, 2) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [settingKey, value],
    );
    console.log(`ok ${settingKey} len=${settingKey.length}/${value.length}`);
  }
  await conn.query(
    `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
     VALUES ('sys_streak_type_rules', ?, 2) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [JSON.stringify(streak)],
  );
  console.log(`ok sys_streak_type_rules len=${JSON.stringify(streak).length}`);
  await conn.query(
    `UPDATE conf_insight_rule_sys SET threshold = ?, enabled = ?, updated_by = 2 WHERE rule_key = 'contrarian.minN'`,
    [30, 1],
  );
  console.log('ok conf_insight_rule_sys.contrarian.minN');
  const [[col]] = await conn.query(
    `SELECT CHARACTER_MAXIMUM_LENGTH AS maxlen FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'conf_system_setting' AND COLUMN_NAME = 'setting_value'`,
  );
  console.log(`setting_value maxlen=${col.maxlen}`);
  await conn.rollback();
  console.log('ROLLBACK ok — 未落库');
} catch (e) {
  await conn.rollback();
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
