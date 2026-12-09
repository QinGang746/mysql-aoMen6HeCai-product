import { pool, query } from '@/lib/db';
import { cached, cacheInvalidate } from '@/lib/cache';
import type { Role, SessionUser } from './session';

export type MenuScope = 'business' | 'system';

export type MenuRow = {
  code: string;
  parent_code: string | null;
  title: string;
  path: string | null;
  menu_type: 'group' | 'item' | 'tab' | 'action';
  menu_scope: MenuScope;
  sort_order: number;
  status: number;
  mobile_visible: number;
};

export type MenuItem = { code: string; title: string; path: string; mobileVisible: boolean };
export type MenuGroup = { code: string; title: string; children: MenuItem[] };

export type FullMenuTab = {
  code: string; title: string; status: number;
  menuScope: MenuScope; effectiveScope: MenuScope;
};
export type FullMenuItem = {
  code: string; title: string; path: string | null; status: number; mobileVisible: boolean;
  menuScope: MenuScope; effectiveScope: MenuScope;
  tabs: FullMenuTab[]; actions: FullMenuTab[];
};
export type FullMenuGroup = {
  code: string; title: string; status: number;
  menuScope: MenuScope; effectiveScope: MenuScope;
  children: FullMenuItem[];
};

// 普通用户默认范围：总览、历史数据、平台预测三个分组
const DEFAULT_USER_GROUPS = new Set(['group.overview', 'group.history', 'group.platform']);

// 角色默认页面权限（未在「权限配置」里手工保存过的用户按此生效）：
// - 超级管理员：全部启用页面（含新增页面）
// - 管理员：全部启用且 effectiveScope=business 的页面（含配置管理，排除系统管理）
// - 普通用户：总览 / 历史数据 / 平台预测三个分组下所有业务页面
export async function getDefaultGrantedCodes(role: Role): Promise<Set<string>> {
  const rows = await query<{
    code: string; parent_code: string | null; menu_type: string; menu_scope: MenuScope;
  }>(
    `SELECT code, parent_code, menu_type, menu_scope FROM conf_menu WHERE status = 1`,
  );
  const features = rows.filter((r) => r.menu_type === 'item' || r.menu_type === 'tab' || r.menu_type === 'action');
  if (role === 'super_admin') return new Set(features.map((r) => r.code));

  const effective = buildEffectiveScopeMap(rows);
  const pages = rows.filter((r) =>
    r.menu_type === 'item'
    && effective.get(r.code) !== 'system'
    && (role === 'admin' || DEFAULT_USER_GROUPS.has(r.parent_code ?? '')),
  ).map((r) => r.code);
  const codes = new Set(pages);
  for (const r of rows) {
    if ((r.menu_type === 'tab' || r.menu_type === 'action')
      && r.parent_code && codes.has(r.parent_code)
      && effective.get(r.code) !== 'system') {
      codes.add(r.code);
    }
  }
  return codes;
}

// 逐级继承敏感级别：分组/页面设为 system 后，其下所有 Tab / 操作权限都视为 system
function buildEffectiveScopeMap(
  rows: { code: string; parent_code: string | null; menu_scope: MenuScope }[],
): Map<string, MenuScope> {
  const byCode = new Map(rows.map((r) => [r.code, r]));
  const memo = new Map<string, MenuScope>();
  const calc = (code: string): MenuScope => {
    const hit = memo.get(code);
    if (hit) return hit;
    const row = byCode.get(code);
    if (!row) return 'business';
    const parent = row.parent_code ? calc(row.parent_code) : 'business';
    const scope: MenuScope = row.menu_scope === 'system' || parent === 'system' ? 'system' : 'business';
    memo.set(code, scope);
    return scope;
  };
  return new Map(rows.map((r) => [r.code, calc(r.code)]));
}

// 所有“有效敏感”的菜单 code（含从页面/分组继承的 Tab 与操作权限）
export function getSystemMenuCodes(): Promise<Set<string>> {
  return cached('sysMenuCodes', 30_000, async () => {
    const rows = await query<{ code: string; parent_code: string | null; menu_scope: MenuScope }>(
      `SELECT code, parent_code, menu_scope FROM conf_menu`,
    );
    const effective = buildEffectiveScopeMap(rows);
    return new Set(rows.filter((r) => effective.get(r.code) === 'system').map((r) => r.code));
  });
}

// 超管显式授予某用户的系统权限（与业务权限分开存储）
export async function getUserSystemGrantedCodes(userId: number): Promise<Set<string>> {
  try {
    const rows = await query<{ menu_code: string }>(
      `SELECT sm.menu_code
         FROM conf_user_system_menu sm
         JOIN conf_menu m ON m.code = sm.menu_code
          AND m.menu_type IN ('item', 'tab', 'action') AND m.status = 1
        WHERE sm.user_id = ?`,
      [userId],
    );
    return new Set(rows.map((r) => r.menu_code));
  } catch {
    // 迁移 12 未执行时不影响登录，按无显式系统授权处理
    return new Set();
  }
}

// 是否在「权限配置」里手工保存过：有变更日志即视为已配置，之后以实际授权为准
async function isMenuConfigured(userId: number): Promise<boolean> {
  const rows = await query<{ x: number }>(
    `SELECT 1 AS x FROM conf_user_menu_log WHERE user_id = ? LIMIT 1`,
    [userId],
  );
  return rows.length > 0;
}

// 权限不使用进程内缓存：
// - Next 生产构建下不同 route bundle 可能各有一份模块状态，clearMenuCache 无法可靠清除其它 bundle 的缓存；
// - 权限被取消后必须立即生效，直接以数据库为准。
export function clearMenuCache(_userId?: number) {
  // 权限/菜单写入后立即失效（10s TTL 作为兜底）
  cacheInvalidate('granted:');
  cacheInvalidate('menuTree:');
  cacheInvalidate('sysMenuCodes');
}

async function allActiveItemCodes(): Promise<Set<string>> {
  // 含页面（item）、页内 Tab（tab）和页内操作权限（action）
  const rows = await query<{ code: string }>(
    `SELECT code FROM conf_menu WHERE menu_type IN ('item', 'tab', 'action') AND status = 1`,
  );
  return new Set(rows.map((r) => r.code));
}

// 页内 Tab / 操作权限 -> 所属页面 code（只统计启用的子项和启用的页面）

export function getGrantedCodes(userId: number, role: Role): Promise<Set<string>> {
  return cached(`granted:${userId}:${role}`, 10_000, () => getGrantedCodesRaw(userId, role));
}
async function getGrantedCodesRaw(userId: number, role: Role): Promise<Set<string>> {
  if (role === 'super_admin') return allActiveItemCodes();

  let codes: Set<string>;
  if (!(await isMenuConfigured(userId))) {
    // 从未手工配置过：按角色默认权限
    codes = await getDefaultGrantedCodes(role);
  } else {
    const rows = await query<{ menu_code: string }>(
      `SELECT um.menu_code
         FROM conf_user_menu um
         JOIN conf_menu m ON m.code = um.menu_code AND m.menu_type IN ('item', 'tab', 'action') AND m.status = 1
        WHERE um.user_id = ?`,
      [userId],
    );
    codes = new Set(rows.map((r) => r.menu_code));
  }

  // 业务授权里的 system 菜单进入锁定状态；只有系统授权表里的显式授权才放行
  const systemCodes = await getSystemMenuCodes();
  for (const code of systemCodes) codes.delete(code);
  const explicitSystem = await getUserSystemGrantedCodes(userId);
  for (const code of explicitSystem) {
    if (systemCodes.has(code)) codes.add(code);
  }
  return codes;
}

export async function getPermissionCodes(user: SessionUser, granted?: Set<string>) {
  return [...(granted ?? await getGrantedCodes(user.id, user.role))].sort();
}

// 当前用户可见的菜单树：一级分组下有授权子页面才显示
// granted 可由调用方传入，避免同一请求内重复查授权
export function getVisibleMenuTree(user: SessionUser, granted?: Set<string>): Promise<MenuGroup[]> {
  return cached(`menuTree:${user.id}:${user.role}`, 10_000, () => getVisibleMenuTreeRaw(user, granted));
}
async function getVisibleMenuTreeRaw(user: SessionUser, granted?: Set<string>): Promise<MenuGroup[]> {
  const rows = await query<MenuRow>(
    `SELECT code, parent_code, title, path, menu_type, menu_scope, sort_order, status, mobile_visible
       FROM conf_menu WHERE status = 1
      ORDER BY sort_order, id`,
  );
  const allowed = granted ?? await getGrantedCodes(user.id, user.role);
  const groups = rows.filter((r) => r.menu_type === 'group' && !r.parent_code);
  const items = rows.filter((r) => r.menu_type === 'item');
  return groups
    .map((g) => ({
      code: g.code,
      title: g.title,
      children: items
        .filter((i) => i.parent_code === g.code && i.path && allowed.has(i.code))
        .map((i) => ({ code: i.code, title: i.title, path: i.path as string, mobileVisible: Number(i.mobile_visible) !== 0 })),
    }))
    .filter((g) => g.children.length > 0);
}

// 管理端：完整菜单树（含停用项；页面下带页内 Tab）
// 非超管只返回业务菜单；system 分组/页面及其子项不会出现在权限配置树里
export async function getFullMenuTree(viewerRole: Role, includeSystem = true): Promise<FullMenuGroup[]> {
  const rows = await query<MenuRow>(
    `SELECT code, parent_code, title, path, menu_type, menu_scope, sort_order, status, mobile_visible
       FROM conf_menu ORDER BY sort_order, id`,
  );
  const effective = buildEffectiveScopeMap(rows);
  const visible = (code: string) =>
    effective.get(code) !== 'system' || (viewerRole === 'super_admin' && includeSystem);
  const groups = rows.filter((r) => r.menu_type === 'group' && !r.parent_code && visible(r.code));
  const items = rows.filter((r) => r.menu_type === 'item' && visible(r.code));
  const tabs = rows.filter((r) => r.menu_type === 'tab' && visible(r.code));
  const actions = rows.filter((r) => r.menu_type === 'action' && visible(r.code));
  const result = groups.map((g) => ({
    code: g.code,
    title: g.title,
    status: g.status,
    menuScope: g.menu_scope,
    effectiveScope: effective.get(g.code) ?? 'business',
    children: items.filter((i) => i.parent_code === g.code).map((i) => ({
      code: i.code, title: i.title, path: i.path, status: i.status,
      mobileVisible: Number(i.mobile_visible) !== 0,
      menuScope: i.menu_scope,
      effectiveScope: effective.get(i.code) ?? 'business',
      tabs: tabs.filter((t) => t.parent_code === i.code).map((t) => ({
        code: t.code, title: t.title, status: t.status,
        menuScope: t.menu_scope,
        effectiveScope: effective.get(t.code) ?? 'business',
      })),
      actions: actions.filter((a) => a.parent_code === i.code).map((a) => ({
        code: a.code, title: a.title, status: a.status,
        menuScope: a.menu_scope,
        effectiveScope: effective.get(a.code) ?? 'business',
      })),
    })),
  }));
  // 业务权限视图下，一级分组没有可见二级页面时整个分组隐藏
  return viewerRole === 'super_admin' && includeSystem
    ? result
    : result.filter((g) => g.children.length > 0);
}

export async function getUserGrantedCodes(userId: number) {
  const rows = await query<{ menu_code: string }>(`SELECT menu_code FROM conf_user_menu WHERE user_id = ?`, [userId]);
  return rows.map((r) => r.menu_code);
}

// 全量替换某用户的系统权限（单独存储，不影响业务授权）
export async function replaceUserSystemMenus(
  userId: number,
  input: string[],
  operatorId: number | null,
): Promise<{ granted: string[]; addedItems: { code: string; title: string }[]; removedItems: { code: string; title: string }[] }> {
  const rows = await query<{ code: string; title: string; parent_code: string | null; menu_type: string }>(
    `SELECT code, title, parent_code, menu_type FROM conf_menu
      WHERE menu_type IN ('item', 'tab', 'action') AND status = 1`,
  );
  const titleMap = new Map(rows.map((r) => [r.code, r.title]));
  const valid = new Set(rows.map((r) => r.code));
  const systemCodes = await getSystemMenuCodes();
  const pageCodes = new Set(
    rows.filter((r) => r.menu_type === 'item' && systemCodes.has(r.code)).map((r) => r.code),
  );
  const featureParent = new Map(
    rows
      .filter((r) => (r.menu_type === 'tab' || r.menu_type === 'action')
        && r.parent_code && pageCodes.has(r.parent_code) && systemCodes.has(r.code))
      .map((r) => [r.code, r.parent_code as string]),
  );
  const next = new Set(
    input.filter((c) => typeof c === 'string' && valid.has(c) && systemCodes.has(c)),
  );
  for (const [feature, parent] of featureParent) {
    if (next.has(feature)) next.add(parent);
  }
  for (const [feature, parent] of featureParent) {
    if (systemCodes.has(parent) && !next.has(parent)) next.delete(feature);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [oldRows] = await conn.query<any[]>(`SELECT menu_code FROM conf_user_system_menu WHERE user_id = ? FOR UPDATE`, [userId]);
    const old = new Set<string>(oldRows.map((r) => r.menu_code));
    const added = [...next].filter((c) => !old.has(c));
    const removed = [...old].filter((c) => !next.has(c));
    await conn.query(`DELETE FROM conf_user_system_menu WHERE user_id = ?`, [userId]);
    if (next.size) {
      await conn.query(
        `INSERT INTO conf_user_system_menu (user_id, menu_code, created_by) VALUES ?`,
        [[...next].map((code) => [userId, code, operatorId])],
      );
    }
    await conn.commit();
    clearMenuCache(userId);
    return {
      granted: [...next],
      addedItems: added.map((c) => ({ code: c, title: titleMap.get(c) ?? c })),
      removedItems: removed.map((c) => ({ code: c, title: titleMap.get(c) ?? c })),
    };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// 全量替换某用户的菜单授权（事务 + 变更日志）
// 非超管：不能授予 system 菜单，且必须保留目标用户已有的 system 授权
export async function replaceUserMenus(
  userId: number,
  input: string[],
  operatorId: number | null,
  operatorRole: Role,
) {
  const valid = await query<{ code: string; title: string; parent_code: string | null; menu_type: string; menu_scope: MenuScope }>(
    `SELECT code, title, parent_code, menu_type, menu_scope
       FROM conf_menu WHERE menu_type IN ('item', 'tab', 'action') AND status = 1`,
  );
  const titleMap = new Map(valid.map((r) => [r.code, r.title]));
  const validSet = new Set(valid.map((r) => r.code));
  const activePageCodes = new Set(valid.filter((r) => r.menu_type === 'item').map((r) => r.code));
  const featureParent = new Map(
    valid
      .filter((r) => (r.menu_type === 'tab' || r.menu_type === 'action') && r.parent_code && activePageCodes.has(r.parent_code))
      .map((r) => [r.code, r.parent_code as string]),
  );
  const systemCodes = operatorRole === 'super_admin' ? new Set<string>() : await getSystemMenuCodes();
  const next = new Set(
    input.filter((c) => typeof c === 'string' && validSet.has(c) && !systemCodes.has(c)),
  );

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [curRows] = await conn.query<any[]>(`SELECT menu_code FROM conf_user_menu WHERE user_id = ? FOR UPDATE`, [userId]);
    const cur = new Set<string>(curRows.map((r) => r.menu_code));

    // 管理员编辑业务权限时，系统菜单授权保持不变
    if (operatorRole !== 'super_admin') {
      for (const code of cur) {
        if (systemCodes.has(code)) next.add(code);
      }
    }

    // 一致性：页内 Tab / 操作权限必须带父页面；页面被移除时同步移除其下子项
    for (const code of [...next]) {
      const parent = featureParent.get(code);
      if (parent) next.add(parent);
    }
    for (const [feature, parent] of featureParent) {
      if (!next.has(parent)) next.delete(feature);
    }

    const toAdd = [...next].filter((c) => !cur.has(c));
    const toRemove = [...cur].filter((c) => !next.has(c));

    if (toRemove.length) {
      await conn.query(`DELETE FROM conf_user_menu WHERE user_id = ? AND menu_code IN (?)`, [userId, toRemove]);
    }
    if (toAdd.length) {
      await conn.query(
        `INSERT IGNORE INTO conf_user_menu (user_id, menu_code, created_by) VALUES ?`,
        [toAdd.map((code) => [userId, code, operatorId])],
      );
    }
    const logs: any[][] = [
      // 标记该用户已被手工配置过：之后即使只是取消默认权限，也以实际授权为准
      [userId, '*', 'SAVE', operatorId],
      ...toAdd.map((code) => [userId, code, 'GRANT', operatorId]),
      ...toRemove.map((code) => [userId, code, 'REVOKE', operatorId]),
    ];
    await conn.query(
      `INSERT INTO conf_user_menu_log (user_id, menu_code, action, operator_id) VALUES ?`,
      [logs],
    );
    await conn.commit();
    clearMenuCache(userId);
    return {
      granted: [...next], added: toAdd.length, removed: toRemove.length,
      addedItems: toAdd.map((c) => ({ code: c, title: titleMap.get(c) ?? c })),
      removedItems: toRemove.map((c) => ({ code: c, title: titleMap.get(c) ?? c })),
    };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
