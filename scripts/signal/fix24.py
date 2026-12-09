p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("<Box sx={{ position: 'relative', height: 18, mb: 2, fontSize: 11 }}>","<Box sx={{ position: 'relative', height: 38, mb: 2, fontSize: 11 }}>",1)
s=s.replace("<span style={{ position: 'absolute', left: 0, color: '#667', whiteSpace: 'nowrap' }}>最小间隔 0</span>","<span style={{ position: 'absolute', left: 0, top: 19, color: '#667', whiteSpace: 'nowrap' }}>最小间隔 0</span>",1)
s=s.replace("<span style={{ position: 'absolute', right: 0, color: '#667', whiteSpace: 'nowrap' }}>最大间隔","<span style={{ position: 'absolute', right: 0, top: 19, color: '#667', whiteSpace: 'nowrap' }}>最大间隔",1)
open(p,'w',encoding='utf-8').write(s)
