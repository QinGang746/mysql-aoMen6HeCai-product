export const COLOR_HEX: Record<string, string> = { 红: '#e53935', 蓝: '#1e88e5', 绿: '#43a047' };

// 波色浅色系（全站号码 chip / 生肖药丸 / 波色标签统一配色）：浅底 + 深字
export const SOFT_HEX: Record<string, { bg: string; fg: string }> = {
  '红': { bg: '#f2a0a0', fg: '#7a2430' },
  '蓝': { bg: '#86c5e8', fg: '#12406b' },
  '绿': { bg: '#96d6a6', fg: '#1d5c30' },
};
export const softOf = (color: string | undefined) => SOFT_HEX[color ?? ''] ?? null;

export function intParam(v: string | null, def: number, min = 1, max = 1000) {
  const n = parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def;
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

export function errorJson(e: unknown) {
  console.error(e);
  return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
}
