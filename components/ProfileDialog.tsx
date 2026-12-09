'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, Stack, TextField, Typography,
} from '@mui/material';

type Profile = {
  username: string;
  role: string;
  status: number;
  nickname: string | null;
  email: string | null;
  phone: string | null;
  last_login_at: string | null;
  remark: string | null;
  created_at: string | null;
};

const ROLE_LABEL: Record<string, string> = {
  super_admin: '超级管理员',
  admin: '管理员',
  user: '普通用户',
};

const STATUS_LABEL: Record<number, string> = {
  0: '禁用',
  1: '正常',
  2: '待激活',
  3: '锁定',
};

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.25, minWidth: 0, minHeight: 24 }}>
      <Typography component="span" sx={{ fontSize: 12.5, fontWeight: 500, color: '#6b7788', whiteSpace: 'nowrap' }}>{label}：</Typography>
      <Typography component="span" sx={{ fontSize: 13, color: '#2f3a4a', wordBreak: 'break-all' }}>{value}</Typography>
    </Box>
  );
}

const pwdFieldSx = {
  '& .MuiInputBase-root': { height: 34, fontSize: 13 },
  '& .MuiInputBase-input': { height: 34, padding: '0 8px', boxSizing: 'border-box' },
  '& .MuiInputLabel-root': { fontSize: 12 },
} as const;

export default function ProfileDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const r = await fetch('/api/profile', { cache: 'no-store' });
      if (r.status === 401) {
        window.location.replace('/login');
        return;
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setProfile(d.profile);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setNewPassword('');
    setConfirmPassword('');
    setMsg(null);
    void load();
  }, [open, load]);

  async function submitPassword() {
    if (saving) return;
    const np = newPassword;
    const cp = confirmPassword;
    if (!np || !cp) { setMsg({ type: 'error', text: '请完整输入新密码和确认密码' }); return; }
    if (np.length < 6) { setMsg({ type: 'error', text: '新密码至少 6 位' }); return; }
    if (new TextEncoder().encode(np).length > 72) { setMsg({ type: 'error', text: '新密码过长（最多 72 字节）' }); return; }
    if (np !== cp) { setMsg({ type: 'error', text: '两次输入的新密码不一致' }); return; }

    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch('/api/profile/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: np, confirmPassword: cp }),
      });
      if (r.status === 401) { window.location.replace('/login'); return; }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ type: 'error', text: d?.error || '修改失败，请稍后再试' }); return; }
      setNewPassword('');
      setConfirmPassword('');
      setMsg({ type: 'success', text: '密码已修改，其它设备上的登录已失效。' });
    } catch {
      setMsg({ type: 'error', text: '网络异常，请稍后再试' });
    } finally {
      setSaving(false);
    }
  }

  const f = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 15.5, fontWeight: 600, color: '#2f3a4a', py: 1.5 }}>个人信息</DialogTitle>
      <DialogContent dividers>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
            <CircularProgress size={26} />
          </Box>
        ) : loadError ? (
          <Alert severity="error">{loadError}</Alert>
        ) : profile ? (
          <Stack spacing={1.5}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: '6px 20px' }}>
              <Field label="登录名" value={f(profile.username)} />
              <Field label="角色" value={ROLE_LABEL[profile.role] ?? f(profile.role)} />
              <Field label="状态" value={STATUS_LABEL[profile.status] ?? f(profile.status)} />
              <Field label="昵称" value={f(profile.nickname)} />
              <Field label="邮箱" value={f(profile.email)} />
              <Field label="手机号" value={f(profile.phone)} />
              <Field label="最近登录时间" value={f(profile.last_login_at)} />
              <Field label="备注" value={f(profile.remark)} />
              <Field label="创建时间" value={f(profile.created_at)} />
            </Box>

            <Divider />
            <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#2f3a4a' }}>修改密码</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
              <TextField
                fullWidth size="small" type="password" label="新密码" autoComplete="new-password"
                placeholder="至少 6 位"
                value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 200 } }}
                sx={pwdFieldSx}
              />
              <TextField
                fullWidth size="small" type="password" label="确认新密码" autoComplete="new-password"
                value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); void submitPassword(); }
                }}
                slotProps={{ htmlInput: { maxLength: 200 } }}
                sx={pwdFieldSx}
              />
            </Box>
            {msg ? <Alert severity={msg.type} sx={{ py: 0.25, fontSize: 12 }}>{msg.text}</Alert> : null}
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.25 }}>
        <Button size="small" onClick={onClose} color="inherit">关闭</Button>
        <Button size="small" variant="contained" onClick={() => void submitPassword()} disabled={saving || !profile}>
          {saving ? '提交中…' : '修改密码'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
