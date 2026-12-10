'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, CircularProgress, Snackbar, TextField,
} from '@mui/material';
import { TAB_LINKAGE_NOTES, TAB_LINKAGE_TIPS } from '@/lib/auth/menuNotes';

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
  const [selPage, setSelPage] = useState<string | null>(null);
  const [menuKw, setMenuKw] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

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

  // 三栏布局：菜单列（系统菜单）→ 右侧只展示当前选中页面的系统权限
  const allPages = useMemo(() => groups.flatMap((g) => g.children), [groups]);
  useEffect(() => {
    if (!allPages.length) { setSelPage(null); return; }
    if (!selPage || !allPages.some((x) => x.code === selPage)) setSelPage(allPages[0].code);
  }, [allPages, selPage]);
  const curPage = allPages.find((x) => x.code === selPage) ?? null;
  const curGroup = groups.find((g) => g.children.some((c) => c.code === selPage)) ?? null;
  const menuView = useMemo(() => {
    const k = menuKw.trim();
    return groups.map((g) => {
      const kids = g.children;
      const gHit = !!k && g.title.includes(k);
      const shown = k && !gHit ? kids.filter((c) => c.title.includes(k) || c.code.includes(k)) : kids;
      return { g, kids: shown, hit: !k || gHit || shown.length > 0 };
    }).filter((x) => x.hit && x.kids.length > 0);
  }, [groups, menuKw]);
  const cancel = () => setSelected(new Set(saved));
  const toggleCollapse = (code: string) => setCollapsed((prev) => {
    const n = new Set(prev);
    if (n.has(code)) n.delete(code); else n.add(code);
    return n;
  });
  const toggleAllGroups = () => setCollapsed((prev) => (prev.size ? new Set() : new Set(groups.map((g) => g.code))));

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
    <div className="perm-work">
      {/* 第 1 列：用户 */}
      <div className="perm-col">
        <div className="perm-col-head">
          <h3>用户</h3>
          <span className="perm-col-count">{shownUsers.length} / {users.length}</span>
        </div>
        <div className="perm-col-filter">
          <TextField
            size="small" placeholder="搜索用户名/昵称" value={kw}
            onChange={(e) => setKw(e.target.value)}
            sx={{
              '& .MuiOutlinedInput-root': {
                height: 30, fontSize: 12.5, borderRadius: '8px', background: '#fff',
                '& fieldset': { borderColor: '#e5e9ef' },
                '&:hover fieldset': { borderColor: '#4f7fc0' },
                '&.Mui-focused fieldset': { borderColor: '#4f7fc0', borderWidth: 1 },
              },
              '& .MuiOutlinedInput-input': { p: 0, pl: '8px', height: 30, boxSizing: 'border-box' },
            }}
          />
        </div>
        <div className="perm-scroll">
          {shownUsers.map((u) => {
            const st = statusInfo(u.status);
            const on = u.id === uid;
            const initial = (u.nickname || u.username || '?').slice(0, 1);
            return (
              <div key={u.id} className={`perm-user${on ? ' on' : ''}`} onClick={() => setUid(u.id)}>
                <span className="perm-avatar">{initial}</span>
                <div className="perm-user-main">
                  <div className="perm-user-name">{u.username}</div>
                  <div className="perm-user-sub">{u.nickname || '—'} · {roleText(u.role)}</div>
                </div>
                <span className="perm-user-st" style={{ background: st.bg, color: st.fg }}>{st.t}</span>
              </div>
            );
          })}
          {shownUsers.length === 0 && <div className="perm-empty">没有可配置的用户</div>}
        </div>
      </div>

      {/* 第 2 列：系统菜单（一级分组可折叠） */}
      <div className="perm-col">
        <div className="perm-col-head">
          <h3 title="系统权限不在「用户授权」里展示；在这里单独授权后，被授权用户才能看到对应系统菜单">系统菜单</h3>
          <span className="perm-col-count">{allPages.length} 个页面</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="perm-mini" onClick={toggleAllGroups}>
            {collapsed.size ? '全部展开' : '全部收起'}
          </button>
        </div>
        <div className="perm-col-filter">
          <TextField
            size="small" placeholder="搜索菜单 / 页面" value={menuKw}
            onChange={(e) => setMenuKw(e.target.value)}
            sx={{
              '& .MuiOutlinedInput-root': {
                height: 30, fontSize: 12.5, borderRadius: '8px', background: '#fff',
                '& fieldset': { borderColor: '#e5e9ef' },
                '&:hover fieldset': { borderColor: '#4f7fc0' },
                '&.Mui-focused fieldset': { borderColor: '#4f7fc0', borderWidth: 1 },
              },
              '& .MuiOutlinedInput-input': { p: 0, pl: '8px', height: 30, boxSizing: 'border-box' },
            }}
          />
        </div>
        <div className="perm-scroll">
          {menuView.map(({ g, kids }) => {
            const isCollapsed = !menuKw && collapsed.has(g.code);
            return (
              <div key={g.code} className="perm-group">
                <div className="perm-group-head" onClick={() => toggleCollapse(g.code)}>
                  <span className="perm-caret">{isCollapsed ? '▸' : '▾'}</span>
                  <span className="perm-group-name">{g.title}</span>
                  <ScopeTag raw={g.menuScope} effective={g.effectiveScope} />
                  <span className="perm-group-count">{kids.length}</span>
                </div>
                {!isCollapsed && kids.map((c) => {
                  const features = [...c.tabs, ...c.actions];
                  const pageOn = selected.has(c.code);
                  const someOn = features.some((f) => selected.has(f.code));
                  return (
                    <div key={c.code}
                      className={`perm-page-item${selPage === c.code ? ' on' : ''}`}
                      onClick={() => setSelPage(c.code)}>
                      <Checkbox
                        size="small" checked={pageOn} indeterminate={!pageOn && someOn}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => togglePage(c)}
                        disabled={c.effectiveScope !== 'system'}
                        title={c.effectiveScope === 'system' ? '系统页面：勾选后本页 Tab/操作才可授权' : '业务页面：系统权限在右侧单独授权'}
                        sx={{ p: 0.25 }}
                      />
                      <span className="perm-page-name" title={c.title}>{c.title}</span>
                      <span className="perm-page-badges">
                        <i className={c.effectiveScope === 'system' ? 'sys' : ''}>{c.effectiveScope === 'system' ? '系统' : '业务'}</i>
                        {c.tabs.length > 0 && <i>Tab {c.tabs.length}</i>}
                        {c.actions.length > 0 && <i>操作 {c.actions.length}</i>}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!menuView.length && <div className="perm-empty">没有匹配的系统菜单</div>}
        </div>
      </div>

      {/* 第 3 列：当前页面系统权限 */}
      <div className="perm-col perm-detail">
        <div className="perm-detail-head">
          <div style={{ minWidth: 0 }}>
            <div className="perm-detail-title">
              {selectedUser ? `${selectedUser.username}（${roleText(selectedUser.role)}）` : '请选择用户'}
            </div>
            <div className="perm-detail-sub">
              {curPage ? `${curGroup?.title ?? ''} / ${curPage.title}` : '在中间选择菜单后配置系统权限'}
            </div>
          </div>
          <span style={{ flex: 1 }} />
          {dirty && <span className="perm-dirty">内容未保存</span>}
          <Button size="small" onClick={cancel} disabled={!dirty || saving}>取消</Button>
          <Button size="small" variant="contained" onClick={save}
            disabled={saving || loadingGrant || !uid || !dirty}>
            {saving ? '保存中…' : '保存系统授权'}
          </Button>
        </div>

        {err && <Alert severity="error" onClose={() => setErr('')} sx={{ m: 1, mb: 0, fontSize: 12 }}>{err}</Alert>}
        {!users.length && <Alert severity="info" sx={{ m: 1, mb: 0 }}>没有可配置的管理员或普通用户。</Alert>}

        {loadingGrant ? (
          <div className="perm-detail-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CircularProgress size={22} />
          </div>
        ) : !selectedUser ? (
          <div className="perm-empty">请选择左侧用户</div>
        ) : !curPage ? (
          <div className="perm-empty">当前没有可授权的系统菜单</div>
        ) : (
          <div className="perm-detail-body">
            <div className="perm-block">
              <div className="perm-block-head">页面授权<span>{curPage.code}</span></div>
              <label className="perm-row">
                <span className="perm-row-name">
                  允许访问「{curPage.title}」
                  <small>{curPage.effectiveScope === 'system' ? '系统页面' : '业务页面'}</small>
                </span>
                {curPage.effectiveScope === 'system'
                  ? <Checkbox size="small" checked={selected.has(curPage.code)}
                      onChange={() => togglePage(curPage)} disabled={saving} />
                  : <span className="perm-hint">业务页面本身在「用户授权」中管理</span>}
              </label>
            </div>

            <div className="perm-block">
              <div className="perm-block-head">页内 Tab<span>{curPage.tabs.length}</span></div>
              {curPage.tabs.length ? curPage.tabs.map((f) => {
                const locked = curPage.effectiveScope === 'system' && !selected.has(curPage.code);
                return (
                  <label key={f.code} className="perm-row" style={{ opacity: locked ? 0.55 : 1 }}>
                    <span className="perm-row-name">
                      {f.title}
                      {TAB_LINKAGE_NOTES[f.code] && <em className="perm-link-note" title={TAB_LINKAGE_TIPS[f.code]}>{TAB_LINKAGE_NOTES[f.code]}</em>}
                      <small>{f.code}</small>
                    </span>
                    <ScopeTag raw={f.menuScope} effective={f.effectiveScope} />
                    <Checkbox size="small" checked={selected.has(f.code)}
                      onChange={() => toggleFeature(curPage, f)} disabled={saving || locked} />
                  </label>
                );
              }) : <div className="perm-empty">该页面没有系统 Tab</div>}
            </div>

            <div className="perm-block">
              <div className="perm-block-head">操作权限<span>{curPage.actions.length}</span></div>
              {curPage.actions.length ? curPage.actions.map((f) => {
                const locked = curPage.effectiveScope === 'system' && !selected.has(curPage.code);
                const tab = curPage.tabs.find((t) => f.code.startsWith(`${t.code}.`)) ?? null;
                return (
                  <label key={f.code} className="perm-row" style={{ opacity: locked ? 0.55 : 1 }}>
                    <span className="perm-row-name">
                      {tab && <em className="perm-tab-tag">{tab.title} Tab →</em>}
                      {f.title}<small>{f.code}</small>
                    </span>
                    <ScopeTag raw={f.menuScope} effective={f.effectiveScope} />
                    <Checkbox size="small" checked={selected.has(f.code)}
                      onChange={() => toggleFeature(curPage, f)} disabled={saving || locked} />
                  </label>
                );
              }) : <div className="perm-empty">该页面没有系统操作</div>}
            </div>
          </div>
        )}
      </div>

      <Snackbar open={!!toast} autoHideDuration={3000} onClose={() => setToast('')} message={toast} />
    </div>
  );
}
