'use client';
// 菜单名称管理（仅超级管理员）：修改 conf_menu.title，只影响侧边栏/权限树的显示名称。
// 布局对齐「系统菜单」：一级目录一张卡片（左侧业务绿/系统红色条），卡内按 页面 / 页内 Tab / 操作 分行；
// 页内项默认折叠，点「展开」后再改，避免 90+ 行铺开；搜索时自动展开命中的页内项。
import { useMemo, useState } from 'react';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useApi } from '@/components/useApi';

type Node = { code: string; title: string; status?: number; menuScope?: string; effectiveScope?: string };
type Item = Node & { tabs?: Node[]; actions?: Node[] };
type Group = Node & { children: Item[] };

type FlatRow = { code: string; title: string };
type Scope = 'business' | 'system';

const GRID = 'minmax(0,1fr) 56px 62px minmax(80px, 130px)';

function ScopeTag({ scope }: { scope: Scope }) {
  const system = scope === 'system';
  return (
    <span style={{
      display: 'inline-block', fontSize: 10.5, lineHeight: '16px', padding: '0 6px',
      borderRadius: 5, whiteSpace: 'nowrap', fontWeight: 600,
      color: system ? '#8e1b1b' : '#1b5e20',
      background: system ? '#f5c2c7' : '#c8e6c9',
      border: `1px solid ${system ? '#e57373' : '#81c784'}`,
    }}>{system ? '系统' : '业务'}</span>
  );
}

const scopeOf = (n: Node): Scope => ((n.effectiveScope ?? n.menuScope) === 'system' ? 'system' : 'business');

export default function MenuTitlePanel() {
  const [tick, setTick] = useState(0);
  const { data, loading, error } = useApi<{ groups: Group[] }>(`/api/config/menus?includeSystem=1&_=${tick}`);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [openFeat, setOpenFeat] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const groups = data?.groups ?? [];

  // 全部菜单（用于计算改动）：一级目录 + 页面 + 页内 Tab/操作
  const rows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    for (const g of groups) {
      out.push({ code: g.code, title: g.title });
      for (const c of g.children ?? []) {
        out.push({ code: c.code, title: c.title });
        for (const t of [...(c.tabs ?? []), ...(c.actions ?? [])]) out.push({ code: t.code, title: t.title });
      }
    }
    return out;
  }, [groups]);

  const kw = q.trim().toLowerCase();
  const hit = (x: Node) => !kw || x.code.toLowerCase().includes(kw) || x.title.toLowerCase().includes(kw);
  // 搜索时：目录命中则整块保留；否则只保留命中的页面及其命中的页内项
  const viewGroups = useMemo(() => groups.map((g) => {
    const groupHit = hit(g);
    const kids = (g.children ?? []).map((c) => {
      const childHit = groupHit || hit(c);
      const all = [...(c.tabs ?? []), ...(c.actions ?? [])];
      const feats = childHit ? all : all.filter(hit);
      return { c, feats, show: childHit || feats.length > 0 };
    }).filter((x) => x.show);
    return { g, kids, show: groupHit || kids.length > 0 };
  }).filter((x) => x.show), [groups, kw]); // eslint-disable-line react-hooks/exhaustive-deps

  const valueOf = (code: string, title: string) => draft[code] ?? title;
  const changed = rows.filter((r) => draft[r.code] !== undefined && draft[r.code].trim() !== r.title);
  const invalid = changed.find((r) => !draft[r.code].trim());
  const setTitle = (code: string, v: string) => setDraft((prev) => ({ ...prev, [code]: v.slice(0, 50) }));
  const toggleFeat = (code: string) => setOpenFeat((prev) => ({ ...prev, [code]: !prev[code] }));

  const save = async () => {
    if (!changed.length) return;
    if (invalid) { setMsg({ kind: 'error', text: `【${invalid.title || invalid.code}】名称不能为空` }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/config/menus/title', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: changed.map((x) => ({ code: x.code, title: draft[x.code].trim() })) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? `HTTP ${r.status}`);
      setDraft({});
      setTick((t) => t + 1);
      setMsg({ kind: 'success', text: `已更新 ${d.updated ?? changed.length} 个菜单名称（仅影响显示，不影响权限与层级）` });
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally { setBusy(false); }
  };

  // 名称输入：统一常规字重与字号（与「系统菜单」正文一致），修改过的浅黄底用于区分
  const titleInput = (code: string, title: string) => (
    <TextField size="small" value={valueOf(code, title)} onChange={(e) => setTitle(code, e.target.value)}
      title="点击修改显示名称"
      sx={{
        width: '100%', minWidth: 0,
        '& .MuiInputBase-root': {
          height: 28, fontSize: 12, bgcolor: draft[code] !== undefined ? '#fffbe8' : '#fbfcfe',
          '& fieldset': { borderColor: '#dfe5ec' },
          '&:hover fieldset': { borderColor: '#9cc0ea' },
          '&.Mui-focused fieldset': { borderColor: '#4f7fc0', borderWidth: 2 },
        },
        '& .MuiInputBase-input': { py: 0.3, fontWeight: 400, color: '#111827' },
      }} />
  );

  const typeLabel = (label: string, color: string) => (
    <span style={{ fontSize: 11, whiteSpace: 'nowrap', color }}>{label}</span>
  );

  return (
    <Paper sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700 }}>菜单名称管理</Typography>
        <span style={{
          fontSize: 10.5, lineHeight: '16px', padding: '0 6px', borderRadius: 5, whiteSpace: 'nowrap',
          fontWeight: 600, color: '#8e1b1b', background: '#f5c2c7', border: '1px solid #e57373',
        }}>仅超级管理员</span>
        <Typography sx={{ fontSize: 12, color: '#8a94a3' }}>
          修改菜单在侧边栏/权限树里的显示名称；code、路径、层级、业务/系统归属与用户授权都不变。
        </Typography>
        <Box sx={{ flex: 1 }} />
        <TextField size="small" placeholder="搜索名称 / code" value={q} onChange={(e) => setQ(e.target.value)}
          sx={{ width: 180, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
        <Button size="small" disabled={!changed.length || busy} onClick={() => setDraft({})} sx={{ textTransform: 'none' }}>撤销修改</Button>
        <Button size="small" variant="contained" disabled={!changed.length || busy || !!invalid} onClick={() => { void save(); }} sx={{ textTransform: 'none' }}>
          {busy ? '保存中…' : `保存修改${changed.length ? `（${changed.length}）` : ''}`}
        </Button>
      </Stack>
      <Typography sx={{ fontSize: 11.5, color: '#9aa5b1', mb: 1 }}>
        名称最长 50 个字符；只更新 `conf_menu.title`。页内 Tab / 操作默认折叠，点「展开」编辑。
      </Typography>

      {msg && <Alert severity={msg.kind} sx={{ mb: 1 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      {loading && !data ? <Typography sx={{ fontSize: 12, color: '#8a94a3' }}>加载中…</Typography> : (
        <div className="system-menu-grid" style={{ maxHeight: 'calc(100dvh - 320px)', minHeight: 240, overflow: 'auto', alignContent: 'start' }}>
          {viewGroups.map(({ g, kids }) => {
            const gScope = scopeOf(g);
            const dirty = draft[g.code] !== undefined && draft[g.code].trim() !== g.title;
            return (
              <div key={g.code} style={{
                border: '1px solid #d8dee7',
                borderLeft: `8px solid ${gScope === 'system' ? '#c62828' : '#2e7d32'}`,
                borderRadius: 8, display: 'flex', flexDirection: 'column', background: '#fff',
              }}>
                {/* 卡片头：一级目录名称（可改） */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', flexWrap: 'wrap' }}>
                  <div style={{ width: 210, flex: 'none' }}>{titleInput(g.code, g.title)}</div>
                  <ScopeTag scope={gScope} />
                  <span style={{ fontSize: 10.5, color: '#8a94a3' }}>{kids.length} 个页面</span>
                  {dirty && <span style={{ fontSize: 10.5, color: '#b26a1b' }}>未保存</span>}
                  <span style={{ flex: 1 }} />
                  <span style={{ fontSize: 10.5, color: '#9aa5b1' }} title={g.code}>{g.code}</span>
                </div>
                {/* 列头 */}
                <div style={{
                  display: 'grid', gridTemplateColumns: GRID, gap: 6,
                  padding: '4px 10px', background: '#e3edf8', borderTop: '1px solid #cfd8e3',
                  fontSize: 11, fontWeight: 600, color: '#3b4656',
                }}>
                  <span>菜单名称（可改）</span><span>类型</span><span>级别</span><span>code</span>
                </div>
                <div style={{ flex: 1 }}>
                  {kids.map(({ c, feats }) => {
                    const cScope = scopeOf(c);
                    const childDirty = draft[c.code] !== undefined && draft[c.code].trim() !== c.title;
                    const expanded = !!kw || !!openFeat[c.code];
                    const featDirty = feats.some((f) => draft[f.code] !== undefined && draft[f.code].trim() !== f.title);
                    return (
                      <div key={c.code} style={{ borderTop: '1px solid #eef1f5', padding: '5px 10px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: GRID, gap: 6, alignItems: 'center' }}>
                          {titleInput(c.code, c.title)}
                          {typeLabel('页面', '#8a94a3')}
                          <span><ScopeTag scope={cScope} /></span>
                          <span style={{ fontSize: 11, color: '#8a94a3', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={c.code}>
                            {c.code}{childDirty ? ' · 未保存' : ''}
                          </span>
                        </div>

                        {feats.length > 0 && (
                          <>
                            <button type="button" onClick={() => toggleFeat(c.code)} style={{
                              border: 0, background: 'none', padding: '2px 0 1px 12px', margin: 0,
                              fontSize: 11, color: '#4f7fc0', cursor: 'pointer',
                            }}>
                              {expanded ? '▾ 收起' : '▸ 展开'} Tab / 操作（{feats.length}）
                              {featDirty && <span style={{ color: '#b26a1b' }}> · 有未保存</span>}
                            </button>
                            {expanded && (
                              <div style={{ borderTop: '1px dashed #eef1f5', paddingTop: 1 }}>
                                {feats.map((t) => {
                                  const isAction = (c.actions ?? []).some((a) => a.code === t.code);
                                  const tabDirty = draft[t.code] !== undefined && draft[t.code].trim() !== t.title;
                                  return (
                                    <div key={t.code} style={{
                                      display: 'grid', gridTemplateColumns: GRID, gap: 6, alignItems: 'center',
                                      padding: '2px 0 2px 12px',
                                    }}>
                                      {titleInput(t.code, t.title)}
                                      {typeLabel(isAction ? '操作' : 'Tab', isAction ? '#9a5b00' : '#9aa3b0')}
                                      <span><ScopeTag scope={scopeOf(t)} /></span>
                                      <span style={{ fontSize: 11, color: '#9aa3b0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={t.code}>
                                        {t.code}{tabDirty ? ' · 未保存' : ''}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                  {kids.length === 0 && <div style={{ padding: '8px 10px', fontSize: 12, color: '#a0a8b4' }}>暂无页面</div>}
                </div>
              </div>
            );
          })}
          {!viewGroups.length && <div style={{ padding: '24px 10px', fontSize: 12, color: '#8a94a3', textAlign: 'center' }}>没有匹配的菜单</div>}
        </div>
      )}
    </Paper>
  );
}
