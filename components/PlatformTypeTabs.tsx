'use client';
// 平台类页面统一 Tab：重点关注平台 + 全部 + 各预测类型
// value 约定：FOCUS_TAB / ALL_TAB / 具体类型（9肖、8肖…）
import { Tab, Tabs } from '@mui/material';
import { FOCUS_TAB, ALL_TAB } from '@/lib/platform';

export { FOCUS_TAB, ALL_TAB };

// 紧凑分段药丸：浅灰底 + 选中蓝底白字，高度 30px，字号不变
const tabsSx = {
  minHeight: 30,
  bgcolor: '#eef2f7',
  border: '1px solid #d7e0ec',
  borderRadius: '8px',
  p: '2px',
  '& .MuiTabs-indicator': { display: 'none' },
  '& .MuiTabs-flexContainer': { gap: '2px' },
  '& .MuiTab-root': {
    minHeight: 26, minWidth: 64, px: 1.25, py: 0.2,
    fontSize: 12.5, lineHeight: 1.2, color: '#5b6673', textTransform: 'none',
    borderRadius: '6px', transition: 'background .15s, color .15s',
  },
  '& .MuiTab-root:hover': { bgcolor: '#e4edf8', color: '#2f5f9f' },
  '& .MuiTab-root.Mui-selected': {
    bgcolor: '#4f7fc0', color: '#fff', fontWeight: 600,
    boxShadow: '0 1px 2px rgba(0,0,0,.12)',
  },
  '& .MuiTab-root.Mui-selected:hover': { bgcolor: '#4f7fc0', color: '#fff' },
};

/** 平台类页面统一 Tab 样式（挑码工具等固定 Tab 页面可直接复用） */
export const PLATFORM_TABS_SX = tabsSx;

export default function PlatformTypeTabs({
  value,
  onChange,
  types,
  focusCount,
}: {
  value: string;
  onChange: (v: string) => void;
  types: string[];
  focusCount?: number | null;
}) {
  return (
    <Tabs value={value} onChange={(_, v) => onChange(v)} variant="scrollable" scrollButtons="auto" sx={tabsSx}>
      <Tab value={FOCUS_TAB} label={`重点关注平台${focusCount != null ? `（${focusCount}）` : ''}`} />
      <Tab value={ALL_TAB} label="全部" />
      {types.map((t) => <Tab key={t} value={t} label={t} />)}
    </Tabs>
  );
}
