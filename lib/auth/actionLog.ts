import { pool } from '@/lib/db';
import type { SessionUser } from './session';

export type ActionLogInput = {
  operator: SessionUser;
  targetUserId?: number | null;
  targetUsername?: string | null;
  // 登录检查处置类 + 各业务模块增删改类（PRED_*/DRAW_*/USER_*/PERM_*/PLAT_*）
  action: string;
  // 业务模块：prediction/draw/user/permission/platform/login-check/system（用于审计筛选）
  module?: string | null;
  detail?: string | null;
  ip?: string | null;
};

// 后台操作审计（登录检查处置、菜单敏感级别、各业务模块增删改）；使用 pool 直接写，失败不影响主流程时由调用方决定
export async function writeActionLog(input: ActionLogInput, conn?: any) {
  const sql = `INSERT INTO conf_user_action_log
    (operator_id, operator_username, target_user_id, target_username, action, module, detail, ip)
    VALUES (?,?,?,?,?,?,?,?)`;
  const params = [
    input.operator.id,
    input.operator.username,
    input.targetUserId ?? null,
    input.targetUsername ?? null,
    input.action,
    input.module ?? null,
    input.detail ? input.detail.slice(0, 500) : null,
    input.ip ?? null,
  ];
  if (conn) await conn.query(sql, params);
  else await pool.query(sql, params);
}
