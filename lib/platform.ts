// 平台预测相关的共用常量
export const SHEET_ORDER = ['9肖-精选版', '9肖-普通版01', '9肖-普通版02', '4肖6肖7肖', '其它预测'];
export const TYPE_ORDER = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '家野', '波色'];

// 平台类页面顶部类型 Tab 顺序（重点关注/全部之后）
export const PLATFORM_TYPE_TABS = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '波色', '大小', '单双', '家野'];

// 平台优劣页的合并分组：分组名 -> 包含的预测类型（顺序即展示顺序）
export const QUALITY_GROUPS: { key: string; types: string[] }[] = [
  { key: '8-9肖', types: ['9肖', '8肖'] },
  { key: '4-6-7肖', types: ['7肖', '6肖', '4肖'] },
  { key: '其它预测', types: ['2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'] },
];

// 平台类页面统一 Tab 的特殊值：重点关注平台 / 全部
export const FOCUS_TAB = '__focus__';
export const ALL_TAB = '__all__';

// 预测数据录入页的分组：与「平台预测」按来源分类(source_sheet)对应
export const ENTRY_GROUPS: { key: string; sheets: string[] }[] = [
  { key: '8-9肖', sheets: ['9肖-精选版', '9肖-普通版01', '9肖-普通版02'] },
  { key: '4-6-7肖', sheets: ['4肖6肖7肖'] },
  { key: '其它预测', sheets: ['其它预测'] },
];

// 表格粗边框（区块外框）；区块内部使用 1px 细线
export const THICK = '2px solid #3a3a3a';

export const orderIn = (arr: string[], v: string) => {
  const i = arr.indexOf(v);
  return i < 0 ? 999 : i;
};

// 栏目表头配色（循环使用）
export const HEAD_COLORS = [
  '#F4B183', '#F6D77A', '#7FDBDA', '#8FB4FF', '#A5A8F5',
  '#CDA2F0', '#F29BCB', '#F4B942', '#C5E384', '#F1948A',
];
