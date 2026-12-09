from common import *
import math
D=draws(); n=len(D)
S=[x[2] for x in D]
rep=[0]+[1 if S[i]==S[i-1] else 0 for i in range(1,n)]
print("== (2) 连肖(特肖==上期特肖) 总体 n=",n,"次数",sum(rep),"频率",round(sum(rep)/(n-1),4),"理论",round(1/12,4))
# 距当前
last=max(i for i in range(n) if rep[i]); print("距上次连肖",n-1-last,"期; 上次连肖日期",D[last][0],S[last])
gaps=[];prev=None
for i in range(n):
    if rep[i]:
        if prev is not None: gaps.append(i-prev)
        prev=i
print("连肖间隔 max",max(gaps),"mean",round(sum(gaps)/len(gaps),1),"中位",sorted(gaps)[len(gaps)//2])
run=best=0
for i in range(n):
    run=run+1 if rep[i] else 0; best=max(best,run)
print("最长连续连肖(≥2期以上连开同肖,条数)",best+1,"期同肖")
# A: gap bucket -> next repeat
print("== A 追重肖: 已连续k期未出连肖 -> 下期出连肖概率")
cnt=collections.defaultdict(lambda:[0,0]); g=0
for i in range(1,n-1):
    g=0 if rep[i] else g+1
    b=min(g//5*5,40); cnt[b][0]+=rep[i+1]; cnt[b][1]+=1
for b in sorted(cnt): print(f" gap {b}+: n={cnt[b][1]} P={cnt[b][0]/cnt[b][1]:.3f}")
print("== B 刚出连肖后下期再连肖:",sum(rep[i+1] for i in range(1,n-1) if rep[i]),"/",sum(rep[1:n-1]) and sum(1 for i in range(1,n-1) if rep[i]))
# 排除法: 连肖后1~3期内,上期特肖再出现(第2/3期)?
for k in (1,2,3,5):
    h=t=0
    for i in range(1,n-k):
        if rep[i]: t+=1; h+= S[i] in S[i+1:i+1+k]
    print(f" 连肖后{k}期内同肖再出现 {h}/{t}={h/t:.3f} 理论{1-(11/12)**k:.3f}")
# C: 月底未开肖追
print("== C 月内未开肖(特肖) 到第N期后: 余下是否出现")
bymonth=collections.defaultdict(list)
for d,i,s,z in D: bymonth[(d.year,d.month)].append(s)
for cut in (20,24,26):
  hit=tot=0;exp=0
  for m,L in bymonth.items():
    if len(L)<28: continue
    seen=set(L[:cut]); rest=L[cut:]
    for z in Z:
        if z not in seen:
            tot+=1; hit+= z in rest; exp+=1-(11/12)**len(rest)
  print(f" 前{cut}期未开: 样本{tot} 实际余下出现{hit/tot:.3f} 随机期望{exp/tot:.3f}")
# 本月现状
cm=[x for x in D if x[0].year==2026 and x[0].month==11]
print("== (1)本月",len(cm),"期 特肖次数",collections.Counter(x[2] for x in cm),"未开",[z for z in Z if z not in {x[2] for x in cm}])
cm7=collections.Counter(zz for x in cm for zz in x[3]); print(" 本月7码生肖次数",dict(cm7),"全未出",[z for z in Z if z not in cm7])
# 特肖 全局冷热独立性: 近30期出现次数 -> 下期出现概率
print("== 冷热(近30期特肖出现次数->下期是该肖)")
bk=collections.defaultdict(lambda:[0,0])
for i in range(30,n-1):
    c=collections.Counter(S[i-30:i])
    for z in Z: bk[min(c[z],6)][0]+= S[i]==z; bk[min(c[z],6)][1]+=1
for k in sorted(bk): print(f" 出现{k}次 n={bk[k][1]} P={bk[k][0]/bk[k][1]:.4f} (1/12=.0833)")
