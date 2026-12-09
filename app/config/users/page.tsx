'use client';
import { useMemo, useState } from 'react';
import {
  Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, MenuItem, Select, Snackbar, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Tooltip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import RestoreFromTrash from '@mui/icons-material/RestoreFromTrash';
import SearchIcon from '@mui/icons-material/Search';
import AdminPanelSettings from '@mui/icons-material/AdminPanelSettings';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Link from 'next/link';
import { useApi } from '@/components/useApi';

const ROLES = [
  { v: 'super_admin', t: '超级管理员', bg: '#e8e0f5', fg: '#5b3f9e' },
  { v: 'admin', t: '管理员', bg: '#dfe9f7', fg: '#2f5fa8' },
  { v: 'user', t: '普通用户', bg: '#eceff3', fg: '#5b6673' },
] as const;
const STATUS = [
  { v: 0, t: '禁用', bg: '#e9ecef', fg: '#6b7788' },
  { v: 1, t: '正常', bg: '#d9f0d5', fg: '#2e6b12' },
  { v: 2, t: '待激活', bg: '#fdf0cf', fg: '#9a6a00' },
  { v: 3, t: '锁定', bg: '#f8d7da', fg: '#a1262b' },
] as const;
const ROLE_MAP = Object.fromEntries(ROLES.map((r) => [r.v, r]));
const STATUS_MAP = Object.fromEntries(STATUS.map((s) => [s.v, s]));

type User = {
  id: number; username: string; nickname: string | null; email: string | null; phone: string | null;
  role: string; status: number; is_builtin: number; register_source: string; must_change_pwd: number;
  has_password: number; last_login_at: string | null; last_login_ip: string | null;
  login_fail_count: number; locked_until: string | null; remark: string | null;
  temp_locked: number | boolean;
  created_at: string; updated_at: string; deleted_at: string | null;
};
type Form = {
  id?: number; username: string; password: string; nickname: string; email: string; phone: string;
  role: string; status: number; remark: string;
};
type Counts = { total: number; normal: number; disabled: number; pending: number; locked: number; deleted: number };

const blankForm = (): Form => ({
  username: '', password: '', nickname: '', email: '', phone: '',
  role: 'user', status: 1, remark: '',
});
const fmtTime = (s: string | null) => (s ? String(s).slice(0, 16) : '—');
const sourceText = (s: string) => (s === 'admin' ? '管理员创建' : s === 'system' ? '系统内置' : '自助注册');

function Chip({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return <span className="k-chip" style={{ background: bg, color: fg, minWidth: 0, padding: '2px 10px', fontSize: 11.5 }}>{text}</span>;
}

const LBL: React.CSSProperties = { textAlign: 'right', fontSize: 13.5, color: '#3b4656', whiteSpace: 'nowrap' };
const REQ: React.CSSProperties = { color: '#d32f2f', fontStyle: 'normal', marginLeft: 2 };
const HINT: React.CSSProperties = { marginTop: 3, fontSize: 11.5, color: '#8a94a3', lineHeight: 1.4 };

// 顶部紧凑统计项：只有标题和数值，去掉说明文字
function CompactStat({ label, value, color }: { label: string; value: React.ReactNode; color: string }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 28, padding: '0 12px', border: '1px solid #e5e9ef', borderRadius: 8, background: '#f8fafc', whiteSpace: 'nowrap' }}>
      <span style={{ fontSize: 12, color: '#7a8493' }}>{label}</span>
      <b style={{ fontSize: 16, color, lineHeight: 1 }}>{value}</b>
    </div>
  );
}

export default function UserManagement() {
  const [kw, setKw] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState(''); // '' = 全部
  const [deleted, setDeleted] = useState(false);
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [formErr, setFormErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState<User | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [toast, setToast] = useState('');

  const qs = useMemo(() => {
    const q = new URLSearchParams();
    if (kw.trim()) q.set('keyword', kw.trim());
    if (role) q.set('role', role);
    if (status !== '') q.set('status', status);
    if (deleted) q.set('deleted', '1');
    q.set('_', String(tick));
    return q.toString();
  }, [kw, role, status, deleted, tick]);

  const { data, loading, error } = useApi(`/api/config/users?${qs}`);
  const rows: User[] = data?.rows ?? [];
  const counts: Counts = data?.counts ?? { total: 0, normal: 0, disabled: 0, pending: 0, locked: 0, deleted: 0 };
  const reload = () => setTick((t) => t + 1);
  const filterChanged = () => setTick((t) => t + 1);

  const openCreate = () => { setFormErr(''); setForm(blankForm()); };
  const openEdit = (u: User) => {
    setFormErr('');
    setForm({
      id: u.id, username: u.username, password: '', nickname: u.nickname ?? '', email: u.email ?? '',
      phone: u.phone ?? '', role: u.role, status: u.status, remark: u.remark ?? '',
    });
  };

  async function save(keepOpen: boolean) {
    if (!form) return;
    if (!form.username.trim()) { setFormErr('用户名不能为空'); return; }
    if (!form.id && !form.password) { setFormErr('请设置密码'); return; }
    setSaving(true); setFormErr('');
    try {
      const body: any = {
        username: form.username.trim(), password: form.password, nickname: form.nickname, email: form.email,
        phone: form.phone, role: form.role, status: form.status, remark: form.remark,
      };
      if (form.id) body.id = form.id;
      const res = await fetch('/api/config/users', {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setFormErr(j.error ?? `保存失败（${res.status}）`); return; }
      setToast(form.id ? '用户信息已保存' : '用户已创建');
      reload();
      if (keepOpen && !form.id) setForm(blankForm());
      else setForm(null);
    } catch (e) { setFormErr(String(e)); } finally { setSaving(false); }
  }

  async function patch(u: User, body: any, ok: string) {
    setBusy(u.id);
    try {
      const res = await fetch('/api/config/users', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: u.id, ...body }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setToast(j.error ?? '操作失败'); return; }
      setToast(ok); reload();
    } catch (e) { setToast(String(e)); } finally { setBusy(null); }
  }

  async function remove() {
    if (!del) return;
    const res = await fetch(`/api/config/users?id=${del.id}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    setDel(null);
    if (!res.ok) { setToast(j.error ?? '删除失败'); return; }
    setToast('用户已删除（软删除，用户名仍被占用）'); reload();
  }

  const setFormField = (k: keyof Form, v: any) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <div className="dash-page">
      <div className="dash-card" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <CompactStat label="账号总数" value={counts.total} color="#2f5fa8" />
          <CompactStat label="正常" value={counts.normal} color="#2e6b12" />
          <CompactStat label="禁用" value={counts.disabled} color="#6b7788" />
          <CompactStat label="待激活/锁定" value={`${counts.pending}/${counts.locked}`} color="#9a6a00" />
          <CompactStat label="回收站" value={counts.deleted} color="#a1262b" />
          <span style={{ flex: 1 }} />
          <Button size="small" variant="contained" startIcon={<AddIcon />} onClick={openCreate} disabled={deleted}>新增用户</Button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <TextField
            size="small" placeholder="搜索用户名/昵称/邮箱/手机" value={kw}
            onChange={(e) => { setKw(e.target.value); filterChanged(); }}
            slotProps={{ input: { startAdornment: <SearchIcon sx={{ fontSize: 16, color: '#8a94a3' }} /> } }}
            sx={{
              width: 210,
              '& .MuiOutlinedInput-root': {
                height: 28, fontSize: 12.5, borderRadius: '999px', pl: '10px', background: '#fff',
                '& fieldset': { borderColor: '#e5e9ef' },
                '&:hover fieldset': { borderColor: '#4f7fc0' },
                '&.Mui-focused fieldset': { borderColor: '#4f7fc0', borderWidth: 1 },
              },
              '& .MuiOutlinedInput-input': { p: 0, height: 28, boxSizing: 'border-box' },
              '& .MuiInputAdornment-root': { mr: '4px' },
            }}
          />
          <span className="pf-flabel">角色</span>
          <div className="pill-row">
            <button className={`pill${role === '' ? ' active' : ''}`} onClick={() => { setRole(''); filterChanged(); }}>全部</button>
            {ROLES.map((r) => (
              <button key={r.v} className={`pill${role === r.v ? ' active' : ''}`} onClick={() => { setRole(role === r.v ? '' : r.v); filterChanged(); }}>{r.t}</button>
            ))}
          </div>
          <span className="pin-sep" />
          <span className="pf-flabel">状态</span>
          <div className="pill-row">
            <button className={`pill${status === '' ? ' active' : ''}`} onClick={() => { setStatus(''); filterChanged(); }}>全部</button>
            {STATUS.map((s) => (
              <button key={s.v} className={`pill${status === String(s.v) ? ' active' : ''}`} onClick={() => { setStatus(status === String(s.v) ? '' : String(s.v)); filterChanged(); }}>{s.t}</button>
            ))}
          </div>
          <span className="pin-sep" />
          <div className="pill-row">
            <button className={`pill${deleted ? ' active' : ''}`} onClick={() => { setDeleted((d) => !d); setRole(''); setStatus(''); filterChanged(); }}>
              回收站（{counts.deleted}）
            </button>
          </div>
        </div>
      </div>

      <div className="dash-card">
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        {loading && !data && <CircularProgress />}
        {data && (
          <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s' }}>
            <div className="pf-hint" style={{ margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Tooltip
                arrow
                placement="right"
                slotProps={{ tooltip: { sx: { maxWidth: 420 } } }}
                title={
                  <div style={{ fontSize: 12, lineHeight: 1.7 }}>
                    <div style={{ fontWeight: 700, marginBottom: 2 }}>账号状态说明</div>
                    <div><b>正常</b>：可以登录。连续失败 5 次后进入临时锁定，列表显示「锁定」，15 分钟后自动恢复，不需要改状态。</div>
                    <div><b>锁定（手动）</b>：登录被拒绝，<b>不会</b> 15 分钟后自动解锁；需改为「正常」或在登录检查中「解锁账号」。</div>
                    <div><b>禁用</b>：不能登录，已登录会话下次校验会失效；需手动改回「正常」。</div>
                    <div><b>待激活</b>：不能登录，通常用于新建/待审核账号；改为「正常」后才能登录。</div>
                    <div style={{ marginTop: 4 }}><b>影响范围</b>：登录鉴权、会话校验、权限接口和登录检查统计；状态修改立即生效。</div>
                    <div><b>临时锁定</b>只阻止新登录，不主动踢掉已在线会话；需要踢下线请到「登录检查 → 在线会话」操作。</div>
                  </div>
                }
              >
                <span
                  role="button"
                  tabIndex={0}
                  aria-label="账号状态说明"
                  style={{ display: 'inline-flex', alignItems: 'center', color: '#4f7fc0', cursor: 'help' }}
                >
                  <InfoOutlinedIcon sx={{ fontSize: 16 }} />
                </span>
              </Tooltip>
              <span>
                {deleted ? `回收站：共 ${rows.length} 个已删除账号` : `共 ${rows.length} 个账号`}
                {deleted && '；恢复后状态重置为「正常」'}
                {!deleted && '；内置账号不可编辑或删除，如需修改请用数据库脚本'}
              </span>
            </div>
            <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10 }}>
              <Table
                size="small"
                sx={{
                  width: '100%',
                  minWidth: 1080,
                  tableLayout: 'fixed',
                  '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                  '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                  '& th, & td': { px: 1.25, py: 0.65 },
                }}
              >
                <TableHead>
                  <TableRow>
                    <TableCell width="4%">序号</TableCell>
                    <TableCell width="12%">用户名</TableCell>
                    <TableCell width="8%">昵称</TableCell>
                    <TableCell width="10%">角色</TableCell>
                    <TableCell width="9%">状态</TableCell>
                    <TableCell width="10%">邮箱</TableCell>
                    <TableCell width="9%">手机号</TableCell>
                    <TableCell width="11%">最近登录</TableCell>
                    <TableCell width="7%">来源</TableCell>
                    <TableCell width="11%">备注</TableCell>
                    <TableCell width="9%" align="center">操作</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((u, i) => {
                    const rm = ROLE_MAP[u.role] ?? ROLES[2];
                    const displayStatus = Number(u.temp_locked) ? 3 : u.status;
                    const st = STATUS_MAP[displayStatus] ?? STATUS[0];
                    return (
                      <TableRow key={u.id} hover sx={u.deleted_at ? { opacity: 0.6, background: '#fafafa' } : undefined}>
                        <TableCell>{i + 1}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <span>{u.username}</span>
                          {!!u.is_builtin && <Chip text="内置" bg="#fde7c8" fg="#9a5b00" />}
                          {!u.has_password && <Chip text="未设密码" bg="#f8d7da" fg="#a1262b" />}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.nickname || '—'}</TableCell>
                        <TableCell>
                          {u.is_builtin || u.deleted_at ? (
                            <Chip text={rm.t} bg={rm.bg} fg={rm.fg} />
                          ) : (
                            <Select
                              size="small" value={u.role} disabled={busy === u.id}
                              onChange={(e) => patch(u, { role: e.target.value }, '角色已更新')}
                              sx={{ fontSize: 12, height: 28, width: '100%', minWidth: 0 }}
                            >
                              {ROLES.map((r) => <MenuItem key={r.v} value={r.v} sx={{ fontSize: 12 }}>{r.t}</MenuItem>)}
                            </Select>
                          )}
                        </TableCell>
                        <TableCell>
                          {u.is_builtin || u.deleted_at ? (
                            <Chip text={st.t} bg={st.bg} fg={st.fg} />
                          ) : (
                            <Tooltip title={Number(u.temp_locked) ? `连续登录失败，临时锁定至 ${fmtTime(u.locked_until)}` : ''}>
                              <Select
                                size="small" value={displayStatus} disabled={busy === u.id}
                                onChange={(e) => patch(u, { status: Number(e.target.value) }, '状态已更新')}
                                sx={{ fontSize: 12, height: 28, width: '100%', minWidth: 0 }}
                              >
                                {STATUS.map((s) => <MenuItem key={s.v} value={s.v} sx={{ fontSize: 12 }}>{s.t}</MenuItem>)}
                              </Select>
                            </Tooltip>
                          )}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email || '—'}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.phone || '—'}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(u.last_login_at)}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{sourceText(u.register_source)}</TableCell>
                        <TableCell sx={{ maxWidth: 160, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <span title={u.remark ?? ''}>{u.remark || '—'}</span>
                        </TableCell>
                        <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                          {u.deleted_at ? (
                            <Tooltip title="恢复账号">
                              <IconButton size="small" color="success" disabled={busy === u.id}
                                onClick={() => patch(u, { action: 'restore' }, '账号已恢复')}>
                                <RestoreFromTrash fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          ) : (
                            <>
                              <Tooltip title="菜单权限">
                                <IconButton size="small" component={Link} href={`/config/permissions?userId=${u.id}`}>
                                  <AdminPanelSettings fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={u.is_builtin ? '内置账号不可编辑，请用数据库脚本修改' : '编辑'}>
                                <span>
                                  <IconButton size="small" disabled={!!u.is_builtin} onClick={() => openEdit(u)}>
                                    <EditOutlined fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                              <Tooltip title={u.is_builtin ? '内置账号不能删除' : '删除'}>
                                <span>
                                  <IconButton size="small" color="error" disabled={!!u.is_builtin} onClick={() => setDel(u)}>
                                    <DeleteOutline fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                            </>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={11} align="center" sx={{ py: 5, color: '#8a94a3' }}>
                        {deleted ? '回收站是空的' : '没有符合条件的账号'}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </div>

      {/* 新增 / 编辑 */}
      <Dialog
        open={!!form} onClose={() => !saving && setForm(null)} fullWidth maxWidth="sm"
        slotProps={{ paper: { sx: { width: 520, maxWidth: 'calc(100vw - 32px)', borderRadius: '14px' } } }}
      >
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700, pb: 1 }}>{form?.id ? '编辑用户' : '新增用户'}</DialogTitle>
        <DialogContent sx={{ pt: '4px !important', pb: 1 }}>
          {formErr && <Alert severity="error" sx={{ mb: 1.25, py: 0.25 }}>{formErr}</Alert>}
          {form && (
            <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', columnGap: 14, rowGap: 10, alignItems: 'start' }}>
              <label style={{ ...LBL, paddingTop: 8 }}>用户名<i style={REQ}>*</i></label>
              <div>
                <TextField size="small" fullWidth value={form.username} disabled={!!form.id} onChange={(e) => setFormField('username', e.target.value)} />
                <div style={HINT}>{form.id ? '登录名创建后不可修改' : '全库唯一（不区分大小写），不能包含空格'}</div>
              </div>

              <label style={{ ...LBL, paddingTop: 8 }}>{form.id ? '新密码' : '密码'}{!form.id && <i style={REQ}>*</i>}</label>
              <div>
                <TextField size="small" fullWidth type="password" value={form.password} onChange={(e) => setFormField('password', e.target.value)} autoComplete="new-password" />
                <div style={HINT}>{form.id ? '留空表示不修改密码' : '至少 6 位'}</div>
              </div>

              <label style={{ ...LBL, paddingTop: 8 }}>昵称</label>
              <TextField size="small" fullWidth value={form.nickname} onChange={(e) => setFormField('nickname', e.target.value)} />

              <label style={{ ...LBL, paddingTop: 8 }}>角色</label>
              <TextField select size="small" fullWidth value={form.role} onChange={(e) => setFormField('role', e.target.value)} disabled={!!form.id && form.username === 'admin'}>
                {ROLES.map((r) => <MenuItem key={r.v} value={r.v}>{r.t}</MenuItem>)}
              </TextField>

              <label style={{ ...LBL, paddingTop: 8 }}>状态</label>
              <TextField select size="small" fullWidth value={form.status} onChange={(e) => setFormField('status', Number(e.target.value))} disabled={!!form.id && form.username === 'admin'}>
                {STATUS.map((s) => <MenuItem key={s.v} value={s.v}>{s.t}</MenuItem>)}
              </TextField>

              <label style={{ ...LBL, paddingTop: 8 }}>邮箱</label>
              <TextField size="small" fullWidth value={form.email} onChange={(e) => setFormField('email', e.target.value)} />

              <label style={{ ...LBL, paddingTop: 8 }}>手机号</label>
              <TextField size="small" fullWidth value={form.phone} onChange={(e) => setFormField('phone', e.target.value)} />

              <label style={{ ...LBL, paddingTop: 8 }}>备注</label>
              <TextField size="small" fullWidth multiline minRows={2} maxRows={3} value={form.remark} onChange={(e) => setFormField('remark', e.target.value)} />
            </div>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, pt: 1 }}>
          <Button size="small" onClick={() => setForm(null)} disabled={saving}>取消</Button>
          {form && !form.id && <Button size="small" variant="outlined" onClick={() => save(true)} disabled={saving}>保存并继续新增</Button>}
          <Button size="small" variant="contained" onClick={() => save(false)} disabled={saving}>{saving ? '保存中…' : '保存'}</Button>
        </DialogActions>
      </Dialog>

      {/* 删除确认 */}
      <Dialog open={!!del} onClose={() => setDel(null)}>
        <DialogTitle sx={{ fontSize: 16 }}>确认删除这个账号？</DialogTitle>
        <DialogContent>
          {del && (
            <div style={{ fontSize: 13.5, lineHeight: 1.9 }}>
              <b>{del.username}</b>{del.nickname ? `（${del.nickname}）` : ''}<br />
              角色：{ROLE_MAP[del.role]?.t ?? del.role} · 状态：{STATUS_MAP[del.status]?.t ?? del.status}
              <div style={{ color: '#8a94a3', marginTop: 8 }}>
                为软删除：账号不再出现在列表中，且用户名/邮箱/手机号仍被占用；之后可在「回收站」恢复。
              </div>
            </div>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDel(null)}>取消</Button>
          <Button color="error" variant="contained" onClick={remove}>删除</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={2800} onClose={() => setToast('')} message={toast} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </div>
  );
}
