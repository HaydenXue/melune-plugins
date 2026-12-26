// melune-lyric-cleaner v2.1.0 (melune-ext/v1, strict ES2019)
// Official Lyric Enhancer: MIT open-source AMLL TTML word-by-word lyrics + Kana-to-Romaji helper.
// Credit/staff-line filtering is handled natively by MELUNE core (filterLyricCredits).
// Strictly ES2019: zero optional chaining, zero nullish coalescing, zero Unicode property escapes.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var CONFIG_KEY = 'config.v1';
    var DEFAULT_MIRROR = 'https://cdn.jsdelivr.net/gh/Steve-xmh/amll-ttml-db@main/ncm-lyrics';
    var FALLBACK_MIRROR = 'https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/ncm-lyrics';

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

    var DEFAULT_CONFIG = {
      enableAmllFetch: true,
      autoRomaji: true,
      mirrorBase: DEFAULT_MIRROR,
      amllHits: 0,
      romajiHits: 0
    };

    var saved = await ctx.storage.get(CONFIG_KEY, null);
    var config = {
      enableAmllFetch: saved && typeof saved.enableAmllFetch === 'boolean' ? saved.enableAmllFetch : DEFAULT_CONFIG.enableAmllFetch,
      autoRomaji: saved && typeof saved.autoRomaji === 'boolean' ? saved.autoRomaji : DEFAULT_CONFIG.autoRomaji,
      mirrorBase: saved && saved.mirrorBase ? String(saved.mirrorBase) : DEFAULT_CONFIG.mirrorBase,
      amllHits: saved && Number(saved.amllHits) > 0 ? Number(saved.amllHits) : 0,
      romajiHits: saved && Number(saved.romajiHits) > 0 ? Number(saved.romajiHits) : 0
    };
    var lastHitSong = '';
    var ttmlCache = new Map();

    async function saveConfig() {
      await ctx.storage.set(CONFIG_KEY, config);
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

    function extractDirectNcmId(song) {
      if (!song) return '';
      if (song.sourcePlatform === 'netease' && song.extra && /^\d+$/.test(String(song.extra.trackId || ''))) {
        return String(song.extra.trackId);
      }
      var rawId = String(song.id || '');
      var m = /^(?:ncm_|ext_netease_)(\d+)$/.exec(rawId);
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
            timeoutMs: 1800
          });
          if (tr && tr.status === 200 && tr.body && tr.body.indexOf('<p') >= 0) {
            var parsed = parseTtmlToParsedLyrics(tr.body);
            if (parsed) return parsed;
          }
        } catch (e) {}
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
          timeoutMs: 1800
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
      } catch (e) {}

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
            timer = setTimeout(function () { resolve(null); }, 2200);
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    ctx.registerLyricFilter(async function (parsed, song) {
      if (!config.enableAmllFetch && !config.autoRomaji) {
        return parsed;
      }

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

      if (!base || !Array.isArray(base.lines) || base.lines.length === 0) {
        return base;
      }

      var lines = base.lines;
      var nextLines = [];
      var romajiAdded = false;

      for (var i = 0; i < lines.length; i += 1) {
        var line = lines[i];
        var roma = line && line.romanization;
        if (config.autoRomaji && !roma && line && /[\u3040-\u30ff]/.test(String(line.text || ''))) {
          var gen = kanaToRomaji(line.text);
          if (gen) {
            roma = gen;
            romajiAdded = true;
          }
        }
        if (roma !== (line && line.romanization)) {
          nextLines.push(Object.assign({}, line, { romanization: roma }));
        } else {
          nextLines.push(line);
        }
      }

      if (romajiAdded) {
        config.romajiHits = (Number(config.romajiHits) || 0) + 1;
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
    });

    ctx.registerPanel({
      title: '歌词增强 · AMLL 逐字与罗马音',
      getBadge: function () {
        if (!config.enableAmllFetch && !config.autoRomaji) {
          return { text: '已关闭', tone: 'muted' };
        }
        var hits = Number(config.amllHits || 0);
        var romaHits = Number(config.romajiHits || 0);
        if (hits > 0) return { text: 'AMLL ' + hits + ' 首', tone: 'success' };
        if (romaHits > 0) return { text: '罗马音 ' + romaHits + ' 首', tone: 'success' };
        return { text: '增强运行中', tone: 'accent' };
      },

      render: function () {
        var isGithubRaw = String(config.mirrorBase || '').indexOf('raw.githubusercontent.com') >= 0;
        var blocks = [
          {
            type: 'kv-grid',
            columns: 3,
            items: [
              { label: 'AMLL 逐字命中', value: String(config.amllHits || 0) + ' 首', accent: true },
              { label: '罗马音补全', value: String(config.romajiHits || 0) + ' 首' },
              { label: '词库线路', value: isGithubRaw ? 'GitHub Raw' : 'jsDelivr CDN' }
            ]
          }
        ];

        if (lastHitSong) {
          blocks.push({
            type: 'notice',
            tone: 'info',
            text: '最近命中 AMLL 开源逐字词库：' + lastHitSong
          });
        }

        blocks.push(
          {
            type: 'toggle',
            id: 'enableAmllFetch',
            label: 'AMLL 开源逐字歌词增强',
            sub: '原歌词非逐字或缺失时，自动拉取 GitHub MIT 开源 amll-ttml-db 逐字词与双语翻译',
            value: Boolean(config.enableAmllFetch),
            action: 'toggle'
          },
          {
            type: 'toggle',
            id: 'autoRomaji',
            label: '日语假名自动补全罗马音',
            sub: '原歌词缺少音译时自动为平假名/片假名生成轻量罗马音',
            value: Boolean(config.autoRomaji),
            action: 'toggle'
          }
        );

        return {
          displayMode: 'sheet',
          subtitle: '实时作用于歌词渲染链：AMLL TTML 逐字增强 · 日语罗马音补全（作词作曲等制作信息过滤已内置于弥音播放器）。',
          sections: [
            {
              title: '歌词增强开关',
              blocks: blocks
            },
            {
              blocks: [
                {
                  type: 'collapsible',
                  id: 'amllMirrorFold',
                  title: '词库线路与缓存',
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
        if (action === 'toggle' && payload && (payload.id === 'enableAmllFetch' || payload.id === 'autoRomaji')) {
          var next = {};
          next[payload.id] = Boolean(payload.value);
          config = Object.assign({}, config, next);
          await saveConfig();
          ctx.ui.toast('切歌或重进歌词页后立即生效');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setMirror' && payload && payload.url) {
          config = Object.assign({}, config, { mirrorBase: String(payload.url) });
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
