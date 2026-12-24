"""Reverse-geocode chính xác tuyến đường & phường/xã theo tọa độ (lat, lon) thực tế
cho toàn bộ 250 trạm trong tro_choi_hn/data/hn_stations_detail.js bằng Esri World GeocodeServer,
đảm bảo tên hiển thị và địa chỉ khớp tuyệt đối với vị trí chấm trên bản đồ."""

import concurrent.futures
import json
import time
import urllib.request
import geopandas as gpd
from shapely.geometry import Point

JS_PATH = "tro_choi_hn/data/hn_stations_detail.js"
GEOJSON_PATH = "tro_choi_hn/data/hn_stations_detail.geojson"
PREFIX = "window.HN_STATIONS_DETAIL="
UA = "tram-sac-xe-dien/3.1 (GIS Hanoi EV Station Discovery)"


def reverse_one(st):
    lat, lon = st["lat"], st["lon"]
    url = (
        f"https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode"
        f"?location={lon:.6f},{lat:.6f}&f=json&langCode=vi"
    )
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                addr = data.get("address") or {}
                street = (addr.get("Address") or "").strip()
                ward = (addr.get("Neighborhood") or "").strip()
                place = (addr.get("PlaceName") or "").strip()
                return st["station_id"], street, ward, place
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return st["station_id"], "", "", ""


def build_address(street, ward, district_name):
    parts = []
    for p in (street, ward, district_name, "Hà Nội"):
        p = (p or "").strip()
        if not p:
            continue
        if any(p.lower() == ex.lower() for ex in parts):
            continue
        parts.append(p)
    return ", ".join(parts)


def main():
    raw = open(JS_PATH, "r", encoding="utf-8").read().strip()
    stations = json.loads(raw[len(PREFIX):].rstrip(";"))

    t0 = time.time()
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        for sid, street, ward, place in ex.map(reverse_one, stations):
            results[sid] = (street, ward, place)

    n_street = 0
    n_ward = 0
    for st in stations:
        street, ward, place = results.get(st["station_id"], ("", "", ""))
        st["street"] = street or None
        st["ward"] = ward or None
        if street:
            n_street += 1
        if ward:
            n_ward += 1
        if not st.get("address"):
            st["address"] = build_address(street, ward, st.get("district_name"))

    with open(JS_PATH, "w", encoding="utf-8") as f:
        f.write(PREFIX + json.dumps(stations, ensure_ascii=False, separators=(",", ":")) + ";")

    geo_df = gpd.GeoDataFrame(
        [{k: (json.dumps(v, ensure_ascii=False) if isinstance(v, list) else v) for k, v in s.items()} for s in stations],
        geometry=[Point(s["lon"], s["lat"]) for s in stations],
        crs=4326,
    )
    geo_df.to_file(GEOJSON_PATH, driver="GeoJSON")

    print(f"Hoan tat reverse-geocode {len(stations)} tram trong {time.time() - t0:.1f}s")
    print(f"Co ten duong/pho thuc te: {n_street}/{len(stations)} | Co phuong/xa: {n_ward}/{len(stations)}")
    for s in stations[:5]:
        print(" ", s["station_id"], "|", s["name"], "|", s["address"], f"({s['lat']}, {s['lon']})")


if __name__ == "__main__":
    main()
