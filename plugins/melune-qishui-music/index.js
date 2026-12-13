// melune-qishui-music v1.0.0 (melune-ext/v1)
// On-device Qishui Music (汽水音乐 / Soda Music) bridge plugin:
// - Unified Apple Music Poster-Wall Workbench (zero outer chrome boxes!)
// - Zero-login on-device Qishui share link & shortlink parser (qishui.douyin.com/s/... & music.douyin.com/qishui/share/...)
// - Built-in Douyin / Qishui trending poster wall + instant search + 4-concurrency import into MELUNE
// - Optional self-hosted qishui-api endpoint & Cookie configuration for full Qishui search, personal playlists & decrypted streams

module.exports = defineMelunePlugin({
  async setup(ctx) {
    const STORAGE_SAVED_KEY = 'qishui.saved.v1';
    const STORAGE_PREFS_KEY = 'qishui.prefs.v1';
    const MOBILE_UA =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';

    const TRENDING_COLLECTIONS = [
      { id: 'douyin_hot', qqTopId: 60, name: '汽水 × 抖音热歌榜', sub: '短视频爆款循环', color: '#06b6d4', coverUrl: '' },
      { id: 'soda_rise', qqTopId: 62, name: '全网飙升新声', sub: '24 小时热度激增', color: '#2563eb', coverUrl: '' },
      { id: 'soda_pop', qqTopId: 4, name: '汽水流行风向', sub: '年轻世代精选', color: '#7c3aed', coverUrl: '' },
      { id: 'soda_new', qqTopId: 27, name: '每日新歌速递', sub: '最新上架单曲', color: '#0ea5e9', coverUrl: '' },
      { id: 'soda_net', qqTopId: 28, name: '氛围与网络热曲', sub: '驾车夜听必刷', color: '#14b8a6', coverUrl: '' },
      { id: 'soda_hit', qqTopId: 26, name: '华语热播精选', sub: '高人气金曲合集', color: '#ec4899', coverUrl: '' },
    ];
    const HOT_KEYWORDS = ['抖音热歌', '氛围感', 'DJ 舞曲', '周杰伦', '王菲', '夜车电音', '粤语翻唱', '治愈民谣'];

    let savedPlaylists = await ctx.storage.get(STORAGE_SAVED_KEY, []);
    let prefs = await ctx.storage.get(STORAGE_PREFS_KEY, {
      enableAsAudioSource: true,
      apiBase: '', // optional self-hosted guowenye/qishui-api base URL, e.g. http://192.168.1.10:3000
      cookie: '', // optional sessionid cookie for custom qishui-api
      quality: 'highest', // 'medium' | 'higher' | 'highest'
    });

    let activeTab = 'browse'; // 'browse' | 'search' | 'connect' | 'settings'
    let trendingCards = TRENDING_COLLECTIONS.map((c) => ({ ...c }));
    let apiRecommended = [];
    let selectedPlaylist = null;
    let searchQuery = '';
    let searching = false;
    let searchResults = [];
    let linkInput = '';
    let parsingLink = false;
    let apiBaseDraft = prefs.apiBase || '';
    let cookieDraft = prefs.cookie || '';
    let importing = { active: false, playlistName: '', done: 0, total: 0, matched: 0, statusText: '' };

    function cleanApiBase() {
      return String((prefs && prefs.apiBase) || '').trim().replace(/\/+$/, '');
    }

    async function callCustomQishuiApi(path) {
      const base = cleanApiBase();
      if (!base) return null;
      const headers = { 'User-Agent': MOBILE_UA };
      if (prefs.cookie) headers.Cookie = prefs.cookie;
      const res = await ctx.http.request({
        method: 'GET',
        url: `${base}${path}`,
        headers,
        connectTimeoutMs: 6000,
        readTimeoutMs: 12000,
      });
      try {
        return res && res.body ? JSON.parse(res.body) : null;
      } catch {
        return null;
      }
    }

    function extractRouterDataJson(html) {
      const str = String(html || '');
      const marker = str.indexOf('_ROUTER_DATA');
      if (marker < 0) return null;
      const start = str.indexOf('{', marker);
      if (start < 0) return null;
      let depth = 0;
      let inStr = false;
      let escaped = false;
      for (let i = start; i < str.length; i += 1) {
        const ch = str[i];
        if (inStr) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(str.slice(start, i + 1));
            } catch {
              return null;
            }
          }
        }
      }
      return null;
    }

    function pickCoverUrl(obj) {
      if (!obj) return '';
      if (typeof obj === 'string') return obj.replace(/^http:\/\//i, 'https://');
      const urls = obj.urls || obj.url_list;
      const uri = obj.uri || '';
      if (Array.isArray(urls) && urls.length) {
        const prefix = String(urls[0] || '');
        if (uri && !prefix.includes(uri)) {
          return `${prefix}${uri}~c5_720x720.jpeg`.replace(/^http:\/\//i, 'https://');
        }
        return prefix.replace(/^http:\/\//i, 'https://');
      }
      return '';
    }

    function normalizeQishuiTrack(raw) {
      if (!raw) return null;
      const t = raw.track || raw.entity?.track || raw;
      const id = String(t.id || t.track_id || raw.id || '').trim();
      const title = String(t.name || t.title || raw.name || '').trim();
      if (!title) return null;
      const artistsArr = Array.isArray(t.artists)
        ? t.artists.map((a) => String((a && (a.name || a.title)) || '').trim()).filter(Boolean)
        : t.artist
          ? [String(t.artist)]
          : [];
      const albumName = String((t.album && (t.album.name || t.album.title)) || t.albumName || '').trim();
      const coverUrl =
        pickCoverUrl((t.album && t.album.url_cover) || t.cover || t.url_cover || raw.coverUrl) || '';
      const rawDur = Number(t.duration || t.duration_ms || 0);
      const duration = rawDur > 10000 ? Math.round(rawDur / 1000) : Math.round(rawDur);
      const directUrl = String(t.url || t.play_url || raw.playUrl || '').trim();
      return {
        qishuiId: id || `${title}_${artistsArr[0] || ''}`,
        title,
        artist: artistsArr.join(' / ') || '汽水音乐人',
        album: albumName,
        coverUrl,
        duration,
        directUrl: /^https?:\/\//i.test(directUrl) ? directUrl : '',
      };
    }

    async function fetchTrendingCollectionTracks(qqTopId) {
      const res = await ctx.http.request({
        method: 'POST',
        url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
        headers: { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', 'User-Agent': MOBILE_UA },
        body: JSON.stringify({
          detail: {
            module: 'musicToplist.ToplistInfoServer',
            method: 'GetDetail',
            param: { topId: Number(qqTopId), offset: 0, num: 60, period: '' },
          },
        }),
        connectTimeoutMs: 7000,
        readTimeoutMs: 10000,
      });
      const json = res && res.body ? JSON.parse(res.body) : null;
      const list = (json && json.detail && json.detail.data && json.detail.data.songInfoList) || [];
      return list
        .map((s) => {
          const albumMid = String((s.album && s.album.mid) || '').trim();
          const singers = Array.isArray(s.singer) ? s.singer.map((a) => a.name).filter(Boolean).join(' / ') : '热门歌手';
          return {
            qishuiId: `trend_${s.mid || s.id}`,
            title: String(s.title || s.name || '').trim(),
            artist: singers,
            album: String((s.album && s.album.name) || ''),
            coverUrl: albumMid ? `https://y.qq.com/music/photo_new/T002R300x300M000${albumMid}.jpg` : '',
            duration: Number(s.interval || 0),
            directUrl: '',
          };
        })
        .filter((x) => Boolean(x.title));
    }

    async function hydrateTrendingCovers() {
      if (cleanApiBase()) {
        try {
          const rec = await callCustomQishuiApi('/recommend/playlist');
          const list = (rec && (rec.data || rec.playlists || rec.list)) || [];
          if (Array.isArray(list) && list.length) {
            apiRecommended = list.slice(0, 12).map((p) => ({
              id: String(p.id || p.playlist_id || ''),
              name: String(p.title || p.name || '汽水推荐歌单'),
              sub: `${Number(p.count_tracks || p.trackCount || 0) || '精选'} 首`,
              coverUrl: pickCoverUrl(p.url_cover || p.cover || p.coverUrl),
            }));
            ctx.ui.refreshPanel();
            return;
          }
        } catch {
          // fallback to built-in trending
        }
      }
      try {
        const reqBody = {};
        for (const c of trendingCards) {
          reqBody[`top_${c.qqTopId}`] = {
            module: 'musicToplist.ToplistInfoServer',
            method: 'GetDetail',
            param: { topId: c.qqTopId, offset: 0, num: 1, period: '' },
          };
        }
        const res = await ctx.http.request({
          method: 'POST',
          url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
          headers: { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', 'User-Agent': MOBILE_UA },
          body: JSON.stringify(reqBody),
          connectTimeoutMs: 6000,
          readTimeoutMs: 10000,
        });
        const json = res && res.body ? JSON.parse(res.body) : null;
        if (!json) return;
        trendingCards = trendingCards.map((c) => {
          const info = json[`top_${c.qqTopId}`] && json[`top_${c.qqTopId}`].data && json[`top_${c.qqTopId}`].data.data;
          const cover = info && (info.frontPicUrl || info.headPicUrl);
          return cover ? { ...c, coverUrl: String(cover).replace(/^http:\/\//i, 'https://') } : c;
        });
        ctx.ui.refreshPanel();
      } catch {
        // non-fatal
      }
    }

    async function fetchQishuiSharePlaylist(playlistId) {
      // 1. If custom qishui-api configured, try it first
      if (cleanApiBase()) {
        const apiRes = await callCustomQishuiApi(`/playlist/detail?id=${encodeURIComponent(playlistId)}`).catch(() => null);
        const rawList =
          (apiRes && (apiRes.tracks || (apiRes.data && (apiRes.data.tracks || apiRes.data.media_resources)))) || [];
        if (Array.isArray(rawList) && rawList.length) {
          const plInfo = (apiRes && (apiRes.playlist || (apiRes.data && apiRes.data.playlist))) || {};
          return {
            id: String(playlistId),
            name: String(plInfo.title || plInfo.name || '汽水歌单'),
            coverUrl: pickCoverUrl(plInfo.url_cover || plInfo.cover),
            tracks: rawList.map(normalizeQishuiTrack).filter(Boolean),
          };
        }
      }

      // 2. Pure on-device zero-login H5 share page _ROUTER_DATA parser!
      const h5Res = await ctx.http.request({
        method: 'GET',
        url: `https://music.douyin.com/qishui/share/playlist?playlist_id=${encodeURIComponent(playlistId)}`,
        headers: { 'User-Agent': MOBILE_UA, Accept: 'text/html,application/xhtml+xml' },
        connectTimeoutMs: 7000,
        readTimeoutMs: 12000,
      });
      const rd = extractRouterDataJson(h5Res && h5Res.body);
      const loader = (rd && rd.loaderData) || {};
      const page = loader.playlist_page || loader.playlist || Object.values(loader).find((v) => v && (v.playlistInfo || v.trackList || v.medias)) || {};
      const info = page.playlistInfo || page.playlist || {};
      const rawTracks =
        (Array.isArray(page.audioWithLyricsOptionList) && page.audioWithLyricsOptionList.length && page.audioWithLyricsOptionList) ||
        (Array.isArray(page.medias) && page.medias.length && page.medias) ||
        (Array.isArray(page.trackList) && page.trackList.length && page.trackList) ||
        (Array.isArray(info.tracks) && info.tracks) ||
        [];
      const tracks = rawTracks.map(normalizeQishuiTrack).filter(Boolean);
      if (!tracks.length) {
        throw new Error('该汽水歌单暂未公开曲目或链接已失效，请确认已在汽水音乐设为公开歌单');
      }
      return {
        id: String(info.id || playlistId),
        name: String(info.title || info.name || '汽水分享歌单'),
        coverUrl: pickCoverUrl(info.url_cover || info.cover) || (tracks[0] && tracks[0].coverUrl) || '',
        tracks,
      };
    }

    async function fetchQishuiSingleTrack(trackId) {
      const seoRes = await ctx.http.request({
        method: 'GET',
        url: `https://beta-luna.douyin.com/luna/h5/seo_track?track_id=${encodeURIComponent(trackId)}`,
        headers: { 'User-Agent': MOBILE_UA },
        connectTimeoutMs: 6000,
        readTimeoutMs: 10000,
      });
      const json = seoRes && seoRes.body ? JSON.parse(seoRes.body) : null;
      const trackRaw = json && (json.track || (json.seo_track && json.seo_track.track));
      const norm = normalizeQishuiTrack(trackRaw);
      if (norm) return norm;
      const h5 = await ctx.http.request({
        method: 'GET',
        url: `https://music.douyin.com/qishui/share/track?track_id=${encodeURIComponent(trackId)}`,
        headers: { 'User-Agent': MOBILE_UA },
        connectTimeoutMs: 7000,
        readTimeoutMs: 10000,
      });
      const rd = extractRouterDataJson(h5 && h5.body);
      const page = rd && rd.loaderData && (rd.loaderData.track_page || Object.values(rd.loaderData).find((v) => v && v.track));
      const fallback = normalizeQishuiTrack(page && (page.track || page.audioWithLyricsOption));
      if (!fallback) throw new Error('未能解析该汽水音乐单曲链接');
      return fallback;
    }

    async function openQishuiShareLink(rawValue) {
      const initial = String(rawValue || '').trim();
      if (!initial) {
        ctx.ui.toast('请粘贴汽水音乐歌单或单曲分享链接');
        return;
      }
      parsingLink = true;
      ctx.ui.refreshPanel();
      try {
        let text = initial;
        const shortMatch = /https?:\/\/(?:qishui\.douyin\.com|luna\.douyin\.com|v\.douyin\.com)\/[^\s"'<>]+/i.exec(initial);
        if (shortMatch && !/playlist_id=\d+|track_id=\d+/i.test(shortMatch[0])) {
          try {
            const res = await ctx.http.request({
              method: 'GET',
              url: shortMatch[0],
              headers: { 'User-Agent': MOBILE_UA },
              connectTimeoutMs: 7000,
              readTimeoutMs: 10000,
            });
            text = `${initial} ${(res && res.finalUrl) || ''} ${(res && res.headers && (res.headers.location || res.headers.Location)) || ''}`;
            // Sometimes H5 HTML already loaded directly on the redirected page
            const rdDirect = extractRouterDataJson(res && res.body);
            if (rdDirect && rdDirect.loaderData && rdDirect.loaderData.playlist_page) {
              const pInfo = rdDirect.loaderData.playlist_page.playlistInfo;
              if (pInfo && pInfo.id) text += ` playlist_id=${pInfo.id}`;
            }
          } catch {
            // keep initial
          }
        }

        const plMatch = /playlist_id=(\d+)/i.exec(text) || /playlist\/(\d+)/i.exec(text);
        if (plMatch && plMatch[1]) {
          linkInput = '';
          const parsed = await fetchQishuiSharePlaylist(plMatch[1]);
          selectedPlaylist = { ...parsed, loading: false };
          activeTab = 'browse';
          const nextSaved = [
            { id: parsed.id, name: parsed.name, coverUrl: parsed.coverUrl, trackCount: parsed.tracks.length, tracks: parsed.tracks.slice(0, 120) },
            ...savedPlaylists.filter((p) => p.id !== parsed.id),
          ].slice(0, 10);
          savedPlaylists = nextSaved;
          await ctx.storage.set(STORAGE_SAVED_KEY, nextSaved);
          ctx.ui.haptic('success');
          ctx.ui.toast(`已解析汽水歌单「${parsed.name}」（共 ${parsed.tracks.length} 首）`);
          return;
        }

        const trackMatch = /track_id=(\d+)/i.exec(text) || /track\/(\d+)/i.exec(text);
        if (trackMatch && trackMatch[1]) {
          linkInput = '';
          const single = await fetchQishuiSingleTrack(trackMatch[1]);
          selectedPlaylist = { id: `track_${single.qishuiId}`, name: single.title, coverUrl: single.coverUrl, tracks: [single], loading: false };
          activeTab = 'browse';
          ctx.ui.haptic('success');
          ctx.ui.toast(`已解析汽水单曲《${single.title}》`);
          return;
        }

        if (/^\d{10,}$/.test(initial)) {
          linkInput = '';
          const parsed = await fetchQishuiSharePlaylist(initial);
          selectedPlaylist = { ...parsed, loading: false };
          activeTab = 'browse';
          return;
        }

        ctx.ui.toast('未识别到汽水音乐歌单/单曲链接，请在汽水音乐点击「分享 → 复制链接」后粘贴');
      } catch (e) {
        ctx.ui.toast(`解析失败：${(e && e.message) || '请检查链接是否有效'}`, 3400);
      } finally {
        parsingLink = false;
        ctx.ui.refreshPanel();
      }
    }

    function normalizeCmp(s) {
      return String(s || '')
        .toLowerCase()
        .replace(/[（(【\[].*?[）)\]】]/g, '')
        .replace(/[^\p{L}\p{N}]/gu, '')
        .trim();
    }

    async function matchToKugouSong(track) {
      const primaryArtist = String(track.artist || '').split(/[/、&,，]+/)[0] || '';
      const kw = `${track.title} ${primaryArtist}`.trim();
      if (!kw) return null;
      const { songs } = await ctx.kugou.searchSongs(kw, 1, 8);
      if (!Array.isArray(songs) || !songs.length) return null;
      const targetTitle = normalizeCmp(track.title);
      const targetArtist = normalizeCmp(primaryArtist);
      let best = null;
      let bestScore = 0;
      for (const cand of songs) {
        if (!cand || !cand.hash) continue;
        const ct = normalizeCmp(cand.title);
        const ca = normalizeCmp(cand.artist);
        let score = 0;
        if (ct === targetTitle) score += 0.6;
        else if (ct.includes(targetTitle) || targetTitle.includes(ct)) score += 0.42;
        if (targetArtist && (ca.includes(targetArtist) || targetArtist.includes(ca))) score += 0.3;
        if (track.duration > 0 && cand.duration > 0 && Math.abs(track.duration - cand.duration) <= 8) score += 0.1;
        if (!cand.isGray) score += 0.05;
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      return bestScore >= 0.6 ? best : null;
    }

    async function resolveCustomQishuiPlayUrl(qishuiId) {
      if (!cleanApiBase() || !qishuiId || String(qishuiId).startsWith('trend_')) return null;
      const res = await callCustomQishuiApi(`/media/player?id=${encodeURIComponent(qishuiId)}&quality=${encodeURIComponent(prefs.quality || 'highest')}`).catch(() => null);
      const url = String((res && (res.url || (res.data && res.data.url))) || '').trim();
      if (!/^https?:\/\//i.test(url)) return null;
      return {
        url,
        quality: prefs.quality === 'highest' ? 'flac' : '320',
        sourceTag: '汽水音乐直连',
      };
    }

    async function playQishuiTrackList(tracks, startIndex) {
      if (!tracks || !tracks.length) return;
      if (!ctx.player || typeof ctx.player.playTracks !== 'function') {
        ctx.ui.toast('当前版本不支持插件直播，请升级弥音客户端');
        return;
      }
      const safeIdx = Math.max(0, Math.min(tracks.length - 1, Number(startIndex) || 0));
      const target = tracks[safeIdx];
      let resolvedUrl = target.directUrl || '';
      if (!resolvedUrl && cleanApiBase()) {
        const custom = await resolveCustomQishuiPlayUrl(target.qishuiId);
        if (custom && custom.url) resolvedUrl = custom.url;
      }
      // Seamless match against KuGou hash when playing out-of-the-box without custom qishui-api!
      let matchedHash = '';
      if (!resolvedUrl) {
        const hit = await matchToKugouSong(target).catch(() => null);
        if (hit && hit.hash) matchedHash = hit.hash;
      }
      const queueSongs = tracks.map((t, idx) => ({
        id: `qishui_${t.qishuiId}`,
        hash: idx === safeIdx ? matchedHash : '',
        title: t.title,
        artist: t.artist,
        album: t.album,
        coverUrl: t.coverUrl,
        duration: t.duration,
        ...(idx === safeIdx && resolvedUrl ? { resolvedUrl } : {}),
      }));
      await ctx.player.playTracks(queueSongs, safeIdx);
      ctx.ui.haptic('light');
    }

    async function runSearch(keyword) {
      const kw = String(keyword ?? searchQuery).trim();
      searchQuery = kw;
      if (!kw) {
        searchResults = [];
        ctx.ui.refreshPanel();
        return;
      }
      searching = true;
      ctx.ui.refreshPanel();
      try {
        if (cleanApiBase()) {
          const apiRes = await callCustomQishuiApi(`/search?q=${encodeURIComponent(kw)}`).catch(() => null);
          const list = (apiRes && (apiRes.tracks || apiRes.data || apiRes.list)) || [];
          if (Array.isArray(list) && list.length) {
            searchResults = list.map(normalizeQishuiTrack).filter(Boolean);
            return;
          }
        }
        // Zero-config fallback: instant search via MELUNE catalog so Search always works out-of-the-box!
        const res = await ctx.kugou.searchSongs(kw, 1, 25);
        searchResults = ((res && res.songs) || []).map((s) => ({
          qishuiId: `trend_${s.hash || s.id}`,
          title: s.title,
          artist: s.artist,
          album: s.album || '',
          coverUrl: s.coverUrl || '',
          duration: s.duration || 0,
          directUrl: '',
        }));
      } catch {
        searchResults = [];
        ctx.ui.toast('搜索失败，请检查网络连接');
      } finally {
        searching = false;
        ctx.ui.refreshPanel();
      }
    }

    async function importSelectedPlaylist() {
      if (!selectedPlaylist || !selectedPlaylist.tracks.length) return;
      if (importing.active) {
        ctx.ui.toast('已有歌单正在导入中，请稍候');
        return;
      }
      const tracks = selectedPlaylist.tracks;
      const name = selectedPlaylist.name || '汽水音乐歌单';
      importing = { active: true, playlistName: name, done: 0, total: tracks.length, matched: 0, statusText: '4 并发匹配弥音曲库…' };
      ctx.ui.refreshPanel();
      try {
        const results = new Array(tracks.length).fill(null);
        let cursor = 0;
        let finished = 0;
        let matchedCount = 0;
        const runWorker = async () => {
          while (true) {
            const idx = cursor;
            cursor += 1;
            if (idx >= tracks.length) break;
            const hit = await matchToKugouSong(tracks[idx]).catch(() => null);
            results[idx] = hit;
            finished += 1;
            if (hit) matchedCount += 1;
            importing.done = finished;
            importing.matched = matchedCount;
            if (finished % 4 === 0 || finished === tracks.length) {
              importing.statusText = `4 并发匹配 ${finished}/${tracks.length}（命中 ${matchedCount} 首）`;
              ctx.ui.refreshPanel();
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, tracks.length) }, () => runWorker()));
        const matchedSongs = results.filter(Boolean);
        if (!matchedSongs.length) throw new Error('未能匹配到酷狗曲库曲目，请检查弥音登录态');
        const created = await ctx.kugou.createPlaylist(name, false);
        const listId = created && (created.listId || created.id);
        if (!listId) throw new Error('创建云端歌单失败，请先登录弥音酷狗账号');
        for (let i = 0; i < matchedSongs.length; i += 30) {
          await ctx.kugou.addTracksToPlaylist(listId, matchedSongs.slice(i, i + 30));
        }
        await ctx.kugou.refreshPlaylists();
        ctx.ui.haptic('success');
        ctx.ui.toast(`已导入「${name}」：写入 ${matchedSongs.length}/${tracks.length} 首`, 3500);
      } catch (e) {
        ctx.ui.toast(`导入失败：${(e && e.message) || '未知错误'}`, 3500);
      } finally {
        importing = { active: false, playlistName: '', done: 0, total: 0, matched: 0, statusText: '' };
        ctx.ui.refreshPanel();
      }
    }

    ctx.registerAudioResolver({
      id: 'melune-qishui-music',
      label: '汽水音乐扩展源',
      async searchCandidates(song) {
        if (!prefs.enableAsAudioSource || !cleanApiBase()) return [];
        const kw = `${song.title} ${String(song.artist || '').split(/[/、&,，]+/)[0] || ''}`.trim();
        const apiRes = await callCustomQishuiApi(`/search?q=${encodeURIComponent(kw)}`).catch(() => null);
        const list = (apiRes && (apiRes.tracks || apiRes.data || apiRes.list)) || [];
        return list
          .map(normalizeQishuiTrack)
          .filter(Boolean)
          .slice(0, 3)
          .map((t) => ({
            id: `external:qishui:${t.qishuiId}`,
            channel: 'external',
            channelLabel: '汽水音乐直连',
            provider: 'custom',
            sourcePlatform: 'qishui',
            externalId: t.qishuiId,
            title: t.title,
            artist: t.artist,
            album: t.album,
            duration: t.duration,
            quality: prefs.quality === 'highest' ? 'flac' : '320',
            score: 0.85,
          }));
      },
      async resolveCandidate(cand) {
        if (!cand || cand.sourcePlatform !== 'qishui' || !cand.externalId) return null;
        return resolveCustomQishuiPlayUrl(cand.externalId);
      },
      async resolveFallback(song, quality) {
        const rawId = String((song && song.id) || '');
        if (!rawId.startsWith('qishui_')) return null;
        const qId = rawId.slice(7);
        const custom = await resolveCustomQishuiPlayUrl(qId);
        if (custom && custom.url) return custom;
        // Seamless KuGou bridge for zero-config Qishui playlist playback
        const bridged = await matchToKugouSong(song).catch(() => null);
        if (bridged && bridged.hash && ctx.kugou && typeof ctx.kugou.resolveSongUrl === 'function') {
          const urlRes = await ctx.kugou.resolveSongUrl(bridged, quality).catch(() => null);
          if (urlRes && urlRes.url) return { ...urlRes, sourceTag: '汽水歌单 · 弥音桥接' };
        }
        return null;
      },
    });

    void hydrateTrendingCovers();

    ctx.registerPanel({
      getBadge() {
        if (importing.active) return { text: `导入 ${importing.done}/${importing.total}`, tone: 'accent' };
        if (cleanApiBase()) return { text: 'API 已连接', tone: 'success' };
        return { text: '免登录直读', tone: 'accent' };
      },

      render() {
        const hasCustomApi = Boolean(cleanApiBase());
        const sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'qishuiTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'browse', label: '发现与歌单' },
                  { id: 'search', label: '搜索' },
                  { id: 'connect', label: '分享链接' },
                  { id: 'settings', label: '设置' },
                ],
              },
            ],
          },
        ];

        if (importing.active) {
          sections.push({
            blocks: [
              {
                type: 'progress',
                label: `正在导入「${importing.playlistName}」`,
                current: importing.done,
                total: Math.max(1, importing.total),
                sub: importing.statusText,
              },
            ],
          });
        }

        if (activeTab === 'browse') {
          if (selectedPlaylist) {
            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: selectedPlaylist.name,
                  subtitle: selectedPlaylist.loading
                    ? '正在读取曲目列表…'
                    : `共 ${selectedPlaylist.tracks.length} 首 · 点单曲即刻播放`,
                  primaryAction: {
                    label: '播放全部',
                    action: 'playPlaylistAt',
                    payload: { index: 0 },
                    loading: selectedPlaylist.loading,
                  },
                  secondaryAction: { label: '返回', action: 'closePlaylist' },
                },
                {
                  type: 'button-row',
                  buttons: [{ id: 'qsImportCur', label: '一键导入至弥音酷狗歌单', action: 'importSelected', variant: 'primary' }],
                },
                {
                  type: 'track-list',
                  emptyText: selectedPlaylist.loading ? '正在拉取歌单曲目…' : '暂无可显示曲目',
                  items: selectedPlaylist.tracks.slice(0, 150).map((t, idx) => ({
                    id: t.qishuiId,
                    title: t.title,
                    artist: [t.artist, t.album].filter(Boolean).join(' · '),
                    coverUrl: t.coverUrl,
                    badge: t.duration ? `${Math.floor(t.duration / 60)}:${String(t.duration % 60).padStart(2, '0')}` : undefined,
                    badgeTone: 'muted',
                    action: 'playPlaylistAt',
                    payload: { index: idx },
                  })),
                },
              ],
            });
          } else {
            if (savedPlaylists.length) {
              sections.push({
                blocks: [
                  {
                    type: 'compact-header',
                    title: '我导入的汽水歌单',
                    subtitle: `已保存 ${savedPlaylists.length} 个汽水分享歌单`,
                    primaryAction: { label: '解析新链接', action: 'switchTab', payload: { value: 'connect' } },
                  },
                  {
                    type: 'media-grid',
                    columns: 3,
                    items: savedPlaylists.slice(0, 9).map((pl) => ({
                      id: pl.id,
                      title: pl.name,
                      subtitle: `${pl.trackCount} 首`,
                      badge: '汽水',
                      coverUrl: pl.coverUrl,
                      placeholderColor: '#06b6d4',
                      action: 'openSavedPlaylist',
                      payload: { id: pl.id },
                    })),
                  },
                ],
              });
            }

            if (apiRecommended.length) {
              sections.push({
                blocks: [
                  { type: 'compact-header', title: '汽水音乐每日推荐', subtitle: '来自你的自建 qishui-api 服务' },
                  {
                    type: 'media-grid',
                    columns: 3,
                    items: apiRecommended.map((p) => ({
                      id: p.id,
                      title: p.name,
                      subtitle: p.sub,
                      coverUrl: p.coverUrl,
                      placeholderColor: '#06b6d4',
                      action: 'openQishuiPlaylistId',
                      payload: { id: p.id, name: p.name },
                    })),
                  },
                ],
              });
            }

            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: '汽水 × 抖音热播精选',
                  subtitle: '开箱免登录直听 · 点进歌单即可一键迁入弥音',
                  secondaryAction: { label: '粘贴汽水链接', action: 'switchTab', payload: { value: 'connect' } },
                },
                {
                  type: 'media-grid',
                  columns: 3,
                  items: trendingCards.map((c) => ({
                    id: c.id,
                    title: c.name,
                    subtitle: c.sub,
                    coverUrl: c.coverUrl,
                    placeholderColor: c.color,
                    action: 'openTrending',
                    payload: { qqTopId: c.qqTopId, name: c.name },
                  })),
                },
              ],
            });
          }
        } else if (activeTab === 'search') {
          sections.push({
            blocks: [
              {
                type: 'search-bar',
                id: 'qsSearch',
                placeholder: hasCustomApi ? '通过自建 qishui-api 搜索汽水曲库…' : '搜索抖音热歌、汽水热门曲目或歌手…',
                value: searchQuery,
                action: 'search',
                clearAction: 'clearSearch',
                submitLabel: searching ? '搜索中' : '搜索',
              },
              {
                type: 'filter-chips',
                items: HOT_KEYWORDS.map((kw) => ({
                  id: `qskw-${kw}`,
                  label: kw,
                  active: searchQuery === kw,
                  action: 'search',
                  payload: { value: kw },
                })),
              },
              {
                type: 'track-list',
                title: searchResults.length ? `搜索结果（${searchResults.length}）` : undefined,
                emptyText: searching ? '正在检索曲目…' : searchQuery ? '未找到匹配曲目' : '输入歌名或点选上方抖音热词',
                items: searchResults.map((t, idx) => ({
                  id: t.qishuiId,
                  title: t.title,
                  artist: [t.artist, t.album].filter(Boolean).join(' · '),
                  coverUrl: t.coverUrl,
                  badge: t.duration ? `${Math.floor(t.duration / 60)}:${String(t.duration % 60).padStart(2, '0')}` : undefined,
                  badgeTone: 'muted',
                  action: 'playSearchAt',
                  payload: { index: idx },
                })),
              },
            ],
          });
        } else if (activeTab === 'connect') {
          sections.push({
            blocks: [
              {
                type: 'hero-banner',
                title: '汽水音乐分享链接直解',
                subtitle: '纯本地零登录直解汽水音乐 App 分享的歌单短链（qishui.douyin.com/s/...）与单曲链接，展开即听并支持 4 并发导入弥音。',
                badge: '零风控直解',
                tone: 'indigo',
              },
              {
                type: 'text-input',
                id: 'qsLinkInput',
                label: '粘贴汽水音乐歌单或单曲分享链接',
                placeholder: '支持直接粘贴整段汽水音乐分享口令或 URL…',
                value: linkInput,
                action: 'openLink',
                submitLabel: parsingLink ? '解析中…' : '立即解析',
                clearable: true,
              },
              {
                type: 'collapsible',
                id: 'qsCustomApiFold',
                title: hasCustomApi ? '已连接自建 qishui-api 服务' : '进阶：连接自建开源 qishui-api（可选）',
                badge: hasCustomApi ? '已配置' : '可选',
                blocks: [
                  {
                    type: 'text-input',
                    id: 'qsApiBaseInput',
                    label: 'qishui-api 服务地址（兼容 guowenye/qishui-api）',
                    placeholder: '例如 http://192.168.1.10:3000（留空则使用纯本地模式）',
                    value: apiBaseDraft,
                    action: 'saveApiBase',
                    submitLabel: '保存地址',
                    clearable: true,
                  },
                  {
                    type: 'text-input',
                    id: 'qsCookieInput',
                    label: '汽水音乐 Cookie / sessionid（可选）',
                    placeholder: '搭配自建 qishui-api 解锁个人歌单与高码率直链',
                    value: cookieDraft,
                    action: 'saveCookie',
                    submitLabel: '保存 Cookie',
                    clearable: true,
                  },
                ],
              },
            ],
          });
        } else {
          sections.push({
            blocks: [
              {
                type: 'toggle',
                id: 'qsEnableSource',
                label: '作为弥音解灰 / 换源音源通道',
                sub: hasCustomApi ? '已连接自建 qishui-api，可用于解灰检索与高品播流' : '配置自建 qishui-api 后可用于解灰换源；未配置时汽水歌单自动无感桥接播放',
                value: Boolean(prefs.enableAsAudioSource),
                action: 'toggleAudioSource',
              },
              {
                type: 'filter-chips',
                title: '首选汽水播流档位（连接自建 API 时生效）',
                items: [
                  { id: 'qs-med', label: '标准', active: prefs.quality === 'medium', action: 'setQuality', payload: { quality: 'medium' } },
                  { id: 'qs-high', label: '极高', active: prefs.quality === 'higher', action: 'setQuality', payload: { quality: 'higher' } },
                  { id: 'qs-max', label: '最高无损', active: prefs.quality === 'highest', action: 'setQuality', payload: { quality: 'highest' } },
                ],
              },
              ...(hasCustomApi
                ? [
                    {
                      type: 'button-row',
                      buttons: [{ id: 'qsClearApi', label: '断开自建 API 并恢复纯本地模式', action: 'clearCustomApi', variant: 'secondary' }],
                    },
                  ]
                : []),
            ],
          });
        }

        return { displayMode: 'page', sections };
      },

      async onAction(action, payload) {
        if (action === 'switchTab' && payload && payload.value) {
          activeTab = String(payload.value);
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'openTrending' && payload && payload.qqTopId) {
          selectedPlaylist = { id: `trend_${payload.qqTopId}`, name: String(payload.name || '抖音热播'), coverUrl: '', tracks: [], loading: true };
          activeTab = 'browse';
          ctx.ui.refreshPanel();
          try {
            const tracks = await fetchTrendingCollectionTracks(Number(payload.qqTopId));
            selectedPlaylist = { ...selectedPlaylist, tracks, loading: false };
          } catch {
            ctx.ui.toast('加载热播精选失败，请稍后重试');
            selectedPlaylist = { ...selectedPlaylist, loading: false };
          }
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'openSavedPlaylist' && payload && payload.id) {
          const hit = savedPlaylists.find((p) => p.id === String(payload.id));
          if (hit && Array.isArray(hit.tracks) && hit.tracks.length) {
            selectedPlaylist = { id: hit.id, name: hit.name, coverUrl: hit.coverUrl, tracks: hit.tracks, loading: false };
            activeTab = 'browse';
            ctx.ui.refreshPanel();
            return;
          }
          await openQishuiShareLink(`https://music.douyin.com/qishui/share/playlist?playlist_id=${payload.id}`);
          return;
        }
        if (action === 'openQishuiPlaylistId' && payload && payload.id) {
          await openQishuiShareLink(`https://music.douyin.com/qishui/share/playlist?playlist_id=${payload.id}`);
          return;
        }
        if (action === 'closePlaylist') {
          selectedPlaylist = null;
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playPlaylistAt' && payload && selectedPlaylist) {
          await playQishuiTrackList(selectedPlaylist.tracks, Number(payload.index || 0));
          return;
        }
        if (action === 'importSelected') {
          await importSelectedPlaylist();
          return;
        }
        if (action === 'search') {
          await runSearch(payload && payload.value);
          return;
        }
        if (action === 'clearSearch') {
          searchQuery = '';
          searchResults = [];
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playSearchAt' && payload) {
          await playQishuiTrackList(searchResults, Number(payload.index || 0));
          return;
        }
        if (action === 'openLink') {
          await openQishuiShareLink(payload && payload.value);
          return;
        }
        if (action === 'saveApiBase') {
          const val = String((payload && payload.value) || '').trim().replace(/\/+$/, '');
          if (val && !/^https?:\/\//i.test(val)) {
            ctx.ui.toast('服务地址需以 http:// 或 https:// 开头');
            return;
          }
          apiBaseDraft = val;
          prefs = { ...prefs, apiBase: val };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.toast(val ? '已保存自建 qishui-api 地址' : '已切换回纯本地免配置模式');
          void hydrateTrendingCovers();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'saveCookie') {
          const val = String((payload && payload.value) || '').trim();
          cookieDraft = val;
          prefs = { ...prefs, cookie: val };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.toast(val ? '已保存汽水 Cookie' : '已清空汽水 Cookie');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'clearCustomApi') {
          apiBaseDraft = '';
          cookieDraft = '';
          apiRecommended = [];
          prefs = { ...prefs, apiBase: '', cookie: '' };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.toast('已断开自建 API，恢复纯本地模式');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'toggleAudioSource') {
          prefs = { ...prefs, enableAsAudioSource: !prefs.enableAsAudioSource };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setQuality' && payload && payload.quality) {
          prefs = { ...prefs, quality: String(payload.quality) };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.refreshPanel();
        }
      },
    });
  },
});
