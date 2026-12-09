// 验证平台信息列表/详情 SQL，以及改名同步逻辑（事务内执行后回滚，不落库）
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
const q = async (sql, p = []) => (await conn.query(sql, p))[0];

try {
  const [menu] = await q(`SELECT code,parent_code,title,path,sort_order,status,mobile_visible FROM conf_menu WHERE code='config.platforms'`);
  console.log('menu:', menu ?? null);
  const [audit] = await q(`SHOW TABLES LIKE 'conf_platform_change_log'`);
  console.log('audit table:', audit ? Object.values(audit)[0] : null);
  const idx = await q(`SELECT TABLE_NAME,INDEX_NAME,GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
                         FROM information_schema.STATISTICS
                        WHERE TABLE_SCHEMA=DATABASE()
                          AND INDEX_NAME IN ('idx_plat_name_predict','idx_platform_name_channel')
                        GROUP BY TABLE_NAME,INDEX_NAME`);
  console.log('indexes:', JSON.stringify(idx));

  const list = await q(
    `SELECT i.id, i.plat_type, i.plat_name, i.plat_predict_name, i.source_sheet,
            i.plat_status, i.plat_sort_no, i.plat_hist_max_hit, i.plat_hist_max_miss, i.updated_at,
            (SELECT COUNT(*) FROM prediction_record p WHERE p.platform_id=i.id AND p.deleted_at IS NULL) AS prediction_count
       FROM platform_info i WHERE i.deleted_at IS NULL
      ORDER BY i.plat_status DESC, (i.plat_sort_no IS NULL), i.plat_sort_no, i.id
      LIMIT ? OFFSET ?`, [5, 0]);
  console.log('list rows:', list.length, JSON.stringify(list[0]));

  const detail = await q(
    `SELECT i.*,
            (SELECT COUNT(*) FROM prediction_record p WHERE p.platform_id=i.id) AS prediction_count,
            (SELECT COUNT(*) FROM prediction_record p WHERE p.platform_id=i.id AND p.deleted_at IS NULL) AS prediction_active_count
       FROM platform_info i WHERE i.id = ? AND i.deleted_at IS NULL LIMIT 1`, [66]);
  console.log('detail:', JSON.stringify(detail[0] && {
    id: detail[0].id, plat_type: detail[0].plat_type, plat_name: detail[0].plat_name,
    plat_predict_name: detail[0].plat_predict_name, prediction_count: detail[0].prediction_count,
  }));

  // 事务内模拟改名，验证同步，然后回滚
  const targetId = 66;
  const before = (await q(`SELECT plat_name, plat_predict_name, plat_type FROM platform_info WHERE id=?`, [targetId]))[0];
  const testName = `${before.plat_name}-TEST-ROLLBACK`;
  await conn.beginTransaction();
  try {
    const [dup] = await conn.query(
      `SELECT id FROM platform_info WHERE id<>? AND plat_type=? AND plat_name=? AND plat_predict_name=? LIMIT 1`,
      [targetId, before.plat_type, testName, before.plat_predict_name],
    );
    console.log('uk_plat dup:', dup.length);
    const [dupName] = await conn.query(
      `SELECT id FROM platform_info WHERE id<>? AND plat_name=? AND plat_predict_name=? LIMIT 1`,
      [targetId, testName, before.plat_predict_name],
    );
    console.log('name+channel dup:', dupName.length);
    const [conflict] = await conn.query(
      `SELECT id FROM prediction_record WHERE (platform_id IS NULL OR platform_id<>?) AND platform_name=? AND channel_name <=> ? LIMIT 1`,
      [targetId, testName, before.plat_predict_name],
    );
    console.log('prediction conflict:', conflict.length);
    const [up] = await conn.query(
      `UPDATE prediction_record SET platform_name=?, channel_name=? WHERE platform_id=?`,
      [testName, before.plat_predict_name, targetId],
    );
    console.log('prediction affected:', up.affectedRows);
    const [check] = await conn.query(
      `SELECT platform_name, channel_name FROM prediction_record WHERE platform_id=? LIMIT 1`, [targetId]);
    console.log('inside tx sample:', JSON.stringify(check[0]));
    await conn.rollback();
  } catch (e) {
    await conn.rollback();
    throw e;
  }
  const after = (await q(`SELECT plat_name, plat_predict_name FROM platform_info WHERE id=?`, [targetId]))[0];
  const sample = (await q(`SELECT platform_name, channel_name FROM prediction_record WHERE platform_id=? LIMIT 1`, [targetId]))[0];
  console.log('after rollback platform:', JSON.stringify(after));
  console.log('after rollback prediction sample:', JSON.stringify(sample));
  console.log('rollback ok:', after.plat_name === before.plat_name && sample.platform_name === before.plat_name);

  // 验证 platform_info 全字段 UPDATE 的列数/语法（事务内执行后回滚）
  const cur = (await q(`SELECT * FROM platform_info WHERE id=?`, [targetId]))[0];
  await conn.beginTransaction();
  try {
    await conn.query(
      `UPDATE platform_info SET
         plat_type=?, plat_name=?, plat_predict_name=?, plat_url_name=?, plat_web_url=?, plat_url_display=?,
         source_sheet=?, plat_remark=?, plat_reminder=?, plat_hist_max_hit=?, plat_hist_max_miss=?,
         plat_sort_no=?, plat_status=?,
         ai_01_pingtai_dengji_fenxi=?, ai_02_jinqi_qushi=?, ai_03_wendingxing_pingfen=?, ai_04_fengxian_dengji=?,
         ai_05_lianzhong_wendingxing=?, ai_06_yuedu_bodong=?, ai_07_tuijian_zhishu=?, ai_08_shiyong_changjing=?,
         ai_09_shuju_wanzhengdu=?, ai_10_zonghe_paiming=?, ai_11_hexin_youshi=?, personal_remark=?
       WHERE id=?`,
      [
        cur.plat_type, `${cur.plat_name}-TEST-ROLLBACK`, cur.plat_predict_name, cur.plat_url_name, cur.plat_web_url, cur.plat_url_display,
        cur.source_sheet, cur.plat_remark, cur.plat_reminder, cur.plat_hist_max_hit, cur.plat_hist_max_miss,
        cur.plat_sort_no, cur.plat_status,
        cur.ai_01_pingtai_dengji_fenxi, cur.ai_02_jinqi_qushi, cur.ai_03_wendingxing_pingfen, cur.ai_04_fengxian_dengji,
        cur.ai_05_lianzhong_wendingxing, cur.ai_06_yuedu_bodong, cur.ai_07_tuijian_zhishu, cur.ai_08_shiyong_changjing,
        cur.ai_09_shuju_wanzhengdu, cur.ai_10_zonghe_paiming, cur.ai_11_hexin_youshi, cur.personal_remark,
        targetId,
      ],
    );
    const [chk] = await conn.query(`SELECT plat_name FROM platform_info WHERE id=?`, [targetId]);
    console.log('platform_info update inside tx:', JSON.stringify(chk[0]));
    await conn.rollback();
  } catch (e) {
    await conn.rollback();
    throw e;
  }
  const after2 = (await q(`SELECT plat_name FROM platform_info WHERE id=?`, [targetId]))[0];
  console.log('platform_info rollback ok:', after2.plat_name === cur.plat_name);

  // 验证审计 INSERT（事务内执行后回滚）
  await conn.beginTransaction();
  try {
    await conn.query(
      `INSERT INTO conf_platform_change_log
         (platform_id, operator_id, operator_name,
          old_plat_type, old_plat_name, old_plat_predict_name,
          new_plat_type, new_plat_name, new_plat_predict_name,
          affected_predictions, ip)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [targetId, 1, 'admin', cur.plat_type, cur.plat_name, cur.plat_predict_name,
       cur.plat_type, `${cur.plat_name}-TEST`, cur.plat_predict_name, 0, '127.0.0.1'],
    );
    const [chk] = await conn.query(`SELECT platform_id, operator_name, affected_predictions FROM conf_platform_change_log ORDER BY id DESC LIMIT 1`);
    console.log('audit insert inside tx:', JSON.stringify(chk[0]));
    await conn.rollback();
  } catch (e) {
    await conn.rollback();
    throw e;
  }
  const [auditCount] = await q(`SELECT COUNT(*) n FROM conf_platform_change_log`);
  console.log('audit rollback ok:', Number(auditCount.n) === 0);
} finally {
  await conn.end();
}
