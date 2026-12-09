import bcrypt from 'bcryptjs';
import { query, pool } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

const ROLE_LABEL: Record<string, string> = { super_admin: '超级管理员', admin: '管理员', user: '普通用户' };
const STATUS_LABEL: Record<number, string> = { 0: '禁用', 1: '正常', 2: '待激活', 3: '锁定' };
const roleCn = (r: string) => ROLE_LABEL[r] ?? r;
const statusCn = (s: number) => STATUS_LABEL[s] ?? String(s);
import { roleRank } from '@/lib/auth/roles';
import { getDefaultGrantedCodes, clearMenuCache } from '@/lib/auth/menus';

// 配置管理 - 用户账号（conf_user_account）
// 增删改查 + 角色/状态操作；删除为软删除（deleted_at），用户名删除后仍被占用

const ROLES = ['super_admin', 'admin', 'user'] as const;
type Role = (typeof ROLES)[number];
const ROLE_SET = new Set<string>(ROLES);

const bad = (message: string, status = 400) => json({ error: message }, status);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strOrNull = (v: unknown, max: number) => str(v, max) || null;
const bool = (v: unknown) => (v === true || v === 1 || v === '1' ? 1 : 0);
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const isPhone = (s: string) => /^[0-9+\-\s]{5,20}$/.test(s);

const parseRole = (v: unknown): Role | null =>
  typeof v === 'string' && ROLE_SET.has(v) ? (v as Role) : null;
const parseStatus = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : null;
};

type Row = {
  id: number; username: string; nickname: string | null; email: string | null; phone: string | null;
  role: Role; status: number; is_builtin: number; must_change_pwd: number; deleted_at: string | null;
};

async function findUser(id: number): Promise<Row | undefined> {
  return (await query<Row>(
    `SELECT id, username, nickname, email, phone, role, status, is_builtin, must_change_pwd, deleted_at
     FROM conf_user_account WHERE id = ? LIMIT 1`, [id]))[0];
}

// 同一用户名/邮箱/手机号是否已被占用（唯一键包含已软删除的行）
async function conflict(username: string, email: string | null, phone: string | null, excludeId = 0) {
  const rows = await query<any>(
    `SELECT id, username, email, phone, deleted_at FROM conf_user_account
     WHERE id <> ? AND (username = ? OR (? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND phone = ?))
     LIMIT 1`,
    [excludeId, username, email, email, phone, phone]);
  if (!rows.length) return null;
  const r = rows[0];
  if (String(r.username).toLowerCase() === username.toLowerCase()) return { field: 'username', deleted: !!r.deleted_at };
  if (email && r.email === email) return { field: 'email', deleted: !!r.deleted_at };
  if (phone && r.phone === phone) return { field: 'phone', deleted: !!r.deleted_at };
  return { field: 'unknown', deleted: !!r.deleted_at };
}

const conflictMsg = (c: { field: string; deleted: boolean }) => {
  const name = c.field === 'username' ? '用户名' : c.field === 'email' ? '邮箱' : c.field === 'phone' ? '手机号' : '用户名/邮箱/手机号';
  return `${name}已存在${c.deleted ? '（属于已删除账号，可在「已删除」中恢复）' : ''}`;
};

export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['config.users']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const kw = (sp.get('keyword') ?? '').trim();
    const role = sp.get('role') ?? '';
    const statusRaw = sp.get('status') ?? '';
    const deleted = sp.get('deleted') === '1';

    const where: string[] = [deleted ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
    const params: any[] = [];
    if (kw) {
      where.push('(username LIKE ? OR nickname LIKE ? OR email LIKE ? OR phone LIKE ?)');
      const like = `%${kw}%`;
      params.push(like, like, like, like);
    }
    if (ROLE_SET.has(role)) { where.push('role = ?'); params.push(role); }
    const st = parseStatus(statusRaw);
    if (statusRaw !== '' && st !== null) {
      // 连续登录失败只写 locked_until，不改 status；筛选「锁定」时要把它算进去
      if (st === 3) where.push(`(status = 3 OR (status = 1 AND locked_until IS NOT NULL AND locked_until > NOW()))`);
      else if (st === 1) where.push(`(status = 1 AND NOT (locked_until IS NOT NULL AND locked_until > NOW()))`);
      else { where.push('status = ?'); params.push(st); }
    }

    const rows = await query<any>(
      `SELECT id, username, nickname, email, phone, role, status, is_builtin, register_source,
              must_change_pwd, (password_hash IS NOT NULL) AS has_password,
              last_login_at, last_login_ip, login_fail_count, locked_until,
              (locked_until IS NOT NULL AND locked_until > NOW()) AS temp_locked,
              remark, created_at, updated_at, deleted_at
       FROM conf_user_account
       WHERE ${where.join(' AND ')}
       ORDER BY (deleted_at IS NOT NULL), FIELD(role,'super_admin','admin','user'), id`,
      params);
    const counts = (await query<any>(
      `SELECT SUM(deleted_at IS NULL) total,
              SUM(deleted_at IS NULL AND status = 1 AND NOT (locked_until IS NOT NULL AND locked_until > NOW())) normal,
              SUM(deleted_at IS NULL AND status = 0) disabled,
              SUM(deleted_at IS NULL AND status = 2) pending,
              SUM(deleted_at IS NULL AND (status = 3 OR (status = 1 AND locked_until IS NOT NULL AND locked_until > NOW()))) locked,
              SUM(deleted_at IS NOT NULL) deleted
       FROM conf_user_account`))[0] ?? {};
    const num = (v: any) => Number(v ?? 0);
    return json({
      rows,
      counts: {
        total: num(counts.total), normal: num(counts.normal), disabled: num(counts.disabled),
        pending: num(counts.pending), locked: num(counts.locked), deleted: num(counts.deleted),
      },
    });
  } catch (e) { return errorJson(e); }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiAuth(['config.users']);
    if (!auth.ok) return auth.res;
    const b = await req.json();
    const username = str(b.username, 50);
    const password = typeof b.password === 'string' ? b.password : '';
    const nickname = strOrNull(b.nickname, 50);
    const email = strOrNull(b.email, 100);
    const phone = strOrNull(b.phone, 20);
    const remark = strOrNull(b.remark, 255);
    const role = parseRole(b.role) ?? 'user';
    const status = parseStatus(b.status) ?? 1;
    const must = bool(b.mustChangePwd);

    if (auth.user.role !== 'super_admin' && roleRank(role) >= roleRank(auth.user.role)) {
      return bad('只能创建比自己角色低的用户', 403);
    }

    if (!username) return bad('用户名不能为空');
    if (/\s/.test(username)) return bad('用户名不能包含空格');
    if (!password) return bad('密码不能为空');
    if (password.length < 6) return bad('密码至少 6 位');
    if (Buffer.byteLength(password, 'utf8') > 72) return bad('密码过长（最多 72 字节）');
    if (email && !isEmail(email)) return bad('邮箱格式不正确');
    if (phone && !isPhone(phone)) return bad('手机号格式不正确');
    if (username.toLowerCase() === 'admin' && role !== 'super_admin') return bad('用户名 admin 必须是超级管理员');

    const c = await conflict(username, email, phone);
    if (c) return bad(conflictMsg(c), 409);

    const hash = await bcrypt.hash(password, 12);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [res]: any = await conn.query(
        `INSERT INTO conf_user_account
           (username, password_hash, password_changed_at, must_change_pwd, role, status, nickname, email, phone,
            register_source, register_ip, remark, created_by)
         VALUES (?, ?, NOW(), ?, ?, ?, ?, ?, ?, 'admin', ?, ?, NULL)`,
        [username, hash, must, role, status, nickname, email, phone, ip, remark]);
      const uid = Number(res.insertId);

      // 新用户默认菜单权限：
      //   超级管理员 → 全部启用页面（角色直通）
      //   管理员 / 普通用户 → 默认页面清单（当前所有页面，但「配置管理」除外）
      const defaultCodes = [...(await getDefaultGrantedCodes(role))];
      if (defaultCodes.length) {
        await conn.query(
          `INSERT IGNORE INTO conf_user_menu (user_id, menu_code, created_by) VALUES ?`,
          [defaultCodes.map((code) => [uid, code, auth.user.id])],
        );
      }

      await conn.commit();
      await writeActionLog({ operator: auth.user, targetUserId: uid, targetUsername: username, action: 'USER_CREATE', module: 'user', ip: clientIp(req), detail: `新建用户 ${username}（角色 ${roleCn(role)}，状态 ${statusCn(status)}）` });
      return json({ id: uid });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  } catch (e: any) {
    if (e?.errno === 1062) return bad('用户名、邮箱或手机号已存在（含已删除账号）', 409);
    return errorJson(e);
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireApiAuth(['config.users']);
    if (!auth.ok) return auth.res;
    const b = await req.json();
    const id = Number(b.id);
    if (!Number.isInteger(id)) return bad('缺少用户 id');
    const cur = await findUser(id);
    if (!cur) return bad('用户不存在', 404);
    if (cur.deleted_at) return bad('用户已删除，请先恢复后再编辑', 400);
    if (cur.is_builtin) return bad('内置账号不可编辑，请通过数据库脚本修改', 400);

    const nickname = strOrNull(b.nickname, 50);
    const email = strOrNull(b.email, 100);
    const phone = strOrNull(b.phone, 20);
    const remark = strOrNull(b.remark, 255);
    const role = b.role === undefined ? cur.role : parseRole(b.role);
    const status = b.status === undefined ? cur.status : parseStatus(b.status);
    const must = b.mustChangePwd === undefined ? Number(cur.must_change_pwd) : bool(b.mustChangePwd);
    const password = typeof b.password === 'string' ? b.password : '';

    if (role === null) return bad('角色不合法');
    if (status === null) return bad('状态不合法');
    if (auth.user.role !== 'super_admin') {
      if (roleRank(auth.user.role) <= roleRank(cur.role)) return bad('只能修改比自己角色低的用户', 403);
      if (roleRank(role) >= roleRank(auth.user.role)) return bad('不能把用户改为与自己同级或更高的角色', 403);
    }
    if (email && !isEmail(email)) return bad('邮箱格式不正确');
    if (phone && !isPhone(phone)) return bad('手机号格式不正确');
    if (cur.username.toLowerCase() === 'admin' && role !== 'super_admin') return bad('用户名 admin 必须是超级管理员');
    if (password) {
      if (password.length < 6) return bad('密码至少 6 位');
      if (Buffer.byteLength(password, 'utf8') > 72) return bad('密码过长（最多 72 字节）');
    }

    const c = await conflict(cur.username, email, phone, id);
    if (c) return bad(conflictMsg(c), 409);

    const sets = ['nickname=?', 'email=?', 'phone=?', 'role=?', 'status=?', 'must_change_pwd=?', 'remark=?'];
    const params: any[] = [nickname, email, phone, role, status, must, remark];
    if (password) {
      sets.push('password_hash=?', 'password_changed_at=NOW()');
      params.push(await bcrypt.hash(password, 12));
    }
    params.push(id);
    await pool.query(`UPDATE conf_user_account SET ${sets.join(', ')} WHERE id = ?`, params);
    clearMenuCache(id);
    const changes: string[] = [];
    if (role !== cur.role) changes.push(`角色 ${roleCn(cur.role)}→${roleCn(role)}`);
    if (status !== cur.status) changes.push(`状态 ${statusCn(cur.status)}→${statusCn(status)}`);
    if (password) changes.push('重置密码');
    await writeActionLog({ operator: auth.user, targetUserId: id, targetUsername: cur.username, action: 'USER_UPDATE', module: 'user', ip: clientIp(req), detail: `编辑用户 ${cur.username}${changes.length ? '：' + changes.join('，') : '：更新昵称/邮箱/手机/备注等资料'}` });
    return json({ id });
  } catch (e: any) {
    if (e?.errno === 1062) return bad('用户名、邮箱或手机号已存在', 409);
    return errorJson(e);
  }
}

// 快捷操作：修改角色/状态；action=restore 恢复软删除账号
export async function PATCH(req: Request) {
  try {
    const auth = await requireApiAuth(['config.users']);
    if (!auth.ok) return auth.res;
    const b = await req.json();
    const id = Number(b.id);
    if (!Number.isInteger(id)) return bad('缺少用户 id');
    const cur = await findUser(id);
    if (!cur) return bad('用户不存在', 404);
    if (auth.user.role !== 'super_admin' && roleRank(auth.user.role) <= roleRank(cur.role)) {
      return bad('只能操作比自己角色低的用户', 403);
    }

    if (b.action === 'restore') {
      if (!cur.deleted_at) return bad('该账号未被删除');
      await pool.query(
        `UPDATE conf_user_account SET deleted_at=NULL, status=1, login_fail_count=0, locked_until=NULL WHERE id=?`, [id]);
      clearMenuCache(id);
      await writeActionLog({ operator: auth.user, targetUserId: id, targetUsername: cur.username, action: 'USER_RESTORE', module: 'user', ip: clientIp(req), detail: `恢复已删除用户 ${cur.username}` });
      return json({ id, restored: true });
    }

    if (cur.deleted_at) return bad('用户已删除，请先恢复', 400);
    const role = b.role === undefined ? null : parseRole(b.role);
    const status = b.status === undefined ? null : parseStatus(b.status);
    if (b.role !== undefined && role === null) return bad('角色不合法');
    if (b.status !== undefined && status === null) return bad('状态不合法');
    if (auth.user.role !== 'super_admin' && role !== null && roleRank(role) >= roleRank(auth.user.role)) {
      return bad('不能把用户改为与自己同级或更高的角色', 403);
    }
    if (cur.is_builtin) {
      if (role !== null && role !== 'super_admin') return bad('内置账号不能降级为其它角色');
      if (status !== null && status !== 1) return bad('内置账号不能停用或锁定');
    }
    if (cur.username.toLowerCase() === 'admin' && role !== null && role !== 'super_admin') return bad('用户名 admin 必须是超级管理员');

    const sets: string[] = [];
    const params: any[] = [];
    if (role !== null) { sets.push('role=?'); params.push(role); }
    if (status !== null) {
      sets.push('status=?'); params.push(status);
      if (status === 1) sets.push('login_fail_count=0', 'locked_until=NULL');
    }
    if (!sets.length) return bad('没有需要修改的字段');
    params.push(id);
    await pool.query(`UPDATE conf_user_account SET ${sets.join(', ')} WHERE id = ?`, params);
    clearMenuCache(id);
    await writeActionLog({ operator: auth.user, targetUserId: id, targetUsername: cur.username, action: 'USER_UPDATE', module: 'user', ip: clientIp(req), detail: `快捷修改用户 ${cur.username}${role !== null ? `：角色 ${roleCn(cur.role)}→${roleCn(role)}` : ''}${status !== null ? `${role !== null ? '，' : '：'}状态 ${statusCn(cur.status)}→${statusCn(status)}` : ''}` });
    return json({ id });
  } catch (e) { return errorJson(e); }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireApiAuth(['config.users']);
    if (!auth.ok) return auth.res;
    const id = Number(new URL(req.url).searchParams.get('id'));
    if (!Number.isInteger(id)) return bad('缺少用户 id');
    const cur = await findUser(id);
    if (!cur) return bad('用户不存在', 404);
    if (cur.is_builtin) return bad('内置账号不能删除', 400);
    if (auth.user.role !== 'super_admin' && roleRank(auth.user.role) <= roleRank(cur.role)) {
      return bad('只能删除比自己角色低的用户', 403);
    }
    if (cur.deleted_at) return bad('用户已删除', 400);
    await pool.query('UPDATE conf_user_account SET deleted_at=NOW(), status=0 WHERE id = ?', [id]);
    clearMenuCache(id);
    await writeActionLog({ operator: auth.user, targetUserId: id, targetUsername: cur.username, action: 'USER_DELETE', module: 'user', ip: clientIp(req), detail: `删除用户 ${cur.username}（角色 ${roleCn(cur.role)}，软删除可恢复）` });
    return json({ id });
  } catch (e) { return errorJson(e); }
}
