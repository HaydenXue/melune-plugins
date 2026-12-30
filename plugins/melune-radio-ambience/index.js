// melune-radio-ambience v1.2.0 (melune-ext/v1 + schemaVersion 2, strict ES2019)
// Open-source Radio Browser global music stations & ambient focus streams with full v2/v3 compatibility.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var PLUGIN_ID = 'melune-radio-ambience';
    var WORKSPACE_ID = 'radio';
    var ACCENT_COLOR = '#0EA5E9';
    var API_HOSTS = [
      'https://de1.api.radio-browser.info',
      'https://at1.api.radio-browser.info',
      'https://nl1.api.radio-browser.info',
      'https://fi1.api.radio-browser.info'
    ];
    var RADIO_HEADERS = {
      'User-Agent': 'MELUNE-Radio/1.2',
      'Icy-MetaData': '1'
    };
    var STORAGE_CACHE_KEY = 'radio_ambience.url_cache.v1';
    var STORAGE_FAVS_KEY = 'radio_ambience.favorites.v1';
    var STORAGE_PREF_KEY = 'radio_ambience.prefs.v1';
    var MAX_URL_CACHE = 200;

    var GENRES = [
      { id: 'lofi', label: 'Lo-Fi 专注', sub: '学习与编程氛围节奏', color: 'linear-gradient(135deg, #0EA5E9, #6366F1)' },
      { id: 'ambient', label: '白噪音/氛围', sub: '自然声景与冥想助眠', color: 'linear-gradient(135deg, #0D9488, #2DD4BF)' },
      { id: 'jazz', label: '爵士 Jazz', sub: '深夜咖啡馆与经典爵士', color: 'linear-gradient(135deg, #D97706, #F59E0B)' },
      { id: 'classical', label: '古典音乐', sub: '交响乐与室内乐直播', color: 'linear-gradient(135deg, #7C3AED, #A78BFA)' },
      { id: 'chinese', label: '华语电台', sub: '华语流行与怀旧金曲', color: 'linear-gradient(135deg, #E11D48, #FB7185)' },
      { id: 'jpop', label: '日音 J-Pop', sub: '日系流行与动漫电台', color: 'linear-gradient(135deg, #EC4899, #F472B6)' },
      { id: 'chillout', label: '轻音 Chill', sub: '弛放电子与轻音乐', color: 'linear-gradient(135deg, #2563EB, #38BDF8)' }
    ];

    var HOT_SEARCH_TERMS = [
      { keyword: 'Lo-Fi', desc: '专注学习节奏' },
      { keyword: 'Ambient', desc: '白噪音与自然氛围' },
      { keyword: 'Jazz', desc: '全球爵士直播' },
      { keyword: 'Classical', desc: '古典交响电台' },
      { keyword: 'Chillout', desc: '轻松弛放音乐' },
      { keyword: 'Rain', desc: '雨声与助眠白噪音' },
      { keyword: 'BBC', desc: '国际广播电台' },
      { keyword: 'NHK', desc: '日本公共电台' },
      { keyword: 'Anime', desc: '日系动漫音乐' },
      { keyword: 'Chinese', desc: '华语音乐电台' }
    ];

    var activeGenre = 'lofi';
    var keyword = '';
    var loading = false;
    var stations = [];
    var stationUrlById = {};
    var favoriteStations = [];
    var genreCache = {};

    try {
      var savedCache = await ctx.storage.get(STORAGE_CACHE_KEY, null);
      if (savedCache && typeof savedCache === 'object' && !Array.isArray(savedCache)) {
        stationUrlById = savedCache;
      }
    } catch (_e) {
      stationUrlById = {};
    }

    try {
      var savedFavs = await ctx.storage.get(STORAGE_FAVS_KEY, null);
      if (Array.isArray(savedFavs)) {
        favoriteStations = savedFavs.filter(function (s) {
          return Boolean(s && s.id && s.title);
        }).map(function (s) {
          return Object.assign({}, s, { isLiveStream: true, isLive: true, duration: 0, durationSec: 0, fileFormat: 'LIVE' });
        });
      }
    } catch (_e2) {
      favoriteStations = [];
    }

    try {
      var savedPref = await ctx.storage.get(STORAGE_PREF_KEY, null);
      if (savedPref && savedPref.activeGenre) {
        activeGenre = String(savedPref.activeGenre);
      }
    } catch (_e3) {}

    function safeLog(level, message) {
      try {
        if (typeof ctx.log === 'function') {
          ctx.log(level, String(message || ''));
        }
      } catch (_e) {
        // ignore
      }
    }

    function getTimeGreeting() {
      var h = new Date().getHours();
      if (h < 6) return '夜深了';
      if (h < 12) return '早安';
      if (h < 18) return '午后好';
      return '晚上好';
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

    async function persistFavorites() {
      try {
        await ctx.storage.set(STORAGE_FAVS_KEY, favoriteStations.slice(0, 100));
      } catch (_e) {
        // non-fatal
      }
    }

    function isFavoriteId(songId) {
      var target = String(songId || '');
      for (var i = 0; i < favoriteStations.length; i += 1) {
        if (favoriteStations[i].id === target) return true;
      }
      return false;
    }

    async function toggleFavoriteStation(song) {
      if (!song || !song.id) return false;
      var idx = -1;
      for (var i = 0; i < favoriteStations.length; i += 1) {
        if (favoriteStations[i].id === song.id) {
          idx = i;
          break;
        }
      }
      if (idx >= 0) {
        favoriteStations.splice(idx, 1);
        await persistFavorites();
        return false;
      }
      favoriteStations.unshift(song);
      if (favoriteStations.length > 100) favoriteStations = favoriteStations.slice(0, 100);
      await persistFavorites();
      return true;
    }

    async function fetchRadioJson(path) {
      var lastErr = null;
      for (var i = 0; i < API_HOSTS.length; i += 1) {
        try {
          var res = await ctx.http.request({
            url: API_HOSTS[i] + path,
            method: 'GET',
            headers: { 'User-Agent': 'MELUNE-Radio/1.2', Accept: 'application/json' },
            connectTimeoutMs: 4500,
            readTimeoutMs: 9000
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
          headers: { 'User-Agent': 'MELUNE-Radio/1.2', Accept: '*/*' },
          connectTimeoutMs: 4500,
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

      var rawFavicon = String(st.favicon || '').trim();
      var safeCover = /^https?:\/\//i.test(rawFavicon) ? rawFavicon.replace(/^http:\/\//i, 'https://') : '';

      return {
        id: songId,
        hash: '',
        title: String(st.name || 'Live Radio').trim(),
        artist: (st.countrycode ? '[' + st.countrycode + '] ' : '') + (br > 0 ? br + 'kbps ' : '') + (tags || 'Live Stream'),
        album: '全球网络电台',
        coverUrl: safeCover,
        duration: 0,
        durationSec: 0,
        fileFormat: 'LIVE',
        isLiveStream: true,
        isLive: true,
        lyricsMode: 'unsupported',
        resolvedUrl: url,
        streamHeaders: RADIO_HEADERS,
        sourcePluginId: PLUGIN_ID,
        sourcePlatform: 'radio',
        sourceTrackId: uuid,
        sourceTag: '开源电台',
        extra: {
          streamUrl: url,
          stationUuid: uuid,
          bitrate: br
        }
      };
    }

    function filterValidStations(rows) {
      return (Array.isArray(rows) ? rows : []).filter(function (r) {
        if (!r) return false;
        if (r.lastcheckok === 0 || r.lastcheckok === '0') return false;
        if (Number(r.hls) === 1) return false;
        var u = String(r.url_resolved || r.url || '').trim();
        return !isUnsupportedPlaylistOrHls(u);
      });
    }

    async function fetchStationsByTag(tag, limit, force) {
      var key = String(tag || 'lofi').toLowerCase();
      var cached = genreCache[key];
      if (!force && cached && cached.tracks.length && Date.now() - cached.at < 8 * 60 * 1000) {
        return cached.tracks.slice(0, limit || 25);
      }
      var reqLimit = Math.max(25, Number(limit || 25) + 10);
      var rows = await fetchRadioJson('/json/stations/bytag/' + encodeURIComponent(key) + '?limit=' + reqLimit + '&hidebroken=true&order=votes&reverse=true');
      var list = filterValidStations(rows).slice(0, limit || 25).map(toRadioSong);
      genreCache[key] = { at: Date.now(), tracks: list };
      void persistUrlCache();
      return list;
    }

    async function searchRadioStations(query, limit) {
      var q = String(query || '').trim();
      if (!q) return [];
      var maxCount = Math.max(1, Math.min(40, Number(limit || 25)));
      var rows = await fetchRadioJson('/json/stations/byname/' + encodeURIComponent(q) + '?limit=' + (maxCount + 10) + '&hidebroken=true&order=votes&reverse=true').catch(function () { return []; });
      var list = filterValidStations(rows).map(toRadioSong);
      if (list.length < 5) {
        var byTag = await fetchRadioJson('/json/stations/bytag/' + encodeURIComponent(q.toLowerCase()) + '?limit=20&hidebroken=true&order=votes&reverse=true').catch(function () { return []; });
        var tagList = filterValidStations(byTag).map(toRadioSong);
        var seen = {};
        for (var i = 0; i < list.length; i += 1) seen[list[i].id] = true;
        for (var j = 0; j < tagList.length; j += 1) {
          if (!seen[tagList[j].id]) {
            seen[tagList[j].id] = true;
            list.push(tagList[j]);
          }
        }
      }
      void persistUrlCache();
      return list.slice(0, maxCount);
    }

    async function loadStations(tagOrQuery, isSearch) {
      loading = true;
      ctx.ui.refreshPanel();
      try {
        stations = isSearch
          ? await searchRadioStations(tagOrQuery, 25)
          : await fetchStationsByTag(tagOrQuery, 25, false);
      } catch (e) {
        ctx.ui.toast((e && e.message) || '加载电台失败');
      } finally {
        loading = false;
        ctx.ui.refreshPanel();
      }
    }

    function mapGenreShelfItems() {
      return GENRES.map(function (g) {
        return {
          id: 'genre:' + g.id,
          playlistId: 'genre:' + g.id,
          title: g.label,
          subtitle: g.sub,
          badge: '24H 直播',
          placeholderColor: g.color,
          action: 'playGenre',
          payload: { genre: g.id, name: g.label }
        };
      });
    }

    // 1. Register Search Provider
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: PLUGIN_ID,
        label: '开源电台',
        badge: '电台',
        async search(q, page, pageSize) {
          var list = await searchRadioStations(q, pageSize || 20).catch(function () { return []; });
          return { songs: list, total: list.length };
        }
      });
    }

    // 2. Register Audio Resolver so saved/synced/queued live radio tracks always resolve cleanly
    if (typeof ctx.registerAudioResolver === 'function') {
      ctx.registerAudioResolver({
        id: PLUGIN_ID,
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
            song.sourcePluginId === PLUGIN_ID || rawId.indexOf('radio:') === 0;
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
            isLiveStream: true,
            sourceTag: '开源电台 · 直播',
            headers: RADIO_HEADERS
          };
        }
      });
    }

    // 3. Register Full melune-ext/v2 Source Workspace Provider
    if (typeof ctx.registerSourceWorkspaceProvider === 'function') {
      ctx.registerSourceWorkspaceProvider({
        listWorkspaces: function () {
          return [
            {
              id: WORKSPACE_ID,
              label: '全球开源电台',
              shortLabel: '开源电台',
              badge: favoriteStations.length ? (favoriteStations.length + ' 收藏') : '24H 直播',
              accentColor: ACCENT_COLOR,
              icon: 'radio',
              capabilities: ['home', 'library', 'playlist', 'search', 'hotSearch', 'profile']
            }
          ];
        },

        async getHomeFeed(workspaceId, options) {
          var force = Boolean(options && (options.force || options.forceRefresh));
          var featured = await fetchStationsByTag(activeGenre || 'lofi', 20, force).catch(function () { return stations; });
          var shelves = [];
          if (favoriteStations.length) {
            shelves.push({
              id: 'radio_fav_shelf',
              title: '我的收藏电台',
              subtitle: favoriteStations.length + ' 个常听频道 · 一键直听',
              layout: 'row',
              items: [
                {
                  id: 'favorites',
                  playlistId: 'favorites',
                  title: '我收藏的电台',
                  subtitle: favoriteStations.length + ' 个直播频道',
                  coverUrl: (favoriteStations[0] && favoriteStations[0].coverUrl) || undefined,
                  badge: '收藏',
                  placeholderColor: 'linear-gradient(135deg, #0EA5E9, #0284C7)',
                  action: 'playFavorites',
                  payload: {}
                }
              ]
            });
          }
          shelves.push({
            id: 'radio_genres',
            title: '全球流派与白噪音频道',
            subtitle: 'Radio Browser 开源目录 · 免登录零广告 24 小时直播',
            layout: 'grid',
            items: mapGenreShelfItems()
          });
          return {
            title: '全球开源电台',
            subtitle: 'Radio Browser 开放目录 · 免登录直听全球音乐与专注白噪音',
            greeting: getTimeGreeting(),
            accentColor: ACCENT_COLOR,
            shelves: shelves,
            tracks: featured,
            tracksTitle: '精选 24 小时直播电台',
            refreshAction: { label: '刷新电台目录', action: 'wsRefresh' }
          };
        },

        async getLibrary() {
          var favPlaylistItem = {
            id: 'favorites',
            playlistId: 'favorites',
            title: '我的收藏电台',
            subtitle: favoriteStations.length ? (favoriteStations.length + ' 个已收藏频道') : '在电台列表中点击收藏常听频道',
            coverUrl: (favoriteStations[0] && favoriteStations[0].coverUrl) || undefined,
            trackCount: favoriteStations.length,
            isOwner: true,
            isFavorite: true,
            badge: '收藏',
            placeholderColor: ACCENT_COLOR,
            action: 'playFavorites',
            payload: {}
          };
          var genreItems = mapGenreShelfItems();
          var sections = [
            {
              id: 'radio_lib_favs',
              title: '收藏电台',
              subtitle: favoriteStations.length + ' 个频道',
              items: [favPlaylistItem]
            },
            {
              id: 'radio_lib_genres',
              title: '流派电台频道',
              subtitle: GENRES.length + ' 大流派',
              items: genreItems
            }
          ];
          return {
            loggedIn: true,
            nickname: 'Radio Browser 开源目录',
            avatar: '',
            subtitle: '免登录使用 · 已收藏 ' + favoriteStations.length + ' 个常听电台',
            badge: '开源免费',
            accentColor: ACCENT_COLOR,
            favorites: [favPlaylistItem],
            playlists: [favPlaylistItem].concat(genreItems),
            sections: sections,
            loginActions: [],
            refreshAction: { label: '刷新目录', action: 'wsRefresh' }
          };
        },

        async getPlaylistTracks(workspaceId, playlistId) {
          var target = typeof playlistId === 'undefined' ? workspaceId : playlistId;
          if (target && typeof target === 'object') {
            target = target.playlistId || target.genre || target.id || '';
          }
          var s = String(target || '').trim().toLowerCase();
          if (!s || s === 'top') return fetchStationsByTag(activeGenre || 'lofi', 25, false);
          if (s === 'favorites') return favoriteStations.slice();
          var cleanGenre = s.indexOf('genre:') === 0 ? s.slice(6) : s;
          return fetchStationsByTag(cleanGenre, 25, false);
        },

        async getHotSearch() {
          return HOT_SEARCH_TERMS.map(function (it, idx) {
            return {
              keyword: it.keyword,
              title: it.keyword,
              score: (20 - idx) * 1000,
              desc: it.desc,
              badge: idx < 3 ? '热' : ''
            };
          });
        },

        async searchScoped(workspaceId, query, scope, page, pageSize) {
          var q = typeof query === 'object' && query !== null ? (query.query || query.keyword) : query;
          var sc = typeof query === 'object' && query !== null ? (query.scope || query.type || 'song') : (scope || 'song');
          var pg = typeof query === 'object' && query !== null ? Number(query.page || 1) : Number(page || 1);
          var ps = typeof query === 'object' && query !== null ? Number(query.pageSize || 25) : Number(pageSize || 25);
          var kw = String(q || '').trim();
          var normSc = String(sc).toLowerCase().replace(/s$/, '');
          if (normSc === 'playlist') {
            var matchedGenres = mapGenreShelfItems().filter(function (g) {
              return !kw || g.title.toLowerCase().indexOf(kw.toLowerCase()) >= 0 || g.id.indexOf(kw.toLowerCase()) >= 0;
            });
            return { scope: 'playlist', query: kw, page: pg, pageSize: ps, total: matchedGenres.length, hasMore: false, songs: [], playlists: matchedGenres, artists: [], albums: [], items: matchedGenres };
          }
          var found = await searchRadioStations(kw, ps);
          return {
            scope: 'song',
            query: kw,
            page: pg,
            pageSize: ps,
            total: found.length,
            hasMore: false,
            songs: found,
            playlists: [],
            artists: [],
            albums: [],
            items: found
          };
        },

        async getProfile() {
          return {
            loggedIn: true,
            nickname: '全球开源电台',
            avatar: '',
            subtitle: 'Radio Browser 开放电台目录 · 免登录零广告',
            badge: '24H 直播',
            accentColor: ACCENT_COLOR,
            metrics: [
              { label: '收藏频道', value: String(favoriteStations.length) },
              { label: '流派目录', value: GENRES.length + ' 组' }
            ],
            primaryAction: favoriteStations.length
              ? { label: '播放收藏电台', action: 'playFavorites' }
              : { label: '播放 Lo-Fi 专注电台', action: 'playGenre', payload: { genre: 'lofi' } },
            secondaryAction: { label: '刷新电台列表', action: 'wsRefresh' },
            playlists: mapGenreShelfItems()
          };
        },

        async onAction(workspaceId, action, payload) {
          var p = payload || {};
          if (action === 'playGenre' && p.genre) {
            ctx.ui.toast('正在载入电台频道…', 1400);
            var list = await fetchStationsByTag(String(p.genre), 25, false);
            if (list.length) {
              await ctx.player.playTracks(list, 0);
              ctx.ui.haptic('light');
            } else {
              ctx.ui.toast('该分类暂无可用直播电台');
            }
            return;
          }
          if (action === 'playFavorites') {
            if (favoriteStations.length) {
              await ctx.player.playTracks(favoriteStations, 0);
            } else {
              ctx.ui.toast('尚未收藏任何电台');
            }
            return;
          }
          if (action === 'toggleFavorite' && p.song) {
            var added = await toggleFavoriteStation(p.song);
            ctx.ui.toast(added ? '已收藏电台' : '已取消收藏');
            ctx.ui.refreshPanel();
            return;
          }
          if (action === 'wsRefresh') {
            genreCache = {};
            await loadStations(activeGenre, false);
            ctx.ui.toast('电台目录已刷新');
          }
        }
      });
    }

    // 4. Register v2.9 & v3 Compatible Panel
    ctx.registerPanel({
      title: '全球开源电台与白噪音',
      getBadge: function () {
        if (favoriteStations.length) return { text: favoriteStations.length + ' 收藏', tone: 'accent' };
        if (stations.length) return { text: stations.length + ' 频道', tone: 'accent' };
        return { text: 'Radio Browser', tone: 'muted' };
      },
      async render() {
        var showingFavs = !keyword && activeGenre === 'favorites';
        var displayList = showingFavs ? favoriteStations : stations;
        var chipItems = GENRES.map(function (g) {
          return { id: 'rd-' + g.id, label: g.label, active: !keyword && activeGenre === g.id, action: 'pickGenre', payload: { genre: g.id } };
        });
        chipItems.unshift({
          id: 'rd-favorites',
          label: '我的收藏',
          count: favoriteStations.length || undefined,
          active: showingFavs,
          action: 'pickGenre',
          payload: { genre: 'favorites' }
        });

        var sections = [
          {
            blocks: [
              {
                type: 'compact-header',
                title: '全球开源电台 & 专注白噪音',
                subtitle: 'Radio Browser 开源目录 · 零广告 24 小时直播流 · 已收藏 ' + favoriteStations.length + ' 频道',
                badge: 'LIVE',
                tone: 'teal',
                primaryAction: { label: '保存列表到本地歌单', action: 'saveLocal', disabled: !displayList.length },
                secondaryAction: favoriteStations.length ? { label: '播收藏 (' + favoriteStations.length + ')', action: 'playFavs' } : { label: '刷新', action: 'refreshCur' }
              },
              {
                type: 'filter-chips',
                items: chipItems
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
                emptyText: showingFavs
                  ? '暂无收藏电台，在其他流派列表中点击右侧「收藏」即可加入'
                  : (loading ? '正在连接全球电台目录…' : '暂无电台，点击流派标签加载'),
                items: displayList.map(function (s, idx) {
                  var faved = isFavoriteId(s.id);
                  return {
                    id: s.id,
                    title: s.title,
                    artist: s.artist,
                    coverUrl: s.coverUrl,
                    badge: faved ? '已收藏 · LIVE' : 'LIVE',
                    badgeTone: faved ? 'accent' : 'success',
                    action: 'playAt',
                    payload: { index: idx, fromFavs: showingFavs },
                    secondaryAction: {
                      label: faved ? '取消收藏' : '收藏',
                      action: 'toggleFavAt',
                      payload: { index: idx, fromFavs: showingFavs }
                    }
                  };
                })
              }
            ]
          }
        ];
        return {
          displayMode: 'page',
          sections: sections
        };
      },
      async onAction(action, payload) {
        if (action === 'pickGenre' && payload && payload.genre) {
          keyword = '';
          activeGenre = String(payload.genre);
          void ctx.storage.set(STORAGE_PREF_KEY, { activeGenre: activeGenre }).catch(function () {});
          if (activeGenre === 'favorites') {
            ctx.ui.refreshPanel();
          } else {
            await loadStations(activeGenre, false);
          }
          return;
        }
        if (action === 'refreshCur') {
          if (keyword) {
            await loadStations(keyword, true);
          } else if (activeGenre !== 'favorites') {
            delete genreCache[activeGenre];
            await loadStations(activeGenre, false);
          }
          return;
        }
        if (action === 'runSearch') {
          keyword = String((payload && (payload.value || payload.query)) || '').trim();
          if (!keyword) return;
          await loadStations(keyword, true);
          return;
        }
        if (action === 'clearSearch') {
          keyword = '';
          if (activeGenre === 'favorites') {
            ctx.ui.refreshPanel();
          } else {
            await loadStations(activeGenre, false);
          }
          return;
        }
        if (action === 'playAt') {
          var playList = (payload && payload.fromFavs) ? favoriteStations : stations;
          if (playList.length) {
            await ctx.player.playTracks(playList, Number(payload && payload.index) || 0);
          }
          return;
        }
        if (action === 'playFavs' && favoriteStations.length) {
          await ctx.player.playTracks(favoriteStations, 0);
          return;
        }
        if (action === 'toggleFavAt' && payload && typeof payload.index === 'number') {
          var listRef = payload.fromFavs ? favoriteStations : stations;
          var target = listRef[payload.index];
          if (target) {
            var added = await toggleFavoriteStation(target);
            ctx.ui.toast(added ? '已加入收藏电台' : '已取消收藏');
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'saveLocal' && ctx.localPlaylists) {
          var saveList = (!keyword && activeGenre === 'favorites') ? favoriteStations : stations;
          if (!saveList.length) return;
          var title = keyword ? '网络电台 · ' + keyword : (activeGenre === 'favorites' ? '我的收藏电台' : '全球电台 · ' + activeGenre.toUpperCase());
          var pl = await ctx.localPlaylists.create(title, {
            intro: '由全球开源电台与白噪音插件导入',
            description: '由全球开源电台与白噪音插件导入'
          });
          if (pl && pl.id) {
            var addedCount = await ctx.localPlaylists.addTracks(pl.id, saveList.slice(0, 20));
            var count = typeof addedCount === 'number' ? addedCount : (addedCount && typeof addedCount.added === 'number' ? addedCount.added : Math.min(20, saveList.length));
            ctx.ui.toast('已保存 ' + count + ' 个电台到本地混合歌单');
          }
        }
      }
    });

    if (activeGenre !== 'favorites') {
      void loadStations(activeGenre, false);
    }
  }
});
