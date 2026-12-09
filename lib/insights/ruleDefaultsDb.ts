// 系统版重点关注：阈值默认值快照（conf_insight_default 单行表）。
// 表为空 → 回退代码内置默认值；如果有快照 → 以快照覆盖代码默认，缺的键仍用代码默认。
import { pool, query } from '@/lib/db';
import { DEFAULT_INSIGHT_RULES, DEFAULT_SENSITIVITY } from '@/lib/insights';
import { DEFAULT_GRADE_BOUNDS, parseGradeBounds, type GradeBounds } from './signal';
import { EXTRA_SYS_RULES, STREAK_TYPE_RULES } from './sysRules';

export type RuleDefaultItem = { key: string; threshold: number; enabled: boolean };
export type RuleDefaults = { rules: RuleDefaultItem[]; sensitivity: string; gradeBounds: GradeBounds };

export function buildCodeDefaults(): RuleDefaults {
  const rules: RuleDefaultItem[] = [
    ...DEFAULT_INSIGHT_RULES.map((r) => ({ key: r.key, threshold: r.threshold, enabled: r.enabled })),
    ...EXTRA_SYS_RULES.map((e) => ({ key: e.key, threshold: e.key === 'contrarian.signalsOnly' ? 1 : e.def, enabled: true })),
    ...STREAK_TYPE_RULES.flatMap((t) => [
      { key: t.key, threshold: t.hit, enabled: true },
      { key: `${t.key}.miss`, threshold: t.miss, enabled: true },
    ]),
  ];
  return { rules, sensitivity: DEFAULT_SENSITIVITY, gradeBounds: DEFAULT_GRADE_BOUNDS };
}

/** 读取默认值快照；表未建/为空/坏 JSON 时回退代码默认值。 */
export async function loadRuleDefaults(): Promise<RuleDefaults> {
  const code = buildCodeDefaults();
  try {
    const rows = await query<{ payload_json: string }>(
      `SELECT payload_json FROM conf_insight_default WHERE id = 1`,
    );
    if (!rows.length) return code;
    const p = JSON.parse(rows[0].payload_json) as Partial<RuleDefaults>;
    const map = new Map(code.rules.map((r) => [r.key, r]));
    if (Array.isArray(p.rules)) {
      for (const x of p.rules) {
        if (!x || typeof x.key !== 'string' || x.key === 'consensus.divergence') continue;
        const t = Number(x.threshold);
        if (!map.has(x.key) || !Number.isInteger(t) || t < 0 || t > 999) continue;
        map.set(x.key, { key: x.key, threshold: t, enabled: x.enabled !== false });
      }
    }
    const sensitivity = p.sensitivity === 'low' || p.sensitivity === 'high' ? p.sensitivity : code.sensitivity;
    const bounds = p.gradeBounds
      ? parseGradeBounds(JSON.stringify(p.gradeBounds))
      : code.gradeBounds;
    return { rules: [...map.values()], sensitivity, gradeBounds: bounds };
  } catch {
    return code;
  }
}

/** 保存默认值快照（不影响当前生效配置）。 */
export async function saveRuleDefaults(d: RuleDefaults, operatorId: number | null): Promise<void> {
  await pool.query(
    `INSERT INTO conf_insight_default (id, payload_json, updated_by)
     VALUES (1, ?, ?)
     ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), updated_by = VALUES(updated_by)`,
    [JSON.stringify({ rules: d.rules, sensitivity: d.sensitivity, gradeBounds: d.gradeBounds }), operatorId],
  );
}
