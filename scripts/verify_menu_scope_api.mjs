// 只读验证：用临时会话调用菜单接口，确认超管能看到系统菜单、管理员看不到
// 临时会话写入 conf_user_session，执行结束后删除
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4',
});
const q = async (sql, params = []) => (await conn.query(sql, params))[0];

const base = 'http://127.0.0.1:3000';
const sessions = [];
let tempUserId = 0;
let targetUserId = 0;
let superToken = '';
let adminToken = '';

async function makeSession(userId, label) {
  const token = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const [r] = await conn.query(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, expires_at)
     VALUES (?, ?, '127.0.0.1', ?, 'desktop', DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
    [userId, hash, `menu-scope-verify-${label}`],
  );
  sessions.push(Number(r.insertId));
  return token;
}

async function get(token, url) {
  const r = await fetch(base + url, {
    headers: { cookie: `lottery_session=${token}` },
    signal: AbortSignal.timeout(30000),
  });
  const d = await r.json().catch(() => null);
  return { status: r.status, body: d };
}

async function send(token, url, method, body) {
  const r = await fetch(base + url, {
    method,
    headers: { cookie: `lottery_session=${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const d = await r.json().catch(() => null);
  return { status: r.status, body: d };
}

function summarizeMenus(d) {
  const groups = d?.menus || [];
  return {
    groups: groups.map((g) => g.code),
    hasSystemGroup: groups.some((g) => g.code === 'group.system'),
    hasLoginCheck: groups.some((g) => (g.children || []).some((c) => c.code === 'config.loginCheck')),
  };
}

function summarizePermissionTree(d) {
  const groups = d?.groups || [];
  return {
    groups: groups.map((g) => g.code),
    hasSystemGroup: groups.some((g) => g.code === 'group.system'),
    hasLoginCheck: groups.some((g) => (g.children || []).some((c) => c.code === 'config.loginCheck')),
  };
}

const result = { superAdmin: null, admin: null, preservation: null, error: null };
try {
  const superRows = await q(`SELECT id, username FROM conf_user_account WHERE role = 'super_admin' AND status = 1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (superRows[0]) {
    const token = await makeSession(superRows[0].id, 'super');
    superToken = token;
    const [me, tree, sys] = await Promise.all([
      get(token, '/api/auth/me'),
      get(token, '/api/config/menus'),
      get(token, '/api/config/system-menus'),
    ]);
    result.superAdmin = {
      username: superRows[0].username,
      meStatus: me.status,
      sidebar: summarizeMenus(me.body),
      permissionTreeStatus: tree.status,
      permissionTree: summarizePermissionTree(tree.body),
      systemMenusStatus: sys.status,
      systemGroupsStatus: sys.status === 200 ? summarizePermissionTree(sys.body) : null,
    };

    // 批量保存接口：用“业务 -> 业务”的无变化请求验证路由与校验，不改数据
    const batchNoop = await send(superToken, '/api/config/system-menus', 'PUT', {
      items: [{ code: 'config.platforms', scope: 'business' }],
    });
    const batchGroup = await send(superToken, '/api/config/system-menus', 'PUT', {
      items: [{ code: 'group.system', scope: 'business' }],
    });
    result.systemMenuBatch = { noopStatus: batchNoop.status, noopUpdated: batchNoop.body?.updated, groupStatus: batchGroup.status };
  }

  // 临时创建一个有「权限配置」权限的管理员，验证非超管权限树过滤；结束后删除
  const tempName = '__menuscope_verify__';
  await conn.query(`DELETE FROM conf_user_session WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [tempName]);
  await conn.query(`DELETE FROM conf_user_menu_log WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [tempName]);
  await conn.query(`DELETE FROM conf_user_menu WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [tempName]);
  await conn.query(`DELETE FROM conf_user_account WHERE username = ?`, [tempName]);
  const [insUser] = await conn.query(
    `INSERT INTO conf_user_account (username, password_hash, role, status, is_builtin, nickname, register_source)
     VALUES (?, NULL, 'admin', 1, 0, '菜单敏感级别验证', 'system')`,
    [tempName],
  );
  tempUserId = Number(insUser.insertId);
  await conn.query(
    `INSERT INTO conf_user_menu (user_id, menu_code, created_by) VALUES (?, 'config.permissions', NULL)`,
    [tempUserId],
  );
  await conn.query(
    `INSERT INTO conf_user_menu_log (user_id, menu_code, action, operator_id) VALUES (?, '*', 'SAVE', NULL)`,
    [tempUserId],
  );

  const token = await makeSession(tempUserId, 'admin');
  adminToken = token;
  const [me, tree, sys] = await Promise.all([
    get(token, '/api/auth/me'),
    get(token, '/api/config/menus'),
    get(token, '/api/config/system-menus'),
  ]);
  result.admin = {
    username: tempName,
    role: 'admin',
    meStatus: me.status,
    sidebar: summarizeMenus(me.body),
    permissionTreeStatus: tree.status,
    permissionTree: summarizePermissionTree(tree.body),
    systemMenusStatus: sys.status,
  };

  // 超管通过「系统授权」给普通用户授予登录检查；管理员再编辑业务权限，系统授权必须保留
  const targetName = '__menu_target_verify__';
  await conn.query(`DELETE FROM conf_user_session WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [targetName]);
  await conn.query(`DELETE FROM conf_user_menu_log WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [targetName]);
  await conn.query(`DELETE FROM conf_user_menu WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [targetName]);
  await conn.query(`DELETE FROM conf_user_system_menu WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [targetName]);
  await conn.query(`DELETE FROM conf_user_account WHERE username = ?`, [targetName]);
  const [insTarget] = await conn.query(
    `INSERT INTO conf_user_account (username, password_hash, role, status, is_builtin, nickname, register_source)
     VALUES (?, NULL, 'user', 1, 0, '菜单敏感级别目标', 'system')`,
    [targetName],
  );
  targetUserId = Number(insTarget.insertId);
  // 模拟历史业务授权：conf_user_menu 里已有 system 页面，但没有系统授权
  await conn.query(
    `INSERT INTO conf_user_menu (user_id, menu_code, created_by) VALUES
     (?, 'config.loginCheck', NULL), (?, 'config.loginCheck.overview', NULL)`,
    [targetUserId, targetUserId],
  );
  await conn.query(
    `INSERT INTO conf_user_menu_log (user_id, menu_code, action, operator_id) VALUES (?, '*', 'SAVE', NULL)`,
    [targetUserId],
  );
  const targetToken = await makeSession(targetUserId, 'target');
  const targetBefore = await get(targetToken, '/api/auth/me');

  const superGrant = await send(superToken, '/api/config/system-grants', 'PUT', {
    userId: targetUserId,
    menuCodes: ['config.loginCheck', 'config.loginCheck.overview'],
  });
  const adminView = await get(adminToken, `/api/config/users/${targetUserId}/menus`);
  const adminSave = await send(adminToken, `/api/config/users/${targetUserId}/menus`, 'PUT', {
    menuCodes: ['dashboard.home'],
  });
  const targetMe = await get(targetToken, '/api/auth/me');
  const targetRows = await q(
    `SELECT menu_code FROM conf_user_system_menu WHERE user_id = ? ORDER BY menu_code`,
    [targetUserId],
  );
  const kept = new Set(targetRows.map((r) => r.menu_code));
  result.preservation = {
    legacySidebar: summarizeMenus(targetBefore.body),
    superGrantStatus: superGrant.status,
    adminViewStatus: adminView.status,
    adminViewCodes: adminView.body?.menuCodes || [],
    adminSaveStatus: adminSave.status,
    storedSystemCodesAfterAdminSave: [...kept],
    preservedLoginCheck: kept.has('config.loginCheck'),
    preservedLoginCheckTab: kept.has('config.loginCheck.overview'),
    targetSidebar: summarizeMenus(targetMe.body),
  };
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  if (sessions.length) await conn.query(`DELETE FROM conf_user_session WHERE id IN (?)`, [sessions]);
  if (tempUserId) {
    await conn.query(`DELETE FROM conf_user_menu_log WHERE user_id = ?`, [tempUserId]);
    await conn.query(`DELETE FROM conf_user_menu WHERE user_id = ?`, [tempUserId]);
    await conn.query(`DELETE FROM conf_user_system_menu WHERE user_id = ?`, [tempUserId]);
    await conn.query(`DELETE FROM conf_user_account WHERE id = ?`, [tempUserId]);
  }
  if (targetUserId) {
    await conn.query(`DELETE FROM conf_user_session WHERE user_id = ?`, [targetUserId]);
    await conn.query(`DELETE FROM conf_user_menu_log WHERE user_id = ?`, [targetUserId]);
    await conn.query(`DELETE FROM conf_user_menu WHERE user_id = ?`, [targetUserId]);
    await conn.query(`DELETE FROM conf_user_system_menu WHERE user_id = ?`, [targetUserId]);
    await conn.query(`DELETE FROM conf_user_account WHERE id = ?`, [targetUserId]);
  }
  await conn.end();
}

console.log(JSON.stringify(result, null, 2));
