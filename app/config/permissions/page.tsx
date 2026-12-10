'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, CircularProgress, Snackbar, Tab, Tabs, TextField, Tooltip } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useAuth } from '@/components/AuthProvider';
import { BLOCK_TABS_SX } from '@/components/PlatformTypeTabs';
import { TAB_LINKAGE_NOTES, TAB_LINKAGE_TIPS } from '@/lib/auth/menuNotes';
import { roleRank } from '@/lib/auth/roles';
import SystemMenuPanel from './SystemMenuPanel';
import SystemGrantPanel from './SystemGrantPanel';
import MenuMovePanel from './MenuMovePanel';
import MenuTitlePanel from './MenuTitlePanel';

type U = { id: number; username: string; nickname: string | null; role: string; status: number };
type T = { code: string; title: string; status: number; effectiveScope?: 'business' | 'system' };
type M = { code: string; title: string; path: string | null; status: number; effectiveScope?: 'business' | 'system'; tabs?: T[]; actions?: T[] };
type G = { code: string; title: string; children: M[] };

const roleText = (r: string) => (r === 'super_admin' ? '超级管理员' : r === 'admin' ? '管理员' : '普通用户');
const statusInfo = (s: number) => {
  if (s === 0) return { t: '禁用', bg: '#e9ecef', fg: '#6b7788' };
  if (s === 2) return { t: '待激活', bg: '#fdf0cf', fg: '#9a6a00' };
  if (s === 3) return { t: '锁定', bg: '#f8d7da', fg: '#a1262b' };
  return { t: '正常', bg: '#d9f0d5', fg: '#2e6b12' };
};

export default function PermissionsPage() {
  const { user } = useAuth();

  const [users, setUsers] = useState<U[]>([]);
  const [groups, setGroups] = useState<G[]>([]);
  const [uid, setUid] = useState<number | null>(null);
  const [view, setView] = useState<'users' | 'system' | 'systemGrant' | 'menuMove' | 'menuTitle'>('users');
  const [granted, setGranted] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [kw, setKw] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingPerm, setLoadingPerm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [selPage, setSelPage] = useState<string | null>(null);
  const [menuKw, setMenuKw] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // 只依赖用户 id/角色，避免 AuthProvider 轮询替换对象导致整页重新拉取
  const myId = user?.id;

  useEffect(() => {
    if (!myId) return;
    let alive = true;
    (async () => {
      try {
        const [ur, mr] = await Promise.all([fetch('/api/config/permissions/users'), fetch('/api/config/menus')]);
        const [ud, md] = await Promise.all([ur.json(), mr.json()]);
        if (!ur.ok) throw new Error(ud?.error || '加载用户失败');
        if (!mr.ok) throw new Error(md?.error || '加载菜单失败');
        if (!alive) return;
        const list: U[] = ud.rows || [];
        setUsers(list);
        setGroups(md.groups || []);
        const pre = Number(new URLSearchParams(window.location.search).get('userId'));
        const hit = list.find((x) => x.id === pre);
        setUid(hit ? hit.id : list[0]?.id ?? null);
      } catch (e: any) {
        if (alive) setErr(e?.message || String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [myId]);

  useEffect(() => {
    if (!uid || !myId) return;
    let alive = true;
    setLoadingPerm(true);
    setErr('');
    fetch(`/api/config/users/${uid}/menus`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.error || '加载权限失败');
        if (alive) {
          const codes = new Set<string>(d.menuCodes || []);
          setGranted(codes);
          setSaved(new Set(codes));
        }
      })
      .catch((e) => { if (alive) setErr(e?.message || String(e)); })
      .finally(() => { if (alive) setLoadingPerm(false); });
    return () => { alive = false; };
  }, [uid, myId]);

  const selected = users.find((u) => u.id === uid) || null;
  const isSuper = user?.role === 'super_admin';
  const shownUsers = useMemo(
    () => users.filter((u) => !kw || `${u.username}${u.nickname ?? ''}`.includes(kw)),
    [users, kw],
  );
  const activeChildren = (g: G) => g.children.filter((c) => c.status === 1 && c.path);
  const activeTabs = (c: M) => (c.tabs ?? []).filter((t) => t.status === 1);
  const activeActions = (c: M) => (c.actions ?? []).filter((a) => a.status === 1);
  const canEdit = !!selected && !!user && roleRank(user.role) > roleRank(selected.role);
  const locked = !canEdit;
  const dirty = granted.size !== saved.size || [...granted].some((c) => !saved.has(c));

  // 三栏布局：中间列 = 一级分组（可折叠）+ 页面；右侧只展示当前选中页面的权限
  const allPages = useMemo(() => groups.flatMap((g) => activeChildren(g)), [groups]);
  useEffect(() => {
    if (!allPages.length) { setSelPage(null); return; }
    if (!selPage || !allPages.some((p) => p.code === selPage)) setSelPage(allPages[0].code);
  }, [allPages, selPage]);
  const curPage = allPages.find((p) => p.code === selPage) ?? null;
  const curGroup = groups.find((g) => activeChildren(g).some((c) => c.code === selPage)) ?? null;
  const curTabs = curPage ? activeTabs(curPage) : [];
  const curActions = curPage ? activeActions(curPage) : [];
  // 操作归属哪个 Tab：按 code 前缀匹配；比对方案固定归属收藏方案 Tab
  const tabOfAction = (a: T): T | null => {
    const fb = a.code === 'admin.picker.compare' ? 'admin.picker.schemes' : '';
    return curTabs.find((t) => t.code === fb || a.code.startsWith(`${t.code}.`)) ?? null;
  };
  const menuView = useMemo(() => {
    const k = menuKw.trim();
    return groups.map((g) => {
      const kids = activeChildren(g);
      const gHit = !!k && g.title.includes(k);
      const shown = k && !gHit ? kids.filter((c) => c.title.includes(k) || c.code.includes(k)) : kids;
      return { g, kids: shown, hit: !k || gHit || shown.length > 0 };
    }).filter((x) => x.hit && x.kids.length > 0);
  }, [groups, menuKw]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancel = () => setGranted(new Set(saved));
  const toggleCollapse = (code: string) => setCollapsed((prev) => {
    const n = new Set(prev);
    if (n.has(code)) n.delete(code); else n.add(code);
    return n;
  });
  const toggleAllGroups = () => setCollapsed((prev) => (prev.size ? new Set() : new Set(groups.map((g) => g.code))));

  // 从「系统菜单 / 系统授权」切回用户授权时，重新拉取菜单树和当前用户权限，
  // 避免系统菜单里改完 business/system 级别后右侧区域还是旧数据
  const refreshUserView = useCallback(async () => {
    setLoadingPerm(true);
    setErr('');
    try {
      const [mr, gr] = await Promise.all([
        fetch('/api/config/menus', { cache: 'no-store' }),
        uid ? fetch(`/api/config/users/${uid}/menus`, { cache: 'no-store' }) : Promise.resolve(null),
      ]);
      const md = await mr.json().catch(() => ({}));
      if (!mr.ok) throw new Error(md?.error || '加载菜单失败');
      setGroups(md.groups || []);
      if (gr) {
        const gd = await gr.json().catch(() => ({}));
        if (!gr.ok) throw new Error(gd?.error || '加载权限失败');
        const codes = new Set<string>(gd.menuCodes || []);
        setGranted(codes);
        setSaved(new Set(codes));
      }
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setLoadingPerm(false);
    }
  }, [uid]);

  // 勾选页面时默认勾选它的全部页内 Tab / 操作权限；取消页面时一起取消
  const toggleItem = (c: M) => setGranted((prev) => {
    const n = new Set(prev);
    const on = !n.has(c.code);
    if (on) {
      n.add(c.code);
      activeTabs(c).forEach((t) => n.add(t.code));
      activeActions(c).forEach((a) => n.add(a.code));
    } else {
      n.delete(c.code);
      activeTabs(c).forEach((t) => n.delete(t.code));
      activeActions(c).forEach((a) => n.delete(a.code));
    }
    return n;
  });

  // 单独勾选/取消页内 Tab；勾选时必须同时有页面权限
  const toggleTab = (c: M, t: T) => setGranted((prev) => {
    const n = new Set(prev);
    if (n.has(t.code)) n.delete(t.code);
    else { n.add(t.code); n.add(c.code); }
    return n;
  });

  // 单独勾选/取消操作权限；勾选时必须同时有页面权限
  const toggleAction = (c: M, a: T) => setGranted((prev) => {
    const n = new Set(prev);
    if (n.has(a.code)) n.delete(a.code);
    else { n.add(a.code); n.add(c.code); }
    return n;
  });

  async function save() {
    if (!uid || !selected || locked) return;
    setSaving(true);
    setErr('');
    try {
      const r = await fetch(`/api/config/users/${uid}/menus`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ menuCodes: [...granted] }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || '保存失败');
      const next = new Set<string>(d.granted ?? [...granted]);
      setGranted(next);
      setSaved(new Set(next));
      setToast(`已保存：新增 ${d.added} 个，收回 ${d.removed} 个`);
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div style={{ padding: 20 }}><CircularProgress /></div>;
  }

  return (
    <div className="perm-page">
      <div className="dash-card perm-head">
        <div className="perm-head-title">
          <h2>权限配置</h2>
          <Tooltip
            arrow
            placement="right"
            title={
              <div style={{ fontSize: 12, lineHeight: 1.8 }}>
                <div>超级管理员：可配置所有人的权限（超管账号默认拥有全部权限）</div>
                <div>管理员：只能配置普通用户的权限</div>
                <div>普通用户：只能查看，不能修改权限</div>
                <div>勾选页面默认勾选全部页内 Tab / 操作权限，可再单独取消。</div>
                <div>没有操作权限时，页面内对应按钮和操作列会隐藏。</div>
                <div>未手工保存过权限的用户按角色默认：管理员默认全部业务页面，普通用户默认总览/历史数据/平台预测。</div>
              </div>
            }
          >
            <span tabIndex={0} aria-label="权限配置规则" style={{ display: 'inline-flex', cursor: 'help', color: '#8a94a3' }}>
              <InfoOutlinedIcon sx={{ fontSize: 17 }} />
            </span>
          </Tooltip>
        </div>
        <p className="perm-sub">按用户勾选可访问页面、页内 Tab 与操作权限；勾选页面默认勾选全部页内权限，可再单独取消。</p>
      </div>

      {isSuper && (
        <Tabs
          value={view}
          onChange={(_e, v) => {
            const next = v as 'users' | 'system' | 'systemGrant' | 'menuMove' | 'menuTitle';
            if (next === 'users') void refreshUserView();
            setView(next);
          }}
          sx={BLOCK_TABS_SX}
        >
          <Tab value="users" label="用户授权" />
          <Tab value="system" label="系统菜单" />
          <Tab value="systemGrant" label="系统授权" />
          {isSuper && <Tab value="menuMove" label="菜单结构" />}
          {isSuper && <Tab value="menuTitle" label="菜单名称" />}
        </Tabs>
      )}

      {view === 'users' ? (
        <>
          {err && <Alert severity="error" onClose={() => setErr('')}>{err}</Alert>}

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
                {shownUsers.length === 0 && <div className="perm-empty">没有匹配的用户</div>}
              </div>
            </div>

            {/* 第 2 列：菜单（一级分组可折叠） */}
            <div className="perm-col">
              <div className="perm-col-head">
                <h3>菜单权限</h3>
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
                        <span className="perm-group-count">{kids.length}</span>
                      </div>
                      {!isCollapsed && kids.map((c) => {
                        const parentOn = granted.has(c.code);
                        const tabs = activeTabs(c);
                        const actions = activeActions(c);
                        const someOn = tabs.some((t) => granted.has(t.code)) || actions.some((a) => granted.has(a.code));
                        return (
                          <div key={c.code}
                            className={`perm-page-item${selPage === c.code ? ' on' : ''}`}
                            onClick={() => setSelPage(c.code)}>
                            <Checkbox
                              size="small" checked={parentOn} indeterminate={!parentOn && someOn}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => toggleItem(c)}
                              disabled={locked || loadingPerm}
                              sx={{ p: 0.25 }}
                            />
                            <span className="perm-page-name" title={c.title}>{c.title}</span>
                            <span className="perm-page-badges">
                              {tabs.length > 0 && <i>Tab {tabs.length}</i>}
                              {actions.length > 0 && <i>操作 {actions.length}</i>}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                {menuView.length === 0 && <div className="perm-empty">没有匹配的菜单</div>}
              </div>
            </div>

            {/* 第 3 列：当前页面权限 */}
            <div className="perm-col perm-detail">
              <div className="perm-detail-head">
                <div style={{ minWidth: 0 }}>
                  <div className="perm-detail-title">
                    {selected ? `${selected.username}${selected.nickname ? `（${selected.nickname}）` : ''}` : '请选择用户'}
                  </div>
                  <div className="perm-detail-sub">
                    {curPage ? `${curGroup?.title ?? ''} / ${curPage.title}` : '在中间选择菜单后配置权限'}
                  </div>
                </div>
                <span style={{ flex: 1 }} />
                {dirty && <span className="perm-dirty">内容未保存</span>}
                <Button size="small" onClick={cancel} disabled={!dirty || saving}>取消</Button>
                <Button size="small" variant="contained" onClick={save}
                  disabled={saving || loadingPerm || !uid || locked || !dirty}>
                  {saving ? '保存中…' : '保存权限'}
                </Button>
              </div>

              {selected && locked && (
                <Alert severity="info" sx={{ m: 1, mb: 0 }}>
                  {selected.role === 'super_admin'
                    ? '超级管理员默认拥有全部菜单，无需配置。'
                    : user?.role === 'user'
                      ? '普通用户只能查看权限，不能修改。'
                      : `当前角色（${roleText(user?.role || '')}）只能查看该用户权限，不能修改同级或更高级角色。`}
                </Alert>
              )}

              {loadingPerm ? (
                <div className="perm-detail-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <CircularProgress size={22} />
                </div>
              ) : !selected ? (
                <div className="perm-empty">请选择左侧用户</div>
              ) : !curPage ? (
                <div className="perm-empty">该用户没有可配置的页面</div>
              ) : (
                <div className="perm-detail-body">
                  <div className="perm-block">
                    <div className="perm-block-head">页面访问<span>{curPage.code}</span></div>
                    <label className="perm-row">
                      <span className="perm-row-name">允许访问「{curPage.title}」</span>
                      <Checkbox size="small" checked={granted.has(curPage.code)}
                        onChange={() => toggleItem(curPage)} disabled={locked || saving} />
                    </label>
                  </div>

                  <div className="perm-block">
                    <div className="perm-block-head">页内 Tab<span>{curTabs.length}</span></div>
                    {curTabs.length ? curTabs.map((t) => (
                      <label key={t.code} className="perm-row" style={{ opacity: granted.has(curPage.code) ? 1 : 0.55 }}>
                        <span className="perm-row-name">
                          {t.title}
                          {TAB_LINKAGE_NOTES[t.code] && <em className="perm-link-note" title={TAB_LINKAGE_TIPS[t.code]}>{TAB_LINKAGE_NOTES[t.code]}</em>}
                          <small>{t.code}</small>
                        </span>
                        <Checkbox size="small" checked={granted.has(curPage.code) && granted.has(t.code)}
                          onChange={() => toggleTab(curPage, t)} disabled={locked || saving || !granted.has(curPage.code)} />
                      </label>
                    )) : <div className="perm-empty">该页面没有页内 Tab</div>}
                  </div>

                  <div className="perm-block">
                    <div className="perm-block-head">操作权限<span>{curActions.length}</span></div>
                    {curActions.length ? curActions.map((a) => {
                      const tab = tabOfAction(a);
                      return (
                        <label key={a.code} className="perm-row" style={{ opacity: granted.has(curPage.code) ? 1 : 0.55 }}>
                          <span className="perm-row-name">
                            {tab && <em className="perm-tab-tag">{tab.title} Tab →</em>}
                            {a.title}<small>{a.code}</small>
                          </span>
                          <Checkbox size="small" checked={granted.has(curPage.code) && granted.has(a.code)}
                            onChange={() => toggleAction(curPage, a)} disabled={locked || saving || !granted.has(curPage.code)} />
                        </label>
                      );
                    }) : <div className="perm-empty">该页面没有操作权限</div>}
                  </div>

                  {!curTabs.length && !curActions.length && (
                    <div className="perm-hint">该页面没有页内 Tab/操作，勾选「页面访问」即可。</div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      ) : view === 'system' ? (
        <SystemMenuPanel />
      ) : view === 'menuMove' ? (
        isSuper ? <MenuMovePanel /> : null
      ) : view === 'menuTitle' ? (
        isSuper ? <MenuTitlePanel /> : null
      ) : (
        <SystemGrantPanel />
      )}

      <Snackbar open={!!toast} autoHideDuration={3000} onClose={() => setToast('')} message={toast} />
    </div>
  );
}
