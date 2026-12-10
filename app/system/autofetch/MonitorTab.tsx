'use client';
// 自动采集 · 采集监控总览：今日统计 / 调度设置 / 立即采集 / 平台采集状态（含今日按类型结果）
import { useState } from 'react';
import { Alert, Box, Button, CircularProgress, LinearProgress, MenuItem, Select, Snackbar, Switch, TextField, Tooltip } from '@mui/material';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Refresh from '@mui/icons-material/Refresh';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import { TYPE_STAT, TYPE_ORDER } from './typeStats';

type Monitor = {
  sources: { total: number; enabled: number; supported: number };
  today: { tasks: number; inserted: number; updated: number; pending: number; failed: number; successRate: number | null };
  pendingTotal: number;
  latestDraw: { d: string; i: string } | null;
  platforms: { id: number; plat_name: string; plat_predict_name: string; plat_type: string; source_sheet: string | null; api_method: string | null; api_last_fetch_at: string | null; api_last_draw: number | null; last_content: string | null }[];
  todayTypes: { type: string; n: number }[];
  todayEnteredPids: number[];
  fetchedTodayPids: number[];
};
type Schedule = { enabled: boolean; times: string; strategy: string };

async function post(url: string, body?: unknown) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) };
}

export default function MonitorTab({ canSchedule, canRun }: { canSchedule: boolean; canRun: boolean }) {
  const { permissions } = useAuth();
  const [nonce, setNonce] = useState(0);
  const { data, loading, error } = useApi<Monitor>(`/api/system/autofetch/monitor?r=${nonce}`);
  const sched = useApi<Schedule>(`/api/system/autofetch/schedule?r=${nonce}`);
  const [times, setTimes] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; name: string; inserted: number; updated: number; pending: number; failed: number } | null>(null);
  const [onlyMissingToday, setOnlyMissingToday] = useState(false);
  // 平台采集状态筛选
  const [pkKw, setPkKw] = useState('');
  const [pkType, setPkType] = useState('');
  const [pkSheet, setPkSheet] = useState('');
  const [pkToday, setPkToday] = useState<'all' | 'done' | 'todo'>('all');
  const [snack, setSnack] = useState<{ msg: string; kind: 'success' | 'warning' | 'error' } | null>(null);

  const s = sched.data;
  const timesVal = times ?? s?.times ?? '';
  const strategyVal = strategy ?? s?.strategy ?? 'auto';

  const saveSched = async (patch: Record<string, unknown>) => {
    setSaving(true);
    const r = await fetch('/api/system/autofetch/schedule', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
    const d = await r.json().catch(() => ({}));
    setSaving(false);
    if (!r.ok) { setSnack({ msg: d?.error ?? '保存失败', kind: 'error' }); return; }
    setTimes(null); setStrategy(null); setNonce(Date.now());
    setSnack({ msg: '调度设置已保存', kind: 'success' });
  };

  // 逐栏目采集 → 该栏目有新增/更新立即入库（不写逐条任务日志、不逐次结算），最后统一结算 + 写一条任务日志
  const runNow = async () => {
    if (running || !data) return;
    const fetchedSet = new Set((data.fetchedTodayPids ?? []).map(Number));
    const targets = onlyMissingToday ? data.platforms.filter((p) => !fetchedSet.has(p.id)) : data.platforms;
    if (!targets.length) {
      setSnack({ msg: '今日所有平台都已获取过，没有需要补采的栏目', kind: 'warning' });
      return;
    }
    setRunning(true);
    let inserted = 0, updated = 0, pending = 0, failed = 0, parsed = 0;
    const errors: { channelName: string; error: string }[] = [];
    const detail: { platformId: number; platformName: string; channelName: string; parsed: number; error: string }[] = [];
    setProgress({ done: 0, total: targets.length, name: '', inserted: 0, updated: 0, pending: 0, failed: 0 });

    for (let i = 0; i < targets.length; i++) {
      const p = targets[i];
      const name = `${p.plat_name} / ${p.plat_predict_name}`;
      setProgress({ done: i, total: targets.length, name, inserted, updated, pending, failed });
      let rows: any[] = [];
      let err = '';
      try {
        const fr = await post('/api/system/autofetch/fetch', { platformIds: [p.id], maxDraws: 1, log: false });
        if (!fr.ok) err = fr.d?.error ?? `HTTP ${fr.status}`;
        else {
          rows = Array.isArray(fr.d?.rows) ? fr.d.rows : [];
          const es = Array.isArray(fr.d?.errors) ? fr.d.errors : [];
          if (es.length) err = es.map((x: any) => x.error ?? '未知错误').join('；');
        }
      } catch (e) { err = e instanceof Error ? e.message : String(e); }

      // 拉到数据后立即入库（新增/更新；未变跳过；无开奖日期进挂起区）
      if (!err) {
        const need = rows.filter((r: any) => r.dbStatus !== 'same');
        if (need.length) {
          const items = need.map((r: any) => ({
            platformId: r.platformId, platformName: r.platformName, channelName: r.channelName,
            channelUrlName: r.channelUrlName, sourceSheet: r.sourceSheet, predictType: r.predictType,
            postId: r.postId, drawYear: r.drawYear, drawNo: r.drawNo, zodiacs: r.zodiacs, killed: r.killed,
            urlDisplay: r.urlDisplay, urlTarget: r.urlTarget,
          }));
          try {
            const sr = await post('/api/system/autofetch/save', { items, log: false, settle: false });
            if (!sr.ok) err = sr.d?.error ?? `保存失败（HTTP ${sr.status}）`;
            else {
              const rs: any[] = sr.d?.results ?? [];
              inserted += rs.filter((x) => x.status === 'inserted').length;
              updated += rs.filter((x) => x.status === 'updated').length;
              pending += rs.filter((x) => x.status === 'pending').length;
            }
          } catch (e) { err = e instanceof Error ? e.message : String(e); }
        }
      }

      parsed += rows.length;
      if (err) { failed++; errors.push({ channelName: p.plat_predict_name, error: err }); }
      detail.push({ platformId: p.id, platformName: p.plat_name, channelName: p.plat_predict_name, parsed: rows.length, error: err });
      setProgress({ done: i + 1, total: targets.length, name, inserted, updated, pending, failed });
    }

    // 全部采完后统一结算待开奖/落库，并写一条拉取任务日志
    try { await post('/api/system/autofetch/flush', {}); } catch { /* 结算失败不影响入库 */ }
    try {
      await post('/api/system/autofetch/fetch-log', {
        label: `采集监控·立即采集${onlyMissingToday ? '（仅补未获取）' : ''}`,
        channels: targets.length, rows: parsed, errors, byChannel: detail,
      });
    } catch { /* 任务日志失败不影响结果 */ }

    setRunning(false);
    setProgress(null);
    setSnack({
      msg: `采集完成：${targets.length} 个栏目 · 解析 ${parsed} 条 · 新增 ${inserted} · 更新 ${updated} · 挂起 ${pending} · 失败 ${failed}`,
      kind: failed ? 'warning' : 'success',
    });
    setNonce(Date.now());
  };

  if (loading && !data) return <CircularProgress size={22} />;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return null;
  const t = data.today;
  // 今日采集结果：按预测类型计数（与手动采集统计行同口径）+ 尚未采到的启用栏目数
  const enteredPids = new Set((data.todayEnteredPids ?? []).map(Number));
  const fetchedTodaySet = new Set((data.fetchedTodayPids ?? []).map(Number));
  const todayTypeStats = (() => {
    const m = new Map<string, number>();
    for (const x of data.todayTypes ?? []) if (x.type) m.set(x.type, Number(x.n));
    const known = TYPE_ORDER.filter((k) => m.has(k)).map((k) => ({ type: k, n: m.get(k)! }));
    const extra = [...m.keys()].filter((k) => !TYPE_ORDER.includes(k)).map((k) => ({ type: k, n: m.get(k)! }));
    return [...known, ...extra];
  })();
  const unenteredCount = data.platforms.filter((p) => !enteredPids.has(p.id)).length;
  const pkTypes = [...new Set(data.platforms.map((p) => p.plat_type).filter(Boolean))];
  const pkSheets = [...new Set(data.platforms.map((p) => p.source_sheet).filter(Boolean))] as string[];
  const pkKwLower = pkKw.trim().toLowerCase();
  const filteredPlatforms = data.platforms.filter((p) => {
    if (pkKwLower && !`${p.plat_name}${p.plat_predict_name}${p.plat_type}`.toLowerCase().includes(pkKwLower)) return false;
    if (pkType && p.plat_type !== pkType) return false;
    if (pkSheet && p.source_sheet !== pkSheet) return false;
    if (pkToday === 'done' && !fetchedTodaySet.has(p.id)) return false;
    if (pkToday === 'todo' && fetchedTodaySet.has(p.id)) return false;
    return true;
  });
  const pkFiltered = !!(pkKw.trim() || pkType || pkSheet || pkToday !== 'all');

  return (
    <div className="af-monitor">
      {/* 今日统计 + 定时调度 并排（70% / 30%） */}
      <div className="af-toprow">
      <section className="ins-card af-today">
        <div className="ins-card-head">
          <h2>今日采集</h2>
          <span className="ins-muted">最新开奖 {data.latestDraw ? `${data.latestDraw.d}（${data.latestDraw.i}期）` : '—'}</span>
          <div className="ins-toolbar">
            <button className="ins-toggle" onClick={() => setNonce(Date.now())}><Refresh sx={{ fontSize: 14, verticalAlign: 'middle' }} /> 刷新</button>
            {canRun && (
              <>
                <Tooltip title="开启后：只采集今天还没有成功拉取过的平台（按 platform_info 上次拉取时间判断）">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11.5, color: onlyMissingToday ? '#2f5fa8' : '#6b7788', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <Switch size="small" checked={onlyMissingToday} disabled={running}
                      onChange={(e) => setOnlyMissingToday(e.target.checked)} sx={{ ml: 0.25, mr: 0.25 }} />
                    仅补未获取
                  </label>
                </Tooltip>
                <Button size="small" variant="contained" startIcon={running ? <CircularProgress size={14} color="inherit" /> : <PlayArrow />}
                  disabled={running} onClick={runNow} sx={{ textTransform: 'none', height: 30, fontSize: 12.5 }}>
                  {running ? '采集中…' : '立即采集'}
                </Button>
              </>
            )}
          </div>
        </div>
        {running && progress && (
          <Box sx={{ mb: 0.75 }}>
            <LinearProgress variant="determinate" value={progress.total ? Math.round((progress.done / progress.total) * 100) : 0}
              sx={{ height: 5, borderRadius: 3 }} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 3, fontSize: 11.5, color: '#6b7788' }}>
              <span>正在采集 {progress.done}/{progress.total}{progress.name ? `：${progress.name}` : ''}</span>
              <span>已入库 新增 {progress.inserted} · 更新 {progress.updated} · 挂起 {progress.pending}</span>
              <span style={{ color: progress.failed ? '#b23a3a' : undefined }}>失败 {progress.failed}</span>
            </div>
          </Box>
        )}
        <div className="ins-stats af-stats">
          <div className="ins-stat" style={{ borderLeftColor: '#9cc0ea' }}><div className="ins-stat-lbl">启用栏目</div><div className="ins-stat-val">{data.sources.enabled}</div><div className="ins-stat-hint">支持 {data.sources.supported}/{data.sources.total}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#8fd0ac' }}><div className="ins-stat-lbl">今日新增</div><div className="ins-stat-val" style={{ color: '#2e7d5b' }}>{t.inserted}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#e0c088' }}><div className="ins-stat-lbl">今日更新</div><div className="ins-stat-val" style={{ color: '#9a6200' }}>{t.updated}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#9cc0ea' }}><div className="ins-stat-lbl">挂起待落库</div><div className="ins-stat-val" style={{ color: '#3f6fb0' }}>{data.pendingTotal}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: t.failed ? '#e8a8a8' : '#c8d0da' }}><div className="ins-stat-lbl">今日失败</div><div className="ins-stat-val" style={{ color: t.failed ? '#b23a3a' : undefined }}>{t.failed}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#9cc0ea' }}><div className="ins-stat-lbl">成功率</div><div className="ins-stat-val">{t.successRate == null ? '—' : `${t.successRate}%`}</div><div className="ins-stat-hint">{t.tasks} 个任务</div></div>
        </div>
      </section>

      {/* 调度设置 */}
      <section className="ins-card af-sched">
        <div className="ins-card-head">
          <h2>定时调度</h2>
          {canSchedule && (times !== null || strategy !== null) && (
            <button className="ins-toggle on" style={{ marginLeft: 'auto' }} disabled={saving} onClick={() => saveSched({ times: timesVal, strategy: strategyVal })}>{saving ? '保存中…' : '保存设置'}</button>
          )}
        </div>
        <div className="sys-calc-bar">
          <label className="sys-calc-item">
            <Switch size="small" checked={!!s?.enabled} disabled={!canSchedule || saving}
              onChange={(e) => saveSched({ enabled: e.target.checked })} />
            <span>启用定时采集</span>
          </label>
          <label className="sys-calc-item"><span>采集时间点</span>
            <input className="ins-select" style={{ width: 180, height: 30 }} value={timesVal} disabled={!canSchedule}
              onChange={(e) => setTimes(e.target.value)} placeholder="22:40,12:30" />
          </label>
          <label className="sys-calc-item"><span>入库策略</span>
            <select className="ins-select" value={strategyVal} disabled={!canSchedule} onChange={(e) => setStrategy(e.target.value)}>
              <option value="auto">自动保存新增/更新</option>
              <option value="review">仅拉取（人工确认）</option>
            </select>
          </label>
        </div>
        <div className="ins-muted" style={{ marginTop: 6, fontSize: 11.5 }}>
          「自动保存」到点拉取并入库；「仅拉取」需人工确认。当前：{s?.enabled ? '已启用' : '已关闭'}。
        </div>
      </section>
      </div>

      {/* 平台采集状态 */}
      <section className="ins-card af-grow">
        <div className="ins-card-head"><h2>平台采集状态</h2><span className="ins-muted">{data.platforms.length} 个启用栏目</span></div>
        <Box sx={{
          display: 'flex', alignItems: 'center', gap: 0.5, height: 30, maxHeight: 30, mb: 0.75,
          overflowX: 'auto', overflowY: 'hidden', whiteSpace: 'nowrap', flexWrap: 'nowrap',
        }}>
          <span className="ins-muted" style={{ flex: 'none', fontSize: 11.5, marginRight: 2 }}>今日获取</span>
          {todayTypeStats.length ? todayTypeStats.map((x) => (
            <Box key={x.type} sx={{
              flex: 'none', height: 22, px: 0.85, borderRadius: '6px', fontSize: 11, fontWeight: 600,
              display: 'inline-flex', alignItems: 'center',
              bgcolor: TYPE_STAT[x.type]?.bg ?? '#eef1f5', color: TYPE_STAT[x.type]?.fg ?? '#3b4656',
            }}>{x.type} {x.n}</Box>
          )) : <span className="ins-muted" style={{ fontSize: 11.5 }}>今天还没有采集到数据</span>}
          <Box sx={{
            flex: 'none', height: 22, px: 0.85, borderRadius: '6px', fontSize: 11, fontWeight: 600,
            display: 'inline-flex', alignItems: 'center', bgcolor: '#fdf0cf', color: '#9a6200',
          }}>未录入 {unenteredCount}</Box>
        </Box>
        {/* 平台采集状态筛选：搜索 / 类型 / 来源 / 今日是否已获取 */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, height: 30, maxHeight: 30, mb: 0.75, overflowX: 'auto', overflowY: 'hidden', whiteSpace: 'nowrap', flexWrap: 'nowrap' }}>
          <TextField size="small" placeholder="搜索平台 / 栏目" value={pkKw} onChange={(e) => setPkKw(e.target.value)}
            sx={{ width: 150, flex: 'none', '& .MuiInputBase-root': { height: 28, fontSize: 12 } }} />
          <Select size="small" displayEmpty value={pkType} onChange={(e) => setPkType(e.target.value)}
            sx={{ height: 28, fontSize: 12, minWidth: 92, flex: 'none' }}>
            <MenuItem value="" sx={{ fontSize: 12 }}>全部类型</MenuItem>
            {pkTypes.map((t) => <MenuItem key={t} value={t} sx={{ fontSize: 12 }}>{t}</MenuItem>)}
          </Select>
          <Select size="small" displayEmpty value={pkSheet} onChange={(e) => setPkSheet(e.target.value)}
            sx={{ height: 28, fontSize: 12, minWidth: 130, maxWidth: 190, flex: 'none' }}>
            <MenuItem value="" sx={{ fontSize: 12 }}>全部来源</MenuItem>
            {pkSheets.map((s) => <MenuItem key={s} value={s} sx={{ fontSize: 12 }}>{s}</MenuItem>)}
          </Select>
          {([['all', '全部'], ['done', '今日已采'], ['todo', '今日未采']] as const).map(([k, label]) => (
            <button key={k} className={`ins-toggle ${pkToday === k ? 'on' : ''}`} onClick={() => setPkToday(k)}
              style={{ height: 26, fontSize: 11.5, padding: '0 8px', flex: 'none' }}>{label}</button>
          ))}
          <span style={{ flex: 1 }} />
          <span className="ins-muted" style={{ flex: 'none', fontSize: 11.5 }}>显示 {filteredPlatforms.length} / {data.platforms.length}</span>
          {pkFiltered && <Button size="small" onClick={() => { setPkKw(''); setPkType(''); setPkSheet(''); setPkToday('all'); }} sx={{ textTransform: 'none', fontSize: 11.5, minWidth: 0, flex: 'none' }}>重置</Button>}
        </Box>
        <TableWrap>
          <table className="pf-tb" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr>
              {['序号', '平台', '栏目', '类型', '来源sheet', '采集方式', '采集的内容', '上次拉取', '上次期号'].map((h) => <th key={h} style={{ background: '#eef2f8', padding: '4px 8px', textAlign: 'left', border: '1px solid #d5dce6', fontWeight: 600, whiteSpace: 'nowrap' }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {filteredPlatforms.map((p, i) => (
                <tr key={p.id}>
                  <td style={cell}>{i + 1}</td>
                  <td style={cell}>{p.plat_name}</td>
                  <td style={cell}>{p.plat_predict_name}</td>
                  <td style={cell}>{p.plat_type}</td>
                  <td style={cell}>{p.source_sheet || '—'}</td>
                  <td style={cell}>{p.api_method === 'topic_html' ? 'topic 页' : p.api_method === 'forum_api' ? '论坛接口' : '—'}</td>
                  <td style={{ ...cell, letterSpacing: 1, color: '#3f6fb0' }}>{p.last_content || '—'}</td>
                  <td style={cell}>{p.api_last_fetch_at ?? '从未'}</td>
                  <td style={cell}>{p.api_last_draw ? `${p.api_last_draw}期` : '—'}</td>
                </tr>
              ))}
              {!filteredPlatforms.length && <tr><td style={cell} colSpan={9}>{data.platforms.length ? '没有符合筛选条件的栏目' : '暂无启用栏目'}</td></tr>}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snack?.kind ?? 'info'} onClose={() => setSnack(null)}>{snack?.msg}</Alert>
      </Snackbar>
    </div>
  );
}

const cell: React.CSSProperties = { padding: '3px 8px', border: '1px solid #d5dce6' };
function TableWrap({ children }: { children: React.ReactNode }) {
  return <div className="ins-table-wrap af-fill">{children}</div>;
}