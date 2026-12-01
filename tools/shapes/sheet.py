#!/usr/bin/env python3
"""Contact sheet of all shapes: python3 -P tools/shapes/sheet.py src/shared/shapes.json OUT.png"""
import json, sys
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1]))["shapes"]
C, S = 8, 180
rows = (len(d) + C - 1) // C
im = Image.new("RGB", (C * S, rows * S), "white")
dr = ImageDraw.Draw(im)
for i, sh in enumerate(d):
    ox, oy = (i % C) * S, (i // C) * S
    pad = 18; sc = S - 2 * pad
    for p in sh["parts"]:
        dr.polygon([(ox + pad + x * sc, oy + pad + y * sc) for x, y in p["outer"]], fill=(240, 120, 60), outline=(0, 0, 0))
        for h in p["holes"]:
            dr.polygon([(ox + pad + x * sc, oy + pad + y * sc) for x, y in h], fill="white", outline=(0, 0, 0))
    dr.text((ox + 4, oy + 2), f"{sh['name']} t{sh['tier']}", fill="black")
im.save(sys.argv[2])
