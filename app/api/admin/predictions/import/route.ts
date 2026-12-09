import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { checkContent, killedOf, normalizeContent } from '@/lib/entry';
import { BEAST } from '@/lib/attrs';
import { SHEET_ORDER } from '@/lib/platform';
import { json, errorJson } from '@/lib/util';

export const runtime = 'nodejs';

const MAX_RECORDS = 5000;
const HITS = ['命中', '未命中'];
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const clipOrNull = (v: unknown, n: number) => { const s = clip(v, n); return s || null; };

type In = {
  drawDate?: string;
  issueNumber?: string;
  platformName?: string;
  channelName?: string | null;
  channelUrlName?: string | null;
  sourceSheet?: string;
  predictionContent?: string;
  killedContent?: string | null;
  sourceHit?: string | null;
  urlDisplay?: string | null;
  urlTarget?: string | null;
  remark?: string | null;
  sourceFile?: string | null;
  sourceRow?: number | null;
};

function deriveHit(type: string, content: string, draw: any, killMode: boolean): '命中' | '未命中' | null {
  if (!draw) return null;
  const z = String(draw.special_zodiac ?? '');
  const n = Number(draw.special_number);
  if (/^\d肖$/.test(type)) {
    const inSet = content.includes(z);
    return killMode ? (inSet ? '未命中' : '命中') : (inSet ? '命中' : '未命中');
  }
  if (type === '波色') {
    const picked = content.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
    return picked.includes(`${draw.special_color}波`) ? '命中' : '未命中';
  }
  if (type === '大小') return content === (n <= 24 ? '小' : '大') ? '命中' : '未命中';
  if (type === '单双') return content === (n % 2 === 1 ? '单' : '双') ? '命中' : '未命中';
  if (type === '家野') return content === (BEAST.has(z) ? '野兽' : '家禽') ? '命中' : '未命中';
  return null;
}

const batchId = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export async function POST(req: Request) {
  try {
    const auth = await requireApiAuthAll(['admin.predictions', 'admin.predictions.import']);
    if (!auth.ok) return auth.res;

    const body = await req.json().catch(() => null);
    const input: In[] = Array.isArray(body?.records) ? body.records : [];
    if (!input.length) return json({ error: '没有可导入的记录' }, 400);
    if (input.length > MAX_RECORDS) return json({ error: `单次最多导入 ${MAX_RECORDS} 条` }, 400);
    const fileName = clip(body?.fileName, 255) || 'Excel导入';

    // 平台缓存：plat_name + plat_predict_name + source_sheet
    const platCache = new Map<string, any>();
    async function resolvePlatform(name: string, channel: string | null, sheet: string) {
      const key = `${name}|${channel ?? ''}|${sheet}`;
      if (platCache.has(key)) return platCache.get(key);
      // 9肖 sheet 明确对应 9肖，跨分类同名栏目时优先 9肖
      const preferredType = sheet.startsWith('9肖') ? '9肖' : '';
      let rows = await query<any>(
        `SELECT id, plat_type, plat_name, plat_predict_name, source_sheet
           FROM platform_info
          WHERE deleted_at IS NULL AND plat_name = ? AND plat_predict_name = ?
          ORDER BY (source_sheet = ?) DESC, (plat_type = ?) DESC, id
          LIMIT 1`,
        [name, channel ?? '', sheet, preferredType],
      );
      if (!rows.length && channel) {
        rows = await query<any>(
          `SELECT id, plat_type, plat_name, plat_predict_name, source_sheet
             FROM platform_info
            WHERE deleted_at IS NULL AND plat_name = ? AND plat_predict_name = ?
            ORDER BY (plat_type = ?) DESC, id
            LIMIT 1`,
          [name, channel, preferredType],
        );
      }
      if (!rows.length) {
        // 栏目名对不上时，仅在该平台下只有一个栏目时才兜底，避免把数据挂到同平台其它栏目
        const candidates = await query<any>(
          `SELECT id, plat_type, plat_name, plat_predict_name, source_sheet
             FROM platform_info
            WHERE deleted_at IS NULL AND plat_name = ? AND source_sheet = ?`,
          [name, sheet],
        );
        if (candidates.length === 1) rows = candidates;
      }
      const row = rows[0] ?? null;
      platCache.set(key, row);
      return row;
    }

    // 先算日期范围，批量取开奖结果
    const dates = input.map((r) => clip(r.drawDate, 10)).filter(isDate).sort();
    const drawMap = new Map<string, any>();
    if (dates.length) {
      const draws = await query<any>(
        `SELECT draw_date, issue_number, special_number, special_zodiac, special_color
           FROM draw_history
          WHERE status = 1 AND draw_date BETWEEN ? AND ?`,
        [dates[0], dates[dates.length - 1]],
      );
      draws.forEach((d) => drawMap.set(`${d.draw_date}|${d.issue_number}`, d));
    }

    const errors: string[] = [];
    const rows: any[][] = [];
    const batch = batchId();
    let skipped = 0;
    const addError = (msg: string) => { if (errors.length < 100) errors.push(msg); };

    for (let i = 0; i < input.length; i++) {
      const r = input[i];
      const where = `第 ${i + 1} 条${r.sourceRow ? `（Excel 第 ${r.sourceRow} 行）` : ''}`;
      const date = clip(r.drawDate, 10);
      const issue = clip(r.issueNumber, 10).replace(/[^\d]/g, '');
      const sheet = clip(r.sourceSheet, 40);
      const platformName = clip(r.platformName, 100);
      const channelNameRaw = clipOrNull(r.channelName, 200);
      // Excel 栏目可能是「高手论讨->盐卤香灯」；platform_info 里存的是末级名称
      const channelName = channelNameRaw ? (channelNameRaw.split(/->|→/).pop() ?? '').trim() || null : null;
      if (!isDate(date) || !issue) { skipped++; addError(`${where}：日期或期号不合法`); continue; }
      if (!SHEET_ORDER.includes(sheet)) { skipped++; addError(`${where}：分类「${sheet}」不在允许范围`); continue; }
      if (!platformName) { skipped++; addError(`${where}：平台为空`); continue; }

      const plat = await resolvePlatform(platformName, channelName, sheet);
      if (!plat) { skipped++; addError(`${where}：平台未匹配（${platformName}${channelName ? ` / ${channelName}` : ''}）`); continue; }

      const type = String(plat.plat_type);
      let content = clip(r.predictionContent, 255);
      if (!content) { skipped++; addError(`${where}：预测内容为空`); continue; }
      const vague = content === '不明确' || content === '不确定';
      if (!vague) {
        content = normalizeContent(type, content);
        const ce = checkContent(type, content);
        if (ce) { skipped++; addError(`${where}：${ce}`); continue; }
      }

      // 被杀内容由服务端按预测内容重新计算，避免 Excel 的“被杀”列与预测内容不一致；
      // “不明确”没有可计算的预测集合，沿用 Excel 的值（没有则为空）
      const killed = vague ? clipOrNull(r.killedContent, 255) : killedOf(type, content);

      const draw = drawMap.get(`${date}|${issue}`);
      // 其它预测里的 4肖/2肖 是「杀」若干生肖：特码不在预测集合里才算命中
      const killMode = sheet === '其它预测' && (type === '4肖' || type === '2肖');
      let hit: '命中' | '未命中' | '待开奖' = vague ? '未命中' : (deriveHit(type, content, draw, killMode) ?? '待开奖');
      if (hit === '待开奖') {
        const sh = clip(r.sourceHit, 10);
        if (HITS.includes(sh)) hit = sh as '命中' | '未命中';
      }

      const channel = channelName || clip(plat.plat_predict_name, 200) || platformName;
      const channelUrl = clipOrNull(r.channelUrlName, 200) || clipOrNull(plat.plat_predict_name, 200);
      rows.push([
        date,
        Number(date.slice(0, 4)),
        issue,
        type,
        Number(plat.id),
        plat.plat_name,
        channelUrl,
        channel,
        sheet,
        clipOrNull(r.urlDisplay, 500),
        clipOrNull(r.urlTarget, 500),
        content,
        killed,
        hit,
        clipOrNull(r.remark, 255),
        fileName,
        Number.isInteger(r.sourceRow) ? Number(r.sourceRow) : null,
        batch,
      ]);
    }

    if (!rows.length) {
      return json({ ok: true, total: input.length, written: 0, skipped, errors, batch });
    }

    const conn = await pool.getConnection();
    let written = 0;
    try {
      await conn.beginTransaction();
      const sql = `INSERT INTO prediction_record
        (draw_date, draw_year, issue_number, predict_type, platform_id, platform_name, channel_url_name, channel_name,
         source_sheet, url_display, url_target, prediction_content, killed_content, hit_result, remark, source_file, source_row, import_batch)
        VALUES ?
        ON DUPLICATE KEY UPDATE
          source_sheet=VALUES(source_sheet), predict_type=VALUES(predict_type), platform_id=VALUES(platform_id), channel_url_name=VALUES(channel_url_name),
          url_display=VALUES(url_display), url_target=VALUES(url_target), prediction_content=VALUES(prediction_content),
          killed_content=VALUES(killed_content), hit_result=VALUES(hit_result), remark=VALUES(remark),
          source_file=VALUES(source_file), source_row=VALUES(source_row), import_batch=VALUES(import_batch), deleted_at=NULL`;
      for (let i = 0; i < rows.length; i += 100) {
        const chunk = rows.slice(i, i + 100);
        await conn.query(sql, [chunk]);
        written += chunk.length;
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }

    await writeActionLog({ operator: auth.user, action: 'PRED_IMPORT', module: 'prediction', ip: clientIp(req), detail: `Excel导入预测：写入 ${written} 条 / 跳过 ${skipped} / 失败 ${errors.length}（批次 ${batch}）` });
    return json({ ok: true, total: input.length, written, skipped, errors, batch });
  } catch (e) {
    return errorJson(e);
  }
}
