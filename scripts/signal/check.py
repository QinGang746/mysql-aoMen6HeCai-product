from common import *
D=draws(); sp={d:s for d,i,s,z in D}
P=preds()
print(len(D),D[-1][:3])
print('pending by date',collections.Counter(r[0] for r in P if r[6]=='待开奖').most_common(3))
print('latest pred date',max(r[0] for r in P))
# verify hit口径: 9肖 hit iff special zodiac in content
ok=bad=0;ex=[]
for d,p,ch,t,pc,k,h in P:
    if t=='9肖' and h!='待开奖' and d in sp:
        calc='命中' if sp[d] in pc else '未命中'
        if calc==h: ok+=1
        else: bad+=1; ex.append((d,pc,sp[d],h))
print('9肖 verify',ok,bad,ex[:3])
print(collections.Counter(len(set(c for c in r[4] if c in Z)) for r in P if r[3]=='9肖').most_common(4))
print([ (r[1],r[2],r[4],r[5]) for r in P if r[3]=='9肖'][:3])
