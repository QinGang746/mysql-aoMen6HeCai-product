p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("每 5 期一小格、每 10 期一大格","每 1 期一小格、每 10 期一大格",1)
s=s.replace("Array.from({ length: Math.floor(SCALE / 5) + 1 }, (_, i) => i * 5)","Array.from({ length: SCALE + 1 }, (_, i) => i)",1)
s=s.replace("height: v % 10 === 0 ? 9 : 5, bgcolor: '#5f6b7a', opacity: v % 10 === 0 ? 0.85 : 0.55","height: v % 10 === 0 ? 9 : 4, bgcolor: '#5f6b7a', opacity: v % 10 === 0 ? 0.85 : 0.5",1)
open(p,'w',encoding='utf-8').write(s)
