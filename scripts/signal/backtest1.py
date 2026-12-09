import pymysql, collections, random
c=pymysql.connect(host='localhost',user='root',password='Ab123456',db='lottery',charset='utf8mb4')
cur=c.cursor()
cur.execute("select draw_date,platform_name,channel_name,predict_type,prediction_content,hit_result from prediction_record where deleted_at is null and hit_result<>'待开奖'")
rows=cur.fetchall()
base={'9肖':9/12,'8肖':8/12,'7肖':7/12,'6肖':6/12,'4肖':4/12,'2肖':2/12}
print("== 整体命中率 vs 随机基线(按肖数)")
agg=collections.defaultdict(lambda:[0,0])
for d,p,ch,t,pc,h in rows:
    agg[t][0]+= h=='命中'; agg[t][1]+=1
for t,(a,b) in agg.items(): print(t,b,round(a/b,4),'基线',round(base.get(t,0),4) if t in base else '-')
# 信号检验：9肖 渠道近N期命中率(截止昨日) -> 今日命中
for T in ['9肖','7肖','6肖','4肖']:
    ser=collections.defaultdict(list)
    for d,p,ch,t,pc,h in sorted(rows,key=lambda r:r[0]):
        if t==T: ser[(p,ch)].append((d,h=='命中'))
    bucket=collections.defaultdict(lambda:[0,0]); streak=collections.defaultdict(lambda:[0,0])
    for k,s in ser.items():
        for i in range(10,len(s)):
            r=sum(x[1] for x in s[i-10:i])/10
            b=min(int(r*5),4); bucket[b][0]+=s[i][1]; bucket[b][1]+=1
            # 连中/连挂
            n=0; last=s[i-1][1]
            for j in range(i-1,-1,-1):
                if s[j][1]==last: n+=1
                else: break
            key=('连中' if last else '连挂',min(n,5)); streak[key][0]+=s[i][1]; streak[key][1]+=1
    print("==",T,"近10期命中率分桶 -> 次期命中率")
    for b in sorted(bucket): print(' 桶',b/5,bucket[b][1],round(bucket[b][0]/bucket[b][1],4))
    print(" 连中/连挂->次期:",{k:(v[1],round(v[0]/v[1],3)) for k,v in sorted(streak.items())})
