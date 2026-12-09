'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, LinearProgress, Snackbar, TextField, Tooltip,
} from '@mui/material';
import CloudDownload from '@mui/icons-material/CloudDownload';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Refresh from '@mui/icons-material/Refresh';
import { useApi } from '@/components/useApi';

const COLOR_BG: Record<string, string> = { 红: '#e53935', 蓝: '#1e88e5', 绿: '#43a047' };
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const SAMPLE = `[
  {"id":2429,"year":2026,"qishu":"314","date":"2026-11-10",
   "num":"13,26,09,37,34,44,31","shengxiao":"马,蛇,狗,马,鸡,猪,鼠",
   "wuxing":"金,金,木,土,金,水,水","nyear":2026,"nqi":"315"}
]`;

type ImportStat = {
  received: number; valid: number; inserted: number; updated: number; skipped: number;
  duplicates: number; invalid: number; warnings: string[]; errors: string[]; dryRun: boolean; overwrite: boolean;
};
type PreviewRow = {
  id: number; draw_year: number; issue_number: string; draw_date: string; week_day: number; lunar_year: number;
  numbers: number[]; zodiacs: string[]; colors: string[]; wuxings: string[] | null; exists: boolean;
};
type Preview = ImportStat & {
  rows: PreviewRow[];
  byYear: { year: number; count: number }[];
  minDate: string | null;
  maxDate: string | null;
};
type FetchPreview = Preview & {
  records: any[]; year: number; fetched: number; fetchedMs: number; attempts: number; totalMs: number;
};
type Stats = {
  total: number; earliest: string | null; latest: string | null; years: number;
  byYear: { y: number; n: number; earliest: string; latest: string }[];
  recent: any[];
};
type Confirm = {
  mode: 'fetch' | 'json';
  records: any[];
  overwrite: boolean;
  total: number;
  inserted: number;
  skipped: number;
  updated: number;
};

function CompactStat({ label, value, color = '#2f5fa8' }: { label: string; value: React.ReactNode; color?: string }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 28, padding: '0 12px', border: '1px solid #e5e9ef', borderRadius: 8, background: '#f8fafc', whiteSpace: 'nowrap' }}>
      <span style={{ fontSize: 12, color: '#7a8493' }}>{label}</span>
      <b style={{ fontSize: 15, color, lineHeight: 1 }}>{value}</b>
    </div>
  );
}

function Ball({ n, color }: { n: number; color?: string }) {
  return (
    <span title={color ? `${color}波` : undefined} style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 23, height: 23,
      borderRadius: '50%', background: COLOR_BG[color ?? ''] ?? '#9aa4b2', color: '#fff', fontSize: 12, fontWeight: 600,
      marginRight: 3,
    }}>{String(n).padStart(2, '0')}</span>
  );
}

function Result({ s, extra }: { s: ImportStat; extra?: React.ReactNode }) {
  const clean = s.invalid === 0;
  return (
    <Alert severity={clean ? 'success' : 'warning'} sx={{ mt: 1.25, py: 0.25, fontSize: 12.5, alignItems: 'flex-start' }}>
      <div>
        新增 <b>{s.inserted}</b> 条 · 更新 <b>{s.updated}</b> 条 · 已存在跳过 <b>{s.skipped}</b> 条
        {s.duplicates > 0 && <> · 重复 {s.duplicates} 条</>}
        {s.invalid > 0 && <> · 无效 <b style={{ color: '#b71c1c' }}>{s.invalid}</b> 条</>}
      </div>
      {extra && <div style={{ marginTop: 3, color: '#6b7788' }}>{extra}</div>}
      {s.errors.length > 0 && (
        <details style={{ marginTop: 4 }}>
          <summary style={{ cursor: 'pointer' }}>查看错误明细（最多显示 20 条）</summary>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>{s.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
      )}
      {s.warnings.length > 0 && (
        <details style={{ marginTop: 4 }}>
          <summary style={{ cursor: 'pointer' }}>查看提示（{s.warnings.length} 条）</summary>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>{s.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
      )}
    </Alert>
  );
}

// 预览：先展示将写入的数据，确认后才落库
function PreviewInfo({ p }: { p: Preview }) {
  return (
    <Alert severity={p.invalid === 0 ? 'info' : 'warning'} sx={{ my: 1, py: 0.25, fontSize: 12.5, alignItems: 'flex-start' }}>
      <div>
        校验通过 <b>{p.valid}</b> 条 / 共 {p.received} 条：将新增 <b style={{ color: '#2e6b12' }}>{p.inserted}</b> 条
        {p.overwrite ? <>，覆盖更新 <b style={{ color: '#9a6a00' }}>{p.updated}</b> 条</> : <>，已存在跳过 <b>{p.skipped}</b> 条</>}
        {p.duplicates > 0 && <>，重复 {p.duplicates} 条</>}
        {p.invalid > 0 && <>，无效 <b style={{ color: '#b71c1c' }}>{p.invalid}</b> 条</>}
      </div>
      <div style={{ marginTop: 3, color: '#6b7788' }}>
        日期 {p.minDate ?? '—'} ~ {p.maxDate ?? '—'}
        {p.byYear.length > 0 && <> · 年份 {p.byYear.map((b) => `${b.year}(${b.count})`).join('、')}</>}
      </div>
      {p.errors.length > 0 && (
        <details style={{ marginTop: 4 }}>
          <summary style={{ cursor: 'pointer' }}>查看错误明细（最多显示 20 条）</summary>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>{p.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
      )}
    </Alert>
  );
}

function PreviewTable({ rows, overwrite }: { rows: PreviewRow[]; overwrite: boolean }) {
  const shown = rows.slice(0, 200);
  return (
    <div style={{ maxHeight: 300, overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10 }}>
      <table className="fq-tb" style={{ minWidth: 720 }}>
        <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
          <tr>
            <th>期号</th><th>开奖日期</th><th style={{ textAlign: 'left' }}>开奖号码</th>
            <th>特码</th><th>生肖</th><th>五行</th><th>处理</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const badge = r.exists
              ? (overwrite ? { t: '更新', bg: '#fdf0cf', fg: '#9a6a00' } : { t: '已存在', bg: '#e9ecef', fg: '#6b7788' })
              : { t: '新增', bg: '#d9f0d5', fg: '#2e6b12' };
            return (
              <tr key={`${r.id}-${r.draw_year}-${r.issue_number}`}>
                <td style={{ fontWeight: 600 }}>{r.issue_number}</td>
                <td>{r.draw_date}</td>
                <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                  {r.numbers.map((n, i) => <Ball key={i} n={n} color={r.colors[i]} />)}
                </td>
                <td><b>{String(r.numbers[6] ?? '').padStart(2, '0')}</b></td>
                <td>{r.zodiacs[6]}</td>
                <td>{r.wuxings?.[6] ?? '—'}</td>
                <td><span className="k-chip" style={{ background: badge.bg, color: badge.fg, minWidth: 0, padding: '2px 10px', fontSize: 12.5 }}>{badge.t}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function writeCount(p: { inserted: number; updated: number; overwrite: boolean }) {
  return p.overwrite ? p.inserted + p.updated : p.inserted;
}

// 解析用户粘贴/导入的 JSON：数组、{"data":[...]}、{"list":[...]} 都支持
function parseJson(text: string): { records: any[]; error: string | null } {
  const t = text.replace(/^﻿/, '').trim();
  if (!t) return { records: [], error: null };
  try {
    const d = JSON.parse(t);
    const arr = Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : Array.isArray(d?.list) ? d.list : null;
    if (!arr) return { records: [], error: 'JSON 必须是数组，或包含 data / list 数组' };
    return { records: arr, error: null };
  } catch (e: any) {
    return { records: [], error: `JSON 解析失败：${e?.message ?? e}` };
  }
}

export default function DrawEntry() {
  const [tick, setTick] = useState(0);
  const { data, loading, error } = useApi<Stats>(`/api/admin/draws?_=${tick}`);

  // ① 接口拉取（只拉取 + 预览，不直接写库）
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [fetching, setFetching] = useState(false);
  const [fetchStart, setFetchStart] = useState<number | null>(null);
  const [fetchPreview, setFetchPreview] = useState<FetchPreview | null>(null);
  const [fetchResult, setFetchResult] = useState<ImportStat | null>(null);
  const [fetchErr, setFetchErr] = useState('');
  const [now, setNow] = useState(Date.now());

  // ② JSON 导入（先校验预览）
  const [jsonText, setJsonText] = useState('');
  const [fileName, setFileName] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [validating, setValidating] = useState(false);
  const [jsonPreview, setJsonPreview] = useState<Preview | null>(null);
  const [jsonResult, setJsonResult] = useState<ImportStat | null>(null);
  const [importErr, setImportErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // 确认写入
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [writing, setWriting] = useState(false);
  const [writeErr, setWriteErr] = useState('');

  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!fetching) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [fetching]);

  const parsed = useMemo(() => parseJson(jsonText), [jsonText]);
  const previewInfo = useMemo(() => {
    const rs = parsed.records;
    if (!rs.length) return null;
    let min = '', max = '';
    const years = new Set<number>();
    for (const r of rs) {
      const d = String(r?.date ?? r?.draw_date ?? '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (!min || d < min) min = d; if (!max || d > max) max = d; }
      const y = Number(r?.year ?? r?.draw_year);
      if (Number.isInteger(y)) years.add(y);
    }
    return { count: rs.length, min, max, years: [...years].sort() };
  }, [parsed]);

  const reload = () => setTick((t) => t + 1);

  async function doFetchPreview() {
    const y = Number(year);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) { setFetchErr('请输入 2000-2100 之间的年份'); return; }
    setFetching(true); setFetchErr(''); setFetchPreview(null); setFetchResult(null); setConfirm(null);
    setFetchStart(Date.now()); setNow(Date.now());
    try {
      const r = await fetch('/api/admin/draws/fetch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ year: y }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setFetchPreview(d);
      setToast(`已拉取 ${d.fetched} 条，请核对下方预览后再确认入库`);
    } catch (e: any) {
      setFetchErr(e?.message || String(e));
    } finally { setFetching(false); setFetchStart(null); }
  }

  async function doValidateJson() {
    if (!parsed.records.length) { setImportErr('请先粘贴或选择 JSON 数据'); return; }
    setValidating(true); setImportErr(''); setJsonPreview(null); setJsonResult(null); setConfirm(null);
    try {
      const r = await fetch('/api/admin/draws/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: parsed.records, overwrite, dryRun: true }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setJsonPreview(d);
      setToast(`校验完成：可写入 ${d.inserted} 条新增${d.updated ? `、${d.updated} 条更新` : ''}`);
    } catch (e: any) {
      setImportErr(e?.message || String(e));
    } finally { setValidating(false); }
  }

  function askWrite(mode: 'fetch' | 'json') {
    setWriteErr('');
    if (mode === 'fetch' && fetchPreview) {
      setConfirm({
        mode, records: fetchPreview.records, overwrite: false,
        total: fetchPreview.valid, inserted: fetchPreview.inserted,
        skipped: fetchPreview.skipped, updated: fetchPreview.updated,
      });
    }
    if (mode === 'json' && jsonPreview) {
      setConfirm({
        mode, records: parsed.records, overwrite,
        total: jsonPreview.valid, inserted: jsonPreview.inserted,
        skipped: jsonPreview.skipped, updated: jsonPreview.updated,
      });
    }
  }

  async function doWrite() {
    if (!confirm) return;
    setWriting(true); setWriteErr('');
    try {
      const r = await fetch('/api/admin/draws/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: confirm.records, overwrite: confirm.overwrite }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      if (confirm.mode === 'fetch') { setFetchResult(d); setFetchPreview(null); }
      else { setJsonResult(d); setJsonPreview(null); }
      setConfirm(null);
      reload();
      setToast(`入库完成：新增 ${d.inserted} 条${d.updated ? `，更新 ${d.updated} 条` : ''}`);
    } catch (e: any) {
      setWriteErr(e?.message || String(e));
    } finally { setWriting(false); }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { setImportErr('文件超过 8MB，请按年份拆分后再导入'); return; }
    try {
      const text = await f.text();
      setJsonText(text); setFileName(f.name); setJsonPreview(null); setJsonResult(null); setImportErr('');
    } catch {
      setImportErr('读取文件失败');
    }
  }

  const sec = fetchStart ? Math.max(0, Math.round((now - fetchStart) / 1000)) : 0;
  const s = data;

  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 1180 }}>
      {/* 概览 */}
      <div className="dash-card" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: '#2f3a4a' }}>开奖录入</h2>
          <span style={{ fontSize: 12, color: '#8a94a3' }}>写入 draw_history</span>
          <span style={{ flex: 1 }} />
          <Tooltip title="刷新概览"><span>
            <Button size="small" variant="text" startIcon={<Refresh />} onClick={reload} disabled={loading}>刷新</Button>
          </span></Tooltip>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <CompactStat label="总期数" value={s ? s.total : '—'} />
          <CompactStat label="最新开奖日" value={s?.latest ?? '—'} color="#2e6b12" />
          <CompactStat label="最早开奖日" value={s?.earliest ?? '—'} color="#6b7788" />
          <CompactStat label="覆盖年份" value={s ? `${s.years} 年` : '—'} color="#5b3f9e" />
          {s?.byYear?.map((b) => (
            <span key={b.y} style={{ fontSize: 12, color: '#6b7788', background: '#f3f6fa', border: '1px solid #e5e9ef', borderRadius: 999, padding: '3px 10px' }}>
              {b.y} 年 <b style={{ color: '#3b4656' }}>{Number(b.n)}</b> 期
            </span>
          ))}
        </div>
        {error && <Alert severity="error" sx={{ mt: 1.25, py: 0.25, fontSize: 12.5 }}>读取开奖统计失败：{error}</Alert>}
      </div>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, alignItems: 'start' }}>
        {/* ① 接口拉取 */}
        <div className="dash-card" style={{ padding: '16px 18px' }}>
          <h2>① 调用接口拉取</h2>
          <p className="dash-note" style={{ marginBottom: 12 }}>
            数据源与 scripts/fetch_config.json 一致；接口较慢，单年通常需要 1–3 分钟。
            <b> 拉取后先预览，确认后才写入；只新增不存在的记录。</b>
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <TextField
              size="small" label="年份" type="number" value={year}
              onChange={(e) => { setYear(e.target.value); setFetchPreview(null); setFetchResult(null); }} disabled={fetching}
              sx={{ width: 120 }} slotProps={{ htmlInput: { min: 2000, max: 2100 } }}
            />
            <Button variant="contained" size="small" startIcon={fetching ? <CircularProgress size={14} color="inherit" /> : <CloudDownload />} onClick={doFetchPreview} disabled={fetching || writing}>
              {fetching ? '拉取中…' : '拉取并预览'}
            </Button>
            {fetching && <span style={{ fontSize: 12.5, color: '#8a94a3' }}>已等待 {sec} 秒，请勿关闭页面</span>}
          </div>
          {fetching && <LinearProgress sx={{ mt: 1.25, borderRadius: 1 }} />}
          {fetchErr && <Alert severity="error" sx={{ mt: 1.25, py: 0.25, fontSize: 12.5 }}>{fetchErr}</Alert>}
          {fetchResult && (
            <Result
              s={fetchResult}
              extra={`${year} 年接口数据已按预览确认入库`}
            />
          )}
          <div style={{ marginTop: 14, padding: '10px 12px', background: '#f8fafc', border: '1px solid #eef1f5', borderRadius: 8, fontSize: 12, color: '#6b7788', lineHeight: 1.8 }}>
            <div><b style={{ color: '#3b4656' }}>数据源</b>：POST https://kj.9bkj.com:1888/kj，请求体 {'{"g":"am","y":年份}'}</div>
            <div><b style={{ color: '#3b4656' }}>入库规则</b>：按期号去重；波色按号码推算；农历年按春节日期推算；生肖/五行取接口返回值。</div>
            <div><b style={{ color: '#3b4656' }}>安全</b>：拉取只做预览，不会写库；下方预览确认后才写入。</div>
          </div>
        </div>

        {/* ② JSON 导入 */}
        <div className="dash-card" style={{ padding: '16px 18px' }}>
          <h2>② 导入 JSON</h2>
          <p className="dash-note" style={{ marginBottom: 12 }}>
            支持 data-history 的「历史开奖记录-YYYY.txt」、接口原始 <code>{'{"data":[…] }'}</code>，或纯数组（文件需为 UTF-8 编码）。
            <b> 先校验预览，确认后才写入。</b>
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <Button size="small" variant="outlined" startIcon={<UploadFileIcon />} onClick={() => fileRef.current?.click()}>选择文件</Button>
            <input ref={fileRef} type="file" accept=".json,.txt,application/json,text/plain" style={{ display: 'none' }} onChange={onFile} />
            {fileName && <span style={{ fontSize: 12.5, color: '#6b7788', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fileName}</span>}
            {jsonText && (
              <Button size="small" variant="text" onClick={() => { setJsonText(''); setFileName(''); setJsonPreview(null); setJsonResult(null); setImportErr(''); }}>清空</Button>
            )}
          </div>
          <TextField
            multiline minRows={6} maxRows={10} fullWidth value={jsonText}
            onChange={(e) => { setJsonText(e.target.value); setJsonPreview(null); setJsonResult(null); setImportErr(''); }}
            placeholder={SAMPLE}
            slotProps={{ input: { style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.5 } } }}
            sx={{ '& .MuiOutlinedInput-root': { fontSize: 12 } }}
          />
          {parsed.error && <div style={{ color: '#c62828', fontSize: 12.5, marginTop: 6 }}>{parsed.error}</div>}
          {previewInfo && (
            <div style={{ fontSize: 12.5, color: '#6b7788', marginTop: 6 }}>
              共 <b style={{ color: '#3b4656' }}>{previewInfo.count}</b> 条
              {previewInfo.years.length > 0 && <> · 年份 {previewInfo.years.join(' / ')}</>}
              {previewInfo.min && <> · 日期 {previewInfo.min} ~ {previewInfo.max}</>}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
            <FormControlLabel
              sx={{ m: 0, minHeight: 36 }}
              control={<Checkbox size="small" checked={overwrite} onChange={(e) => { setOverwrite(e.target.checked); setJsonPreview(null); setJsonResult(null); }} />}
              label={<span style={{ fontSize: 13 }}>覆盖已存在的记录</span>}
            />
            <span style={{ flex: 1 }} />
            <Button
              variant="contained" size="small"
              startIcon={validating ? <CircularProgress size={14} color="inherit" /> : <UploadFileIcon />}
              onClick={doValidateJson} disabled={validating || writing || !parsed.records.length}
            >
              {validating ? '校验中…' : '校验并预览'}
            </Button>
          </div>
          {importErr && <Alert severity="error" sx={{ mt: 1.25, py: 0.25, fontSize: 12.5 }}>{importErr}</Alert>}
          {jsonResult && <Result s={jsonResult} extra={overwrite ? '已存在的记录已按本次数据覆盖' : '默认只新增，已存在的记录未改动'} />}
        </div>
      </Box>

      {/* 接口拉取预览 */}
      {fetchPreview && (
        <div className="dash-card" style={{ padding: '16px 18px' }}>
          <h2>接口拉取预览（{fetchPreview.year} 年）</h2>
          <p className="dash-note" style={{ marginBottom: 6 }}>
            接口返回 {fetchPreview.fetched} 条，耗时 {(fetchPreview.totalMs / 1000).toFixed(0)} 秒
            {fetchPreview.attempts > 1 ? `（第 ${fetchPreview.attempts} 次重试成功）` : ''}。
            以下为规范化后的数据，确认后才会写入数据库。
          </p>
          <PreviewInfo p={fetchPreview} />
          <PreviewTable rows={fetchPreview.rows} overwrite={false} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
            <Button size="small" onClick={() => setFetchPreview(null)} disabled={writing}>取消</Button>
            <Button size="small" variant="contained" color="warning" onClick={() => askWrite('fetch')} disabled={writing || writeCount(fetchPreview) === 0}>
              确认入库（{writeCount(fetchPreview)} 条）
            </Button>
          </div>
        </div>
      )}

      {/* JSON 导入预览 */}
      {jsonPreview && (
        <div className="dash-card" style={{ padding: '16px 18px' }}>
          <h2>JSON 导入预览</h2>
          <p className="dash-note" style={{ marginBottom: 6 }}>
            以下为服务端校验、规范化后的数据，确认后才会写入数据库。
          </p>
          <PreviewInfo p={jsonPreview} />
          <PreviewTable rows={jsonPreview.rows} overwrite={jsonPreview.overwrite} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
            <Button size="small" onClick={() => setJsonPreview(null)} disabled={writing}>取消</Button>
            <Button size="small" variant="contained" color="warning" onClick={() => askWrite('json')} disabled={writing || writeCount(jsonPreview) === 0}>
              确认入库（{writeCount(jsonPreview)} 条）
            </Button>
          </div>
        </div>
      )}

      {/* 最近开奖 */}
      <div className="dash-card" style={{ padding: '16px 18px' }}>
        <h2>最近开奖</h2>
        <p className="dash-note" style={{ marginBottom: 10 }}>按开奖日期倒序，最多 10 条；号码圆球颜色为波色。</p>
        {s?.recent?.length ? (
          <div style={{ overflowX: 'auto' }}>
            <table className="fq-tb" style={{ minWidth: 780 }}>
              <thead>
                <tr>
                  <th>期号</th><th>开奖日期</th><th>星期</th><th style={{ textAlign: 'left' }}>开奖号码</th>
                  <th>特码</th><th>生肖</th><th>波色</th><th>五行</th>
                </tr>
              </thead>
              <tbody>
                {s.recent.map((r) => {
                  const nums: number[] = Array.isArray(r.numbers) ? r.numbers : [];
                  const cols: string[] = Array.isArray(r.colors) ? r.colors : [];
                  return (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600 }}>{r.issue_number}</td>
                      <td>{r.draw_date}</td>
                      <td>周{WEEK[Number(r.week_day) - 1] ?? '—'}</td>
                      <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{nums.map((n, i) => <Ball key={i} n={n} color={cols[i]} />)}</td>
                      <td><b>{String(r.special_number ?? '').padStart(2, '0')}</b></td>
                      <td>{r.special_zodiac}</td>
                      <td>{r.special_color}波</td>
                      <td>{r.special_wuxing}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ fontSize: 13, color: '#8a94a3' }}>{loading ? '加载中…' : '暂无数据'}</div>
        )}
      </div>

      {/* 写入确认 */}
      <Dialog open={!!confirm} onClose={() => !writing && setConfirm(null)}>
        <DialogTitle sx={{ fontSize: 16 }}>确认写入开奖记录？</DialogTitle>
        <DialogContent>
          {confirm && (
            <>
              <div style={{ fontSize: 13.5, lineHeight: 1.9 }}>
                <div>数据来源：{confirm.mode === 'fetch' ? '接口拉取' : 'JSON 导入'}</div>
                <div>校验通过：{confirm.total} 条</div>
                <div>
                  将新增 <b>{confirm.inserted}</b> 条
                  {confirm.skipped > 0 && <>；已存在跳过 {confirm.skipped} 条</>}
                  {confirm.updated > 0 && <>；覆盖更新 {confirm.updated} 条</>}
                </div>
              </div>
              <Alert severity="warning" sx={{ mt: 1.5, py: 0.25, fontSize: 12.5 }}>
                写入后无法在页面上撤销；如需修正，请用 JSON 导入并勾选「覆盖已存在的记录」。
              </Alert>
              {writeErr && <Alert severity="error" sx={{ mt: 1, py: 0.25, fontSize: 12.5 }}>{writeErr}</Alert>}
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button size="small" onClick={() => setConfirm(null)} disabled={writing}>取消</Button>
          <Button size="small" variant="contained" onClick={doWrite} disabled={writing}>
            {writing ? '写入中…' : '确认写入'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast('')} message={toast} />
    </div>
  );
}
