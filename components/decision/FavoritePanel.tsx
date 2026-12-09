'use client';

// 预测决策 · 自选收藏：收藏平台/栏目/号码/生肖，按用户隔离，增删查。
import { useMemo, useState } from 'react';
import { Alert, Button, MenuItem, Select, TextField } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useApi } from '@/components/useApi';
import { Loading, ErrorAlert, PICKER_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH } from './HelpInfo';
import { ZODIAC_ORDER } from '@/lib/lotteryMap';

type Fav = { id: number; fav_type: string; fav_key: string; fav_label: string | null; created_at: string };
const TYPE_LABEL: Record<string, string> = { platform: '平台', channel: '栏目', number: '号码', zodiac: '生肖' };
const TYPES = ['platform', 'channel', 'number', 'zodiac'];

export default function FavoritePanel({ reload = 0 }: { reload?: number }) {
  const [tick, setTick] = useState(0);
  const { data, loading, error } = useApi<{ rows: Fav[] }>(`/api/system/decision/favorite?r=${reload}&_=${tick}`);
  const [type, setType] = useState('number');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const grouped = useMemo(() => {
    const m: Record<string, Fav[]> = {};
    for (const f of data?.rows ?? []) (m[f.fav_type] ??= []).push(f);
    return m;
  }, [data]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;

  const add = async () => {
    const k = key.trim();
    if (!k) { setMsg('请填写收藏对象'); return; }
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/system/decision/favorite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, key: k, label: k }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg(j.error ?? '添加失败'); return; }
      setKey(''); setTick((t) => t + 1);
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };

  const remove = async (f: Fav) => {
    setBusy(true); setMsg('');
    try {
      const res = await fetch(`/api/system/decision/favorite?type=${encodeURIComponent(f.fav_type)}&key=${encodeURIComponent(f.fav_key)}`, { method: 'DELETE' });
      if (!res.ok) { const j = await res.json().catch(() => ({})); setMsg(j.error ?? '删除失败'); return; }
      setTick((t) => t + 1);
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };

  const total = data?.rows.length ?? 0;

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        收藏你关注的平台 / 栏目 / 号码 / 生肖，按账号隔离保存。后续可基于收藏做个性化信号过滤与按人阈值（规划中）。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head"><h2>添加收藏
          <HelpInfo summary="收藏你关注的平台/号码/生肖，按账号保存" title="自选收藏 · 怎么用">
            <HelpH>这是什么</HelpH>
            把你常看的平台、号码、生肖收藏起来，下次不用到处找。收藏按你的账号保存，别人看不到。
            <HelpH>怎么用</HelpH>
            ① 选「类型」（平台/栏目/号码/生肖）；② 选或填「对象」（号码、生肖是下拉选，平台/栏目填名字）；③ 点「添加」。下方按类型分组展示，点红色 × 删除。
            <HelpH>后续</HelpH>
            收藏将用于个性化信号过滤和按人阈值（规划中），先攒着你的关注列表。
          </HelpInfo>
        </h2><span className="ins-muted">共 {total} 项</span></div>
        <div className="sys-calc-bar" data-no-export>
          <label className="sys-calc-item"><span>类型</span>
            <Select size="small" value={type} onChange={(e) => { setType(e.target.value); setKey(''); }} sx={{ ...PICKER_SX, minWidth: 96 }}>
              {TYPES.map((t) => <MenuItem key={t} value={t} sx={{ fontSize: 12.5 }}>{TYPE_LABEL[t]}</MenuItem>)}
            </Select>
          </label>
          <label className="sys-calc-item"><span>对象</span>
            {type === 'number' ? (
              <Select size="small" value={key} onChange={(e) => setKey(e.target.value)} sx={{ ...PICKER_SX, minWidth: 80 }} displayEmpty>
                <MenuItem value="" sx={{ fontSize: 12.5 }}>选号码</MenuItem>
                {Array.from({ length: 49 }, (_, i) => String(i + 1)).map((n) => <MenuItem key={n} value={n} sx={{ fontSize: 12.5 }}>{n}</MenuItem>)}
              </Select>
            ) : type === 'zodiac' ? (
              <Select size="small" value={key} onChange={(e) => setKey(e.target.value)} sx={{ ...PICKER_SX, minWidth: 80 }} displayEmpty>
                <MenuItem value="" sx={{ fontSize: 12.5 }}>选生肖</MenuItem>
                {ZODIAC_ORDER.map((z) => <MenuItem key={z} value={z} sx={{ fontSize: 12.5 }}>{z}</MenuItem>)}
              </Select>
            ) : (
              <TextField size="small" placeholder={type === 'platform' ? '平台名' : '栏目名 / pid'} value={key} onChange={(e) => setKey(e.target.value)}
                sx={{ ...PICKER_SX, width: 180, '& .MuiInputBase-root': { height: 30, minHeight: 30, fontSize: 12 } }} />
            )}
          </label>
          <Button size="small" variant="contained" onClick={add} disabled={busy || !key.trim()} sx={{ height: 30, fontSize: 12 }}>添加</Button>
          {msg && <span style={{ fontSize: 12, color: '#b23a3a' }}>{msg}</span>}
        </div>
      </section>

      {TYPES.map((t) => (grouped[t]?.length ? (
        <section className="ins-card" key={t}>
          <div className="ins-card-head"><h2>{TYPE_LABEL[t]}（{grouped[t].length}）</h2></div>
          <div className="ins-num-chips" style={{ gap: 6 }}>
            {grouped[t].map((f) => (
              <span key={f.id} className="ins-tag" style={{ background: '#eef2f8', color: '#3b4656', display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px' }}>
                {f.fav_label || f.fav_key}
                <DeleteOutline sx={{ fontSize: 14, cursor: 'pointer', color: '#b23a3a' }} onClick={() => remove(f)} />
              </span>
            ))}
          </div>
        </section>
      ) : null))}

      {total === 0 && <div className="ins-empty" style={{ padding: 20, textAlign: 'center', color: '#8a94a3', fontSize: 12 }}>还没有收藏，先在上方添加。</div>}
    </>
  );
}