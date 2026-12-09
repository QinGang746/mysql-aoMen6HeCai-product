// 预测录入的内容规则（页面与接口共用）
export const ZODIAC_ORDER = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
// 类型顺序：9肖-8肖-7肖-6肖-4肖-2肖-大小-单双-波色-家野
export const ENTRY_TYPES = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '波色', '家野'];
// 选择型：预测内容改为单选/勾选，被杀内容取反
export const CHOICE: Record<string, string[]> = {
  大小: ['大', '小'],
  单双: ['单', '双'],
  波色: ['红波', '蓝波', '绿波'],
  家野: ['家禽', '野兽'],
};
export const isChoice = (t: string) => t in CHOICE;
export const zodCountOf = (t: string) => (/^\d肖$/.test(t) ? Number(t[0]) : 0);

const zodChars = (s: string) => [...new Set([...s].filter((c) => ZODIAC_ORDER.includes(c)))];

// 预测内容 → 被杀内容
// 生肖类：12 生肖里去掉预测内容；大小/单双/家野：取反；波色：预测是两种颜色，被杀是剩下那一种（多种时用「、」连接）
export function killedOf(type: string, content: string): string {
  if (isChoice(type)) {
    const all = CHOICE[type];
    const picked = content.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
    return all.filter((x) => !picked.includes(x)).join('、');
  }
  const picked = new Set(zodChars(content));
  return [...ZODIAC_ORDER].filter((z) => !picked.has(z)).join('');
}

// 校验预测内容是否符合类型；返回错误信息或 null
export function checkContent(type: string, content: string): string | null {
  // 「不确定 / 不明确」是平台清理/漏录时的合法占位值（被杀内容留空）
  if (content.trim() === '不确定' || content.trim() === '不明确') return null;
  if (!content.trim()) return '预测内容不能为空';
  if (isChoice(type)) {
    const picked = content.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
    const all = CHOICE[type];
    if (picked.some((x) => !all.includes(x)) || new Set(picked).size !== picked.length) return `预测内容只能从「${all.join('、')}」中选择`;
    const need = type === '波色' ? 2 : 1;
    if (picked.length !== need) return type === '波色' ? '波色请选择两种颜色' : `${type}请选择一项`;
    return null;
  }
  const n = zodCountOf(type);
  if (n) {
    if ([...content].some((c) => !ZODIAC_ORDER.includes(c))) return '预测内容只能包含生肖（鼠牛虎兔龙蛇马羊猴鸡狗猪）';
    const c = zodChars(content);
    if (c.length !== [...content].length) return '预测内容里的生肖不能重复';
    if (c.length !== n) return `${type}应输入 ${n} 个生肖，当前 ${c.length} 个`;
  }
  return null;
}

// 波色按固定顺序拼成「红波、绿波」；非法值原样保留，交给 checkContent 报错（不能在这里悄悄丢掉）
export const normalizeContent = (type: string, content: string) => {
  if (!isChoice(type)) return content.trim();
  const picked = content.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
  const all = CHOICE[type];
  if (picked.some((x) => !all.includes(x))) return picked.join('、');
  return all.filter((x) => picked.includes(x)).join('、');
};
