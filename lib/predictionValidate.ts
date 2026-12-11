// 预测内容检测（只读）：按预测类型判断内容是否符合规则。
// 与录入校验保持同一口径；检测结果不写库，不替代「数据清洗」。
import { ZODIAC_ORDER } from './entry';

export type PredictionStatus = 'normal' | 'placeholder' | 'legacy' | 'empty' | 'invalid' | 'unknown';

export type PredictionCheck = {
  status: PredictionStatus;
  reason: string;
  suggestion: string;
};

const COLORS = ['红波', '蓝波', '绿波'];
const ok = (): PredictionCheck => ({ status: 'normal', reason: '', suggestion: '' });
const bad = (reason: string, suggestion = '人工修正或补默认值'): PredictionCheck => ({ status: 'invalid', reason, suggestion });

/** 当前系统合法占位值；「不明确」是旧占位值，列为待清洗 */
export const isPlaceholder = (v: string | null | undefined) => String(v ?? '').trim() === '不确定';
export const isLegacyPlaceholder = (v: string | null | undefined) => String(v ?? '').trim() === '不明确';
/** 占位值不参与命中/连势统计（补默认值、历史导入都可能写入） */
export const isPlaceholderContent = (v: string | null | undefined) => isPlaceholder(v) || isLegacyPlaceholder(v);

/** 家野统一存「家禽 / 野兽」 */
export function normalizeJiaYe(type: string, content: string | null): string | null {
  if (type !== '家野') return content;
  const s = String(content ?? '').trim();
  if (s === '家') return '家禽';
  if (s === '野') return '野兽';
  return content;
}

export function validatePredictionContent(type: string, raw: string | null | undefined): PredictionCheck {
  const t = String(type ?? '').trim();
  const c = String(raw ?? '').trim();

  if (!c) return { status: 'empty', reason: '预测内容为空', suggestion: '补默认值或人工录入' };
  if (c === '不确定') return { status: 'placeholder', reason: '补录占位值', suggestion: '' };
  if (c === '不明确') return { status: 'legacy', reason: '旧占位值「不明确」', suggestion: '执行数据清洗，统一为「不确定」' };

  if (t === '大小') {
    return c === '大' || c === '小' ? ok() : bad(`大小只能是「大 / 小」，当前「${c}」`);
  }
  if (t === '单双') {
    return c === '单' || c === '双' ? ok() : bad(`单双只能是「单 / 双」，当前「${c}」`);
  }
  if (t === '家野') {
    return c === '家禽' || c === '野兽' ? ok() : bad(`家野只能是「家禽 / 野兽」，当前「${c}」`);
  }
  if (t === '波色') {
    const picked = c.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean);
    const uniq = [...new Set(picked)];
    const illegal = uniq.filter((x) => !COLORS.includes(x));
    if (illegal.length) return bad(`包含非法波色「${illegal.join('、')}」`);
    if (uniq.length !== 2) return bad(`波色需要两种不同颜色，当前 ${uniq.length} 种`);
    return ok();
  }

  const m = t.match(/^杀?(\d)肖$/);
  if (m) {
    const need = Number(m[1]);
    const chars = [...c];
    const zodiacs = chars.filter((ch) => ZODIAC_ORDER.includes(ch));
    const illegal = chars.filter((ch) => !ZODIAC_ORDER.includes(ch));
    if (illegal.length) return bad(`包含非生肖字符「${[...new Set(illegal)].join('')}」`);
    if (zodiacs.length !== need) return bad(`${t} 应包含 ${need} 个生肖，当前 ${zodiacs.length} 个`);
    if (new Set(zodiacs).size !== zodiacs.length) {
      const seen = new Set<string>();
      const dup: string[] = [];
      for (const z of zodiacs) {
        if (seen.has(z)) { if (!dup.includes(z)) dup.push(z); } else seen.add(z);
      }
      return bad(`${t} 里的生肖不能重复，重复生肖：${dup.join('、')}`);
    }
    return ok();
  }

  return { status: 'unknown', reason: `未知预测类型「${t || '空'}」`, suggestion: '人工确认平台类型' };
}

export const VALIDATE_STATUS_LABEL: Record<PredictionStatus, string> = {
  normal: '正常',
  placeholder: '占位',
  legacy: '待清洗',
  empty: '空值',
  invalid: '异常',
  unknown: '无法校验',
};
