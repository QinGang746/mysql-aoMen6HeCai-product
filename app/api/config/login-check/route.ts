import { query } from '@/lib/db';
import { intParam, json, errorJson } from '@/lib/util';
import { requireApiAuth, requireApiAuthAll } from '@/lib/auth/guard';
import { getSessionTtlDays } from '@/lib/auth/session';
import { isDate } from '@/lib/dates';
import { RESULT_LABEL, REASON_LABEL, DEVICE_LABEL, normalizeIp, safeUsername } from '@/lib/loginAudit';

export const runtime = 'nodejs';

const num = (v: any) => Number(v ?? 0);
const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const RESULTS = new Set(['SUCCESS', 'FAIL']);
const REASONS = new Set(['NO_USER', 'BAD_PASSWORD', 'DISABLED', 'LOCKED', 'RATE_LIMITED', 'NO_PASSWORD', 'ERROR']);
const ROLES = new Set(['super_admin', 'admin', 'user']);
const DEVICES = new Set(['desktop', 'mobile']);
const TAB_CODE: Record<string, string> = {
  risk: 'overview',
  accounts: 'accounts',
  logs: 'logs',
  sessions: 'sessions',
  audit: 'audit',
};

// 登录检查：summary / risk / accounts / logs / sessions / audit
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const tab = sp.get('tab') ?? 'summary';
    const feature = TAB_CODE[tab];
    const auth = feature
      ? await requireApiAuthAll(['config.loginCheck', `config.loginCheck.${feature}`])
      : await requireApiAuth(['config.loginCheck']);
    if (!auth.ok) return auth.res;

    const page = intParam(sp.get('page'), 1, 1, 1_000_000);
    const pageSize = intParam(sp.get('pageSize'), 20, 1, 100);
    const offset = (page - 1) * pageSize;

    if (tab === 'summary') return json(await summary());
    if (tab === 'risk') return json(await riskOverview());
    if (tab === 'audit') {
      // 筛选：模块 module / 操作类型 action / 关键词 q（操作人/对象/详情）/ 时间范围 hours
      const where: string[] = [];
      const args: any[] = [];
      const fModule = sp.get('module');
      const fAction = sp.get('action');
      const fQ = (sp.get('q') ?? '').trim();
      const hours = intParam(sp.get('hours'), 0, 0, 24 * 365);
      if (fModule) { where.push('module = ?'); args.push(fModule); }
      if (fAction) { where.push('action = ?'); args.push(fAction); }
      if (fQ) { where.push('(operator_username LIKE ? OR target_username LIKE ? OR detail LIKE ?)'); args.push(`%${fQ}%`, `%${fQ}%`, `%${fQ}%`); }
      if (hours > 0) { where.push('created_at >= DATE_SUB(NOW(), INTERVAL ? HOUR)'); args.push(hours); }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const [{ total }] = await query(`SELECT COUNT(*) total FROM conf_user_action_log ${whereSql}`, args);
      const rows = await query(
        `SELECT id, operator_username, target_username, action, module, detail, ip, created_at
           FROM conf_user_action_log ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
        [...args, pageSize, offset],
      );
      return json({
        tab, page, pageSize, total: num(total),
        rows: rows.map((r: any) => ({
          ...r,
          operator_username: safeUsername(r.operator_username),
          target_username: r.target_username ? safeUsername(r.target_username) : null,
          ip: normalizeIp(r.ip),
        })),
      });
    }

    if (tab === 'accounts') {
      const where = ['a.deleted_at IS NULL'];
      const params: any[] = [];
      const keyword = str(sp.get('keyword'), 50);
      if (keyword) {
        where.push('(a.username LIKE ? OR a.nickname LIKE ?)');
        params.push(`%${keyword}%`, `%${keyword}%`);
      }
      const role = str(sp.get('role'), 20);
      if (ROLES.has(role)) { where.push('a.role = ?'); params.push(role); }
      const status = str(sp.get('status'), 2);
      if (/^[0-3]$/.test(status)) { where.push('a.status = ?'); params.push(Number(status)); }

      const w = where.join(' AND ');
      const [{ total }] = await query(`SELECT COUNT(*) total FROM conf_user_account a WHERE ${w}`, params);
      const rows = await query(
        `SELECT a.id, a.username, a.nickname, a.role, a.status, a.is_builtin, a.must_change_pwd,
                (a.password_hash IS NOT NULL) AS has_password,
                a.last_login_at, a.last_login_ip, a.login_fail_count, a.locked_until,
                a.password_changed_at,
                (a.locked_until IS NOT NULL AND a.locked_until > NOW()) AS is_locked,
                a.remark, a.created_at,
                (SELECT COUNT(*) FROM conf_user_session s
                  WHERE s.user_id = a.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions
           FROM conf_user_account a
          WHERE ${w}
          ORDER BY FIELD(a.role, 'super_admin', 'admin', 'user'), a.id
          LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      return json({
        tab, page, pageSize, total: num(total),
        rows: rows.map((r: any) => ({
          ...r,
          last_login_ip: normalizeIp(r.last_login_ip),
          has_password: num(r.has_password),
          is_locked: num(r.is_locked),
          active_sessions: num(r.active_sessions),
        })),
      });
    }

    if (tab === 'logs') {
      const where = ['1=1'];
      const params: any[] = [];
      const username = str(sp.get('username'), 50);
      if (username) { where.push('username LIKE ?'); params.push(`%${username}%`); }
      const result = str(sp.get('result'), 16);
      if (RESULTS.has(result)) { where.push('result = ?'); params.push(result); }
      const reason = str(sp.get('reason'), 32);
      if (REASONS.has(reason)) { where.push('reason = ?'); params.push(reason); }
      const device = str(sp.get('device'), 16);
      if (device === 'unknown') where.push("(device_type IS NULL OR device_type = '')");
      else if (DEVICES.has(device)) { where.push('device_type = ?'); params.push(device); }
      const ip = str(sp.get('ip'), 45);
      if (ip) { where.push('ip LIKE ?'); params.push(`%${ip}%`); }
      const from = str(sp.get('from'), 10);
      if (isDate(from)) { where.push('created_at >= ?'); params.push(from); }
      const to = str(sp.get('to'), 10);
      if (isDate(to)) { where.push('created_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(to); }
      const range = str(sp.get('range'), 8);
      if (range === '1h') where.push('created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)');
      else if (range === '24h') where.push('created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)');
      else if (range === '7d') where.push('created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)');
      else if (range === '30d') where.push('created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)');

      const w = where.join(' AND ');
      if (str(sp.get('format'), 8) === 'csv') {
        const csvRows = await query(
          `SELECT id, username, ip, device_type, result, reason, duration_ms, session_id, user_agent, created_at
             FROM conf_user_login_log WHERE ${w} ORDER BY id DESC LIMIT 10000`,
          params,
        );
        return csvResponse(csvRows);
      }
      const [{ total }] = await query(`SELECT COUNT(*) total FROM conf_user_login_log WHERE ${w}`, params);
      const rows = await query(
        `SELECT id, user_id, username, ip, device_type, result, reason, session_id,
                duration_ms, user_agent, created_at
           FROM conf_user_login_log
          WHERE ${w}
          ORDER BY id DESC
          LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      return json({
        tab, page, pageSize, total: num(total),
        rows: rows.map((r: any) => ({ ...r, username: safeUsername(r.username), ip: normalizeIp(r.ip) })),
      });
    }

    if (tab === 'sessions') {
      const where = ['1=1'];
      const params: any[] = [];
      const state = str(sp.get('state'), 10) || 'active';
      if (state === 'history') where.push('(s.revoked_at IS NOT NULL OR s.expires_at <= NOW())');
      else where.push('(s.revoked_at IS NULL AND s.expires_at > NOW())');
      const username = str(sp.get('username'), 50);
      if (username) { where.push('(u.username LIKE ? OR u.nickname LIKE ?)'); params.push(`%${username}%`, `%${username}%`); }
      const device = str(sp.get('device'), 16);
      if (DEVICES.has(device)) { where.push('s.device_type = ?'); params.push(device); }

      const w = where.join(' AND ');
      const [{ total }] = await query(
        `SELECT COUNT(*) total FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id WHERE ${w}`,
        params,
      );
      const rows = await query(
        `SELECT s.id, s.user_id, u.username, u.nickname, u.role, s.device_type, s.ip,
                s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, s.revoke_reason,
                CASE
                  WHEN s.revoked_at IS NOT NULL THEN 'revoked'
                  WHEN s.expires_at <= NOW() THEN 'expired'
                  WHEN s.expires_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR) THEN 'expiring'
                  WHEN s.last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR) THEN 'active'
                  ELSE 'idle'
                END AS state
           FROM conf_user_session s
           JOIN conf_user_account u ON u.id = s.user_id
          WHERE ${w}
          ORDER BY s.id DESC
          LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      return json({
        tab, page, pageSize, total: num(total),
        rows: rows.map((r: any) => ({ ...r, username: safeUsername(r.username), ip: normalizeIp(r.ip) })),
      });
    }

    return json({ error: '未知的 tab' }, 400);
  } catch (e) {
    return errorJson(e);
  }
}

async function summary() {
  const [
    today, last7d, last24h, sessions, accounts,
    multiSessions, highFailUsers, highFailIps, lockedAccounts, deviceUnknown,
  ] = await Promise.all([
    query<any>(`SELECT SUM(result='SUCCESS') success, SUM(result='FAIL') fail, COUNT(*) total
                  FROM conf_user_login_log
                 WHERE created_at >= CURDATE() AND created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)`),
    query<any>(`SELECT SUM(result='SUCCESS') success, SUM(result='FAIL') fail, COUNT(*) total
                  FROM conf_user_login_log
                 WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)`),
    query<any>(`SELECT SUM(result='FAIL') fail,
                       COUNT(DISTINCT CASE WHEN result='FAIL' THEN ip END) ips,
                       COUNT(DISTINCT CASE WHEN result='FAIL' THEN username END) users
                  FROM conf_user_login_log
                 WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`),
    query<any>(`SELECT COUNT(*) total,
                       SUM(revoked_at IS NULL AND expires_at > NOW()) online,
                       SUM(revoked_at IS NULL AND expires_at > NOW() AND last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)) active_now,
                       SUM(revoked_at IS NULL AND expires_at > NOW() AND last_seen_at < DATE_SUB(NOW(), INTERVAL 2 HOUR)) idle,
                       SUM(revoked_at IS NULL AND expires_at <= NOW()) expired_unrevoked
                  FROM conf_user_session`),
    query<any>(`SELECT COUNT(*) total,
                       SUM(status=1) normal,
                       SUM(status=0) disabled,
                       SUM(status=2) pending,
                       SUM(status=3 OR (locked_until IS NOT NULL AND locked_until > NOW())) locked,
                       SUM(password_hash IS NULL) no_password,
                       SUM(must_change_pwd=1) must_change
                  FROM conf_user_account
                 WHERE deleted_at IS NULL`),
    query<any>(`SELECT u.username, s.device_type, COUNT(*) n
                  FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id
                 WHERE s.revoked_at IS NULL AND s.expires_at > NOW()
                 GROUP BY s.user_id, s.device_type
                HAVING COUNT(*) > 1
                 ORDER BY n DESC LIMIT 10`),
    query<any>(`SELECT username, COUNT(*) n
                  FROM conf_user_login_log
                 WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
                 GROUP BY username HAVING COUNT(*) >= 5 ORDER BY n DESC LIMIT 10`),
    query<any>(`SELECT ip, COUNT(*) n
                  FROM conf_user_login_log
                 WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)
                   AND ip IS NOT NULL AND ip <> ''
                 GROUP BY ip HAVING COUNT(*) >= 10 ORDER BY n DESC LIMIT 10`),
    query<any>(`SELECT id, username, status, locked_until
                  FROM conf_user_account
                 WHERE deleted_at IS NULL
                   AND (status=3 OR (locked_until IS NOT NULL AND locked_until > NOW()))
                 ORDER BY locked_until DESC LIMIT 10`),
    query<any>(`SELECT COUNT(*) n FROM conf_user_login_log WHERE device_type IS NULL OR device_type = ''`),
  ]);

  const t = today[0] ?? {};
  const w = last7d[0] ?? {};
  const d = last24h[0] ?? {};
  const s = sessions[0] ?? {};
  const a = accounts[0] ?? {};

  return {
    tab: 'summary',
    now: new Date().toISOString(),
    sessionTtlDays: await getSessionTtlDays(),
    today: { success: num(t.success), fail: num(t.fail), total: num(t.total) },
    last7d: { success: num(w.success), fail: num(w.fail), total: num(w.total) },
    last24h: { fail: num(d.fail), ips: num(d.ips), users: num(d.users) },
    sessions: {
      total: num(s.total), online: num(s.online), activeNow: num(s.active_now),
      idle: num(s.idle), expiredUnrevoked: num(s.expired_unrevoked),
    },
    accounts: {
      total: num(a.total), normal: num(a.normal), disabled: num(a.disabled), pending: num(a.pending),
      locked: num(a.locked), noPassword: num(a.no_password), mustChange: num(a.must_change),
    },
    anomalies: {
      multiSessions: multiSessions.map((r: any) => ({ ...r, n: num(r.n) })),
      highFailUsers: mergeUserCounts(highFailUsers).map((r) => ({ username: r.username, n: r.n })),
      highFailIps: mergeIpCounts(highFailIps).map((r) => ({ ip: r.ip, n: r.n })),
      lockedAccounts: lockedAccounts.map((r: any) => ({ ...r, username: safeUsername(r.username) })),
      deviceUnknown: num(deviceUnknown[0]?.n),
    },
  };
}

function mergeUserCounts(rows: any[]) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const name = safeUsername(r.username) || '未知账号';
    m.set(name, (m.get(name) ?? 0) + num(r.n));
  }
  return [...m.entries()].map(([username, n]) => ({ username, n })).sort((a, b) => b.n - a.n).slice(0, 10);
}

function mergeIpCounts(rows: any[]) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const ip = normalizeIp(r.ip) ?? '未知 IP';
    m.set(ip, (m.get(ip) ?? 0) + num(r.n));
  }
  return [...m.entries()].map(([ip, n]) => ({ ip, n })).sort((a, b) => b.n - a.n).slice(0, 10);
}

function csvResponse(rows: any[]) {
  const header = ['时间', '登录名', '结果', '原因', '设备', 'IP', '耗时(ms)', '会话ID', 'User-Agent'];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [header.map(cell).join(',')];
  for (const r of rows) {
    lines.push([
      r.created_at,
      safeUsername(r.username),
      RESULT_LABEL[r.result] ?? r.result,
      r.reason ? (REASON_LABEL[r.reason] ?? r.reason) : '',
      r.device_type ? (DEVICE_LABEL[r.device_type] ?? r.device_type) : '未知',
      normalizeIp(r.ip) ?? '',
      r.duration_ms ?? '',
      r.session_id ?? '',
      r.user_agent ?? '',
    ].map(cell).join(','));
  }
  const filename = `login-logs-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response('﻿' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

const dayMs = 86400000;
const parseDbTime = (s: unknown) => {
  if (!s) return null;
  const t = Date.parse(String(s).replace(' ', 'T'));
  return Number.isFinite(t) ? t : null;
};

async function riskOverview() {
  const [daily, reasons, topFailUsers, topFailIps, multiIps, logs, accountRows] = await Promise.all([
    query<any>(`SELECT DATE(created_at) d,
                       SUM(result='SUCCESS') success, SUM(result='FAIL') fail, COUNT(*) total
                  FROM conf_user_login_log
                 WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
                 GROUP BY DATE(created_at) ORDER BY d`),
    query<any>(`SELECT reason, COUNT(*) n FROM conf_user_login_log
                 WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                 GROUP BY reason ORDER BY n DESC`),
    query<any>(`SELECT username, COUNT(*) n FROM conf_user_login_log
                 WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                 GROUP BY username ORDER BY n DESC, username LIMIT 10`),
    query<any>(`SELECT ip, COUNT(*) n FROM conf_user_login_log
                 WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                   AND ip IS NOT NULL AND ip <> ''
                 GROUP BY ip ORDER BY n DESC, ip LIMIT 10`),
    query<any>(`SELECT ip, COUNT(DISTINCT username) users,
                       GROUP_CONCAT(DISTINCT username ORDER BY username SEPARATOR ',') usernames,
                       COUNT(*) attempts
                  FROM conf_user_login_log
                 WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                   AND ip IS NOT NULL AND ip <> ''
                 GROUP BY ip HAVING users > 1 ORDER BY users DESC, attempts DESC LIMIT 10`),
    query<any>(`SELECT id, username, ip, result, created_at FROM conf_user_login_log
                 WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                 ORDER BY created_at, id LIMIT 10000`),
    query<any>(`SELECT id, username, nickname, role, status, must_change_pwd, password_changed_at,
                       last_login_at, login_fail_count, locked_until,
                       (locked_until IS NOT NULL AND locked_until > NOW()) is_locked,
                       (password_hash IS NULL) no_password, created_at
                  FROM conf_user_account WHERE deleted_at IS NULL`),
  ]);

  // 同账号 + 同 IP：失败后 30 分钟内成功，列为「失败后成功」
  const failThenSuccess: any[] = [];
  const failAt = new Map<string, { t: number; username: string; ip: string }>();
  const now = Date.now();
  for (const r of logs) {
    const t = parseDbTime(r.created_at);
    if (t == null) continue;
    const key = `${r.username}\u0001${r.ip ?? ''}`;
    if (r.result === 'FAIL') failAt.set(key, { t, username: r.username, ip: r.ip ?? '' });
    else if (r.result === 'SUCCESS') {
      const prev = failAt.get(key);
      if (prev && t - prev.t <= 30 * 60_000) {
        failThenSuccess.push({
          username: prev.username, ip: prev.ip,
          failed_at: new Date(prev.t).toISOString(),
          success_at: new Date(t).toISOString(),
          minutes: Math.max(1, Math.round((t - prev.t) / 60_000)),
        });
        failAt.delete(key);
      }
    }
  }

  const riskyAccounts = accountRows.map((a: any) => {
    const reasons: string[] = [];
    let level: 'ok' | 'warn' | 'error' = 'ok';
    const failCount = num(a.login_fail_count);
    const pwdT = parseDbTime(a.password_changed_at);
    const lastT = parseDbTime(a.last_login_at);
    const passwordAge = pwdT == null ? null : Math.floor((now - pwdT) / dayMs);
    const daysSinceLogin = lastT == null ? null : Math.floor((now - lastT) / dayMs);
    const lockT = parseDbTime(a.locked_until);

    if (num(a.status) === 0) { reasons.push('账号已禁用'); level = 'error'; }
    if (num(a.status) === 2) { reasons.push('账号待激活'); level = 'error'; }
    if (num(a.no_password)) { reasons.push('未设置密码'); level = 'error'; }
    if (num(a.is_locked) || num(a.status) === 3 || (lockT != null && lockT > now)) { reasons.push('锁定中'); level = 'error'; }
    if (num(a.must_change_pwd)) { reasons.push('待修改密码'); if (level === 'ok') level = 'warn'; }
    if (failCount >= 3) { reasons.push(`连续失败 ${failCount} 次`); if (level === 'ok') level = 'warn'; }
    if (passwordAge != null && passwordAge > 180) { reasons.push(`密码 ${passwordAge} 天未改`); if (level === 'ok') level = 'warn'; }
    if (lastT == null) { reasons.push('从未登录'); if (level === 'ok') level = 'warn'; }
    else if (daysSinceLogin != null && daysSinceLogin > 90) { reasons.push(`${daysSinceLogin} 天未登录`); if (level === 'ok') level = 'warn'; }

    return {
      id: num(a.id), username: a.username, nickname: a.nickname ?? null, role: a.role,
      status: num(a.status), last_login_at: a.last_login_at, login_fail_count: failCount,
      password_changed_at: a.password_changed_at, password_age_days: passwordAge,
      days_since_login: daysSinceLogin, reasons, level,
      score: reasons.reduce((s, r) => s + (r.includes('禁用') || r.includes('锁定') || r.includes('密码') ? 3 : 1), 0),
    };
  }).filter((a: any) => a.level !== 'ok')
    .sort((a: any, b: any) => (a.level === b.level ? b.score - a.score : a.level === 'error' ? -1 : 1))
    .slice(0, 20);

  return {
    daily: daily.map((r: any) => ({ date: r.d, success: num(r.success), fail: num(r.fail), total: num(r.total) })),
    reasons: reasons.map((r: any) => ({ reason: r.reason ?? 'UNKNOWN', n: num(r.n) })),
    topFailUsers: mergeUserCounts(topFailUsers),
    topFailIps: mergeIpCounts(topFailIps),
    multiAccountIps: mergeMultiIps(multiIps),
    failThenSuccess: failThenSuccess
      .map((x) => ({ ...x, username: safeUsername(x.username), ip: normalizeIp(x.ip) ?? '—' }))
      .sort((a, b) => Date.parse(b.success_at) - Date.parse(a.success_at)).slice(0, 20),
    riskyAccounts: riskyAccounts.map((a: any) => ({ ...a, username: safeUsername(a.username) })),
  };
}

function mergeMultiIps(rows: any[]) {
  const m = new Map<string, { usernames: Set<string>; attempts: number }>();
  for (const r of rows) {
    const ip = normalizeIp(r.ip) ?? '未知 IP';
    const cur = m.get(ip) ?? { usernames: new Set<string>(), attempts: 0 };
    String(r.usernames ?? '').split(',').filter(Boolean).forEach((u) => cur.usernames.add(safeUsername(u)));
    cur.attempts += num(r.attempts);
    m.set(ip, cur);
  }
  return [...m.entries()].map(([ip, v]) => ({
    ip, users: v.usernames.size, usernames: [...v.usernames].join(','), attempts: v.attempts,
  })).sort((a, b) => b.users - a.users || b.attempts - a.attempts).slice(0, 10);
}

