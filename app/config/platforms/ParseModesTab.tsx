'use client';
// 平台信息 · 解析方案批量配置
// 操作区筛选 + 勾选多个平台 → 统一设置采集配置中的 parse_modes。
// 下方左侧列表，右侧展示当前聚焦平台的完整配置，避免逐个进入编辑弹窗。
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, Chip, CircularProgress, Link, MenuItem, Select, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Tooltip,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import TablePager from '@/components/TablePager';
import { useApi } from '@/components/useApi';
import { PARSE_MODE_OPTIONS, normalizeParseModes, type ParseModeKey } from '@/lib/fetch/parseModes';
import { useConfirm } from '@/components/ConfirmProvider';

type Channel = {
  id: number; platName: string; channelName: string;
  predictType: string; sourceSheet: string;
  webUrl: string; effUrl: string;
  apiEnabled: boolean; apiMethod: string | null;
  urlKind: 'forum' | 'topic' | 'article' | 'gallery' | 'none';
  platStatus: number; contentLabel: string | null;
  parseModes: ParseModeKey[]; fetchTag: string | null; fetchMessage: string | null;
};

const TYPE_ORDER = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'];

const MODE_COLOR: Record<string, { bg: string; fg: string }> = {
  auto: { bg: '#e8f0fe', fg: '#2f5fa8' },
  zodiac_tolerant: { bg: '#e8f6ec', fg: '#1e8e4e' },
  forum_detail: { bg: '#fff3cd', fg: '#8a6100' },
  gallery_ocr: { bg: '#f1ecf9', fg: '#6a1b9a' },
  size_simple: { bg: '#e6f7f6', fg: '#13706a' },
  jiaye_animal: { bg: '#fff0e6', fg: '#a64b00' },
  skip: { bg: '#fdecea', fg: '#b23a3a' },
};

const compactFieldSx = {
  '& .MuiInputBase-root': { height: 30, fontSize: 12.5, color: '#3b4656', fontWeight: 400 },
  '& .MuiInputBase-input': {
    height: 30, padding: '0 8px', boxSizing: 'border-box',
    fontSize: 12.5, color: '#3b4656', fontWeight: 400,
    '&::placeholder': { color: '#8a94a3', opacity: 1 },
  },
  '& .MuiSelect-select': {
    height: '30px !important', padding: '0 26px 0 8px !important',
    display: 'flex', alignItems: 'center',
    fontSize: 12.5, color: '#3b4656', fontWeight: 400,
  },
} as const;

// 所有筛选下拉使用同一套文字样式，避免部分菜单项出现黑色大字/加粗
const filterMenuItemSx = {
  fontSize: 12.5,
  fontWeight: 400,
  color: '#3b4656',
  minHeight: 30,
} as const;

const modeLabel = (key: string) => PARSE_MODE_OPTIONS.find((m) => m.key === key)?.label ?? key;
const modeHint = (key: string) => PARSE_MODE_OPTIONS.find((m) => m.key === key)?.hint ?? '';

function MultiFilter({ value, options, placeholder, width, onChange }: {
  value: string[]; options: string[]; placeholder: string; width: number;
  onChange: (v: string[]) => void;
}) {
  return (
    <Select multiple size="small" displayEmpty value={value}
      renderValue={(sel) => {
        const arr = sel as string[];
        return arr.length
          ? <span style={{ fontSize: 12.5, fontWeight: 400, color: '#3b4656' }}>{arr.join('、')}</span>
          : <span style={{ fontSize: 12.5, fontWeight: 400, color: '#8a94a3' }}>{placeholder}</span>;
      }}
      onChange={(e) => onChange(e.target.value as string[])}
      sx={{ ...compactFieldSx, width, maxWidth: width }}>
      {options.map((x) => (
        <MenuItem key={x} value={x} dense sx={filterMenuItemSx}>
          <Checkbox size="small" checked={value.includes(x)} sx={{ p: 0, mr: 0.75 }} />{x}
        </MenuItem>
      ))}
    </Select>
  );
}

function ModeChips({ modes, ordered = false }: { modes: string[]; ordered?: boolean }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {modes.map((m, i) => {
        const c = MODE_COLOR[m] ?? { bg: '#f2f4f6', fg: '#6b7684' };
        return (
          <Tooltip key={`${m}-${i}`} title={modeHint(m)}>
            <span style={{
              display: 'inline-block', padding: '2px 8px', borderRadius: 10,
              fontSize: 11.5, lineHeight: '18px', background: c.bg, color: c.fg,
              whiteSpace: 'nowrap', border: `1px solid ${c.bg}`,
            }}>{ordered ? `${i + 1}. ` : ''}{modeLabel(m)}</span>
          </Tooltip>
        );
      })}
    </div>
  );
}

function InfoLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '68px minmax(0, 1fr)', gap: 8, alignItems: 'start' }}>
      <span style={{ fontSize: 12, color: '#8a94a3', lineHeight: '20px' }}>{label}</span>
      <div style={{ fontSize: 12.5, color: '#3b4656', minWidth: 0, lineHeight: '20px' }}>{children}</div>
    </div>
  );
}

export default function ParseModesTab() {
  const confirm = useConfirm();
  const [nonce, setNonce] = useState(0);
  const { data, loading, error } = useApi<{ channels: Channel[] }>(`/api/config/platforms/parse-modes?r=${nonce}`);
  const [q, setQ] = useState('');
  const [plat, setPlat] = useState<string[]>([]);
  const [type, setType] = useState<string[]>([]);
  const [sheet, setSheet] = useState<string[]>([]);
  const [platFilter, setPlatFilter] = useState<'all' | 'on' | 'off'>('all');
  const [apiFilter, setApiFilter] = useState<'all' | 'on' | 'off'>('all');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [batchModes, setBatchModes] = useState<ParseModeKey[]>(['auto']);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ msg: string; kind: 'success' | 'error' } | null>(null);

  const channels = useMemo(() => data?.channels ?? [], [data]);

  const plats = useMemo(() => [...new Set(channels.map((c) => c.platName))].sort((a, b) => a.localeCompare(b, 'zh')), [channels]);
  const types = useMemo(() => {
    const set = new Set(channels.map((c) => c.predictType));
    return [...TYPE_ORDER.filter((t) => set.has(t)), ...[...set].filter((t) => !TYPE_ORDER.includes(t))];
  }, [channels]);
  const sheets = useMemo(() => [...new Set(channels.map((c) => c.sourceSheet).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh')), [channels]);

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return channels.filter((c) => {
      if (kw && !c.platName.toLowerCase().includes(kw) && !c.channelName.toLowerCase().includes(kw)) return false;
      if (plat.length && !plat.includes(c.platName)) return false;
      if (type.length && !type.includes(c.predictType)) return false;
      if (sheet.length && !sheet.includes(c.sourceSheet)) return false;
      if (platFilter !== 'all' && c.platStatus !== (platFilter === 'on' ? 1 : 0)) return false;
      if (apiFilter !== 'all' && c.apiEnabled !== (apiFilter === 'on')) return false;
      return true;
    });
  }, [channels, q, plat, type, sheet, platFilter, apiFilter]);

  useEffect(() => { setPage(0); setSelectedIds([]); }, [q, plat, type, sheet, platFilter, apiFilter]);
  useEffect(() => {
    const max = Math.max(0, Math.ceil(shown.length / pageSize) - 1);
    setPage((p) => Math.min(p, max));
  }, [shown.length, pageSize]);

  const totalPages = Math.max(1, Math.ceil(shown.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pagedShown = shown.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const selectedSet = new Set(selectedIds);
  const allShownSelected = shown.length > 0 && shown.every((c) => selectedSet.has(c.id));
  const someShownSelected = shown.some((c) => selectedSet.has(c.id));
  const active = channels.find((c) => c.id === activeId) ?? channels.find((c) => selectedSet.has(c.id)) ?? null;

  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? shown.map((c) => c.id) : []);
    if (checked && activeId == null && shown[0]) setActiveId(shown[0].id);
  };

  const applyBatch = async () => {
    if (saving) return;
    if (!selectedIds.length) { setNotice({ msg: '请先勾选要设置解析方案的平台栏目', kind: 'error' }); return; }
    if (!batchModes.length) { setNotice({ msg: '请先选择目标解析方案', kind: 'error' }); return; }
    const text = batchModes.map((m, i) => `${i + 1}. ${modeLabel(m)}`).join(' → ');
    if (!await confirm(`确认将勾选的 ${selectedIds.length} 个平台栏目统一设置为：\n${text}\n\n将覆盖这些栏目原有的解析方案，确认写库？`)) return;
    setSaving(true);
    try {
      const r = await fetch('/api/config/platforms/parse-modes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, parseModes: batchModes }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setNotice({ msg: d.error || `保存失败（HTTP ${r.status}）`, kind: 'error' }); return; }
      setNotice({ msg: `已提交 ${selectedIds.length} 个栏目，实际变更 ${d.success ?? 0} 个`, kind: 'success' });
      setSelectedIds([]);
      setNonce(Date.now());
    } catch (e) {
      setNotice({ msg: e instanceof Error ? e.message : String(e), kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const resetFilters = () => {
    setQ(''); setPlat([]); setType([]); setSheet([]); setPlatFilter('all'); setApiFilter('all');
    setSelectedIds([]); setPage(0);
  };

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {/* 操作区 */}
      <div style={{ border: '1px solid #dfe6ef', borderRadius: 10, padding: '12px 14px', background: '#fbfcfe' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 9 }}>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#3b4656' }}>操作区</span>
          <span style={{ fontSize: 12, color: '#8a94a3' }}>
            筛出平台栏目 → 勾选多个 → 统一设置「采集配置 / 解析方案」。方案按所列顺序回退，第一个解析成功即停止。
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField size="small" placeholder="搜索平台 / 栏目" value={q} onChange={(e) => setQ(e.target.value)}
            slotProps={{ input: { startAdornment: <SearchIcon sx={{ fontSize: 14, color: '#8a94a3', mr: '2px' }} /> } }}
            sx={{ ...compactFieldSx, width: 180 }} />
          <MultiFilter value={plat} options={plats} placeholder="全部平台" width={150} onChange={setPlat} />
          <MultiFilter value={type} options={types} placeholder="全部类型" width={110} onChange={setType} />
          <MultiFilter value={sheet} options={sheets} placeholder="全部来源 sheet" width={160} onChange={setSheet} />
          <span className="pf-flabel">平台状态</span>
          <div className="pill-row">
            {([['all', '全部'], ['on', '启用'], ['off', '停用']] as const).map(([k, label]) => (
              <button key={k} className={`pill${platFilter === k ? ' active' : ''}`} onClick={() => setPlatFilter(k)}>{label}</button>
            ))}
          </div>
          <span className="pf-flabel">接口获取</span>
          <div className="pill-row">
            {([['all', '全部'], ['on', '已开启'], ['off', '未开启']] as const).map(([k, label]) => (
              <button key={k} className={`pill${apiFilter === k ? ' active' : ''}`} onClick={() => setApiFilter(k)}>{label}</button>
            ))}
          </div>
          <Button size="small" onClick={resetFilters} sx={{ minWidth: 0, px: 1, fontSize: 12 }}>重置</Button>
        </div>

        <div style={{
          marginTop: 10, paddingTop: 10, borderTop: '1px dashed #dfe6ef',
          display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center',
        }}>
          <span className="pf-flabel" style={{ marginLeft: 0 }}>目标解析方案</span>
          <Select multiple size="small" displayEmpty value={batchModes}
            onChange={(e) => setBatchModes(e.target.value as ParseModeKey[])}
            renderValue={(sel) => {
              const arr = sel as ParseModeKey[];
              return arr.length
                ? <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, fontWeight: 400, color: '#3b4656' }}>{arr.map((m, i) => `${i + 1}.${modeLabel(m)}`).join(' → ')}</span>
                : <span style={{ fontSize: 12.5, fontWeight: 400, color: '#8a94a3' }}>请选择解析方案</span>;
            }}
            sx={{ ...compactFieldSx, width: 390 }}>
            {PARSE_MODE_OPTIONS.map((m) => (
              <MenuItem key={m.key} value={m.key} sx={{ ...filterMenuItemSx, alignItems: 'flex-start', py: 0.75 }}>
                <Checkbox size="small" checked={batchModes.includes(m.key)} sx={{ p: 0, mr: 0.75, mt: '1px' }} />
                <span>
                  <span style={{ display: 'block', fontSize: 12.5, fontWeight: 400, color: '#3b4656' }}>{m.label}</span>
                  <span style={{ display: 'block', fontSize: 11.5, fontWeight: 400, color: '#8a94a3', whiteSpace: 'normal' }}>{m.hint}</span>
                </span>
              </MenuItem>
            ))}
          </Select>
          <Tooltip title="全选当前筛选结果中的全部平台栏目（含分页）">
            <Button size="small" variant="outlined" onClick={() => toggleAll(true)} disabled={!shown.length}
              sx={{ fontSize: 12, textTransform: 'none' }}>全选筛选结果</Button>
          </Tooltip>
          <Button size="small" onClick={() => setSelectedIds([])} disabled={!selectedIds.length}
            sx={{ fontSize: 12, minWidth: 0, textTransform: 'none' }}>清空勾选</Button>
          <Button size="small" variant="contained" onClick={applyBatch} disabled={saving || !selectedIds.length || !batchModes.length}
            startIcon={saving ? <CircularProgress size={13} color="inherit" /> : undefined}
            sx={{ fontSize: 12, textTransform: 'none', ml: 'auto' }}>
            {saving ? '保存中…' : `应用到勾选平台（${selectedIds.length}）`}
          </Button>
        </div>
      </div>

      {notice && (
        <Alert severity={notice.kind} sx={{ py: 0, minHeight: 32, alignItems: 'center', '& .MuiAlert-message': { py: 0.4, fontSize: 12 } }}
          onClose={() => setNotice(null)}>{notice.msg}</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}

      {/* 列表区 + 右侧详情 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 12, alignItems: 'start' }}>
        <div style={{ border: '1px solid #e0e6ef', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
          <div style={{ padding: '9px 12px', borderBottom: '1px solid #e8edf4', display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>平台信息列表区</span>
            <span style={{ fontSize: 11.5, color: '#8a94a3' }}>共 {shown.length} 个栏目 · 已勾选 {selectedIds.length} 个</span>
            {loading && <CircularProgress size={14} />}
          </div>
          <div style={{ overflow: 'auto' }}>
            <Table size="small" sx={{
              width: '100%', minWidth: 720,
              '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12 },
              '& td': { fontSize: 12, color: '#4a5563' },
              '& th, & td': { px: 1, py: 0.6 },
            }}>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" width={42}>
                    <Tooltip title="全选当前筛选结果中的全部平台栏目（含分页）">
                      <span>
                        <Checkbox size="small" checked={allShownSelected}
                          indeterminate={someShownSelected && !allShownSelected}
                          disabled={!shown.length}
                          onChange={(e) => toggleAll(e.target.checked)} />
                      </span>
                    </Tooltip>
                  </TableCell>
                  <TableCell>平台 / 栏目</TableCell>
                  <TableCell width={64}>类型</TableCell>
                  <TableCell width={100}>来源 sheet</TableCell>
                  <TableCell width={70}>平台状态</TableCell>
                  <TableCell width={76}>接口获取</TableCell>
                  <TableCell>当前解析方案</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pagedShown.map((c) => {
                  const modes = normalizeParseModes(c.parseModes);
                  return (
                    <TableRow key={c.id} hover selected={active?.id === c.id}
                      onClick={() => setActiveId(c.id)} sx={{ cursor: 'pointer' }}>
                      <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                        <Checkbox size="small" checked={selectedSet.has(c.id)}
                          onChange={(e) => {
                            setActiveId(c.id);
                            setSelectedIds((prev) => e.target.checked ? [...new Set([...prev, c.id])] : prev.filter((id) => id !== c.id));
                          }} />
                      </TableCell>
                      <TableCell sx={{ maxWidth: 240 }}>
                        <div style={{ fontWeight: 600, color: '#3b4656', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.platName}>
                          {c.platName}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#8a94a3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.channelName}>
                          {c.channelName}
                        </div>
                      </TableCell>
                      <TableCell><Chip size="small" label={c.predictType} sx={{ height: 21, fontSize: 11, bgcolor: '#eef3fa', color: '#2f5fa8' }} /></TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={c.sourceSheet}>{c.sourceSheet || '—'}</TableCell>
                      <TableCell>
                        <Chip size="small" label={c.platStatus === 1 ? '启用' : '停用'}
                          sx={{ height: 21, fontSize: 11, bgcolor: c.platStatus === 1 ? '#d9f0d5' : '#e9ecef', color: c.platStatus === 1 ? '#2e6b12' : '#6b7788' }} />
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label={c.apiEnabled ? '已开启' : '未开启'}
                          sx={{ height: 21, fontSize: 11, bgcolor: c.apiEnabled ? '#e8f0fe' : '#f3f5f8', color: c.apiEnabled ? '#2f5fa8' : '#8a94a3' }} />
                      </TableCell>
                      <TableCell sx={{ minWidth: 160 }}>
                        <Tooltip title={modes.map((m, i) => `${i + 1}. ${modeLabel(m)}`).join(' → ')}>
                          <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {modes.map(modeLabel).join(' → ')}
                          </span>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!shown.length && (
                  <TableRow><TableCell colSpan={7} align="center" sx={{ color: '#8a94a3', py: 4 }}>没有匹配的平台栏目</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <TablePager total={shown.length} page={safePage} pageSize={pageSize} pageSizeOptions={[20, 50, 100, 200]}
            onChange={(p, s) => { setPage(p); setPageSize(s); }} />
        </div>

        <aside style={{ position: 'sticky', top: 12 }}>
          <div style={{ border: '1px solid #e0e6ef', borderRadius: 10, background: '#fff', padding: '12px 14px' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656', marginBottom: 2 }}>选中平台信息展示</div>
            <div style={{ fontSize: 11.5, color: '#8a94a3', marginBottom: 10 }}>点击左侧行或勾选后查看</div>
            {active ? (
              <div style={{ display: 'grid', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#2f3a46' }}>{active.platName}</div>
                  <div style={{ fontSize: 12, color: '#7b8794' }}>{active.channelName}</div>
                </div>
                <InfoLine label="类型">{active.predictType}</InfoLine>
                <InfoLine label="来源">{active.sourceSheet || '—'}</InfoLine>
                <InfoLine label="平台状态">
                  <Chip size="small" label={active.platStatus === 1 ? '启用' : '停用'}
                    sx={{ height: 20, fontSize: 11, bgcolor: active.platStatus === 1 ? '#d9f0d5' : '#e9ecef', color: active.platStatus === 1 ? '#2e6b12' : '#6b7788' }} />
                </InfoLine>
                <InfoLine label="接口">
                  <Chip size="small" label={active.apiEnabled ? '已开启' : '未开启'}
                    sx={{ height: 20, fontSize: 11, bgcolor: active.apiEnabled ? '#e8f0fe' : '#f3f5f8', color: active.apiEnabled ? '#2f5fa8' : '#8a94a3' }} />
                </InfoLine>
                <InfoLine label="栏目名">{active.contentLabel || '—'}</InfoLine>
                <InfoLine label="地址">
                  {active.effUrl
                    ? <Link href={active.effUrl} target="_blank" rel="noreferrer" sx={{ fontSize: 11.5, wordBreak: 'break-all' }}>{active.effUrl}</Link>
                    : <span style={{ color: '#b23a3a' }}>无网址</span>}
                </InfoLine>
                <div style={{ borderTop: '1px dashed #e5eaf1', paddingTop: 8 }}>
                  <div style={{ fontSize: 11.5, color: '#8a94a3', marginBottom: 5 }}>当前解析方案（执行顺序）</div>
                  <ModeChips modes={normalizeParseModes(active.parseModes)} ordered />
                </div>
                {active.fetchMessage && (
                  <InfoLine label="最近结果"><span style={{ color: '#7b8794' }}>{active.fetchMessage}</span></InfoLine>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: '#8a94a3', lineHeight: 1.8 }}>
                暂未选中平台。<br />可点击左侧任意行查看该平台当前解析方案。
              </div>
            )}
          </div>

          <div style={{ border: '1px solid #e0e6ef', borderRadius: 10, background: '#fbfcfe', padding: '10px 14px', marginTop: 10 }}>
            <div style={{ fontSize: 11.5, color: '#8a94a3', marginBottom: 5 }}>待应用方案</div>
            {batchModes.length ? <ModeChips modes={batchModes} ordered /> : <span style={{ fontSize: 12, color: '#b23a3a' }}>未选择</span>}
            <div style={{ fontSize: 11.5, color: '#8a94a3', marginTop: 6 }}>将应用到 {selectedIds.length} 个平台栏目</div>
          </div>
        </aside>
      </div>
    </div>
  );
}
