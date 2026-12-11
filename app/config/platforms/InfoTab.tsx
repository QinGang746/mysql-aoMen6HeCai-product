'use client';
// 平台信息 · 平台信息 Tab（2026-12-11 从 page.tsx 拆出，纯重构行为不变）。
import { useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, Chip, CircularProgress, IconButton, MenuItem, Select,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlined from '@mui/icons-material/EditOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Star from '@mui/icons-material/Star';
import StarBorder from '@mui/icons-material/StarBorder';
import HistoryIcon from '@mui/icons-material/History';
import { useApi } from '@/components/useApi';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';
import TablePager from '@/components/TablePager';
import { SHEET_ORDER } from '@/lib/platform';

const TYPES = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'];
type HistSortKey = 'histHit' | 'histMiss';
const SortMark = ({ active, dir }: { active: boolean; dir: 'asc' | 'desc' }) => (
  <span style={{ marginLeft: 3, fontSize: 11, opacity: active ? 1 : 0.4, color: active ? '#4f7fc0' : undefined }}>
    {active ? (dir === 'asc' ? '▲' : '▼') : '⇅'}
  </span>
);
type PlatformRow = {
  id: number; plat_type: string; plat_name: string; plat_predict_name: string;
  source_sheet: string | null; plat_status: number; api_enabled: number; plat_sort_no: number | null; plat_focus: number;
  plat_hist_max_hit: string | null; plat_hist_max_miss: string | null;
  plat_web_url: string | null;
  updated_at: string; prediction_count: number;
};
type ListResp = {
  page: number; pageSize: number; total: number;
  rows: PlatformRow[]; types: string[]; sheets: string[]; focusCount: number;
};
const filterFieldSx = {
  '& .MuiInputBase-root': { height: 30, fontSize: 12.5 },
  '& .MuiInputBase-input': { height: 30, padding: '0 8px', boxSizing: 'border-box' },
  '& .MuiInputLabel-root': { fontSize: 12 },
  '& .MuiSelect-select': {
    height: '30px !important', padding: '0 26px 0 8px !important',
    display: 'flex', alignItems: 'center',
  },
  '& .MuiInputAdornment-root': { marginRight: 0 },
} as const;
function CellChip({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return (
    <span className="k-chip" style={{ background: bg, color: fg, minWidth: 0, padding: '2px 8px', fontSize: 11.5, whiteSpace: 'nowrap' }}>
      {text}
    </span>
  );
}
const fmtTime = (s: string | null | undefined) => (s ? String(s).slice(0, 16) : '—');


export type InfoTabProps = {
  pageTabs: React.ReactNode;
  onEdit: (id: number) => void;
  onHist: (r: { id: number; platform: string; channel: string }) => void;
  onToast: (s: string) => void;
};

export default function InfoTab({ pageTabs, onEdit, onHist, onToast }: InfoTabProps) {
  const [kw, setKw] = useState('');
  const [typeFilter, setTypeFilter] = useState(ALL_TAB);
  const [sheetFilter, setSheetFilter] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [histSort, setHistSort] = useState<{ key: HistSortKey; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [tick, setTick] = useState(0);

  const qs = useMemo(() => {
    const q = new URLSearchParams();
    q.set('page', String(page + 1));
    q.set('pageSize', String(pageSize));
    if (kw.trim()) q.set('keyword', kw.trim());
    if (typeFilter === FOCUS_TAB) q.set('focus', '1');
    else if (typeFilter && typeFilter !== ALL_TAB) q.set('type', typeFilter);
    if (sheetFilter.length) q.set('sheets', sheetFilter.join(','));
    if (status !== '') q.set('status', status);
    if (histSort) { q.set('sort', histSort.key); q.set('dir', histSort.dir); }
    q.set('_', String(tick));
    return q.toString();
  }, [kw, typeFilter, sheetFilter, status, histSort, page, pageSize, tick]);

  const { data, loading, error } = useApi<ListResp>(`/api/config/platforms?${qs}`);
  const rows = data?.rows ?? [];

  // 顶部 Tab 按类型分类；顺序沿用 TYPES（9肖 → 8肖 → …），未在 TYPES 里的排最后
  const typeTabs = useMemo(() => {
    const raw = data?.types?.length ? data.types : TYPES;
    const order = [...TYPES, ...raw.filter((t) => !TYPES.includes(t))];
    return order.filter((t) => raw.includes(t));
  }, [data?.types]);

  // sheet 多选下拉：接口按当前类型返回可用 sheet；排序沿用 SHEET_ORDER
  const sheets = useMemo(() => {
    const raw = data?.sheets?.length ? data.sheets : SHEET_ORDER;
    return [
      ...SHEET_ORDER.filter((s) => raw.includes(s)),
      ...raw.filter((s) => !SHEET_ORDER.includes(s)),
    ];
  }, [data?.sheets]);

  const toggleFocus = async (p: PlatformRow) => {
    try {
      const r = await fetch(`/api/config/platforms/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plat_focus: p.plat_focus ? 0 : 1 }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { onToast(d.error || '更新失败'); return; }
      onToast(p.plat_focus ? '已取消重点关注' : '已设为重点关注');
      setTick((t) => t + 1);
    } catch (e) {
      onToast(String(e));
    }
  };
  const toggleHistSort = (key: HistSortKey) => {
    setPage(0);
    setHistSort((v) => {
      if (!v || v.key !== key) return { key, dir: 'desc' };
      return v.dir === 'desc' ? { key, dir: 'asc' } : null;
    });
  };
  return (
      <div className="dash-card">
        <div style={{ marginBottom: 12 }}>{pageTabs}</div>
        <div style={{ marginBottom: 10 }}>
          <PlatformTypeTabs
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setSheetFilter([]); setPage(0); }}
            types={typeTabs}
            focusCount={data?.focusCount}
          />
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <TextField
            size="small" placeholder="搜索平台/栏目名称" value={kw}
            onChange={(e) => { setKw(e.target.value); setPage(0); }}
            slotProps={{ input: { startAdornment: <SearchIcon sx={{ fontSize: 14, color: '#8a94a3', mr: '2px' }} /> } }}
            sx={{ ...filterFieldSx, width: { xs: '100%', sm: 180 } }}
          />
          <span className="pf-flabel">来源 sheet</span>
          <Select
            multiple
            size="small"
            displayEmpty
            value={sheetFilter}
            onChange={(e) => {
              const v = e.target.value;
              setSheetFilter(typeof v === 'string' ? v.split(',') : (v as string[]));
              setPage(0);
            }}
            renderValue={(selected) => {
              const arr = selected as string[];
              return arr.length ? arr.join('、') : '全部 sheet';
            }}
            sx={{ ...filterFieldSx, width: { xs: '100%', sm: 220 } }}
          >
            {sheets.map((s) => (
              <MenuItem key={s} value={s} dense>
                <Checkbox checked={sheetFilter.includes(s)} size="small" sx={{ p: 0, mr: 1 }} />
                {s}
              </MenuItem>
            ))}
          </Select>
          {sheetFilter.length > 0 && (
            <Button
              size="small"
              onClick={() => { setSheetFilter([]); setPage(0); }}
              sx={{ minWidth: 0, px: 1, fontSize: 12 }}
            >
              清空
            </Button>
          )}
          <span className="pf-flabel">状态</span>
          <div className="pill-row">
            <button className={`pill${status === '' ? ' active' : ''}`} onClick={() => { setStatus(''); setPage(0); }}>全部</button>
            <button className={`pill${status === '1' ? ' active' : ''}`} onClick={() => { setStatus(status === '1' ? '' : '1'); setPage(0); }}>启用</button>
            <button className={`pill${status === '0' ? ' active' : ''}`} onClick={() => { setStatus(status === '0' ? '' : '0'); setPage(0); }}>停用</button>
          </div>
          <Button size="small" variant="outlined" startIcon={<RefreshIcon />} onClick={() => setTick((t) => t + 1)}
            sx={{ ml: 'auto' }}>刷新</Button>
        </div>

        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        {loading && !data && <CircularProgress size={22} />}
        {data && (
          <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s' }}>
            <div className="pf-hint" style={{ margin: '0 0 10px' }}>
              共 {data.total} 个平台栏目
              {histSort ? ` · 按历史${histSort.key === 'histHit' ? '连中' : '连断'}${histSort.dir === 'desc' ? '降序' : '升序'}（全部数据）` : ''}
            </div>
            <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10 }}>
              <Table
                size="small"
                sx={{
                  width: '100%', minWidth: 1080, tableLayout: 'fixed',
                  '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                  '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                  '& th, & td': { px: 1.1, py: 0.65 },
                }}
              >
                <TableHead><TableRow>
                  <TableCell width="4%">ID</TableCell>
                  <TableCell width="5%">类型</TableCell>
                  <TableCell width="10%">平台名称</TableCell>
                  <TableCell width="10%">栏目名称</TableCell>
                  <TableCell width="8%">来源 sheet</TableCell>
                  <TableCell width="12%">网址地址</TableCell>
                  <TableCell width="6%">状态
                    <Tooltip title={
                      <span style={{ fontSize: 12, lineHeight: 1.7 }}>
                        <b>停用后立即隐藏</b>（启用立即恢复，历史数据不删除）：<br />
                        · 预测数据(录入) 列表/分组/日期条数<br />
                        · 生肖提取器、重点关注、平台优劣、历史比例<br />
                        · 自动采集：手动采集已入库历史、挂起区、采集监控、数据源候选<br />
                        · 预测数据录入的平台/栏目下拉<br />
                        并停止参与自动采集。平台信息列表仍可见（带停用标记）。
                      </span>
                    }>
                      <InfoOutlinedIcon sx={{ fontSize: 14, color: '#4f7fc0', cursor: 'help', ml: 0.3, verticalAlign: 'middle' }} />
                    </Tooltip>
                  </TableCell>
                  <TableCell width="8%" sx={{ whiteSpace: 'nowrap' }}>接口获取</TableCell>
                  <TableCell width="5%">排序
                    <Tooltip title={
                      <span style={{ fontSize: 12, lineHeight: 1.7 }}>
                        排序号：越小越靠前，空值排最后。<b>影响以下展示顺序</b>：<br />
                        · 平台信息列表（启用优先→排序号）<br />
                        · 自动采集·数据源列表（同平台+同来源内）<br />
                        · 预测数据(录入) 列表 + 平台/栏目下拉<br />
                        · 平台优劣的栏目顺序与【NN】序号<br />
                        · 历史比例、生肖提取器、重点关注
                      </span>
                    }>
                      <InfoOutlinedIcon sx={{ fontSize: 14, color: '#4f7fc0', cursor: 'help', ml: 0.3, verticalAlign: 'middle' }} />
                    </Tooltip>
                  </TableCell>
                  <TableCell width="8%" onClick={() => toggleHistSort('histHit')}
                    sx={{ cursor: 'pointer', userSelect: 'none' }}>
                    历史连中<SortMark active={histSort?.key === 'histHit'} dir={histSort?.dir ?? 'desc'} />
                  </TableCell>
                  <TableCell width="8%" onClick={() => toggleHistSort('histMiss')}
                    sx={{ cursor: 'pointer', userSelect: 'none' }}>
                    历史连断<SortMark active={histSort?.key === 'histMiss'} dir={histSort?.dir ?? 'desc'} />
                  </TableCell>
                  <TableCell width="6%" align="center">预测记录</TableCell>
                  <TableCell width="9%" sx={{ pr: 1.5 }}>更新时间</TableCell>
                  <TableCell width="9%" align="center" sx={{ pl: 1.5 }}>操作</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.id} hover>
                      <TableCell>{p.id}</TableCell>
                      <TableCell><CellChip text={p.plat_type} bg="#eef3fa" fg="#2f5fa8" /></TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_name}>{p.plat_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_predict_name}>{p.plat_predict_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.source_sheet || '—'}</TableCell>
                      <TableCell sx={{ maxWidth: 260, minWidth: 120 }}>
                        {p.plat_web_url ? (
                          <Tooltip title={p.plat_web_url}>
                            <a href={p.plat_web_url} target="_blank" rel="noreferrer"
                              style={{ display: 'block', fontSize: 11.5, color: '#2f5fa8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {p.plat_web_url}
                            </a>
                          </Tooltip>
                        ) : <span style={{ color: '#c0392b', fontSize: 11.5 }}>无网址</span>}
                      </TableCell>
                      <TableCell>
                        {p.plat_status === 1
                          ? <CellChip text="启用" bg="#d9f0d5" fg="#2e6b12" />
                          : <CellChip text="停用" bg="#e9ecef" fg="#6b7788" />}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {p.api_enabled === 1
                          ? <CellChip text="已开启" bg="#e8f0fe" fg="#2f5fa8" />
                          : <CellChip text="未开启" bg="#f3f5f8" fg="#8a94a3" />}
                      </TableCell>
                      <TableCell>{p.plat_sort_no ?? '—'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_hist_max_hit ?? ''}>{p.plat_hist_max_hit || '—'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_hist_max_miss ?? ''}>{p.plat_hist_max_miss || '—'}</TableCell>
                      <TableCell align="center">{p.prediction_count}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', pr: 1.5 }} title={fmtTime(p.updated_at)}>{fmtTime(p.updated_at)}</TableCell>
                      <TableCell align="center" sx={{ whiteSpace: 'nowrap', pl: 1.5 }}>
                        <Tooltip title="查看历史预测内容">
                          <IconButton size="small" onClick={() => onHist({ id: p.id, platform: p.plat_name, channel: p.plat_predict_name })}>
                            <HistoryIcon sx={{ fontSize: 17, color: '#4f7fc0' }} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={p.plat_focus ? '取消重点关注' : '设为重点关注'}>
                          <IconButton size="small" onClick={() => toggleFocus(p)}>
                            {p.plat_focus
                              ? <Star sx={{ fontSize: 17, color: '#f5a623' }} />
                              : <StarBorder sx={{ fontSize: 17, color: '#8a94a3' }} />}
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="编辑平台信息">
                          <IconButton size="small" onClick={() => onEdit(p.id)}><EditOutlined sx={{ fontSize: 17 }} /></IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && <TableRow><TableCell colSpan={13} align="center" sx={{ color: '#8a94a3', py: 3 }}>没有匹配的平台</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
            <TablePager
              total={data.total} page={page} pageSize={pageSize}
              onChange={(p, s) => { setPage(p); setPageSize(s); }}
            />
          </div>
        )}
      </div>
  );
}
