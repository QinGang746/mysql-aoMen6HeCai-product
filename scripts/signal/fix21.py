p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("""                    <Typography sx={{ position: 'absolute', left: 8, top: 4, fontSize: 13, fontWeight: 700 }}>当前已过 {since} 期</Typography>
                  </Box>""","""                    <Typography sx={{ position: 'absolute', left: 8, top: 2, fontSize: 13, fontWeight: 700 }}>当前已过 {since} 期</Typography>
                    {/* 直尺刻度：贴着内侧下边框，每 5 期一小格、每 10 期一大格 */}
                    {Array.from({ length: Math.floor(SCALE / 5) + 1 }, (_, i) => i * 5).map((v) => (
                      <Box key={v} sx={{ position: 'absolute', bottom: 0, left: pos(v), width: '1px', height: v % 10 === 0 ? 9 : 5, bgcolor: '#5f6b7a', opacity: v % 10 === 0 ? 0.85 : 0.55 }} />
                    ))}
                  </Box>""",1)
s=s.replace("""<span style={{ position: 'absolute', left: 0, color: '#667' }}>0</span>""","""<span style={{ position: 'absolute', left: 0, color: '#667', whiteSpace: 'nowrap' }}>最小间隔 0</span>""",1)
s=s.replace("""<span style={{ position: 'absolute', right: 0, color: '#667' }}>{SCALE}</span>""","""<span style={{ position: 'absolute', right: 0, color: '#667', whiteSpace: 'nowrap' }}>最大间隔 {SCALE}</span>""",1)
s=s.replace("红线 = 最大间隔 {rp.gapMax} 期","红线 = 历史最大间隔 {rp.gapMax} 期",1)
s=s.replace("橙线 = 平均间隔","橙虚线 = 平均间隔",1)
open(p,'w',encoding='utf-8').write(s)
