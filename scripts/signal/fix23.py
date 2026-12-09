q=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\lib\analysis\focus.ts'
s=open(q,encoding='utf-8').read()
s=s.replace("  const gaps = rep.slice(1).map((v, i) => v - rep[i]);","""  const gaps = rep.slice(1).map((v, i) => v - rep[i]);
  // 最大间隔对应的“结束连肖”那一期（并列取最近一次）
  let gmIdx = -1, gmVal = 0;
  gaps.forEach((g, i) => { if (g >= gmVal) { gmVal = g; gmIdx = rep[i + 1]; } });""",1)
s=s.replace("    gapMax: sorted.length ? sorted[sorted.length - 1] : null,","    gapMax: sorted.length ? sorted[sorted.length - 1] : null,\n    gapMaxDate: gmIdx >= 0 ? draws[gmIdx].date : null,",1)
open(q,'w',encoding='utf-8').write(s)
p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("gapMax: number | null; maxRun: number;","gapMax: number | null; gapMaxDate: string | null; maxRun: number;",1)
i=s.index('<Mini bg="#e3f0fd" fg="#1565c0" label="最长连开同肖"'); j=s.index("\n",i)
s=s[:j+1]+'''                <Mini bg="#e3f0fd" fg="#1565c0" label="历史最大间隔" value={`${rp.gapMax} 期`} hint={rp.gapMaxDate ? `截止 ${rp.gapMaxDate}` : undefined} />\n'''+s[j+1:]
open(p,'w',encoding='utf-8').write(s)
