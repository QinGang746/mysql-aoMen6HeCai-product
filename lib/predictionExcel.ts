// 预测 Excel 解析（浏览器端）：把「历史记录：YY年-MM月.xlsx」的 5 类 sheet 解析成待入库记录
// 版式参考 public/prediction-excel-guide.png：
//   A/B/C 固定：序号 / 时间 / 期数；从 D 列开始每个平台 3 列：预测 / 结果 / 被杀
//   sheet 最多 5 个：9肖-精选版、9肖-普通版01、9肖-普通版02、4肖6肖7肖、其它预测
import { killedOf } from './entry';

export const EXCEL_SHEETS = ['9肖-精选版', '9肖-普通版01', '9肖-普通版02', '4肖6肖7肖', '其它预测'] as const;
export type ExcelSheet = (typeof EXCEL_SHEETS)[number];

export type PlatformOption = {
  id: number;
  type: string;
  platform: string;
  name: string;
  sheet: string | null;
};

export type ParsedPrediction = {
  drawDate: string;
  drawYear: number;
  issueNumber: string;
  platformName: string;
  /** 栏目名（取完整路径的最后一段，如「高手论讨->盐卤香灯」取「盐卤香灯」） */
  channelName: string | null;
  /** 栏目原始路径（保留 -> 层级，如「高手论讨->盐卤香灯」） */
  channelUrlName: string | null;
  sourceSheet: string;
  predictType: string;
  predictionContent: string;
  killedContent: string | null;
  /** Excel 里的结果列（可能为 #REF! / 空）；服务端会优先用开奖库重新判定 */
  sourceHit: '命中' | '未命中' | null;
  urlDisplay: string | null;
  urlTarget: string | null;
  remark: string | null;
  sourceFile: string;
  sourceRow: number;
  /** 客户端预览用：是否在平台表选项里精确匹配到 */
  resolved: boolean;
  platformId: number | null;
};

export type SheetStat = { sheet: string; total: number; valid: number; skipped: number };

/** 解析失败/跳过的明细（弹窗“导入失败”tab） */
export type PreviewFailure = {
  sheet: string;
  row: number;
  date: string;
  issue: string;
  platform: string;
  channel: string | null;
  content: string;
  type: string | null;
  reason: string;
};

/** 文件内重复被丢弃的明细（弹窗“跳过数据”tab） */
export type PreviewDuplicate = {
  sheet: string;
  row: number;
  date: string;
  issue: string;
  platform: string;
  channel: string | null;
  predictType: string;
  content: string;
  killed: string | null;
  keptSheet: string;
  keptRow: number;
};

export type ParseResult = {
  records: ParsedPrediction[];
  errors: string[];
  failures: PreviewFailure[];
  duplicateDetails: PreviewDuplicate[];
  ignoredSheets: string[];
  skipped: number;
  duplicates: number;
  totalRows: number;
  sheetStats: SheetStat[];
  unresolved: string[];
};

const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const ZODIAC_SET = new Set(ZODIAC.split(''));
const RESULTS = ['命中', '未命中'];
const CHOICE_TYPES = new Set(['大小', '单双', '波色', '家野']);

const text = (v: unknown) => String(v ?? '').replace(/[​-‏﻿]/g, '').trim();
const compact = (v: unknown) => text(v).replace(/\s+/g, '');
const zodiacsOf = (s: string) => [...new Set([...s].filter((c) => ZODIAC_SET.has(c)))];

function parseDate(v: unknown, SSF: { parse_date_code: (n: number) => any }): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof v === 'number' && Number.isFinite(v)) {
    const d = SSF.parse_date_code(v);
    if (d && d.y && d.m && d.d) return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = text(v);
  let m = s.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const issueOf = (v: unknown) => {
  const s = text(v).replace(/[^\d]/g, '');
  return s || null;
};

function parseUrl(v: unknown): { display: string | null; target: string | null; remark: string | null } {
  const raw = text(v);
  if (!raw) return { display: null, target: null, remark: null };
  const m = raw.match(/^[（(]([^）)]*)[）)]\s*(.*)$/);
  const note = m ? m[1].trim() : '';
  const url = (m ? m[2] : raw).trim();
  let target: string | null = null;
  if (url) {
    try {
      const u = new URL(url);
      if (u.hostname.includes('.')) target = url;
    } catch { /* 不是完整 URL，只保留展示文本 */ }
  }
  return { display: url || null, target, remark: note || null };
}

function parseHeader(v: unknown) {
  const raw = text(v);
  if (!raw || !raw.startsWith('【') || /todo/i.test(raw)) return null;
  const m = raw.match(/^【([^】]*)】\s*(.*)$/);
  if (!m) return null;
  const code = m[1].trim();
  const rest = m[2].trim();
  const idx = rest.search(/->|→/);
  const platform = (idx >= 0 ? rest.slice(0, idx) : rest).trim();
  const channel = idx >= 0 ? rest.slice(idx).replace(/^(->|→)/, '').trim() : null;
  return { code, platform, channel: channel || null };
}

const normName = (s: string) => s.replace(/\s+/g, '').trim();
// 栏目路径 -> 末级栏目名（platform_info.plat_predict_name 存的是末级名称）
const leafOf = (s: string | null) => (s ? s.split(/->|→/).pop()!.trim() || null : null);

function findOption(options: PlatformOption[], sheet: string, platform: string, channel: string | null) {
  const p = normName(platform);
  const c = channel ? normName(channel) : '';
  if (!c) return null;
  const same = options.filter((o) => normName(o.platform) === p && normName(o.name) === c);
  if (!same.length) return null;
  // 平台分类调整后，同一平台/栏目可能只挂在「*-自动采集」sheet；先按 Excel sheet 精确匹配，再退化为名称匹配
  const bySheet = same.find((o) => !o.sheet || o.sheet === sheet);
  if (bySheet) return bySheet;
  // 9肖 sheet 明确对应 9肖，避免同名跨分类（8肖/9肖）时选错
  if (sheet.startsWith('9肖')) return same.find((o) => o.type === '9肖') ?? same[0];
  return same[0];
}

function deriveType(sheet: string, code: string, rawContent: string): string | null {
  const head = code.split('.')[0];
  if (sheet.startsWith('9肖')) return '9肖';
  const zc = zodiacsOf(rawContent).length;
  if (sheet.startsWith('4肖')) {
    if ([4, 6, 7, 8, 9].includes(zc)) return `${zc}肖`;
    return ({ '1': '4肖', '2': '6肖', '3': '7肖' } as Record<string, string>)[head] ?? null;
  }
  if (sheet.startsWith('其它')) {
    if (/红波|蓝波|绿波|红|蓝|绿/.test(rawContent)) return '波色';
    if (/家禽|野兽|家野/.test(rawContent)) return '家野';
    if (/^[大小]$/.test(rawContent)) return '大小';
    if (/^[单双]$/.test(rawContent)) return '单双';
    if (zc === 2) return '2肖';
    if (zc === 4) return '4肖';
    return ({ '1': '波色', '2': '4肖', '3': '2肖', '4': '家野', '5': '大小' } as Record<string, string>)[head] ?? null;
  }
  return null;
}

function normalizePrediction(type: string, rawContent: string): { content?: string; error?: string; vague?: boolean } {
  const content = compact(rawContent);
  if (!content) return { error: '预测内容为空' };
  if (content === '不明确') return { content: '不明确', vague: true };
  if (!CHOICE_TYPES.has(type)) {
    const n = Number(type[0]);
    const zs = zodiacsOf(content);
    if (!n || zs.length !== n) return { error: `${type}需要 ${n || '?'} 个生肖，当前 ${zs.length} 个` };
    return { content: zs.join('') };
  }
  if (type === '波色') {
    const picked = ['红波', '蓝波', '绿波'].filter((c) => content.includes(c[0]));
    if (picked.length !== 2) return { error: `波色需要两种颜色，当前 ${picked.length} 种` };
    return { content: picked.join('、') };
  }
  if (type === '大小') {
    const v = /大/.test(content) ? '大' : /小/.test(content) ? '小' : null;
    return v ? { content: v } : { error: '大小只能是 大/小' };
  }
  if (type === '单双') {
    const v = /单/.test(content) ? '单' : /双/.test(content) ? '双' : null;
    return v ? { content: v } : { error: '单双只能是 单/双' };
  }
  if (type === '家野') {
    const v = /野兽|野/.test(content) ? '野兽' : /家禽|家/.test(content) ? '家禽' : null;
    return v ? { content: v } : { error: '家野只能是 家禽/野兽' };
  }
  return { error: '无法识别预测类型' };
}

function normalizeKilled(type: string, rawKilled: string): string | null {
  const s = compact(rawKilled);
  if (!s) return null;
  if (!CHOICE_TYPES.has(type)) return zodiacsOf(s).join('') || null;
  if (type === '波色') return ['红波', '蓝波', '绿波'].filter((c) => s.includes(c[0])).join('、') || null;
  if (type === '大小') return /大/.test(s) ? '大' : /小/.test(s) ? '小' : null;
  if (type === '单双') return /单/.test(s) ? '单' : /双/.test(s) ? '双' : null;
  if (type === '家野') return /野兽|野/.test(s) ? '野兽' : /家禽|家/.test(s) ? '家禽' : null;
  return s.slice(0, 255);
}

export async function parsePredictionExcel(buf: ArrayBuffer, fileName: string, options: PlatformOption[]): Promise<ParseResult> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });

  const records: ParsedPrediction[] = [];
  const errors: string[] = [];
  const failures: PreviewFailure[] = [];
  const duplicateDetails: PreviewDuplicate[] = [];
  const ignoredSheets: string[] = [];
  const sheetStats: SheetStat[] = [];
  const unresolvedSet = new Set<string>();
  let skipped = 0;
  let totalRows = 0;
  let duplicates = 0;

  const addError = (msg: string) => { if (errors.length < 100) errors.push(msg); };

  for (const ws of wb.SheetNames) {
    const sheet = text(ws);
    if (!(EXCEL_SHEETS as readonly string[]).includes(sheet)) {
      if (sheet) ignoredSheets.push(sheet);
      continue;
    }
    const rows: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[ws], { header: 1, raw: true, defval: null, blankrows: false });
    const headerIdx = rows.slice(0, 12).findIndex((r) => Array.isArray(r) && r.some((c) => text(c).startsWith('【')));
    if (headerIdx < 0) {
      sheetStats.push({ sheet, total: 0, valid: 0, skipped: 0 });
      continue;
    }
    const header = rows[headerIdx] || [];
    const starts = header.map((c, i) => (text(c).startsWith('【') ? i : -1)).filter((i) => i >= 0);
    if (!starts.length) {
      sheetStats.push({ sheet, total: 0, valid: 0, skipped: 0 });
      continue;
    }
    const urlRow = rows[headerIdx + 1] || [];
    // 日期/期号列：优先按表头文字识别（兼容“时间/期数”与“日期/期号”两种模板），识别失败按参考模板的 B/C 列
    let dateIdx = 1;
    let issueIdx = 2;
    for (let r = headerIdx; r < Math.min(headerIdx + 5, rows.length); r++) {
      const row = rows[r] || [];
      const di = row.findIndex((c) => /时间|日期/.test(text(c)));
      const ii = row.findIndex((c) => /期数|期号/.test(text(c)));
      if (di >= 0 && ii >= 0 && di !== ii) { dateIdx = di; issueIdx = ii; break; }
    }
    let dataStart = headerIdx + 3;
    for (let r = headerIdx + 2; r < rows.length; r++) {
      if (parseDate(rows[r]?.[dateIdx], XLSX.SSF) && issueOf(rows[r]?.[issueIdx])) { dataStart = r; break; }
    }

    let sheetTotal = 0;
    let sheetValid = 0;
    let sheetSkipped = 0;

    for (let k = 0; k < starts.length; k++) {
      const j = starts[k];
      const h = parseHeader(header[j]);
      if (!h) continue;
      const leafChannel = leafOf(h.channel);
      const option = findOption(options, sheet, h.platform, leafChannel);
      if (!option) unresolvedSet.add(`${h.platform}${h.channel ? ` → ${h.channel}` : ''}`);
      // 其它预测最后一个平台没有下一个表头可参考；波色预测占 2 列，整块为 4 列
      const width = Math.min(
        k + 1 < starts.length
          ? starts[k + 1] - j
          : (option?.type === '波色' ? 4 : sheet.startsWith('其它') ? 2 : 3),
        4,
      );
      const urls = parseUrl(urlRow[j]);

      for (let r = dataStart; r < rows.length; r++) {
        const row = rows[r] || [];
        const date = parseDate(row[dateIdx], XLSX.SSF);
        const issue = issueOf(row[issueIdx]);
        if (!date || !issue) continue;

        const vals = Array.from({ length: width }, (_, t) => text(row[j + t]));
        const resultIdx = vals.findIndex((v) => RESULTS.includes(compact(v)));
        if (resultIdx === 0) continue; // 只有结果、没有预测值的行

        // 波色：预测值占 2 列（如 红波 / 蓝波）；其余类型 1 列（如 9肖、大小）
        const type = option?.type ?? deriveType(sheet, h.code, vals[0]);
        const predCount = type === '波色' ? 2 : 1;
        const predValues = vals.slice(0, resultIdx >= 0 ? resultIdx : predCount).filter(Boolean);
        const predRaw = predValues.join('、');
        if (!predRaw) continue;

        sheetTotal++;
        totalRows++;

        const sourceHit = resultIdx >= 0 ? (compact(vals[resultIdx]) as '命中' | '未命中') : null;
        // 结果列缺失（#REF!）时，结果列仍占一格，被杀内容在预测列之后
        const killedRaw = vals[resultIdx >= 0 ? resultIdx + 1 : predCount + 1] ?? '';

        const where = `${sheet} 第${r + 1}行 ${h.platform}${h.channel ? `-${h.channel}` : ''}`;
        if (!type) {
          skipped++; sheetSkipped++;
          const reason = `无法判断预测类型（内容：${predRaw}）`;
          addError(`${where}：${reason}`);
          failures.push({ sheet, row: r + 1, date, issue, platform: h.platform, channel: h.channel, content: predRaw, type: null, reason });
          continue;
        }
        const normalized = normalizePrediction(type, predRaw);
        if (normalized.error) {
          skipped++; sheetSkipped++;
          addError(`${where}：${normalized.error}`);
          failures.push({ sheet, row: r + 1, date, issue, platform: h.platform, channel: h.channel, content: predRaw, type, reason: normalized.error });
          continue;
        }
        const platformName = option?.platform ?? h.platform;
        const channelName = option?.name ?? leafChannel;
        const killedNorm = normalizeKilled(type, killedRaw);

        records.push({
          drawDate: date,
          drawYear: Number(date.slice(0, 4)),
          issueNumber: issue,
          platformName,
          channelName: channelName || null,
          channelUrlName: h.channel ?? channelName ?? null,
          sourceSheet: sheet,
          predictType: type,
          predictionContent: normalized.content!,
          // 被杀内容统一按预测内容自动计算；Excel 的“被杀”列仅作参考，不再采用
          killedContent: normalized.vague ? killedNorm : killedOf(type, normalized.content!),
          sourceHit,
          urlDisplay: urls.display,
          urlTarget: urls.target,
          remark: urls.remark,
          sourceFile: fileName,
          sourceRow: r + 1,
          resolved: !!option,
          platformId: option?.id ?? null,
        });
        sheetValid++;
      }
    }
    sheetStats.push({ sheet, total: sheetTotal, valid: sheetValid, skipped: sheetSkipped });
  }

  // 同一批内唯一键重复，保留第一条；来源 sheet 不参与唯一键（同一平台可能在不同 sheet 间移动）
  const seen = new Map<string, ParsedPrediction>();
  const unique: ParsedPrediction[] = [];
  for (const r of records) {
    const key = `${r.drawDate}|${r.issueNumber}|${r.platformName}|${r.channelName ?? ''}`;
    const first = seen.get(key);
    if (first) {
      duplicates++;
      duplicateDetails.push({
        sheet: r.sourceSheet, row: r.sourceRow, date: r.drawDate, issue: r.issueNumber,
        platform: r.platformName, channel: r.channelName, predictType: r.predictType,
        content: r.predictionContent, killed: r.killedContent,
        keptSheet: first.sourceSheet, keptRow: first.sourceRow,
      });
      continue;
    }
    seen.set(key, r);
    unique.push(r);
  }

  // 跨 sheet 去重后，按实际保留下来的记录重算各 sheet 的有效数
  const keptBySheet = new Map<string, number>();
  unique.forEach((r) => keptBySheet.set(r.sourceSheet, (keptBySheet.get(r.sourceSheet) ?? 0) + 1));
  const finalSheetStats = sheetStats.map((s) => ({ ...s, valid: keptBySheet.get(s.sheet) ?? 0 }));

  return {
    records: unique,
    errors,
    failures,
    duplicateDetails,
    ignoredSheets,
    skipped,
    duplicates,
    totalRows,
    sheetStats: finalSheetStats,
    unresolved: [...unresolvedSet],
  };
}
