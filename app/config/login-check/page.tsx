'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  MenuItem, Snackbar, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField,
  ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import TablePager from '@/components/TablePager';
import {
  ROLE_LABEL, STATUS_LABEL, RESULT_LABEL, REASON_LABEL, DEVICE_LABEL, REVOKE_LABEL,
  SESSION_STATE_LABEL, accountCheck, fmtTime,
} from '@/lib/loginAudit';

type TabKey = 'overview' | 'accounts' | 'logs' | 'sessions' | 'audit';

type Summary = {
  now: string;
  sessionTtlDays: number;
  today: { success: number; fail: number; total: number };
  last7d: { success: number; fail: number; total: number };
  last24h: { fail: number; ips: number; users: number };
  sessions: { total: number; online: number; activeNow: number; idle: number; expiredUnrevoked: number };
  accounts: { total: number; normal: number; disabled: number; pending: number; locked: number; noPassword: number; mustChange: number };
  anomalies: {
    multiSessions: { username: string; device_type: string; n: number }[];
    highFailUsers: { username: string; n: number }[];
    highFailIps: { ip: string; n: number }[];
    lockedAccounts: { id: number; username: string; status: number; locked_until: string | null }[];
    deviceUnknown: number;
  };
};

type ListResp = { tab: TabKey; page: number; pageSize: number; total: number; rows: any[] };
type AccountRow = {
  id: number; username: string; nickname: string | null; role: string; status: number;
  must_change_pwd: number; has_password: number; last_login_at: string | null; last_login_ip: string | null;
  login_fail_count: number; locked_until: string | null; is_locked: number; active_sessions: number;
  password_changed_at: string | null;
};
type LogRow = {
  id: number; user_id: number | null; username: string; ip: string | null; device_type: string | null;
  result: string; reason: string | null; session_id: number | null; duration_ms: number | null;
  user_agent: string | null; created_at: string;
};
type SessionRow = {
  id: number; user_id: number; username: string; nickname: string | null; role: string;
  device_type: string; ip: string | null; created_at: string; last_seen_at: string;
  expires_at: string; revoked_at: string | null; revoke_reason: string | null; state: string;
};
type AuditRow = {
  id: number; operator_username: string; target_username: string | null; action: string;
  module: string | null; detail: string | null; ip: string | null; created_at: string;
};
type RiskData = {
  daily: { date: string; success: number; fail: number; total: number }[];
  reasons: { reason: string; n: number }[];
  topFailUsers: { username: string; n: number }[];
  topFailIps: { ip: string; n: number }[];
  multiAccountIps: { ip: string; users: number; usernames: string; attempts: number }[];
  failThenSuccess: { username: string; ip: string; failed_at: string; success_at: string; minutes: number }[];
  riskyAccounts: {
    id: number; username: string; nickname: string | null; role: string; status: number;
    last_login_at: string | null; login_fail_count: number; password_changed_at: string | null;
    password_age_days: number | null; days_since_login: number | null;
    reasons: string[]; level: 'ok' | 'warn' | 'error'; score: number;
  }[];
};

const ROLE_STYLE: Record<string, { bg: string; fg: string }> = {
  super_admin: { bg: '#e8e0f5', fg: '#5b3f9e' },
  admin: { bg: '#dfe9f7', fg: '#2f5fa8' },
  user: { bg: '#eceff3', fg: '#5b6673' },
};
const STATUS_STYLE: Record<number, { bg: string; fg: string }> = {
  0: { bg: '#e9ecef', fg: '#6b7788' },
  1: { bg: '#d9f0d5', fg: '#2e6b12' },
  2: { bg: '#fdf0cf', fg: '#9a6a00' },
  3: { bg: '#f8d7da', fg: '#a1262b' },
};
const LEVEL_STYLE = {
  ok: { bg: '#d9f0d5', fg: '#2e6b12' },
  warn: { bg: '#fdf0cf', fg: '#9a6a00' },
  error: { bg: '#f8d7da', fg: '#a1262b' },
};
const RESULT_STYLE: Record<string, { bg: string; fg: string }> = {
  SUCCESS: { bg: '#d9f0d5', fg: '#2e6b12' },
  FAIL: { bg: '#f8d7da', fg: '#a1262b' },
};
const STATE_STYLE: Record<string, { bg: string; fg: string }> = {
  active: { bg: '#d9f0d5', fg: '#2e6b12' },
  idle: { bg: '#fdf0cf', fg: '#9a6a00' },
  expiring: { bg: '#fde7c8', fg: '#9a5b00' },
  expired: { bg: '#f8d7da', fg: '#a1262b' },
  revoked: { bg: '#e9ecef', fg: '#6b7788' },
};

const daysSince = (s: string | null | undefined) => {
  if (!s) return null;
  const t = Date.parse(String(s).replace(' ', 'T'));
  return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : null;
};

const TABS: { k: TabKey; t: string }[] = [
  { k: 'overview', t: '安全概览' },
  { k: 'accounts', t: '账号状态' },
  { k: 'logs', t: '登录日志' },
  { k: 'sessions', t: '在线会话' },
  { k: 'audit', t: '操作审计' },
];

const TAB_CODE: Record<TabKey, string> = {
  overview: 'config.loginCheck.overview',
  accounts: 'config.loginCheck.accounts',
  logs: 'config.loginCheck.logs',
  sessions: 'config.loginCheck.sessions',
  audit: 'config.loginCheck.audit',
};

const TAB_DESC: Record<TabKey, string> = {
  overview: '先看趋势、失败原因和风险账号；点击风险账号可查看详情。',
  accounts: '看账号当前能否登录；密码年龄超过 180 天标红；点击行查看详情和处置。',
  logs: '每次登录尝试的记录；可按时间范围、结果、原因、设备和 IP 筛选，并导出 CSV。历史 ::1 / ::ffff:127.0.0.1 已转成 127.0.0.1；编码异常账号显示为「编码异常账号」。',
  sessions: '未撤销且未过期的会话；活跃=2 小时内有活动，空闲=超过 2 小时无活动；管理员可强制下线。',
  audit: '管理员执行清理、强制下线、解锁、清零失败等动作的审计记录。',
};

function Chip({ text, bg, fg, title }: { text: string; bg: string; fg: string; title?: string }) {
  return (
    <span className="k-chip" title={title} style={{ background: bg, color: fg, minWidth: 0, padding: '2px 10px', fontSize: 12.5, whiteSpace: 'nowrap' }}>
      {text}
    </span>
  );
}

function StatBlock({ label, value, color, bg, border, accent, hint }: { label: string; value: React.ReactNode; color: string; bg: string; border: string; accent: string; hint?: string }) {
  return (
    <div title={hint ?? label} style={{
      minWidth: 0, height: 44, padding: '4px 8px 4px 10px',
      border: `1px solid ${border}`, borderLeft: `3px solid ${accent}`, borderRadius: 8,
      background: bg, display: 'flex', flexDirection: 'column', justifyContent: 'center',
    }}>
      <span
        title={label}
        style={{ fontSize: 11, color: '#7a8493', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
      >{label}</span>
      <b style={{ fontSize: 15, color, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</b>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: 8, padding: '4px 0', borderBottom: '1px solid #f1f3f6' }}>
      <span style={{ fontSize: 12.5, color: '#8a94a3' }}>{label}</span>
      <span style={{ fontSize: 13, color: '#2f3a4a', wordBreak: 'break-all' }}>{value}</span>
    </div>
  );
}

const tableSx = {
  width: '100%',
  '& th': { whiteSpace: 'nowrap', background: '#e9eff8', fontWeight: 600, color: '#3b4656', borderBottom: '1px solid #cfd8e3', fontSize: 12.5 },
  '& th, & td': { px: '7px', py: '5px', borderBottom: '1px solid #e1e7ef' },
  '& td': { fontSize: 11.5 },
  '& .k-chip': { fontSize: '11.5px !important' },
} as const;

// 筛选工具条：统一放搜索/下拉/日期，避免每个条件都做成按钮
const filterBarStyle: React.CSSProperties = {
  display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center',
  marginBottom: 8, padding: '6px 8px', background: '#f8fafc',
  border: '1px solid #eef1f5', borderRadius: 8,
};

// 紧凑筛选控件：高度 30，字号 12.5，和 Tab 的紧凑风格一致
const compactFieldSx = {
  '& .MuiInputBase-root': { height: 30, fontSize: 12.5 },
  '& .MuiInputBase-input': { height: 30, padding: '0 8px', boxSizing: 'border-box' },
  '& .MuiInputLabel-root': { fontSize: 12 },
  '& .MuiSelect-select': {
    height: '30px !important', padding: '0 26px 0 8px !important',
    display: 'flex', alignItems: 'center',
  },
  '& .MuiInputAdornment-root': { marginRight: 0 },
} as const;

const resetButtonSx = {
  height: 30, minWidth: 0, px: 1.5, fontSize: 12.5,
  color: '#5f6b7a', borderColor: '#cfd6e0', whiteSpace: 'nowrap',
} as const;

// 顶部 Tab 样式与「重点推荐」保持一致
const tabsSx = {
  minHeight: 30,
  '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
  '& .MuiTab-root': {
    minHeight: 30, minWidth: 0, py: 0, px: 1.75, fontSize: 13, fontWeight: 400,
    color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', mr: 0.5, textTransform: 'none',
  },
  '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 600, bgcolor: '#4f7fc0' },
} as const;

const sessionToggleSx = {
  '& .MuiToggleButton-root': {
    px: 1.5, py: 0.25, fontSize: 13, textTransform: 'none',
    color: '#5f6b7a', bgcolor: '#fff', borderColor: '#cfd6e0',
  },
  '& .MuiToggleButton-root.Mui-selected': {
    color: '#2f5f9f', bgcolor: '#e4edf8', fontWeight: 600,
    '&:hover': { bgcolor: '#dce8f7' },
  },
} as const;

export default function LoginCheckPage() {
  const { user, permissions } = useAuth();
  const isAdmin = user?.role === 'super_admin' || user?.role === 'admin';
  const isSuper = user?.role === 'super_admin';
  const canClear = isAdmin && permissions.includes(TAB_CODE.audit);
  const canManageSessions = isAdmin && permissions.includes(TAB_CODE.sessions);
  const canManageAccounts = isAdmin && permissions.includes(TAB_CODE.accounts);
  const allowedTabs = useMemo(
    () => TABS.filter((t) => permissions.includes(TAB_CODE[t.k])),
    [permissions],
  );
  const [tab, setTab] = useState<TabKey>('overview');
  const activeTab: TabKey = allowedTabs.some((t) => t.k === tab) ? tab : (allowedTabs[0]?.k ?? 'overview');
  const [tick, setTick] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [autoSec, setAutoSec] = useState(0);

  useEffect(() => {
    if (activeTab !== tab) setTab(activeTab);
  }, [activeTab, tab]);

  const [kw, setKw] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');

  const [logUser, setLogUser] = useState('');
  const [logResult, setLogResult] = useState('');
  const [logReason, setLogReason] = useState('');
  const [logDevice, setLogDevice] = useState('');
  const [logIp, setLogIp] = useState('');
  const [logFrom, setLogFrom] = useState('');
  const [logTo, setLogTo] = useState('');
  const [logRange, setLogRange] = useState('');

  const [sessState, setSessState] = useState<'active' | 'history'>('active');
  const [sessUser, setSessUser] = useState('');
  const [sessDevice, setSessDevice] = useState('');

  const [acctId, setAcctId] = useState<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [detail, setDetail] = useState<{ title: string; rows: [string, React.ReactNode][] } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearErr, setClearErr] = useState('');
  const [kick, setKick] = useState<SessionRow | null>(null);
  const [kicking, setKicking] = useState(false);
  const [kickErr, setKickErr] = useState('');
  const [toast, setToast] = useState('');
  const [ttlOpen, setTtlOpen] = useState(false);
  const [ttlDays, setTtlDays] = useState('7');
  const [ttlSaving, setTtlSaving] = useState(false);
  const [ttlErr, setTtlErr] = useState('');

  const qs = useMemo(() => {
    const q = new URLSearchParams();
    q.set('tab', activeTab);
    q.set('page', String(page + 1));
    q.set('pageSize', String(pageSize));
    if (activeTab === 'accounts') {
      if (kw.trim()) q.set('keyword', kw.trim());
      if (role) q.set('role', role);
      if (status !== '') q.set('status', status);
    }
    if (activeTab === 'logs') {
      if (logUser.trim()) q.set('username', logUser.trim());
      if (logResult) q.set('result', logResult);
      if (logReason) q.set('reason', logReason);
      if (logDevice) q.set('device', logDevice);
      if (logIp.trim()) q.set('ip', logIp.trim());
      if (logFrom) q.set('from', logFrom);
      if (logTo) q.set('to', logTo);
      if (logRange) q.set('range', logRange);
    }
    if (activeTab === 'sessions') {
      q.set('state', sessState);
      if (sessUser.trim()) q.set('username', sessUser.trim());
      if (sessDevice) q.set('device', sessDevice);
    }
    q.set('_', String(tick));
    return q.toString();
  }, [activeTab, page, pageSize, tick, kw, role, status, logUser, logResult, logReason, logDevice, logIp, logFrom, logTo, logRange, sessState, sessUser, sessDevice]);

  const summary = useApi<Summary>(`/api/config/login-check?tab=summary&_=${tick}`);
  const listTab = activeTab === 'accounts' || activeTab === 'logs' || activeTab === 'sessions';
  const list = useApi<ListResp>(listTab ? `/api/config/login-check?${qs}` : null);
  const risk = useApi<RiskData>(activeTab === 'overview' && allowedTabs.some((t) => t.k === 'overview') ? `/api/config/login-check?tab=risk&_=${tick}` : null);
  // 操作审计筛选：模块 / 动作 / 关键词 / 时间范围
  const [audModule, setAudModule] = useState('');
  const [audAction, setAudAction] = useState('');
  const [audQ, setAudQ] = useState('');
  const [audHours, setAudHours] = useState(0);
  const audQs = `module=${encodeURIComponent(audModule)}&action=${encodeURIComponent(audAction)}&q=${encodeURIComponent(audQ)}&hours=${audHours}`;
  const audit = useApi<ListResp>(activeTab === 'audit' && allowedTabs.some((t) => t.k === 'audit') ? `/api/config/login-check?tab=audit&page=${page + 1}&pageSize=${pageSize}&${audQs}&_=${tick}` : null);
  const resp = list.data?.tab === activeTab ? list.data : null;
  const rows: any[] = resp?.rows ?? [];
  const auditRows: AuditRow[] = (audit.data?.rows ?? []) as AuditRow[];
  const sm = summary.data;

  useEffect(() => {
    if (!autoSec) return;
    const id = setInterval(() => setTick((t) => t + 1), autoSec * 1000);
    return () => clearInterval(id);
  }, [autoSec]);

  const changeTab = (t: TabKey) => {
    if (!allowedTabs.some((x) => x.k === t)) return;
    setTab(t); setPage(0);
  };
  const resetFilters = () => {
    setPage(0);
    if (activeTab === 'accounts') {
      setKw(''); setRole(''); setStatus('');
    } else if (activeTab === 'logs') {
      setLogUser(''); setLogResult(''); setLogReason(''); setLogDevice('');
      setLogIp(''); setLogFrom(''); setLogTo(''); setLogRange('');
    } else {
      setSessUser(''); setSessDevice('');
    }
  };
  const doClear = async () => {
    setClearing(true);
    setClearErr('');
    try {
      const r = await fetch('/api/config/login-check/cleanup', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || '清理失败');
      setClearOpen(false);
      setToast(`已清理：会话 ${d.sessions ?? 0} 条，登录日志 ${d.logs ?? 0} 条（仅保留最近 90 天）`);
      setTick((t) => t + 1);
    } catch (e) {
      setClearErr(e instanceof Error ? e.message : String(e));
    } finally {
      setClearing(false);
    }
  };
  const doKick = async () => {
    if (!kick) return;
    setKicking(true); setKickErr('');
    try {
      const r = await fetch(`/api/config/login-check/sessions/${kick.id}/revoke`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || '强制下线失败');
      setKick(null);
      setToast(`已强制下线：${kick.username}（会话 ${kick.id}）`);
      setTick((t) => t + 1);
    } catch (e) {
      setKickErr(e instanceof Error ? e.message : String(e));
    } finally {
      setKicking(false);
    }
  };
  const saveTtl = async () => {
    const n = Number(ttlDays);
    if (!Number.isInteger(n) || n < 1 || n > 30) { setTtlErr('请输入 1-30 天的整数'); return; }
    setTtlSaving(true); setTtlErr('');
    try {
      const r = await fetch('/api/config/login-check/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionTtlDays: n }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || '保存失败');
      setTtlOpen(false);
      setToast(`登录会话有效期已设为 ${n} 天（仅影响新登录）`);
      setTick((t) => t + 1);
    } catch (e) {
      setTtlErr(e instanceof Error ? e.message : String(e));
    } finally {
      setTtlSaving(false);
    }
  };

  const logExportUrl = useMemo(() => {
    const q = new URLSearchParams(qs);
    q.set('tab', 'logs'); q.set('format', 'csv');
    q.delete('page'); q.delete('pageSize');
    return `/api/config/login-check?${q.toString()}`;
  }, [qs]);

  const jump = (key: string) => {
    if (key === 'locked' || key === 'mustChange') {
      setKw(''); setRole(''); setStatus(''); changeTab('accounts');
    } else if (key === 'failUsers' || key === 'failIps') {
      setLogResult('FAIL'); setLogReason(''); setLogDevice(''); setLogIp(''); setLogFrom(''); setLogTo(''); changeTab('logs');
    } else if (key === 'unknown') {
      setLogResult(''); setLogReason(''); setLogDevice('unknown'); setLogIp(''); setLogFrom(''); setLogTo(''); changeTab('logs');
    } else if (key === 'multi' || key === 'idle') {
      setSessState('active'); setSessUser(''); setSessDevice(''); changeTab('sessions');
    } else if (key === 'expired') {
      setSessState('history'); setSessUser(''); setSessDevice(''); changeTab('sessions');
    }
  };

  const anomalyChips: { key: string; text: string; bg: string; fg: string; title?: string }[] = [];
  if (sm) {
    if (sm.accounts.locked) anomalyChips.push({ key: 'locked', text: `锁定账号 ${sm.accounts.locked}`, bg: '#f8d7da', fg: '#a1262b' });
    if (sm.accounts.mustChange) anomalyChips.push({ key: 'mustChange', text: `待改密 ${sm.accounts.mustChange}`, bg: '#fdf0cf', fg: '#9a6a00' });
    if (sm.anomalies.highFailUsers.length) anomalyChips.push({ key: 'failUsers', text: `高频失败账号 ${sm.anomalies.highFailUsers.length}`, bg: '#fde7c8', fg: '#9a5b00' });
    if (sm.anomalies.highFailIps.length) anomalyChips.push({ key: 'failIps', text: `高频失败 IP ${sm.anomalies.highFailIps.length}`, bg: '#fde7c8', fg: '#9a5b00', title: sm.anomalies.highFailIps.map((x) => `${x.ip}（${x.n} 次）`).join('、') });
    if (sm.anomalies.multiSessions.length) anomalyChips.push({ key: 'multi', text: `同设备多会话 ${sm.anomalies.multiSessions.length}`, bg: '#f8d7da', fg: '#a1262b' });
    if (sm.sessions.idle) anomalyChips.push({ key: 'idle', text: `空闲会话 ${sm.sessions.idle}`, bg: '#fdf0cf', fg: '#9a6a00' });
    if (sm.sessions.expiredUnrevoked) anomalyChips.push({ key: 'expired', text: `过期未撤销 ${sm.sessions.expiredUnrevoked}`, bg: '#f8d7da', fg: '#a1262b' });
    if (sm.anomalies.deviceUnknown) anomalyChips.push({ key: 'unknown', text: `旧日志设备未知 ${sm.anomalies.deviceUnknown}`, bg: '#e9ecef', fg: '#6b7788' });
  }

  return (
    <div className="dash-page" style={{ gap: 12 }}>
      <div className="dash-card" style={{ padding: '14px 18px', minWidth: 0 }}>
        <div className="lc-top" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 13fr) minmax(0, 4fr)', alignItems: 'stretch' }}>
          <div className="lc-left" style={{ minWidth: 0, borderRight: '1px dashed #cfd8e3', paddingRight: 12, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, color: '#2f3a4a' }}>登录检查</h2>
          <Tooltip
            arrow
            placement="right"
            slotProps={{ tooltip: { sx: { maxWidth: 360 } } }}
            title={
              <div style={{ fontSize: 12, lineHeight: 1.75 }}>
                <div style={{ fontWeight: 700, marginBottom: 2 }}>分析什么</div>
                <div>账号能否登录、登录尝试与失败原因、在线会话状态、异常登录信号。</div>
                <div style={{ fontWeight: 700, marginTop: 6 }}>怎么看</div>
                <div>先看顶部异常提示，再按「账号状态 → 登录日志 → 在线会话」逐层下钻。</div>
                <div style={{ fontWeight: 700, marginTop: 6 }}>有什么用</div>
                <div>排查登录失败/被踢下线，发现撞库、暴力尝试和异常 IP/设备。</div>
                <div style={{ fontWeight: 700, marginTop: 6 }}>补充</div>
                <div>以只读审计为主；管理员可执行强制下线、解锁账号、清零失败次数，均写入操作审计；可清理 90 天前历史数据；IP 显示完整地址。</div>
              </div>
            }
          >
            <span
              role="button"
              tabIndex={0}
              aria-label="登录检查说明"
              onClick={() => setHelpOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setHelpOpen(true); }
              }}
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 22, height: 22, borderRadius: '50%', background: '#eef3fa',
                color: '#4f7fc0', cursor: 'pointer',
              }}
            >
              <InfoOutlinedIcon sx={{ fontSize: 16 }} />
            </span>
          </Tooltip>
            </div>
          </div>

          <div className="lc-mid" style={{ minWidth: 0, padding: '0 12px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div className="lc-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
            <StatBlock
              label="今日成功/失败"
              value={`${sm?.today.success ?? 0} / ${sm?.today.fail ?? 0}`}
              color={sm?.today.fail ? '#a1262b' : '#2e6b12'}
              bg="#f3f9f1" border="#dfeeda" accent="#8fbf7f"
              hint="今天 00:00 至现在的登录成功 / 失败次数"
            />
            <StatBlock
              label="近 7 天成功/失败"
              value={`${sm?.last7d.success ?? 0} / ${sm?.last7d.fail ?? 0}`}
              color="#2f5fa8"
              bg="#f1f6fd" border="#dbe7f5" accent="#8fb3de"
              hint="最近 7 个自然日的登录成功 / 失败次数"
            />
            <StatBlock
              label="在线/活跃会话"
              value={`${sm?.sessions.online ?? 0} / ${sm?.sessions.activeNow ?? 0}`}
              color="#2f7f7a"
              bg="#eef8f7" border="#d6ece9" accent="#7fbfb8"
              hint="在线 = 未撤销且未过期；活跃 = 在线且最近 2 小时有活动"
            />
            <StatBlock
              label="近 24h 失败"
              value={sm?.last24h.fail ?? 0}
              color="#a1262b"
              bg="#fdf4f2" border="#f2ddd8" accent="#dda69b"
              hint="最近 24 小时的登录失败次数"
            />
            <StatBlock
              label="异常/待改密"
              value={`${(sm?.accounts.locked ?? 0) + (sm?.accounts.disabled ?? 0) + (sm?.accounts.pending ?? 0) + (sm?.accounts.noPassword ?? 0)} / ${sm?.accounts.mustChange ?? 0}`}
              color="#9a6a00"
              bg="#fdf9ef" border="#efe4c9" accent="#d9b56a"
              hint="异常账号（锁定/禁用/待激活/未设密码）/ 待修改密码账号"
            />
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
              <span style={{ fontSize: 11.5, color: '#7a8493' }}>异常提示：</span>
              {anomalyChips.length ? anomalyChips.map((a) => (
                <span
                  key={a.key}
                  onClick={() => jump(a.key)}
                  title={a.title ? `${a.title}\n点击查看对应记录` : '点击查看对应记录'}
                  style={{ cursor: 'pointer', background: a.bg, color: a.fg, padding: '1px 8px', borderRadius: 999, fontSize: 11.5 }}
                >{a.text}</span>
              )) : <span style={{ fontSize: 11.5, color: '#2e6b12' }}>未发现明显异常</span>}
            </div>
          </div>

          <div className="lc-right" style={{ minWidth: 0, borderLeft: '1px dashed #cfd8e3', paddingLeft: 12, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', gap: 4 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <Button size="small" variant="outlined" startIcon={<RefreshIcon />} onClick={() => setTick((t) => t + 1)}>
                刷新
              </Button>
              {isSuper && (
                <Tooltip title="登录会话绝对有效期，仅影响新登录；当前空闲有效期固定 2 小时">
                  <Button
                    size="small" variant="outlined"
                    onClick={() => { setTtlDays(String(sm?.sessionTtlDays ?? 7)); setTtlErr(''); setTtlOpen(true); }}
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    会话 {sm?.sessionTtlDays ?? 7} 天
                  </Button>
                </Tooltip>
              )}
              {canClear && (
                <Tooltip title="仅保留最近 90 天的会话记录和登录日志">
                  <Button
                    size="small" variant="outlined" color="warning"
                    onClick={() => { setClearErr(''); setClearOpen(true); }}
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    清空
                  </Button>
                </Tooltip>
              )}
            </div>
            <span style={{ fontSize: 11, color: '#8a94a3', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              刷新时间：{sm?.now ? fmtTime(sm.now).replace('T', ' ') : '—'}
            </span>
            {canClear && (
              <span style={{ fontSize: 11, color: '#8a94a3', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                删除：仅清理 90 天前数据
              </span>
            )}
          </div>
        </div>

        {summary.error && <Alert severity="error" sx={{ mt: 1 }}>{summary.error}</Alert>}
      </div>

      <div className="dash-card" style={{ padding: '14px 18px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {allowedTabs.length > 0 && (
            <Tabs
              value={activeTab}
              onChange={(_, v) => changeTab(v as TabKey)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ ...tabsSx, flex: 1, minWidth: 0 }}
            >
              {allowedTabs.map((t) => <Tab key={t.k} value={t.k} label={t.t} />)}
            </Tabs>
          )}
          <TextField
            select size="small" label="自动刷新" value={autoSec}
            onChange={(e) => setAutoSec(Number(e.target.value))}
            sx={{ ...compactFieldSx, width: 115 }}
          >
            <MenuItem value={0}>关闭</MenuItem>
            <MenuItem value={15}>15 秒</MenuItem>
            <MenuItem value={30}>30 秒</MenuItem>
            <MenuItem value={60}>60 秒</MenuItem>
          </TextField>
        </div>

        {allowedTabs.length === 0 ? (
          <Alert severity="info" sx={{ mb: 1 }}>当前账号有登录检查页面权限，但没有页内 Tab 权限，请联系超级管理员在「权限配置」勾选。</Alert>
        ) : (
          <div style={{ fontSize: 12, color: '#7a8493', lineHeight: 1.6, margin: '-2px 0 10px' }}>{TAB_DESC[activeTab]}</div>
        )}

        {activeTab === 'accounts' && (
          <div style={filterBarStyle}>
            <TextField
              size="small" placeholder="搜索登录名/昵称" value={kw}
              onChange={(e) => { setKw(e.target.value); setPage(0); }}
              slotProps={{ input: { startAdornment: <SearchIcon sx={{ fontSize: 14, color: '#8a94a3', mr: '2px' }} /> } }}
              sx={{ ...compactFieldSx, width: 180 }}
            />
            <TextField
              select size="small" label="角色" value={role}
              onChange={(e) => { setRole(e.target.value); setPage(0); }}
              sx={{ ...compactFieldSx, width: 120 }}
            >
              <MenuItem value="">全部角色</MenuItem>
              {['super_admin', 'admin', 'user'].map((r) => (
                <MenuItem key={r} value={r}>{ROLE_LABEL[r]}</MenuItem>
              ))}
            </TextField>
            <TextField
              select size="small" label="状态" value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(0); }}
              sx={{ ...compactFieldSx, width: 120 }}
            >
              <MenuItem value="">全部状态</MenuItem>
              {[1, 0, 2, 3].map((s) => (
                <MenuItem key={s} value={String(s)}>{STATUS_LABEL[s]}</MenuItem>
              ))}
            </TextField>
            <Tooltip title="清空当前页签的筛选条件">
              <Button size="small" variant="outlined" onClick={resetFilters} sx={resetButtonSx}>重置</Button>
            </Tooltip>
          </div>
        )}

        {activeTab === 'logs' && (
          <div style={filterBarStyle}>
            <TextField size="small" placeholder="登录名" value={logUser} onChange={(e) => { setLogUser(e.target.value); setPage(0); }} sx={{ ...compactFieldSx, width: 120 }} />
            <TextField
              select size="small" label="结果" value={logResult}
              onChange={(e) => { setLogResult(e.target.value); setPage(0); }}
              sx={{ ...compactFieldSx, width: 100 }}
            >
              <MenuItem value="">全部结果</MenuItem>
              <MenuItem value="SUCCESS">成功</MenuItem>
              <MenuItem value="FAIL">失败</MenuItem>
            </TextField>
            <TextField select size="small" label="失败原因" value={logReason} onChange={(e) => { setLogReason(e.target.value); setPage(0); }} sx={{ ...compactFieldSx, width: 130 }}>
              <MenuItem value="">全部</MenuItem>
              {Object.entries(REASON_LABEL).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
            </TextField>
            <TextField
              select size="small" label="设备" value={logDevice}
              onChange={(e) => { setLogDevice(e.target.value); setPage(0); }}
              sx={{ ...compactFieldSx, width: 110 }}
            >
              <MenuItem value="">全部设备</MenuItem>
              <MenuItem value="desktop">电脑</MenuItem>
              <MenuItem value="mobile">手机</MenuItem>
              <MenuItem value="unknown">未知</MenuItem>
            </TextField>
            <TextField size="small" placeholder="IP" value={logIp} onChange={(e) => { setLogIp(e.target.value); setPage(0); }} sx={{ ...compactFieldSx, width: 120 }} />
            <TextField size="small" type="date" label="开始" value={logFrom} onChange={(e) => { setLogFrom(e.target.value); setLogRange(''); setPage(0); }} slotProps={{ inputLabel: { shrink: true } }} sx={{ ...compactFieldSx, width: 135 }} />
            <TextField size="small" type="date" label="结束" value={logTo} onChange={(e) => { setLogTo(e.target.value); setLogRange(''); setPage(0); }} slotProps={{ inputLabel: { shrink: true } }} sx={{ ...compactFieldSx, width: 135 }} />
            <TextField
              select size="small" label="时间范围" value={logRange}
              onChange={(e) => { setLogRange(e.target.value); setLogFrom(''); setLogTo(''); setPage(0); }}
              sx={{ ...compactFieldSx, width: 120 }}
            >
              <MenuItem value="">全部时间</MenuItem>
              <MenuItem value="1h">近 1 小时</MenuItem>
              <MenuItem value="24h">近 24 小时</MenuItem>
              <MenuItem value="7d">近 7 天</MenuItem>
              <MenuItem value="30d">近 30 天</MenuItem>
            </TextField>
            <Button component="a" href={logExportUrl} download size="small" variant="outlined" sx={resetButtonSx}>导出 CSV</Button>
            <Tooltip title="清空当前页签的筛选条件">
              <Button size="small" variant="outlined" onClick={resetFilters} sx={resetButtonSx}>重置</Button>
            </Tooltip>
          </div>
        )}

        {activeTab === 'sessions' && (
          <div style={filterBarStyle}>
            <ToggleButtonGroup
              exclusive size="small" value={sessState}
              onChange={(_, v: 'active' | 'history' | null) => { if (!v) return; setSessState(v); setPage(0); }}
              sx={sessionToggleSx}
            >
              <ToggleButton value="active">在线会话</ToggleButton>
              <ToggleButton value="history">历史会话</ToggleButton>
            </ToggleButtonGroup>
            <TextField size="small" placeholder="搜索用户/昵称" value={sessUser} onChange={(e) => { setSessUser(e.target.value); setPage(0); }} sx={{ ...compactFieldSx, width: 160 }} />
            <TextField
              select size="small" label="设备" value={sessDevice}
              onChange={(e) => { setSessDevice(e.target.value); setPage(0); }}
              sx={{ ...compactFieldSx, width: 110 }}
            >
              <MenuItem value="">全部设备</MenuItem>
              <MenuItem value="desktop">电脑</MenuItem>
              <MenuItem value="mobile">手机</MenuItem>
            </TextField>
            <Tooltip title="清空当前页签的筛选条件">
              <Button size="small" variant="outlined" onClick={resetFilters} sx={resetButtonSx}>重置</Button>
            </Tooltip>
          </div>
        )}

        {activeTab === 'overview' && allowedTabs.some((t) => t.k === 'overview') && (
          <RiskOverview
            data={risk.data}
            loading={risk.loading}
            error={risk.error}
            onOpenAccount={(id) => setAcctId(id)}
          />
        )}

        {activeTab === 'audit' && (
          <AuditTable
            resp={audit.data}
            rows={auditRows}
            page={page}
            pageSize={pageSize}
            onChange={(p, s) => { setPage(p); setPageSize(s); }}
            loading={audit.loading}
            error={audit.error}
            module={audModule} setModule={setAudModule}
            action={audAction} setAction={setAudAction}
            q={audQ} setQ={setAudQ}
            hours={audHours} setHours={setAudHours}
          />
        )}

        {listTab && (<>
        {list.error && <Alert severity="error" sx={{ mb: 1.5 }}>{list.error}</Alert>}
        {list.loading && !resp && <CircularProgress size={22} />}
        {resp && (
          <div style={{ opacity: list.loading ? 0.55 : 1, transition: 'opacity .15s' }}>
            {activeTab === 'accounts' && (
              <div style={{ overflow: 'auto', maxHeight: 'clamp(320px, calc(100vh - 340px), 640px)', border: '1px solid #cfd8e3', borderTop: '1px solid #757474', borderBottom: '1px solid #757474', borderRadius: 10 }}>
                <Table size="small" stickyHeader sx={{ ...tableSx, minWidth: 1180, tableLayout: 'fixed' }}>
                  <TableHead><TableRow>
                    <TableCell width="10%">登录名</TableCell>
                    <TableCell width="7%">昵称</TableCell>
                    <TableCell width="9%">角色</TableCell>
                    <TableCell width="6%">状态</TableCell>
                    <TableCell width="10%">锁定至</TableCell>
                    <TableCell width="6%">连续失败</TableCell>
                    <TableCell width="8%" title="密码年龄：距上次修改密码的天数，超过 180 天标红">密码</TableCell>
                    <TableCell width="6%">必须改密</TableCell>
                    <TableCell width="11%">最近登录</TableCell>
                    <TableCell width="9%">最近 IP</TableCell>
                    <TableCell width="6%" align="center">活跃会话</TableCell>
                    <TableCell width="12%" title="账号能否登录及原因：已删除/禁用/待激活/未设密码/锁定/需改密/正常">登录检查</TableCell>
                  </TableRow></TableHead>
                  <TableBody>
                    {(rows as AccountRow[]).map((a) => {
                      const chk = accountCheck(a);
                      const rs = ROLE_STYLE[a.role] ?? ROLE_STYLE.user;
                      const ss = STATUS_STYLE[a.status] ?? STATUS_STYLE[1];
                      const ls = LEVEL_STYLE[chk.level];
                      const pwdAge = daysSince(a.password_changed_at);
                      return (
                        <TableRow key={a.id} hover sx={{ cursor: 'pointer' }} onClick={() => setAcctId(a.id)}>
                          <TableCell title={a.username} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.username}</TableCell>
                          <TableCell title={a.nickname || ''} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.nickname || '—'}</TableCell>
                          <TableCell><Chip text={ROLE_LABEL[a.role] ?? a.role} {...rs} /></TableCell>
                          <TableCell><Chip text={STATUS_LABEL[a.status] ?? String(a.status)} {...ss} /></TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{a.is_locked ? fmtTime(a.locked_until) : '—'}</TableCell>
                          <TableCell>{a.login_fail_count}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }} title={pwdAge != null ? `密码已使用 ${pwdAge} 天` : ''}>
                            {a.has_password ? <>已设置{pwdAge != null && <span style={{ color: pwdAge > 180 ? '#a1262b' : '#8a94a3', fontSize: 10.5 }}> {pwdAge}天</span>}</> : <span style={{ color: '#a1262b' }}>未设置</span>}
                          </TableCell>
                          <TableCell>{a.must_change_pwd ? '是' : '否'}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(a.last_login_at)}</TableCell>
                          <TableCell sx={{ wordBreak: 'break-all' }}>{a.last_login_ip || '—'}</TableCell>
                          <TableCell align="center" style={{ color: a.active_sessions > 1 ? '#a1262b' : undefined, fontWeight: a.active_sessions > 1 ? 600 : 400 }}>{a.active_sessions}</TableCell>
                          <TableCell><Chip text={chk.label} bg={ls.bg} fg={ls.fg} title={chk.detail} /></TableCell>
                        </TableRow>
                      );
                    })}
                    {rows.length === 0 && <TableRow><TableCell colSpan={12} align="center" sx={{ color: '#8a94a3', py: 3 }}>没有匹配的账号</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </div>
            )}

            {activeTab === 'logs' && (
              <div style={{ overflow: 'auto', maxHeight: 'clamp(320px, calc(100vh - 340px), 640px)', border: '1px solid #cfd8e3', borderTop: '1px solid #757474', borderBottom: '1px solid #757474', borderRadius: 10 }}>
                <Table size="small" stickyHeader sx={{ ...tableSx, minWidth: 1080, tableLayout: 'fixed' }}>
                  <TableHead><TableRow>
                    <TableCell width="13%">时间</TableCell>
                    <TableCell width="12%">登录名</TableCell>
                    <TableCell width="7%">结果</TableCell>
                    <TableCell width="11%" title="登录失败原因：账号不存在/密码错误/禁用/锁定/限流/未设密码/异常">原因</TableCell>
                    <TableCell width="7%">设备</TableCell>
                    <TableCell width="13%">IP</TableCell>
                    <TableCell width="8%" title="登录接口处理耗时，单位毫秒">耗时</TableCell>
                    <TableCell width="8%">会话 ID</TableCell>
                    <TableCell width="21%">User-Agent</TableCell>
                  </TableRow></TableHead>
                  <TableBody>
                    {(rows as LogRow[]).map((r) => {
                      const st = RESULT_STYLE[r.result] ?? RESULT_STYLE.FAIL;
                      const dev = r.device_type ? (DEVICE_LABEL[r.device_type] ?? r.device_type) : '未知';
                      return (
                        <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => setDetail({
                          title: '登录日志详情',
                          rows: [
                            ['时间', fmtTime(r.created_at)],
                            ['登录名', r.username],
                            ['结果', RESULT_LABEL[r.result] ?? r.result],
                            ['原因', r.reason ? (REASON_LABEL[r.reason] ?? r.reason) : '—'],
                            ['设备', dev],
                            ['IP', r.ip ?? '—'],
                            ['耗时', r.duration_ms != null ? `${r.duration_ms} ms` : '—'],
                            ['会话 ID', r.session_id ?? '—'],
                            ['User-Agent', r.user_agent ?? '—'],
                          ],
                        })}>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(r.created_at)}</TableCell>
                          <TableCell title={r.username} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.username}</TableCell>
                          <TableCell><Chip text={RESULT_LABEL[r.result] ?? r.result} {...st} /></TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.reason ? (REASON_LABEL[r.reason] ?? r.reason) : '—'}</TableCell>
                          <TableCell>{dev}</TableCell>
                          <TableCell sx={{ wordBreak: 'break-all' }}>{r.ip || '—'}</TableCell>
                          <TableCell>{r.duration_ms != null ? `${r.duration_ms} ms` : '—'}</TableCell>
                          <TableCell>{r.session_id ?? '—'}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.user_agent ?? ''}>{r.user_agent || '—'}</TableCell>
                        </TableRow>
                      );
                    })}
                    {rows.length === 0 && <TableRow><TableCell colSpan={9} align="center" sx={{ color: '#8a94a3', py: 3 }}>没有匹配的登录日志</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </div>
            )}

            {activeTab === 'sessions' && (
              <div style={{ overflow: 'auto', maxHeight: 'clamp(320px, calc(100vh - 340px), 640px)', border: '1px solid #cfd8e3', borderTop: '1px solid #757474', borderBottom: '1px solid #757474', borderRadius: 10 }}>
                <Table size="small" stickyHeader sx={{ ...tableSx, minWidth: 1180, tableLayout: 'fixed' }}>
                  <TableHead><TableRow>
                    <TableCell width="8%">用户</TableCell>
                    <TableCell width="9%">角色</TableCell>
                    <TableCell width="6%">设备</TableCell>
                    <TableCell width="10%">IP</TableCell>
                    <TableCell width="11%">登录时间</TableCell>
                    <TableCell width="11%">最近活跃</TableCell>
                    <TableCell width="11%">过期时间</TableCell>
                    <TableCell width="10%" title="活跃=在线且 2 小时内有活动；空闲=在线但超过 2 小时无活动；即将过期=24 小时内到期">状态</TableCell>
                    <TableCell width="9%" title="LOGOUT=主动退出；KICKED=同设备新登录顶下线；EXPIRED=过期；PASSWORD_CHANGED=改密；ADMIN=管理员强制下线">撤销原因</TableCell>
                    <TableCell width="9%">撤销时间</TableCell>
                    <TableCell width="6%" align="center">操作</TableCell>
                  </TableRow></TableHead>
                  <TableBody>
                    {(rows as SessionRow[]).map((s) => {
                      const st = STATE_STYLE[s.state] ?? STATE_STYLE.revoked;
                      const rs = ROLE_STYLE[s.role] ?? ROLE_STYLE.user;
                      const dev = DEVICE_LABEL[s.device_type] ?? s.device_type;
                      const selfCurrent = !!user && s.user_id === user.id && s.device_type === user.deviceType;
                      return (
                        <TableRow key={s.id} hover sx={{ cursor: 'pointer' }} onClick={() => setDetail({
                          title: '会话详情',
                          rows: [
                            ['会话 ID', s.id],
                            ['用户', `${s.username}${s.nickname ? `（${s.nickname}）` : ''}`],
                            ['角色', ROLE_LABEL[s.role] ?? s.role],
                            ['设备', dev],
                            ['IP', s.ip ?? '—'],
                            ['登录时间', fmtTime(s.created_at)],
                            ['最近活跃', fmtTime(s.last_seen_at)],
                            ['过期时间', fmtTime(s.expires_at)],
                            ['状态', SESSION_STATE_LABEL[s.state] ?? s.state],
                            ['撤销原因', s.revoke_reason ? (REVOKE_LABEL[s.revoke_reason] ?? s.revoke_reason) : '—'],
                            ['撤销时间', fmtTime(s.revoked_at)],
                          ],
                        })}>
                          <TableCell title={s.username} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.username}</TableCell>
                          <TableCell><Chip text={ROLE_LABEL[s.role] ?? s.role} {...rs} /></TableCell>
                          <TableCell>{dev}</TableCell>
                          <TableCell sx={{ wordBreak: 'break-all' }}>{s.ip || '—'}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(s.created_at)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(s.last_seen_at)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(s.expires_at)}</TableCell>
                          <TableCell><Chip text={SESSION_STATE_LABEL[s.state] ?? s.state} {...st} /></TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.revoke_reason ? (REVOKE_LABEL[s.revoke_reason] ?? s.revoke_reason) : '—'}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(s.revoked_at)}</TableCell>
                          <TableCell align="center" onClick={(e) => e.stopPropagation()}>
                            {selfCurrent ? (
                              <span style={{ fontSize: 11.5, color: '#8a94a3' }}>当前会话</span>
                            ) : canManageSessions && !s.revoked_at && s.state !== 'expired' ? (
                              <Button size="small" color="error" variant="text" onClick={() => { setKickErr(''); setKick(s); }}
                                sx={{ minWidth: 0, px: 0.5, fontSize: 12 }}>踢下线</Button>
                            ) : '—'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {rows.length === 0 && <TableRow><TableCell colSpan={11} align="center" sx={{ color: '#8a94a3', py: 3 }}>没有匹配的会话</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </div>
            )}

            <TablePager
              total={resp.total}
              page={page}
              pageSize={pageSize}
              onChange={(p, s) => { setPage(p); setPageSize(s); }}
            />
          </div>
        )}
        </>)}
      </div>

      <RowDetailDialog detail={detail} onClose={() => setDetail(null)} />
      <AccountDetailDialog
        uid={acctId}
        canManage={canManageAccounts}
        onChanged={(msg) => { setToast(msg); setTick((t) => t + 1); }}
        onClose={() => setAcctId(null)}
      />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <Dialog open={clearOpen} onClose={() => !clearing && setClearOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>清理历史数据</DialogTitle>
        <DialogContent dividers>
          <div style={{ fontSize: 13, lineHeight: 1.85, color: '#4a5563' }}>
            将删除 <b>90 天前</b> 的会话记录和登录日志，仅保留最近 90 天数据。
            <br />此操作不可恢复，是否继续？
          </div>
          {clearErr && <Alert severity="error" sx={{ mt: 1.5 }}>{clearErr}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setClearOpen(false)} disabled={clearing}>取消</Button>
          <Button color="warning" variant="contained" onClick={doClear} disabled={clearing}>
            {clearing ? '清理中…' : '确认清理'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={ttlOpen} onClose={() => !ttlSaving && setTtlOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>登录会话有效期</DialogTitle>
        <DialogContent dividers>
          <Alert severity="info" sx={{ mb: 1.5, py: 0.25, fontSize: 12 }}>
            仅影响之后的新登录；已登录会话保持原到期时间。空闲有效期固定 2 小时。
          </Alert>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <TextField
              size="small" type="number" value={ttlDays}
              onChange={(e) => setTtlDays(e.target.value)}
              slotProps={{ htmlInput: { min: 1, max: 30, step: 1 } }}
              sx={{ width: 120 }}
            />
            <span style={{ fontSize: 13, color: '#4a5563' }}>天（1-30）</span>
          </div>
          {ttlErr && <Alert severity="error" sx={{ mt: 1.5 }}>{ttlErr}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTtlOpen(false)} disabled={ttlSaving}>取消</Button>
          <Button variant="contained" onClick={saveTtl} disabled={ttlSaving}>{ttlSaving ? '保存中…' : '保存'}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!kick} onClose={() => !kicking && setKick(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>强制下线</DialogTitle>
        <DialogContent dividers>
          <div style={{ fontSize: 13, lineHeight: 1.8, color: '#4a5563' }}>
            将撤销 <b>{kick?.username}</b> 的会话（ID {kick?.id}，{kick ? (DEVICE_LABEL[kick.device_type] ?? kick.device_type) : ''}，{kick?.ip || '—'}）。
            该用户需要重新登录，是否继续？
          </div>
          {kickErr && <Alert severity="error" sx={{ mt: 1.5 }}>{kickErr}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setKick(null)} disabled={kicking}>取消</Button>
          <Button color="error" variant="contained" onClick={doKick} disabled={kicking}>{kicking ? '处理中…' : '确认下线'}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast('')} message={toast} />
    </div>
  );
}

function RiskOverview({ data, loading, error, onOpenAccount }: {
  data: RiskData | null; loading: boolean; error?: string | null; onOpenAccount: (id: number) => void;
}) {
  if (loading && !data) return <CircularProgress size={22} />;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return null;
  const maxDaily = Math.max(1, ...data.daily.map((d) => d.success + d.fail));
  const maxReason = Math.max(1, ...data.reasons.map((r) => r.n));
  const riskCard: React.CSSProperties = {
    border: '1px solid #cfd8e3', borderRadius: 10, padding: '10px 12px',
    background: '#fbfcfe', minWidth: 0, boxShadow: '0 1px 3px rgba(47,58,74,.07)',
    display: 'flex', flexDirection: 'column',
  };
  const card = (accent: string): React.CSSProperties => ({ ...riskCard, borderLeft: `4px solid ${accent}` });
  const title = (t: string, desc: string, accent: string) => (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingBottom: 5, marginBottom: 4, borderBottom: '1px solid #d5dde7' }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: accent, flexShrink: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: '#3b4656' }}>{t}</span>
      </div>
      <div style={{ fontSize: 11, color: '#6b7788', lineHeight: 1.5 }}>{desc}</div>
    </div>
  );
  const empty = (t: string) => <div style={{ fontSize: 12.5, color: '#8a94a3', padding: '10px 0' }}>{t}</div>;
  const listBox: React.CSSProperties = {
    border: '1px solid #cfd8e3', borderTop: '1px solid #757474', borderBottom: '1px solid #757474',
    borderRadius: 6, overflow: 'hidden', flex: 1,
  };
  const head = (cols: string): React.CSSProperties => ({
    display: 'grid', gridTemplateColumns: cols, gap: 8, alignItems: 'center',
    background: '#e9eff8', color: '#3b4656', fontSize: 11, fontWeight: 600,
    padding: '5px 7px', borderBottom: '1px solid #cfd8e3',
  });
  const row = (cols: string): React.CSSProperties => ({
    display: 'grid', gridTemplateColumns: cols, gap: 8, alignItems: 'center',
    fontSize: 12, padding: '5px 7px', borderBottom: '1px solid #e1e7ef',
  });
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
        <div style={card('#4f7fc0')}>
          {title('近 7 天登录趋势', '每天成功 / 失败次数；绿色=成功，红色=失败，灰底为当天总量。', '#4f7fc0')}
          <div style={listBox}>
            <div style={head('46px minmax(0, 1fr) 78px')}>
              <span>日期</span><span>成功 / 失败</span><span style={{ textAlign: 'right' }}>次数</span>
            </div>
            {data.daily.length === 0 ? <div style={{ padding: '10px 7px', fontSize: 12.5, color: '#8a94a3' }}>暂无登录记录</div> : data.daily.map((d) => (
              <div key={d.date} style={row('46px minmax(0, 1fr) 78px')}>
                <span style={{ color: '#8a94a3' }}>{String(d.date).slice(5)}</span>
                <div style={{ height: 12, borderRadius: 6, background: '#eef1f5', overflow: 'hidden', display: 'flex' }}>
                  <div style={{ width: `${(d.success / maxDaily) * 100}%`, background: '#8fbf7f' }} />
                  <div style={{ width: `${(d.fail / maxDaily) * 100}%`, background: '#e49a92' }} />
                </div>
                <span style={{ color: '#5b6673', textAlign: 'right' }}>成 {d.success} / 败 {d.fail}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={card('#d97757')}>
          {title('近 7 天失败原因', '按失败原因统计次数；账号不存在 / 密码错误偏多时，优先排查撞库或连续输错。', '#d97757')}
          <div style={listBox}>
            <div style={head('110px minmax(0, 1fr) 42px')}>
              <span>失败原因</span><span>分布</span><span style={{ textAlign: 'right' }}>次数</span>
            </div>
            {data.reasons.length === 0 ? <div style={{ padding: '10px 7px', fontSize: 12.5, color: '#8a94a3' }}>近 7 天没有失败记录</div> : data.reasons.map((r) => (
              <div key={r.reason} style={row('110px minmax(0, 1fr) 42px')}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.reason}>{REASON_LABEL[r.reason] ?? r.reason}</span>
                <div style={{ height: 10, background: '#f3f5f8', borderRadius: 5, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${(r.n / maxReason) * 100}%`, background: '#e49a92' }} />
                </div>
                <b style={{ color: '#a1262b', textAlign: 'right' }}>{r.n}</b>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
        <div style={card('#d9a441')}>
          {title('失败次数 Top 账号（7 天）', '7 天内失败最多的账号；优先确认是否本人连续输错或被撞库。', '#d9a441')}
          <div style={listBox}>
            <div style={head('minmax(0, 1fr) 68px')}><span>账号</span><span style={{ textAlign: 'right' }}>失败次数</span></div>
            {data.topFailUsers.length === 0 ? <div style={{ padding: '10px 7px', fontSize: 12.5, color: '#8a94a3' }}>暂无</div> : data.topFailUsers.map((x) => (
              <div key={x.username} style={row('minmax(0, 1fr) 68px')}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.username}</span>
                <b style={{ color: '#a1262b', textAlign: 'right' }}>{x.n} 次</b>
              </div>
            ))}
          </div>
        </div>
        <div style={card('#c25b5b')}>
          {title('失败次数 Top IP（7 天）', '7 天内失败最多的 IP；可能是异常来源、共享出口或代理。', '#c25b5b')}
          <div style={listBox}>
            <div style={head('minmax(0, 1fr) 68px')}><span>IP</span><span style={{ textAlign: 'right' }}>失败次数</span></div>
            {data.topFailIps.length === 0 ? <div style={{ padding: '10px 7px', fontSize: 12.5, color: '#8a94a3' }}>暂无</div> : data.topFailIps.map((x) => (
              <div key={x.ip} style={row('minmax(0, 1fr) 68px')}>
                <span style={{ wordBreak: 'break-all' }}>{x.ip}</span>
                <b style={{ color: '#a1262b', textAlign: 'right' }}>{x.n} 次</b>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
        <div style={card('#8e6cc7')}>
          {title('同 IP 登录多个账号（7 天）', '同一个 IP 登录多个账号；可能是共用网络，也可能是批量尝试。', '#8e6cc7')}
          <div style={listBox}>
            <div style={head('minmax(0, 1fr) 56px 70px')}>
              <span>IP</span><span style={{ textAlign: 'right' }}>账号数</span><span style={{ textAlign: 'right' }}>尝试次数</span>
            </div>
            {data.multiAccountIps.length === 0 ? <div style={{ padding: '10px 7px', fontSize: 12.5, color: '#8a94a3' }}>暂无</div> : data.multiAccountIps.map((x) => (
              <div key={x.ip} style={{ borderBottom: '1px solid #e1e7ef' }}>
                <div style={row('minmax(0, 1fr) 56px 70px')}>
                  <span style={{ wordBreak: 'break-all' }}>{x.ip}</span>
                  <b style={{ color: '#9a5b00', textAlign: 'right' }}>{x.users}</b>
                  <span style={{ textAlign: 'right' }}>{x.attempts}</span>
                </div>
                <div style={{ padding: '0 7px 5px', color: '#8a94a3', fontSize: 11.5, wordBreak: 'break-all' }}>涉及账号：{x.usernames}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={card('#3f9e8f')}>
          {title('失败后成功（7 天，30 分钟内）', '同账号 + 同 IP 先失败、后 30 分钟内成功；需要确认是否本人重试。', '#3f9e8f')}
          <div style={listBox}>
            <div style={head('90px minmax(0, 1fr) 78px')}>
              <span>账号</span><span>IP / 时间</span><span style={{ textAlign: 'right' }}>间隔</span>
            </div>
            {data.failThenSuccess.length === 0 ? <div style={{ padding: '10px 7px', fontSize: 12.5, color: '#8a94a3' }}>暂无</div> : data.failThenSuccess.map((x, i) => (
              <div key={`${x.username}-${x.success_at}-${i}`} style={row('90px minmax(0, 1fr) 78px')}>
                <span>{x.username}</span>
                <span title={`${x.ip} · 失败 ${fmtTime(x.failed_at)} → 成功 ${fmtTime(x.success_at)}`} style={{ color: '#6b7788', fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {x.ip} · {fmtTime(x.failed_at)} → {fmtTime(x.success_at)}
                </span>
                <b style={{ color: '#9a5b00', textAlign: 'right' }}>{x.minutes} 分钟</b>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={card('#b56a2d')}>
        {title('风险账号', '综合锁定、禁用、待改密、连续失败、密码年龄、长期未登录；点击右侧「查看详情」打开账号详情。', '#b56a2d')}
        {data.riskyAccounts.length === 0 ? empty('未发现需要关注的风险账号') : (
          <div style={{ overflow: 'auto', flex: 1, border: '1px solid #cfd8e3', borderTop: '1px solid #757474', borderBottom: '1px solid #757474', borderRadius: 8 }}>
            <Table size="small" sx={{
              ...tableSx, minWidth: 840,
              '& th': { ...tableSx['& th'], fontSize: 11, padding: '5px 7px' },
              '& td': { ...tableSx['& th, & td'], fontSize: 12, padding: '5px 7px' },
              '& .k-chip': { fontSize: '12px !important' },
            }}>
              <TableHead><TableRow>
                <TableCell>账号</TableCell><TableCell width="8%">风险</TableCell><TableCell>原因</TableCell><TableCell width="16%">最近登录</TableCell><TableCell width="10%">连续失败</TableCell><TableCell width={90} align="center">操作</TableCell>
              </TableRow></TableHead>
              <TableBody>
                {data.riskyAccounts.map((a) => {
                  const s = a.level === 'error' ? { bg: '#fde0e0', fg: '#a1262b', t: '高' } : { bg: '#fdf0cf', fg: '#9a6a00', t: '关注' };
                  return (
                    <TableRow key={a.id} hover title="查看账号详情" sx={{ cursor: 'pointer' }} onClick={() => onOpenAccount(a.id)}>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{a.username}<span style={{ color: '#8a94a3', fontSize: 11 }}>{a.nickname ? ` / ${a.nickname}` : ''}</span></TableCell>
                      <TableCell><Chip text={s.t} bg={s.bg} fg={s.fg} /></TableCell>
                      <TableCell sx={{ fontSize: 12 }}>{a.reasons.join('、')}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(a.last_login_at)}</TableCell>
                      <TableCell>{a.login_fail_count}</TableCell>
                      <TableCell align="center">
                        <Button size="small" variant="text" sx={{ minWidth: 0, px: 0.75, fontSize: 12 }} onClick={(e) => { e.stopPropagation(); onOpenAccount(a.id); }}>查看详情</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  KICK_SESSION: '强制下线',
  UNLOCK: '解锁账号',
  RESET_FAIL: '清零失败次数',
  CLEANUP: '清理历史数据',
  MENU_SCOPE: '调整系统菜单',
  MENU_MOVE: '调整菜单结构',
  MENU_RENAME: '修改菜单名称',
  MENU_SORT: '调整菜单顺序',
  SESSION_TTL: '修改会话有效期',
  SYSTEM_GRANT: '系统权限授权',
  PRED_CREATE: '新增预测',
  PRED_UPDATE: '编辑预测',
  PRED_DELETE: '删除预测',
  PRED_IMPORT: '导入预测',
  DRAW_SYNC: '同步开奖',
  DRAW_IMPORT: '手工导入开奖',
  RULES_SAVE: '保存阈值设置',
  USER_CREATE: '新建用户',
  USER_UPDATE: '编辑用户',
  USER_DELETE: '删除用户',
  USER_RESTORE: '恢复用户',
  PERM_SAVE: '保存业务权限',
  PLAT_UPDATE: '编辑平台',
  PLAT_RECALC: '重算平台历史连势',
  PLAT_RECALC_HIT: '重算历史命中',
  PLAT_DATA_CLEAN: '清洗预测数据',
  SELFCHECK_RUN: '执行系统自检',
  SELFCHECK_CLEAN: '清理自检记录',
  PRED_RECALC: '手动更新预测结果',
  PRED_FILL_DEFAULT: '补录预测默认值',
  EXPORT_HTML: '导出HTML',
  EXPORT_IMAGE: '导出长图',
  EXPORT_CSV: '导出CSV',
  AUTOFETCH_FETCH: '采集拉取',
  AUTOFETCH_SAVE: '采集保存',
  AUTOFETCH_FLUSH: '采集结算落库',
  AUTOFETCH_PENDING_CLEAR: '清空采集挂起区',
};

const MODULE_LABEL: Record<string, string> = {
  prediction: '预测数据',
  draw: '开奖同步',
  user: '用户管理',
  permission: '权限配置',
  platform: '平台信息',
  'login-check': '登录检查',
  system: '系统设置',
  export: '数据导出',
  autofetch: '自动采集',
};

function AuditTable({ resp, rows, page, pageSize, onChange, loading, error,
  module, setModule, action, setAction, q, setQ, hours, setHours }: {
  resp: ListResp | null; rows: AuditRow[]; page: number; pageSize: number;
  onChange: (p: number, s: number) => void; loading: boolean; error?: string | null;
  module: string; setModule: (v: string) => void; action: string; setAction: (v: string) => void;
  q: string; setQ: (v: string) => void; hours: number; setHours: (v: number) => void;
}) {
  if (error) return <Alert severity="error">{error}</Alert>;
  const reset = () => { setModule(''); setAction(''); setQ(''); setHours(0); };
  const selSx = { height: 30, fontSize: 12, minWidth: 120 };
  return (
    <div>
      <div className="ins-toolbar" style={{ marginBottom: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="ins-select" style={selSx} value={module} onChange={(e) => setModule(e.target.value)}>
          <option value="">全部模块</option>
          {Object.entries(MODULE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="ins-select" style={selSx} value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">全部动作</option>
          {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="ins-select" style={selSx} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
          <option value={0}>全部时间</option>
          <option value={1}>近 1 小时</option>
          <option value={24}>近 24 小时</option>
          <option value={168}>近 7 天</option>
          <option value={720}>近 30 天</option>
        </select>
        <input className="ins-select" style={{ ...selSx, minWidth: 180 }} placeholder="搜索操作人 / 对象 / 详情" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="ins-toggle" onClick={reset}>重置</button>
      </div>
      {loading && <div style={{ fontSize: 12, color: '#8a94a3', marginBottom: 6 }}>加载中…</div>}
      <div style={{ overflow: 'auto', maxHeight: 'clamp(320px, calc(100vh - 380px), 640px)', border: '1px solid #cfd8e3', borderTop: '1px solid #757474', borderBottom: '1px solid #757474', borderRadius: 10 }}>
        <Table size="small" stickyHeader sx={{ ...tableSx, minWidth: 980 }}>
          <TableHead><TableRow>
            <TableCell width="15%">时间</TableCell><TableCell width="10%">操作人</TableCell>
            <TableCell width="9%">模块</TableCell><TableCell width="11%">动作</TableCell>
            <TableCell width="11%">目标账号</TableCell><TableCell>详情</TableCell><TableCell width="12%">操作 IP</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(r.created_at)}</TableCell>
                <TableCell>{r.operator_username || '—'}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.module ? (MODULE_LABEL[r.module] ?? r.module) : '—'}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{ACTION_LABEL[r.action] ?? r.action}</TableCell>
                <TableCell>{r.target_username || '—'}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{r.detail ? <Tooltip title={r.detail}><span className="audit-detail">{r.detail}</span></Tooltip> : '—'}</TableCell>
                <TableCell sx={{ wordBreak: 'break-all' }}>{r.ip || '—'}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={7} align="center" sx={{ color: '#8a94a3', py: 3 }}>暂无操作记录</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      <TablePager total={resp?.total ?? 0} page={page} pageSize={pageSize} onChange={onChange} />
    </div>
  );
}

function RowDetailDialog({ detail, onClose }: { detail: { title: string; rows: [string, React.ReactNode][] } | null; onClose: () => void }) {
  return (
    <Dialog open={!!detail} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>{detail?.title ?? ''}</DialogTitle>
      <DialogContent dividers>
        {detail?.rows.map(([label, value]) => <DetailRow key={label} label={label} value={value} />)}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>关闭</Button></DialogActions>
    </Dialog>
  );
}

function AccountDetailDialog({ uid, canManage, onChanged, onClose }: {
  uid: number | null; canManage: boolean; onChanged: (msg: string) => void; onClose: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [actionErr, setActionErr] = useState('');
  const [confirmAction, setConfirmAction] = useState<'unlock' | 'resetFail' | null>(null);

  useEffect(() => {
    if (uid == null) { setData(null); setErr(''); return; }
    let alive = true;
    setLoading(true); setErr('');
    fetch(`/api/config/login-check/account/${uid}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
        if (alive) setData(d);
      })
      .catch((e) => { if (alive) setErr(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [uid]);

  const a = data?.account;
  const chk = a ? accountCheck(a) : null;
  const ls = chk ? LEVEL_STYLE[chk.level] : LEVEL_STYLE.ok;
  const pwdAge = a ? daysSince(a.password_changed_at) : null;

  const doAction = async () => {
    if (uid == null || !confirmAction) return;
    setActing(true); setActionErr('');
    try {
      const r = await fetch(`/api/config/login-check/accounts/${uid}/action`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: confirmAction }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || '操作失败');
      setConfirmAction(null);
      onChanged(confirmAction === 'unlock' ? '账号已解锁，连续失败次数已清零' : '连续失败次数已清零');
      onClose();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : String(e));
      setConfirmAction(null);
    } finally {
      setActing(false);
    }
  };

  return (
    <>
    <Dialog open={uid !== null} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>账号检查详情</DialogTitle>
      <DialogContent dividers>
        {loading ? <div style={{ padding: 20, textAlign: 'center' }}><CircularProgress size={24} /></div>
          : err ? <Alert severity="error">{err}</Alert>
            : a ? (
              <div style={{ display: 'grid', gap: 14 }}>
                <Alert severity={chk!.level === 'ok' ? 'success' : chk!.level === 'warn' ? 'warning' : 'error'}>
                  {chk!.label}：{chk!.detail}
                </Alert>
                <div className="lc-detail-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 24px' }}>
                  <DetailRow label="登录名" value={a.username} />
                  <DetailRow label="昵称" value={a.nickname || '—'} />
                  <DetailRow label="角色" value={ROLE_LABEL[a.role] ?? a.role} />
                  <DetailRow label="状态" value={STATUS_LABEL[a.status] ?? a.status} />
                  <DetailRow label="密码" value={a.has_password ? '已设置' : '未设置'} />
                  <DetailRow label="密码年龄" value={pwdAge == null ? '—' : `${pwdAge} 天`} />
                  <DetailRow label="必须改密" value={a.must_change_pwd ? '是' : '否'} />
                  <DetailRow label="连续失败" value={a.login_fail_count} />
                  <DetailRow label="锁定至" value={a.is_locked ? fmtTime(a.locked_until) : '—'} />
                  <DetailRow label="最近登录" value={fmtTime(a.last_login_at)} />
                  <DetailRow label="最近 IP" value={a.last_login_ip || '—'} />
                  <DetailRow label="活跃会话" value={a.active_sessions} />
                  <DetailRow label="创建时间" value={fmtTime(a.created_at)} />
                  <DetailRow label="备注" value={a.remark || '—'} />
                </div>

                <div>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#2f3a4a', mb: 0.75 }}>最近登录</Typography>
                  <Table size="small" sx={tableSx}>
                    <TableHead><TableRow><TableCell>时间</TableCell><TableCell>结果</TableCell><TableCell>原因</TableCell><TableCell>设备</TableCell><TableCell>IP</TableCell></TableRow></TableHead>
                    <TableBody>
                      {(data.logs ?? []).map((r: LogRow) => (
                        <TableRow key={r.id}>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(r.created_at)}</TableCell>
                          <TableCell><Chip text={RESULT_LABEL[r.result] ?? r.result} {...(RESULT_STYLE[r.result] ?? RESULT_STYLE.FAIL)} /></TableCell>
                          <TableCell>{r.reason ? (REASON_LABEL[r.reason] ?? r.reason) : '—'}</TableCell>
                          <TableCell>{r.device_type ? (DEVICE_LABEL[r.device_type] ?? r.device_type) : '未知'}</TableCell>
                          <TableCell sx={{ wordBreak: 'break-all' }}>{r.ip || '—'}</TableCell>
                        </TableRow>
                      ))}
                      {(data.logs ?? []).length === 0 && <TableRow><TableCell colSpan={5} align="center" sx={{ color: '#8a94a3' }}>暂无登录记录</TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </div>

                <div>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#2f3a4a', mb: 0.75 }}>最近会话</Typography>
                  <Table size="small" sx={tableSx}>
                    <TableHead><TableRow><TableCell>设备</TableCell><TableCell>IP</TableCell><TableCell>登录时间</TableCell><TableCell>最近活跃</TableCell><TableCell>状态</TableCell></TableRow></TableHead>
                    <TableBody>
                      {(data.sessions ?? []).map((s: SessionRow) => (
                        <TableRow key={s.id}>
                          <TableCell>{DEVICE_LABEL[s.device_type] ?? s.device_type}</TableCell>
                          <TableCell sx={{ wordBreak: 'break-all' }}>{s.ip || '—'}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(s.created_at)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtTime(s.last_seen_at)}</TableCell>
                          <TableCell><Chip text={SESSION_STATE_LABEL[s.state] ?? s.state} {...(STATE_STYLE[s.state] ?? STATE_STYLE.revoked)} /></TableCell>
                        </TableRow>
                      ))}
                      {(data.sessions ?? []).length === 0 && <TableRow><TableCell colSpan={5} align="center" sx={{ color: '#8a94a3' }}>暂无会话记录</TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : null}
        {actionErr && <Alert severity="error" sx={{ mt: 1.5 }}>{actionErr}</Alert>}
      </DialogContent>
      <DialogActions>
        {canManage && a && (a.is_locked || a.status === 3) && (
          <Button color="warning" onClick={() => setConfirmAction('unlock')}>解锁账号</Button>
        )}
        {canManage && a && a.login_fail_count > 0 && (
          <Button onClick={() => setConfirmAction('resetFail')}>清零失败次数</Button>
        )}
        <Button onClick={onClose}>关闭</Button>
      </DialogActions>
    </Dialog>

    <Dialog open={!!confirmAction} onClose={() => !acting && setConfirmAction(null)} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>确认操作</DialogTitle>
      <DialogContent>
        <div style={{ fontSize: 13.5, lineHeight: 1.8, color: '#3b4656' }}>
          {confirmAction === 'unlock'
            ? '将账号状态恢复为正常，并清零连续失败次数和锁定时间。是否继续？'
            : '只清零连续失败次数，不改变账号锁定状态。是否继续？'}
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setConfirmAction(null)} disabled={acting}>取消</Button>
        <Button variant="contained" color="warning" onClick={doAction} disabled={acting}>{acting ? '处理中…' : '确认'}</Button>
      </DialogActions>
    </Dialog>
    </>
  );
}

function HelpSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#2f3a4a', mb: 0.5 }}>{title}</Typography>
      <div style={{ fontSize: 12.5, color: '#4a5563', lineHeight: 1.85 }}>{children}</div>
    </div>
  );
}

function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: 600, color: '#2f3a4a' }}>登录检查 · 使用说明</DialogTitle>
      <DialogContent dividers>
        <div style={{ display: 'grid', gap: 14 }}>
          <HelpSection title="一、这个页面分析什么">
            <div>· 安全概览：近 7 天成功/失败趋势、失败原因、失败 Top 账号/IP、同 IP 多账号、失败后成功、风险账号。</div>
            <div>· 账号状态：账号当前能否登录，以及不能登录的原因（禁用、待激活、未设密码、锁定、需改密）。</div>
            <div>· 登录日志：每次登录尝试的结果、失败原因、设备、IP、耗时和 User-Agent。</div>
            <div>· 在线会话：未撤销且未过期的会话，以及活跃、空闲、即将过期、过期和历史状态。</div>
            <div>· 操作审计：管理员执行清空、强制下线、解锁、清零失败次数等动作的记录。</div>
            <div>· 异常信号：高频失败、同设备多会话、空闲会话、过期未撤销、旧日志设备缺失等。</div>
            <div>· 会话有效期：右上角「会话 N 天」可调整绝对有效期（1-30 天），仅影响新登录；空闲有效期固定 2 小时。</div>
          </HelpSection>

          <HelpSection title="二、怎么看">
            <div>1. 先看「安全概览」的趋势、失败原因和风险账号，再点行查看账号详情。</div>
            <div>2. 顶部「异常提示」chip 可直接跳到对应 Tab/记录。</div>
            <div>3. 「账号状态」看登录检查结论；点行查看最近登录、密码年龄和会话。</div>
            <div>4. 「登录日志」按账号、结果、原因、设备、IP、时间范围定位问题；可导出 CSV。</div>
            <div>5. 「在线会话」确认是否在线、是否被顶下线；管理员可强制下线。</div>
            <div>6. 「操作审计」查看管理动作记录。</div>
          </HelpSection>

          <HelpSection title="三、有什么作用">
            <div>· 排查用户「登录不了 / 被踢下线 / 登录异常」。</div>
            <div>· 发现撞库、暴力尝试、异常 IP 或异常设备。</div>
            <div>· 确认当前会话状态，辅助安全运维和故障定位。</div>
          </HelpSection>

          <HelpSection title="四、关键口径">
            <div>· 在线会话 = 未撤销且未过期。</div>
            <div>· 活跃 = 在线且最近 2 小时有活动；空闲 = 在线但超过 2 小时未活动。</div>
            <div>· 即将过期 = 24 小时内到期；已过期 = 到期但未撤销。</div>
            <div>· 锁定 = status=3，或 locked_until 晚于当前时间。</div>
            <div>· 登录结论顺序：已删除 &gt; 已禁用 &gt; 待激活 &gt; 未设密码 &gt; 锁定 &gt; 需改密 &gt; 正常。</div>
          </HelpSection>

          <HelpSection title="五、登录与会话规则（当前系统）">
            <div>· 连续输错密码 5 次锁定 15 分钟；单 IP 每分钟最多 10 次登录尝试。</div>
            <div>· 会话绝对有效期 7 天，空闲超过 2 小时失效。</div>
            <div>· 同一账号同一设备类型（电脑/手机）只保留一个会话，新登录会踢掉旧会话（KICKED）。</div>
            <div>· 退出登录（LOGOUT）、修改密码（PASSWORD_CHANGED）会撤销对应会话。</div>
            <div>· 管理员手动撤销会话会记为 ADMIN。</div>
          </HelpSection>

          <HelpSection title="六、异常阈值">
            <div>· 同一账号 24 小时内失败 ≥ 5 次。</div>
            <div>· 同一 IP 1 小时内失败 ≥ 10 次。</div>
            <div>· 同一账号 + 同一设备存在多个在线会话。</div>
            <div>· 在线但超过 2 小时未活动；已过期但未撤销。</div>
            <div>· 旧日志 device_type 为空（显示为「未知」）。</div>
          </HelpSection>

          <HelpSection title="七、推荐排查流程">
            <div>· 登录不了：账号状态看结论 → 登录日志看失败原因 → 需要时到「用户管理」处理。</div>
            <div>· 被踢下线：在线/历史会话看 KICKED 记录 → 登录日志看同设备新登录。</div>
            <div>· 疑似撞库：看高频失败账号/IP → 关注连续失败后成功、异常 IP。</div>
          </HelpSection>

          <HelpSection title="八、注意事项">
            <div>· 管理员可强制下线在线会话、解锁账号、清零失败次数；均需二次确认，并写入「操作审计」。也可清空 90 天前会话/日志（不可恢复）。</div>
            <div>· IP 显示完整地址；本机 ::1 / ::ffff:127.0.0.1 统一显示为 127.0.0.1；编码异常的登录名统一显示为「编码异常账号」。</div>
            <div>· 时间以数据库服务器时间为准；可开启自动刷新 15/30/60 秒。</div>
            <div>· 权限：超级管理员默认可见；管理员/普通用户需在「权限配置」勾选 config.loginCheck。</div>
            <div>· 当前没有自动清理策略；管理员可在右上角手动清空 90 天前数据，清空后不可恢复。</div>
          </HelpSection>
        </div>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>知道了</Button></DialogActions>
    </Dialog>
  );
}
