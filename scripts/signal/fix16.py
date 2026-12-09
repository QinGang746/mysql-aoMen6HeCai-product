import re
p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index("function Mini("); b=s.index("function RideTag")
s=s[:a]+'''function Mini({ label, value, hint, bg, fg }: { label: string; value: string; hint?: string; bg: string; fg: string }) {
  return (
    <Box sx={{ px: 1.25, py: 0.5, borderRadius: 1.5, bgcolor: bg, width: 190, height: 74, boxSizing: 'border-box' }}>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.85, lineHeight: 1.4 }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color: fg, lineHeight: 1.4 }}>{value}</Typography>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.8, lineHeight: 1.4, whiteSpace: 'nowrap' }}>{hint ?? '\u00a0'}</Typography>
    </Box>
  );
}

'''+s[b:]
a=s.index('<Mini bg="#e3f0fd"'); b=s.index("              </Box>",a)
s=s[:a]+'''<Mini bg="#e3f0fd" fg="#1565c0" label="历史连肖次数" value={`${rp.count} 次`} hint={`占 ${rp.pct}%（理论 8.33%）`} />
                <Mini bg="#e3f0fd" fg="#1565c0" label="间隔 平均 / 中位" value={`${rp.gapAvg} / ${rp.gapMedian} 期`} hint="两次连肖之间相隔的期数" />
                <Mini bg="#e3f0fd" fg="#1565c0" label="最长连开同肖" value={`${rp.maxRun} 期`} hint={rp.maxRunZodiac ? `${rp.maxRunDate} ${rp.maxRunZodiac}` : undefined} />
'''+s[b:]
open(p,'w',encoding='utf-8').write(s)
