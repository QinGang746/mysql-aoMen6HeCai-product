export type Role = 'super_admin' | 'admin' | 'user';

// 角色等级：高等级可以修改低等级用户的菜单权限
export const ROLE_RANK: Record<Role, number> = { super_admin: 3, admin: 2, user: 1 };

export function roleRank(role?: string | null) {
  return ROLE_RANK[(role ?? 'user') as Role] ?? 0;
}
