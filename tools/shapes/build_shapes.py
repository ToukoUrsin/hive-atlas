#!/usr/bin/env python3
"""Build src/shared/shapes.json from Natural Earth 1:50m (public domain).

Usage: python3 -I tools/shapes/build_shapes.py DATA_DIR OUT_JSON
DATA_DIR holds ne_50m countries / states / lakes GeoJSON (see README).
Each shape: largest polygon plus any part >= KEEP of its area, holes kept,
equirectangular projection scaled by cos(mid latitude), fitted so the long
side of the bounding box is 1.0, simplified (Douglas-Peucker).
"""
import json, math, sys
from shapely.geometry import shape as to_shape, Polygon, MultiPolygon
from shapely.ops import transform

DATA, OUT = sys.argv[1], sys.argv[2]
KEEP = 0.08

# id, display name, source, match value, tier (1 easy, 2 medium, 3 hard), kind, keep override
SHAPES = [
  ("italy", "Italy", "c", "Italy", 1, "country", None),
  ("australia", "Australia", "c", "Australia", 1, "country", None),
  ("india", "India", "c", "India", 1, "country", None),
  ("iceland", "Iceland", "c", "Iceland", 1, "country", None),
  ("madagascar", "Madagascar", "c", "Madagascar", 1, "country", None),
  ("sri-lanka", "Sri Lanka", "c", "Sri Lanka", 1, "country", None),
  ("texas", "Texas", "s", "Texas", 1, "US state", None),
  ("florida", "Florida", "s", "Florida", 1, "US state", None),
  ("california", "California", "s", "California", 1, "US state", None),
  ("brazil", "Brazil", "c", "Brazil", 1, "country", None),
  ("egypt", "Egypt", "c", "Egypt", 1, "country", None),
  ("nevada", "Nevada", "s", "Nevada", 1, "US state", None),
  ("chile", "Chile", "c", "Chile", 2, "country", 0.5),
  ("japan", "Japan", "c", "Japan", 2, "country", 0.07),
  ("uk", "Great Britain", "c", "United Kingdom", 2, "island", 0.5),
  ("ireland", "Ireland", "c", "Ireland", 2, "country", None),
  ("france", "France", "c", "France", 2, "country", 0.5),
  ("spain", "Spain", "c", "Spain", 2, "country", None),
  ("mexico", "Mexico", "c", "Mexico", 2, "country", None),
  ("finland", "Finland", "c", "Finland", 2, "country", None),
  ("sweden", "Sweden", "c", "Sweden", 2, "country", None),
  ("new-zealand", "New Zealand", "c", "New Zealand", 2, "country", None),
  ("cuba", "Cuba", "c", "Cuba", 2, "country", None),
  ("vietnam", "Vietnam", "c", "Vietnam", 2, "country", None),
  ("turkey", "Turkey", "c", "Turkey", 2, "country", None),
  ("china", "China", "c", "China", 2, "country", 0.5),
  ("argentina", "Argentina", "c", "Argentina", 2, "country", None),
  ("south-africa", "South Africa", "c", "South Africa", 2, "country", None),
  ("thailand", "Thailand", "c", "Thailand", 2, "country", None),
  ("portugal", "Portugal", "c", "Portugal", 2, "country", 0.5),
  ("somalia", "Somalia", "c", "Somalia", 2, "country", None),
  ("oklahoma", "Oklahoma", "s", "Oklahoma", 2, "US state", None),
  ("idaho", "Idaho", "s", "Idaho", 2, "US state", None),
  ("louisiana", "Louisiana", "s", "Louisiana", 2, "US state", None),
  ("lake-victoria", "Lake Victoria", "l", "Lake Victoria", 2, "lake", None),
  ("norway", "Norway", "c", "Norway", 3, "country", 0.5),
  ("greece", "Greece", "c", "Greece", 3, "country", 0.06),
  ("germany", "Germany", "c", "Germany", 3, "country", None),
  ("indonesia", "Indonesia", "c", "Indonesia", 3, "country", 0.12),
  ("philippines", "Philippines", "c", "Philippines", 3, "country", 0.1),
  ("ukraine", "Ukraine", "c", "Ukraine", 3, "country", None),
  ("poland", "Poland", "c", "Poland", 3, "country", None),
  ("croatia", "Croatia", "c", "Croatia", 3, "country", None),
  ("massachusetts", "Massachusetts", "s", "Massachusetts", 3, "US state", None),
  ("maryland", "Maryland", "s", "Maryland", 3, "US state", None),
  ("peru", "Peru", "c", "Peru", 3, "country", None),
  ("mongolia", "Mongolia", "c", "Mongolia", 3, "country", None),
  ("lake-superior", "Lake Superior", "l", "Lake Superior", 3, "lake", None),
  ("canada", "Canada", "c", "Canada", 3, "country", 0.2),
  # added 2026-12-07: 60 more places, appended after the first 49 so earlier days keep their shapes.
  # Of 79 candidates, the 19 where a scribble, zigzag or hatching beat par were left out (tools/measure.ts junk check).
  ("greenland", "Greenland", "c", "Greenland", 1, "island", None),
  ("michigan", "Michigan", "s", "Michigan", 1, "US state", 0.2),
  ("taiwan", "Taiwan", "c", "Taiwan", 1, "island", None),
  ("jamaica", "Jamaica", "c", "Jamaica", 1, "island", None),
  ("south-korea", "South Korea", "c", "South Korea", 1, "country", None),
  ("cyprus", "Cyprus", "c", "Cyprus", 1, "island", None),
  ("lake-michigan", "Lake Michigan", "l", "Lake Michigan", 1, "lake", None),
  ("new-york", "New York", "s", "New York", 1, "US state", None),
  ("saudi-arabia", "Saudi Arabia", "c", "Saudi Arabia", 1, "country", None),
  ("pakistan", "Pakistan", "c", "Pakistan", 2, "country", None),
  ("afghanistan", "Afghanistan", "c", "Afghanistan", 2, "country", None),
  ("nigeria", "Nigeria", "c", "Nigeria", 2, "country", None),
  ("kenya", "Kenya", "c", "Kenya", 2, "country", None),
  ("ethiopia", "Ethiopia", "c", "Ethiopia", 2, "country", None),
  ("tanzania", "Tanzania", "c", "Tanzania", 2, "country", None),
  ("colombia", "Colombia", "c", "Colombia", 2, "country", None),
  ("venezuela", "Venezuela", "c", "Venezuela", 2, "country", None),
  ("bolivia", "Bolivia", "c", "Bolivia", 2, "country", None),
  ("ecuador", "Ecuador", "c", "Ecuador", 2, "country", 0.5),
  ("panama", "Panama", "c", "Panama", 2, "country", None),
  ("cambodia", "Cambodia", "c", "Cambodia", 2, "country", None),
  ("malaysia", "Malaysia", "c", "Malaysia", 2, "country", 0.3),
  ("myanmar", "Myanmar", "c", "Myanmar", 2, "country", None),
  ("nepal", "Nepal", "c", "Nepal", 2, "country", None),
  ("austria", "Austria", "c", "Austria", 2, "country", None),
  ("switzerland", "Switzerland", "c", "Switzerland", 2, "country", None),
  ("belgium", "Belgium", "c", "Belgium", 2, "country", None),
  ("denmark", "Denmark", "c", "Denmark", 2, "country", 0.15),
  ("czechia", "Czechia", "c", "Czechia", 2, "country", None),
  ("hungary", "Hungary", "c", "Hungary", 2, "country", None),
  ("romania", "Romania", "c", "Romania", 2, "country", None),
  ("bulgaria", "Bulgaria", "c", "Bulgaria", 2, "country", None),
  ("virginia", "Virginia", "s", "Virginia", 2, "US state", 0.5),
  ("north-carolina", "North Carolina", "s", "North Carolina", 2, "US state", None),
  ("minnesota", "Minnesota", "s", "Minnesota", 2, "US state", None),
  ("wisconsin", "Wisconsin", "s", "Wisconsin", 2, "US state", None),
  ("washington", "Washington", "s", "Washington", 2, "US state", None),
  ("oregon", "Oregon", "s", "Oregon", 2, "US state", None),
  ("maine", "Maine", "s", "Maine", 2, "US state", None),
  ("great-salt-lake", "Great Salt Lake", "l", "Great Salt Lake", 2, "lake", None),
  ("kazakhstan", "Kazakhstan", "c", "Kazakhstan", 3, "country", None),
  ("namibia", "Namibia", "c", "Namibia", 3, "country", None),
  ("angola", "Angola", "c", "Angola", 3, "country", None),
  ("zambia", "Zambia", "c", "Zambia", 3, "country", None),
  ("dr-congo", "DR Congo", "c", "Dem. Rep. Congo", 3, "country", None),
  ("uruguay", "Uruguay", "c", "Uruguay", 3, "country", None),
  ("paraguay", "Paraguay", "c", "Paraguay", 3, "country", None),
  ("guatemala", "Guatemala", "c", "Guatemala", 3, "country", None),
  ("nicaragua", "Nicaragua", "c", "Nicaragua", 3, "country", None),
  ("honduras", "Honduras", "c", "Honduras", 3, "country", None),
  ("latvia", "Latvia", "c", "Latvia", 3, "country", None),
  ("lithuania", "Lithuania", "c", "Lithuania", 3, "country", None),
  ("estonia", "Estonia", "c", "Estonia", 3, "country", 0.3),
  ("belarus", "Belarus", "c", "Belarus", 3, "country", None),
  ("slovakia", "Slovakia", "c", "Slovakia", 3, "country", None),
  ("georgia", "Georgia", "c", "Georgia", 3, "country", None),
  ("kentucky", "Kentucky", "s", "Kentucky", 3, "US state", None),
  ("new-jersey", "New Jersey", "s", "New Jersey", 3, "US state", None),
  ("lake-ladoga", "Lake Ladoga", "l", "Lake Ladoga", 3, "lake", None),
  ("lake-titicaca", "Lake Titicaca", "l", "Lago Titicaca", 3, "lake", None),
]

FIRST = 49  # the shapes before 2026-12-07; later ones are marked "added" and scheduled after them
ADDED = {s[0] for s in SHAPES[FIRST:]}

def load(path):
    with open(path) as f:
        return json.load(f)["features"]

SRC = {
  "c": (load(f"{DATA}/countries50.geojson"), lambda p: p.get("NAME") or p.get("ADMIN")),
  "s": (load(f"{DATA}/states50.geojson"), lambda p: p.get("name") if p.get("admin") == "United States of America" else None),
  "l": (load(f"{DATA}/lakes50.geojson"), lambda p: p.get("name")),
}

def find(src, val):
    feats, key = SRC[src]
    hits = [f for f in feats if key(f["properties"]) == val]
    if not hits:
        raise SystemExit(f"not found: {src} {val}")
    geoms = [to_shape(f["geometry"]) for f in hits]
    polys = []
    for g in geoms:
        polys += list(g.geoms) if isinstance(g, MultiPolygon) else [g]
    return polys

def project(polys):
    big = max(polys, key=lambda p: p.area)
    lat0 = big.centroid.y
    k = math.cos(math.radians(lat0))
    # Unwrap longitudes across the antimeridian relative to the largest part.
    lon0 = big.centroid.x
    def f(x, y, z=None):
        import numpy as np
        x = np.asarray(x); y = np.asarray(y)
        x = np.where(x - lon0 > 180, x - 360, np.where(x - lon0 < -180, x + 360, x))
        return ((x - lon0) * k, -y)
    return [transform(f, p) for p in polys]

def ring(coords, minx, miny, s):
    pts = [[round((x - minx) * s, 4), round((y - miny) * s, 4)] for x, y in coords]
    if pts and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts

out = []
for sid, name, src, val, tier, kind, keep in SHAPES:
    polys = project(find(src, val))
    big = max(polys, key=lambda p: p.area)
    thr = (keep if keep is not None else KEEP) * big.area
    kept = [p for p in polys if p.area >= thr]
    minx = min(p.bounds[0] for p in kept); miny = min(p.bounds[1] for p in kept)
    maxx = max(p.bounds[2] for p in kept); maxy = max(p.bounds[3] for p in kept)
    w, h = maxx - minx, maxy - miny
    s = 1.0 / max(w, h)
    tol = 0.0025 / s
    parts = []
    npts = 0
    for p in sorted(kept, key=lambda p: -p.area):
        q = p.simplify(tol, preserve_topology=True)
        if q.is_empty:
            continue
        qs = list(q.geoms) if isinstance(q, MultiPolygon) else [q]
        for qq in qs:
            outer = ring(qq.exterior.coords, minx, miny, s)
            holes = [ring(r.coords, minx, miny, s) for r in qq.interiors if Polygon(r).area >= 0.002 * big.area]
            npts += len(outer) + sum(len(x) for x in holes)
            parts.append({"outer": outer, "holes": holes})
    rec = {"id": sid, "name": name, "kind": kind, "tier": tier,
                "w": round(w * s, 4), "h": round(h * s, 4), "parts": parts,
                "source": {"c": "Natural Earth 1:50m admin-0 countries", "s": "Natural Earth 1:50m admin-1 states", "l": "Natural Earth 1:50m lakes"}[src],
                "dropped_parts": len(polys) - len(kept)}
    if sid in ADDED:
        rec["added"] = "2026-12-07"
    out.append(rec)
    print(f"{sid:14s} tier {tier} parts {len(parts):2d} pts {npts:4d} w {w*s:.2f} h {h*s:.2f} dropped {len(polys)-len(kept)}", file=sys.stderr)

with open(OUT, "w") as f:
    json.dump({"source": "Natural Earth 1:50m (public domain), naturalearthdata.com", "shapes": out}, f, separators=(",", ":"))
print(f"wrote {len(out)} shapes to {OUT}", file=sys.stderr)
