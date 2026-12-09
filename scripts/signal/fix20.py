p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index("              <Box sx={{ position: 'relative', height: 28, bgcolor: '#eef1f5'")
b=s.index("              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>",a)
new='''              {(() => {
                const SCALE = Math.max(100, rp.gapMax ?? 0, since); // 进度条满格 = 100 期
                const pos = (v: number) => `${Math.min(100, (v / SCALE) * 100)}%`;
                return (<>
                  <Box sx={{ position: 'relative', height: 28, bgcolor: '#eef1f5', borderRadius: 1, mb: 0.5 }}>
                    <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: pos(since), bgcolor: '#90caf9', borderRadius: 1 }} />
                    <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(avg), borderLeft: '2px dashed #e65100' }} />
                    <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(rp.gapMax ?? 0), borderLeft: '2px solid #d32f2f' }} />
                    <Typography sx={{ position: 'absolute', left: 8, top: 4, fontSize: 13, fontWeight: 700 }}>当前已过 {since} 期</Typography>
                  </Box>
                  <Box sx={{ position: 'relative', height: 18, mb: 2, fontSize: 11 }}>
                    <span style={{ position: 'absolute', left: 0, color: '#667' }}>0</span>
                    <span style={{ position: 'absolute', left: pos(avg), transform: 'translateX(-50%)', color: '#e65100', whiteSpace: 'nowrap' }}>橙线 = 平均间隔 {rp.gapAvg} 期</span>
                    <span style={{ position: 'absolute', left: pos(rp.gapMax ?? 0), transform: 'translateX(-50%)', color: '#d32f2f', whiteSpace: 'nowrap' }}>红线 = 最大间隔 {rp.gapMax} 期</span>
                    <span style={{ position: 'absolute', right: 0, color: '#667' }}>{SCALE}</span>
                  </Box>
                </>);
              })()}
'''
s=s[:a]+new+s[b:]
s=s.replace("与历史平均间隔、最大间隔的关系","与历史平均间隔（橙线）、最大间隔（红线）的关系；进度条满格 = 100 期",1)
open(p,'w',encoding='utf-8').write(s)
