// 进程内 TTL 缓存（挂在 globalThis，dev HMR 多 bundle 共享；多实例部署时各实例独立，TTL 内可接受）。
// 用途：缓存重查询/重计算结果（信号快照、dayNav、规则、号码表、聚合统计），避免每次请求全表扫描。
const g = globalThis as unknown as { __ttlCache?: Map<string, { v: unknown; exp: number }> };
const store: Map<string, { v: unknown; exp: number }> = (g.__ttlCache ??= new Map());

/** 命中直接返回；否则执行 fn 并缓存 ttlMs。fn 抛错不缓存。 */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.exp > now) return hit.v as T;
  const v = await fn();
  store.set(key, { v, exp: now + ttlMs });
  // 简单防膨胀：超过 2000 项时清掉已过期的
  if (store.size > 2000) for (const [k, x] of store) if (x.exp <= now) store.delete(k);
  return v;
}

/** 失效：不传前缀清空全部；传前缀只清以 prefix 开头的键 */
export function cacheInvalidate(prefix?: string) {
  if (!prefix) { store.clear(); return; }
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
}
