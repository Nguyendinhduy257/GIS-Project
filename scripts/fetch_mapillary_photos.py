"""Keo anh chup duong pho mat dat thuc te tu Mapillary Graph API v4
theo dung toa do cua 250 tram sac Ha Noi, luu cuc bo (tranh het han URL CDN)
va xuat tro_choi_hn/data/station_photos_curated.js.

Cach chay (PowerShell):
  $env:MAPILLARY_TOKEN="MLY|..."
  python scripts/fetch_mapillary_photos.py
"""

import concurrent.futures
import datetime
import io
import json
import math
import os
import urllib.parse
import urllib.request
from PIL import Image

STATIONS_JS = "tro_choi_hn/data/hn_stations_detail.js"
OUT_IMG_DIR = "tro_choi_hn/assets/mapillary"
OUT_CURATED_JS = "tro_choi_hn/data/station_photos_curated.js"
API_URL = "https://graph.mapillary.com/images"
UA = "tram-sac-xe-dien/3.0 (GIS Hanoi EV Station; Mapillary Ground-Level Fetcher)"
MAX_PHOTOS_PER_STATION = 2
MAX_IMG_WIDTH = 720


def haversine_m(lat1, lon1, lat2, lon2):
    return math.hypot(
        (lon2 - lon1) * 111320.0 * math.cos(math.radians(lat1)),
        (lat2 - lat1) * 110540.0,
    )


def bearing_deg(lat1, lon1, lat2, lon2):
    dlon = math.radians(lon2 - lon1)
    y = math.sin(dlon) * math.cos(math.radians(lat2))
    x = math.cos(math.radians(lat1)) * math.sin(math.radians(lat2)) - (
        math.sin(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.cos(dlon)
    )
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def angle_diff(a, b):
    d = abs((a - b + 180.0) % 360.0 - 180.0)
    return d


def query_bbox(token, lat, lon, d_lat, d_lon):
    bbox = f"{lon - d_lon:.6f},{lat - d_lat:.6f},{lon + d_lon:.6f},{lat + d_lat:.6f}"
    params = urllib.parse.urlencode({
        "access_token": token,
        "fields": "id,thumb_1024_url,captured_at,compass_angle,geometry,sequence,is_pano",
        "bbox": bbox,
        "limit": "15",
    })
    req = urllib.request.Request(f"{API_URL}?{params}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
        return payload.get("data") or []


def score_candidate(st_lat, st_lon, item):
    geom = item.get("geometry") or {}
    coords = geom.get("coordinates")
    if not coords or len(coords) < 2:
        return None
    i_lon, i_lat = float(coords[0]), float(coords[1])
    dist_m = haversine_m(st_lat, st_lon, i_lat, i_lon)
    # Uu tien anh gan nhat va co goc may huong ve phia tram
    ang_pen = 0.0
    ca = item.get("compass_angle")
    if ca is not None and dist_m > 5.0:
        brg = bearing_deg(i_lat, i_lon, st_lat, st_lon)
        ang_pen = angle_diff(float(ca), brg) * 0.35
    # Uu tien anh moi hon nhe
    cap_ms = item.get("captured_at") or 0
    year_bonus = 0.0
    if cap_ms:
        yr = datetime.datetime.fromtimestamp(cap_ms / 1000.0, tz=datetime.timezone.utc).year
        year_bonus = max(0, 2026 - yr) * 4.0
    return {
        "item": item,
        "dist_m": round(dist_m),
        "score": dist_m + ang_pen + year_bonus,
        "seq": item.get("sequence") or item.get("id"),
        "cap_ms": cap_ms,
    }


def download_and_compress(url, dst_path):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as resp:
        raw = resp.read()
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    if im.width > MAX_IMG_WIDTH:
        im = im.resize((MAX_IMG_WIDTH, int(im.height * MAX_IMG_WIDTH / im.width)), Image.Resampling.LANCZOS)
    im.save(dst_path, "JPEG", quality=78, optimize=True)


def process_station(st, token):
    sid = st["station_id"]
    lat, lon = float(st["lat"]), float(st["lon"])
    try:
        rows = query_bbox(token, lat, lon, 0.0010, 0.0011)  # ~110 m
        if not rows:
            rows = query_bbox(token, lat, lon, 0.0020, 0.0022)  # ~220 m
    except Exception as e:
        return sid, [], f"API err: {e}"

    scored = []
    for r in rows:
        if not r.get("thumb_1024_url"):
            continue
        c = score_candidate(lat, lon, r)
        if c:
            scored.append(c)

    if not scored:
        return sid, [], None

    scored.sort(key=lambda x: x["score"])
    picked = []
    used_seq = set()
    for c in scored:
        if len(picked) >= MAX_PHOTOS_PER_STATION:
            break
        if c["seq"] in used_seq and len(scored) > len(picked) + 1:
            continue
        used_seq.add(c["seq"])
        picked.append(c)
    if len(picked) < MAX_PHOTOS_PER_STATION:
        for c in scored:
            if len(picked) >= MAX_PHOTOS_PER_STATION:
                break
            if c not in picked:
                picked.append(c)

    out_records = []
    for idx, c in enumerate(picked, start=1):
        item = c["item"]
        fname = f"{sid}_{idx}.jpg"
        dst = os.path.join(OUT_IMG_DIR, fname)
        try:
            if not os.path.exists(dst):
                download_and_compress(item["thumb_1024_url"], dst)
        except Exception:
            continue
        cap_date = None
        if c["cap_ms"]:
            cap_date = datetime.datetime.fromtimestamp(c["cap_ms"] / 1000.0, tz=datetime.timezone.utc).strftime("%Y-%m-%d")
        out_records.append({
            "id": f"mly_{item['id']}",
            "url": f"../tro_choi_hn/assets/mapillary/{fname}",
            "category": "entrance" if idx == 1 else "overview",
            "is_real_station": False,
            "source_type": "mapillary",
            "source_label": f"Ảnh mặt đất thực tế (~{c['dist_m']} m) · Mapillary",
            "captured_date": cap_date,
            "helpful": 5,
        })
    return sid, out_records, None


def main():
    token = (os.environ.get("MAPILLARY_TOKEN") or "").strip()
    if not token:
        raise SystemExit("Thieu bien moi truong MAPILLARY_TOKEN.")

    os.makedirs(OUT_IMG_DIR, exist_ok=True)
    with open(STATIONS_JS, "r", encoding="utf-8") as f:
        raw = f.read().strip()
    stations = json.loads(raw.split("=", 1)[1].rstrip(";"))
    print(f"Bat dau keo anh Mapillary cho {len(stations)} tram Ha Noi...")

    curated = {}
    errors = 0
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(process_station, st, token) for st in stations]
        for fut in concurrent.futures.as_completed(futs):
            sid, recs, err = fut.result()
            done += 1
            if err:
                errors += 1
            if recs:
                curated[sid] = recs
            if done % 50 == 0 or done == len(stations):
                print(f"  Tien do: {done}/{len(stations)} | Co anh: {len(curated)} tram | Loi: {errors}")

    ordered = {k: curated[k] for k in sorted(curated.keys())}
    header = (
        "/* Kho anh mat dat thuc te keo tu Mapillary Graph API v4 theo dung toa do tram Ha Noi.\n"
        " * Luu cuc bo tai tro_choi_hn/assets/mapillary/ de hien thi nhanh, khong het han URL CDN.\n"
        " */\n"
    )
    with open(OUT_CURATED_JS, "w", encoding="utf-8") as f:
        f.write(header + "window.HN_STATION_PHOTOS_CURATED=" + json.dumps(ordered, ensure_ascii=False, separators=(",", ":")) + ";\n")

    total_imgs = sum(len(v) for v in ordered.values())
    print(f"Hoan tat: {len(ordered)}/{len(stations)} tram co anh mat dat that ({total_imgs} anh) -> {OUT_CURATED_JS}")


if __name__ == "__main__":
    main()
