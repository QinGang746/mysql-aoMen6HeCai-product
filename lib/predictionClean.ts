// 预测数据清洗：按 predict_type + 预测内容，生成规范的「被杀内容」。
// 只处理能确定口径的玩法；内容无法识别时返回 invalid，交给人工核对，不猜测。
import { ZODIAC_ORDER } from './lotteryMap';

const COLORS = ['红波', '蓝波', '绿波'];

export type KilledCheck =
  | { status: 'ok' | 'fix'; expected: string }
  | { status: 'invalid'; reason: string };

const sizeOf = (s: string) => (/大/.test(s) ? '大' : /小/.test(s) ? '小' : null);
const parityOf = (s: string) => (/单/.test(s) ? '单' : /双/.test(s) ? '双' : null);
const jiaYeOf = (s: string) => (/野兽|野/.test(s) ? '野兽' : /家禽|家/.test(s) ? '家禽' : null);

/** 规范化预测内容：旧占位「不明确」统一为「不确定」；家野统一存「家禽 / 野兽」 */
export function normalizePredictionContent(type: string, content: string | null): string | null {
  const s = String(content ?? '').trim();
  if (s === '不明确') return '不确定';
  if (type !== '家野') return content;
  if (s === '家') return '家禽';
  if (s === '野') return '野兽';
  return content;
}

/** 根据玩法与预测内容推导「被杀」；返回 ok（原值一致）/ fix（应改为 expected）/ invalid（无法识别） */
export function checkKilled(type: string, content: string | null, killed: string | null): KilledCheck {
  const c = String(content ?? '').trim();
  const k = String(killed ?? '').trim();
  const done = (expected: string): KilledCheck => (k === expected ? { status: 'ok', expected } : { status: 'fix', expected });

  if (type === '大小') {
    const v = sizeOf(c);
    if (!v) return { status: 'invalid', reason: '大小内容应为 大/小' };
    return done(v === '大' ? '小' : '大');
  }
  if (type === '单双') {
    const v = parityOf(c);
    if (!v) return { status: 'invalid', reason: '单双内容应为 单/双' };
    return done(v === '单' ? '双' : '单');
  }
  if (type === '家野') {
    const v = jiaYeOf(c);
    if (!v) return { status: 'invalid', reason: '家野内容应为 家禽/野兽' };
    return done(v === '家禽' ? '野兽' : '家禽');
  }
  if (type === '波色') {
    const picked = COLORS.filter((col) => c.includes(col) || c.split(/[、,，\s]+/).includes(col.slice(0, 1)));
    if (!picked.length) return { status: 'invalid', reason: '波色内容无法识别' };
    return done(COLORS.filter((col) => !picked.includes(col)).join('、'));
  }

  const m = type.match(/^(9|8|7|6|4|2)肖$/) || type.match(/^杀(4|2)肖$/);
  if (m) {
    const n = Number(m[1]);
    const zs = [...c].filter((ch) => ZODIAC_ORDER.includes(ch));
    if (zs.length !== n) return { status: 'invalid', reason: `生肖内容数量应为 ${n}，实际 ${zs.length}` };
    return done(ZODIAC_ORDER.filter((z) => !zs.includes(z)).join(''));
  }
  // 家野生肖等其它玩法不自动处理
  return { status: 'invalid', reason: '未知玩法，未处理' };
}
