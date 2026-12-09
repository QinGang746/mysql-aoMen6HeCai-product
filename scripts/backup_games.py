# -*- coding: utf-8 -*-
"""
备份其它彩种的历史开奖数据到独立表 draw_history_<代码>（仅备份，不参与业务计算）。

  彩种代码 -> 表名：oldam -> draw_history_oldam，48am -> draw_history_48am，xg、kl8、tw 同理。
  xjp 接口返回 500，已跳过。am 不在此脚本范围（它就是 draw_history）。

数据库连接读取项目根目录 .env.local（DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME），脚本里不写密码。
用法：python -I scripts/backup_games.py [彩种代码 ...]   （不带参数则备份全部）
每个表用 uk_year_issue 去重，重复运行只会更新，不会插入重复行。
原始字段按接口原样保存（numbers_raw / zodiacs_raw / wuxings_raw），不做推算。
"""
import json
import os
import re
import sys
import urllib.request
import ssl

import pymysql

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
API = "https://ls.48kjj.com:1888"
GAMES = ["oldam", "48am", "xg", "kl8", "tw"]  # xjp 接口 500，跳过
NUMS_PER_DRAW_NOTE = "接口返回的 num 原样存 numbers_raw，numbers 为逗号切分后的整数数组"


def read_env(path):
    env = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            m = re.match(r"^\s*([A-Z_]+)\s*=\s*(.*?)\s*$", line)
            if m:
                env[m.group(1)] = m.group(2)
    return env


def post(path, body):
    req = urllib.request.Request(
        API + path, data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"}, method="POST")
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=120, context=ctx) as r:
        return json.loads(r.read().decode("utf-8"))


def table_for(code):
    return f"draw_history_{code}"


DDL = """
CREATE TABLE IF NOT EXISTS {t} (
  id            INT UNSIGNED      NOT NULL COMMENT '接口记录ID',
  draw_year     SMALLINT UNSIGNED NOT NULL COMMENT '公历年',
  issue_number  VARCHAR(10)       NOT NULL COMMENT '期数（接口 qishu）',
  draw_date     DATE              NOT NULL COMMENT '开奖日期',
  numbers_raw   TEXT              NULL     COMMENT '接口原始 num 字符串',
  numbers       JSON              NULL     COMMENT '按逗号切分的号码数组（原样，未校验长度）',
  zodiacs_raw   TEXT              NULL     COMMENT '接口原始 shengxiao 字符串',
  wuxings_raw   TEXT              NULL     COMMENT '接口原始 wuxing 字符串',
  fetched_at    DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '抓取时间',
  updated_at    DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_year_issue (draw_year, issue_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='备份：{code} 彩种历史开奖（原始字段）'
"""


def parse_nums(s):
    if not s:
        return []
    return [int(x) for x in str(s).split(",") if x.strip().isdigit()]


def main(codes):
    env = read_env(os.path.join(ROOT, ".env.local"))
    conn = pymysql.connect(host=env["DB_HOST"], port=int(env["DB_PORT"]), user=env["DB_USER"],
                           password=env["DB_PASSWORD"], database=env["DB_NAME"], charset="utf8mb4",
                           autocommit=False)
    summary = {}
    try:
        with conn.cursor() as cur:
            for code in codes:
                t = table_for(code)
                cur.execute(DDL.format(t=t, code=code))
                years = [r["year"] for r in post("/kjyears", {"g": code})["data"]]
                total = 0
                for y in sorted(years):
                    recs = post("/kj", {"g": code, "y": y})["data"]
                    for r in recs:
                        cur.execute(
                            f"INSERT INTO {t} (id, draw_year, issue_number, draw_date, numbers_raw, numbers, "
                            f"zodiacs_raw, wuxings_raw) VALUES (%s,%s,%s,%s,%s,%s,%s,%s) "
                            f"ON DUPLICATE KEY UPDATE numbers_raw=VALUES(numbers_raw), numbers=VALUES(numbers), "
                            f"zodiacs_raw=VALUES(zodiacs_raw), wuxings_raw=VALUES(wuxings_raw)",
                            (int(r["id"]), int(r["year"]), str(int(r["qishu"])), r["date"], r.get("num"),
                             json.dumps(parse_nums(r.get("num"))), r.get("shengxiao"), r.get("wuxing")))
                        total += 1
                conn.commit()
                summary[code] = (len(years), total)
                print(f"{code}: 年份 {len(years)} 个，写入/更新 {total} 条 -> {t}")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
    return summary


if __name__ == "__main__":
    codes = [a for a in sys.argv[1:]] or GAMES
    bad = [c for c in codes if c not in GAMES]
    if bad:
        sys.exit(f"不支持的彩种代码: {bad}（可选: {GAMES}）")
    main(codes)
