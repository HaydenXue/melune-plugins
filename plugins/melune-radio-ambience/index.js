// melune-radio-ambience v1.0.1 (melune-ext/v1, strict ES2019)
// Open-source Radio Browser global music stations & ambient focus streams.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var API_HOSTS = [
      'https://de1.api.radio-browser.info',
      'https://at1.api.radio-browser.info',
      'https://nl1.api.radio-browser.info'
    ];
    var RADIO_HEADERS = {
      'User-Agent': 'MELUNE-Radio/1.1',
      'Icy-MetaData': '1'
    };
    var STORAGE_CACHE_KEY = 'radio_ambience.url_cache.v1';
    var MAX_URL_CACHE = 200;

    var GENRES = [
      { id: 'lofi', label: 'Lo-Fi 专注' },
      { id: 'ambient', label: '白噪音/氛围' },
      { id: 'jazz', label: '爵士 Jazz' },
      { id: 'classical', label: '古典音乐' },
      { id: 'chinese', label: '华语电台' },
      { id: 'jpop', label: '日音 J-Pop' },
      { id: 'chillout', label: '轻音 Chill' }
    ];

    var activeGenre = 'lofi';
    var keyword = '';
    var loading = false;
    var stations = [];
    var stationUrlById = {};

    try {
      var savedCache = await ctx.storage.get(STORAGE_CACHE_KEY, null);
      if (savedCache && typeof savedCache === 'object' && !Array.isArray(savedCache)) {
        stationUrlById = savedCache;
      }
    } catch (_e) {
      stationUrlById = {};
    }

    function safeLog(level, message) {
      try {
        if (typeof ctx.log === 'function') {
          ctx.log(level, String(message || ''));
        }
      } catch (_e) {
        // ignore
      }
    }

    function isUnsupportedPlaylistOrHls(url) {
      var s = String(url || '').trim();
      if (!/^https?:\/\//i.test(s)) return true;
      if (/\.m3u8($|[?#])/i.test(s)) return true;
      if (/\.pls($|[?#])/i.test(s)) return true;
      if (/[?&]hls=1(&|$)/i.test(s)) return true;
      return false;
    }

    function isM3uPlaylistUrl(url) {
      return /\.m3u($|[?#])/i.test(String(url || '').trim());
    }

    async function persistUrlCache() {
      var keys = Object.keys(stationUrlById);
      if (keys.length > MAX_URL_CACHE) {
        var trimmed = {};
        var start = keys.length - MAX_URL_CACHE;
        for (var i = start; i < keys.length; i += 1) {
          trimmed[keys[i]] = stationUrlById[keys[i]];
        }
        stationUrlById = trimmed;
      }
      try {
        await ctx.storage.set(STORAGE_CACHE_KEY, stationUrlById);
      } catch (_e) {
        // non-fatal
      }
    }

    async function fetchRadioJson(path) {
      var lastErr = null;
      for (var i = 0; i < API_HOSTS.length; i += 1) {
        try {
          var res = await ctx.http.request({
            url: API_HOSTS[i] + path,
            method: 'GET',
            headers: { 'User-Agent': 'MELUNE-Radio/1.1' },
            connectTimeoutMs: 6000,
            readTimeoutMs: 10000
          });
          if (res && res.status >= 200 && res.status < 300) {
            return JSON.parse(res.body || '[]');
          }
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr || new Error('电台目录接口暂不可达');
    }

    async function resolveM3uToDirectUrl(m3uUrl) {
      try {
        var res = await ctx.http.request({
          url: m3uUrl,
          method: 'GET',
          headers: { 'User-Agent': 'MELUNE-Radio/1.1', Accept: '*/*' },
          connectTimeoutMs: 5000,
          readTimeoutMs: 8000
        });
        if (!res || res.status < 200 || res.status >= 400 || !res.body) {
          return '';
        }
        var lines = String(res.body).split(/\r?\n/);
        for (var i = 0; i < lines.length; i += 1) {
          var line = lines[i].trim();
          if (!line || line.charAt(0) === '#') continue;
          if (/^https?:\/\//i.test(line) && !isUnsupportedPlaylistOrHls(line)) {
            return line;
          }
        }
      } catch (e) {
        safeLog('warn', 'Failed to resolve .m3u playlist (' + m3uUrl + '): ' + ((e && e.message) || String(e)));
      }
      return '';
    }

    async function lookupStationUrlByUuid(uuid) {
      var cleanUuid = String(uuid || '').trim();
      if (!cleanUuid || cleanUuid.indexOf('http') === 0) return '';
      try {
        var rows = await fetchRadioJson('/json/stations/byuuid/' + encodeURIComponent(cleanUuid));
        if (Array.isArray(rows) && rows[0]) {
          var u = String(rows[0].url_resolved || rows[0].url || '').trim();
          if (u && !isUnsupportedPlaylistOrHls(u)) {
            return u;
          }
        }
      } catch (_e) {
        // non-fatal
      }
      return '';
    }

    function toRadioSong(st) {
      var url = String(st.url_resolved || st.url || '').trim();
      var uuid = String(st.stationuuid || '').trim();
      var songId = 'radio:' + (uuid || url);
      var br = Number(st.bitrate || 0);
      var tags = String(st.tags || '')
        .split(',')
        .map(function (t) {
          return t.trim();
        })
        .filter(Boolean)
        .slice(0, 3)
        .join(' · ');

      stationUrlById[songId] = url;
      if (uuid) stationUrlById[uuid] = url;

      return {
        id: songId,
        hash: '',
        title: String(st.name || 'Live Radio').trim(),
        artist: (st.countrycode ? '[' + st.countrycode + '] ' : '') + (br > 0 ? br + 'kbps ' : '') + (tags || 'Live Stream'),
        album: '全球网络电台',
        coverUrl: String(st.favicon || '').replace(/^http:\/\//i, 'https://'),
        duration: 0,
        isLiveStream: true,
        lyricsMode: 'unsupported',
        resolvedUrl: url,
        sourcePluginId: 'melune-radio-ambience',
        sourceTrackId: uuid,
        extra: {
          streamUrl: url,
          stationUuid: uuid,
          bitrate: br
        }
      };
    }

    async function loadStations(tagOrQuery, isSearch) {
      loading = true;
      ctx.ui.refreshPanel();
      try {
        var path = isSearch
          ? '/json/stations/byname/' + encodeURIComponent(tagOrQuery) + '?limit=35&hidebroken=true&order=votes&reverse=true'
          : '/json/stations/bytag/' + encodeURIComponent(tagOrQuery) + '?limit=35&hidebroken=true&order=votes&reverse=true';
        var rows = await fetchRadioJson(path);
        var filtered = (Array.isArray(rows) ? rows : []).filter(function (r) {
          if (!r) return false;
          if (r.lastcheckok === 0 || r.lastcheckok === '0') return false;
          if (Number(r.hls) === 1) return false;
          var u = String(r.url_resolved || r.url || '').trim();
          return !isUnsupportedPlaylistOrHls(u);
        });
        stations = filtered.slice(0, 25).map(toRadioSong);
        void persistUrlCache();
      } catch (e) {
        ctx.ui.toast((e && e.message) || '加载电台失败');
      } finally {
        loading = false;
        ctx.ui.refreshPanel();
      }
    }

    // Register Audio Resolver so saved/synced/queued live radio tracks always resolve cleanly
    if (typeof ctx.registerAudioResolver === 'function') {
      ctx.registerAudioResolver({
        id: 'melune-radio-ambience',
        label: '全球开源电台直播流',
        async searchCandidates() {
          return [];
        },
        async resolveCandidate() {
          return null;
        },
        async resolveFallback(song) {
          if (!song) return null;
          var rawId = String(song.id || '').trim();
          var isRadioTrack =
            song.sourcePluginId === 'melune-radio-ambience' || rawId.indexOf('radio:') === 0;
          if (!isRadioTrack) return null;

          var extra = song.extra && typeof song.extra === 'object' ? song.extra : {};
          var uuid = String(
            song.sourceTrackId ||
              extra.stationUuid ||
              (rawId.indexOf('radio:') === 0 ? rawId.slice(6) : '')
          ).trim();

          var streamUrl = String(
            song.resolvedUrl ||
              extra.streamUrl ||
              stationUrlById[rawId] ||
              (uuid ? stationUrlById[uuid] : '') ||
              (/^https?:\/\//i.test(uuid) ? uuid : '')
          ).trim();

          if ((!streamUrl || isUnsupportedPlaylistOrHls(streamUrl)) && uuid) {
            streamUrl = await lookupStationUrlByUuid(uuid);
          }

          if (!streamUrl || isUnsupportedPlaylistOrHls(streamUrl)) {
            return null;
          }

          if (isM3uPlaylistUrl(streamUrl)) {
            var directUrl = await resolveM3uToDirectUrl(streamUrl);
            if (!directUrl) return null;
            streamUrl = directUrl;
          }

          stationUrlById[rawId] = streamUrl;
          if (uuid) stationUrlById[uuid] = streamUrl;

          return {
            url: streamUrl,
            quality: '320',
            sourceTag: '开源电台 · 直播',
            headers: RADIO_HEADERS
          };
        }
      });
    }

    ctx.registerPanel({
      title: '全球开源电台与白噪音',
      getBadge: function () {
        if (stations.length) return { text: stations.length + ' 频道', tone: 'accent' };
        return { text: 'Radio Browser', tone: 'muted' };
      },
      async render() {
        return {
          displayMode: 'page',
          sections: [
            {
              blocks: [
                {
                  type: 'compact-header',
                  title: '全球开源电台 & 专注白噪音',
                  subtitle: 'Radio Browser 开源目录 · 零广告 24 小时直播流',
                  primaryAction: { label: '保存当前列表到本地歌单', action: 'saveLocal', disabled: !stations.length }
                },
                {
                  type: 'filter-chips',
                  items: GENRES.map(function (g) {
                    return { id: 'rd-' + g.id, label: g.label, active: !keyword && activeGenre === g.id, action: 'pickGenre', payload: { genre: g.id } };
                  })
                },
                {
                  type: 'search-bar',
                  id: 'rdSearch',
                  placeholder: '搜索全球电台名称（如 Rain / BBC / NHK / 经典）…',
                  value: keyword,
                  submitLabel: loading ? '搜索中' : '搜索',
                  action: 'runSearch',
                  clearAction: 'clearSearch'
                },
                {
                  type: 'track-list',
                  emptyText: loading ? '正在连接全球电台目录…' : '暂无电台，点击流派标签加载',
                  items: stations.map(function (s, idx) {
                    return {
                      id: s.id,
                      title: s.title,
                      artist: s.artist,
                      coverUrl: s.coverUrl,
                      action: 'playAt',
                      payload: { index: idx }
                    };
                  })
                }
              ]
            }
          ]
        };
      },
      async onAction(action, payload) {
        if (action === 'pickGenre' && payload && payload.genre) {
          keyword = '';
          activeGenre = String(payload.genre);
          await loadStations(activeGenre, false);
          return;
        }
        if (action === 'runSearch') {
          keyword = String((payload && payload.value) || '').trim();
          if (!keyword) return;
          await loadStations(keyword, true);
          return;
        }
        if (action === 'clearSearch') {
          keyword = '';
          await loadStations(activeGenre, false);
          return;
        }
        if (action === 'playAt' && stations.length) {
          await ctx.player.playTracks(stations, Number(payload && payload.index) || 0);
          return;
        }
        if (action === 'saveLocal' && stations.length && ctx.localPlaylists) {
          var title = keyword ? '网络电台 · ' + keyword : '全球电台 · ' + activeGenre.toUpperCase();
          var pl = await ctx.localPlaylists.create(title, '由全球开源电台与白噪音插件导入');
          if (pl && pl.id) {
            var added = await ctx.localPlaylists.addTracks(pl.id, stations.slice(0, 20));
            var count = typeof added === 'number' ? added : (added && typeof added.added === 'number' ? added.added : Math.min(20, stations.length));
            ctx.ui.toast('已保存 ' + count + ' 个电台到本地混合歌单');
          }
        }
      }
    });

    void loadStations(activeGenre, false);
  }
});
