// 栏目级解析方案字典。
// 平台表只存模式 key（parse_modes JSON 数组），真正的解析逻辑统一放在这里；
// 后续新增写法时只增加一个模式并在页面勾选，不需要再改数据库结构。
import {
  CHOICE_TYPES, EXPECT_COUNT,
  parseChoicePostContent, parseChoiceTopicDraws,
  parsePostContent, parseTopicDraws,
  type ParseResult, type TopicDraw,
} from './parser';

export const PARSE_MODE_OPTIONS = [
  { key: 'auto', label: '自动解析', hint: '按预测类型自动选择现有解析' },
  { key: 'zodiac_tolerant', label: '生肖宽松解析', hint: '括号含数字、栏目名带生肖字、￥/♡/〔〕等写法' },
  { key: 'forum_detail', label: '论坛详情回退', hint: '列表正文不完整时读取帖子详情页' },
  { key: 'gallery_ocr', label: '图库图片OCR', hint: '图片型图库：解密图片并 OCR 识别九肖' },
  { key: 'size_simple', label: '大小简化解析', hint: '大数/小数、大肖/小肖 → 大/小' },
  { key: 'jiaye_animal', label: '家野类别解析', hint: '只取家禽/野兽，忽略后面的生肖组合' },
  { key: 'skip', label: '不采集', hint: '关闭该栏目，不参与自动采集' },
] as const;
export type ParseModeKey = typeof PARSE_MODE_OPTIONS[number]['key'];
const MODE_KEYS = new Set<string>(PARSE_MODE_OPTIONS.map((x) => x.key));

/** 兼容 null / JSON 字符串 / 数组；默认 auto；去重并保留选择顺序 */
export function normalizeParseModes(v: unknown): ParseModeKey[] {
  let arr: unknown = v;
  if (typeof v === 'string') {
    try { arr = JSON.parse(v); } catch { arr = null; }
  }
  const out: ParseModeKey[] = [];
  if (Array.isArray(arr)) {
    for (const x of arr) {
      const k = String(x);
      if (MODE_KEYS.has(k) && !out.includes(k as ParseModeKey)) out.push(k as ParseModeKey);
    }
  }
  return out.length ? out : ['auto'];
}
export const isSkipMode = (modes: unknown) => normalizeParseModes(modes).includes('skip');

type ModeTarget = { predictType: string; parseModes: unknown; contentLabel?: string | null };

const zodMode = (mode: ParseModeKey) => mode === 'auto' || mode === 'zodiac_tolerant';
const choiceMode = (mode: ParseModeKey, type: string) => (
  mode === 'auto' || (mode === 'size_simple' && type === '大小') || (mode === 'jiaye_animal' && type === '家野')
);

/** 论坛帖：按平台配置的顺序尝试解析方案，第一个成功即返回 */
export function parseForumPostByModes(c: ModeTarget, content: string, topic: string, targetDraw?: number | null): ParseResult {
  let last: ParseResult = { ok: false, reason: '没有可用解析方案', rawLine: '' };
  for (const rawMode of normalizeParseModes(c.parseModes)) {
    if (rawMode === 'skip') return { ok: false, reason: '该栏目已配置为不采集', rawLine: '' };
    const mode = rawMode === 'forum_detail' || rawMode === 'gallery_ocr' ? 'auto' : rawMode;
    const type = String(c.predictType ?? '');
    let pr: ParseResult | null = null;
    if (zodMode(mode) && !CHOICE_TYPES.has(type)) {
      const expect = EXPECT_COUNT[type] ?? 0;
      if (expect) pr = parsePostContent(content, expect, c.contentLabel, targetDraw);
    } else if (choiceMode(mode, type) && CHOICE_TYPES.has(type)) {
      pr = parseChoicePostContent(content, type, c.contentLabel, targetDraw);
    }
    if (pr?.ok) {
      // 栏目名匹配由调用方复用 labelMatches（topic 字段参与匹配）
      void topic;
      return pr;
    }
    if (pr) last = pr;
  }
  return last;
}

/** topic / HTML 页：按平台配置的顺序尝试解析方案，返回第一个解析出数据的方案 */
export function parseTopicByModes(c: ModeTarget, html: string): TopicDraw[] {
  for (const rawMode of normalizeParseModes(c.parseModes)) {
    if (rawMode === 'skip') return [];
    const mode = rawMode === 'forum_detail' || rawMode === 'gallery_ocr' ? 'auto' : rawMode;
    const type = String(c.predictType ?? '');
    let draws: TopicDraw[] = [];
    if (zodMode(mode) && !CHOICE_TYPES.has(type)) {
      const expect = EXPECT_COUNT[type] ?? 0;
      if (expect) draws = parseTopicDraws(html, expect, null);
    } else if (choiceMode(mode, type) && CHOICE_TYPES.has(type)) {
      draws = parseChoiceTopicDraws(html, type, null);
    }
    if (draws.length) return draws;
  }
  return [];
}
