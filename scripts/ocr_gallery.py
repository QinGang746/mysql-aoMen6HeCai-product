# -*- coding: utf-8 -*-
"""图库图片 OCR：读取图片，输出 easyocr 识别出的文本行 JSON（stdout）。
用法: python -I scripts/ocr_gallery.py <image-path>
依赖: easyocr（项目本地环境已安装）；首次运行会加载模型，较慢。
"""
import json
import sys

import easyocr

# Windows 控制台默认 GBK：强制 stdout 输出 UTF-8，避免 Node 读取乱码
sys.stdout.reconfigure(encoding="utf-8")

if len(sys.argv) < 2:
    sys.exit("缺少图片路径")

reader = easyocr.Reader(["ch_sim", "en"], gpu=False)
lines = reader.readtext(sys.argv[1], detail=0)
print(json.dumps(lines, ensure_ascii=False))
