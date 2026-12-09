import re
p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("color: '#d32f2f', fontWeight: 600, mb: 0.75","color: '#d32f2f', mb: 0.75",1)
s=s.replace("function Card({ title, sub, tip, children }: { title: string; sub?: string;","function Card({ title, sub, subColor, tip, children }: { title: string; sub?: string; subColor?: string;",1)
s=s.replace("<Typography sx={{ color: 'text.secondary', fontSize: 12, mb: 1.5 }}>{sub}</Typography>","<Typography sx={{ color: subColor ?? 'text.secondary', fontSize: 12, mb: 1.5 }}>{sub}</Typography>",1)
tip='''<Card title="9肖当日共识" subColor="#d32f2f" tip="回测（251 天）：共识前 9 名含特肖 79.7%（基线 75%）；最冷 3 肖含特肖 20.3%（基线 25%）。方向合理，但优势仅约 3~5 个百分点，样本还不够稳。" sub='''
s=s.replace('<Card title="9肖当日共识" sub=',tip,1)
s=re.sub(r"\n\s*<Note>回测（251 天）[^\n]*</Note>","",s,count=1)
open(p,'w',encoding='utf-8').write(s)
