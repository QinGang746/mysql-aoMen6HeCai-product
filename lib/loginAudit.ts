// 登录检查页共用的文案、状态判断与小工具（前端和服务端都可引用）
export const ROLE_LABEL: Record<string, string> = {
  super_admin: '超级管理员',
  admin: '管理员',
  user: '普通用户',
};

export const STATUS_LABEL: Record<number, string> = {
  0: '禁用',
  1: '正常',
  2: '待激活',
  3: '锁定',
};

export const RESULT_LABEL: Record<string, string> = {
  SUCCESS: '成功',
  FAIL: '失败',
};

export const REASON_LABEL: Record<string, string> = {
  NO_USER: '账号不存在',
  BAD_PASSWORD: '密码错误',
  DISABLED: '账号禁用',
  LOCKED: '账号锁定',
  RATE_LIMITED: '尝试过频',
  NO_PASSWORD: '未设置密码',
  ERROR: '系统异常',
};

export const DEVICE_LABEL: Record<string, string> = {
  desktop: '电脑',
  mobile: '手机',
};

export const REVOKE_LABEL: Record<string, string> = {
  LOGOUT: '退出登录',
  KICKED: '被顶下线',
  EXPIRED: '会话过期',
  PASSWORD_CHANGED: '修改密码',
  ADMIN: '管理员操作',
};

export const SESSION_STATE_LABEL: Record<string, string> = {
  active: '活跃',
  idle: '空闲',
  expiring: '即将过期',
  expired: '已过期',
  revoked: '已撤销',
};

export type CheckLevel = 'ok' | 'warn' | 'error';
export type AccountCheck = { level: CheckLevel; canLogin: boolean; label: string; detail: string };

type AccountLike = {
  deleted_at?: string | null;
  status: number;
  has_password?: number | boolean | null;
  is_locked?: number | boolean | null;
  locked_until?: string | null;
  must_change_pwd?: number | boolean | null;
};

// 账号当前能否登录：按 删除 > 禁用 > 待激活 > 未设密码 > 锁定 > 需改密 的顺序判断
export function accountCheck(a: AccountLike): AccountCheck {
  const hasPwd = Number(a.has_password ?? 1) === 1;
  const locked = Number(a.is_locked ?? 0) === 1 || Number(a.status) === 3;
  const mustChange = Number(a.must_change_pwd ?? 0) === 1;
  const lockedText = a.locked_until ? `至 ${String(a.locked_until).slice(0, 16)}` : '';

  if (a.deleted_at) return { level: 'error', canLogin: false, label: '不可登录', detail: '账号已删除' };
  if (Number(a.status) === 0) return { level: 'error', canLogin: false, label: '不可登录', detail: '账号已禁用' };
  if (Number(a.status) === 2) return { level: 'error', canLogin: false, label: '不可登录', detail: '账号待激活' };
  if (!hasPwd) return { level: 'error', canLogin: false, label: '不可登录', detail: '账号未设置密码' };
  if (locked) return { level: 'error', canLogin: false, label: '不可登录', detail: `账号锁定中${lockedText}` };
  if (mustChange) return { level: 'warn', canLogin: true, label: '可登录（需改密）', detail: '登录后需要修改密码' };
  return { level: 'ok', canLogin: true, label: '可登录', detail: '账号状态正常' };
}

export const fmtTime = (s: string | null | undefined) => (s ? String(s).slice(0, 16) : '—');

// 统一 IP 展示：::1 / IPv4-mapped IPv6 转成可读地址，真实 IPv6 原样返回
export function normalizeIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const s = String(ip).trim();
  if (!s) return null;
  if (s === '::1') return '127.0.0.1';
  const mapped = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) return mapped[1];
  return s;
}

// 历史异常输入可能带替换字符/控制字符，统一显示为可理解文案
export function safeUsername(name: string | null | undefined): string {
  if (!name) return '';
  const s = String(name);
  if (/[�\u0000-\u001F]/.test(s) || /^\?+$/.test(s)) return '编码异常账号';
  return s;
}
