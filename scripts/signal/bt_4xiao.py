from common import *
import math,statistics as st
cur=conn().cursor()
cur.execute("select source_sheet,predict_type,hit_result,count(*) from prediction_record where deleted_at is null and hit_result<>'待开奖' group by 1,2,3 order by 1,2,3")
agg=collections.defaultdict(dict)
for s,t,h,c in cur.fetchall(): agg[(s,t)][h]=c
for k,v in agg.items():
    a,b=v.get('命中',0),v.get('未命中',0); print(k,a+b,round(a/(a+b),4))
# 4肖(正选, 4Ф6Ф7Ф sheet) 近10期命中率桶 -> 次期, 日聚合
cur.execute("select draw_date,platform_id,hit_result from prediction_record where deleted_at is null and source_sheet='4肖6肖7肖' and predict_type='4肖' and hit_result<>'待开奖' order by draw_date,id")
ser=collections.defaultdict(list)
for d,p,h in cur.fetchall(): ser[p].append((d,h=='命中'))
bk=collections.defaultdict(list)
for p,s in ser.items():
    for i in range(10,len(s)):
        r=sum(x[1] for x in s[i-10:i])/10; bk[min(int(r*5),4)].append((s[i][0],s[i][1]))
for b in sorted(bk):
    by=collections.defaultdict(list)
    for d,o in bk[b]: by[d].append(o)
    m=[sum(v)/len(v) for v in by.values()]
    se=st.stdev(m)/math.sqrt(len(m)) if len(m)>1 else 0
    print('正选4肖 近10期命中率>=',b/5,'n',len(bk[b]),'天',len(m),'次期',round(sum(m)/len(m),3),'z',round((sum(m)/len(m)-1/3)/se,1) if se else None)
