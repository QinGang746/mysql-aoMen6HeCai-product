'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, CircularProgress, Snackbar, Tab, Tabs, TextField, Tooltip } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useAuth } from '@/components/AuthProvider';
import { roleRank } from '@/lib/auth/roles';
import SystemMenuPanel from './SystemMenuPanel';
import SystemGrantPanel from './SystemGrantPanel';
import MenuMovePanel from './MenuMovePanel';
import MenuTitlePanel from './MenuTitlePanel';

type U = { id: number; username: string; nickname: string | null; role: string; status: number };
type T = { code: string; title: string; status: number };
type M = { code: string; title: string; path: string | null; status: number; tabs?: T[]; actions?: T[] };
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

  // 只依赖用户 id，避免 AuthProvider 轮询替换对象导致整页重新拉取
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
  const groupCodes = (g: G) => activeChildren(g).flatMap((c) => [
    c.code,
    ...activeTabs(c).map((t) => t.code),
    ...activeActions(c).map((a) => a.code),
  ]);
  const canEdit = !!selected && !!user && roleRank(user.role) > roleRank(selected.role);
  const locked = !canEdit;
  const dirty = granted.size !== saved.size || [...granted].some((c) => !saved.has(c));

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

  const toggleGroup = (g: G) => {
    const codes = groupCodes(g);
    if (!codes.length) return;
    const all = codes.every((c) => granted.has(c));
    setGranted((prev) => {
      const n = new Set(prev);
      codes.forEach((c) => { if (all) n.delete(c); else n.add(c); });
      return n;
    });
  };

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
      <div className="dash-card" style={{ padding: '14px 18px', flex: '0 0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <h2 style={{ fontSize: 16, margin: 0, color: '#2f3a4a' }}>菜单权限配置</h2>
          <Tooltip
            arrow
            placement="right"
            title={
              <div style={{ fontSize: 12, lineHeight: 1.8 }}>
                <div>超级管理员：可配置所有人的权限（超管账号默认拥有全部权限）</div>
                <div>管理员：只能配置普通用户的权限</div>
                <div>普通用户：只能查看，不能修改权限</div>
                <div>页面下的「页内 Tab」可单独配置；勾选页面默认勾选全部 Tab。</div>
                <div>页面下的「操作权限」可单独配置；没有操作权限时，页面内对应按钮和操作列会隐藏。</div>
              </div>
            }
          >
            <span
              tabIndex={0}
              aria-label="权限配置规则"
              style={{ display: 'inline-flex', cursor: 'help', color: '#8a94a3' }}
            >
              <InfoOutlinedIcon sx={{ fontSize: 17 }} />
            </span>
          </Tooltip>
        </div>
        <p className="dash-note" style={{ margin: '6px 0 0' }}>
          给用户勾选可访问的页面；一级分组由子页面自动显隐。超级管理员默认全部勾选（含新增页面）；管理员默认勾选除「配置管理」外的现有页面；普通用户默认勾选除「数据维护、配置管理」外的现有页面。新增页面默认不勾选；「数据维护」「配置管理」均可按需手动勾选。页面下如有「页内 Tab」或「操作权限」，勾选页面会默认勾选全部，可再单独取消。
        </p>
      </div>

      {isSuper && (
        <Tabs
          value={view}
          onChange={(_e, v) => {
            const next = v as 'users' | 'system' | 'systemGrant' | 'menuMove' | 'menuTitle';
            if (next === 'users') void refreshUserView();
            setView(next);
          }}
          sx={{ minHeight: 34, '& .MuiTab-root': { minHeight: 34, fontSize: 13, py: 0.5 } }}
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
                  <tr><td colSpan={3} style={{ color: '#8a94a3', padding: 12 }}>没有匹配的用户</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 右：菜单树 */}
        <div className="dash-card" style={{ padding: '14px 18px', height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15, color: '#2f3a4a' }}>
              {selected ? `${selected.username}（${selected.nickname || roleText(selected.role)}）` : '请选择用户'}
            </h3>
            <span style={{ flex: 1 }} />
            <Button size="small" variant="contained" onClick={save} disabled={saving || loadingPerm || !uid || locked || !dirty}>
              {saving ? '保存中…' : '保存权限'}
            </Button>
          </div>

          {selected && locked && (
            <Alert severity="info" sx={{ mb: 1 }}>
              {selected.role === 'super_admin'
                ? '超级管理员默认拥有全部菜单，无需配置。'
                : user?.role === 'user'
                  ? '普通用户只能查看权限，不能修改。'
                  : `当前角色（${roleText(user?.role || '')}）只能查看该用户权限，不能修改同级或更高级角色。`}
            </Alert>
          )}

          {loadingPerm ? <CircularProgress size={22} /> : (
            <div className="system-menu-grid" style={{ flex: 1, minHeight: 0, overflow: 'auto', alignContent: 'start' }}>
              {groups.map((g) => {
                const kids = activeChildren(g);
                const allCodes = groupCodes(g);
                const checked = allCodes.length > 0 && allCodes.every((c) => granted.has(c));
                const indeterminate = !checked && allCodes.some((c) => granted.has(c));
                return (
                  <div key={g.code} style={{
                    border: '1px solid #d8dee7', borderLeft: '8px solid #4f7fc0',
                    borderRadius: 8, display: 'flex', flexDirection: 'column',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px' }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: '#111827' }}>{g.title}</span>
                      <span style={{ fontSize: 10.5, color: '#8a94a3' }}>{kids.length} 个页面</span>
                      <span style={{ flex: 1 }} />
                      <Checkbox
                        size="small" checked={checked} indeterminate={indeterminate}
                        onChange={() => toggleGroup(g)} disabled={locked || kids.length === 0}
                        sx={{ p: 0.25 }}
                      />
                    </div>
                    <div style={{
                      display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 52px 44px', gap: 6,
                      padding: '4px 10px', background: '#e3edf8', borderTop: '1px solid #cfd8e3',
                      fontSize: 11, fontWeight: 600, color: '#3b4656',
                    }}>
                      <span>菜单</span><span>类型</span><span style={{ textAlign: 'center' }}>选择</span>
                    </div>
                    <div style={{ flex: 1 }}>
                      {kids.map((c) => {
                        const parentOn = granted.has(c.code);
                        const tabs = activeTabs(c);
                        const actions = activeActions(c);
                        return (
                          <div key={c.code} style={{ borderTop: '1px solid #eef1f5', padding: '4px 10px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 52px 44px', gap: 6, alignItems: 'center' }}>
                              <span style={{ fontSize: 12.5, fontWeight: 500, color: '#4a5563', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {c.title}
                              </span>
                              <span style={{ fontSize: 11, color: '#8a94a3' }}>页面</span>
                              <span style={{ textAlign: 'center' }}>
                                <Checkbox size="small" checked={parentOn} onChange={() => toggleItem(c)} disabled={locked} sx={{ p: 0.25 }} />
                              </span>
                            </div>
                            {(tabs.length > 0 || actions.length > 0) && (
                              <div style={{ borderTop: '1px dashed #eef1f5', marginTop: 3, paddingTop: 1 }}>
                                {tabs.map((t) => (
                                  <div key={t.code} style={{
                                    display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 52px 44px', gap: 6,
                                    alignItems: 'center', padding: '1px 0 1px 12px',
                                    opacity: parentOn ? 1 : 0.5,
                                  }}>
                                    <span style={{ fontSize: 12, color: '#5b6673', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</span>
                                    <span style={{ fontSize: 11, color: '#9aa3b0' }}>Tab</span>
                                    <span style={{ textAlign: 'center' }}>
                                      <Checkbox
                                        size="small" checked={parentOn && granted.has(t.code)}
                                        onChange={() => toggleTab(c, t)} disabled={locked || !parentOn} sx={{ p: 0.25 }}
                                      />
                                    </span>
                                  </div>
                                ))}
                                {actions.map((a) => (
                                  <div key={a.code} style={{
                                    display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 52px 44px', gap: 6,
                                    alignItems: 'center', padding: '1px 0 1px 12px',
                                    opacity: parentOn ? 1 : 0.5,
                                  }}>
                                    <span style={{ fontSize: 12, color: '#5b6673', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.title}</span>
                                    <span style={{ fontSize: 11, color: '#9a5b00' }}>操作</span>
                                    <span style={{ textAlign: 'center' }}>
                                      <Checkbox
                                        size="small" checked={parentOn && granted.has(a.code)}
                                        onChange={() => toggleAction(c, a)} disabled={locked || !parentOn} sx={{ p: 0.25 }}
                                      />
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {kids.length === 0 && <div style={{ padding: '8px 10px', fontSize: 12, color: '#a0a8b4' }}>暂无启用页面</div>}
                    </div>
                  </div>
                );
              })}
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
