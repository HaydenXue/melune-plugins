// melune-lyric-cleaner v2.3.1 (melune-ext/v1, strict ES2019)
// Official Lyric Purifier & Enhancer for MELUNE v3 & v2.9:
// - Smart Intro/Outro Credit, Copyright, Watermark & Title-Artist Purifier (ON by default + real counters!)
// - Optional Backing-Vocal / Role Cue Cleaner (e.g. (合) / (和声) / (男:))
// - MIT open-source AMLL TTML word-by-word lyrics (both registerLyricProvider & registerLyricFilter)
// - Offline Traditional <-> Simplified Chinese conversion
// - Japanese Kana -> Romaji & Cantonese Jyutping romanization hints
// - Customizable regex purification rules with quick presets + instant live reload!
// Strictly ES2019: zero optional chaining, zero nullish coalescing, zero Unicode property escapes.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var CONFIG_KEY = 'config.v3';
    var LEGACY_CONFIG_KEY = 'config.v2';
    var DEFAULT_MIRROR = 'https://cdn.jsdelivr.net/gh/Steve-xmh/amll-ttml-db@main/ncm-lyrics';
    var FALLBACK_MIRROR = 'https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/ncm-lyrics';

    // Space-separated exact 2-char Traditional+Simplified pairs (impossible to misalign)
    var TS_PAIR_LIST = (
      '愛爱 戀恋 夢梦 風风 雲云 聽听 說说 話话 淚泪 歲岁 時时 間间 還还 這这 個个 為为 來来 過过 會会 對对 ' +
      '錯错 開开 關关 門门 燈灯 紅红 藍蓝 綠绿 黃黄 樂乐 聲声 響响 頭头 發发 飛飞 鳥鸟 魚鱼 龍龙 馬马 車车 ' +
      '東东 長长 見见 覺觉 記记 憶忆 願愿 歡欢 傷伤 難难 離离 別别 擁拥 牽牵 親亲 溫温 獨独 遠远 邊边 裡里 ' +
      '後后 從从 讓让 給给 點点 線线 畫画 寫写 讀读 書书 詩诗 詞词 雙双 無无 盡尽 萬万 億亿 國国 華华 語语 ' +
      '粵粤 臺台 灣湾 陽阳 陰阴 霧雾 電电 閃闪 塵尘 煙烟 燒烧 熱热 凍冻 葉叶 樹树 橋桥 樓楼 牆墙 實实 輕轻 ' +
      '舊旧 鐘钟 總总 卻却 與与 並并 當当 將将 應应 該该 須须 許许 認认 識识 轉转 變变 動动 靜静 驚惊 擔担 ' +
      '憂忧 慮虑 煩烦 惱恼 鳴鸣 喚唤 彈弹 調调 節节 韻韵 鋼钢 鐵铁 銀银 鑽钻 寶宝 貝贝 貴贵 買买 賣卖 錢钱 ' +
      '價价 賞赏 賜赐 贈赠 禮礼 運运 緣缘 約约 諾诺 誠诚 氣气 勢势 戰战 爭争 勝胜 敗败 贏赢 輸输 險险 窮穷 ' +
      '榮荣 輝辉 燦灿 爛烂 麗丽 艷艳 嬌娇 癡痴 瘋疯 亂乱 殘残 斷断 絕绝 滅灭 終终 結结 歸归 進进 達达 歷历 ' +
      '經经 驗验 證证 顯显 現现 隱隐 爍烁 晝昼 曉晓 蒼苍 麼么 樣样 靈灵 選选 擇择 決决 捨舍 繼继 續续 尋寻 ' +
      '護护 衛卫 飄飘 蕩荡 搖摇 擺摆 彎弯 繞绕 纏缠 綿绵 絲丝 織织 繡绣 錦锦 緞缎 綢绸 紗纱 羅罗 帳帐 簾帘 ' +
      '鏡镜 蹤踪 跡迹 灑洒 澆浇 濕湿 潤润 澤泽 濤涛 湧涌 漲涨 淺浅 淵渊 澗涧 漢汉 島岛 嶼屿 巖岩 嶺岭 峽峡 ' +
      '峯峰 巔巅 嵐岚 靄霭 熾炽 燼烬 壞坏 塊块 磚砖 窯窑 壇坛 場场 階阶 層层 閣阁 廟庙 軒轩 戶户 鑰钥 鎖锁 ' +
      '鏈链 環环 繫系 綁绑 繩绳 網网 籠笼 獸兽 蟲虫 蟬蝉 螢萤 蟻蚁 鷗鸥 鷹鹰 鶴鹤 鳳凤 鸞鸾 鴻鸿 鴉鸦 烏乌 ' +
      '鵲鹊 鴿鸽 雞鸡 鴨鸭 鵝鹅 豬猪 貓猫 獅狮 駝驼 駿骏 騎骑 驅驱 馳驰 騁骋 駐驻 駕驾 馭驭 輪轮 軸轴 軌轨 ' +
      '轍辙 載载 輸输 艦舰 艙舱 槳桨 錨锚 碼码 遊游 徑径 遙遥 邁迈 踐践 躍跃 趕赶 襯衬 舉举 撐撑 撫抚 撥拨 ' +
      '擊击 擠挤 導导 領领 帶带 攜携 負负 責责 罰罚 懺忏 憤愤 憐怜 憫悯 傾倾 禱祷 慶庆 賀贺 悅悦 暢畅 緩缓 ' +
      '鬆松 緊紧 鬱郁 悶闷 猶犹 預预 測测 計计 劃划 謀谋 圖图 繪绘 錄录 傳传 誦诵 詠咏 譜谱 圓圆 滿满 縫缝 ' +
      '補补 復复 贖赎 釋释 懷怀 緒绪 夥伙 誼谊 迴回 數数 箋笺 紙纸 筆笔 硯砚 賦赋 謠谣 諺谚 謎谜 訊讯 ' +
      '聞闻 視视 觸触 徵征 號号 標标 幟帜 燭烛 堅坚 強强 頑顽 執执 著着 奮奋 鬥斗 闖闯 鄉乡 眾众 類类 際际 ' +
      '圍围 恆恒 暫暂 遷迁 換换 臨临 規规 則则 寧宁 謐谧 緻致 莊庄 絢绚 繽缤 饒饶 豐丰 嚴严 聖圣 ' +
      '純纯 潔洁 濁浊 摯挚 懇恳 虛虚 偽伪 裝装 騙骗 瞞瞒 義义 灑洒 瀟潇 騰腾 揚扬 勵励 啟启 勳勋 ' +
      '譽誉 練练 鍛锻 鍊炼 蛻蜕 穩稳 寬宽 諒谅 體体 貼贴 細细 膩腻 顧顾 寵宠 儲储 積积 匯汇 團团 協协 頻频 ' +
      '餘余 樑梁 稱称 讚赞 頌颂 誇夸 獎奖 癒愈 療疗 蘇苏 興兴 淒凄 單单 隻只 遺遗 嘆叹 噓嘘 腸肠 創创 緬缅 ' +
      '銘铭 緘缄 訴诉 講讲 敘叙 遞递 託托 賴赖 憑凭 藉借 據据 遲迟 駐驻 縮缩 荊荆 斬斩'
    ).split(' ');

    var TRAD_TO_SIMP = {};
    var SIMP_TO_TRAD = {};
    (function buildTsMaps() {
      for (var i = 0; i < TS_PAIR_LIST.length; i += 1) {
        var pair = TS_PAIR_LIST[i];
        if (!pair || pair.length !== 2) continue;
        var t = pair.charAt(0);
        var s = pair.charAt(1);
        if (t !== s) {
          if (!TRAD_TO_SIMP[t]) TRAD_TO_SIMP[t] = s;
          if (!SIMP_TO_TRAD[s]) SIMP_TO_TRAD[s] = t;
        }
      }
    })();

    function convertZhText(text, mode) {
      var raw = String(text || '');
      if (!raw || (mode !== 't2s' && mode !== 's2t')) return raw;
      var table = mode === 't2s' ? TRAD_TO_SIMP : SIMP_TO_TRAD;
      var out = '';
      var changed = false;
      for (var i = 0; i < raw.length; i += 1) {
        var ch = raw.charAt(i);
        var mapped = table[ch];
        if (mapped) {
          out += mapped;
          changed = true;
        } else {
          out += ch;
        }
      }
      return changed ? out : raw;
    }

    var KANA_DIGRAPH = {
      きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo', しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
      ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho', にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
      ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo', みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
      りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo', ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
      じゃ: 'ja', じゅ: 'ju', じょ: 'jo', びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
      ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
      キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho',
      チャ: 'cha', チュ: 'chu', チョ: 'cho', ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo',
      ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo',
      リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo',
      ジャ: 'ja', ジュ: 'ju', ジョ: 'jo', ビャ: 'bya', ビュ: 'byu', ビョ: 'byo',
      ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo',
      ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', てぃ: 'ti', でぃ: 'di',
      ファ: 'fa', フィ: 'fi', フェ: 'fe', フォ: 'fo', ティ: 'ti', ディ: 'di'
    };

    var KANA_SINGLE = {
      あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
      さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
      な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
      ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo',
      ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'o', ん: 'n',
      が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
      だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
      ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
      ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
      ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
      サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so', タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
      ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no', ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
      マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo', ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
      ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro', ワ: 'wa', ヲ: 'o', ン: 'n',
      ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go', ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
      ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do', バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
      パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
      ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo', ヴ: 'vu'
    };

    // High-frequency Cantonese Jyutping dictionary (common Cantopop lyric characters, both Trad & Simp)
    var JYUTPING_MAP = {
      我: 'ngo5', 你: 'nei5', 妳: 'nei5', 他: 'taa1', 她: 'taa1', 佢: 'keoi5', 們: 'mun4', 们: 'mun4',
      的: 'dik1', 嘅: 'ge3', 係: 'hai6', 是: 'si6', 唔: 'm4', 不: 'bat1', 冇: 'mou5', 無: 'mou4', 无: 'mou4',
      有: 'jau5', 在: 'zoi6', 喺: 'hai2', 咗: 'zo2', 了: 'liu5', 過: 'gwo3', 过: 'gwo3', 著: 'zoek6', 着: 'zoek6',
      一: 'jat1', 二: 'ji6', 三: 'saam1', 四: 'sei3', 五: 'ng5', 六: 'luk6', 七: 'cat1', 八: 'baat3', 九: 'gau2', 十: 'sap6',
      百: 'baak3', 千: 'cin1', 萬: 'maan6', 万: 'maan6', 幾: 'gei2', 几: 'gei2', 多: 'do1', 少: 'siu2',
      愛: 'oi3', 爱: 'oi3', 戀: 'lyun2', 恋: 'lyun2', 喜: 'hei2', 歡: 'fun1', 欢: 'fun1', 鍾: 'zung1', 钟: 'zung1',
      意: 'ji3', 心: 'sam1', 情: 'cing4', 痛: 'tung3', 傷: 'soeng1', 伤: 'soeng1', 淚: 'leoi6', 泪: 'leoi6',
      笑: 'siu3', 哭: 'huk1', 夢: 'mung6', 梦: 'mung6', 想: 'soeng2', 諗: 'nam2', 念: 'nim6', 記: 'gei3', 记: 'gei3',
      得: 'dak1', 忘: 'mong4', 放: 'fong3', 下: 'haa6', 上: 'soeng5', 來: 'loi4', 来: 'loi4', 嚟: 'lei4', 去: 'heoi3',
      走: 'zau2', 留: 'lau4', 返: 'faan1', 回: 'wui4', 歸: 'gwai1', 归: 'gwai1', 離: 'lei4', 离: 'lei4', 別: 'bit6', 别: 'bit6',
      開: 'hoi1', 开: 'hoi1', 關: 'gwaan1', 关: 'gwaan1', 始: 'ci2', 終: 'zung1', 终: 'zung1', 結: 'git3', 结: 'git3', 束: 'cuk1',
      天: 'tin1', 空: 'hung1', 海: 'hoi2', 闊: 'fut3', 阔: 'fut3', 風: 'fung1', 风: 'fung1', 雨: 'jyu5', 雪: 'syut3',
      雲: 'wan4', 云: 'wan4', 星: 'sing1', 月: 'jyut6', 日: 'jat6', 光: 'gwong1', 輝: 'fai1', 辉: 'fai1', 歲: 'seoi3', 岁: 'seoi3',
      夜: 'je6', 晚: 'maan5', 晨: 'san4', 陽: 'joeng4', 阳: 'joeng4', 紅: 'hung4', 红: 'hung4', 白: 'baak6', 黑: 'hak1',
      藍: 'laam4', 蓝: 'laam4', 黃: 'wong4', 黄: 'wong4', 金: 'gam1', 銀: 'ngan4', 银: 'ngan4',
      人: 'jan4', 生: 'sang1', 世: 'sai3', 界: 'gaai3', 命: 'ming6', 運: 'wan6', 运: 'wan6', 緣: 'jyun4', 缘: 'jyun4',
      分: 'fan6', 份: 'fan6', 路: 'lou6', 途: 'tou4', 街: 'gaai1', 城: 'sing4', 市: 'si5', 家: 'gaa1', 門: 'mun4', 门: 'mun4',
      窗: 'coeng1', 燈: 'dang1', 灯: 'dang1', 火: 'fo2', 煙: 'jin1', 烟: 'jin1', 花: 'faa1', 葉: 'jip6', 叶: 'jip6',
      山: 'saan1', 水: 'seoi2', 河: 'ho4', 橋: 'kiu4', 桥: 'kiu4', 船: 'syun4', 車: 'ce1', 车: 'ce1',
      時: 'si4', 时: 'si4', 間: 'gaan1', 间: 'gaan1', 年: 'nin4', 今: 'gam1', 明: 'ming4', 昨: 'zok6', 永: 'wing5', 遠: 'jyun5', 远: 'jyun5',
      曾: 'cang4', 經: 'ging1', 经: 'ging1', 仍: 'jing4', 然: 'jin4', 還: 'waan4', 还: 'waan4', 再: 'zoi3', 又: 'jau6', 都: 'dou1',
      也: 'jaa5', 亦: 'jik6', 與: 'jyu5', 与: 'jyu5', 和: 'wo4', 同: 'tung4', 共: 'gung6', 並: 'bing6', 并: 'bing6',
      這: 'ze2', 这: 'ze2', 那: 'naa5', 嗰: 'go2', 邊: 'bin1', 边: 'bin1', 個: 'go3', 个: 'go3', 啲: 'di1', 乜: 'mat1',
      點: 'dim2', 点: 'dim2', 解: 'gaai2', 誰: 'seoi4', 谁: 'seoi4', 甚: 'sam6', 麼: 'mo1', 么: 'mo1', 如: 'jyu4', 果: 'gwo2',
      若: 'joek6', 可: 'ho2', 以: 'ji5', 能: 'nang4', 會: 'wui5', 会: 'wui5', 要: 'jiu3', 想: 'soeng2', 願: 'jyun6', 愿: 'jyun6',
      讓: 'joeng6', 让: 'joeng6', 給: 'kap1', 给: 'kap1', 俾: 'bei2', 叫: 'giu3', 說: 'syut3', 说: 'syut3', 講: 'gong2', 讲: 'gong2',
      話: 'waa6', 话: 'waa6', 聽: 'teng1', 听: 'teng1', 看: 'hon3', 睇: 'tai2', 見: 'gin3', 见: 'gin3', 望: 'mong6',
      知: 'zi1', 道: 'dou6', 識: 'sik1', 识: 'sik1', 懂: 'dung2', 覺: 'gok3', 觉: 'gok3', 感: 'gam2', 怕: 'paa3',
      等: 'dang2', 待: 'doi6', 尋: 'cam4', 寻: 'cam4', 找: 'zaau2', 搵: 'wan2', 遇: 'jyu6', 逢: 'fung4', 陪: 'pui4', 伴: 'bun6',
      抱: 'pou5', 擁: 'jung2', 拥: 'jung2', 牽: 'hin1', 牵: 'hin1', 手: 'sau2', 眼: 'ngaan5', 眉: 'mei4', 臉: 'lim5', 脸: 'lim5',
      聲: 'seng1', 声: 'seng1', 音: 'jam1', 歌: 'go1', 曲: 'kuk1', 唱: 'coeng3', 舞: 'mou5', 飛: 'fei1', 飞: 'fei1', 飄: 'piu1', 飘: 'piu1',
      落: 'lok6', 吹: 'ceoi1', 散: 'saan3', 滅: 'mit6', 灭: 'mit6', 醒: 'sing2', 醉: 'zeoi3', 傻: 'so4', 瘋: 'fung1', 疯: 'fung1',
      冷: 'laang5', 暖: 'nyun5', 熱: 'jit6', 热: 'jit6', 溫: 'wan1', 温: 'wan1', 柔: 'jau4', 甜: 'tim4', 苦: 'fu2', 酸: 'syun1',
      真: 'zan1', 假: 'gaa2', 好: 'hou2', 壞: 'waai6', 坏: 'waai6', 美: 'mei5', 麗: 'lai6', 丽: 'lai6', 難: 'naan4', 难: 'naan4',
      易: 'ji6', 輕: 'hing1', 轻: 'hing1', 重: 'cung5', 深: 'sam1', 淺: 'cin2', 浅: 'cin2', 長: 'coeng4', 长: 'coeng4', 短: 'dyun2',
      高: 'gou1', 低: 'dai1', 大: 'daai6', 小: 'siu2', 新: 'san1', 舊: 'gau6', 旧: 'gau6', 孤: 'gu1', 獨: 'duk6', 独: 'duk6',
      單: 'daan1', 单: 'daan1', 寂: 'zik6', 寞: 'mok6', 悲: 'bei1', 哀: 'oi1', 歡: 'fun1', 樂: 'lok6', 乐: 'lok6',
      為: 'wai6', 为: 'wai6', 因: 'jan1', 所: 'so2', 但: 'daan6', 卻: 'koek3', 却: 'koek3', 只: 'zi2', 祇: 'zi2', 就: 'zau6',
      才: 'coi4', 總: 'zung2', 总: 'zung2', 最: 'zeoi3', 更: 'gang3', 太: 'taai3', 很: 'han2', 咁: 'gam3', 呀: 'aa3', 啊: 'aa3',
      吧: 'baa6', 嗎: 'maa3', 吗: 'maa3', 呢: 'ne1', 囉: 'lo1', 啦: 'laa1', 㗎: 'gaa3', 咩: 'me1', 晒: 'saai3',
      原: 'jyun4', 諒: 'loeng6', 谅: 'loeng6', 錯: 'co3', 错: 'co3', 對: 'deoi3', 对: 'deoi3', 變: 'bin3', 变: 'bin3', 化: 'faa3',
      自: 'zi6', 己: 'gei2', 由: 'jau4', 追: 'zeoi1', 趕: 'gon2', 赶: 'gon2', 逃: 'tou4', 避: 'bei6', 跌: 'dit3', 倒: 'dou2',
      起: 'hei2', 站: 'zaam6', 企: 'kei5', 坐: 'co5', 睡: 'seoi6', 瞓: 'fan3', 死: 'sei2', 活: 'wut6', 存: 'cyun4', 亡: 'mong4',
      浮: 'fau4', 誇: 'kwaa1', 夸: 'kwaa1', 富: 'fu3', 士: 'si6', 講: 'gong2', 問: 'man6', 问: 'man6', 答: 'daap3',
      信: 'seon3', 誓: 'sai6', 言: 'jin4', 諾: 'nok6', 诺: 'nok6', 約: 'joek3', 约: 'joek3', 守: 'sau2', 護: 'wu6', 护: 'wu6',
      給: 'kap1', 予: 'jyu5', 失: 'sat1', 敗: 'baai6', 败: 'baai6', 勝: 'sing3', 胜: 'sing3', 勇: 'jung5', 敢: 'gam2', 氣: 'hei3', 气: 'hei3',
      力: 'lik6', 量: 'loeng6', 希: 'hei1', 望: 'mong6', 奇: 'kei4', 蹟: 'zik1', 迹: 'zik1', 跡: 'zik1',
      相: 'soeng1', 思: 'si1', 懷: 'waai4', 怀: 'waai4', 惜: 'sik1', 珍: 'zan1', 貴: 'gwai3', 贵: 'gwai3',
      從: 'cung4', 从: 'cung4', 前: 'cin4', 後: 'hau6', 后: 'hau6', 左: 'zo2', 右: 'jau6', 裡: 'leoi5', 里: 'leoi5', 外: 'ngoi6',
      中: 'zung1', 內: 'noi6', 内: 'noi6', 旁: 'pong4', 處: 'cyu3', 处: 'cyu3', 方: 'fong1', 向: 'hoeng3'
    };

    var CANTO_MARKER_RE = /[唔冇係佢咗嘅喺啲乜嚟睇諗講俾搵嗰咁㗎囉咩晒瞓企]/;
    var CANTO_ARTIST_HINT_RE = /陈奕迅|陳奕迅|张国荣|張國榮|Beyond|黄家驹|黃家駒|谭咏麟|譚詠麟|张学友|張學友|王菲|杨千嬅|楊千嬅|容祖儿|容祖兒|邓紫棋|鄧紫棋|林子祥|梅艳芳|梅艷芳|陈慧娴|陳慧嫻|李克勤|古巨基|谢霆锋|謝霆鋒|刘德华|劉德華|黎明|郭富城|许冠杰|許冠傑|卢冠廷|盧冠廷|郑秀文|鄭秀文|梁汉文|梁漢文|卫兰|衛蘭|侧田|側田|张敬轩|張敬軒|林家谦|林家謙|麦浚龙|麥浚龍|周柏豪|连诗雅|連詩雅|粤语|粵語|Cantonese/i;

    var CREDIT_LINE_RE = /^(?:作词|作曲|编曲人?|词曲|词\s*[/／&、]\s*曲|词|曲|填词|谱曲|原词|原曲|改编词|改编曲|制作人?|联合制作人?|联合制作|执行制作人?|制作助理|制作团队|制作统筹|制作公司|制作|音乐制作人?|音乐制作|音乐总监|音乐企划|编配|混音助理|母带助理|录音助理|监棚|声乐指导|配唱制作人?|配唱|合音|伴唱|电吉他|木吉他|箱吉他|古典吉他|吉他|贝斯|低音吉他|鼓手|架子鼓|打击乐|鼓|第一小提琴|第二小提琴|小提琴|中提琴|大提琴|弦乐团|弦乐|管弦乐团?|管乐|萨克斯|钢琴|键盘|合成器|编程|笛子|古筝|二胡|琵琶|萧|箫|乐器|(?:弦乐|人声|鼓|吉他|贝斯|钢琴|乐器|和声|伴唱|管弦乐)?(?:录音棚|录音室|录音师|录音工程|录制|录音|混音棚|混音室|混音师|混音工程|混音|母带棚|母带室|母带工程师?|母带处理|母带工程|母带后期|母带|编写|设计|演唱|监制|编排|独奏|演奏|编辑|处理)|和声|总监制|监制|总策划|策划|总企划|企划营销|企划|宣传|宣发|文案|视觉设计|封面设计|美术设计|统筹策划|艺人统筹|项目统筹|项目经理|统筹|出品人?|出品方|出品公司|出品|发行方|发行公司|发行|推广|营销|版权声明|版权方|词曲版权|版权|演唱者?|歌手|歌曲名?|歌名|专辑|原唱|翻唱|鸣谢|特别鸣谢|OP\s*[/／]\s*SP|OP|SP|Lyricist|Lyrics\s*by|Lyrics|Compose|Composer|Music\s*by|Arranger|Arrangement|Producer|Executive\s*Producer|Produced\s*by|Vocal|Vocals|Guitar|Bass|Drums|Piano|Keyboard|Strings|Recorded\s*(?:by|at)?|Recording|Mixed\s*(?:by|at)?|Mixing|Mastered\s*(?:by|at)?|Mastering|Studio|Copyright)\s*(?:[\(（][^\)）]{1,24}[\)）])?\s*[:：]/i;
    var BOILERPLATE_RE = /(?:未经(?:著作权人|许可|授权).{0,24}(?:不得|禁止)|本歌曲商用授权|版权归.{0,16}所有|(?:QQ音乐|酷狗音乐|网易云音乐|酷我音乐|虾米音乐|TME制作家|腾讯音乐).{0,16}(?:提供|制作|出品|版权|首发|独家)|^(?:纯音乐|Pure Music)[，,、\s]*(?:请欣赏|敬请欣赏)?$)/i;
    var DRAMA_THEME_RE = /^(?:电影|电视剧|网剧|动画|动漫|游戏|综艺|纪录片|音乐剧)?\s*[《「『].{1,30}[》」』]\s*(?:主题曲|片头曲|片尾曲|插曲|推广曲|宣传曲|印象曲|人物曲|概念曲|OST)/i;
    var BACKING_PARENS_RE = /[\(（]\s*(?:合|合唱|和声|伴唱|女|男|独唱|齐唱|合音|口白|念白|白|RAP)\s*[\)）]/gi;
    var INLINE_TIME_RE = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g;

    var DEFAULT_REGEX_PRESET = [
      '# 每行一条规则：/正则/i 删除整行，或 pattern => 替换文本',
      '/(?:QQ音乐|网易云音乐|酷狗音乐|酷我音乐|虾米音乐).{0,12}(?:提供|制作|出品|版权)/i',
      '/^(?:纯音乐|Pure Music)[，,、\\s]*(?:请欣赏|敬请欣赏)?$/i'
    ].join('\n');

    var DEFAULT_CONFIG = {
      enableIntroPurify: true,
      stripBackingParens: false,
      enableAmllFetch: true,
      enableLyricProvider: true,
      zhConvertMode: 'off', // 'off' | 't2s' | 's2t'
      autoRomaji: true,
      jyutpingMode: 'auto', // 'off' | 'auto' | 'always'
      enableCustomRegex: false,
      customRegexRules: '',
      mirrorBase: DEFAULT_MIRROR,
      purifiedLines: 0,
      purifiedSongs: 0,
      amllHits: 0,
      romajiHits: 0,
      jyutpingHits: 0,
      zhHits: 0,
      regexHits: 0
    };

    var saved = await ctx.storage.get(CONFIG_KEY, null);
    if (!saved) {
      saved = await ctx.storage.get(LEGACY_CONFIG_KEY, null);
    }
    var config = {
      enableIntroPurify: saved && typeof saved.enableIntroPurify === 'boolean' ? saved.enableIntroPurify : DEFAULT_CONFIG.enableIntroPurify,
      stripBackingParens: saved && typeof saved.stripBackingParens === 'boolean' ? saved.stripBackingParens : DEFAULT_CONFIG.stripBackingParens,
      enableAmllFetch: saved && typeof saved.enableAmllFetch === 'boolean' ? saved.enableAmllFetch : DEFAULT_CONFIG.enableAmllFetch,
      enableLyricProvider: saved && typeof saved.enableLyricProvider === 'boolean' ? saved.enableLyricProvider : DEFAULT_CONFIG.enableLyricProvider,
      zhConvertMode: saved && (saved.zhConvertMode === 't2s' || saved.zhConvertMode === 's2t') ? saved.zhConvertMode : 'off',
      autoRomaji: saved && typeof saved.autoRomaji === 'boolean' ? saved.autoRomaji : DEFAULT_CONFIG.autoRomaji,
      jyutpingMode: saved && (saved.jyutpingMode === 'off' || saved.jyutpingMode === 'always') ? saved.jyutpingMode : 'auto',
      enableCustomRegex: saved && typeof saved.enableCustomRegex === 'boolean' ? saved.enableCustomRegex : false,
      customRegexRules: saved && typeof saved.customRegexRules === 'string' ? saved.customRegexRules : '',
      mirrorBase: saved && saved.mirrorBase ? String(saved.mirrorBase) : DEFAULT_CONFIG.mirrorBase,
      purifiedLines: saved && Number(saved.purifiedLines) > 0 ? Number(saved.purifiedLines) : 0,
      purifiedSongs: saved && Number(saved.purifiedSongs) > 0 ? Number(saved.purifiedSongs) : 0,
      amllHits: saved && Number(saved.amllHits) > 0 ? Number(saved.amllHits) : 0,
      romajiHits: saved && Number(saved.romajiHits) > 0 ? Number(saved.romajiHits) : 0,
      jyutpingHits: saved && Number(saved.jyutpingHits) > 0 ? Number(saved.jyutpingHits) : 0,
      zhHits: saved && Number(saved.zhHits) > 0 ? Number(saved.zhHits) : 0,
      regexHits: saved && Number(saved.regexHits) > 0 ? Number(saved.regexHits) : 0
    };

    var lastHitSong = '';
    var lastCleanedSong = '';
    var lastCleanedCount = 0;
    var lastCleanedSamples = [];
    var ttmlCache = new Map();
    var compiledRegexCache = { raw: null, rules: [], errors: [] };

    async function saveConfig() {
      await ctx.storage.set(CONFIG_KEY, config);
    }

    function triggerReloadCurrentLyrics() {
      try {
        if (ctx.lyrics && typeof ctx.lyrics.reloadCurrent === 'function') {
          void ctx.lyrics.reloadCurrent();
        }
      } catch (_re) {}
    }

    function isIntroOrCreditNoise(rawText, idx, total, startMs, song) {
      var text = String(rawText || '').trim();
      if (!text || text === '//') return true;
      if (BOILERPLATE_RE.test(text)) return true;

      var isLead = idx < 32 || Number(startMs || 0) < 48000;
      var isTail = total > 8 && idx >= total - 8;
      if ((isLead || isTail) && total > 5 && CREDIT_LINE_RE.test(text)) return true;
      if (isLead && total > 5 && DRAMA_THEME_RE.test(text)) return true;

      if (idx < 4 && total > 5 && Number(startMs || 0) < 18000) {
        var titleLow = String((song && song.title) || '').trim().toLowerCase();
        var artistLow = String((song && song.artist) || '').trim().toLowerCase();
        var low = text.toLowerCase();
        if (/^.{1,48}\s+[-–—]\s+.{1,48}$/.test(text)) {
          if (idx === 0 || (titleLow && low.indexOf(titleLow) >= 0) || (artistLow && low.indexOf(artistLow) >= 0)) {
            return true;
          }
        }
        if (titleLow.length >= 2 && low.indexOf(titleLow) >= 0 && /[-–—]/.test(text) && text.length <= titleLow.length + 36) {
          return true;
        }
      }
      return false;
    }

    function compileCustomRegexRules(rawText) {
      var str = String(rawText || '');
      if (compiledRegexCache.raw === str) return compiledRegexCache;
      var lines = str.split(/\r?\n/);
      var rules = [];
      var errors = [];
      for (var i = 0; i < lines.length && rules.length < 24; i += 1) {
        var line = lines[i].trim();
        if (!line || line.charAt(0) === '#') continue;
        var arrowIdx = line.indexOf('=>');
        if (arrowIdx > 0) {
          var patRaw = line.slice(0, arrowIdx).trim();
          var repl = line.slice(arrowIdx + 2).trim();
          var mSlash = /^\/(.+)\/([gimsu]*)$/.exec(patRaw);
          try {
            var reRep = mSlash
              ? new RegExp(mSlash[1], mSlash[2].indexOf('g') >= 0 ? mSlash[2] : mSlash[2] + 'g')
              : new RegExp(patRaw, 'gi');
            rules.push({ mode: 'replace', re: reRep, replacement: repl });
          } catch (e1) {
            errors.push('第 ' + (i + 1) + ' 行正则无效');
          }
        } else {
          var mLine = /^\/(.+)\/([gimsu]*)$/.exec(line);
          try {
            var reDel = mLine ? new RegExp(mLine[1], mLine[2]) : new RegExp(line, 'i');
            rules.push({ mode: 'drop', re: reDel });
          } catch (e2) {
            errors.push('第 ' + (i + 1) + ' 行正则无效');
          }
        }
      }
      compiledRegexCache = { raw: str, rules: rules, errors: errors };
      return compiledRegexCache;
    }

    function parseTtmlTimeMs(raw) {
      var s = String(raw || '').trim();
      if (!s) return 0;
      var parts = s.split(':');
      var sec = 0;
      if (parts.length === 3) {
        sec = (parseFloat(parts[0]) || 0) * 3600 + (parseFloat(parts[1]) || 0) * 60 + (parseFloat(parts[2]) || 0);
      } else if (parts.length === 2) {
        sec = (parseFloat(parts[0]) || 0) * 60 + (parseFloat(parts[1]) || 0);
      } else {
        sec = parseFloat(s.replace(/s$/i, '')) || 0;
      }
      return Math.max(0, Math.round(sec * 1000));
    }

    function decodeXml(str) {
      return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;|&apos;/gi, "'");
    }

    function utf8ToBase64(input) {
      var str = String(input || '');
      var bytes = [];
      for (var i = 0; i < str.length; i += 1) {
        var code = str.charCodeAt(i);
        if (code < 0x80) {
          bytes.push(code);
        } else if (code < 0x800) {
          bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
          var next = str.charCodeAt(i + 1);
          var cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
          bytes.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 0x3f),
            0x80 | ((cp >> 6) & 0x3f),
            0x80 | (cp & 0x3f)
          );
          i += 1;
        } else {
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      }
      var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      var out = '';
      for (var j = 0; j < bytes.length; j += 3) {
        var b1 = bytes[j];
        var b2 = j + 1 < bytes.length ? bytes[j + 1] : 0;
        var b3 = j + 2 < bytes.length ? bytes[j + 2] : 0;
        var trip = (b1 << 16) | (b2 << 8) | b3;
        out += chars.charAt((trip >> 18) & 0x3f);
        out += chars.charAt((trip >> 12) & 0x3f);
        out += j + 1 < bytes.length ? chars.charAt((trip >> 6) & 0x3f) : '=';
        out += j + 2 < bytes.length ? chars.charAt(trip & 0x3f) : '=';
      }
      return out;
    }

    function formatLrcTag(ms) {
      var safe = Math.max(0, Math.round(Number(ms) || 0));
      var min = Math.floor(safe / 60000);
      var sec = Math.floor((safe % 60000) / 1000);
      var cs = Math.floor((safe % 1000) / 10);
      return (
        '[' +
        (min < 10 ? '0' + min : String(min)) +
        ':' +
        (sec < 10 ? '0' + sec : String(sec)) +
        '.' +
        (cs < 10 ? '0' + cs : String(cs)) +
        ']'
      );
    }

    // Encode ParsedLyrics into MELUNE KRC text so KrcParser.parseAuto preserves
    // 100% of word-by-word timing, translations, and romanizations natively on v3 & v2.9!
    function encodeParsedToKrc(parsed) {
      if (!parsed || !Array.isArray(parsed.lines) || !parsed.lines.length) return '';
      var lines = parsed.lines;
      var krcRows = [];
      var transRows = [];
      var romaRows = [];
      var hasTrans = false;
      var hasRoma = false;

      for (var i = 0; i < lines.length; i += 1) {
        var ln = lines[i];
        var startMs = Math.max(0, Math.round(Number(ln.startMs) || 0));
        var endMs = Math.max(startMs + 200, Math.round(Number(ln.endMs) || startMs + 3000));
        var durMs = Math.max(200, endMs - startMs);
        var body = '';
        if (Array.isArray(ln.words) && ln.words.length > 0) {
          for (var w = 0; w < ln.words.length; w += 1) {
            var wd = ln.words[w];
            var wOff = Math.max(0, Math.round(Number(wd.startMs || startMs) - startMs));
            var wDur = Math.max(40, Math.round(Number(wd.durationMs || ((wd.endMs || 0) - (wd.startMs || 0)) || 120)));
            body += '<' + wOff + ',' + wDur + ',0>' + String(wd.text || '').replace(/[<>]/g, '');
          }
        } else {
          body = String(ln.text || '').replace(/[<>]/g, '');
        }
        krcRows.push('[' + startMs + ',' + durMs + ']' + body);
        var t = String(ln.translation || '').trim();
        var r = String(ln.romanization || '').trim();
        if (t) hasTrans = true;
        if (r) hasRoma = true;
        transRows.push([t || '//']);
        romaRows.push([r || '//']);
      }

      var header = '';
      if (hasTrans || hasRoma) {
        var langContent = [];
        if (hasTrans) langContent.push({ language: 0, lyricContent: transRows, type: 1 });
        if (hasRoma) langContent.push({ language: 0, lyricContent: romaRows, type: 0 });
        header = '[language:' + utf8ToBase64(JSON.stringify({ content: langContent, version: 1 })) + ']\n';
      }
      return header + krcRows.join('\n');
    }

    function encodeParsedToLrc(parsed, field) {
      if (!parsed || !Array.isArray(parsed.lines)) return '';
      var out = [];
      for (var i = 0; i < parsed.lines.length; i += 1) {
        var ln = parsed.lines[i];
        var val = String((ln && ln[field]) || '').trim();
        if (val) out.push(formatLrcTag(ln.startMs) + val);
      }
      return out.join('\n');
    }

    function parseTtmlToParsedLyrics(xml) {
      var pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
      var lines = [];
      var m;
      while ((m = pRe.exec(xml)) !== null) {
        var attrs = m[1] || '';
        var inner = m[2] || '';
        var bM = /\bbegin="([^"]+)"/i.exec(attrs);
        var eM = /\bend="([^"]+)"/i.exec(attrs);
        var startMs = bM ? parseTtmlTimeMs(bM[1]) : 0;
        var endMs = eM ? parseTtmlTimeMs(eM[1]) : startMs + 3000;

        var translation = '';
        var romanization = '';
        var words = [];
        var spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
        var sm;
        while ((sm = spanRe.exec(inner)) !== null) {
          var sa = sm[1] || '';
          var st = decodeXml((sm[2] || '').replace(/<[^>]+>/g, ''));
          if (/x-translation/i.test(sa)) {
            translation += st;
          } else if (/x-roman/i.test(sa)) {
            romanization += st;
          } else {
            var sb = /\bbegin="([^"]+)"/i.exec(sa);
            var se = /\bend="([^"]+)"/i.exec(sa);
            if (sb && st) {
              var ws = parseTtmlTimeMs(sb[1]);
              var we = se ? parseTtmlTimeMs(se[1]) : ws + 250;
              words.push({
                text: st,
                startMs: ws,
                endMs: Math.max(we, ws + 40),
                durationMs: Math.max(40, we - ws)
              });
            }
          }
        }

        var plainText = words.length
          ? words.map(function (w) { return w.text; }).join('')
          : decodeXml(
              inner
                .replace(/<span[^>]*x-(?:translation|roman)[\s\S]*?<\/span>/gi, '')
                .replace(/<[^>]+>/g, '')
            ).trim();
        if (!plainText) continue;

        lines.push({
          startMs: startMs,
          endMs: Math.max(endMs, startMs + 200),
          text: plainText,
          translation: translation.trim() || undefined,
          romanization: romanization.trim() || undefined,
          words: words.length ? words : undefined
        });
      }
      if (lines.length < 3) return null;
      var wordSynced = lines.some(function (l) { return Boolean(l.words && l.words.length > 0); });
      var hasTrans = lines.some(function (l) { return Boolean(l.translation); });
      var hasRoma = lines.some(function (l) { return Boolean(l.romanization); });
      return {
        lines: lines,
        hasWordTiming: wordSynced,
        isWordSynced: wordSynced,
        hasTranslation: hasTrans,
        hasRomanization: hasRoma,
        source: 'amll-ttml'
      };
    }

    function kanaToRomaji(text) {
      var s = String(text || '');
      var out = '';
      var hasKana = false;
      var i = 0;
      while (i < s.length) {
        var ch = s.charAt(i);
        var pair = i + 1 < s.length ? s.slice(i, i + 2) : '';
        if (ch === 'っ' || ch === 'ッ') {
          var nextPair = i + 2 < s.length ? s.slice(i + 1, i + 3) : '';
          var nextR = KANA_DIGRAPH[nextPair] || KANA_SINGLE[s.charAt(i + 1)] || '';
          if (nextR && /^[a-z]/i.test(nextR)) {
            hasKana = true;
            out += nextR.charAt(0);
          }
          i += 1;
          continue;
        }
        if (ch === 'ー') {
          var lastVowel = /[aeiou]$/i.exec(out.trim());
          if (lastVowel) out = out.replace(/\s+$/, '') + lastVowel[0] + ' ';
          i += 1;
          continue;
        }
        if (KANA_DIGRAPH[pair]) {
          hasKana = true;
          out += KANA_DIGRAPH[pair] + ' ';
          i += 2;
          continue;
        }
        if (KANA_SINGLE[ch]) {
          hasKana = true;
          out += KANA_SINGLE[ch] + ' ';
          i += 1;
          continue;
        }
        if (/[a-zA-Z0-9\s'.,!?-]/.test(ch)) {
          out += ch;
        } else {
          out += ' ';
        }
        i += 1;
      }
      return hasKana ? out.replace(/\s+/g, ' ').trim() : '';
    }

    function detectCantoneseSong(lines, song) {
      if (song) {
        var meta = String(song.title || '') + ' ' + String(song.artist || '') + ' ' + String(song.album || '');
        if (/粤语|粵語|Cantonese/i.test(meta)) return true;
      }
      var markerHits = 0;
      for (var i = 0; i < lines.length; i += 1) {
        var t = String((lines[i] && lines[i].text) || '');
        if (CANTO_MARKER_RE.test(t)) {
          markerHits += 1;
          if (markerHits >= 2) return true;
        }
      }
      if (markerHits >= 1 && song && CANTO_ARTIST_HINT_RE.test(String(song.artist || '') + ' ' + String(song.title || ''))) {
        return true;
      }
      return false;
    }

    function hanToJyutping(text) {
      var s = String(text || '');
      if (!/[\u4e00-\u9fff]/.test(s)) return '';
      var tokens = [];
      var hitCount = 0;
      var hanCount = 0;
      for (var i = 0; i < s.length; i += 1) {
        var ch = s.charAt(i);
        if (/[\u4e00-\u9fff]/.test(ch)) {
          hanCount += 1;
          var jp = JYUTPING_MAP[ch];
          if (jp) {
            tokens.push(jp);
            hitCount += 1;
          } else {
            tokens.push(ch);
          }
        } else if (/[a-zA-Z0-9]/.test(ch)) {
          var word = ch;
          while (i + 1 < s.length && /[a-zA-Z0-9'-]/.test(s.charAt(i + 1))) {
            i += 1;
            word += s.charAt(i);
          }
          tokens.push(word);
        }
      }
      if (hanCount === 0 || hitCount < Math.max(1, Math.floor(hanCount * 0.45))) return '';
      return tokens.join(' ').trim();
    }

    function extractDirectNcmId(song) {
      if (!song) return '';
      if (song.sourcePlatform === 'netease' && song.extra && /^\d+$/.test(String(song.extra.trackId || ''))) {
        return String(song.extra.trackId);
      }
      var rawId = String(song.id || '');
      var m = /^(?:ncm_|ext_netease_|omni:netease:)(\d+)$/.exec(rawId);
      if (m && m[1]) return m[1];
      return '';
    }

    async function fetchTtmlByNcmId(ncmId) {
      if (!ncmId || !ctx.http || typeof ctx.http.request !== 'function') return null;
      var bases = [];
      var primary = String(config.mirrorBase || DEFAULT_MIRROR).trim().replace(/\/+$/, '');
      if (primary) bases.push(primary);
      if (bases.indexOf(DEFAULT_MIRROR) === -1) bases.push(DEFAULT_MIRROR);
      if (bases.indexOf(FALLBACK_MIRROR) === -1) bases.push(FALLBACK_MIRROR);

      for (var i = 0; i < bases.length; i += 1) {
        try {
          var tr = await ctx.http.request({
            url: bases[i] + '/' + encodeURIComponent(String(ncmId)) + '.ttml',
            method: 'GET',
            timeoutMs: 2000
          });
          if (tr && tr.status === 200 && tr.body && tr.body.indexOf('<p') >= 0) {
            var parsed = parseTtmlToParsedLyrics(tr.body);
            if (parsed) return parsed;
          }
        } catch (_e) {}
      }
      return null;
    }

    async function fetchAmllForSongInner(song, cacheKey) {
      try {
        var directId = extractDirectNcmId(song);
        if (directId) {
          var directHit = await fetchTtmlByNcmId(directId);
          if (directHit) {
            ttmlCache.set(cacheKey, directHit);
            config.amllHits = (Number(config.amllHits) || 0) + 1;
            lastHitSong = String(song.title || '');
            void saveConfig();
            ctx.ui.refreshPanel();
            return directHit;
          }
        }

        var primaryArtist = String(song.artist || '').split(/[/、,&，]+/)[0] || '';
        var kw = (String(song.title || '') + (primaryArtist ? ' ' + primaryArtist : '')).trim();
        var sr = await ctx.http.request({
          url: 'https://music.163.com/api/search/get/web?type=1&limit=3&s=' + encodeURIComponent(kw),
          method: 'GET',
          headers: { Referer: 'https://music.163.com/' },
          timeoutMs: 2000
        });
        var sj = JSON.parse((sr && sr.body) || '{}');
        var list = (sj && sj.result && Array.isArray(sj.result.songs) && sj.result.songs) || [];
        for (var i = 0; i < Math.min(2, list.length); i += 1) {
          var ncmId = list[i] && list[i].id;
          if (!ncmId || String(ncmId) === directId) continue;
          var hit = await fetchTtmlByNcmId(String(ncmId));
          if (hit) {
            ttmlCache.set(cacheKey, hit);
            config.amllHits = (Number(config.amllHits) || 0) + 1;
            lastHitSong = String(song.title || '');
            void saveConfig();
            ctx.ui.refreshPanel();
            return hit;
          }
        }
      } catch (_e2) {}

      if (ttmlCache.size > 160) {
        var firstKey = ttmlCache.keys().next().value;
        if (firstKey !== undefined) ttmlCache.delete(firstKey);
      }
      ttmlCache.set(cacheKey, null);
      return null;
    }

    async function fetchAmllForSong(song) {
      if (!config.enableAmllFetch || !song || !song.title) return null;
      if (!ctx.http || typeof ctx.http.request !== 'function') return null;
      var cacheKey = (String(song.title || '') + '|' + String(song.artist || '')).toLowerCase();
      if (ttmlCache.has(cacheKey)) return ttmlCache.get(cacheKey);
      var timer;
      try {
        return await Promise.race([
          fetchAmllForSongInner(song, cacheKey),
          new Promise(function (resolve) {
            timer = setTimeout(function () { resolve(null); }, 2600);
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    function applyEnhancementsToParsed(base, song) {
      if (!base || !Array.isArray(base.lines) || base.lines.length === 0) return base;
      var compiled = config.enableCustomRegex ? compileCustomRegexRules(config.customRegexRules) : { rules: [] };
      var rules = compiled.rules || [];
      var useJyutping =
        config.jyutpingMode === 'always' ||
        (config.jyutpingMode === 'auto' && detectCantoneseSong(base.lines, song));

      var nextLines = [];
      var removedSamples = [];
      var removedCount = 0;
      var romajiAdded = false;
      var jyutpingAdded = false;
      var zhConverted = false;
      var regexTouched = false;
      var totalLines = base.lines.length;

      for (var i = 0; i < totalLines; i += 1) {
        var line = base.lines[i];
        if (!line) continue;
        var rawTxt = String(line.text || '');
        var txt = rawTxt.replace(INLINE_TIME_RE, '').replace(/\u3000/g, ' ').replace(/\s{2,}/g, ' ').trim();
        var trans = line.translation ? String(line.translation).replace(INLINE_TIME_RE, '').trim() : '';
        var roma = line.romanization ? String(line.romanization).replace(INLINE_TIME_RE, '').trim() : '';
        var words = Array.isArray(line.words) ? line.words : undefined;

        if (!txt || txt === '//') {
          removedCount += 1;
          continue;
        }

        // 0. Built-in Smart Intro / Credit / Copyright / Watermark Purifier (ON by default!)
        if (config.enableIntroPurify && isIntroOrCreditNoise(txt, i, totalLines, line.startMs, song)) {
          removedCount += 1;
          if (removedSamples.length < 4) removedSamples.push(txt.slice(0, 26));
          continue;
        }

        // 0b. Optional backing-vocal / role parenthesis cleaner
        if (config.stripBackingParens && BACKING_PARENS_RE.test(txt)) {
          BACKING_PARENS_RE.lastIndex = 0;
          var cleanedVocal = txt.replace(BACKING_PARENS_RE, '').replace(/\s{2,}/g, ' ').trim();
          if (!cleanedVocal) {
            removedCount += 1;
            if (removedSamples.length < 4) removedSamples.push(txt.slice(0, 26));
            continue;
          }
          if (cleanedVocal !== txt) {
            txt = cleanedVocal;
            removedCount += 1;
            if (words && words.length) {
              words = words.map(function (w) {
                if (!w || !w.text) return w;
                BACKING_PARENS_RE.lastIndex = 0;
                var wt = String(w.text).replace(BACKING_PARENS_RE, '');
                return wt !== w.text ? Object.assign({}, w, { text: wt }) : w;
              }).filter(function (w) { return Boolean(w && w.text); });
            }
          }
        }

        // 1. Custom regex purification
        if (rules.length > 0) {
          var dropped = false;
          for (var r = 0; r < rules.length; r += 1) {
            var rule = rules[r];
            if (rule.mode === 'drop') {
              if (rule.re.test(txt)) {
                dropped = true;
                regexTouched = true;
                removedCount += 1;
                if (removedSamples.length < 4) removedSamples.push(txt.slice(0, 26));
                break;
              }
            } else if (rule.mode === 'replace') {
              var replaced = txt.replace(rule.re, rule.replacement).replace(/\s{2,}/g, ' ').trim();
              if (replaced !== txt) {
                txt = replaced;
                regexTouched = true;
              }
            }
          }
          if (dropped || !txt) continue;
        }

        if (trans === '//' || trans === txt) trans = '';
        if (roma === '//' || roma === txt) roma = '';

        // 2. Traditional <-> Simplified Chinese conversion
        if (config.zhConvertMode === 't2s' || config.zhConvertMode === 's2t') {
          var nextTxt = convertZhText(txt, config.zhConvertMode);
          if (nextTxt !== txt) {
            txt = nextTxt;
            zhConverted = true;
          }
          if (trans) {
            var nextTrans = convertZhText(trans, config.zhConvertMode);
            if (nextTrans !== trans) {
              trans = nextTrans;
              zhConverted = true;
            }
          }
          if (words && words.length) {
            words = words.map(function (w) {
              if (!w || !w.text) return w;
              var wt = convertZhText(w.text, config.zhConvertMode);
              return wt !== w.text ? Object.assign({}, w, { text: wt }) : w;
            });
          }
        }

        // 3. Japanese Kana -> Romaji OR Cantonese Jyutping romanization
        if (!roma) {
          if (config.autoRomaji && /[\u3040-\u30ff]/.test(txt)) {
            var genRoma = kanaToRomaji(txt);
            if (genRoma) {
              roma = genRoma;
              romajiAdded = true;
            }
          } else if (useJyutping && !/[\u3040-\u30ff]/.test(txt)) {
            var genJp = hanToJyutping(txt);
            if (genJp) {
              roma = genJp;
              jyutpingAdded = true;
            }
          }
        }

        nextLines.push(
          Object.assign({}, line, {
            text: txt,
            translation: trans || undefined,
            romanization: roma || undefined,
            words: words
          })
        );
      }

      if (nextLines.length === 0) return base;

      var dirtyStats = false;
      if (removedCount > 0) {
        config.purifiedLines = (Number(config.purifiedLines) || 0) + removedCount;
        config.purifiedSongs = (Number(config.purifiedSongs) || 0) + 1;
        lastCleanedSong = String((song && song.title) || '');
        lastCleanedCount = removedCount;
        lastCleanedSamples = removedSamples;
        dirtyStats = true;
      }
      if (romajiAdded) { config.romajiHits = (Number(config.romajiHits) || 0) + 1; dirtyStats = true; }
      if (jyutpingAdded) { config.jyutpingHits = (Number(config.jyutpingHits) || 0) + 1; dirtyStats = true; }
      if (zhConverted) { config.zhHits = (Number(config.zhHits) || 0) + 1; dirtyStats = true; }
      if (regexTouched) { config.regexHits = (Number(config.regexHits) || 0) + 1; dirtyStats = true; }
      if (dirtyStats) {
        void saveConfig();
        ctx.ui.refreshPanel();
      }

      var hasWord = nextLines.some(function (l) { return Boolean(l && l.words && l.words.length > 0); });
      var hasTrans = nextLines.some(function (l) { return Boolean(l && l.translation); });
      var hasRoma = nextLines.some(function (l) { return Boolean(l && l.romanization); });

      return Object.assign({}, base, {
        lines: nextLines,
        hasWordTiming: hasWord,
        isWordSynced: hasWord,
        hasTranslation: hasTrans,
        hasRomanization: hasRoma
      });
    }

    // 1. Register Lyric Provider (v3 provideLyricsFromPlugins fallback for missing lyrics)
    if (typeof ctx.registerLyricProvider === 'function') {
      ctx.registerLyricProvider({
        id: 'melune-lyric-cleaner',
        label: 'AMLL 开源逐字词库',
        async getLyrics(song) {
          if (!config.enableAmllFetch || !config.enableLyricProvider || !song || !song.title) return null;
          var amll = await fetchAmllForSong(song);
          if (!amll || !amll.lines || amll.lines.length < 3) return null;
          var enhanced = applyEnhancementsToParsed(amll, song);
          var krcText = encodeParsedToKrc(enhanced);
          if (!krcText) return null;
          return {
            lyric: krcText,
            tlyric: encodeParsedToLrc(enhanced, 'translation') || undefined,
            rlyric: encodeParsedToLrc(enhanced, 'romanization') || undefined,
            sourceLabel: 'AMLL 逐字'
          };
        }
      });
    }

    // 2. Register Lyric Filter (v3 filterLyricsWithPlugins + v2.9 lyric pipeline)
    ctx.registerLyricFilter(async function (parsed, song) {
      var anyActive =
        config.enableIntroPurify ||
        config.stripBackingParens ||
        config.enableAmllFetch ||
        config.autoRomaji ||
        config.jyutpingMode !== 'off' ||
        config.zhConvertMode !== 'off' ||
        (config.enableCustomRegex && Boolean(String(config.customRegexRules || '').trim()));
      if (!anyActive) return parsed;

      var base = parsed;
      var alreadyWordSynced = Boolean(
        base &&
          (base.hasWordTiming ||
            base.isWordSynced ||
            (Array.isArray(base.lines) && base.lines.some(function (l) { return Boolean(l && l.words && l.words.length > 0); })))
      );

      if (config.enableAmllFetch && song && (!base || !Array.isArray(base.lines) || base.lines.length < 3 || !alreadyWordSynced)) {
        var amll = await fetchAmllForSong(song);
        if (amll && amll.lines && amll.lines.length >= 3) {
          base = Object.assign({}, base || {}, amll);
        }
      }

      return applyEnhancementsToParsed(base, song);
    });

    // 3. Register Declarative 24-Block Panel
    ctx.registerPanel({
      title: '歌词增强 · 净化与 AMLL 逐字',
      getBadge: function () {
        var cleanLines = Number(config.purifiedLines || 0);
        var hits = Number(config.amllHits || 0);
        var noteHits = Number(config.romajiHits || 0) + Number(config.jyutpingHits || 0);
        if (cleanLines > 0) return { text: '已净化 ' + cleanLines + ' 行', tone: 'success' };
        if (config.zhConvertMode === 't2s') return { text: '繁→简 · 增强中', tone: 'accent' };
        if (config.zhConvertMode === 's2t') return { text: '简→繁 · 增强中', tone: 'accent' };
        if (hits > 0) return { text: 'AMLL ' + hits + ' 首', tone: 'success' };
        if (noteHits > 0) return { text: '注音 ' + noteHits + ' 首', tone: 'success' };
        if (!config.enableIntroPurify && !config.enableAmllFetch && !config.autoRomaji && config.jyutpingMode === 'off' && !config.enableCustomRegex) {
          return { text: '已关闭', tone: 'muted' };
        }
        return { text: '净化运行中', tone: 'accent' };
      },

      render: function () {
        var isGithubRaw = String(config.mirrorBase || '').indexOf('raw.githubusercontent.com') >= 0;
        var compiled = compileCustomRegexRules(config.customRegexRules);
        var activeRuleCount = config.enableCustomRegex ? compiled.rules.length : 0;

        var overviewBlocks = [
          {
            type: 'kv-grid',
            columns: 3,
            items: [
              { label: '已净化杂项', value: String(config.purifiedLines || 0) + ' 行', accent: true },
              { label: 'AMLL 逐字命中', value: String(config.amllHits || 0) + ' 首' },
              { label: '注音 / 繁简', value: String((config.romajiHits || 0) + (config.jyutpingHits || 0) + (config.zhHits || 0)) + ' 次' }
            ]
          },
          {
            type: 'button-row',
            buttons: [
              { id: 'applyNowBtn', label: '立即净化当前歌曲', action: 'applyNow', variant: 'primary' },
              { id: 'resetStatsBtn', label: '清零统计', action: 'resetStats', variant: 'secondary' }
            ]
          }
        ];

        if (lastCleanedSong && lastCleanedCount > 0) {
          var sampleStr = lastCleanedSamples.length ? '：' + lastCleanedSamples.join(' / ') : '';
          overviewBlocks.push({
            type: 'notice',
            tone: 'success',
            text: '《' + lastCleanedSong + '》已净化 ' + lastCleanedCount + ' 行' + sampleStr
          });
        }

        if (lastHitSong) {
          overviewBlocks.push({
            type: 'notice',
            tone: 'info',
            text: '最近命中 AMLL 开源逐字词库：' + lastHitSong
          });
        }

        var coreBlocks = [
          {
            type: 'toggle',
            id: 'enableIntroPurify',
            label: '智能净化开头与结尾杂项信息',
            sub: '自动剔除作词/作曲/编曲/录音混音母带、歌名-歌手标题行、影视主题曲头与版权水印',
            value: Boolean(config.enableIntroPurify),
            action: 'toggle'
          },
          {
            type: 'toggle',
            id: 'stripBackingParens',
            label: '隐藏伴唱与男女声括号标注',
            sub: '自动清理 (合) / (和声) / (伴唱) / (男) / (女) 等行内标注并保留逐字轴',
            value: Boolean(config.stripBackingParens),
            action: 'toggle'
          },
          {
            type: 'toggle',
            id: 'enableAmllFetch',
            label: 'AMLL 开源逐字歌词增强',
            sub: '原歌词非逐字或缺失时，拉取 MIT 开源 amll-ttml-db 逐字时间轴与双语翻译',
            value: Boolean(config.enableAmllFetch),
            action: 'toggle'
          },
          {
            type: 'toggle',
            id: 'enableLyricProvider',
            label: '无歌词曲目 AMLL 兜底直拉',
            sub: '接入 v3 歌词提供器（provideLyrics），本地/三方曲目缺词时自动补全逐字歌词',
            value: Boolean(config.enableLyricProvider),
            action: 'toggle'
          },
          {
            type: 'segmented',
            id: 'zhConvertMode',
            label: '繁简中文歌词互转（离线词表）',
            value: config.zhConvertMode,
            action: 'setZhMode',
            options: [
              { id: 'off', label: '保持原字' },
              { id: 't2s', label: '繁体 → 简体' },
              { id: 's2t', label: '简体 → 繁体' }
            ]
          },
          {
            type: 'toggle',
            id: 'autoRomaji',
            label: '日语假名自动补全罗马音',
            sub: '原歌词缺少音译时自动为平假名/片假名生成轻量罗马音',
            value: Boolean(config.autoRomaji),
            action: 'toggle'
          },
          {
            type: 'filter-chips',
            title: '粤语歌词粤拼（Jyutping）注音提示',
            items: [
              { id: 'jp-auto', label: '智能识别粤语歌（推荐）', active: config.jyutpingMode === 'auto', action: 'setJyutpingMode', payload: { mode: 'auto' } },
              { id: 'jp-always', label: '全部中文启用粤拼', active: config.jyutpingMode === 'always', action: 'setJyutpingMode', payload: { mode: 'always' } },
              { id: 'jp-off', label: '关闭粤拼', active: config.jyutpingMode === 'off', action: 'setJyutpingMode', payload: { mode: 'off' } }
            ]
          }
        ];

        var regexBlocks = [
          {
            type: 'toggle',
            id: 'enableCustomRegex',
            label: '启用自定义正则净化规则',
            sub: '支持按行过滤或行内替换（格式：/正则/i 或 匹配模式 => 替换内容）',
            value: Boolean(config.enableCustomRegex),
            action: 'toggle'
          },
          {
            type: 'text-input',
            id: 'customRegexRules',
            label: '净化规则列表（每行一条，# 开头为注释）',
            placeholder: '/版权|水印/i\n（Live） => ',
            value: config.customRegexRules || '',
            multiline: true,
            rows: 4,
            clearable: true,
            submitLabel: '保存规则',
            action: 'saveRegexRules',
            hint: compiled.errors.length
              ? '规则语法提示：' + compiled.errors.join('；')
              : '当前已解析 ' + compiled.rules.length + ' 条有效正则规则'
          },
          {
            type: 'button-row',
            buttons: [
              { id: 'loadRegexPreset', label: '填入常用净化模板', action: 'loadRegexPreset', variant: 'secondary' },
              { id: 'clearRegexRules', label: '清空规则', action: 'clearRegexRules', variant: 'danger' }
            ]
          }
        ];

        return {
          displayMode: 'sheet',
          subtitle: 'v2.3.0 · 开头制作/版权净化 · AMLL 逐字增强 · 繁简互转 · 日语罗马音 / 粤拼 · 自定义正则',
          sections: [
            { title: '净化与增强统计', blocks: overviewBlocks },
            { title: '净化、逐字与注音引擎', blocks: coreBlocks },
            {
              blocks: [
                {
                  type: 'collapsible',
                  id: 'regexPurifyFold',
                  title: '自定义正则净化规则',
                  badge: activeRuleCount > 0 ? activeRuleCount + ' 条生效' : '未启用',
                  defaultOpen: Boolean(config.enableCustomRegex),
                  blocks: regexBlocks
                },
                {
                  type: 'collapsible',
                  id: 'amllMirrorFold',
                  title: 'AMLL 词库线路与缓存',
                  badge: isGithubRaw ? 'GitHub Raw' : 'jsDelivr CDN',
                  defaultOpen: false,
                  blocks: [
                    {
                      type: 'filter-chips',
                      title: '开源 AMLL-TTML-DB 镜像源',
                      items: [
                        {
                          id: 'mir-jsdelivr',
                          label: 'jsDelivr CDN（推荐）',
                          active: !isGithubRaw,
                          action: 'setMirror',
                          payload: { url: DEFAULT_MIRROR }
                        },
                        {
                          id: 'mir-github',
                          label: 'GitHub Raw',
                          active: isGithubRaw,
                          action: 'setMirror',
                          payload: { url: FALLBACK_MIRROR }
                        }
                      ]
                    },
                    {
                      type: 'button-row',
                      buttons: [
                        { id: 'clearTtmlCache', label: '清空歌词匹配缓存', action: 'clearCache', variant: 'secondary' }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        };
      },

      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'applyNow') {
          triggerReloadCurrentLyrics();
          ctx.ui.toast('已对当前歌曲重新执行歌词净化与增强');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'resetStats') {
          config = Object.assign({}, config, {
            purifiedLines: 0,
            purifiedSongs: 0,
            amllHits: 0,
            romajiHits: 0,
            jyutpingHits: 0,
            zhHits: 0,
            regexHits: 0
          });
          lastCleanedSong = '';
          lastCleanedCount = 0;
          lastCleanedSamples = [];
          await saveConfig();
          ctx.ui.toast('已清零累计统计');
          ctx.ui.refreshPanel();
          return;
        }
        if (
          action === 'toggle' &&
          (p.id === 'enableIntroPurify' ||
            p.id === 'stripBackingParens' ||
            p.id === 'enableAmllFetch' ||
            p.id === 'enableLyricProvider' ||
            p.id === 'autoRomaji' ||
            p.id === 'enableCustomRegex')
        ) {
          var next = {};
          next[p.id] = Boolean(p.value);
          config = Object.assign({}, config, next);
          await saveConfig();
          triggerReloadCurrentLyrics();
          ctx.ui.toast('已更新设置并立即应用到当前歌词');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setZhMode' && p.value) {
          var zMode = String(p.value);
          if (zMode === 'off' || zMode === 't2s' || zMode === 's2t') {
            config = Object.assign({}, config, { zhConvertMode: zMode });
            await saveConfig();
            triggerReloadCurrentLyrics();
            ctx.ui.toast(zMode === 't2s' ? '已开启歌词繁体转简体' : zMode === 's2t' ? '已开启歌词简体转繁体' : '已恢复歌词原字显示');
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'setJyutpingMode' && p.mode) {
          var jMode = String(p.mode);
          if (jMode === 'off' || jMode === 'auto' || jMode === 'always') {
            config = Object.assign({}, config, { jyutpingMode: jMode });
            await saveConfig();
            triggerReloadCurrentLyrics();
            ctx.ui.toast(jMode === 'off' ? '已关闭粤拼注音' : jMode === 'always' ? '已设为全部中文启用粤拼' : '已开启粤语歌智能粤拼注音');
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'saveRegexRules') {
          var rawRules = String(p.value || '');
          var res = compileCustomRegexRules(rawRules);
          config = Object.assign({}, config, {
            customRegexRules: rawRules,
            enableCustomRegex: res.rules.length > 0 ? true : config.enableCustomRegex
          });
          await saveConfig();
          triggerReloadCurrentLyrics();
          ctx.ui.toast(
            res.errors.length
              ? '已保存，但存在格式警告：' + res.errors[0]
              : '已保存 ' + res.rules.length + ' 条自定义净化规则并立即生效'
          );
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'loadRegexPreset') {
          config = Object.assign({}, config, {
            customRegexRules: DEFAULT_REGEX_PRESET,
            enableCustomRegex: true
          });
          compileCustomRegexRules(DEFAULT_REGEX_PRESET);
          await saveConfig();
          triggerReloadCurrentLyrics();
          ctx.ui.toast('已载入常用净化正则模板并立即生效');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'clearRegexRules') {
          config = Object.assign({}, config, {
            customRegexRules: '',
            enableCustomRegex: false
          });
          compileCustomRegexRules('');
          await saveConfig();
          triggerReloadCurrentLyrics();
          ctx.ui.toast('已清空自定义净化规则');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setMirror' && p.url) {
          config = Object.assign({}, config, { mirrorBase: String(p.url) });
          ttmlCache.clear();
          await saveConfig();
          ctx.ui.toast('已切换 AMLL 开源词库镜像源');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'clearCache') {
          ttmlCache.clear();
          ctx.ui.toast('已清空会话歌词缓存');
          ctx.ui.refreshPanel();
        }
      }
    });
  }
});
