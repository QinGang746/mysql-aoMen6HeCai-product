import { checkHosts } from '@/lib/sync/health';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';

// 检查上游地址是否可用（只读）
export async function GET() {
  try {
    const auth = await requireApiAuth(['admin.sync']);
    if (!auth.ok) return auth.res;
    return json({ hosts: await checkHosts() });
  }
  catch (e) { return errorJson(e); }
}
