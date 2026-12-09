// 自动采集列表的「按预测类型统计」配色/顺序（手动采集、采集监控共用）
export const TYPE_STAT: Record<string, { bg: string; fg: string }> = {
  '9肖': { bg: '#e3f0fd', fg: '#1565c0' }, '8肖': { bg: '#e0f5f3', fg: '#00695c' },
  '7肖': { bg: '#e8f5e9', fg: '#2e7d32' }, '6肖': { bg: '#f1ecf9', fg: '#6a1b9a' },
  '4肖': { bg: '#fff0e0', fg: '#b26a00' }, '2肖': { bg: '#fde8f3', fg: '#ad1457' },
  '波色': { bg: '#fdecea', fg: '#c0392b' }, '大小': { bg: '#fff8e1', fg: '#8d6e00' },
  '单双': { bg: '#e0f7fa', fg: '#006064' }, '家野': { bg: '#f3e5dc', fg: '#6d4c41' },
};
export const TYPE_ORDER = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '波色', '大小', '单双', '家野'];
