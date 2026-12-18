"""Sinh du lieu luoi da do phan giai (200 m, 500 m) va bang thong ke MAUP (200 / 250 / 500 m) cho tro_choi_hn/."""

import json
import os
import time
import numpy as np
import pandas as pd
import geopandas as gpd
import rasterio
from shapely import STRtree, points as shp_points
from shapely.geometry import box

CRS = 32648
OUT = "tro_choi_hn"
SIZES = (200, 250, 500)
LOG_TRANSFORM = True
MIN_OVERLAP = 0.0

DISTRICTS = {
    "bac_tu_liem": "Bắc Từ Liêm",
    "nam_tu_liem": "Nam Từ Liêm",
    "ha_dong": "Hà Đông",
    "ba_dinh": "Ba Đình",
    "cau_giay": "Cầu Giấy",
    "dong_da": "Đống Đa",
    "hai_ba_trung": "Hai Bà Trưng",
    "hoang_mai": "Hoàng Mai",
    "tay_ho": "Tây Hồ",
    "hoan_kiem": "Hoàn Kiếm (trừ Lý Thái Tổ)",
    "thanh_xuan": "Thanh Xuân",
    "long_bien": "Long Biên",
    "thanh_tri": "Thanh Trì",
    "ba_vi": "Ba Vì",
    "chuong_my": "Chương Mỹ",
    "dan_phuong": "Đan Phượng",
    "dong_anh": "Đông Anh",
    "gia_lam": "Gia Lâm",
    "hoai_duc": "Hoài Đức",
    "me_linh": "Mê Linh",
    "my_duc": "Mỹ Đức",
    "phu_xuyen": "Phú Xuyên",
    "phuc_tho": "Phúc Thọ",
    "quoc_oai": "Quốc Oai",
    "soc_son": "Sóc Sơn",
    "thach_that": "Thạch Thất",
    "thuong_tin": "Thường Tín",
    "ung_hoa": "Ứng Hòa",
    "thanh_oai": "Thanh Oai",
    "son_tay": "Sơn Tây",
    "ly_thai_to": "Phường Lý Thái Tổ",
}


def ahp_weights():
    m = np.array([
        [1, 2, 3, 3, 2],
        [1 / 2, 1, 2, 2, 1],
        [1 / 3, 1 / 2, 1, 1, 1 / 2],
        [1 / 3, 1 / 2, 1, 1, 1 / 2],
        [1 / 2, 1, 2, 2, 1],
    ], dtype=float)
    vals, vecs = np.linalg.eig(m)
    w = np.abs(vecs[:, np.argmax(vals.real)].real)
    return w / w.sum()


def dpath(slug, name):
    return f"du_lieu/hn/{slug}/{name}.gpkg"


def load_districts():
    parts = []
    for slug, ten in DISTRICTS.items():
        g = gpd.read_file(dpath(slug, "area")).to_crs(CRS).dissolve()
        g["slug"] = slug
        g["ten"] = ten
        parts.append(g[["slug", "ten", "geometry"]])
    quan = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), geometry="geometry", crs=CRS)
    quan["geometry"] = quan.geometry.make_valid()
    if {"hoan_kiem", "ly_thai_to"}.issubset(set(quan["slug"])):
        hk_idx = quan.index[quan["slug"] == "hoan_kiem"]
        ltt_geom = quan.loc[quan["slug"] == "ly_thai_to", "geometry"].iloc[0]
        hk_geom = quan.loc[hk_idx[0], "geometry"]
        quan.at[hk_idx[0], "geometry"] = hk_geom.difference(ltt_geom)
    quan["km2"] = (quan.area / 1e6).round(1)
    return quan


def merged(name):
    parts = [gpd.read_file(dpath(s, name)).to_crs(CRS)[["geometry"]] for s in DISTRICTS]
    g = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), geometry="geometry", crs=CRS)
    g = g[~g.geometry.is_empty]
    g["geometry"] = g.geometry.normalize()
    return g[~g.geometry.to_wkb().duplicated()].reset_index(drop=True)


def load_pop_points(tif_path):
    with rasterio.open(tif_path) as src:
        arr = src.read(1)
        rows, cols = np.where((arr != src.nodata) & np.isfinite(arr) & (arr > 0))
        xs, ys = rasterio.transform.xy(src.transform, rows, cols, offset="center")
        vals = arr[rows, cols].astype(float)
    return gpd.GeoDataFrame({"val": vals}, geometry=shp_points(np.asarray(xs), np.asarray(ys)), crs="EPSG:4326")


def nearest_dist(pts, geoms):
    geoms = [g for g in geoms if g is not None and not g.is_empty]
    if not geoms:
        return np.full(len(pts), 1e9)
    tree = STRtree(geoms)
    idx, d = tree.query_nearest(list(pts), return_distance=True, all_matches=False)
    out = np.full(len(pts), 1e9)
    out[idx[0]] = d
    return out


def minmax_bounds(s, lo=5, hi=95):
    a, b = np.percentile(s, [lo, hi])
    norm = pd.Series(0.0, index=s.index) if b == a else (s.clip(a, b) - a) / (b - a)
    return (float(a), float(b)), norm


def build_grid_for_size(size_m, quan, pop_pts, apts, pois, roads, stations, wparts, w, st_counts):
    t0 = time.time()
    minx, miny, maxx, maxy = quan.total_bounds
    x0, y0 = np.floor(minx / size_m) * size_m, np.floor(miny / size_m) * size_m
    geoms = [
        box(x, y, x + size_m, y + size_m)
        for x in np.arange(x0, maxx, size_m)
        for y in np.arange(y0, maxy, size_m)
    ]
    raw = gpd.GeoDataFrame({"gid": range(len(geoms))}, geometry=geoms, crs=CRS)
    cand = gpd.sjoin(raw, quan[["slug", "ten", "geometry"]], predicate="intersects")
    q_gs, r_gs = quan.geometry.values, raw.geometry.values
    cand = cand.assign(a=[r_gs[i].intersection(q_gs[j]).area for i, j in zip(cand.index, cand["index_right"])])
    best = cand.sort_values("a", ascending=False).drop_duplicates("gid")
    best = best[best["a"] > max(MIN_OVERLAP, 1e-6) * size_m * size_m]

    grid = raw.loc[best.index].copy()
    grid["slug"] = best["slug"].values
    grid["ten"] = best["ten"].values
    grid = grid.reset_index(drop=True)
    grid["cell_id"] = grid.index
    cent = grid.geometry.centroid

    jp = gpd.sjoin(pop_pts, grid[["cell_id", "geometry"]].to_crs(4326), predicate="within")
    grid["pop"] = grid["cell_id"].map(jp.groupby("cell_id")["val"].sum()).fillna(0)

    buf = gpd.GeoDataFrame({"cell_id": grid["cell_id"]}, geometry=cent.buffer(500), crs=CRS)
    grid["apt"] = grid["cell_id"].map(gpd.sjoin(apts[["geometry"]], buf, predicate="within").groupby("cell_id").size()).fillna(0)
    grid["poi"] = grid["cell_id"].map(gpd.sjoin(pois[["geometry"]], buf, predicate="within").groupby("cell_id").size()).fillna(0)
    grid["d_road"] = nearest_dist(cent, roads.geometry)
    grid["d_charger"] = nearest_dist(cent, stations.geometry)

    if len(wparts):
        wc = gpd.sjoin(grid[["cell_id", "geometry"]], wparts, predicate="intersects")
        if len(wc):
            gg, wg = grid.geometry.values, wparts.geometry.values
            wa = [gg[i].intersection(wg[j]).area for i, j in zip(wc.index, wc["index_right"])]
            wsum = pd.Series(wa, index=wc["cell_id"].values).groupby(level=0).sum()
            grid["excluded"] = grid["cell_id"].map(wsum).fillna(0) > 0.5 * size_m * size_m
        else:
            grid["excluded"] = False
    else:
        grid["excluded"] = False

    prep = lambda s: np.log1p(s) if LOG_TRANSFORM else s
    b_pop, grid["n_pop"] = minmax_bounds(prep(grid["pop"]), hi=95)
    b_apt, grid["n_apt"] = minmax_bounds(prep(grid["apt"]), hi=99)
    b_poi, grid["n_poi"] = minmax_bounds(prep(grid["poi"]), hi=99)
    b_road, n_road = minmax_bounds(grid["d_road"], hi=95)
    grid["n_road"] = 1 - n_road
    grid["n_charger"] = np.minimum(grid["d_charger"], 2000) / 2000.0

    norm_cols = ["n_pop", "n_apt", "n_poi", "n_road", "n_charger"]
    grid["score"] = grid[norm_cols].values @ w
    grid.loc[grid["excluded"], "score"] = np.nan

    c4326 = cent.to_crs(4326)
    grid["lat"] = c4326.y.round(5)
    grid["lon"] = c4326.x.round(5)

    lh = [
        [round(b_pop[0], 6), round(b_pop[1], 6)],
        [round(b_apt[0], 6), round(b_apt[1], 6)],
        [round(b_poi[0], 6), round(b_poi[1], 6)],
        [round(b_road[0], 6), round(b_road[1], 6)],
    ]

    g4326 = grid.to_crs(4326)
    k_of = {}
    if size_m != 250:
        out_dir = f"{OUT}/data/{size_m}"
        os.makedirs(out_dir, exist_ok=True)
        for slug in DISTRICTS:
            idx = grid.index[grid["slug"] == slug]
            cells = []
            for k, (i, geom, r) in enumerate(zip(idx, g4326.geometry.loc[idx], grid.loc[idx].itertuples())):
                ring = list(geom.exterior.coords)[:4]
                cen = geom.centroid
                cells.append({
                    "c": [round(cen.y, 5), round(cen.x, 5)],
                    "p": [round(v, 5) for lon, lat in ring for v in (lat, lon)],
                    "v": [round(r.pop, 1), int(r.apt), int(r.poi), round(r.d_road), round(r.d_charger)],
                    "x": int(r.excluded),
                })
                k_of[i] = k
            body = {"lh": lh, "cells": cells}
            with open(f"{out_dir}/{slug}.js", "w", encoding="utf-8") as f:
                f.write(
                    f"((window.HN_CELLS_BY_SIZE=window.HN_CELLS_BY_SIZE||{{}})[{json.dumps(str(size_m))}]="
                    f"(window.HN_CELLS_BY_SIZE[{json.dumps(str(size_m))}]||{{}}))[{json.dumps(slug)}]="
                    + json.dumps(body, ensure_ascii=False, separators=(",", ":"))
                    + ";"
                )
    else:
        for slug in DISTRICTS:
            idx = grid.index[grid["slug"] == slug]
            for k, i in enumerate(idx):
                k_of[i] = k

    ok = grid[~grid["excluded"]].copy()
    ok["score_100"] = 100 * ok["score"]
    tong = ok.groupby("slug").agg(
        n=("cell_id", "size"),
        mean=("score_100", "mean"),
        best=("score_100", "max"),
        good=("score_100", lambda s: int((s >= 65).sum())),
        pop=("pop", "sum"),
    )
    st_dict = {}
    for slug in DISTRICTS:
        r = tong.loc[slug]
        st_dict[slug] = {
            "n": int(r["n"]),
            "mean": round(float(r["mean"]), 1),
            "best": round(float(r["best"]), 1),
            "good": int(r["good"]),
            "pop": int(round(float(r["pop"]))),
            "stations": int(st_counts.get(slug, 0)),
        }

    ok["rank_city"] = ok["score"].rank(ascending=False, method="min")
    top_city = [
        {
            "slug": r.slug,
            "ten": r.ten,
            "k": int(k_of[r.cell_id]),
            "lat": float(r.lat),
            "lon": float(r.lon),
            "score": round(100 * float(r.score), 1),
            "rank": int(r.rank_city),
        }
        for r in ok.nsmallest(10, "rank_city").itertuples()
    ]

    dt = time.time() - t0
    print(f"[{size_m}m] tong={len(grid)} | hop_le={len(ok)} | {dt:.1f}s")
    return {"districts": st_dict, "top_city": top_city}


def main():
    quan = load_districts()
    pop_pts = load_pop_points("du_lieu/hn/pop_clip.tif")
    apts = merged("apartments")
    pois = merged("poi")
    roads = merged("roads_main")
    stations = gpd.read_file("du_lieu/hn/charging_all.gpkg").to_crs(CRS)
    water = merged("water")
    if len(water):
        water["geometry"] = water.geometry.make_valid()
        wparts = gpd.GeoDataFrame(geometry=[water.union_all()], crs=CRS).explode(index_parts=False)
        wparts = wparts[wparts.geom_type.isin(["Polygon", "MultiPolygon"])].reset_index(drop=True)
    else:
        wparts = gpd.GeoDataFrame(geometry=[], crs=CRS)

    st_counts = gpd.sjoin(stations, quan[["slug", "geometry"]], predicate="within").groupby("slug").size().to_dict()
    w = ahp_weights()

    scales = {}
    for size_m in SIZES:
        scales[str(size_m)] = build_grid_for_size(
            size_m, quan, pop_pts, apts, pois, roads, stations, wparts, w, st_counts
        )

    with open(f"{OUT}/data/hn_scales.js", "w", encoding="utf-8") as f:
        f.write("window.HN_SCALES=" + json.dumps(scales, ensure_ascii=False, separators=(",", ":")) + ";")
    print(f"Da xuat {OUT}/data/hn_scales.js va data/200, data/500 thanh cong.")


if __name__ == "__main__":
    main()
