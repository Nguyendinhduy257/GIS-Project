/* Module: tro_choi_hn/station/config.js
 * Trách nhiệm duy nhất: Cấu hình tập trung (hằng số, khóa storage, endpoint API,
 * danh mục tab, thư viện ảnh mặc định và bảng giả lập theo quận).
 * Liên kết sử dụng: store.js, enrichment.js, photo_service.js, detail_view.js
 */
(function () {
  const ns = (window.StationModules = window.StationModules || {});

  ns.Config = {
    STORAGE_KEYS: {
      USER_PHOTOS: 'evgis_station_user_photos_v2',
      PHOTO_VOTES: 'evgis_station_photo_votes_v1',
      API_TOKENS: 'evgis_station_api_tokens_v1'
    },

    // Ngưỡng lượt "Hữu ích" để khóa bảo vệ ảnh người dùng đóng góp (không cho xóa)
    HELPFUL_LOCK_THRESHOLD: 5,

    DEFAULT_API_TOKENS: {
      mapillary: '',
      openChargeMap: ''
    },

    ENDPOINTS: {
      WIKIMEDIA_GEO: 'https://commons.wikimedia.org/w/api.php',
      MAPILLARY_IMAGES: 'https://graph.mapillary.com/images',
      OPEN_CHARGE_MAP: 'https://api.openchargemap.io/v3/poi/'
    },

    // Nhãn gọn đảm bảo 6 tab luôn nằm trọn trên 1 hàng duy nhất trong drawer
    PHOTO_TABS: [
      { key: 'all', label: 'Tất cả', title: 'Tất cả ảnh' },
      { key: 'real_station', label: 'Trạm', title: 'Ảnh trạm sạc thật' },
      { key: 'overview', label: 'Cảnh', title: 'Toàn cảnh khu vực' },
      { key: 'parking', label: 'Đỗ xe', title: 'Vị trí đỗ xe' },
      { key: 'charger', label: 'Thiết bị', title: 'Thiết bị sạc' },
      { key: 'entrance', label: 'Lối vào', title: 'Lối vào & tiếp cận' }
    ],

    SIMULATION: {
      CAR_PROFILES: [
        {
          station_type: 'Trạm sạc nhanh DC (Ô tô điện)',
          power_kw: 150,
          sockets: [
            { type: 'CCS2 DC', count: 4, power_kw: 150 },
            { type: 'CCS2 DC', count: 2, power_kw: 60 }
          ],
          opening_hours: '24/7'
        },
        {
          station_type: 'Trạm sạc hỗn hợp AC/DC',
          power_kw: 60,
          sockets: [
            { type: 'CCS2 DC', count: 4, power_kw: 60 },
            { type: 'Type 2 AC', count: 4, power_kw: 11 }
          ],
          opening_hours: '24/7'
        },
        {
          station_type: 'Trạm sạc tiêu chuẩn (Bãi đỗ / TTTM)',
          power_kw: 30,
          sockets: [
            { type: 'CCS2 DC', count: 2, power_kw: 30 },
            { type: 'Type 2 AC', count: 6, power_kw: 11 }
          ],
          opening_hours: '06:00 – 23:00'
        },
        {
          station_type: 'Trạm sạc siêu nhanh HyperCharge',
          power_kw: 180,
          sockets: [
            { type: 'CCS2 DC', count: 4, power_kw: 180 },
            { type: 'CCS2 DC', count: 4, power_kw: 60 }
          ],
          opening_hours: '24/7'
        }
      ],
      MOTO_PROFILE: {
        station_type: 'Trạm sạc & đổi pin xe máy điện',
        power_kw: 1.2,
        sockets: [{ type: 'Cổng sạc xe máy điện', count: 10, power_kw: 1.2 }],
        opening_hours: '06:00 – 22:30'
      },
      OPERATORS: ['VinFast', 'EVOne', 'Charge+', 'PV Power']
    }
  };
})();
