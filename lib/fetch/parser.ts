// 论坛帖子正文 → 结构化预测。
// 已对 24 个平台实测（6 种括号变体 + 栏目名含生肖字 + 同用户多栏目）：
//   326期：黄金六肖（兔龙鼠猪猴虎）开00准     （）+ 全角冒号
//   326期:四肖中特【鸡猴马羊】开:0000准      【】+ 半角冒号
//   326期四肖必中《虎猴狗蛇》开00准          《》+ 无冒号
//   326期七肖中特{鸡猪狗马虎牛兔}开000准      {}
//   326期六 肖〖猪牛狗羊马兔〗 开：0000赢     〖〗+ 标签带空格
//   326期:九肖中特♥鼠羊蛇猴鸡猪兔牛虎♥开:0000准 ♥
//   326期：【七肖中特】马虎羊蛇龙牛兔 开000准  栏目带括号、生肖裸露
//   326期《必中九肖》（牛虎狗羊兔马鼠鸡猪）开:0000准 双括号
//   326期【狗牛羊龙蛇鼠马猴兔】开0000准      正文无栏目名（栏目在 topic 字段）
//   344期最牛四肖：牛猪鸡鼠开0000准          裸栏目名含生肖字（「牛」），需先剥栏目名再取生肖

export const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const ZODIAC_SET = new Set(ZODIAC.split(''));

/** predict_type 期望的生肖数量（其余类型不支持正文解析） */
export const EXPECT_COUNT: Record<string, number> = {
  '2肖': 2, '3肖': 3, '4肖': 4, '5肖': 5, '6肖': 6, '7肖': 7, '8肖': 8, '9肖': 9,
};
export const CHOICE_TYPES = new Set(['大小', '单双', '家野', '波色']);

export type ParsedPost = {
  drawNo: number;            // 正文解析出的期号
  zodiacs: string;            // 推荐生肖（原顺序，如 兔龙鼠猪猴虎）
  killed: string;            // 杀肖 = 12 生肖 − 推荐（与 Excel 口径一致）
  contentLabel: string;      // 正文里识别出的栏目名（可能为空）
  rawLine: string;           // 正文首行（截断），失败排查用
};

export type ParseOk = { ok: true } & ParsedPost;
export type ParseFail = { ok: false; reason: string; rawLine: string };
export type ParseResult = ParseOk | ParseFail;

function stripHtml(html: string): string {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&diams;/g, '♦')
    .replace(/&hearts;/g, '♥')
    .replace(/&spades;/g, '♠')
    .replace(/&clubs;/g, '♣')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/** 段内是否为纯生肖串（用于区分「栏目名括号」和「生肖括号」） */
function isPureZodiac(s: string): boolean {
  return s.length >= 2 && [...s].every((c) => ZODIAC_SET.has(c));
}

/**
 * 解析一帖正文首行为结构化预测。
 * @param content 帖子 HTML 正文
 * @param expectCount 期望生肖数（来自 predict_type）；0 表示不校验数量
 * @param contentLabel 配置的栏目名（如「四肖中特」）；用于同用户多栏目时选帖，可为空
 *   - 传了 label 时：正文/栏目名里含该词 → matched=true
 */
/** 从多期拼接正文中截取指定期号的片段；找不到时退回全文 */
function segmentForDraw(plain: string, targetDraw?: number | null): string {
  if (!targetDraw) return plain;
  const re = /(\d{2,3})\s*期/g;
  let start = -1, next = -1;
  for (const m of plain.matchAll(re)) {
    if (start >= 0) { next = m.index; break; }
    if (Number(m[1]) === Number(targetDraw)) start = m.index!;
  }
  return start < 0 ? plain : plain.slice(start, next < 0 ? plain.length : next);
}

export function parsePostContent(content: string, expectCount: number, contentLabel?: string | null, targetDraw?: number | null): ParseResult {
  const plain = segmentForDraw(stripHtml(content), targetDraw);
  const first = plain.trim();
  const rawLine = first.slice(0, 120);

  // 1) 期号
  const dm = first.match(/(\d+)\s*期/);
  if (!dm) return { ok: false, reason: '正文无期号', rawLine };
  const drawNo = Number(dm[1]);

  // 2) 截到第一个「开」之前（兼容 开：/开？/开0000赢）
  const cut = first.split(/开|開|中[:：]/)[0] ?? '';

  // 3) 生肖宽松：优先从括号里找恰好 N 个生肖（兼容数字/头数/栏目名带生肖）
  const bracketHit = bracketZodiacs(cut, expectCount);
  if (bracketHit) {
    const labelMatch = cut.match(/[一-龥]{2,10}(?:肖|中特|必中|一头|波色|单双|大小|家野)/);
    return {
      ok: true, drawNo, zodiacs: bracketHit,
      killed: [...ZODIAC].filter((z) => !bracketHit.includes(z)).join(''),
      contentLabel: labelMatch ? labelMatch[0].replace(/^[期第]/, '').trim() : '', rawLine,
    };
  }

  // 4) 剔除「非纯生肖」的括号段（栏目名，如【七肖中特】《必中九肖》♥九肖中特♥）
  const cleaned = cut
    .replace(/[【〖]([^】〖]*)[】〖]/g, (m, inner: string) => (isPureZodiac(inner) ? m : ''))
    .replace(/[《（{]([^》）}]*)[》）}]/g, (m, inner: string) => (isPureZodiac(inner) ? m : ''))
    .replace(/♥([^♥]*)♥/g, (m, inner: string) => (isPureZodiac(inner) ? m : ''));

  // 4) 按序提取生肖字符。裸栏目名可能自带生肖字（如「最牛四肖：牛猪鸡鼠开」的「牛」），
  //    先尝试去掉栏目名再取；只有数量/重复校验通过才采用，否则回退到原逻辑。
  const afterIssue = cut.replace(/^\s*\d+\s*期/, '');
  const labelPhrase = afterIssue.match(/[一-龥]{2,10}(?:肖|中特|必中|一头|波色|单双|大小|家野)/)?.[0] ?? '';
  const zodiacsOf = (text: string) => [...text].filter((c) => ZODIAC_SET.has(c));
  const validZodiacs = (zs: string[]) => (
    zs.length > 0
    && new Set(zs).size === zs.length
    && (!expectCount || zs.length === expectCount)
  );
  let zodiacs = zodiacsOf(labelPhrase ? afterIssue.replace(labelPhrase, ' ') : afterIssue);
  if (!validZodiacs(zodiacs)) zodiacs = zodiacsOf(cleaned);
  if (!zodiacs.length) return { ok: false, reason: '未提取到生肖', rawLine };
  if (new Set(zodiacs).size !== zodiacs.length) return { ok: false, reason: '生肖重复', rawLine };
  if (expectCount && zodiacs.length !== expectCount) {
    return { ok: false, reason: `生肖数量 ${zodiacs.length} ≠ 期望 ${expectCount}`, rawLine };
  }

  // 5) 栏目名：从正文里找（去掉生肖串后剩余的中文名词）；正文没有栏目名时留空（由调用方回退 topic 字段）
  let contentLabelOut = '';
  const labelPart = cut
    .replace(/([【〖]([^】〖]*)[】〖])/g, (m, _g, inner: string) => (isPureZodiac(inner) ? '' : inner))
    .replace(/([《（{]([^》）}]*)[》）}])/g, (m, _g, inner: string) => (isPureZodiac(inner) ? '' : inner))
    .replace(/♥([^♥]*)♥/g, (m, inner: string) => (isPureZodiac(inner) ? '' : inner));
  const labelMatch = labelPart.match(/[一-龥]{2,10}(?:肖|中特|必中|一头|波色|单双|大小)/);
  // 「326期七肖中特」会把「期」带进栏目名，剥掉期号尾字
  if (labelMatch) contentLabelOut = labelMatch[0].replace(/^[期第]/, '').trim();

  // 6) 杀肖 = 12 生肖 − 推荐
  const killed = [...ZODIAC].filter((z) => !zodiacs.includes(z)).join('');

  return { ok: true, drawNo, zodiacs: zodiacs.join(''), killed, contentLabel: contentLabelOut, rawLine };
}

/** 从「期号」后截到开奖/结算分隔符：兼容「开」和「中: / 中：」，跳过括号内的「开」（如「双波开」） */
function choiceCut(line: string, start: number): string | null {
  const opens = new Set('【《〖〔{');
  const closes = new Set('】》〗〕}');
  let depth = 0;
  for (let i = start; i < line.length; i++) {
    const ch = line[i];
    if (opens.has(ch)) { depth++; continue; }
    if (closes.has(ch)) { if (depth > 0) depth--; continue; }
    if (depth > 0) continue;
    if (ch === '开' || ch === '開') return line.slice(start, i);
    if (ch === '中' && (line[i + 1] === ':' || line[i + 1] === '：')) return line.slice(start, i);
    // 部分写法直接用「特00」「特羊12」分隔（如 大小中特《小数》特00准）
    if (ch === '特' && /[0-9羊猴鸡狗猪鼠牛虎兔龙蛇马]/.test(line[i + 1] ?? '')) return line.slice(start, i);
  }
  return null;
}

const BRACKET_PATTERNS: RegExp[] = [
  /【([^】]*)】/g, /《([^》]*)》/g, /（([^）]*)）/g, /\(([^)]*)\)/g,
  /〖([^〗]*)〗/g, /〔([^〕]*)〕/g, /\{([^}]*)\}/g, /\[([^\]]*)\]/g,
  /￥([^￥]*)￥/g, /♡([^♡]*)♡/g, /♥([^♥]*)♥/g,
];

function bracketContents(text: string): string[] {
  const out: string[] = [];
  for (const re of BRACKET_PATTERNS) {
    for (const m of text.matchAll(re)) out.push(String(m[1] ?? ''));
  }
  return out;
}

/** 生肖宽松提取：优先找括号内恰好 N 个不重复生肖的片段，忽略数字/头/码/栏目名 */
function bracketZodiacs(cut: string, expectCount: number): string | null {
  if (!expectCount) return null;
  for (const inner of bracketContents(cut)) {
    const zs = [...inner].filter((c) => ZODIAC_SET.has(c));
    if (zs.length === expectCount && new Set(zs).size === zs.length) return zs.join('');
  }
  return null;
}

function choiceLabel(cut: string): string {
  const labelPart = cut
    .replace(/([【〖]([^】〖]*)[】〖])/g, (m, _g, inner: string) => (isPureZodiac(inner) ? '' : inner))
    .replace(/([《（{]([^》）}]*)[》）}])/g, (m, _g, inner: string) => (isPureZodiac(inner) ? '' : inner))
    .replace(/♥([^♥]*)♥/g, (m, inner: string) => (isPureZodiac(inner) ? '' : inner));
  const m = labelPart.match(/[一-龥]{2,10}(?:肖|中特|必中|一头|波色|单双|大小|家野)/);
  return m ? m[0].replace(/^[期第]/, '').trim() : '';
}

/** 从一段「期号…开」文本里提取大小/单双/家野/波色内容与相反被杀内容 */
function pickChoice(cut: string, type: string): { content: string; killed: string } | { error: string } {
  const brackets = bracketContents(cut).map((x) => x.trim());
  if (type === '波色') {
    // 兼容「绿波红波」和「绿蓝」两种写法；优先从括号内容里取颜色字
    const bracketText = bracketContents(cut).join('');
    const source = bracketText || cut;
    let chars = [...new Set([...source].filter((c) => '红蓝绿'.includes(c)))];
    let found = chars.map((c) => `${c}波`);
    if (found.length !== 2) {
      chars = [...new Set([...cut].filter((c) => '红蓝绿'.includes(c)))];
      found = chars.map((c) => `${c}波`);
    }
    if (found.length !== 2) {
      found = [...new Set([...cut.matchAll(/[红蓝绿]波/g)].map((m) => m[0]))];
    }
    if (found.length !== 2) return { error: `波色需要两种不同颜色，实际 ${found.length} 种` };
    const rest = ['红波', '蓝波', '绿波'].filter((c) => !found.includes(c));
    return { content: found.join('、'), killed: rest.join('、') };
  }
  if (type === '大小' || type === '单双') {
    const valid = type === '大小' ? ['大', '小'] : ['单', '双'];
    const norm = (x: string): string | null => {
      if (type === '大小') {
        if (/^合/.test(x)) return null; // 合大/合小 不是大小语义
        if (/^(大|大数|大肖)/.test(x)) return '大';
        if (/^(小|小数|小肖)/.test(x)) return '小';
        return null;
      }
      if (/^(单|单数)/.test(x)) return '单';
      if (/^(双|双数)/.test(x)) return '双';
      return null;
    };
    const words = bracketContents(cut);
    let hit = '';
    for (const w of words) { const v = norm(w); if (v) { hit = v; break; } }
    if (!hit) {
      const m = cut.match(new RegExp(`(?:${type}|特码|推荐)[：:\s]*([大小单双]数?[肖]?)`));
      if (m) hit = norm(m[1]) ?? '';
    }
    if (!hit) return { error: `${type}内容无法识别` };
    return { content: hit, killed: valid.find((x) => x !== hit)! };
  }
  // 家野
  const raw = brackets.find((x) => /家禽|野兽|家|野/.test(x)) ?? cut.match(/家野[：:\s]*(家禽|野兽|家|野)/)?.[1];
  if (!raw) return { error: '家野内容无法识别' };
  const content = /家/.test(raw) ? '家禽' : '野兽';
  return { content, killed: content === '家禽' ? '野兽' : '家禽' };
}

/** 论坛帖：大小/单双/家野/波色。与生肖解析同口径，只解析正文首行的当期。 */
export function parseChoicePostContent(content: string, type: string, contentLabel?: string | null, targetDraw?: number | null): ParseResult {
  const plain = segmentForDraw(stripHtml(content), targetDraw);
  const first = plain.trim();
  const rawLine = first.slice(0, 120);
  const dm = first.match(/(\d+)\s*期/);
  if (!dm) return { ok: false, reason: '正文无期号', rawLine };
  const drawNo = Number(dm[1]);
  const cut = choiceCut(first, dm.index! + dm[0].length);
  if (cut == null) return { ok: false, reason: '正文无开奖/结算标记', rawLine };
  const picked = pickChoice(cut, type);
  if ('error' in picked) return { ok: false, reason: picked.error, rawLine };
  const label = choiceLabel(cut);
  if (contentLabel && !(label && label.includes(contentLabel)) && !first.includes(contentLabel)) {
    return { ok: false, reason: `栏目名不匹配（${label || '未识别'}）`, rawLine };
  }
  return { ok: true, drawNo, zodiacs: picked.content, killed: picked.killed, contentLabel: label, rawLine };
}

/** topic / HTML 页：一行一期，解析大小/单双/家野/波色。 */
export function parseChoiceTopicDraws(html: string, type: string, contentLabel?: string | null): TopicDraw[] {
  const plain = stripHtml(html);
  const out: TopicDraw[] = [];
  const seen = new Set<number>();
  // 正文可能没有换行（一堆 <p> 被 stripHtml 拼成一行），按「N期」切段
  const marks = [...plain.matchAll(/(\d{2,3})\s*期/g)];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const drawNo = Number(m[1]);
    if (seen.has(drawNo)) continue;
    const start = m.index! + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index! : plain.length;
    const seg = plain.slice(m.index!, end);
    const cut = choiceCut(seg, start - m.index!);
    if (cut == null) continue;
    const picked = pickChoice(cut, type);
    if ('error' in picked) continue;
    const label = choiceLabel(cut);
    if (contentLabel && !(label && label.includes(contentLabel)) && !seg.includes(contentLabel)) continue;
    seen.add(drawNo);
    out.push({ drawNo, zodiacs: picked.content, killed: picked.killed, contentLabel: label });
  }
  return out;
}

/**
 * 从一帖里判断栏目名是否匹配配置的 contentLabel。
 * 正文里识别不出栏目名时（如孤芳自赏），回退 topic 字段匹配（topic 可能是「326期:【九肖中特】已公开」这种动态值，
 * 用「包含」判断而不是相等）。
 */
export function labelMatches(parsedLabel: string, topicField: string, contentLabel?: string | null): boolean {
  if (!contentLabel) return true; // 未配置栏目名 → 不做栏目过滤
  if (parsedLabel && parsedLabel.includes(contentLabel)) return true;
  if (topicField && String(topicField).includes(contentLabel)) return true;
  return false;
}

/* ============================== topic 型站点（123开奖等）多期解析 ============================== */

/** 全文是否含期号标记（用于区分「有正文但格式不认」=自动获取失败 与「壳页无正文」=地址待适配） */
export function topicHasIssue(html: string): boolean {
  return /\d{2,3}\s*期/.test(stripHtml(html));
}

/** topic 页面解析出的一期 */
export type TopicDraw = {
  drawNo: number;
  zodiacs: string;
  killed: string;
  contentLabel: string; // 该期段的栏目名（如 九肖中特）
};

/**
 * 解析 topic 页面正文（decode 后的完整 HTML）的多期预测。
 * 段格式（实测）：`326期九肖中特【鼠蛇兔猪鸡虎猴龙马】开0000准`，页面含全部历史期（如 229~326 期）。
 * 与 parsePostContent 同口径：字符集/重复/数量校验；contentLabel 配置时只收栏目名匹配的段。
 */
export function parseTopicDraws(html: string, expectCount: number, contentLabel?: string | null): TopicDraw[] {
  const plain = stripHtml(html);
  const out: TopicDraw[] = [];
  const seen = new Set<number>();
  // 校验 + 收录一期：生肖纯/不重/数量符合/后接「开」/栏目匹配/同期去重
  const consider = (drawNo: number, labelSource: string, zsRaw: string, after: string, skipLabel = false): boolean => {
    const zs = [...zsRaw].filter((c) => ZODIAC_SET.has(c)); // 容忍生肖间的空格/、等分隔符
    if (!zs.length) return false;
    if (new Set(zs).size !== zs.length) return false;
    if (expectCount && zs.length !== expectCount) return false;
    if (!/开|開/.test(after)) return false;
    let label = '';
    const lm = labelSource.match(/[一-龥]{2,10}(?:肖|中特|必中|一头|波色|单双|大小)/);
    if (lm) label = lm[0].replace(/^[期第]/, '');
    if (!skipLabel && contentLabel && !(label && label.includes(contentLabel)) && !labelSource.includes(contentLabel)) return false;
    if (seen.has(drawNo)) return false;
    seen.add(drawNo);
    out.push({
      drawNo,
      zodiacs: zs.join(''),
      killed: [...ZODIAC].filter((z) => !zs.includes(z)).join(''),
      contentLabel: label,
    });
    return true;
  };
  // ① 括号型：期号后 140 字内找首个「纯生肖括号段 + 开」。兼容 【】《》（）{}〖〗♥۞♦♠♣ 多种括号、
  //    前置栏目括号（如 330期【纵横四肖】【马鼠蛇羊】开）、期号与括号间的装饰（☆栏目☆『…』→）。
  const bracketRe = /([【《（{〖〔♥۞♦♠♣￥♡┣])([^【】《》（）{}〖〗〔〕♥۞♦♠♣￥♡┣┫]{1,30})([】》）}〗〕♥۞♦♠♣￥♡┫])/g;
  for (const pm of plain.matchAll(/(\d{2,3})期/g)) {
    const drawNo = Number(pm[1]);
    if (seen.has(drawNo)) continue;
    const start = pm.index + pm[0].length;
    const rest = plain.slice(start, start + 140);
    for (const bm of rest.matchAll(bracketRe)) {
      const ci = bm.index + bm[0].length;
      if (consider(drawNo, rest.slice(0, ci), bm[2], rest.slice(ci, ci + 30))) break;
    }
  }
  // ② 裸行型：期号：⑨肖\n生肖裸行\n开…（无括号、生肖独占一行）
  const bareRe = /(\d{2,3})期([^\n]{0,40})\n[ \t]*([鼠牛虎兔龙蛇马羊猴鸡狗猪]{2,12})[ \t]*\n[^\n]{0,30}开/g;
  for (const m of plain.matchAll(bareRe)) consider(Number(m[1]), m[2], m[3], '开', true);
  // ③ 开前行型：期号…开…\n四肖：（生肖）\n八码：（…）（「开」在期行、生肖在下一行括号里）
  const kaiLineRe = /(\d{2,3})期([^\n]*开[^\n]*)\n[^\n]{0,12}[（(]([鼠牛虎兔龙蛇马羊猴鸡狗猪]{2,12})[）)]/g;
  for (const m of plain.matchAll(kaiLineRe)) consider(Number(m[1]), m[2], m[3], '开', true);
  return out;
}
