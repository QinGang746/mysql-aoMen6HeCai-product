import { query, pool } from '@/lib/db';
import { SHEET_ORDER, TYPE_ORDER, ENTRY_GROUPS, FOCUS_TAB, ALL_TAB } from '@/lib/platform';
import { json, errorJson } from '@/lib/util';
import { dayNavData, issueFor } from '@/lib/daynav';
import { ENTRY_TYPES, checkContent, killedOf, normalizeContent } from '@/lib/entry';
import { requireApiAuth, requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { cacheInvalidate } from '@/lib/cache';

// 预测数据录入：按天列表 + 增删改（删除为软删除 deleted_at）
const HIT = ['命中', '未命中', '待开奖'];
const TYPES = ENTRY_TYPES;
const SOURCE_TAG = '手工录入'; // 写入 source_file，用于区分导入与手工记录

const bad = (message: string, status = 400) => json({ error: message }, status);
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// 校验可编辑字段；type 为该记录的预测类型（决定预测内容怎么校验、被杀内容怎么推出）
function checkFields(b: any, type: string): [string | null, any] {
  const v = {
    issue: str(b.issue, 10), sheet: str(b.sheet, 40), content: normalizeContent(type, str(b.content, 255)),
    killed: null as string | null, hit: str(b.hit, 10) || '待开奖', remark: str(b.remark, 255) || null,
  };
  if (!/^\d{1,10}$/.test(v.issue)) return ['期号必须是数字', v];
  // 分类以平台信息当前 source_sheet 为准（POST 会覆盖），这里只拦空值；
  // 自动采集 sheet（如 波色-自动采集）也应允许，不能再限定为固定 SHEET_ORDER。
  if (!v.sheet) return ['请选择有效的分类', v];
  const ce = checkContent(type, v.content);
  if (ce) return [ce, v];
  v.killed = (v.content === '不明确' || v.content === '不确定') ? null : (killedOf(type, v.content) || null);
  if (!HIT.includes(v.hit)) return ['结果只能是 命中 / 未命中 / 待开奖', v];
  return [null, v];
}

// 平台栏目最近一次使用的展示网址 / 实际网址（页面上网址只读，由此带出）
async function latestUrls(pid: number) {
  const r = (await query<any>(
    `SELECT url_display d, url_target t FROM prediction_record WHERE platform_id = ? AND deleted_at IS NULL ORDER BY draw_date DESC, id DESC LIMIT 1`, [pid]))[0];
  return { display: (r?.d as string | null) ?? null, target: (r?.t as string | null) ?? null };
}

// 日期对应的开奖年份：优先取开奖库里同日同期的记录，否则取日期的年份
async function yearOf(date: string, issue: string) {
  const r = await query<any>('SELECT draw_year y FROM draw_history WHERE draw_date = ? AND issue_number = ? LIMIT 1', [date, issue]);
  return r[0]?.y ?? Number(date.slice(0, 4));
}

export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['admin.predictions']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const latest = (await query<any>('SELECT MAX(draw_date) d FROM prediction_record WHERE deleted_at IS NULL'))[0]?.d as string | null;
    const minDate = (await query<any>('SELECT MIN(draw_date) d FROM prediction_record WHERE deleted_at IS NULL'))[0]?.d as string | null;
    const date = isDate(sp.get('date')) ? (sp.get('date') as string) : latest;
    if (!date) return json({ date: null, latest: null, minDate, rows: [], counts: {}, tabCounts: {}, issue: '' });
    // group 支持：重点关注平台(__focus__) / 全部(__all__)；type 为预测类型筛选
    const rawGroup = sp.get('group') ?? '';
    const focus = rawGroup === FOCUS_TAB;
    const all = rawGroup === ALL_TAB;
    const rawType = sp.get('type') ?? '';
    const type = ENTRY_TYPES.includes(rawType) ? rawType : '';
    const useAllSheets = focus || all || !!type;
    const group = useAllSheets ? null : (ENTRY_GROUPS.find((g) => g.key === rawGroup) ?? ENTRY_GROUPS[0]);
    const sheets = group ? group.sheets : SHEET_ORDER;

    // 分类以 platform_info 当前值为准：平台自由改分类后展示立即跟随，不改写历史记录。
    // 重点关注/全部/具体类型不限来源 sheet（含 9肖-自动采集、波色-自动采集 等），
    // 否则平台信息里已启用的自动采集平台在录入页会整批消失。
    const rows = await query<any>(
      `SELECT p.id, p.draw_date, p.draw_year, p.issue_number, p.predict_type, p.platform_id, p.platform_name, p.channel_name,
              COALESCE(i.source_sheet, p.source_sheet) AS source_sheet,
              p.url_display, p.prediction_content, p.killed_content, p.hit_result, p.remark, p.source_file, p.updated_at
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
       WHERE p.draw_date = ? AND p.deleted_at IS NULL
         ${group ? 'AND COALESCE(i.source_sheet, p.source_sheet) IN (?)' : ''}
         AND (i.id IS NULL OR i.plat_status = 1)
         ${focus ? 'AND i.plat_focus = 1' : ''}
         ${type ? 'AND p.predict_type = ?' : ''}
       ORDER BY FIELD(COALESCE(i.source_sheet, p.source_sheet), ?), FIELD(p.predict_type, ?), (i.plat_sort_no IS NULL), i.plat_sort_no, p.id`,
      [date, ...(group ? [sheets] : []), ...(type ? [type] : []), SHEET_ORDER, TYPE_ORDER]);
    const { counts, issueMap } = await dayNavData(sheets, { usePlatformSheet: true, allSheets: true });
    // 各分组 tab 在所选日期的条数
    const sheetRows = await query<any>(
      `SELECT COALESCE(i.source_sheet, p.source_sheet) s, COUNT(*) n
         FROM prediction_record p LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
        WHERE p.draw_date = ? AND p.deleted_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)
        GROUP BY COALESCE(i.source_sheet, p.source_sheet)`, [date]);
    const tabCounts: Record<string, number> = Object.fromEntries(ENTRY_GROUPS.map((g) => [g.key, sheetRows.filter((r) => g.sheets.includes(r.s)).reduce((a, r) => a + Number(r.n), 0)]));

    const sel = await issueFor(date);
    // 占位行：当前分组下启用平台当日无预测记录者（仅展示、不入库；填写预测内容保存时才创建记录）
    const [plats, existIds, focusRows] = await Promise.all([
      query<any>(
        `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet FROM platform_info
          WHERE deleted_at IS NULL AND plat_status = 1
            ${group ? 'AND source_sheet IN (?)' : ''} AND plat_type IN (?)
            ${focus ? 'AND plat_focus = 1' : ''}
          ORDER BY (plat_sort_no IS NULL), plat_sort_no, id`,
        group ? [sheets, type ? [type] : ENTRY_TYPES] : [type ? [type] : ENTRY_TYPES]),
      query<any>(`SELECT DISTINCT platform_id pid FROM prediction_record WHERE draw_date = ? AND deleted_at IS NULL`, [date]),
      query<any>(`SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_status = 1 AND plat_focus = 1`),
    ]);
    const focusCount = Number(focusRows[0]?.n ?? 0);
    const have = new Set(existIds.map((r) => Number(r.pid)));
    const placeholders = plats.filter((p) => !have.has(Number(p.id))).map((p) => ({
      id: null, placeholder: true, draw_date: date, draw_year: Number(date.slice(0, 4)), issue_number: sel.issue,
      predict_type: p.plat_type, platform_id: p.id, platform_name: p.plat_name, channel_name: p.plat_predict_name,
      source_sheet: p.source_sheet, url_display: null, prediction_content: '', killed_content: '',
      hit_result: '待开奖', remark: null, source_file: null, updated_at: null,
    }));
    // 「今天」是哪一期：日期由浏览器传入（服务器时区可能不同）
    const todayParam = isDate(sp.get('today')) ? (sp.get('today') as string) : date;
    const td = todayParam === date ? sel : await issueFor(todayParam);
    return json({ date, latest, minDate, rows, placeholders, counts, issueMap, tabCounts, focusCount, issue: sel.issue, issues: sel.issues, hasDraw: sel.hasDraw,
      today: { date: todayParam, issue: td.issue, hasDraw: td.hasDraw } });
  } catch (e) { return errorJson(e); }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiAuthAll(['admin.predictions', 'admin.predictions.edit']);
    if (!auth.ok) return auth.res;
    const b = await req.json();
    if (!isDate(b.date)) return bad('日期格式不正确');
    const pid = Number(b.platformId);
    const info = Number.isInteger(pid) ? (await query<any>(
      'SELECT id, plat_type, plat_name, plat_predict_name, plat_url_name, source_sheet FROM platform_info WHERE id = ? AND deleted_at IS NULL', [pid]))[0] : null;
    if (!info) return bad('请选择平台栏目');
    if (!TYPES.includes(info.plat_type)) return bad(`该栏目的预测类型「${info.plat_type}」暂不支持录入`);
    const [err, v] = checkFields(b, info.plat_type);
    if (err) return bad(err);
    // 分类始终跟随平台信息当前的来源 sheet，允许自动采集 sheet（波色-自动采集等）
    if (info.source_sheet) v.sheet = info.source_sheet;
    const urls = await latestUrls(info.id);

    const year = await yearOf(b.date, v.issue);
    const vals = [b.date, year, v.issue, info.plat_type, info.id, info.plat_name, info.plat_predict_name, info.plat_url_name,
      v.sheet, urls.display, urls.target, v.content, v.killed, v.hit, v.remark, SOURCE_TAG];

    // 同一唯一键下若存在已软删除的记录：恢复并覆盖，避免被唯一键挡住
    // 同一栏目同一天只允许一条（与页面上"当天已添加置灰"一致）
    const dup = (await query<any>(
      'SELECT id FROM prediction_record WHERE draw_date = ? AND platform_id = ? AND deleted_at IS NULL LIMIT 1', [b.date, info.id]))[0];
    if (dup) return bad(`${b.date} 已添加过这个平台栏目，请直接编辑`, 409);
    const old = (await query<any>(
      `SELECT id, deleted_at FROM prediction_record
       WHERE draw_date = ? AND issue_number = ? AND platform_name = ? AND channel_name <=> ? LIMIT 1`,
      [b.date, v.issue, info.plat_name, info.plat_predict_name]))[0];
    if (old && !old.deleted_at) return bad('该日期、期号下已存在这个栏目的记录，请直接编辑', 409);
    if (old) {
      await pool.query(
        `UPDATE prediction_record SET draw_year=?, source_sheet=?, predict_type=?, platform_id=?, channel_url_name=?, url_display=?, url_target=?,
           prediction_content=?, killed_content=?, hit_result=?, remark=?, source_file=?, deleted_at=NULL WHERE id=?`,
        [year, v.sheet, info.plat_type, info.id, info.plat_url_name, urls.display, urls.target, v.content, v.killed, v.hit, v.remark, SOURCE_TAG, old.id]);
      await writeActionLog({ operator: auth.user, action: 'PRED_CREATE', module: 'prediction', ip: clientIp(req), detail: `恢复预测 ${b.date} 第${v.issue}期 ${info.plat_name}·${info.plat_predict_name}：${v.content}` });
      cacheInvalidate('platformCleanSummary');
      return json({ id: old.id, restored: true });
    }
    const [res]: any = await pool.query(
      `INSERT INTO prediction_record (draw_date, draw_year, issue_number, predict_type, platform_id, platform_name, channel_name,
         channel_url_name, source_sheet, url_display, url_target, prediction_content, killed_content, hit_result, remark, source_file)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, vals);
    await writeActionLog({ operator: auth.user, action: 'PRED_CREATE', module: 'prediction', ip: clientIp(req), detail: `新增预测 ${b.date} 第${v.issue}期 ${info.plat_name}·${info.plat_predict_name}：${v.content}` });
    cacheInvalidate('platformCleanSummary');
    return json({ id: res.insertId });
  } catch (e: any) {
    if (e?.errno === 1062) return bad('该日期、期号下已存在这个栏目的记录', 409);
    return errorJson(e);
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireApiAuthAll(['admin.predictions', 'admin.predictions.edit']);
    if (!auth.ok) return auth.res;
    const b = await req.json();
    const id = Number(b.id);
    if (!Number.isInteger(id)) return bad('缺少记录 id');
    const cur = (await query<any>('SELECT draw_date, issue_number, platform_name, channel_name, predict_type, prediction_content, remark FROM prediction_record WHERE id = ? AND deleted_at IS NULL', [id]))[0];
    if (!cur) return bad('记录不存在或已被删除', 404);
    // 编辑只允许改「预测内容、备注」；期号/分类/平台/结果等一律保持原值
    const content = normalizeContent(cur.predict_type, str(b.content, 255));
    const ce = checkContent(cur.predict_type, content);
    if (ce) return bad(ce);
    const killed = (content === '不明确' || content === '不确定') ? null : (killedOf(cur.predict_type, content) || null);
    const remark = str(b.remark, 255) || null;
    await pool.query(
      `UPDATE prediction_record SET prediction_content=?, killed_content=?, remark=? WHERE id=? AND deleted_at IS NULL`,
      [content, killed, remark, id]);
    const changed = cur.prediction_content !== content ? `「${cur.prediction_content}」→「${content}」` : `「${content}」`;
    await writeActionLog({ operator: auth.user, action: 'PRED_UPDATE', module: 'prediction', ip: clientIp(req), detail: `编辑预测 ${cur.draw_date} 第${cur.issue_number}期 ${cur.platform_name}·${cur.channel_name ?? ''}：${changed}；备注 ${(cur.remark ?? '') || '—'}→${remark || '—'}` });
    cacheInvalidate('platformCleanSummary');
    return json({ id });
  } catch (e: any) {
    if (e?.errno === 1062) return bad('修改后与已有记录重复（同日期、期号、栏目）', 409);
    return errorJson(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireApiAuthAll(['admin.predictions', 'admin.predictions.edit']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    // 批量软删除：ids=1,2,3（数据清洗/检测列表用），最多 1000 条
    const idsRaw = sp.get('ids') ?? '';
    if (idsRaw) {
      const ids = idsRaw.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000);
      if (!ids.length) return bad('ids 不合法');
      const [res]: any = await pool.query(
        'UPDATE prediction_record SET deleted_at = NOW() WHERE id IN (?) AND deleted_at IS NULL',
        [ids],
      );
      await writeActionLog({
        operator: auth.user, action: 'PRED_DELETE', module: 'prediction', ip: clientIp(req),
        detail: `批量删除预测：${Number(res?.affectedRows ?? 0)} 条（请求 ${ids.length}）`,
      });
      cacheInvalidate('platformCleanSummary');
      cacheInvalidate('signals:');
      return json({ deleted: Number(res?.affectedRows ?? 0) });
    }
    const idRaw = sp.get('id');
    const id = Number(idRaw);
    if (!idRaw || !Number.isInteger(id) || id <= 0) return bad('缺少记录 id');
    const cur = (await query<any>('SELECT draw_date, issue_number, platform_name, channel_name, prediction_content FROM prediction_record WHERE id = ? AND deleted_at IS NULL', [id]))[0];
    if (!cur) return bad('记录不存在或已被删除', 404);
    const [res]: any = await pool.query('UPDATE prediction_record SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!res.affectedRows) return bad('记录不存在或已被删除', 404);
    await writeActionLog({ operator: auth.user, action: 'PRED_DELETE', module: 'prediction', ip: clientIp(req), detail: `删除预测 ${cur.draw_date} 第${cur.issue_number}期 ${cur.platform_name}·${cur.channel_name ?? ''}：「${cur.prediction_content}」` });
    cacheInvalidate('platformCleanSummary');
    cacheInvalidate('signals:');
    return json({ id });
  } catch (e) { return errorJson(e); }
}
