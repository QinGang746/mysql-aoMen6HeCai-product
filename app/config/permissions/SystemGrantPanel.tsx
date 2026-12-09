'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, CircularProgress, Snackbar, TextField,
} from '@mui/material';

type Scope = 'business' | 'system';
type Feature = {
  code: string; title: string; status: number;
  menuScope: Scope; effectiveScope: Scope;
};
type Item = Feature & { path: string | null; tabs: Feature[]; actions: Feature[] };
type Group = { code: string; title: string; status: number; menuScope: Scope; effectiveScope: Scope; children: Item[] };
type U = { id: number; username: string; nickname: string | null; role: string; status: number };

function ScopeTag({ raw, effective }: { raw: Scope; effective: Scope }) {
  const system = effective === 'system';
  const text = raw === 'system' ? '系统' : system ? '继承系统' : '业务';
  return (
    <span style={{
      display: 'inline-block', fontSize: 10.5, lineHeight: '16px', padding: '0 5px',
      borderRadius: 5, whiteSpace: 'nowrap', fontWeight: 600,
      color: system ? '#8e1b1b' : '#1b5e20',
      background: system ? '#f5c2c7' : '#c8e6c9',
      border: `1px solid ${system ? '#e57373' : '#81c784'}`,
    }}>
      {text}
    </span>
  );
}

const roleText = (r: string) => (r === 'admin' ? '管理员' : '普通用户');
const statusInfo = (s: number) => {
  if (s === 0) return { t: '禁用', bg: '#e9ecef', fg: '#6b7788' };
  if (s === 2) return { t: '待激活', bg: '#fdf0cf', fg: '#9a6a00' };
  if (s === 3) return { t: '锁定', bg: '#f8d7da', fg: '#a1262b' };
  return { t: '正常', bg: '#d9f0d5', fg: '#2e6b12' };
};

export default function SystemGrantPanel() {
  const [users, setUsers] = useState<U[]>([]);
  const [uid, setUid] = useState<number | null>(null);
  const [kw, setKw] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadingGrant, setLoadingGrant] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [ur, sr] = await Promise.all([
          fetch('/api/config/permissions/users', { cache: 'no-store' }),
          fetch('/api/config/system-menus', { cache: 'no-store' }),
        ]);
        const [ud, sd] = await Promise.all([ur.json(), sr.json()]);
        if (!ur.ok) throw new Error(ud?.error || '加载用户失败');
        if (!sr.ok) throw new Error(sd?.error || '加载系统菜单失败');
        if (!alive) return;
        const list: U[] = (ud.rows || []).filter((u: U) => u.role !== 'super_admin');
        const tree: Group[] = (sd.groups || [])
          .map((g: Group) => ({
            ...g,
            children: (g.children || [])
              .map((c) => ({
                ...c,
                tabs: (c.tabs || []).filter((t) => t.effectiveScope === 'system'),
                actions: (c.actions || []).filter((a) => a.effectiveScope === 'system'),
              }))
              .filter((c) => c.effectiveScope === 'system' || c.tabs.length > 0 || c.actions.length > 0),
          }))
          .filter((g: Group) => g.children.length > 0);
        setUsers(list);
        setGroups(tree);
        setUid(list[0]?.id ?? null);
      } catch (e: any) {
        if (alive) setErr(e?.message || String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const loadGrants = useCallback(async (id: number) => {
    setLoadingGrant(true);
    setErr('');
    try {
      const r = await fetch(`/api/config/system-grants?userId=${id}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || '加载系统授权失败');
      const codes = new Set<string>(d.menuCodes || []);
      setSelected(codes);
      setSaved(new Set(codes));
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setLoadingGrant(false);
    }
  }, []);

  useEffect(() => {
    if (uid) void loadGrants(uid);
  }, [uid, loadGrants]);

  const selectedUser = users.find((u) => u.id === uid) || null;
  const shownUsers = useMemo(
    () => users.filter((u) => !kw || `${u.username}${u.nickname ?? ''}`.includes(kw)),
    [users, kw],
  );
  const dirty = selected.size !== saved.size || [...selected].some((c) => !saved.has(c));

  const groupCodes = (g: Group) => g.children.flatMap((c) => [
    ...(c.effectiveScope === 'system' ? [c.code] : []),
    ...c.tabs.map((t) => t.code),
    ...c.actions.map((a) => a.code),
  ]);

  const togglePage = (c: Item) => {
    if (c.effectiveScope !== 'system') return;
    setSelected((prev) => {
      const n = new Set(prev);
      const all = [c.code, ...c.tabs.map((t) => t.code), ...c.actions.map((a) => a.code)];
      const on = !n.has(c.code);
      all.forEach((code) => { if (on) n.add(code); else n.delete(code); });
      return n;
    });
  };

  const toggleFeature = (c: Item, f: Feature) => setSelected((prev) => {
    const n = new Set(prev);
    if (n.has(f.code)) n.delete(f.code);
    else {
      n.add(f.code);
      if (c.effectiveScope === 'system') n.add(c.code);
    }
    return n;
  });

  const toggleGroup = (g: Group) => {
    const codes = groupCodes(g);
    if (!codes.length) return;
    const all = codes.every((c) => selected.has(c));
    setSelected((prev) => {
      const n = new Set(prev);
      codes.forEach((c) => { if (all) n.delete(c); else n.add(c); });
      return n;
    });
  };

  async function save() {
    if (!uid || saving || !dirty) return;
    setSaving(true);
    setErr('');
    try {
      const r = await fetch('/api/config/system-grants', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid, menuCodes: [...selected] }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || '保存失败');
      const codes = new Set<string>(d.menuCodes || [...selected]);
      setSelected(codes);
      setSaved(new Set(codes));
      setToast('系统授权已保存');
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div style={{ padding: 20 }}><CircularProgress size={22} /></div>;

  return (
    <div className="perm-layout">
      {/* 左：用户列表 */}
      <div className="dash-card" style={{ padding: 10, height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <TextField
          size="small" placeholder="搜索用户名/昵称" value={kw}
          onChange={(e) => setKw(e.target.value)}
          sx={{
            mb: 0.75,
            '& .MuiOutlinedInput-root': {
              height: 30, fontSize: 12.5, borderRadius: '8px', background: '#fff',
              '& fieldset': { borderColor: '#e5e9ef' },
              '&:hover fieldset': { borderColor: '#4f7fc0' },
              '&.Mui-focused fieldset': { borderColor: '#4f7fc0', borderWidth: 1 },
            },
            '& .MuiOutlinedInput-input': { p: 0, height: 30, boxSizing: 'border-box' },
          }}
        />
        <div style={{ overflow: 'auto', flex: 1, minHeight: 0 }}>
          <table className="fq-tb perm-user-table">
            <thead><tr><th style={{ textAlign: 'left' }}>用户</th><th>角色</th><th>状态</th></tr></thead>
            <tbody>
              {shownUsers.map((u) => {
                const st = statusInfo(u.status);
                return (
                  <tr
                    key={u.id}
                    onClick={() => setUid(u.id)}
                    style={{ cursor: 'pointer', background: u.id === uid ? '#e8f0fb' : undefined }}
                  >
                    <td style={{ textAlign: 'left' }}>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{u.username}</div>
                      <div style={{ fontSize: 11, color: '#8a94a3' }}>{u.nickname || '—'}</div>
                    </td>
                    <td style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>{roleText(u.role)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-block', fontSize: 10.5, lineHeight: '16px', padding: '0 5px', borderRadius: 5, background: st.bg, color: st.fg }}>
                        {st.t}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {shownUsers.length === 0 && (
                <tr><td colSpan={3} style={{ color: '#8a94a3', padding: 12 }}>没有可配置的用户</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 右：系统权限授权 */}
      <div className="dash-card" style={{ padding: 14, height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 600, color: '#2f3a4a' }}>
            {selectedUser ? `${selectedUser.username}（${roleText(selectedUser.role)}）` : '请选择用户'}
          </h3>
          <span style={{ fontSize: 11.5, color: '#8a94a3' }}>仅超级管理员可维护</span>
          <span style={{ flex: 1 }} />
          {dirty && <span style={{ fontSize: 11.5, color: '#b45309' }}>待保存</span>}
          <Button size="small" variant="contained" onClick={save} disabled={saving || loadingGrant || !uid || !dirty}>
            {saving ? '保存中…' : '保存系统授权'}
          </Button>
        </div>
        <p className="dash-note" style={{ margin: '0 0 10px', fontSize: 12 }}>
          系统权限不在「用户授权」里展示；在这里单独授权后，被授权用户才能看到对应系统菜单。
        </p>

        {err && <Alert severity="error" onClose={() => setErr('')} sx={{ mb: 1, fontSize: 12 }}>{err}</Alert>}
        {!users.length && <Alert severity="info">没有可配置的管理员或普通用户。</Alert>}
        {loadingGrant ? <CircularProgress size={22} /> : (
          <div className="system-menu-grid" style={{ flex: 1, minHeight: 0, overflow: 'auto', alignContent: 'start' }}>
            {groups.map((g) => {
              const codes = groupCodes(g);
              const checked = codes.length > 0 && codes.every((c) => selected.has(c));
              const indeterminate = !checked && codes.some((c) => selected.has(c));
              return (
                <div key={g.code} style={{ border: '1px solid #d8dee7', borderLeft: '8px solid #c62828', borderRadius: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: '#111827' }}>{g.title}</span>
                    <ScopeTag raw={g.menuScope} effective={g.effectiveScope} />
                    <span style={{ fontSize: 10.5, color: '#8a94a3' }}>{g.children.length} 个页面</span>
                    <span style={{ flex: 1 }} />
                    <Checkbox size="small" checked={checked} indeterminate={indeterminate} onChange={() => toggleGroup(g)} sx={{ p: 0.25 }} />
                  </div>
                  <div style={{
                    display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 46px 64px 42px', gap: 6,
                    padding: '4px 10px', background: '#e3edf8', borderTop: '1px solid #cfd8e3',
                    fontSize: 11, fontWeight: 600, color: '#3b4656',
                  }}>
                    <span>菜单</span><span>类型</span><span>级别</span><span style={{ textAlign: 'center' }}>选择</span>
                  </div>
                  <div>
                    {g.children.map((c) => {
                      const features = [
                        ...c.tabs.map((t) => ({ ...t, kind: 'Tab' })),
                        ...c.actions.map((a) => ({ ...a, kind: '操作' })),
                      ];
                      return (
                        <div key={c.code} style={{ borderTop: '1px solid #eef1f5', padding: '4px 10px' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 46px 64px 42px', gap: 6, alignItems: 'center' }}>
                            <span style={{ fontSize: 12.5, fontWeight: 500, color: '#4a5563', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.title}</span>
                            <span style={{ fontSize: 11, color: '#8a94a3' }}>页面</span>
                            <span><ScopeTag raw={c.menuScope} effective={c.effectiveScope} /></span>
                            <span style={{ textAlign: 'center' }}>
                              {c.effectiveScope === 'system'
                                ? <Checkbox size="small" checked={selected.has(c.code)} onChange={() => togglePage(c)} sx={{ p: 0.25 }} />
                                : <span style={{ fontSize: 11, color: '#a0a8b4' }}>—</span>}
                            </span>
                          </div>
                          {features.length > 0 && (
                            <div style={{ borderTop: '1px dashed #eef1f5', marginTop: 3, paddingTop: 1 }}>
                              {features.map((f) => {
                                const locked = c.effectiveScope === 'system' && !selected.has(c.code);
                                return (
                                  <div key={f.code} style={{
                                    display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 46px 64px 42px', gap: 6,
                                    alignItems: 'center', padding: '1px 0 1px 12px', opacity: locked ? 0.5 : 1,
                                  }}>
                                    <span style={{ fontSize: 12, color: '#5b6673', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.title}</span>
                                    <span style={{ fontSize: 11, color: '#9a5b00' }}>{f.kind}</span>
                                    <span><ScopeTag raw={f.menuScope} effective={f.effectiveScope} /></span>
                                    <span style={{ textAlign: 'center' }}>
                                      <Checkbox
                                        size="small" checked={selected.has(f.code)}
                                        onChange={() => toggleFeature(c, f)} disabled={locked} sx={{ p: 0.25 }}
                                      />
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {!groups.length && <Alert severity="info">当前没有系统级别的菜单，请先在「系统菜单」中设置。</Alert>}
          </div>
        )}
      </div>

      <Snackbar open={!!toast} autoHideDuration={3000} onClose={() => setToast('')} message={toast} />
    </div>
  );
}
