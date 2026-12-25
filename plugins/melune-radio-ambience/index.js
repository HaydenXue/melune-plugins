// melune-radio-ambience v1.0.0 (melune-ext/v1, strict ES2019)
// Open-source Radio Browser global music stations & ambient focus streams.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var API_HOSTS = [
      'https://de1.api.radio-browser.info',
      'https://at1.api.radio-browser.info',
      'https://nl1.api.radio-browser.info'
    ];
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

    async function fetchRadioJson(path) {
      var lastErr = null;
      for (var i = 0; i < API_HOSTS.length; i += 1) {
        try {
          var res = await ctx.http.request({
            url: API_HOSTS[i] + path,
            method: 'GET',
            headers: { 'User-Agent': 'MELUNE-Radio/1.0' },
            timeoutMs: 10000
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

    function toRadioSong(st) {
      var url = String(st.url_resolved || st.url || '').trim();
      var br = Number(st.bitrate || 0);
      var tags = String(st.tags || '').split(',').slice(0, 3).join(' · ');
      return {
        id: 'radio:' + String(st.stationuuid || url),
        hash: '',
        title: String(st.name || 'Live Radio').trim(),
        artist: (st.countrycode ? '[' + st.countrycode + '] ' : '') + (br > 0 ? br + 'kbps ' : '') + (tags || 'Live Stream'),
        album: '全球网络电台',
        coverUrl: String(st.favicon || '').replace(/^http:\/\//i, 'https://'),
        duration: 0,
        resolvedUrl: url,
        sourcePluginId: 'melune-radio-ambience',
        sourceTrackId: String(st.stationuuid || '')
      };
    }

    async function loadStations(tagOrQuery, isSearch) {
      loading = true;
      ctx.ui.refreshPanel();
      try {
        var path = isSearch
          ? '/json/stations/byname/' + encodeURIComponent(tagOrQuery) + '?limit=25&hidebroken=true&order=votes&reverse=true'
          : '/json/stations/bytag/' + encodeURIComponent(tagOrQuery) + '?limit=25&hidebroken=true&order=votes&reverse=true';
        var rows = await fetchRadioJson(path);
        stations = (Array.isArray(rows) ? rows : [])
          .filter(function (r) {
            var u = String((r && (r.url_resolved || r.url)) || '');
            return /^https?:\/\//i.test(u) && !/\.pls($|\?)/i.test(u);
          })
          .map(toRadioSong);
      } catch (e) {
        ctx.ui.toast((e && e.message) || '加载电台失败');
      } finally {
        loading = false;
        ctx.ui.refreshPanel();
      }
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
