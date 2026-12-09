p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("<Paper variant=\"outlined\" sx={{ px: 2, py: 1, mb: 2, bgcolor: '#fafcff' }}>\n            <Typography sx={{ fontSize: 13 }}>","<Paper variant=\"outlined\" sx={{ px: 2, py: 1, mb: 2, bgcolor: '#fff6e0', borderColor: '#f0d58c', '& b': { color: '#c62828' } }}>\n            <Typography sx={{ fontSize: 13, color: '#5d4a1a' }}>",1)
open(p,'w',encoding='utf-8').write(s)
