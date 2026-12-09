import { postJson } from '@/lib/sync/upstream';
import { SYNC_CONFIG } from '@/lib/sync/config';

// 检查每个候选地址：能否返回最新一期，并记录耗时。不写库。
export async function checkHosts() {
  return Promise.all(SYNC_CONFIG.hosts.map(async (h) => {
    try {
      const r = await postJson(h.url, '/kj', { g: SYNC_CONFIG.game, s: 1 }, 15_000);
      let latest: string | null = null;
      let ok = r.status === 200;
      try {
        const j = JSON.parse(r.body);
        if (Array.isArray(j?.data) && j.data[0]) latest = `${j.data[0].qishu}期 ${j.data[0].date}`;
        else ok = false;
      } catch { ok = false; }
      return { name: h.name, url: h.url, ok, http: r.status, ms: r.ms, latest, checkedAt: new Date().toISOString() };
    } catch (e) {
      return { name: h.name, url: h.url, ok: false, http: 0, ms: 0, latest: null,
               error: e instanceof Error ? e.message : String(e), checkedAt: new Date().toISOString() };
    }
  }));
}
