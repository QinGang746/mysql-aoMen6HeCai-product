q=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\lib\analysis\focus.ts'
s=open(q,encoding='utf-8').read()
s=s.replace("""  let maxRun = 1, r = 1;
  for (let i = 1; i < n; i++) { r = draws[i].zodiac === draws[i - 1].zodiac ? r + 1 : 1; if (r > maxRun) maxRun = r; }
  const lastIdx""","""  let maxRun = 1, r = 1, maxEnd = 0;
  for (let i = 1; i < n; i++) { r = draws[i].zodiac === draws[i - 1].zodiac ? r + 1 : 1; if (r >= maxRun && r > 1) { maxRun = r; maxEnd = i; } }
  const recent = draws.slice(-36).map((d, k, arr) => ({
    date: d.date, issue: d.issue, zodiac: d.zodiac,
    rep: (k > 0 ? arr[k - 1].zodiac : draws[n - 37]?.zodiac) === d.zodiac,
  }));
  const lastIdx""",1)
s=s.replace("    maxRun,\n  };","    maxRun, maxRunZodiac: draws[maxEnd]?.zodiac ?? null, maxRunDate: draws[maxEnd]?.date ?? null, recent,\n  };",1)
open(q,'w',encoding='utf-8').write(s)

p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("gapMax: number | null; maxRun: number;","gapMax: number | null; maxRun: number; maxRunZodiac: string | null; maxRunDate: string | null;\n    recent: { date: string; issue: string; zodiac: string; rep: boolean }[];",1)
a=s.index('            <Card title="连肖（特肖与上一期相同）"'); b=s.index("            </Card>",a)+len("            </Card>")
new='''            <Card title="连肖（特肖与上一期相同）" sub="最近 36 期特肖，从左到右由旧到新；橙色格 = 该期与上一期同肖（连肖），最后一格是最新一期">
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
                {rp.recent.map((d, i) => {
                  const last = i === rp.recent.length - 1;
                  return (
                    <Tooltip key={d.date} title={`${d.date} 第${d.issue}期${d.rep ? '（连肖）' : ''}`}>
                      <Box sx={{ width: 42, py: 0.4, textAlign: 'center', borderRadius: 1, border: last ? '2px solid #1976d2' : '1px solid #dde3ec',
                        bgcolor: d.rep ? '#ffb74d' : '#fff', color: d.rep ? '#5d3200' : '#333' }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2 }}>{d.zodiac}</Typography>
                        <Typography sx={{ fontSize: 10, opacity: 0.65, lineHeight: 1.2 }}>{d.issue}</Typography>
                      </Box>
                    </Tooltip>
                  );
                })}
              </Box>
              <Typography sx={{ fontSize: 13, mb: 1.5 }}>
                距上次连肖已过 <b style={{ color: '#e65100' }}>{since}</b> 期（历史平均间隔 {rp.gapAvg} 期，最大 {rp.gapMax} 期）
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                <Mini bg="#e3f0fd" fg="#1565c0" label="历史连肖次数" value={`${rp.count} 次`} hint={`占 ${rp.pct}%（理论 8.33%）`} />
                <Mini bg="#e8f5e9" fg="#2e7d32" label="间隔 平均 / 中位" value={`${rp.gapAvg} / ${rp.gapMedian} 期`} />
                <Mini bg="#fff3e0" fg="#e65100" label="最长连开同肖" value={`${rp.maxRun} 期`} hint={rp.maxRunZodiac ? `${rp.maxRunDate} ${rp.maxRunZodiac}` : undefined} />
              </Box>
              <Note>回测：连肖后下一期同肖再出只有 3.7%（理论 8.3%）；“很久没连肖就会连”没有数据支持。</Note>
            </Card>'''
s=s[:a]+new+s[b:]
s=s.replace("function RideTag","""function Mini({ label, value, hint, bg, fg }: { label: string; value: string; hint?: string; bg: string; fg: string }) {
  return (
    <Box sx={{ px: 1.25, py: 0.5, borderRadius: 1.5, bgcolor: bg, minWidth: 120 }}>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.85 }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color: fg, lineHeight: 1.3 }}>
        {value}{hint && <span style={{ fontSize: 11, fontWeight: 400, marginLeft: 6, opacity: 0.8 }}>（{hint}）</span>}
      </Typography>
    </Box>
  );
}

function RideTag""",1)
open(p,'w',encoding='utf-8').write(s)
