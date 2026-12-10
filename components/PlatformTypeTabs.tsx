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

// 页面级「一块一块」Tab：参考自动采集页（浅灰块 + 选中蓝底 + 底部指示线），
// 高度在原 30/26 基础上 +5，块与块之间间隔 4px。
export const BLOCK_TABS_SX = {
  minHeight: 35,
  pt: '2px',
  borderBottom: '1px solid #cfd8e6',
  '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
  '& .MuiTab-root': {
    minHeight: 31, minWidth: 0, px: 1.25, py: 0.2, mr: '4px',
    fontSize: 12.5, lineHeight: 1.2, color: '#5f6b7a', textTransform: 'none',
    bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', transition: 'background .15s, color .15s',
  },
  '& .MuiTab-root:last-of-type': { mr: 0 },
  '& .MuiTab-root:hover': { bgcolor: '#e4edf8', color: '#2f5f9f' },
  '& .MuiTab-root.Mui-selected': { bgcolor: '#4f7fc0', color: '#fff', fontWeight: 600 },
  '& .MuiTab-root.Mui-selected:hover': { bgcolor: '#4f7fc0', color: '#fff' },
};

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
