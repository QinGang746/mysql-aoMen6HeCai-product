'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, Snackbar, Tooltip,
} from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';

type Scope = 'business' | 'system';
type Feature = {
  code: string; title: string; status: number;
  menuScope: Scope; effectiveScope: Scope;
};
type Item = Feature & {
  path: string | null; mobileVisible: boolean;
  tabs: Feature[]; actions: Feature[];
};
type Group = {
  code: string; title: string; status: number;
  menuScope: Scope; effectiveScope: Scope;
  children: Item[];
};
type Change = { code: string; title: string; from: Scope; to: Scope };

const scopeText = (s: Scope) => (s === 'system' ? '系统' : '业务');

function ScopeTag({ raw, effective }: { raw: Scope; effective: Scope }) {
  const system = effective === 'system';
  const text = raw === 'system' ? '系统' : system ? '继承系统' : '业务';
  return (
    <span style={{
      display: 'inline-block', fontSize: 10.5, lineHeight: '16px', padding: '0 6px',
      borderRadius: 5, whiteSpace: 'nowrap', fontWeight: 600,
      color: system ? '#8e1b1b' : '#1b5e20',
      background: system ? '#f5c2c7' : '#c8e6c9',
      border: `1px solid ${system ? '#e57373' : '#81c784'}`,
    }}>
      {text}
    </span>
  );
}

function PermissionRulesTip() {
  const th = {
    background: '#e3edf8', border: '1px solid #cfd8e3', padding: '3px 6px',
    fontSize: 11.5, fontWeight: 600, color: '#3b4656', textAlign: 'left' as const, whiteSpace: 'nowrap' as const,
  };
  const td = {
    border: '1px solid #e1e7ef', padding: '3px 6px', fontSize: 11.5,
    lineHeight: 1.5, color: '#4a5563', verticalAlign: 'top' as const,
  };
  const table = { width: '100%', borderCollapse: 'collapse' as const, marginTop: 4 };
  return (
    <div style={{ fontSize: 11.5, lineHeight: 1.55 }}>
      <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 2 }}>权限规则速查</div>
      <table style={table}>
        <thead><tr><th style={th}>角色</th><th style={th}>默认授权</th><th style={th}>权限配置能力</th></tr></thead>
        <tbody>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>超级管理员</td>
            <td style={td}>全部启用菜单（含新增页面、Tab、操作），business + system 全部拥有</td>
            <td style={td}>可配置所有非超管用户；超管账号本身锁定</td>
          </tr>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>管理员</td>
            <td style={td}>所有 business 页面（含配置管理业务页面，排除系统管理）；新增 business 页面自动纳入</td>
            <td style={td}>只能配置普通用户；看不到系统菜单/系统授权</td>
          </tr>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>普通用户</td>
            <td style={td}>总览、历史数据、平台预测三个分组下的 business 页面；新增同范围页面自动纳入</td>
            <td style={td}>权限配置页只能查看，不能修改</td>
          </tr>
        </tbody>
      </table>

      <table style={table}>
        <thead><tr><th style={th}>类型</th><th style={th}>业务菜单</th><th style={th}>系统菜单</th></tr></thead>
        <tbody>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>用户授权</td>
            <td style={td}>可见、可勾选、可单独授权</td>
            <td style={td}>不显示；避免管理员知道系统菜单存在</td>
          </tr>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>授权入口</td>
            <td style={td}>用户授权（业务权限）</td>
            <td style={td}>系统授权（仅超管，单独存储）</td>
          </tr>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>可见用户</td>
            <td style={td}>按角色默认或手工授权的管理员/普通用户</td>
            <td style={td}>仅超管；管理员/普通用户只有被显式系统授权后才能看到</td>
          </tr>
        </tbody>
      </table>

      <table style={table}>
        <thead><tr><th style={th}>级别变化</th><th style={th}>已有授权</th><th style={th}>实际效果</th></tr></thead>
        <tbody>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>业务 → 系统</td>
            <td style={td}>原 conf_user_menu 业务授权保留，但进入锁定状态</td>
            <td style={td}>侧边栏、权限码、接口全部隐藏；超管在「系统授权」显式授权后才放行</td>
          </tr>
          <tr>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>系统 → 业务</td>
            <td style={td}>系统授权记录保留但不再生效；原业务授权恢复</td>
            <td style={td}>按业务授权/角色默认重新可见；如无业务授权则仍不可见</td>
          </tr>
        </tbody>
      </table>

      <div style={{ marginTop: 6, paddingTop: 4, borderTop: '1px solid #e1e7ef' }}>
        <div>· Tab / 操作权限默认继承页面；业务页面下也可以把单个 Tab / 操作设为系统，并在「系统授权」中单独授权。</div>
        <div>· 用户授权中，如果一个分组下没有任何可见业务页面，整个分组自动隐藏。</div>
        <div>· 业务授权与系统授权分开存储；互不覆盖，只有级别变化时才可能锁定/恢复。</div>
        <div>· 修改菜单级别需保存并二次确认；用户授权保存后立即生效。</div>
      </div>
    </div>
  );
}

function collectRawScopes(groups: Group[]) {
  const map: Record<string, Scope> = {};
  for (const g of groups) {
    map[g.code] = g.menuScope;
    for (const c of g.children) {
      map[c.code] = c.menuScope;
      for (const t of c.tabs) map[t.code] = t.menuScope;
      for (const a of c.actions) map[a.code] = a.menuScope;
    }
  }
  return map;
}

function collectTitles(groups: Group[]) {
  const map: Record<string, string> = {};
  for (const g of groups) {
    map[g.code] = g.title;
    for (const c of g.children) {
      map[c.code] = c.title;
      for (const t of c.tabs) map[t.code] = t.title;
      for (const a of c.actions) map[a.code] = a.title;
    }
  }
  return map;
}

export default function SystemMenuPanel() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [draft, setDraft] = useState<Record<string, Scope>>({});
  const [baseline, setBaseline] = useState<Record<string, Scope>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');

  const load = useCallback(async () => {
    const r = await fetch('/api/config/system-menus', { cache: 'no-store' });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d?.error || '加载系统菜单失败');
    const next: Group[] = d.groups || [];
    const raw = collectRawScopes(next);
    setGroups(next);
    setDraft(raw);
    setBaseline(raw);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await load();
      } catch (e: any) {
        if (alive) setErr(e?.message || String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [load]);

  const parents = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const g of groups) {
      map.set(g.code, null);
      for (const c of g.children) {
        map.set(c.code, g.code);
        for (const t of c.tabs) map.set(t.code, c.code);
        for (const a of c.actions) map.set(a.code, c.code);
      }
    }
    return map;
  }, [groups]);

  // 本地草稿的生效级别：自己 system 或任一上级 system，都视为 system
  const effective = useMemo(() => {
    const memo = new Map<string, Scope>();
    const calc = (code: string): Scope => {
      const hit = memo.get(code);
      if (hit) return hit;
      const parent = parents.get(code);
      const parentScope = parent ? calc(parent) : 'business';
      const raw = draft[code] ?? 'business';
      const val: Scope = raw === 'system' || parentScope === 'system' ? 'system' : 'business';
      memo.set(code, val);
      return val;
    };
    for (const code of parents.keys()) calc(code);
    return memo;
  }, [draft, parents]);

  const titles = useMemo(() => collectTitles(groups), [groups]);
  const changes = useMemo<Change[]>(() => Object.keys(draft)
    .filter((code) => draft[code] !== baseline[code])
    .map((code) => ({ code, title: titles[code] ?? code, from: baseline[code] ?? 'business', to: draft[code] })), [draft, baseline, titles]);
  const dirty = changes.length > 0;

  const toggle = (code: string, scope: Scope) => {
    setDraft((prev) => ({ ...prev, [code]: scope }));
  };

  const reset = () => setDraft(baseline);

  // 业务分组全选：全部设为 system；再次点击则全部恢复 business（含页内 Tab/操作）
  const toggleGroupScope = (kids: Item[]) => {
    const codes = kids.flatMap((c) => [c.code, ...c.tabs.map((t) => t.code), ...c.actions.map((a) => a.code)]);
    const allSystem = codes.length > 0 && codes.every((code) => effective.get(code) === 'system');
    setDraft((prev) => {
      const next = { ...prev };
      for (const c of kids) {
        next[c.code] = allSystem ? 'business' : 'system';
        if (allSystem) {
          for (const t of c.tabs) next[t.code] = 'business';
          for (const a of c.actions) next[a.code] = 'business';
        }
      }
      return next;
    });
  };

  async function save() {
    if (!dirty || saving) return;
    setSaving(true);
    setErr('');
    try {
      const r = await fetch('/api/config/system-menus', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: changes.map((c) => ({ code: c.code, scope: c.to })) }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error || '保存失败');
      await load();
      setConfirmOpen(false);
      setToast(`已保存 ${d?.updated ?? changes.length} 项系统菜单设置`);
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div style={{ padding: 20 }}><CircularProgress size={22} /></div>;

  return (
    <div className="dash-card" style={{ padding: '14px 18px', flex: 1, minHeight: 0, overflow: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 600, color: '#2f3a4a' }}>系统菜单</h3>
        <Tooltip
          arrow
          placement="bottom-start"
          title={<PermissionRulesTip />}
          slotProps={{
            tooltip: {
              sx: {
                maxWidth: { xs: 'calc(100vw - 24px)', sm: 660 },
                bgcolor: '#fff', color: '#2f3a4a', border: '1px solid #d8dee7',
                boxShadow: '0 10px 28px rgba(47,58,74,.18)', p: 1.25,
              },
            },
          }}
        >
          <span
            role="button"
            tabIndex={0}
            aria-label="权限规则速查"
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 20, height: 20, borderRadius: '50%', background: '#eef3fa',
              color: '#4f7fc0', cursor: 'help', flexShrink: 0,
            }}
          >
            <InfoOutlinedIcon sx={{ fontSize: 15 }} />
          </span>
        </Tooltip>
        <span style={{ fontSize: 11.5, color: '#8a94a3' }}>勾选后先保存，确认后才生效</span>
        <span style={{ flex: 1 }} />
        {dirty && <span style={{ fontSize: 11.5, color: '#b45309' }}>待保存 {changes.length} 项</span>}
        <Button size="small" variant="outlined" onClick={reset} disabled={!dirty || saving} sx={{ minWidth: 0 }}>重置</Button>
        <Button size="small" variant="contained" onClick={() => setConfirmOpen(true)} disabled={!dirty || saving}>保存设置</Button>
      </div>
      <p className="dash-note" style={{ margin: '0 0 10px', fontSize: 12 }}>
        标记为「系统」的菜单只有超级管理员能在权限配置里看到和授予；页面下的 Tab / 操作权限默认继承页面，也可单独设置。
      </p>

      {err && <Alert severity="error" onClose={() => setErr('')} sx={{ mb: 1, fontSize: 12 }}>{err}</Alert>}

      <div className="system-menu-grid">
        {groups.map((g) => {
          const kids = g.children.filter((c) => c.status === 1);
          if (!kids.length) return null;
          const groupSystem = effective.get(g.code) === 'system';
          const nodeCodes = kids.flatMap((c) => [c.code, ...c.tabs.map((t) => t.code), ...c.actions.map((a) => a.code)]);
          const groupAllSystem = nodeCodes.length > 0 && nodeCodes.every((code) => effective.get(code) === 'system');
          const groupPartial = !groupAllSystem && nodeCodes.some((code) => effective.get(code) === 'system');
          return (
            <div key={g.code} style={{
              border: '1px solid #d8dee7',
              borderLeft: `8px solid ${groupSystem ? '#c62828' : '#2e7d32'}`,
              borderRadius: 8,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', background: 'transparent', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#111827' }}>{g.title}</span>
                <ScopeTag raw={draft[g.code] ?? 'business'} effective={groupSystem ? 'system' : 'business'} />
                {groupSystem && <span style={{ fontSize: 10.5, color: '#6b7788' }}>固定为系统分组</span>}
                <span style={{ flex: 1 }} />
                {!groupSystem && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#6b7788', cursor: 'pointer' }}>
                    <Checkbox
                      size="small" checked={groupAllSystem} indeterminate={groupPartial}
                      onChange={() => toggleGroupScope(kids)} sx={{ p: 0.25 }}
                    />
                    全选
                  </label>
                )}
              </div>
              <div style={{
                display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 46px 68px 42px', gap: 6,
                padding: '4px 10px', background: '#e3edf8', borderTop: '1px solid #cfd8e3',
                fontSize: 11, fontWeight: 600, color: '#3b4656',
              }}>
                <span>菜单</span><span>类型</span><span>级别</span><span style={{ textAlign: 'center' }}>系统</span>
              </div>

              {kids.map((c) => {
                const pageScope = effective.get(c.code) ?? 'business';
                const pageRaw = draft[c.code] ?? 'business';
                const pageLocked = groupSystem;
                const features = [
                  ...c.tabs.filter((t) => t.status === 1).map((t) => ({ ...t, kind: 'Tab' as const })),
                  ...c.actions.filter((a) => a.status === 1).map((a) => ({ ...a, kind: '操作' as const })),
                ];
                return (
                  <div key={c.code} style={{ borderTop: '1px solid #eef1f5', padding: '5px 10px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 46px 68px 42px', gap: 6, alignItems: 'center' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 500, color: '#4a5563', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {c.title}
                        </div>
                      </div>
                      <span style={{ fontSize: 11, color: '#8a94a3' }}>页面</span>
                      <span><ScopeTag raw={pageRaw} effective={pageScope} /></span>
                      <span style={{ textAlign: 'center' }}>
                        <Checkbox
                          size="small" checked={pageScope === 'system'} disabled={pageLocked || saving}
                          onChange={() => toggle(c.code, pageScope === 'system' ? 'business' : 'system')}
                          sx={{ p: 0.25 }}
                        />
                      </span>
                    </div>

                    {features.length > 0 && (
                      <div style={{ borderTop: '1px dashed #eef1f5', marginTop: 4, paddingTop: 2 }}>
                        {features.map((f) => {
                          const scope = effective.get(f.code) ?? 'business';
                          const raw = draft[f.code] ?? 'business';
                          const locked = groupSystem || pageScope === 'system';
                          return (
                            <div key={f.code} style={{
                              display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 46px 68px 42px', gap: 6,
                              alignItems: 'center', padding: '1px 0 1px 12px',
                            }}>
                              <span style={{ fontSize: 12, color: '#5b6673', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.title}</span>
                              <span style={{ fontSize: 11, color: '#9aa3b0' }}>{f.kind}</span>
                              <span><ScopeTag raw={raw} effective={scope} /></span>
                              <span style={{ textAlign: 'center' }}>
                                <Checkbox
                                  size="small" checked={scope === 'system'} disabled={locked || saving}
                                  onChange={() => toggle(f.code, scope === 'system' ? 'business' : 'system')}
                                  sx={{ p: 0.25 }}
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
          );
        })}
      </div>

      <Dialog open={confirmOpen} onClose={() => !saving && setConfirmOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600 }}>确认保存系统菜单设置？</DialogTitle>
        <DialogContent>
          {err && <Alert severity="error" sx={{ mb: 1, py: 0.25, fontSize: 12 }}>{err}</Alert>}
          <div style={{ fontSize: 12.5, color: '#4a5563', lineHeight: 1.8 }}>
            将修改 {changes.length} 个菜单的敏感级别：
          </div>
          <div style={{ marginTop: 6, maxHeight: 180, overflow: 'auto', border: '1px solid #eef1f5', borderRadius: 7, padding: '6px 8px', background: '#fafbfd' }}>
            {changes.slice(0, 10).map((c) => (
              <div key={c.code} style={{ fontSize: 12, color: '#4a5563', lineHeight: 1.8 }}>
                {c.title}：{scopeText(c.from)} → {scopeText(c.to)}
              </div>
            ))}
            {changes.length > 10 && <div style={{ fontSize: 11.5, color: '#8a94a3' }}>还有 {changes.length - 10} 项…</div>}
          </div>
          {changes.some((c) => c.to === 'system') && (
            <Alert severity="warning" sx={{ mt: 1, py: 0.25, fontSize: 12 }}>
              设为系统后，管理员在权限配置里将看不到、也不能授予该菜单。
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2.5, pb: 1.5 }}>
          <Button size="small" onClick={() => setConfirmOpen(false)} disabled={saving}>取消</Button>
          <Button size="small" variant="contained" onClick={save} disabled={saving}>{saving ? '保存中…' : '确认保存'}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={3000} onClose={() => setToast('')} message={toast} />
    </div>
  );
}
