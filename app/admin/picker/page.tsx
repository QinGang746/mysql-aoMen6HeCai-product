'use client';
// 数据维护 · 挑码工具：像计算器一样选条件，实时算出同时满足的号码。
// 规则：同一分类内多选 = OR；不同分类之间 = AND；复合 = 生肖 AND 波色（可多条，条间 OR）；空分类不限制。
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, MenuItem, Select, Snackbar, Stack, Tab, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import RestartAlt from '@mui/icons-material/RestartAlt';
import ContentCopy from '@mui/icons-material/ContentCopy';
import BookmarkAddOutlined from '@mui/icons-material/BookmarkAddOutlined';
import Delete from '@mui/icons-material/Delete';
import CompareArrows from '@mui/icons-material/CompareArrows';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import TablePager from '@/components/TablePager';
import { BLOCK_TABS_SX } from '@/components/PlatformTypeTabs';
import SchemeCompareDialog from './SchemeCompareDialog';
import CostCalcPanel from '@/components/decision/CostCalcPanel';
import { SOFT_HEX } from '@/lib/util';
import { lunarYearOf } from '@/lib/lotteryMap';
import { localToday } from '@/lib/dates';
import { copyText } from '@/lib/clipboard';
import { useConfirm } from '@/components/ConfirmProvider';
import {
  EMPTY_PICK_CONDITIONS, conditionSummary, countConditions, coverageOf, filterPickAny, filterPickNumbers, numbersText,
  parseNumberText, type PickConditions, type PickNumber,
} from '@/lib/picker';

type Data = {
  years: number[]; currentYear: number; defaultYear: number; year: number;
  yearZodiac: Record<string, string>; rows: PickNumber[];
};

type Scheme = {
  id: number; name: string; lunarYear: number; conditions: PickConditions;
  numbers: number[]; count: number; anyNumbers: number[]; anyCount: number; createdAt: string;
  ownerId: number; ownerName: string; isOwner: boolean; isShared: boolean;
};

const ZODIACS = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
const COLORS = ['红', '蓝', '绿'];
const SIZES = ['大', '小'];
const PARITIES = ['单', '双'];
const WUXING = ['金', '木', '水', '火', '土'];
const HEADS = [0, 1, 2, 3, 4];
const TAILS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
// 合并号码区固定高度：用 49 个占位号码撑出「满码」高度，避免勾选变化时下方列表跳动
const GHOST_NUMS = Array.from({ length: 49 }, (_, i) => i + 1);
// 覆盖区固定高度：波色单色最多 17 码（红），五行单个最多 12 码；用占位撑满
const COV_COLOR_GHOST = 17;
const COV_WUXING_GHOST = 12;

const BALL_COLOR: Record<string, { bg: string; fg: string }> = SOFT_HEX;

// 紧凑提示条：缩小上下留白与图标尺寸
const ALERT_SX = {
  py: 0.25, minHeight: 0, alignItems: 'center', fontSize: 12.5,
  '& .MuiAlert-icon': { fontSize: 16, py: 0, mr: 1 },
  '& .MuiAlert-message': { py: 0.25 },
} as const;

function toggleValue<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function Ball({ n }: { n: PickNumber }) {
  const c = BALL_COLOR[n.color] ?? { bg: '#dfe3e8', fg: '#3b4656' };
  return (
    <Tooltip title={`${n.label} · ${n.zodiac} · ${n.color}波 · ${n.wuxing || '五行未配置'} · ${n.size} · ${n.parity} · ${n.head}头${n.tail}尾`}>
      <div className="pick-ball" style={{ background: c.bg, color: c.fg }}>
        <b>{n.label}</b>
        <small>{n.zodiac}{n.wuxing ? `·${n.wuxing}` : ''}</small>
      </div>
    </Tooltip>
  );
}

export default function PickerPage() {
  const confirm = useConfirm();
  const { permissions } = useAuth();
  const canSchemes = permissions.includes('admin.picker.schemes');
  // 默认选中今天所属的农历年（春节前会落到上一农历年）
  const [qYear, setQYear] = useState(() => lunarYearOf(localToday()));
  const { data, loading, error } = useApi<Data>(`/api/admin/picker${qYear ? `?year=${qYear}` : ''}`);
  const [cond, setCond] = useState<PickConditions>(EMPTY_PICK_CONDITIONS);
  const [comboZ, setComboZ] = useState<string[]>([]);
  const [comboC, setComboC] = useState<string[]>([]);
  const [snack, setSnack] = useState('');
  const [schemeTick, setSchemeTick] = useState(0);
  const { data: schemeData } = useApi<{ schemes: Scheme[] }>(canSchemes ? `/api/admin/picker/schemes?r=${schemeTick}` : null);
  const [schemeName, setSchemeName] = useState('');
  const [savingScheme, setSavingScheme] = useState(false);
  const [selSchemes, setSelSchemes] = useState<number[]>([]);
  const [mergeMode, setMergeMode] = useState<'union' | 'intersect'>('union');
  const [tab, setTab] = useState<'pick' | 'schemes' | 'organize' | 'cost'>('pick');
  const [orgRaw, setOrgRaw] = useState('');
  const [org, setOrg] = useState<{ numbers: number[]; unique: number[]; invalid: number } | null>(null);
  const [orgSort, setOrgSort] = useState<'asc' | 'desc'>('asc');
  const [schemePage, setSchemePage] = useState(0);
  const [schemePageSize, setSchemePageSize] = useState(10);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  const schemes = schemeData?.schemes ?? [];
  // 页内 Tab 权限：没有权限的 Tab 不显示；当前 Tab 不在允许列表时自动落到第一个可用 Tab
  const TABS = [
    { key: 'pick' as const, label: '挑码工具', perm: 'admin.picker.pick' },
    { key: 'schemes' as const, label: `收藏方案（${schemes.length}）`, perm: 'admin.picker.schemes' },
    { key: 'organize' as const, label: '号码整理', perm: 'admin.picker.organize' },
    { key: 'cost' as const, label: '成本测算', perm: 'admin.picker.cost' },
  ];
  const allowedTabs = TABS.filter((t) => permissions.includes(t.perm));
  const activeTab = allowedTabs.some((t) => t.key === tab) ? tab : (allowedTabs[0]?.key ?? 'pick');
  const canCompare = permissions.includes('admin.picker.compare');
  const canCost = permissions.includes('admin.picker.cost');
  const [costKeys, setCostKeys] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!canCost) { setCostKeys(new Set()); return; }
    let alive = true;
    fetch('/api/system/cost-calc/keys?sourceType=scheme', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (alive) setCostKeys(new Set(Array.isArray(d?.keys) ? d.keys : [])); })
      .catch(() => {});
    return () => { alive = false; };
  }, [canCost, schemeTick]);
  const toggleSchemeCost = async (s: Scheme) => {
    const key = String(s.id);
    const prev = new Set(costKeys);
    const has = prev.has(key);
    const next = new Set(prev);
    if (has) next.delete(key); else next.add(key);
    setCostKeys(next);
    try {
      const covered = (s.numbers?.length ? s.numbers : s.anyNumbers) ?? [];
      if (!covered.length) throw new Error('该方案没有号码');
      const res = has
        ? await fetch(`/api/system/cost-calc/rows?sourceType=scheme&sourceKey=${key}`, { method: 'DELETE' })
        : await fetch('/api/system/cost-calc/rows', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sourceType: 'scheme', sourceKey: key, sourceName: s.name,
              payload: {
                numbers: covered, anyNumbers: s.anyNumbers ?? [], title: s.name,
                dimension: '收藏方案', date: String(s.createdAt).slice(0, 10),
                note: `${s.ownerName || '—'} · ${s.lunarYear}年`,
              },
              calcDate: localToday(), stake: 10, odds: 47, betMode: 'buy',
            }),
          });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error || '操作失败');
      setSnack(has ? '已移出成本测算' : '已加入成本测算');
    } catch (e: any) {
      setCostKeys(prev);
      setSnack(e?.message || '操作失败');
    }
  };
  const pickedSchemes = useMemo(() => schemes.filter((s) => selSchemes.includes(s.id)), [schemes, selSchemes]);
  const mergeOf = (numsOf: (s: Scheme) => number[]) => {
    if (!pickedSchemes.length) return [] as number[];
    if (mergeMode === 'union') return [...new Set(pickedSchemes.flatMap(numsOf))].sort((a, b) => a - b);
    // 交集：号码需出现在每一个勾选方案中
    const [first, ...rest] = pickedSchemes;
    const others = rest.map((s) => new Set(numsOf(s)));
    return numsOf(first).filter((n) => others.every((set) => set.has(n))).sort((a, b) => a - b);
  };
  const mergedPrecise = useMemo(() => mergeOf((s) => s.numbers ?? []), [pickedSchemes, mergeMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const mergedAny = useMemo(() => mergeOf((s) => s.anyNumbers ?? []), [pickedSchemes, mergeMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // 列表分页（客户端，最多 500 条）
  const schemePageCount = Math.max(1, Math.ceil(schemes.length / schemePageSize));
  useEffect(() => {
    if (schemePage > schemePageCount - 1) setSchemePage(schemePageCount - 1);
  }, [schemePage, schemePageCount]);
  const shownSchemes = schemes.slice(schemePage * schemePageSize, (schemePage + 1) * schemePageSize);
  const pageIds = shownSchemes.map((s) => s.id);
  const allPageSel = pageIds.length > 0 && pageIds.every((id) => selSchemes.includes(id));
  const somePageSel = pageIds.some((id) => selSchemes.includes(id));
  const togglePageSel = () => {
    setSelSchemes((x) => (allPageSel
      ? x.filter((id) => !pageIds.includes(id))
      : [...new Set([...x, ...pageIds])]));
  };
  const bulkDelete = async () => {
    if (!selSchemes.length) { setSnack('请先勾选要删除的方案'); return; }
    const ownIds = selSchemes.filter((id) => schemes.find((s) => s.id === id)?.isOwner);
    if (!ownIds.length) { setSnack('共享方案只有创建者可以删除'); return; }
    if (!await confirm(`删除选中的 ${ownIds.length} 个自己的方案？${ownIds.length < selSchemes.length ? '（共享方案已跳过）' : ''}删除后不可恢复。`, { danger: true })) return;
    setBulkDeleting(true);
    try {
      const r = await fetch('/api/admin/picker/schemes/bulk', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ownIds }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setSnack(d.error || '批量删除失败'); return; }
      setSnack(`已删除 ${d.deleted} 个方案`);
      setSelSchemes([]);
      setSchemeTick((t) => t + 1);
    } catch (e) {
      setSnack(String(e));
    } finally {
      setBulkDeleting(false);
    }
  };

  const saveScheme = async () => {
    const name = schemeName.trim();
    if (!name) { setSnack('请先填写方案名称'); return; }
    if (!condCount) { setSnack('请先选择条件，再保存方案'); return; }
    setSavingScheme(true);
    try {
      const r = await fetch('/api/admin/picker/schemes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, year: selectedYear, conditions: cond }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setSnack(d.error || '保存失败'); return; }
      setSnack(`已保存方案「${name}」：精准 ${d.count} 码 / 备选 ${d.anyCount ?? 0} 码`);
      setSchemeName('');
      setSchemeTick((t) => t + 1);
    } catch (e) {
      setSnack(String(e));
    } finally {
      setSavingScheme(false);
    }
  };

  const deleteScheme = async (s: Scheme) => {
    if (!await confirm(`删除方案「${s.name}」？删除后不可恢复。`, { danger: true })) return;
    try {
      const r = await fetch(`/api/admin/picker/schemes/${s.id}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setSnack(d.error || '删除失败'); return; }
      setSelSchemes((x) => x.filter((id) => id !== s.id));
      setSnack(`已删除方案「${s.name}」`);
      setSchemeTick((t) => t + 1);
    } catch (e) {
      setSnack(String(e));
    }
  };

  const toggleShare = async (s: Scheme) => {
    if (!s.isOwner) return;
    try {
      const r = await fetch(`/api/admin/picker/schemes/${s.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isShared: !s.isShared }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setSnack(d.error || '操作失败'); return; }
      setSnack(d.isShared ? `已共享方案「${s.name}」` : `已取消共享「${s.name}」`);
      setSchemeTick((t) => t + 1);
    } catch (e) { setSnack(String(e)); }
  };

  const loadScheme = (s: Scheme) => {
    setQYear(s.lunarYear);
    setCond({
      ...EMPTY_PICK_CONDITIONS, ...s.conditions,
      combos: Array.isArray(s.conditions?.combos) ? s.conditions.combos : [],
    });
    setComboZ([]); setComboC([]);
    setTab('pick');
    setSnack(`已载入方案「${s.name}」，可继续调整条件`);
  };

  const schemeSummary = (s: Scheme) =>
    conditionSummary(s.conditions).map((x) => `${x.label}：${x.values.join('、')}`).join('；') || '无条件';

  const rows = data?.rows ?? [];
  const selectedYear = data && data.years.includes(qYear) ? qYear : (data?.year ?? qYear);
  const pickByNumber = useMemo(() => new Map(rows.map((r) => [r.number, r])), [rows]);
  const orgSorted = useMemo(() => [...(org?.unique ?? [])].sort((a, b) => orgSort === 'asc' ? a - b : b - a), [org, orgSort]);
  const orgBalls = useMemo(() => orgSorted.map((n) => pickByNumber.get(n)).filter((x): x is PickNumber => !!x), [orgSorted, pickByNumber]);
  const orgCoverage = useMemo(() => coverageOf(rows, org?.unique ?? []), [rows, org]);
  // 右侧覆盖区优先用精准号码；精准为空时自动改用备选号码
  const coverageNumbers = mergedPrecise.length ? mergedPrecise : mergedAny;
  const coverageLabel = mergedPrecise.length || !mergedAny.length ? '精准号码' : '备选号码';
  const schemeCoverage = useMemo(() => coverageOf(rows, coverageNumbers), [rows, coverageNumbers]);
  const orgNumChip = (label: string) => {
    const r = pickByNumber.get(Number(label));
    const c = SOFT_HEX[r?.color ?? ''] ?? { bg: '#eef1f5', fg: '#3b4656' };
    return <span key={label} style={{ background: c.bg, color: c.fg }}>{label}</span>;
  };

  const result = useMemo(() => filterPickNumbers(rows, cond), [rows, cond]);
  const anyResult = useMemo(() => filterPickAny(rows, cond), [rows, cond]);
  const total = rows.length || 49;
  const pct = total ? (result.length / total) * 100 : 0;
  const summary = conditionSummary(cond);
  const condCount = countConditions(cond);

  const reset = () => { setCond(EMPTY_PICK_CONDITIONS); setComboZ([]); setComboC([]); };
  const removeCond = (key: string) => {
    if (key.startsWith('combo:')) {
      const i = Number(key.slice(6));
      setCond((c) => ({ ...c, combos: c.combos.filter((_, j) => j !== i) }));
      return;
    }
    setCond((c) => ({ ...c, [key]: [] } as PickConditions));
  };
  const addCombo = () => {
    if (!comboZ.length || !comboC.length) { setSnack('复合条件请同时选择生肖和波色'); return; }
    setCond((c) => ({ ...c, combos: [...c.combos, { zodiac: [...comboZ], color: [...comboC] }] }));
    setComboZ([]); setComboC([]);
  };
  const copy = async (list: PickNumber[], label: string) => {
    const ok = await copyText(numbersText(list));
    setSnack(ok ? `已复制${label} ${list.length} 个号码` : '复制失败，请手动选择号码');
  };
  // 合并号码 → 当前农历年的号码属性（球样式与挑码 Tab 一致）
  const ballsOf = (nums: number[]) => nums
    .map((n) => pickByNumber.get(n))
    .filter((x): x is PickNumber => !!x);
  const copyMerged = (nums: number[], label: string) => {
    const list = ballsOf(nums);
    if (list.length) void copy(list, label);
  };
  const runOrganize = (text = orgRaw) => { setOrg(parseNumberText(text)); };
  const fillOrganize = (list: PickNumber[]) => {
    const t = numbersText(list);
    setOrgRaw(t);
    setOrg(parseNumberText(t));
  };
  const copyOrganized = async () => {
    if (!orgSorted.length) return;
    const ok = await copyText(orgSorted.map((n) => String(n).padStart(2, '0')).join(','));
    setSnack(ok ? `已复制整理结果 ${orgSorted.length} 个号码` : '复制失败，请手动选择号码');
  };

  // 复用小色块按钮
  const pill = (label: React.ReactNode, on: boolean, onClick: () => void, key?: string | number) => (
    <button key={key ?? String(label)} type="button" className={`ins-toggle ${on ? 'on' : ''}`}
      onClick={onClick} style={{ height: 27, fontSize: 12, padding: '0 9px', flex: 'none', borderRadius: 6 }}>{label}</button>
  );

  if (loading && !data) return <Box className="ins-page" sx={{ p: 5, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <Box className="ins-page"><Alert severity="error">{error}</Alert></Box>;
  if (!data) return null;

  return (
    <div className="ins-page picker-page">
      <div className="pick-head" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Typography component="h1" sx={{ fontSize: 18, fontWeight: 700, color: '#2f3a4a' }}>挑码工具</Typography>
        <Typography sx={{ fontSize: 12, color: '#8a94a3' }}>
          {activeTab === 'cost' ? '把信号/收藏方案加入后，按覆盖号码注数 × 单注计算成本与命中盈亏。' : '先选条件，下面会实时显示符合条件的号码。'}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {activeTab !== 'cost' && (
          <>
            <span style={{ fontSize: 12, color: '#6b7788' }}>农历年</span>
            <Select size="small" value={selectedYear} onChange={(e) => setQYear(Number(e.target.value))}
              sx={{ height: 30, fontSize: 12.5, minWidth: 150 }}>
              {data.years.map((y) => <MenuItem key={y} value={y} sx={{ fontSize: 12.5 }}>{y}（{data.yearZodiac[y]}年）</MenuItem>)}
            </Select>
          </>
        )}
        {activeTab === 'pick' && canSchemes && (
          <>
            <TextField size="small" placeholder="方案名称（如：红波九肖）" value={schemeName}
              onChange={(e) => setSchemeName(e.target.value.slice(0, 60))}
              onKeyDown={(e) => { if (e.key === 'Enter') void saveScheme(); }}
              sx={{ width: { xs: '100%', sm: 190 }, '& .MuiInputBase-root': { height: 30, fontSize: 12.5 } }} />
            <Button size="small" variant="outlined" startIcon={savingScheme ? <CircularProgress size={14} /> : <BookmarkAddOutlined />}
              disabled={savingScheme || !condCount} onClick={saveScheme} sx={{ textTransform: 'none' }}>保存方案</Button>
          </>
        )}
        {activeTab !== 'cost' && (
          <Button size="small" startIcon={<RestartAlt />} disabled={!condCount} onClick={reset} sx={{ textTransform: 'none' }}>重置</Button>
        )}
      </div>

      {allowedTabs.length ? (
        <Tabs value={activeTab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={BLOCK_TABS_SX}>
          {allowedTabs.map((t) => <Tab key={t.key} value={t.key} label={t.label} />)}
        </Tabs>
      ) : (
        <Alert severity="warning" sx={ALERT_SX}>没有「挑码工具」的任何页内权限，请联系超管在「权限配置 → 挑码工具」中开通。</Alert>
      )}

      {activeTab === 'pick' && (<>
      {/* 条件区：计算器按键式（视觉上排在结果区下方，见 .picker-page 的 flex order） */}
      <section className="ins-card pick-cond">
        <div className="ins-card-head">
          <h2>选条件</h2>
          <span className="ins-muted">空分类 = 不限；当前 {condCount} 个条件</span>
        </div>
        <div className="pick-cats">
          <div className="pick-cat">
            <div className="pick-cat-head">生肖<span>多选取并集</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, zodiac: ZODIACS.filter((z) => !c.zodiac.includes(z)) }))}>反选</button></div>
            <div className="pick-keys">{ZODIACS.map((z) => pill(z, cond.zodiac.includes(z), () => setCond((c) => ({ ...c, zodiac: toggleValue(c.zodiac, z) })), z))}</div>
          </div>
          <div className="pick-cat">
            <div className="pick-cat-head">波色<span>红 / 蓝 / 绿</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, color: COLORS.filter((v) => !c.color.includes(v)) }))}>反选</button></div>
            <div className="pick-keys">{COLORS.map((v) => pill(v, cond.color.includes(v), () => setCond((c) => ({ ...c, color: toggleValue(c.color, v) })), v))}</div>
          </div>
          <div className="pick-cat">
            <div className="pick-cat-head">大小<span>01-24 小，25-49 大</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, size: SIZES.filter((v) => !c.size.includes(v)) }))}>反选</button></div>
            <div className="pick-keys">{SIZES.map((v) => pill(v, cond.size.includes(v), () => setCond((c) => ({ ...c, size: toggleValue(c.size, v) })), v))}</div>
          </div>
          <div className="pick-cat">
            <div className="pick-cat-head">单双<span>按号码奇偶</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, parity: PARITIES.filter((v) => !c.parity.includes(v)) }))}>反选</button></div>
            <div className="pick-keys">{PARITIES.map((v) => pill(v, cond.parity.includes(v), () => setCond((c) => ({ ...c, parity: toggleValue(c.parity, v) })), v))}</div>
          </div>
          <div className="pick-cat">
            <div className="pick-cat-head">五行<span>{data.year} 年对照</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, wuxing: WUXING.filter((v) => !c.wuxing.includes(v)) }))}>反选</button></div>
            <div className="pick-keys">{WUXING.map((v) => pill(v, cond.wuxing.includes(v), () => setCond((c) => ({ ...c, wuxing: toggleValue(c.wuxing, v) })), v))}</div>
          </div>
          <div className="pick-cat">
            <div className="pick-cat-head">头数<span>十位</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, head: HEADS.filter((v) => !c.head.includes(v)) }))}>反选</button></div>
            <div className="pick-keys">{HEADS.map((v) => pill(`${v}头`, cond.head.includes(v), () => setCond((c) => ({ ...c, head: toggleValue(c.head, v) })), v))}</div>
          </div>
          <div className="pick-cat">
            <div className="pick-cat-head">尾数<span>个位</span><button type="button" className="pick-invert" title="反选（未选任何内容时 = 全选）" onClick={() => setCond((c) => ({ ...c, tail: TAILS.filter((v) => !c.tail.includes(v)) }))}>反选</button></div>
            <div className="pick-keys">{TAILS.map((v) => pill(`${v}尾`, cond.tail.includes(v), () => setCond((c) => ({ ...c, tail: toggleValue(c.tail, v) })), v))}</div>
          </div>
          <div className="pick-cat pick-cat-wide">
            <div className="pick-cat-head">复合条件<span>生肖 AND 波色；可添加多条，条间取并集</span></div>
            <div className="pick-keys" style={{ marginBottom: 6 }}>
              <span style={{ fontSize: 11.5, color: '#6b7788', width: 34 }}>生肖</span>
              {ZODIACS.map((z) => pill(z, comboZ.includes(z), () => setComboZ((x) => toggleValue(x, z)), `cz-${z}`))}
            </div>
            <div className="pick-keys">
              <span style={{ fontSize: 11.5, color: '#6b7788', width: 34 }}>波色</span>
              {COLORS.map((v) => pill(v, comboC.includes(v), () => setComboC((x) => toggleValue(x, v)), `cc-${v}`))}
              <Button size="small" variant="outlined" onClick={addCombo} disabled={!comboZ.length || !comboC.length}
                sx={{ height: 26, fontSize: 12, textTransform: 'none', ml: 1 }}>添加组合</Button>
            </div>
            {cond.combos.length > 0 && (
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
                {cond.combos.map((x, i) => (
                  <Chip key={i} size="small" label={`生肖 ${x.zodiac.join('、')} × 波色 ${x.color.join('、')}`}
                    onDelete={() => setCond((c) => ({ ...c, combos: c.combos.filter((_, j) => j !== i) }))}
                    sx={{ fontSize: 11.5, height: 24 }} />
                ))}
              </Stack>
            )}
          </div>
        </div>
      </section>

      {/* 结果区（视觉上排在最上面） */}
      <section className="ins-card pick-result">
        <div className="ins-card-head">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <h2>精准号码（同时满足所有条件）</h2>
          </div>
          <span style={{ fontSize: 13, color: '#2f3a4a' }}>
            命中 <b style={{ color: result.length ? '#2e7d5b' : '#b23a3a', fontSize: 16 }}>{result.length}</b> / {total} 码
            <span className="ins-muted" style={{ marginLeft: 8 }}>覆盖 {pct.toFixed(1)}%</span>
          </span>
          <div className="ins-toolbar">
            <Button size="small" startIcon={<ContentCopy />} disabled={!result.length} onClick={() => { void copy(result, '精准号码'); }} sx={{ textTransform: 'none' }}>复制号码</Button>
          </div>
        </div>

        {/* 已选条件 */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 11.5, color: '#8a94a3' }}>已选条件</span>
          {summary.length === 0 && <span style={{ fontSize: 11.5, color: '#b8c0cc' }}>无（当前展示全部 {total} 码）</span>}
          {summary.map((s) => (
            <Chip key={s.key} size="small" label={`${s.label}：${s.values.join('、')}`} onDelete={() => removeCond(s.key)}
              sx={{ fontSize: 11.5, height: 24 }} />
          ))}
        </div>

        {result.length === 0 ? (
          <Alert severity="warning" sx={ALERT_SX}>
            没有同时满足全部条件的号码：请减少分类条件，或检查「生肖 / 波色 / 五行 / 头尾」是否互相冲突。
          </Alert>
        ) : (
          <div className="pick-ball-grid">{result.map((n) => <Ball key={n.number} n={n} />)}</div>
        )}
      </section>

      {/* 任意条件命中（并集）：满足任一已选条件即展示 */}
      <section className="ins-card pick-result-any">
        <div className="ins-card-head">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <h2>备选号码（满足任意一个条件）</h2>
          </div>
          <span style={{ fontSize: 13, color: '#2f3a4a' }}>
            命中 <b style={{ color: anyResult.length ? '#2e7d5b' : '#b23a3a', fontSize: 16 }}>{anyResult.length}</b> / {total} 码
            <span className="ins-muted" style={{ marginLeft: 8 }}>覆盖 {total ? ((anyResult.length / total) * 100).toFixed(1) : '0.0'}%</span>
          </span>
          <div className="ins-toolbar">
            <Button size="small" startIcon={<ContentCopy />} disabled={!anyResult.length} onClick={() => { void copy(anyResult, '备选号码'); }} sx={{ textTransform: 'none' }}>复制号码</Button>
          </div>
        </div>
        {anyResult.length === 0 ? (
          <Alert severity="warning" sx={ALERT_SX}>没有号码命中任一条件，请检查所选条件。</Alert>
        ) : (
          <div className="pick-ball-grid">{anyResult.map((n) => <Ball key={n.number} n={n} />)}</div>
        )}
      </section>
      </>)}

      {/* 收藏方案：上区块 = 勾选方案的合并结果；下区块 = 已保存方案（新→旧） */}
      {activeTab === 'schemes' && (<>
      <section className="ins-card pick-schemes-top">
        <div className="ins-card-head">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <h2>合并与覆盖</h2>
            <span className="ins-muted">勾选方案后合并取号，精准 / 备选与覆盖分析同时展示（覆盖优先按精准号码，精准为空时按备选号码）</span>
          </div>
          <div className="ins-toolbar" style={{ flexWrap: 'wrap' }}>
            <span className="pick-scheme-label">号码合并方式</span>
            <div className="pill-row">
              <button className={`pill${mergeMode === 'union' ? ' active' : ''}`} title="任意一个方案里有的号码都保留" onClick={() => setMergeMode('union')}>合并所有号码</button>
              <button className={`pill${mergeMode === 'intersect' ? ' active' : ''}`} title="只保留所有方案里都有的号码" onClick={() => setMergeMode('intersect')}>只保留共同号码</button>
            </div>
            <span style={{ fontSize: 12, color: '#2f3a4a' }}>已选 <span>{pickedSchemes.length}</span> 个方案</span>
            {canCompare && (
              <Button size="small" variant="outlined" startIcon={<CompareArrows />} disabled={pickedSchemes.length < 2}
                title={pickedSchemes.length < 2 ? '勾选 2 个及以上方案后可比较' : '比较所选方案的重叠与独有号码'}
                onClick={() => setCompareOpen(true)} sx={{ textTransform: 'none' }}>比较方案</Button>
            )}
          </div>
        </div>
        <div className="pick-schemes-overview">
            <div className="pick-schemes-left">
              <div className="pick-merge-box">
                <div className="pick-merge-head">
                  <h3>精准号码</h3>
                  <span>{mergedPrecise.length} 码</span>
                  <button type="button" className="pick-copy-mini" disabled={!mergedPrecise.length}
                    onClick={() => copyMerged(mergedPrecise, '合并精准号码')}>复制</button>
                </div>
                <div className="pick-org-nums pick-scheme-nums-box">
                  <div className="pick-scheme-ghost" aria-hidden="true">
                    {GHOST_NUMS.map((n) => <span key={n}>{String(n).padStart(2, '0')}</span>)}
                  </div>
                  <div className="pick-scheme-real">
                    {mergedPrecise.length
                      ? mergedPrecise.map((n) => orgNumChip(String(n).padStart(2, '0')))
                      : <div className="pick-org-empty">当前合并方式下无号码，可改用「合并所有号码」</div>}
                  </div>
                </div>
              </div>
              <div className="pick-merge-box">
                <div className="pick-merge-head">
                  <h3>备选号码</h3>
                  <span>{mergedAny.length} 码</span>
                  <button type="button" className="pick-copy-mini" disabled={!mergedAny.length}
                    onClick={() => copyMerged(mergedAny, '合并备选号码')}>复制</button>
                </div>
                <div className="pick-org-nums pick-scheme-nums-box">
                  <div className="pick-scheme-ghost" aria-hidden="true">
                    {GHOST_NUMS.map((n) => <span key={n}>{String(n).padStart(2, '0')}</span>)}
                  </div>
                  <div className="pick-scheme-real">
                    {mergedAny.length
                      ? mergedAny.map((n) => orgNumChip(String(n).padStart(2, '0')))
                      : <div className="pick-org-empty">当前合并方式下无备选号码，可改用「合并所有号码」</div>}
                  </div>
                </div>
              </div>
            </div>

            <div className="pick-schemes-right">
              <div className="pick-org-block pick-cov-box">
                <div className="pick-org-block-head">
                  <span className="pick-org-block-title">生肖（{coverageLabel}）</span>
                  <span>{schemeCoverage.zodiac.filter((x) => x.count > 0).length} / 12</span>
                </div>
                <div className="pick-cov-zods">
                  {schemeCoverage.zodiac.map((z) => (
                    <span key={z.value} className={`pick-cov-zod${z.count > 0 ? ' on' : ''}`}
                      title={z.numbers.length ? z.numbers.join(',') : '未覆盖'}>
                      <span className="pick-cov-zod-name">{z.value}</span>
                      <small>{z.count}</small>
                    </span>
                  ))}
                </div>
              </div>
              <div className="pick-org-block pick-cov-box">
                <div className="pick-org-block-head"><span className="pick-org-block-title">波色（{coverageLabel}）</span></div>
                {schemeCoverage.color.map((c) => (
                  <div key={c.value} className="pick-cov-inline">
                    <span className="pick-cov-name">
                      <i style={{ background: SOFT_HEX[c.value]?.bg ?? '#dfe3e8' }} />{c.value}波<small>（{c.count} 码）</small>
                    </span>
                    <span className="pick-org-nums pick-cov-nums pick-cov-fixed">
                      <span className="pick-cov-ghost" aria-hidden="true">
                        {Array.from({ length: COV_COLOR_GHOST }, (_, i) => <span key={i}>00</span>)}
                      </span>
                      <span className="pick-cov-real">
                        {c.numbers.length ? c.numbers.map(orgNumChip) : <span className="pick-cov-none">—</span>}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="pick-org-block pick-cov-box">
                <div className="pick-org-block-head"><span className="pick-org-block-title">五行（{coverageLabel}）</span></div>
                {schemeCoverage.wuxing.map((w) => (
                  <div key={w.value} className="pick-cov-inline">
                    <span className="pick-cov-name">
                      <i style={{ background: '#cfd8e3' }} />{w.value}<small>（{w.count} 码）</small>
                    </span>
                    <span className="pick-org-nums pick-cov-nums pick-cov-fixed">
                      <span className="pick-cov-ghost" aria-hidden="true">
                        {Array.from({ length: COV_WUXING_GHOST }, (_, i) => <span key={i}>00</span>)}
                      </span>
                      <span className="pick-cov-real">
                        {w.numbers.length ? w.numbers.map(orgNumChip) : <span className="pick-cov-none">—</span>}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
      </section>

      <section className="ins-card pick-schemes-bottom">
        <div className="ins-card-head">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <h2>保存的方案</h2>
            <span className="ins-muted">按保存时间从新到旧；勾选后可合并取号或批量删除</span>
          </div>
          <div className="ins-toolbar" style={{ flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: '#2f3a4a' }}>已选 <b>{selSchemes.length}</b> 个</span>
            <Button size="small" color="error" startIcon={bulkDeleting ? <CircularProgress size={14} /> : <Delete />}
              disabled={!selSchemes.length || bulkDeleting} onClick={() => { void bulkDelete(); }}
              sx={{ textTransform: 'none' }}>批量删除</Button>
          </div>
        </div>
        {schemes.length === 0 ? (
          <Alert severity="info" sx={ALERT_SX}>还没有保存的方案：回到「挑码工具」选好条件、填写方案名称，点「保存方案」即可留作历史记录。</Alert>
        ) : (
          <>
            <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 8 }}>
              <Table size="small" sx={{ '& th, & td': { fontSize: 12, py: 0.5, px: 0.75, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#eef3fa', fontWeight: 600, color: '#3b4656' } }}>
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox">
                      <Checkbox size="small" checked={allPageSel} indeterminate={somePageSel && !allPageSel} onChange={togglePageSel} />
                    </TableCell>
                    <TableCell width={52} align="center">序号</TableCell>
                    {canCost && <TableCell width={52} align="center">测算</TableCell>}
                    <TableCell width={150}>方案名称</TableCell>
                    <TableCell>条件</TableCell>
                    <TableCell width={64} align="center">精准</TableCell>
                    <TableCell width={64} align="center">备选</TableCell>
                    <TableCell width={72}>农历年</TableCell>
                    <TableCell width={96}>创建人</TableCell>
                    <TableCell width={132}>保存时间</TableCell>
                    <TableCell width={190} align="center">操作</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shownSchemes.map((s, i) => {
                    const on = selSchemes.includes(s.id);
                    return (
                      <TableRow key={s.id} hover selected={on}>
                        <TableCell padding="checkbox">
                          <Checkbox size="small" checked={on}
                            onChange={() => setSelSchemes((x) => (x.includes(s.id) ? x.filter((id) => id !== s.id) : [...x, s.id]))} />
                        </TableCell>
                        <TableCell align="center" sx={{ color: '#6b7788' }}>{schemePage * schemePageSize + i + 1}</TableCell>
                        {canCost && (
                          <TableCell align="center">
                            <Tooltip title={!(s.numbers?.length || s.anyNumbers?.length) ? '该方案没有号码' : costKeys.has(String(s.id)) ? '已加入成本测算，点击移除' : '加入成本测算'}>
                              <span>
                                <button type="button" className={`pick-cost-btn${costKeys.has(String(s.id)) ? ' on' : ''}`}
                                  disabled={!(s.numbers?.length || s.anyNumbers?.length)}
                                  onClick={() => { void toggleSchemeCost(s); }}>
                                  {costKeys.has(String(s.id)) ? '✓' : '+'}
                                </button>
                              </span>
                            </Tooltip>
                          </TableCell>
                        )}
                        <TableCell title={s.name} sx={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{s.name}</b></TableCell>
                        <TableCell title={schemeSummary(s)} sx={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', color: '#6b7788' }}>{schemeSummary(s)}</TableCell>
                        <TableCell align="center">
                          <Tooltip title={`精准：${s.numbers.map((n) => String(n).padStart(2, '0')).join(',')}`}><span>{s.count}</span></Tooltip>
                        </TableCell>
                        <TableCell align="center">
                          <Tooltip title={`备选：${(s.anyNumbers ?? []).map((n) => String(n).padStart(2, '0')).join(',')}`}><span>{s.anyCount}</span></Tooltip>
                        </TableCell>
                        <TableCell>{s.lunarYear}</TableCell>
                        <TableCell title={s.ownerName}>
                          {s.ownerName || '—'}
                          {s.isShared && <span className="k-chip" style={{ marginLeft: 6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', verticalAlign: 'middle', minWidth: 0, height: 22, padding: '0 6px', background: '#e8f6ec', color: '#1e8e4e', fontSize: 10, lineHeight: 1 }}>共享</span>}
                        </TableCell>
                        <TableCell>{String(s.createdAt).slice(0, 16).replace('T', ' ')}</TableCell>
                        <TableCell align="center">
                          <Button size="small" onClick={() => loadScheme(s)} sx={{ textTransform: 'none', minWidth: 0, px: 0.75 }}>载入</Button>
                          {s.isOwner ? (
                            <>
                              <Button size="small" color="inherit" startIcon={<Delete />} onClick={() => { void deleteScheme(s); }}
                                sx={{ textTransform: 'none', minWidth: 0, px: 0.75 }}>删除</Button>
                              <Button size="small" color={s.isShared ? 'warning' : 'primary'} onClick={() => { void toggleShare(s); }}
                                sx={{ textTransform: 'none', minWidth: 0, px: 0.75 }}>{s.isShared ? '取消共享' : '共享'}</Button>
                            </>
                          ) : <span style={{ fontSize: 11.5, color: '#8a94a3' }}>只读</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <TablePager total={schemes.length} page={schemePage} pageSize={schemePageSize}
              onChange={(p, size) => { setSchemePage(p); setSchemePageSize(size); }} />
          </>
        )}
      </section>
      </>)}


      {/* 号码整理：粘贴多个方案的号码，去重、排序，并统计生肖/波色/五行覆盖 */}
      {activeTab === 'organize' && (<>
      <div className="pick-org-top">
      <section className="ins-card pick-org-input">
        <div className="ins-card-head">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <h2>粘贴号码整理</h2>
            <span className="ins-muted">支持逗号 / 空格 / 换行 / 、 / ;；自动去重、排序，忽略非 1–49 内容</span>
          </div>
          <div className="ins-toolbar" style={{ flexWrap: 'wrap' }}>
            <Button size="small" onClick={() => fillOrganize(result)} disabled={!result.length} sx={{ textTransform: 'none' }}>带入精准号码</Button>
            <Button size="small" onClick={() => fillOrganize(anyResult)} disabled={!anyResult.length} sx={{ textTransform: 'none' }}>带入备选号码</Button>
            <Button size="small" onClick={() => { setOrgRaw(''); setOrg(null); }} sx={{ textTransform: 'none' }}>清空</Button>
            <Button size="small" variant="contained" onClick={() => runOrganize()} sx={{ textTransform: 'none' }}>整理去重</Button>
          </div>
        </div>
        <TextField
          multiline minRows={3} maxRows={8} fullWidth value={orgRaw}
          onChange={(e) => setOrgRaw(e.target.value)}
          placeholder="把各方案复制的号码直接粘贴到这里，如：01,03,05,05、12 18 22 或 0103051222"
          sx={{ '& .MuiInputBase-root': { fontSize: 12.5, alignItems: 'flex-start' }, '& textarea': { lineHeight: 1.6 } }}
        />
        <div className="pick-org-tip">解析规则：两位数字 1–49；连续偶数位如 010203 会自动拆分；日期/年份/0/50 以上忽略。</div>
      </section>

      <section className="ins-card pick-org-result">
        <div className="ins-card-head">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <h2>整理结果</h2>
            <span className="ins-muted">
              {org ? `原始有效 ${org.numbers.length} 个 · 去重 ${org.unique.length} 个 · 重复 ${org.numbers.length - org.unique.length} 个 · 忽略 ${org.invalid} 个` : '粘贴后点「整理去重」'}
            </span>
          </div>
          <div className="ins-toolbar" style={{ flexWrap: 'wrap' }}>
            <div className="pill-row">
              <button className={`pill${orgSort === 'asc' ? ' active' : ''}`} onClick={() => setOrgSort('asc')}>升序</button>
              <button className={`pill${orgSort === 'desc' ? ' active' : ''}`} onClick={() => setOrgSort('desc')}>降序</button>
            </div>
            <Button size="small" startIcon={<ContentCopy />} disabled={!orgSorted.length} onClick={() => { void copyOrganized(); }} sx={{ textTransform: 'none' }}>复制整理结果</Button>
          </div>
        </div>
        {!org ? (
          <Alert severity="info" sx={ALERT_SX}>还没有整理结果：先粘贴号码，或点「带入精准号码 / 带入备选号码」。</Alert>
        ) : org.unique.length === 0 ? (
          <Alert severity="warning" sx={ALERT_SX}>没有解析到 1–49 的有效号码，请检查粘贴内容。</Alert>
        ) : (
          <>
            <div style={{ fontSize: 12, color: '#2f3a4a', marginBottom: 6 }}>
              覆盖 <b style={{ color: '#2e7d5b' }}>{org.unique.length}</b> / 49 码
              <span className="ins-muted" style={{ marginLeft: 8 }}>（{((org.unique.length / 49) * 100).toFixed(1)}%）</span>
            </div>
            <div className="pick-ball-grid pick-org-result-balls">{orgBalls.map((n) => <Ball key={n.number} n={n} />)}</div>
          </>
        )}
      </section>

      </div>

      <section className="ins-card pick-org-coverage">
        <div className="ins-card-head">
          <h2>覆盖分析</h2>
          <span className="ins-muted">{selectedYear} 年号码对照 · 仅统计已去重的号码</span>
        </div>
        {!org || org.unique.length === 0 ? (
          <Alert severity="info" sx={ALERT_SX}>整理出号码后，这里会展示覆盖的生肖 / 波色 / 五行。</Alert>
        ) : (
          <div className="pick-org-cov">
            <div className="pick-org-block">
              <div className="pick-org-block-head">
                <span className="pick-org-block-title">生肖</span>
                <span>覆盖 {orgCoverage.zodiac.filter((x) => x.count > 0).length} / 12
                  {orgCoverage.zodiac.some((x) => x.count === 0) && ` · 未覆盖：${orgCoverage.zodiac.filter((x) => x.count === 0).map((x) => x.value).join('、')}`}
                </span>
              </div>
              <div className="pick-org-zods">
                {orgCoverage.zodiac.map((z) => (
                  <span key={z.value} className={`pick-org-zod${z.count > 0 ? ' on' : ''}`} title={z.numbers.length ? z.numbers.join(',') : '未覆盖'}>
                    <span className="pick-org-zod-name">{z.value}</span><small>{z.count ? `${z.count} 码` : '未覆盖'}</small>
                  </span>
                ))}
              </div>
            </div>

            <div className="pick-org-block">
              <div className="pick-org-block-head"><span className="pick-org-block-title">波色</span><span>红 / 蓝 / 绿</span></div>
              {orgCoverage.color.map((c) => (
                <div key={c.value} className="pick-org-row">
                  <span className="pick-org-name"><i style={{ background: SOFT_HEX[c.value]?.bg ?? '#dfe3e8' }} />{c.value}波<span className="pick-org-count">（{c.count} 码）</span></span>
                  <span className="pick-org-nums">{c.numbers.map(orgNumChip)}</span>
                </div>
              ))}
            </div>

            <div className="pick-org-block">
              <div className="pick-org-block-head"><span className="pick-org-block-title">五行</span><span>金 / 木 / 水 / 火 / 土</span></div>
              {orgCoverage.wuxing.map((w) => (
                <div key={w.value} className="pick-org-row">
                  <span className="pick-org-name"><i style={{ background: '#cfd8e3' }} />{w.value}<span className="pick-org-count">（{w.count} 码）</span></span>
                  <span className="pick-org-nums">{w.numbers.map(orgNumChip)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      </>)}

      {canCompare && (
        <SchemeCompareDialog open={compareOpen} onClose={() => setCompareOpen(false)}
          onRemove={(id) => setSelSchemes((x) => x.filter((v) => v !== id))}
          schemes={pickedSchemes} rows={rows} />
      )}
      {activeTab === 'cost' && <CostCalcPanel />}
      <Snackbar open={!!snack} autoHideDuration={2500} onClose={() => setSnack('')} message={snack} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </div>
  );
}
