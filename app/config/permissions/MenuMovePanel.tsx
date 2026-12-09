'use client';
// 菜单结构管理（仅超级管理员）：把二级菜单移动到其它一级菜单下 + 调整一级目录/二级菜单顺序。
// 顺序用 ↑↓ 调整，点「保存顺序」批量写 conf_menu.sort_order；授权按 code 不变。
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  MenuItem, Paper, Stack, TextField, Typography,
} from '@mui/material';
import { useApi } from '@/components/useApi';

type Item = { code: string; title: string; path: string | null; menuScope: string; status?: number; children?: any[] };
type Group = { code: string; title: string; menuScope: string; children: Item[] };

const SCOPE_TAG = (scope: string) => (
  <span style={{
    display: 'inline-block', fontSize: 10.5, lineHeight: '16px', padding: '0 6px', borderRadius: 5,
    whiteSpace: 'nowrap', fontWeight: 600,
    color: scope === 'system' ? '#8e1b1b' : '#1b5e20',
    background: scope === 'system' ? '#f5c2c7' : '#c8e6c9',
    border: `1px solid ${scope === 'system' ? '#e57373' : '#81c784'}`,
  }}>{scope === 'system' ? '系统' : '业务'}</span>
);

function swap<T>(arr: T[], i: number, j: number) {
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}

const GRID = 'minmax(0,1fr) 34px 104px';
const gridBtn = { minWidth: 20, width: 20, height: 20, px: 0, py: 0, fontSize: 11, lineHeight: 1, textTransform: 'none' } as const;

export default function MenuMovePanel() {
  const [tick, setTick] = useState(0);
  const { data, loading, error } = useApi<{ groups: Group[] }>(`/api/config/menus?includeSystem=1&_=${tick}`);
  const [layout, setLayout] = useState<Group[] | null>(null);
  const [move, setMove] = useState<{ item: Item; fromCode: string } | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // 接口返回后同步草稿；之后的 ↑↓ 只改本地草稿
  useEffect(() => {
    setLayout(data?.groups ? data.groups.map((g) => ({ ...g, children: [...g.children] })) : null);
  }, [data]);

  const groups = layout ?? data?.groups ?? [];
  const base = data?.groups ?? [];

  const dirty = useMemo(() => {
    if (!layout) return false;
    if (layout.length !== base.length) return true;
    for (let i = 0; i < layout.length; i++) {
      if (layout[i].code !== base[i].code) return true;
      const bg = base.find((g) => g.code === layout[i].code);
      if (!bg) return true;
      const a = layout[i].children.map((c) => c.code).join('|');
      const b = bg.children.map((c) => c.code).join('|');
      if (a !== b) return true;
    }
    return false;
  }, [layout, base]);

  const mutate = (fn: (arr: Group[]) => void) => {
    setLayout((prev) => {
      const arr = (prev ?? data?.groups ?? []).map((g) => ({ ...g, children: [...g.children] }));
      fn(arr);
      return arr;
    });
  };
  const moveGroup = (gi: number, dir: -1 | 1) => mutate((arr) => swap(arr, gi, gi + dir));
  const moveChild = (gi: number, ci: number, dir: -1 | 1) => mutate((arr) => swap(arr[gi].children, ci, ci + dir));

  const targets = move ? groups.filter((g) => g.code !== move.fromCode) : [];
  const crossScope = !!move && !!target && groups.find((g) => g.code === target)?.menuScope !==
    groups.find((g) => g.code === move.fromCode)?.menuScope;

  async function doMove() {
    if (!move || !target) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/config/menus/move', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: move.item.code, parentCode: target }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? `HTTP ${r.status}`);
      setMsg({ kind: 'success', text: `已移动【${move.item.title}】到【${groups.find((g) => g.code === target)?.title}】。${d.crossScope ? '跨范围仅改展示归属，授权体系不变（系统菜单仍走系统授权）。' : '用户侧分组随授权自动生效。'}` });
      setMove(null); setTarget('');
      setLayout(null);
      setTick((t) => t + 1);
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally { setBusy(false); }
  }

  async function saveOrder() {
    if (!dirty || saving) return;
    setSaving(true); setMsg(null);
    try {
      const r = await fetch('/api/config/menus/reorder', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groups: groups.map((g) => g.code),
          children: groups.map((g) => ({ parentCode: g.code, codes: g.children.map((c) => c.code) })),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? `HTTP ${r.status}`);
      setMsg({ kind: 'success', text: `顺序已保存：一级目录 ${d.groups ?? groups.length} 个、二级菜单 ${d.items ?? 0} 个（只改显示顺序，不影响授权）。` });
      setLayout(null);
      setTick((t) => t + 1);
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally { setSaving(false); }
  }

  return (
    <Paper sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700 }}>菜单结构管理</Typography>
        <Chip size="small" label="仅超级管理员" color="warning" variant="outlined" sx={{ fontSize: 11 }} />
        <Typography sx={{ fontSize: 12, color: '#8a94a3' }}>
          用 ↑↓ 调整一级目录/二级菜单顺序；点「保存顺序」生效。移动只改分组归属，授权按 code 不变。
        </Typography>
        <span style={{ flex: 1 }} />
        {dirty && <span style={{ fontSize: 11.5, color: '#b26a1b' }}>顺序未保存</span>}
        <Button size="small" disabled={!dirty || saving || busy} onClick={() => setLayout(null)} sx={{ textTransform: 'none' }}>重置顺序</Button>
        <Button size="small" variant="contained" disabled={!dirty || saving || busy} onClick={() => { void saveOrder(); }} sx={{ textTransform: 'none' }}>
          {saving ? '保存中…' : '保存顺序'}
        </Button>
      </Stack>
      {msg && <Alert severity={msg.kind} sx={{ mb: 1 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      {loading && !data ? <Typography sx={{ fontSize: 12, color: '#8a94a3' }}>加载中…</Typography> : (
        <div className="system-menu-grid" style={{ maxHeight: 'calc(100dvh - 250px)', minHeight: 200, overflow: 'auto', alignContent: 'start' }}>
          {groups.map((g, gi) => (
            <div key={g.code} style={{
              border: '1px solid #d8dee7',
              borderLeft: `6px solid ${g.menuScope === 'system' ? '#c62828' : '#2e7d32'}`,
              borderRadius: 8, display: 'flex', flexDirection: 'column', background: '#fff',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#111827', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }} title={g.code}>
                  {g.title}<span style={{ fontSize: 10.5, fontWeight: 400, color: '#9aa5b1', marginLeft: 2 }}>（{g.code}）</span>
                </span>
                {SCOPE_TAG(g.menuScope)}
                <span style={{ fontSize: 10.5, color: '#8a94a3' }}>{g.children.length} 页</span>
                <span style={{ flex: 1 }} />
                <Button size="small" variant="outlined" disabled={gi === 0 || saving} onClick={() => moveGroup(gi, -1)} sx={gridBtn} title="一级目录上移">↑</Button>
                <Button size="small" variant="outlined" disabled={gi === groups.length - 1 || saving} onClick={() => moveGroup(gi, 1)} sx={gridBtn} title="一级目录下移">↓</Button>
              </div>
              <div style={{
                display: 'grid', gridTemplateColumns: GRID, gap: 6,
                padding: '3px 8px', background: '#e3edf8', borderTop: '1px solid #cfd8e3',
                fontSize: 11, fontWeight: 600, color: '#3b4656',
              }}>
                <span>菜单</span><span>顺序</span><span style={{ textAlign: 'right' }}>调整</span>
              </div>
              <div>
                {g.children.map((i, ci) => (
                  <div key={i.code} style={{
                    display: 'grid', gridTemplateColumns: GRID, gap: 6, alignItems: 'center',
                    padding: '3px 8px', borderTop: '1px solid #eef1f5', opacity: i.status === 0 ? 0.55 : 1,
                  }}>
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, color: '#4a5563' }} title={`${i.title}（${i.code}）`}>
                      {i.title}
                      {i.status === 0 && <span style={{ fontSize: 10, color: '#8a94a3' }}>（停用）</span>}
                      <span style={{ fontSize: 10.5, color: '#9aa5b1', marginLeft: 2 }}>（{i.code}）</span>
                    </span>
                    <span style={{ fontSize: 10.5, color: '#9aa5b1', textAlign: 'center' }}>{ci + 1}</span>
                    <span style={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                      <Button size="small" variant="outlined" disabled={ci === 0 || saving} onClick={() => moveChild(gi, ci, -1)} sx={gridBtn} title="上移">↑</Button>
                      <Button size="small" variant="outlined" disabled={ci === g.children.length - 1 || saving} onClick={() => moveChild(gi, ci, 1)} sx={gridBtn} title="下移">↓</Button>
                      <Button size="small" variant="outlined" disabled={saving || dirty}
                        onClick={() => { setMove({ item: i, fromCode: g.code }); setTarget(''); }}
                        sx={{ ...gridBtn, width: 'auto', px: '5px', fontSize: 10.5 }} title={dirty ? '请先保存顺序再移动' : '移动到其它目录'}>移动</Button>
                    </span>
                  </div>
                ))}
                {!g.children.length && (
                  <div style={{ padding: '6px 8px', fontSize: 11.5, color: '#9aa5b1', borderTop: '1px solid #eef1f5' }}>（无二级菜单）</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!move} onClose={() => setMove(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 14 }}>移动二级菜单【{move?.item.title}】</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 12, color: '#8a94a3', mb: 1 }}>
            当前目录：{groups.find((g) => g.code === move?.fromCode)?.title}。选择目标一级目录：
          </Typography>
          <TextField select size="small" fullWidth value={target} onChange={(e) => setTarget(e.target.value)} sx={{ '& .MuiInputBase-root': { fontSize: 12.5 } }}>
            {targets.map((g) => <MenuItem key={g.code} value={g.code} sx={{ fontSize: 12.5 }}>{g.title}（{g.menuScope === 'system' ? '系统' : '业务'}）</MenuItem>)}
          </TextField>
          {crossScope && (
            <Alert severity="info" sx={{ mt: 1, fontSize: 12 }}>
              跨范围移动：只改侧边栏展示归属（被授权用户将看到目标目录名），授权体系不变——系统菜单仍在「系统授权」勾选，业务菜单仍在「用户授权」勾选。
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setMove(null)}>取消</Button>
          <Button size="small" variant="contained" disabled={!target || busy} onClick={doMove}>{busy ? '移动中…' : '确认移动'}</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
