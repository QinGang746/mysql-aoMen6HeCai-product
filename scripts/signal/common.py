import pymysql, collections
Z='鼠牛虎兔龙蛇马羊猴鸡狗猪'
def conn():
    return pymysql.connect(host='localhost',user='root',password='Ab123456',db='lottery',charset='utf8mb4')
def draws():
    cur=conn().cursor()
    cur.execute("select draw_date,issue_number,special_zodiac,zodiacs from draw_history where status=1 order by draw_date,id")
    import json
    return [(d,i,s,json.loads(z) if isinstance(z,str) else z) for d,i,s,z in cur.fetchall()]
def preds():
    cur=conn().cursor()
    cur.execute("select draw_date,platform_name,channel_name,predict_type,prediction_content,killed_content,hit_result from prediction_record where deleted_at is null")
    return cur.fetchall()
