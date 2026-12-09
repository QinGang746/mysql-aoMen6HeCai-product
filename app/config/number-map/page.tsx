'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, CircularProgress, MenuItem, Select, Typography } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { zodClass } from '@/components/Dash';
import { SOFT_HEX } from '@/lib/util';
import { ZODIAC_ORDER } from '@/lib/lotteryMap';

type MapRow = { year: number; number: number; label: string; zodiac: string; color: string; wuxing: string };
type Data = {
  years: number[];
  currentYear: number;
  defaultYear: number;
  yearZodiac: Record<string, string>;
  rows: MapRow[];
};

// 五行配色（金-黄 / 木-绿 / 水-蓝 / 火-红 / 土-棕）
const WUXING_ORDER = ['金', '木', '水', '火', '土'] as const;
const WUXING_HEX: Record<string, string> = { '金': '#d8a84f', '木': '#7dcea0', '水': '#86c5e8', '火': '#f2a0a0', '土': '#c9a06c' };

function NumChip({ row }: { row: MapRow }) {
  const c = SOFT_HEX[row.color] ?? { bg: '#dfe3e8', fg: '#3b4656' };
  return <span className="ins-num-chip" style={{ background: c.bg, color: c.fg }}>{row.label}</span>;
}

export default function NumberMapPage() {
  const { data, loading, error } = useApi<Data>('/api/config/number-map');
  const [year, setYear] = useState<number | null>(null);

  useEffect(() => {
    if (data && year == null) setYear(data.defaultYear);
  }, [data, year]);

  const rows = useMemo(
    () => (year == null ? [] : (data?.rows ?? []).filter((r) => r.year === year).sort((a, b) => a.number - b.number)),
    [data, year],
  );
  const current = year ?? data?.defaultYear ?? null;
  const yearZodiac = current == null ? '' : data?.yearZodiac[String(current)] ?? '';
  const zodiacGroups = useMemo(
    () => ZODIAC_ORDER.map((z) => ({ zodiac: z, rows: rows.filter((r) => r.zodiac === z) })),
    [rows],
  );
  const colorGroups = useMemo(
    () => ['红', '蓝', '绿'].map((color) => ({ color, rows: rows.filter((r) => r.color === color) })),
    [rows],
  );
  const wuxingGroups = useMemo(
    () => WUXING_ORDER.map((wuxing) => ({ wuxing, rows: rows.filter((r) => r.wuxing === wuxing) })),
    [rows],
  );
  const wuxingAvailable = rows.some((r) => r.wuxing);

  if (error && !data) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Box sx={{ p: 5, textAlign: 'center' }}><CircularProgress /></Box>;

  return (
    <div className="nm-page">
      <div className="nm-head">
        <div>
          <Typography component="h1" className="nm-title">号码对照</Typography>
          <Typography className="nm-sub">
            号码 · 波色 · 生肖 · 五行对照表 · 覆盖 {data.years[0]}–{data.years[data.years.length - 1]} 共 {data.years.length} 个农历年
          </Typography>
        </div>
        <label className="nm-year-wrap">
          <span>选择农历年</span>
          <Select
            className="nm-year-select"
            value={current ?? ''}
            onChange={(e) => setYear(Number(e.target.value))}
            renderValue={(y) => `${y} 年（${data.yearZodiac[String(y)]}年）`}
            MenuProps={{ slotProps: { paper: { sx: { maxHeight: 360 } } } }}
            sx={{
              height: 32, fontSize: 13, bgcolor: '#fff', minWidth: 190,
              '& .MuiSelect-select': { py: '4.5px', pr: '34px', fontSize: 13, color: '#2f3a4a' },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: '#cfd8e3', borderRadius: '7px' },
              '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#cfd8e3' },
              '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#4f7fc0', boxShadow: '0 0 0 1px #b9cdea inset' },
            }}
          >
            {data.years.map((y) => (
              <MenuItem key={y} value={y} sx={{ fontSize: 13, py: 0.75 }}>
                {y} 年（{data.yearZodiac[String(y)]}年）
                {y === data.currentYear && <span className="nm-year-tag">今年</span>}
              </MenuItem>
            ))}
          </Select>
        </label>
      </div>

      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.65 } }}>
        1、13、25、37、49 属于当年生肖，所以<b>{yearZodiac}年 {yearZodiac}有 5 个号码</b>，其余生肖各 4 个。波色按固定号码表计算；跨春节后生肖会按新的农历年重新对应。数据来自 `conf_number_map`，修改 Excel 后重新执行 `lottery_14-号码对照落库.sql` 即可同步。
      </Alert>

      <div className="nm-stats">
        <div className="nm-stat"><span>当前农历年</span><b>{current ?? '—'}</b><small>{yearZodiac}年</small></div>
        <div className="nm-stat"><span>号码总数</span><b>{rows.length}</b><small>1–49</small></div>
        <div className="nm-stat"><span>{yearZodiac}号码</span><b>{zodiacGroups.find((g) => g.zodiac === yearZodiac)?.rows.length ?? 0}</b><small>其余生肖 4 码</small></div>
        {colorGroups.map((g) => (
          <div key={g.color} className="nm-stat nm-color-stat">
            <span><i style={{ background: SOFT_HEX[g.color]?.bg ?? '#999' }} />{g.color}波</span>
            <b>{g.rows.length}</b>
            <small>个号码</small>
          </div>
        ))}
      </div>

      <div className="nm-three">
        <section className="ins-card">
          <div className="ins-card-head">
            <h2>{current} 年 · 1–49 号码对照</h2>
            <span className="ins-muted">号码下方小字 = 生肖 · 五行</span>
          </div>
          <div className="map-legend">
            {(['红', '蓝', '绿'] as const).map((c) => (
              <span key={c}><i style={{ background: SOFT_HEX[c]?.bg ?? '#999' }} />{c}波</span>
            ))}
          </div>
          <div className="map-grid">
            {rows.map((r) => (
              <div key={r.number} className="map-cell" style={{ borderColor: `${SOFT_HEX[r.color]?.bg ?? '#999'}99`, background: r.zodiac === yearZodiac ? '#fff8e8' : undefined }}>
                <span className="map-cell-num" style={{ background: SOFT_HEX[r.color]?.bg ?? '#999', color: SOFT_HEX[r.color]?.fg ?? '#3b4656' }}>{r.label}</span>
                <span className="map-cell-zod">{r.zodiac}{r.wuxing ? ` ${r.wuxing}` : ''}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="ins-card">
          <div className="ins-card-head"><h2>生肖</h2><span className="ins-muted">{current} 年 · 按生肖</span></div>
          <div className="map-zod-grid nm-one-col">
            {zodiacGroups.map((g) => (
              <div key={g.zodiac} className={`map-zod-row ${g.zodiac === yearZodiac ? 'year' : ''}`}>
                <span className={`zbar-lbl ${zodClass(g.zodiac)}`} style={{ width: 30, height: 24, lineHeight: '24px', fontSize: 13 }}>{g.zodiac}</span>
                <span className="map-zod-count">{g.rows.length} 码</span>
                <span className="ins-num-chips">{g.rows.map((r) => <NumChip key={r.number} row={r} />)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="ins-card">
          <div className="ins-card-head"><h2>波色</h2><span className="ins-muted">{current} 年 · 按波色</span></div>
          <div className="nm-color-list">
            {colorGroups.map((g) => (
              <div key={g.color} className="nm-color-row">
                <span className="nm-color-name"><i style={{ background: SOFT_HEX[g.color]?.bg ?? '#999' }} />{g.color}波</span>
                <span className="map-zod-count">{g.rows.length} 码</span>
                <span className="ins-num-chips">{g.rows.map((r) => <NumChip key={r.number} row={r} />)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="ins-card">
          <div className="ins-card-head">
            <h2>五行</h2>
            <span className="ins-muted">{current} 年 · 按五行{wuxingAvailable ? '' : ' · 该年份暂无五行数据'}</span>
          </div>
          <div className="nm-color-list">
            {wuxingAvailable && wuxingGroups.map((g) => (
              <div key={g.wuxing} className="nm-color-row">
                <span className="nm-color-name"><i style={{ background: WUXING_HEX[g.wuxing] }} />{g.wuxing}</span>
                <span className="map-zod-count">{g.rows.length} 码</span>
                <span className="ins-num-chips">{g.rows.map((r) => <NumChip key={r.number} row={r} />)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

    </div>
  );
}
