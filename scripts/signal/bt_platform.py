from common import *
import math, statistics as st
D=draws(); sp={d:s for d,i,s,z in D}
P=[r for r in preds() if r[3]=='9肖' and r[6]!='待开奖' and r[0] in sp]
def zs(pc): 
    out=[];[out.append(c) for c in pc if c in Z and c not in out]; return out
ser=collections.defaultdict(list)
for d,p,ch,t,pc,k,h in sorted(P,key=lambda r:r[0]): ser[(p,ch)].append((d,h=='命中',zs(pc)))
print("9肖渠道数",len(ser),"天数",len({r[0] for r in P}))
def daycluster(samples,base):  # samples: list of (date,outcome) ; 按日聚合
    by=collections.defaultdict(list)
    for d,o in samples: by[d].append(o)
    m=[sum(v)/len(v) for v in by.values()]
    if len(m)<2: return len(samples),len(m),None,None,None
    mean=sum(m)/len(m); se=st.stdev(m)/math.sqrt(len(m))
    return len(samples),len(m),mean,(mean-base)/se if se else 0,se
# D/E: 连中k / 连断k -> 次日命中 (日聚合, 基线0.75)
print("== D/E 渠道连中/连断k期 -> 次日9肖命中率(基线.75) [n条, n天, 命中率, z]")
res=collections.defaultdict(list)
for k_,s in ser.items():
    for i in range(1,len(s)):
        last=s[i-1][1]; n_=0
        for j in range(i-1,-1,-1):
            if s[j][1]==last: n_+=1
            else: break
        res[(last,n_)].append((s[i][0],s[i][1]))
for last in (True,False):
    for n_ in (1,2,3,4,5,6,8,10,12):
        key=(last,n_)
        if key in res and n_>=1:
            r=daycluster(res[key],0.75)
            print(' ','连中' if last else '连断',n_,r[0],r[1],None if r[2] is None else round(r[2],3),None if r[3] is None else round(r[3],1))
# >=N 累计
for last,name in ((True,'连中'),(False,'连断')):
    for N in (3,4,5,8):
        smp=[x for (l,n_),v in res.items() if l==last and n_>=N for x in v]
        r=daycluster(smp,0.75); print(' ',name,'>=',N,r[0],r[1],round(r[2],3) if r[2] is not None else None, round(r[3],1) if r[3] is not None else None)
# 共识热度: 每日各肖被多少渠道选中 vs 特肖
print("== 共识: 当日各肖被选票数排名 -> 特肖落点(12肖按票数排序,理论每名1/12)")
byd=collections.defaultdict(list)
for d,p,ch,t,pc,k,h in P: byd[d].append(zs(pc))
rank=collections.Counter(); nd=0
for d,L in byd.items():
    c=collections.Counter(z for l in L for z in l)
    order=sorted(Z,key=lambda z:(-c[z],z))
    rank[order.index(sp[d])+1]+=1; nd+=1
print(' 天数',nd,{k:round(rank[k]/nd,3) for k in range(1,13)})
top9=sum(rank[k] for k in range(1,10))/nd; print(' 共识前9命中率',round(top9,3),'基线.75; 共识最冷3肖含特肖',round(sum(rank[k] for k in (10,11,12))/nd,3),'基线.25')
# 精杀+连中开车(≥3连中渠道) 共识排除
print("== 9肖排除法: 仅用'连中>=3'渠道投票, 或仅用'近期9肖命中率高'渠道, 最冷3肖含特肖")
cnt=collections.Counter();nd=0;ex=collections.Counter()
by2=collections.defaultdict(list)
for k_,s in ser.items():
    for i in range(3,len(s)):
        if all(x[1] for x in s[i-3:i]): by2[s[i][0]].append(s[i][2])
for d,L in by2.items():
    if len(L)<5: continue
    c=collections.Counter(z for l in L for z in l); order=sorted(Z,key=lambda z:(-c[z],z))
    nd+=1; ex['cold3']+= sp[d] in order[9:]; ex['cold1']+=sp[d]==order[11]
print(' 天数',nd,'冷3含特肖',round(ex['cold3']/nd,3),'(基线.25) 最冷1肖=特肖',round(ex['cold1']/nd,3),'(基线.083)')
# F 位置穴: 独家9肖 列表位置
print("== F 位置: 独家渠道 特肖在列表第几位(只算命中)")
pos=collections.Counter(); tot=0
S2=[(p,ch) for (p,ch) in ser if p=='独家']; print(' 独家渠道',S2)
for k_ in S2:
    for d,h,l in ser[k_]:
        if h: pos[l.index(sp[d])+1]+=1; tot+=1
print(' ',{k:round(pos[k]/tot,3) for k in sorted(pos)},'n=',tot,'理论各1/9=.111')
# 位置连断: 某位置连续k天没开 -> 次日该位置开(条件命中)
for k_ in S2[:1]:
    s=ser[k_]; run=collections.Counter(); st_=collections.defaultdict(lambda:[0,0]); miss=[0]*9
    for d,h,l in s:
        if h:
            p_=l.index(sp[d])
            for q in range(9):
                b=min(miss[q],12)//3*3; st_[b][0]+= (q==p_); st_[b][1]+=1
            for q in range(9): miss[q]= 0 if q==p_ else miss[q]+1
    print(' 位置连断(期)->次期该位置开(条件于命中):',{b:(v[1],round(v[0]/v[1],3)) for b,v in sorted(st_.items())},'基线.111')
