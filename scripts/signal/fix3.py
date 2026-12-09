p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\api\platform\focus\route.ts'
s=open(p,encoding='utf-8').read()
s=s.replace("AND predict_type IN (?) AND prediction_content <> '' ORDER BY id`, [date, TYPES]);","AND predict_type IN (?) AND prediction_content REGEXP '[鼠牛虎兔龙蛇马羊猴鸡狗猪]' ORDER BY id`, [date, TYPES]);",1)
open(p,'w',encoding='utf-8').write(s)
