"""Truy van Overpass API (OpenStreetMap) + gop du_lieu/charging_manual.csv de chuan hoa toa do,
cap station_id duy nhat va lam giau thuoc tinh cho cac tram sac ben trong 31 khu vuc Ha Noi."""

import json
import os
import re
import time
import urllib.parse
import urllib.request
import geopandas as gpd
import pandas as pd
from shapely.geometry import Point

CRS_UTM = 32648
OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]
UA = "tram-sac-xe-dien/3.0 (GIS Hanoi EV Station Discovery; contact: nguyendinhduy257@gmail.com)"


def fetch_osm_stations(bounds_4326):
    minx, miny, maxx, maxy = bounds_4326
    bbox = f"{miny - 0.01:.5f},{minx - 0.01:.5f},{maxy + 0.01:.5f},{maxx + 0.01:.5f}"
    query = f"""
    [out:json][timeout:60];
    (
      node["amenity"="charging_station"]({bbox});
      way["amenity"="charging_station"]({bbox});
      relation["amenity"="charging_station"]({bbox});
    );
    out center tags;
    """
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for url in OVERPASS_MIRRORS:
        for attempt in range(2):
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=70) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    elems = payload.get("elements", [])
                    print(f"[Overpass] {url} -> {len(elems)} doi tuong")
                    return elems
            except Exception as e:
                last_err = e
                print(f"[Overpass] Loi {url} (lan {attempt + 1}): {e}")
                time.sleep(2.0)
    print(f"[Overpass] Khong truy van duoc Overpass ({last_err}), se dung du lieu cuc bo.")
    return []


def parse_power_kw(tags):
    for key in ("maxpower", "charging_station:output", "output"):
        val = tags.get(key)
        if val:
            m = re.search(r"(\d+(?:[.,]\d+)?)", str(val))
            if m:
                num = float(m.group(1).replace(",", "."))
                if "w" in str(val).lower() and "kw" not in str(val).lower() and num > 500:
                    num /= 1000.0
                return round(num, 1)
    best = None
    for k, v in tags.items():
        if k.startswith("socket:") and k.endswith(":output") and v:
            m = re.search(r"(\d+(?:[.,]\d+)?)", str(v))
            if m:
                num = float(m.group(1).replace(",", "."))
                if best is None or num > best:
                    best = num
    return round(best, 1) if best is not None else None


def parse_sockets(tags):
    sockets = {}
    for k, v in tags.items():
        if not k.startswith("socket:"):
            continue
        parts = k.split(":")
        if len(parts) < 2:
            continue
        stype = parts[1].replace("_", " ").upper()
        if stype in ("OUTPUT", "VOLTAGE", "CURRENT"):
            continue
        entry = sockets.setdefault(stype, {"type": stype, "count": None, "power_kw": None})
        if len(parts) == 2:
            if str(v).isdigit():
                entry["count"] = int(v)
            elif str(v).lower() == "yes" and entry["count"] is None:
                entry["count"] = 1
        elif len(parts) == 3 and parts[2] == "output":
            m = re.search(r"(\d+(?:[.,]\d+)?)", str(v))
            if m:
                entry["power_kw"] = round(float(m.group(1).replace(",", ".")), 1)
    return list(sockets.values())


def parse_address(tags):
    parts = []
    for k in ("addr:housenumber", "addr:street", "addr:subdistrict", "addr:district", "addr:city"):
        val = tags.get(k)
        if val and str(val).strip():
            parts.append(str(val).strip())
    if parts:
        return ", ".join(parts)
    full = tags.get("addr:full")
    return str(full).strip() if full and str(full).strip() else None


def parse_station_type(tags):
    car = tags.get("motorcar") == "yes" or tags.get("car") == "yes"
    bike = tags.get("scooter") == "yes" or tags.get("moped") == "yes" or tags.get("motorcycle") == "yes" or tags.get("bicycle") == "yes"
    if car and bike:
        return "Ô tô & Xe máy điện"
    if car:
        return "Ô tô điện"
    if bike:
        return "Xe máy điện"
    return None


def parse_status(tags):
    if tags.get("disused:amenity") == "charging_station" or tags.get("operational_status") == "closed":
        return "Ngừng hoạt động"
    if tags.get("operational_status") == "operational" or tags.get("opening_hours"):
        return "Đang hoạt động"
    return None


def parse_photos(tags):
    photos = []
    img = tags.get("image")
    if img and str(img).startswith(("http://", "https://")):
        photos.append({
            "url": str(img).strip(),
            "category": "overview",
            "source_type": "real_osm",
            "source_label": "Ảnh thực tế (OSM)",
            "captured_date": None,
        })
    wc = tags.get("wikimedia_commons")
    if wc and str(wc).strip():
        fname = str(wc).strip()
        if fname.startswith("File:"):
            fname = fname[5:]
        url = "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(fname) + "?width=800"
        photos.append({
            "url": url,
            "category": "overview",
            "source_type": "real_commons",
            "source_label": "Ảnh thực tế (Wikimedia Commons)",
            "captured_date": None,
        })
    return photos


def clean_str(val):
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return None
    s = str(val).strip()
    return s if s and s.lower() != "nan" else None


def main():
    quan = gpd.read_file("tro_choi_hn/data/hn_districts.geojson").to_crs(4326)
    quan_utm = quan.to_crs(CRS_UTM)

    osm_elems = fetch_osm_stations(quan.total_bounds)
    records = []

    # 1. Dua ban ghi tu Overpass OSM vao truoc (uu tien toa do & tag OSM moi nhat)
    for el in osm_elems:
        lat = el.get("lat") if el.get("type") == "node" else (el.get("center") or {}).get("lat")
        lon = el.get("lon") if el.get("type") == "node" else (el.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        tags = el.get("tags") or {}
        cap_raw = tags.get("capacity")
        cap = int(cap_raw) if cap_raw and str(cap_raw).isdigit() else None
        records.append({
            "lat": float(lat),
            "lon": float(lon),
            "osm_id": f"{el.get('type')}/{el.get('id')}",
            "name": clean_str(tags.get("name") or tags.get("brand")),
            "operator": clean_str(tags.get("operator") or tags.get("network") or tags.get("brand")),
            "address": parse_address(tags),
            "status": parse_status(tags),
            "station_type": parse_station_type(tags),
            "power_kw": parse_power_kw(tags),
            "sockets": parse_sockets(tags),
            "capacity": cap,
            "opening_hours": clean_str(tags.get("opening_hours")),
            "fee": clean_str(tags.get("fee")),
            "access": clean_str(tags.get("access")),
            "photos": parse_photos(tags),
            "source": "OSM",
        })

    # 2. Gop charging_manual.csv (neu khong trung trong 15m thi them moi; neu trung thi bo sung name/operator)
    csv_path = "du_lieu/charging_manual.csv"
    manual_rows = []
    if os.path.exists(csv_path):
        df_m = pd.read_csv(csv_path).dropna(subset=["lat", "lon"])
        for r in df_m.itertuples():
            manual_rows.append({
                "lat": float(r.lat),
                "lon": float(r.lon),
                "name": clean_str(getattr(r, "name", None)),
                "operator": clean_str(getattr(r, "operator", None)),
            })

    # 3. Neu Overpass fail, fallback sang hn_stations.geojson + charging_manual.csv
    if not records and os.path.exists("tro_choi_hn/data/hn_stations.geojson"):
        st_old = gpd.read_file("tro_choi_hn/data/hn_stations.geojson").to_crs(4326)
        for p in st_old.geometry:
            records.append({
                "lat": float(p.y), "lon": float(p.x), "osm_id": None,
                "name": None, "operator": None, "address": None, "status": None,
                "station_type": None, "power_kw": None, "sockets": [], "capacity": None,
                "opening_hours": None, "fee": None, "access": None, "photos": [], "source": "Local GPKG",
            })

    # Dedup OSM + merge manual CSV trong ban kinh 15m (he met UTM 32648)
    gdf_osm = gpd.GeoDataFrame(
        records,
        geometry=[Point(r["lon"], r["lat"]) for r in records],
        crs=4326,
    ).to_crs(CRS_UTM) if records else gpd.GeoDataFrame(columns=["geometry"], crs=CRS_UTM)

    dedup = []
    used_pts = []
    for rec, geom in zip(records, gdf_osm.geometry):
        if any(geom.distance(p) < 15.0 for p in used_pts):
            continue
        used_pts.append(geom)
        dedup.append((rec, geom))

    if manual_rows:
        gdf_man = gpd.GeoDataFrame(
            manual_rows,
            geometry=[Point(r["lon"], r["lat"]) for r in manual_rows],
            crs=4326,
        ).to_crs(CRS_UTM)
        for mrec, mgeom in zip(manual_rows, gdf_man.geometry):
            matched_idx = None
            best_d = 25.0
            for idx, (_, ugeom) in enumerate(dedup):
                d = mgeom.distance(ugeom)
                if d < best_d:
                    best_d = d
                    matched_idx = idx
            if matched_idx is not None:
                target = dedup[matched_idx][0]
                if not target["name"] and mrec["name"]:
                    target["name"] = mrec["name"]
                if not target["operator"] and mrec["operator"]:
                    target["operator"] = mrec["operator"]
                if target["source"] == "OSM":
                    target["source"] = "OSM + CSV"
            else:
                new_rec = {
                    "lat": mrec["lat"], "lon": mrec["lon"], "osm_id": None,
                    "name": mrec["name"], "operator": mrec["operator"], "address": None,
                    "status": None, "station_type": None, "power_kw": None, "sockets": [],
                    "capacity": None, "opening_hours": None, "fee": None, "access": None,
                    "photos": [], "source": "Manual CSV",
                }
                dedup.append((new_rec, mgeom))

    # 4. Loc giu dung cac tram nam trong 31 quan/huyen Ha Noi & gan thong tin quan
    all_gdf = gpd.GeoDataFrame(
        [r for r, _ in dedup],
        geometry=[g for _, g in dedup],
        crs=CRS_UTM,
    )
    joined = gpd.sjoin(all_gdf, quan_utm[["slug", "ten", "geometry"]], predicate="within")
    joined = joined.drop_duplicates(subset=["lat", "lon"]).sort_values(["slug", "lat", "lon"]).reset_index(drop=True)

    def safe_str(val):
        if val is None or (isinstance(val, float) and pd.isna(val)):
            return None
        s = str(val).strip()
        return None if not s or s.lower() in ("nan", "none", "null") else s

    out_stations = []
    for i, row in joined.iterrows():
        sid = f"HN_STN_{i + 1:03d}"
        op = safe_str(row["operator"])
        if op and op.lower() == "vinfast":
            op = "VinFast"
        name = safe_str(row["name"])
        out_stations.append({
            "station_id": sid,
            "osm_id": safe_str(row["osm_id"]),
            "name": name,
            "lat": round(float(row["lat"]), 6),
            "lon": round(float(row["lon"]), 6),
            "district_slug": safe_str(row["slug"]),
            "district_name": safe_str(row["ten"]),
            "address": safe_str(row["address"]),
            "status": safe_str(row["status"]),
            "station_type": safe_str(row["station_type"]),
            "power_kw": None if pd.isna(row["power_kw"]) else float(row["power_kw"]),
            "sockets": row["sockets"] if isinstance(row["sockets"], list) else [],
            "capacity": None if pd.isna(row["capacity"]) else int(row["capacity"]),
            "operator": op,
            "opening_hours": safe_str(row["opening_hours"]),
            "source": safe_str(row["source"]),
            "photos": row["photos"] if isinstance(row["photos"], list) else [],
        })

    # Ghi tro_choi_hn/data/hn_stations_detail.js
    js_path = "tro_choi_hn/data/hn_stations_detail.js"
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.HN_STATIONS_DETAIL=" + json.dumps(out_stations, ensure_ascii=False, separators=(",", ":")) + ";")

    # Ghi GeoJSON chi tiet
    geo_df = gpd.GeoDataFrame(
        [{k: (json.dumps(v, ensure_ascii=False) if isinstance(v, list) else v) for k, v in s.items()} for s in out_stations],
        geometry=[Point(s["lon"], s["lat"]) for s in out_stations],
        crs=4326,
    )
    geo_df.to_file("tro_choi_hn/data/hn_stations_detail.geojson", driver="GeoJSON")
    geo_df[["station_id", "name", "operator", "district_slug", "district_name", "geometry"]].to_file(
        "tro_choi_hn/data/hn_stations.geojson", driver="GeoJSON"
    )

    # Dong bo mang stations trong tro_choi_hn/data/hn.js (giu nguyen toan bo cac truong khac)
    hn_js = "tro_choi_hn/data/hn.js"
    with open(hn_js, "r", encoding="utf-8") as f:
        raw_hn = f.read().strip()
    prefix = "window.HN_DATA="
    if raw_hn.startswith(prefix):
        body = raw_hn[len(prefix):].rstrip(";")
        hn_obj = json.loads(body)
        hn_obj["stations"] = [[round(s["lat"], 5), round(s["lon"], 5)] for s in out_stations]
        with open(hn_js, "w", encoding="utf-8") as f:
            f.write(prefix + json.dumps(hn_obj, ensure_ascii=False, separators=(",", ":")) + ";")

    # Thong ke
    n_name = sum(1 for s in out_stations if s["name"])
    n_op = sum(1 for s in out_stations if s["operator"])
    n_addr = sum(1 for s in out_stations if s["address"])
    n_pow = sum(1 for s in out_stations if s["power_kw"] is not None)
    n_sock = sum(1 for s in out_stations if s["sockets"])
    n_photo = sum(1 for s in out_stations if s["photos"])
    print(f"Hoan tat: {len(out_stations)} tram trong 31 khu vuc Ha Noi -> {js_path}")
    print(f"Co ten: {n_name} | Nha van hanh: {n_op} | Dia chi: {n_addr} | Cong suat: {n_pow} | Dau sac: {n_sock} | Anh OSM: {n_photo}")


if __name__ == "__main__":
    main()
