p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index('            <Card title="连肖（特肖与上一期相同）"')
b=s.index("              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>\n                <Mini",a)
new='''            <Card title="连肖（特肖与上一期相同）" sub="用进度条对比：当前距离上次连肖已过多久，与历史平均间隔、最大间隔的关系">
              <Box sx={{ position: 'relative', height: 28, bgcolor: '#eef1f5', borderRadius: 1, mb: 0.5 }}>
                <Box sx={{ position: 'absolute', inset: 0, width: `${Math.min(100, (since / Math.max(rp.gapMax ?? 1, 1)) * 100)}%`, bgcolor: '#90caf9', borderRadius: 1 }} />
                <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: `${Math.min(100, (avg / Math.max(rp.gapMax ?? 1, 1)) * 100)}%`, borderLeft: '2px dashed #e65100' }} />
                <Typography sx={{ position: 'absolute', left: 8, top: 4, fontSize: 13, fontWeight: 700 }}>当前已过 {since} 期</Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'text.secondary', mb: 2 }}>
                <span>0</span><span style={{ color: '#e65100' }}>橙线 = 平均间隔 {rp.gapAvg} 期</span><span>最大间隔 {rp.gapMax} 期</span>
              </Box>
'''
s=s[:a]+new+s[b:]
open(p,'w',encoding='utf-8').write(s)
