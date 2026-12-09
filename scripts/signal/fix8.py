r=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\api\platform\focus\route.ts'
s=open(r,encoding='utf-8').read()
s=s.replace("""    const channels = [...chans.values()].map((c) => ({
      id: c.pid, type: c.t, platform: c.p, channel: c.c ?? '', content: c.content, ...streakOf""","""    const riskRows = ids.length ? await query<any>('SELECT id, ai_04_fengxian_dengji risk FROM platform_info WHERE id IN (?)', [ids]) : [];
    const riskBy = new Map<number, string | null>(riskRows.map((x) => [x.id, x.risk]));
    const channels = [...chans.values()].map((c) => ({
      id: c.pid, type: c.t, platform: c.p, channel: c.c ?? '', risk: riskBy.get(c.pid) ?? null, content: c.content, ...streakOf""",1)
open(r,'w',encoding='utf-8').write(s)
p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("id: number; type: string; platform: string; channel: string; content: string;","id: number; type: string; platform: string; channel: string; risk: string | null; content: string;",1)
# 3-state sort: desc -> asc -> none
s=s.replace("setSort((v) => (v && v.key === k ? { key: k, dir: (-v.dir) as 1 | -1 } : { key: k, dir: -1 }))","setSort((v) => (!v || v.key !== k ? { key: k, dir: -1 } : v.dir === -1 ? { key: k, dir: 1 } : null))",1)
s=s.replace("<TableCell>渠道</TableCell>","<TableCell width={110}>平台</TableCell><TableCell>栏目/帖子</TableCell>",1)
s=s.replace("<TableCell width={150}>当日预测</TableCell>","<TableCell width={150}>当日预测</TableCell><TableCell align=\"center\" width={90}>AI风险评估</TableCell>",1)
s=s.replace("""<TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.platform}<span style={{ color: '#888', fontWeight: 400 }}> · {r.channel}</span></TableCell>""","""<TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.platform}</TableCell>
                            <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.channel}</TableCell>""",1)
s=s.replace("<TableCell sx={{ letterSpacing: 1, color: '#333' }}>{r.content}</TableCell>","""<TableCell sx={{ letterSpacing: 1, color: '#333' }}>{r.content}</TableCell>
                            <TableCell align="center">{r.risk ? <span style={{ padding: '1px 8px', borderRadius: 10, fontSize: 12, background: RISK[r.risk]?.bg ?? '#eef1f5', color: RISK[r.risk]?.fg ?? '#6b7788' }}>{r.risk}</span> : <span style={{ color: '#aaa' }}>-</span>}</TableCell>""",1)
s=s.replace("colSpan={6}","colSpan={8}")
s=s.replace("const TYPE_ORDER =","""const RISK: Record<string, { bg: string; fg: string }> = {
  低风险: { bg: '#e3f2e6', fg: '#2e7d32' },
  中风险: { bg: '#fdf0cf', fg: '#9a6a00' },
  高风险: { bg: '#fde0e0', fg: '#a1262b' },
};
const TYPE_ORDER =""",1)
open(p,'w',encoding='utf-8').write(s)
