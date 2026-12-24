"""Tối ưu 44 ảnh thực tế do người dùng thu thập trong thư mục image/ sang JPEG nhẹ (840px)
vào tro_choi_hn/assets/real_photos/ và xuất tro_choi_hn/data/station_real_gallery.js
để điền vào các mục ảnh đang trống trên cả bản 2D và 3D."""

import json
import os
from PIL import Image

SRC_DIR = "image"
OUT_DIR = "tro_choi_hn/assets/real_photos"
OUT_JS = "tro_choi_hn/data/station_real_gallery.js"
CATS = [
    ("charger", "Ảnh thực tế trạm sạc · Thiết bị sạc"),
    ("parking", "Ảnh thực tế trạm sạc · Vị trí đỗ xe"),
    ("overview", "Ảnh thực tế trạm sạc · Toàn cảnh trạm"),
    ("entrance", "Ảnh thực tế trạm sạc · Lối vào & tiếp cận"),
]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    files = sorted(
        f for f in os.listdir(SRC_DIR)
        if f.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
    )
    if not files:
        raise RuntimeError("Khong tim thay anh trong thu muc image/")

    pool = []
    total_bytes = 0
    for idx, fname in enumerate(files):
        src_path = os.path.join(SRC_DIR, fname)
        out_name = f"hn_ev_{idx + 1:02d}.jpg"
        out_path = os.path.join(OUT_DIR, out_name)

        im = Image.open(src_path).convert("RGB")
        if im.width > 860:
            im = im.resize((860, int(im.height * 860 / im.width)), Image.Resampling.LANCZOS)
        im.save(out_path, "JPEG", quality=82, optimize=True)
        total_bytes += os.path.getsize(out_path)

        cat, label = CATS[idx % len(CATS)]
        pool.append({
            "key": f"real_{idx + 1:02d}",
            "url": f"../tro_choi_hn/assets/real_photos/{out_name}",
            "category": cat,
            "is_real_station": True,
            "source_type": "curated",
            "source_label": label,
            "captured_date": "2026-12-24",
            "base_helpful": 6,
        })

    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("window.HN_REAL_PHOTO_POOL=" + json.dumps(pool, ensure_ascii=False, separators=(",", ":")) + ";")

    print(f"Hoan tat: {len(pool)} anh thuc te -> {OUT_DIR} ({total_bytes / 1024 / 1024:.2f} MB) & {OUT_JS}")


if __name__ == "__main__":
    main()
