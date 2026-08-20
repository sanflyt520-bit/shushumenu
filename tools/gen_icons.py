# -*- coding: utf-8 -*-
"""生成小程序 tabBar 图标（81x81 PNG，透明底线条风格）"""
import os
from PIL import Image, ImageDraw

S = 324          # 4 倍画布，缩小后自带抗锯齿
OUT = 81
W = 22           # 线宽（4 倍尺度）

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shushu-menu', 'assets')
os.makedirs(ASSETS, exist_ok=True)

NORMAL = (168, 150, 133, 255)   # #A89685
ACTIVE = (255, 138, 61, 255)    # #FF8A3D


def canvas():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def icon_menu(d, c):
    """点菜：一只装着饭的碗"""
    d.line([(48, 132), (276, 132)], fill=c, width=W)                 # 碗口
    d.arc([(62, 36), (262, 228)], 0, 180, fill=c, width=W)           # 碗身
    d.arc([(108, 80), (216, 184)], 180, 360, fill=c, width=W)        # 米饭
    d.line([(126, 262), (198, 262)], fill=c, width=W)                # 碗底


def icon_dish(d, c):
    """菜品：一只盘子"""
    d.ellipse([(46, 46), (278, 278)], outline=c, width=W)
    d.ellipse([(104, 104), (220, 220)], outline=c, width=W)


def icon_promo(d, c):
    """优惠：百分号"""
    d.ellipse([(52, 52), (136, 136)], outline=c, width=W)
    d.ellipse([(188, 188), (272, 272)], outline=c, width=W)
    d.line([(252, 66), (72, 258)], fill=c, width=W)


def icon_order(d, c):
    """账单：单据"""
    d.rounded_rectangle([(74, 42), (250, 282)], radius=30, outline=c, width=W)
    for y in (112, 162, 212):
        d.line([(116, y), (208, y)], fill=c, width=W)


def icon_mine(d, c):
    """我的：一个人（头 + 肩）"""
    d.ellipse([(124, 70), (200, 146)], outline=c, width=W)              # 头
    d.arc([(80, 150), (244, 300)], 180, 360, fill=c, width=W)           # 肩


ICONS = {
    'tab-menu': icon_menu,
    'tab-dish': icon_dish,
    'tab-promo': icon_promo,
    'tab-order': icon_order,
    'tab-mine': icon_mine,
}

for name, fn in ICONS.items():
    for suffix, color in (('', NORMAL), ('-on', ACTIVE)):
        img, d = canvas()
        fn(d, color)
        img.resize((OUT, OUT), Image.LANCZOS).save(
            os.path.join(ASSETS, f'{name}{suffix}.png'), optimize=True
        )
        print('generated', f'{name}{suffix}.png')
