from common import *
cur=conn().cursor()
cur.execute("select draw_date,special_number,special_zodiac,special_color,special_wuxing from draw_history where status=1 order by draw_date,id")
R=cur.fetchall(); n=len(R)
JIA=set('牛马羊鸡狗猪')
def attrs(num,z,c,w):
    return {'特肖':z,'波色':c,'五行':w,'大小':'大' if num>=25 else '小','单双':'单' if num%2 else '双',
            '家野':'家' if z in JIA else '野','头数':str(num//10),'尾数':str(num%10),'合数':str((num//10+num%10)),
            '大小单双':('大' if num>=25 else '小')+('单' if num%2 else '双')}
A=[attrs(*r[1:]) for r in R]
print("期数",n,"最新",R[-1][0])
for key in ['波色','大小','单双','家野','五行','头数','尾数','合数','特肖']:
    seq=[a[key] for a in A]; vals=sorted(set(seq)); base={v:seq.count(v)/n for v in vals}
    # 当前: 连开 & 各值遗漏
    run=1
    while run<n and seq[-1-run]==seq[-1]: run+=1
    miss={v:next((i for i in range(n) if seq[-1-i]==v),n) for v in vals}
    mx=0;r=1
    for i in range(1,n):
        r=r+1 if seq[i]==seq[i-1] else 1; mx=max(mx,r)
    print(f"\n[{key}] 频率",{v:round(base[v],3) for v in vals})
    print(f"  当前连开 {seq[-1]}×{run}（历史最长连开{mx}）; 当前遗漏期数",dict(sorted(miss.items(),key=lambda x:-x[1])[:5]))
    # 回测: 某值遗漏>=g 期后 下期出现率 vs 基线 (分桶)
    bk=collections.defaultdict(lambda:[0,0,0.0])
    gap={v:0 for v in vals}
    for i in range(n-1):
        for v in vals:
            gap[v]= 0 if seq[i]==v else gap[v]+1
            g=gap[v]
            b=0 if g<3 else 1 if g<6 else 2 if g<10 else 3 if g<15 else 4
            if len(vals)<=5 or g>=0:
                bk[b][0]+= seq[i+1]==v; bk[b][1]+=1; bk[b][2]+=base[v]
    print("  遗漏分桶(0-2,3-5,6-9,10-14,15+) 下期出现率/期望:",{b:(v[1],round(v[0]/v[1],3),round(v[2]/v[1],3)) for b,v in sorted(bk.items()) if v[1]>30})
    # 连开k后 下期仍同值
    if len(vals)<=5:
        c=collections.defaultdict(lambda:[0,0]);r=1
        for i in range(1,n-1):
            r=r+1 if seq[i]==seq[i-1] else 1
            c[min(r,6)][0]+= seq[i+1]==seq[i]; c[min(r,6)][1]+=1
        print("  连开k期后下期同值:",{k:(v[1],round(v[0]/v[1],3)) for k,v in sorted(c.items())},"随机≈",round(sum(b*b for b in base.values()),3))
# 本月
m=[(r,a) for r,a in zip(R,A) if r[0].year==2026 and r[0].month==11]
print("\n本月",len(m),"期 特码:",[r[1] for r,a in m])
for key in ['特肖','波色','五行','大小','单双','家野']:
    c=collections.Counter(a[key] for r,a in m); print(" ",key,dict(c))
