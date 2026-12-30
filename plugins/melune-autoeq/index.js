// melune-autoeq v1.0.0 (melune-ext/v1, strict ES2019)
// Official Headphone AutoEQ Curated Library for MELUNE v3 10-Band DSP Equalizer.
// Bands (Hz): [31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k], values clamped to -12..+12 dB.
// Strictly ES2019: zero optional chaining, zero nullish coalescing, zero Unicode property escapes.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var STORAGE_STATE_KEY = 'autoeq.state.v1';
    var BAND_LABELS = ['31 Hz', '62 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz'];
    var BAND_SHORT = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

    var BRAND_FILTERS = [
      { id: 'all', label: '全部耳机' },
      { id: 'Apple', label: 'Apple' },
      { id: 'Sony', label: 'Sony' },
      { id: 'Sennheiser', label: 'Sennheiser' },
      { id: 'Moondrop', label: '水月雨' },
      { id: 'TWS', label: '国产 / 三星 TWS' },
      { id: 'HiFi', label: 'HiFi / 监听' }
    ];

    var TASTE_PROFILES = [
      {
        id: 'harman',
        label: '哈曼标准',
        desc: '严格贴合 Harman 2019 目标频响，三频中正均衡',
        offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      },
      {
        id: 'harman-bass',
        label: '哈曼低频 +2dB',
        desc: '增强极低频与低频氛围下潜，适合流行与电音',
        offsets: [2.2, 2.0, 1.2, 0.3, 0, 0, 0, 0, 0, 0]
      },
      {
        id: 'vocal-sweet',
        label: '人声甜润',
        desc: '微微前推中频人声密度，柔化高频齿音',
        offsets: [-0.4, -0.2, 0, 0.8, 1.5, 1.8, 1.2, 0.4, -0.5, -0.6]
      },
      {
        id: 'smooth-night',
        label: '柔和耐听',
        desc: '衰减 4k–16k 刺激感，久听不累',
        offsets: [0.5, 0.4, 0.2, 0, 0, -0.3, -0.7, -1.3, -1.8, -1.6]
      }
    ];

    // 50 curated headphone / IEM / TWS compensation profiles toward Harman 2019 target
    // Bands: [31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k] in dB
    var HEADPHONES = [
      // ---- Apple (5) ----
      {
        id: 'apple-airpods-pro-2',
        brand: 'Apple',
        group: 'Apple',
        model: 'AirPods Pro 2',
        alias: '苹果 airpods pro2 app2 降噪豆',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '略收 250Hz 暖糊感，补齐 4kHz–8kHz 空气感与人声细节',
        bands: [0.8, 0.4, -0.6, -1.2, -0.4, 0.5, 0.9, 1.8, 1.4, 0.6]
      },
      {
        id: 'apple-airpods-pro',
        brand: 'Apple',
        group: 'Apple',
        model: 'AirPods Pro (初代)',
        alias: '苹果 airpods pro1',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '补偿极低频下潜，削减 1kHz 鼻音并提亮高频延伸',
        bands: [2.6, 1.8, 0.2, -0.8, -0.5, -1.1, 0.6, 2.2, 1.8, 1.2]
      },
      {
        id: 'apple-airpods-max',
        brand: 'Apple',
        group: 'Apple',
        model: 'AirPods Max',
        alias: '苹果 头戴 apm',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '收紧 125Hz–250Hz 偏厚低频，拉回 3k–4kHz 凹陷使人声更清透',
        bands: [0.4, -0.6, -1.8, -1.4, 0.2, 0.6, 1.8, 3.2, 1.5, 0.8]
      },
      {
        id: 'apple-airpods-4',
        brand: 'Apple',
        group: 'Apple',
        model: 'AirPods 4',
        alias: '苹果 半入耳 airpods4',
        form: '半入耳 TWS',
        target: 'Harman 2019 IE',
        note: '针对半入耳漏气特性强化极低频补偿，修平 2kHz 突兀峰',
        bands: [4.2, 3.1, 1.2, -0.9, -0.5, 0.4, -1.2, 1.4, 1.6, 1.0]
      },
      {
        id: 'apple-earpods',
        brand: 'Apple',
        group: 'Apple',
        model: 'EarPods (有线)',
        alias: '苹果 小白 有线耳机',
        form: '平头有线',
        target: 'Harman 2019 IE',
        note: '大幅补足平头塞极低频，收减 250Hz 闷感并打开高频延展',
        bands: [4.8, 3.4, 0.6, -2.1, -1.0, 0.2, -0.8, 1.9, 2.4, 1.8]
      },

      // ---- Sony (6) ----
      {
        id: 'sony-wh-1000xm5',
        brand: 'Sony',
        group: 'Sony',
        model: 'WH-1000XM5',
        alias: '索尼 大法 xm5 头戴降噪',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '大幅削减 125–250Hz 轰头低频，提升 2k–4kHz 清晰度与结像',
        bands: [-1.2, -2.4, -3.8, -2.6, -0.4, 0.8, 2.1, 2.8, 1.4, 0.6]
      },
      {
        id: 'sony-wh-1000xm4',
        brand: 'Sony',
        group: 'Sony',
        model: 'WH-1000XM4',
        alias: '索尼 大法 xm4 头戴降噪',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '清理 62–250Hz 过量低频堆积，还原通透中高频分离度',
        bands: [-2.0, -3.4, -4.2, -2.8, -0.5, 1.0, 2.4, 2.6, 1.2, 1.0]
      },
      {
        id: 'sony-wf-1000xm5',
        brand: 'Sony',
        group: 'Sony',
        model: 'WF-1000XM5',
        alias: '索尼 降噪豆5 wfxm5',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '微收中低频厚重感，补足 4k–8kHz 暗沉高频使其更鲜活',
        bands: [-0.4, -0.8, -1.6, -1.4, -0.2, 0.6, 1.6, 2.9, 2.2, 1.2]
      },
      {
        id: 'sony-wf-1000xm4',
        brand: 'Sony',
        group: 'Sony',
        model: 'WF-1000XM4',
        alias: '索尼 降噪豆4 wfxm4',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '改善经典偏暗调音，削薄低频并提亮 4k–16kHz 空气感',
        bands: [-0.8, -1.4, -2.2, -1.8, -0.4, 0.5, 1.8, 3.4, 2.8, 2.0]
      },
      {
        id: 'sony-ier-m9',
        brand: 'Sony',
        group: 'Sony',
        model: 'IER-M9',
        alias: '索尼 监听 动铁 m9',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '适度补足极低频弹性并轻提 2k–4kHz 舞台人声穿透力',
        bands: [1.8, 1.0, -0.6, -0.8, 0.0, 0.4, 1.4, 1.6, 0.8, 0.6]
      },
      {
        id: 'sony-mdr-7506',
        brand: 'Sony',
        group: 'Sony',
        model: 'MDR-7506',
        alias: '索尼 录音棚 监听 7506',
        form: '监听头戴',
        target: 'Harman 2019 OE',
        note: '补足低频下潜并压低 2k–8kHz 尖锐监听峰，久听不刺耳',
        bands: [3.2, 2.0, -0.4, -1.4, 0.2, 0.8, -1.8, -2.6, -3.2, 0.5]
      },

      // ---- Sennheiser (7) ----
      {
        id: 'sennheiser-hd-600',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'HD 600',
        alias: '森海塞尔 大理石 hd600 开放头戴',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '精准补足开放式 31–62Hz 滚降极低频，保留传奇中频韵味',
        bands: [4.8, 3.2, 0.4, -0.8, -0.4, 0.0, -0.6, -0.9, 0.8, 1.2]
      },
      {
        id: 'sennheiser-hd-650',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'HD 650 / HD 6XX',
        alias: '森海塞尔 hd650 hd6xx 开放头戴',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '补齐极低频并揭开轻微「森海面纱」，中高频线条更利落',
        bands: [4.5, 2.8, -0.6, -1.6, -0.6, 0.2, 0.6, 1.4, 1.8, 1.5]
      },
      {
        id: 'sennheiser-hd-660s2',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'HD 660S2',
        alias: '森海塞尔 hd660s2',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '轻补极低频并拉平 4kHz 凹陷，兼顾温润厚度与高解析',
        bands: [2.8, 1.6, -0.5, -1.2, -0.4, 0.3, 1.0, 2.1, 0.9, 1.0]
      },
      {
        id: 'sennheiser-hd-800-s',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'HD 800 S',
        alias: '森海塞尔 旗舰 大声场 hd800s',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '显著补足极低频下潜，抚平 6k–8kHz 尖峰并增厚 2kHz 人声',
        bands: [5.2, 3.6, 1.0, -0.6, -0.2, 0.4, 2.2, -0.8, -3.0, 0.6]
      },
      {
        id: 'sennheiser-ie-200',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'IE 200',
        alias: '森海塞尔 ie200 动圈入耳',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '补足微动圈低频量感并修顺 8kHz 齿音峰，耐听抓耳',
        bands: [2.2, 1.6, 0.4, -0.6, -0.3, 0.5, 1.2, 0.6, -1.8, 0.4]
      },
      {
        id: 'sennheiser-ie-600',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'IE 600',
        alias: '森海塞尔 ie600 旗舰动圈',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '驯服 6k–8kHz 高频亮刺感，保持强悍动圈动态与微细节',
        bands: [0.6, 0.2, -0.4, -0.6, 0.2, 0.6, 0.4, -1.4, -2.4, -0.8]
      },
      {
        id: 'sennheiser-momentum-4',
        brand: 'Sennheiser',
        group: 'Sennheiser',
        model: 'Momentum 4 Wireless',
        alias: '森海塞尔 大馒头4 m4',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '压低过量 62–125Hz 低音炮轰鸣，显著提升人声透明度',
        bands: [-2.4, -3.2, -2.8, -1.4, 0.4, 1.0, 1.8, 1.6, 0.5, 0.6]
      },

      // ---- Moondrop 水月雨 (6) ----
      {
        id: 'moondrop-blessing-3',
        brand: '水月雨 Moondrop',
        group: 'Moondrop',
        model: 'Blessing 3',
        alias: '水月雨 b3 圈铁',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '为水氏科学声补足低频下潜与中低频厚度，人声更饱满',
        bands: [2.4, 1.8, 0.8, 0.2, 0.0, -0.2, -0.4, -0.6, 0.4, 0.8]
      },
      {
        id: 'moondrop-kato',
        brand: '水月雨 Moondrop',
        group: 'Moondrop',
        model: 'KATO',
        alias: '水月雨 kato 动圈',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '微补极低频并轻压 2k–4kHz 亮度，消除女声偶发毛刺',
        bands: [1.6, 1.0, 0.2, -0.4, 0.0, 0.2, -0.8, -1.1, 0.5, 0.8]
      },
      {
        id: 'moondrop-aria-2',
        brand: '水月雨 Moondrop',
        group: 'Moondrop',
        model: 'Aria 2',
        alias: '水月雨 aria2 咏叹调',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '原曲已高度接近 VDSF，微调极低频弹性与极高频空气感',
        bands: [1.2, 0.6, -0.3, -0.5, 0.1, 0.3, -0.4, -0.6, 0.8, 1.2]
      },
      {
        id: 'moondrop-chu-2',
        brand: '水月雨 Moondrop',
        group: 'Moondrop',
        model: '竹 Chu II',
        alias: '水月雨 竹2 chu2 百元神塞',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '微收中低频并平滑 4k–8kHz 金属动圈毛刺，越级听感',
        bands: [0.8, 0.2, -0.6, -0.8, 0.2, 0.5, 0.4, -1.2, -1.6, 0.6]
      },
      {
        id: 'moondrop-space-travel',
        brand: '水月雨 Moondrop',
        group: 'Moondrop',
        model: '太空漫游 Space Travel',
        alias: '水月雨 太空漫游 tws',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '强化极低频下潜并补足 8kHz 以上高频泛音，性价比拉满',
        bands: [2.0, 1.2, -0.4, -0.8, 0.2, 0.4, -0.5, 0.8, 1.5, 1.6]
      },
      {
        id: 'moondrop-variations',
        brand: '水月雨 Moondrop',
        group: 'Moondrop',
        model: 'Variations 变奏曲',
        alias: '水月雨 变奏曲 静电圈铁',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '回填经典 200–300Hz 中低频凹陷，让男声与大提琴更温厚',
        bands: [-0.8, -0.4, 0.8, 1.8, 0.6, -0.2, -0.5, -0.4, 0.2, 0.4]
      },

      // ---- 国产旗舰 TWS & Samsung (7) ----
      {
        id: 'huawei-freebuds-pro-3',
        brand: '华为 Huawei',
        group: 'TWS',
        model: 'FreeBuds Pro 3',
        alias: '华为 fbp3 麒麟 星闪 降噪',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '收紧偏浓的低频氛围，略微柔化 4kHz 微平板高音峰',
        bands: [-0.6, -1.2, -1.8, -1.2, 0.2, 0.6, 0.8, -0.9, 0.6, 0.8]
      },
      {
        id: 'oppo-enco-x3',
        brand: 'OPPO',
        group: 'TWS',
        model: 'Enco X3',
        alias: 'oppo encox3 丹拿 同轴双单元',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '基于丹拿基准进一步修平 125–250Hz，提升中高频通透度',
        bands: [0.4, -0.4, -1.2, -1.0, 0.2, 0.5, 0.9, 0.6, 0.4, 0.8]
      },
      {
        id: 'oppo-enco-x2',
        brand: 'OPPO',
        group: 'TWS',
        model: 'Enco X2',
        alias: 'oppo encox2 丹拿 久石让',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '极佳同轴声学底子，微收极低频并顺滑 6k–8kHz 齿音',
        bands: [-0.4, -0.8, -1.0, -0.6, 0.2, 0.4, 0.6, -0.6, -1.2, 0.6]
      },
      {
        id: 'xiaomi-buds-5',
        brand: '小米 Xiaomi',
        group: 'TWS',
        model: 'Xiaomi Buds 5',
        alias: '小米 buds5 半入耳 哈曼',
        form: '半入耳 TWS',
        target: 'Harman 2019 IE',
        note: '针对半入耳结构补偿 31–125Hz 下潜，优化中高频顺滑度',
        bands: [3.8, 2.6, 0.8, -0.8, -0.2, 0.4, -0.6, 1.2, 1.4, 1.0]
      },
      {
        id: 'vivo-tws-4-hifi',
        brand: 'vivo',
        group: 'TWS',
        model: 'vivo TWS 4 Hi-Fi',
        alias: 'vivo tws4 hifi 陶瓷钨',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '收敛中低频暖度，释放陶瓷钨振膜的高频解析与细节',
        bands: [-0.5, -1.0, -1.6, -1.2, 0.0, 0.5, 1.0, 1.2, 0.6, 0.8]
      },
      {
        id: 'samsung-galaxy-buds-2-pro',
        brand: 'Samsung',
        group: 'TWS',
        model: 'Galaxy Buds 2 Pro',
        alias: '三星 buds2pro b2p 哈曼亲儿子',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '原厂已极贴近哈曼，仅压低 4k–8kHz 轻微毛刺即可达参考级',
        bands: [0.2, 0.0, -0.4, -0.6, 0.2, 0.4, 0.2, -1.4, -2.0, 0.4]
      },
      {
        id: 'samsung-galaxy-buds-3-pro',
        brand: 'Samsung',
        group: 'TWS',
        model: 'Galaxy Buds 3 Pro',
        alias: '三星 buds3pro b3p 平板双单元',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '微收 V 型两头翘曲线，让中频人声位置更自然耐听',
        bands: [-0.8, -1.2, -0.8, -0.2, 0.6, 0.8, 0.4, -1.2, -1.6, -0.4]
      },

      // ---- HiFi / Studio / Enthusiast IEMs (19) ----
      {
        id: 'hifiman-sundara',
        brand: 'HiFiMAN',
        group: 'HiFi',
        model: 'Sundara',
        alias: '海菲曼 男人家 sundara 平板头戴',
        form: '平板开放',
        target: 'Harman 2019 OE',
        note: '补足平板低频氛围下潜，填平 2kHz 凹陷并微压 8kHz 亮度',
        bands: [4.2, 2.8, 0.8, -0.4, -0.2, -0.4, 1.8, 0.4, -1.6, 0.4]
      },
      {
        id: 'hifiman-ananda',
        brand: 'HiFiMAN',
        group: 'HiFi',
        model: 'Ananda',
        alias: '海菲曼 ananda 大平板',
        form: '平板开放',
        target: 'Harman 2019 OE',
        note: '增强极低频冲击力，补齐 1k–2kHz 声场中心人声厚度',
        bands: [4.0, 2.6, 0.6, -0.2, 0.0, -0.5, 2.1, -0.4, -1.8, 0.2]
      },
      {
        id: 'hifiman-arya',
        brand: 'HiFiMAN',
        group: 'HiFi',
        model: 'Arya (Stealth)',
        alias: '海菲曼 arya 隐形磁体 旗舰平板',
        form: '平板开放',
        target: 'Harman 2019 OE',
        note: '补偿极低频量感并轻微柔化 4k–8kHz 锐利线条，大气磅礴',
        bands: [3.6, 2.2, 0.4, -0.4, 0.0, -0.4, 1.9, -1.0, -2.0, 0.0]
      },
      {
        id: 'beyerdynamic-dt-770-pro',
        brand: 'Beyerdynamic',
        group: 'HiFi',
        model: 'DT 770 Pro (80/250Ω)',
        alias: '拜亚动力 拜雅 dt770 封闭监听',
        form: '监听头戴',
        target: 'Harman 2019 OE',
        note: '回填 250Hz 凹陷并大幅驯服标志性 8kHz 拜亚齿音峰',
        bands: [1.6, 0.6, -0.8, 1.4, 0.4, -0.4, 1.2, 1.8, -4.5, -1.2]
      },
      {
        id: 'beyerdynamic-dt-990-pro',
        brand: 'Beyerdynamic',
        group: 'HiFi',
        model: 'DT 990 Pro',
        alias: '拜亚动力 拜雅 dt990 开放监听',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '补极低频、收 125Hz 暖峰并重度驯服 8kHz 刺耳高频',
        bands: [4.2, 1.8, -2.2, -1.8, 0.2, 0.6, 1.2, -1.0, -5.8, -2.0]
      },
      {
        id: 'beyerdynamic-dt-1990-pro',
        brand: 'Beyerdynamic',
        group: 'HiFi',
        model: 'DT 1990 Pro',
        alias: '拜亚动力 拜雅 dt1990 特斯拉',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '压平 8kHz 特斯拉高能峰并补足 31–62Hz，化身全能退烧参考',
        bands: [3.2, 1.6, -1.2, -1.0, 0.4, 0.6, 1.4, -0.6, -5.2, -1.5]
      },
      {
        id: 'ath-m50x',
        brand: 'Audio-Technica',
        group: 'HiFi',
        model: 'ATH-M50x',
        alias: '铁三角 m50x 监听头戴',
        form: '监听头戴',
        target: 'Harman 2019 OE',
        note: '清理 125–250Hz 肥厚低音与 4kHz 干涩感，声场更舒展',
        bands: [0.8, -0.8, -2.6, -1.8, 0.6, 0.4, 1.2, -1.6, 0.8, 1.2]
      },
      {
        id: 'akg-k701',
        brand: 'AKG',
        group: 'HiFi',
        model: 'K701 / K702',
        alias: 'akg k701 澪 轻音少女 开放头戴',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '救活极低频下潜并压平 2kHz 突前峰，弦乐与人声更从容',
        bands: [5.4, 3.8, 1.2, -0.6, -0.2, 0.4, -2.6, 0.6, -1.2, 0.8]
      },
      {
        id: 'akg-k371',
        brand: 'AKG',
        group: 'HiFi',
        model: 'K371',
        alias: 'akg k371 哈曼标杆 封闭头戴',
        form: '监听头戴',
        target: 'Harman 2019 OE',
        note: '原生哈曼参考标杆，微补 4kHz 细节与 125Hz 衔接即可',
        bands: [-0.4, -0.2, 0.6, 0.2, -0.2, 0.0, 0.2, 1.2, 0.6, 0.4]
      },
      {
        id: 'shure-se215',
        brand: 'Shure',
        group: 'HiFi',
        model: 'SE215',
        alias: '舒尔 se215 舞台返听',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '大刀阔斧收薄闷糊中低频，补回 4k–16kHz 缺失的高频光泽',
        bands: [-1.0, -1.8, -2.8, -2.4, -0.6, 0.4, 1.2, 3.8, 4.2, 3.0]
      },
      {
        id: 'bose-qc-ultra',
        brand: 'Bose',
        group: 'HiFi',
        model: 'QuietComfort Ultra',
        alias: 'bose qc ultra 大鲨 消噪头戴',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '收紧 Bose 标志性暖厚低频，提亮 2k–4kHz 清晰结像',
        bands: [-1.4, -2.2, -2.6, -1.6, 0.2, 0.8, 1.6, 2.2, 0.8, 0.6]
      },
      {
        id: 'bo-beoplay-h95',
        brand: 'Bang & Olufsen',
        group: 'HiFi',
        model: 'Beoplay H95',
        alias: 'b&o h95 丹麦 旗舰头戴',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '修整 125Hz 低频隆起与 2k–4kHz 凹陷，保留奢华温润声底',
        bands: [-1.0, -1.8, -2.4, -1.2, 0.4, 0.8, 1.8, 2.4, 1.0, 0.6]
      },
      {
        id: 'truthear-hexa',
        brand: 'Truthear',
        group: 'HiFi',
        model: 'Hexa',
        alias: 'truthear hexa 圈铁 中性参考',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '为中性监听取向轻补 31–62Hz 极低频氛围，三频丝滑无短板',
        bands: [2.2, 1.4, 0.4, -0.2, 0.0, 0.2, 0.0, -0.4, -0.6, 0.8]
      },
      {
        id: 'truthear-zero-red',
        brand: 'Truthear',
        group: 'HiFi',
        model: 'Zero:Red (红零)',
        alias: 'truthear zero red 红零 crinacle',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: 'Crinacle 调音本底极稳，微提极低频与 8kHz 空气感即达巅峰',
        bands: [1.4, 0.8, 0.2, -0.4, 0.0, 0.2, 0.4, 0.2, 1.0, 0.8]
      },
      {
        id: '7hz-timeless',
        brand: '7Hz',
        group: 'HiFi',
        model: 'Timeless (永恒)',
        alias: '7hz timeless 永恒 平板入耳',
        form: 'IEM 平板',
        target: 'Harman 2019 IE',
        note: '收减平板中低频偏多量感，平滑 8kHz 高频毛刺更耐听',
        bands: [-0.6, -1.0, -1.4, -1.0, 0.2, 0.4, 0.6, -0.8, -2.0, 0.4]
      },
      {
        id: 'edifier-neobuds-pro-2',
        brand: '漫步者 Edifier',
        group: 'TWS',
        model: 'NeoBuds Pro 2',
        alias: '漫步者 neobuds pro2 圈铁 tws',
        form: 'TWS 入耳',
        target: 'Harman 2019 IE',
        note: '拉平 V 型两头翘，收减轰头低频并柔化楼氏动铁高频尖峰',
        bands: [-1.4, -2.0, -1.6, -0.6, 0.6, 0.8, 0.4, -1.4, -2.2, -0.6]
      },
      {
        id: 'tanchjim-origin',
        brand: '天使吉米 Tanchjim',
        group: 'HiFi',
        model: 'Origin (起源)',
        alias: '天使吉米 origin 起源 旗舰动圈',
        form: 'IEM 入耳',
        target: 'Harman 2019 IE',
        note: '微补极低频氛围并略压 3k–4kHz 亮度，女声毒且不累耳',
        bands: [1.8, 1.0, 0.2, -0.4, 0.0, 0.2, -0.4, -1.0, 0.4, 0.6]
      },
      {
        id: 'focal-clear-mg',
        brand: 'Focal',
        group: 'HiFi',
        model: 'Clear Mg',
        alias: '劲浪 focal clear mg 镁振膜 开放头戴',
        form: '头戴开放',
        target: 'Harman 2019 OE',
        note: '补足极低频延伸并微提 4k–8kHz 空气感，兼顾爆发力与细腻度',
        bands: [3.2, 1.8, -0.4, -1.0, 0.2, 0.0, 0.8, 1.6, 1.4, 1.0]
      },
      {
        id: 'bose-qc45',
        brand: 'Bose',
        group: 'HiFi',
        model: 'QuietComfort 45 / QC',
        alias: 'bose qc45 qc35 消噪头戴',
        form: '头戴封闭',
        target: 'Harman 2019 OE',
        note: '平衡低频厚度与 8kHz 高频亮峰，长时间通勤更舒适',
        bands: [0.6, -0.4, -1.4, -1.0, 0.4, 0.8, 1.0, -0.8, -2.4, 0.4]
      }
    ];

    function findHeadphoneById(id) {
      var target = String(id || '');
      for (var i = 0; i < HEADPHONES.length; i += 1) {
        if (HEADPHONES[i].id === target) return HEADPHONES[i];
      }
      return null;
    }

    function findTasteById(id) {
      var target = String(id || '');
      for (var i = 0; i < TASTE_PROFILES.length; i += 1) {
        if (TASTE_PROFILES[i].id === target) return TASTE_PROFILES[i];
      }
      return TASTE_PROFILES[0];
    }

    function clampDb(v) {
      var n = Number(v);
      if (!isFinite(n)) return 0;
      if (n > 12) n = 12;
      if (n < -12) n = -12;
      return Math.round(n * 10) / 10;
    }

    function formatDb(v) {
      var n = clampDb(v);
      return (n > 0 ? '+' : '') + n.toFixed(1) + ' dB';
    }

    function computeEffectiveBands(hp, tasteId, preampDb) {
      var base = hp && Array.isArray(hp.bands) && hp.bands.length === 10 ? hp.bands : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      var taste = findTasteById(tasteId);
      var pre = Number(preampDb) || 0;
      var out = [];
      for (var i = 0; i < 10; i += 1) {
        out.push(clampDb(base[i] + taste.offsets[i] + pre));
      }
      return out;
    }

    function formatCompactCurve(bands) {
      var parts = [];
      for (var i = 0; i < 10; i += 1) {
        var v = clampDb(bands[i]);
        parts.push(BAND_SHORT[i] + ':' + (v > 0 ? '+' : '') + v.toFixed(1));
      }
      return parts.join(' | ');
    }

    // ---- Host Audio EQ Bridge with graceful fallback for pre-v3.0.0-beta.8 hosts ----
    async function hostSetEqBands(bands, presetId) {
      var payload = { bands: bands, presetId: String(presetId || 'custom') };
      try {
        if (ctx.audio && typeof ctx.audio.setEqBands === 'function') {
          var r1 = await ctx.audio.setEqBands(payload);
          if (r1 && typeof r1 === 'object' && r1.ok !== false) {
            return { supported: true, data: r1 };
          }
        }
        if (ctx.host && typeof ctx.host.call === 'function') {
          var r2 = await ctx.host.call('audio.setEqBands', payload);
          if (r2 && typeof r2 === 'object' && r2.ok !== false) {
            return { supported: true, data: r2 };
          }
        }
      } catch (err) {
        return { supported: false, error: (err && err.message) || String(err) };
      }
      return { supported: false, error: '当前宿主版本暂未开放 audio.setEqBands 接口' };
    }

    async function hostGetEqState() {
      try {
        if (ctx.audio && typeof ctx.audio.getEqState === 'function') {
          var r1 = await ctx.audio.getEqState();
          if (r1 && typeof r1 === 'object' && Array.isArray(r1.bands)) {
            return { supported: true, data: r1 };
          }
        }
        if (ctx.host && typeof ctx.host.call === 'function') {
          var r2 = await ctx.host.call('audio.getEqState', {});
          if (r2 && typeof r2 === 'object' && Array.isArray(r2.bands)) {
            return { supported: true, data: r2 };
          }
        }
      } catch (_e) {}
      return { supported: false, data: null };
    }

    async function hostResetEq() {
      try {
        if (ctx.audio && typeof ctx.audio.resetEq === 'function') {
          var r1 = await ctx.audio.resetEq();
          if (r1 && typeof r1 === 'object' && r1.ok !== false) {
            return { supported: true, data: r1 };
          }
        }
        if (ctx.host && typeof ctx.host.call === 'function') {
          var r2 = await ctx.host.call('audio.resetEq', {});
          if (r2 && typeof r2 === 'object' && r2.ok !== false) {
            return { supported: true, data: r2 };
          }
        }
      } catch (err) {
        return { supported: false, error: (err && err.message) || String(err) };
      }
      return { supported: false, error: '当前宿主版本暂未开放 audio.resetEq 接口' };
    }

    // ---- Persistent State ----
    var saved = await ctx.storage.get(STORAGE_STATE_KEY, null);
    var state = {
      activeId: saved && saved.activeId ? String(saved.activeId) : '',
      selectedId: saved && saved.selectedId ? String(saved.selectedId) : 'apple-airpods-pro-2',
      tasteId: saved && saved.tasteId ? String(saved.tasteId) : 'harman',
      preampDb: saved && typeof saved.preampDb === 'number' ? saved.preampDb : 0,
      favorites: saved && Array.isArray(saved.favorites) ? saved.favorites.slice(0, 40) : [],
      recentIds: saved && Array.isArray(saved.recentIds) ? saved.recentIds.slice(0, 12) : []
    };
    if (!findHeadphoneById(state.selectedId)) state.selectedId = HEADPHONES[0].id;

    var activeTab = 'library'; // 'library' | 'curve' | 'saved'
    var brandFilter = 'all';
    var searchQuery = '';
    var hostEqSupported = true;
    var lastHostBands = null;
    var lastHostPresetId = '';
    var fallbackNotice = '';

    async function saveState() {
      await ctx.storage.set(STORAGE_STATE_KEY, state);
    }

    function isFavorite(id) {
      return state.favorites.indexOf(id) >= 0;
    }

    function pushRecent(id) {
      var next = [id];
      for (var i = 0; i < state.recentIds.length && next.length < 12; i += 1) {
        if (state.recentIds[i] !== id) next.push(state.recentIds[i]);
      }
      state.recentIds = next;
    }

    async function syncFromHostEq(silent) {
      var res = await hostGetEqState();
      if (res.supported && res.data) {
        hostEqSupported = true;
        fallbackNotice = '';
        lastHostBands = res.data.bands.slice(0, 10);
        lastHostPresetId = String(res.data.presetId || '');
        if (lastHostPresetId === 'flat') {
          state.activeId = '';
        } else if (lastHostPresetId.indexOf('autoeq:') === 0) {
          var hpId = lastHostPresetId.slice(7);
          if (findHeadphoneById(hpId)) {
            state.activeId = hpId;
          }
        }
        if (!silent) {
          ctx.ui.toast('已同步弥音 10 段 DSP 状态：' + (lastHostPresetId || 'flat'));
        }
      } else {
        hostEqSupported = false;
        if (!silent) {
          ctx.ui.toast('当前客户端版本暂不支持直连 DSP，可复制下方 10 段参数手动配置', 3200);
        }
      }
      ctx.ui.refreshPanel();
    }

    async function applyHeadphoneEq(hpId) {
      var hp = findHeadphoneById(hpId || state.selectedId);
      if (!hp) return;
      state.selectedId = hp.id;
      var effectiveBands = computeEffectiveBands(hp, state.tasteId, state.preampDb);
      var presetKey = 'autoeq:' + hp.id;
      var res = await hostSetEqBands(effectiveBands, presetKey);
      if (res.supported) {
        hostEqSupported = true;
        fallbackNotice = '';
        state.activeId = hp.id;
        lastHostBands = effectiveBands;
        lastHostPresetId = presetKey;
        pushRecent(hp.id);
        await saveState();
        ctx.ui.haptic('success');
        var taste = findTasteById(state.tasteId);
        ctx.ui.toast('已应用「' + hp.brand + ' ' + hp.model + '」(' + taste.label + ') 到弥音 10 段 DSP');
      } else {
        hostEqSupported = false;
        fallbackNotice =
          '当前客户端版本暂未实现 audio.setEqBands 原生直写接口（需 MELUNE v3.0.0-beta.8+）。你仍可浏览全部 50 款耳机曲线，并点击「复制 10 段参数」手动配置均衡器。';
        pushRecent(hp.id);
        await saveState();
        ctx.ui.toast('请升级至 MELUNE v3.0.0-beta.8+ 启用一键直写 DSP，或复制下方参数手动配置', 3600);
      }
      ctx.ui.refreshPanel();
    }

    async function resetToFlatEq() {
      var res = await hostResetEq();
      if (res.supported) {
        hostEqSupported = true;
        fallbackNotice = '';
        state.activeId = '';
        lastHostBands = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        lastHostPresetId = 'flat';
        await saveState();
        ctx.ui.haptic('light');
        ctx.ui.toast('已恢复弥音 10 段 DSP 为平坦原声直出');
      } else {
        hostEqSupported = false;
        state.activeId = '';
        fallbackNotice =
          '当前客户端版本暂未实现 audio.resetEq 接口（需 MELUNE v3.0.0-beta.8+），请在宿主均衡器页手动选择「原声直出」。';
        await saveState();
        ctx.ui.toast('请升级至 MELUNE v3.0.0-beta.8+ 或在均衡器页切回原声直出', 3200);
      }
      ctx.ui.refreshPanel();
    }

    function getFilteredHeadphones() {
      var kw = String(searchQuery || '').trim().toLowerCase();
      return HEADPHONES.filter(function (hp) {
        if (brandFilter !== 'all' && hp.group !== brandFilter) return false;
        if (!kw) return true;
        var hay = (hp.brand + ' ' + hp.model + ' ' + hp.alias + ' ' + hp.form + ' ' + hp.note).toLowerCase();
        return hay.indexOf(kw) >= 0;
      });
    }

    function buildCurvePreviewBlocks(hp, showBars) {
      var effective = computeEffectiveBands(hp, state.tasteId, state.preampDb);
      var taste = findTasteById(state.tasteId);
      var isApplied = state.activeId === hp.id;
      var faved = isFavorite(hp.id);

      var blocks = [
        {
          type: 'compact-header',
          title: hp.brand + ' ' + hp.model,
          subtitle: hp.form + ' · ' + hp.target + ' · ' + hp.note,
          badge: isApplied ? 'DSP 生效中' : taste.label,
          tone: isApplied ? 'emerald' : 'indigo'
        },
        {
          type: 'filter-chips',
          title: '听感偏好微调',
          items: TASTE_PROFILES.map(function (t) {
            return {
              id: 'taste-' + t.id,
              label: t.label,
              active: state.tasteId === t.id,
              action: 'setTaste',
              payload: { tasteId: t.id }
            };
          })
        },
        {
          type: 'stepper',
          id: 'autoeqPreamp',
          label: '前级增益偏移（防削波微调）',
          sub: '如遇低频提升后响度过大，可适当调低 -1 ~ -3 dB',
          value: state.preampDb,
          min: -6,
          max: 3,
          step: 0.5,
          unit: 'dB',
          action: 'setPreamp'
        },
        {
          type: 'button-row',
          buttons: [
            {
              id: 'btnApplyDsp',
              label: isApplied ? '重新写入弥音 DSP' : '应用到弥音 10 段 DSP',
              icon: 'wand',
              action: 'applySelected',
              variant: 'primary'
            },
            {
              id: 'btnFavHp',
              label: faved ? '已收藏' : '收藏耳机',
              icon: 'heart',
              action: 'toggleFavorite',
              payload: { id: hp.id },
              variant: 'secondary'
            },
            {
              id: 'btnResetEq',
              label: '恢复平坦原声',
              icon: 'refresh',
              action: 'resetEq',
              variant: 'secondary'
            }
          ]
        }
      ];

      if (showBars) {
        for (var i = 0; i < 10; i += 1) {
          var v = effective[i];
          var pct = Math.round(((v + 12) / 24) * 100);
          var tone = v >= 3.0 ? 'warning' : v > 0.2 ? 'accent' : v < -0.2 ? 'success' : 'muted';
          blocks.push({
            type: 'progress',
            label: BAND_LABELS[i] + '   ' + formatDb(v),
            value: pct,
            tone: tone
          });
        }
      } else {
        var gridItems = [];
        for (var k = 0; k < 10; k += 1) {
          var val = effective[k];
          gridItems.push({
            label: BAND_LABELS[k],
            value: formatDb(val),
            accent: val > 0.3,
            muted: Math.abs(val) < 0.05
          });
        }
        blocks.push({
          type: 'kv-grid',
          title: '10 段补偿曲线预览（31Hz – 16kHz）',
          columns: 3,
          items: gridItems
        });
      }

      blocks.push({
        type: 'copy-code',
        label: '10 段 EQ 数值速查（点击复制）',
        code: formatCompactCurve(effective),
        hint: taste.desc + (state.preampDb !== 0 ? ' · 前级 ' + formatDb(state.preampDb) : '')
      });

      return blocks;
    }

    // Initial silent read of host DSP state
    void syncFromHostEq(true);

    // ---- Register 24-Block Panel ----
    ctx.registerPanel({
      title: 'AutoEQ 耳机发烧调音库',
      subtitle: '50 款热门耳机 Harman 2019 靶曲线 · 一键直写弥音 10 段 DSP',
      getBadge: function () {
        var activeHp = findHeadphoneById(state.activeId);
        if (activeHp) {
          return { text: activeHp.model, tone: 'success' };
        }
        return { text: HEADPHONES.length + ' 款耳机', tone: 'accent' };
      },

      render: function () {
        var activeHp = findHeadphoneById(state.activeId);
        var selectedHp = findHeadphoneById(state.selectedId) || HEADPHONES[0];
        var taste = findTasteById(state.tasteId);

        var heroBanner = {
          type: 'hero-banner',
          title: activeHp ? activeHp.brand + ' ' + activeHp.model : 'AutoEQ 耳机发烧调音库',
          subtitle: activeHp
            ? '当前 DSP 生效：' + taste.label + (state.preampDb !== 0 ? ' · 前级 ' + formatDb(state.preampDb) : '') + ' · ' + activeHp.note
            : '收录 50 款主流头戴、IEM 与 TWS 哈曼 2019 补偿曲线，一键直写弥音原生 10 段 DSP 均衡器',
          badge: activeHp ? 'DSP 调音中' : '平坦原声',
          tone: activeHp ? 'emerald' : 'indigo',
          stats: [
            { label: '内置耳机库', value: HEADPHONES.length + ' 款' },
            { label: '听感偏好', value: taste.label },
            { label: '我的收藏', value: state.favorites.length + ' 款' }
          ],
          primaryAction: activeHp
            ? { label: '恢复平坦原声', action: 'resetEq' }
            : { label: '一键应用当前选中', action: 'applySelected' },
          secondaryAction: { label: '同步 DSP', action: 'syncHostEq' }
        };

        var tabBar = {
          type: 'segmented',
          id: 'autoeqTab',
          value: activeTab,
          action: 'switchTab',
          options: [
            { id: 'library', label: '调音库' },
            { id: 'curve', label: '10 段曲线' },
            { id: 'saved', label: '收藏历史', badge: state.favorites.length ? String(state.favorites.length) : undefined }
          ]
        };

        var topBlocks = [heroBanner];
        if (fallbackNotice) {
          topBlocks.push({ type: 'notice', tone: 'warning', text: fallbackNotice });
        }
        topBlocks.push(tabBar);

        var sections = [{ blocks: topBlocks }];

        if (activeTab === 'library') {
          var filtered = getFilteredHeadphones();
          var brandChips = BRAND_FILTERS.map(function (bf) {
            var count = bf.id === 'all'
              ? HEADPHONES.length
              : HEADPHONES.filter(function (h) { return h.group === bf.id; }).length;
            return {
              id: 'br-' + bf.id,
              label: bf.label,
              count: count,
              active: brandFilter === bf.id,
              action: 'setBrand',
              payload: { brand: bf.id }
            };
          });

          sections.push({
            blocks: [
              {
                type: 'search-bar',
                id: 'autoeqSearch',
                placeholder: '搜索耳机型号或品牌（如 AirPods / XM5 / HD600 / 水月雨 / 华为）…',
                value: searchQuery,
                submitLabel: '搜索',
                action: 'runSearch',
                clearAction: 'clearSearch'
              },
              {
                type: 'filter-chips',
                items: brandChips
              }
            ]
          });

          sections.push({
            title: '当前选中预览',
            blocks: buildCurvePreviewBlocks(selectedHp, false)
          });

          if (filtered.length > 0) {
            sections.push({
              title: '耳机目录（共 ' + filtered.length + ' 款）',
              blocks: [
                {
                  type: 'action-list',
                  items: filtered.map(function (hp) {
                    var isAct = state.activeId === hp.id;
                    var isSel = state.selectedId === hp.id;
                    var fav = isFavorite(hp.id);
                    return {
                      id: 'hp-' + hp.id,
                      title: hp.brand + ' ' + hp.model,
                      subtitle: hp.form + ' · ' + hp.note,
                      badge: isAct ? '生效中' : fav ? '收藏' : isSel ? '已选中' : hp.form,
                      badgeTone: isAct ? 'success' : fav ? 'accent' : isSel ? 'accent' : 'muted',
                      action: 'applyById',
                      payload: { id: hp.id },
                      actionLabel: isAct ? '已应用' : '应用',
                      variant: isAct ? 'secondary' : 'primary',
                      secondaryAction: {
                        label: '预览',
                        action: 'selectById',
                        payload: { id: hp.id }
                      }
                    };
                  })
                }
              ]
            });
          } else {
            sections.push({
              blocks: [
                {
                  type: 'notice',
                  tone: 'info',
                  text: '未找到匹配的耳机型号，可尝试搜索品牌中文或英文名（如 Sony / 森海 / 水月雨 / 拜亚）'
                }
              ]
            });
          }
        } else if (activeTab === 'curve') {
          sections.push({
            title: '10 段频响精细视图（-12dB ~ +12dB）',
            blocks: buildCurvePreviewBlocks(selectedHp, true)
          });
          if (lastHostBands && lastHostBands.length === 10) {
            sections.push({
              blocks: [
                {
                  type: 'notice',
                  tone: 'info',
                  title: '弥音宿主当前 DSP 实时读数（' + (lastHostPresetId || 'custom') + '）',
                  text: formatCompactCurve(lastHostBands)
                }
              ]
            });
          }
        } else {
          var favHps = state.favorites.map(findHeadphoneById).filter(Boolean);
          var recentHps = state.recentIds.map(findHeadphoneById).filter(Boolean);

          sections.push({
            title: '我收藏的耳机（' + favHps.length + '）',
            blocks: favHps.length
              ? [
                  {
                    type: 'action-list',
                    items: favHps.map(function (hp) {
                      var isAct = state.activeId === hp.id;
                      return {
                        id: 'fav-' + hp.id,
                        title: hp.brand + ' ' + hp.model,
                        subtitle: hp.form + ' · ' + hp.note,
                        badge: isAct ? '生效中' : hp.form,
                        badgeTone: isAct ? 'success' : 'accent',
                        action: 'applyById',
                        payload: { id: hp.id },
                        actionLabel: isAct ? '已应用' : '应用',
                        variant: isAct ? 'secondary' : 'primary',
                        secondaryAction: {
                          label: '移除',
                          action: 'toggleFavorite',
                          payload: { id: hp.id }
                        }
                      };
                    })
                  }
                ]
              : [
                  {
                    type: 'notice',
                    tone: 'info',
                    text: '尚未收藏耳机，在「调音库」选中你的常用耳机并点击「收藏耳机」，以后换耳机可一键切换曲线。'
                  }
                ]
          });

          sections.push({
            title: '最近使用记录（' + recentHps.length + '）',
            blocks: recentHps.length
              ? [
                  {
                    type: 'action-list',
                    items: recentHps.map(function (hp) {
                      var isAct = state.activeId === hp.id;
                      return {
                        id: 'rec-' + hp.id,
                        title: hp.brand + ' ' + hp.model,
                        subtitle: hp.form + ' · ' + hp.note,
                        badge: isAct ? '生效中' : hp.target,
                        badgeTone: isAct ? 'success' : 'muted',
                        action: 'applyById',
                        payload: { id: hp.id },
                        actionLabel: '应用',
                        variant: isAct ? 'secondary' : 'primary'
                      };
                    })
                  },
                  {
                    type: 'button-row',
                    buttons: [
                      { id: 'clearHistoryBtn', label: '清空最近使用记录', action: 'clearHistory', variant: 'secondary' }
                    ]
                  }
                ]
              : [
                  {
                    type: 'notice',
                    tone: 'info',
                    text: '应用任意耳机调音后，最近使用记录会自动保存在这里。'
                  }
                ]
          });
        }

        return {
          displayMode: 'page',
          sections: sections
        };
      },

      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab' && p.value) {
          activeTab = String(p.value);
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setBrand' && p.brand) {
          brandFilter = String(p.brand);
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'runSearch') {
          searchQuery = String(p.value || p.query || '').trim();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'clearSearch') {
          searchQuery = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'selectById' && p.id) {
          var hp = findHeadphoneById(p.id);
          if (hp) {
            state.selectedId = hp.id;
            await saveState();
            ctx.ui.toast('已选中「' + hp.brand + ' ' + hp.model + '」预览曲线');
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'applyById' && p.id) {
          await applyHeadphoneEq(String(p.id));
          return;
        }
        if (action === 'applySelected') {
          await applyHeadphoneEq(state.selectedId);
          return;
        }
        if (action === 'resetEq') {
          await resetToFlatEq();
          return;
        }
        if (action === 'syncHostEq') {
          await syncFromHostEq(false);
          return;
        }
        if (action === 'setTaste' && p.tasteId) {
          state.tasteId = String(p.tasteId);
          await saveState();
          if (state.activeId && state.activeId === state.selectedId && hostEqSupported) {
            await applyHeadphoneEq(state.activeId);
          } else {
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'setPreamp') {
          var nextPre = Math.max(-6, Math.min(3, Math.round((Number(p.value) || 0) * 2) / 2));
          state.preampDb = nextPre;
          await saveState();
          if (state.activeId && state.activeId === state.selectedId && hostEqSupported) {
            await applyHeadphoneEq(state.activeId);
          } else {
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'toggleFavorite') {
          var targetId = String(p.id || state.selectedId);
          var idx = state.favorites.indexOf(targetId);
          if (idx >= 0) {
            state.favorites.splice(idx, 1);
            ctx.ui.toast('已移出收藏耳机');
          } else {
            state.favorites.unshift(targetId);
            if (state.favorites.length > 40) state.favorites = state.favorites.slice(0, 40);
            ctx.ui.haptic('success');
            ctx.ui.toast('已加入收藏耳机');
          }
          await saveState();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'clearHistory') {
          state.recentIds = [];
          await saveState();
          ctx.ui.toast('已清空最近使用记录');
          ctx.ui.refreshPanel();
        }
      }
    });
  }
});
