// melune-netease-cloud v1.2.0 (melune-ext/v1)
// On-device NetEase Cloud Music bridge plugin based on NeteaseCloudMusicApiEnhanced EAPI PC protocol:
// - Upgraded PC Desktop QR Login (type: 3 + persistent unique 52-hex deviceId + NMTID cookie)
// - Zero-login NetEase Playlist Share Link / User Profile Link / UID direct reader & 4-concurrency importer
// - Full MUSIC_U Cookie login (accepts bare value or raw browser Cookie header)
// - Direct playlist track browsing & instant playback inside MELUNE
// - Logged-in NetEase high-quality / lossless FLAC audio source resolver (audio.resolver)

module.exports = defineMelunePlugin({
  async setup(ctx) {
    const STORAGE_AUTH_KEY = 'ncm.auth.v1';
    const STORAGE_PREFS_KEY = 'ncm.prefs.v1';
    const STORAGE_DEVICE_KEY = 'ncm.device.v2';
    const STORAGE_PUBLIC_KEY = 'ncm.public.v1';
    const EAPI_KEY = 'e82ckenh8dichen8';
    const NCM_PC_APPVER = '3.0.18.203152';
    const NCM_PC_VERSIONCODE = '3001800';
    const NCM_PC_OSVER = 'Microsoft-Windows-10-Professional-build-22631-64bit';
    const NCM_PC_UA =
      'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/3.0.18.203152';

    function randomHex(len, upper) {
      const chars = upper ? '0123456789ABCDEF' : '0123456789abcdef';
      let out = '';
      for (let i = 0; i < len; i += 1) {
        out += chars[Math.floor(Math.random() * 16)];
      }
      return out;
    }

    let deviceProfile = await ctx.storage.get(STORAGE_DEVICE_KEY, null);
    if (!deviceProfile || !/^[0-9A-F]{32,64}$/.test(String(deviceProfile.deviceId || ''))) {
      deviceProfile = {
        deviceId: randomHex(52, true),
        nmtid: randomHex(32, false),
        createdAt: Date.now(),
      };
      await ctx.storage.set(STORAGE_DEVICE_KEY, deviceProfile);
    }

    let auth = await ctx.storage.get(STORAGE_AUTH_KEY, {
      musicU: '',
      uid: '',
      nickname: '',
      avatar: '',
      vipType: 0,
    });
    let publicProfile = await ctx.storage.get(STORAGE_PUBLIC_KEY, {
      uid: '',
      nickname: '',
    });
    let prefs = await ctx.storage.get(STORAGE_PREFS_KEY, {
      enableAsAudioSource: true,
      level: 'lossless', // 'standard' | 'exhigh' | 'lossless'
    });

    const hasReadableAccount = () => Boolean((auth && auth.musicU) || (publicProfile && publicProfile.uid));
    let activeTab = hasReadableAccount() ? 'playlists' : 'login'; // 'playlists' | 'link' | 'login' | 'settings'
    let qrState = {
      unikey: '',
      url: '',
      status: 'idle', // 'idle' | 'waiting' | 'scanned' | 'expired' | 'blocked' | 'success'
      statusText: '',
    };
    let qrPollTimer = null;
    let manualCookieInput = '';
    let linkInput = '';
    let parsingLink = false;
    let playlists = [];
    let loadingPlaylists = false;
    let selectedPlaylist = null; // { id, name, coverUrl, trackCount, tracks: [], loading: boolean }
    let importing = {
      active: false,
      playlistName: '',
      done: 0,
      total: 0,
      matched: 0,
      statusText: '',
    };

    function stopQrPolling() {
      if (qrPollTimer) {
        clearInterval(qrPollTimer);
        qrPollTimer = null;
      }
    }

    function buildCookieHeader() {
      const parts = [
        'os=pc',
        `appver=${NCM_PC_APPVER}`,
        'channel=netease',
        `osver=${NCM_PC_OSVER}`,
        `deviceId=${deviceProfile.deviceId}`,
        `NMTID=${deviceProfile.nmtid}`,
      ];
      if (auth && auth.musicU) {
        parts.push(`MUSIC_U=${auth.musicU}`);
      }
      return parts.join('; ');
    }

    function extractMusicU(sources) {
      const list = Array.isArray(sources) ? sources : [sources];
      for (const raw of list) {
        const text = String(raw || '');
        if (!text) continue;
        const segments = text.split(/[\r\n;]+/);
        for (const seg of segments) {
          const m = /^\s*MUSIC_U=([^;\s,]+)/i.exec(seg);
          if (m && m[1] && m[1].trim().length >= 16) {
            return m[1].trim();
          }
        }
        const fallback = /MUSIC_U=([^;\s\r\n,]+)/i.exec(text);
        if (fallback && fallback[1] && fallback[1].trim().length >= 16) {
          return fallback[1].trim();
        }
      }
      return '';
    }

    async function eapiPost(apiPath, payload = {}) {
      if (!ctx.crypto || typeof ctx.crypto.md5Hex !== 'function' || typeof ctx.crypto.aes128EcbHex !== 'function') {
        throw new Error('当前客户端版本不支持 EAPI 加密引擎，请更新至 v2.8.3-beta.1 及以上');
      }
      const seq = String(Math.floor(Math.random() * 1000)).padStart(4, '0');
      const headerObj = {
        osver: NCM_PC_OSVER,
        deviceId: deviceProfile.deviceId,
        os: 'pc',
        appver: NCM_PC_APPVER,
        versioncode: NCM_PC_VERSIONCODE,
        channel: 'netease',
        requestId: `${Date.now()}_${seq}`,
        ...(auth && auth.musicU ? { MUSIC_U: auth.musicU } : {}),
      };
      // e_r: false guarantees plaintext JSON response
      const bodyObj = { ...payload, e_r: false, header: JSON.stringify(headerObj) };
      const text = JSON.stringify(bodyObj);
      const message = `nobody${apiPath}use${text}md5forencrypt`;
      const digest = ctx.crypto.md5Hex(message);
      const rawData = `${apiPath}-36cd479b6b5-${text}-36cd479b6b5-${digest}`;
      const paramsHex = ctx.crypto.aes128EcbHex(rawData, EAPI_KEY);
      const eapiUrl = `https://interface.music.163.com${apiPath.replace(/^\/api\//, '/eapi/')}`;

      const res = await ctx.http.request({
        method: 'POST',
        url: eapiUrl,
        headers: {
          'User-Agent': NCM_PC_UA,
          Referer: 'https://music.163.com',
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: buildCookieHeader(),
        },
        body: `params=${encodeURIComponent(paramsHex)}`,
        connectTimeoutMs: 7000,
        readTimeoutMs: 12000,
      });

      let json = null;
      try {
        json = res && res.body ? JSON.parse(res.body) : null;
      } catch {
        json = null;
      }
      const headerCookies = [];
      if (res && Array.isArray(res.setCookies)) {
        headerCookies.push(...res.setCookies);
      }
      if (res && res.headers && typeof res.headers['set-cookie'] === 'string') {
        headerCookies.push(res.headers['set-cookie']);
      }
      return {
        status: res ? res.status : 0,
        json,
        setCookies: headerCookies,
      };
    }

    async function fetchAccountProfile() {
      const res = await eapiPost('/api/nuser/account/get', {});
      const profile = res && res.json && res.json.profile;
      const account = res && res.json && res.json.account;
      if (!profile || !profile.userId) return false;
      auth = {
        ...auth,
        uid: String(profile.userId),
        nickname: String(profile.nickname || `网易云用户 ${profile.userId}`),
        avatar: String(profile.avatarUrl || ''),
        vipType: Number((account && account.vipType) || profile.vipType || 0),
      };
      await ctx.storage.set(STORAGE_AUTH_KEY, auth);
      return true;
    }

    async function loadUserPlaylists(targetUidOverride) {
      const targetUid = String(targetUidOverride || (auth && auth.uid) || (publicProfile && publicProfile.uid) || '').trim();
      if (!targetUid) return false;
      loadingPlaylists = true;
      ctx.ui.refreshPanel();
      try {
        const res = await eapiPost('/api/user/playlist', {
          uid: Number(targetUid),
          limit: 80,
          offset: 0,
          includeVideo: false,
        });
        const list = (res && res.json && Array.isArray(res.json.playlist) && res.json.playlist) || [];
        playlists = list.map((pl) => ({
          id: String(pl.id),
          name: String(pl.name || '未命名歌单'),
          coverUrl: String(pl.coverImgUrl || '').replace(/^http:\/\//i, 'https://'),
          trackCount: Number(pl.trackCount || 0),
          creator: String((pl.creator && pl.creator.nickname) || ''),
          isOwned: String((pl.creator && pl.creator.userId) || '') === String(targetUid),
        }));
        if (!auth.musicU && list.length > 0) {
          const owned = list.find((pl) => String((pl.creator && pl.creator.userId) || '') === String(targetUid));
          const nick = String((owned && owned.creator && owned.creator.nickname) || publicProfile.nickname || `UID ${targetUid}`);
          publicProfile = { uid: targetUid, nickname: nick };
          await ctx.storage.set(STORAGE_PUBLIC_KEY, publicProfile);
        }
        return list.length > 0;
      } catch (e) {
        ctx.ui.toast(`拉取网易云歌单失败：${(e && e.message) || '请检查网络'}`);
        return false;
      } finally {
        loadingPlaylists = false;
        ctx.ui.refreshPanel();
      }
    }

    function normalizeNcmTrack(raw) {
      if (!raw || !raw.id || !raw.name) return null;
      const artists = Array.isArray(raw.ar)
        ? raw.ar.map((a) => String((a && a.name) || '').trim()).filter(Boolean)
        : Array.isArray(raw.artists)
          ? raw.artists.map((a) => String((a && a.name) || '').trim()).filter(Boolean)
          : [];
      return {
        ncmId: String(raw.id),
        title: String(raw.name || '').trim(),
        artist: artists.join(' / ') || '未知歌手',
        album: String(((raw.al && raw.al.name) || (raw.album && raw.album.name) || '')).trim(),
        coverUrl: String(((raw.al && raw.al.picUrl) || '')).replace(/^http:\/\//i, 'https://'),
        duration: Math.round(Number(raw.dt || raw.duration || 0) / 1000),
      };
    }

    async function fetchNeteasePlaylistTracks(playlistId) {
      const detailRes = await eapiPost('/api/v6/playlist/detail', {
        id: Number(playlistId),
        n: 1000,
        s: 0,
      });
      const pl = detailRes && detailRes.json && detailRes.json.playlist;
      if (!pl) throw new Error('无法读取该网易云歌单详情（请确认歌单未设为隐私）');
      const trackIds = Array.isArray(pl.trackIds) ? pl.trackIds.map((t) => Number(t && t.id)).filter(Boolean) : [];
      const fallbackTracks = Array.isArray(pl.tracks) ? pl.tracks : [];
      if (!trackIds.length) {
        return {
          name: String(pl.name || '网易云歌单'),
          coverUrl: String(pl.coverImgUrl || '').replace(/^http:\/\//i, 'https://'),
          tracks: fallbackTracks.map(normalizeNcmTrack).filter(Boolean),
        };
      }
      const allTracks = [];
      const maxIds = trackIds.slice(0, 600);
      for (let i = 0; i < maxIds.length; i += 200) {
        const chunk = maxIds.slice(i, i + 200);
        const detail = await eapiPost('/api/v3/song/detail', {
          c: JSON.stringify(chunk.map((id) => ({ id }))),
        });
        const songs = (detail && detail.json && Array.isArray(detail.json.songs) && detail.json.songs) || [];
        for (const s of songs) {
          const norm = normalizeNcmTrack(s);
          if (norm) allTracks.push(norm);
        }
      }
      return {
        name: String(pl.name || '网易云歌单'),
        coverUrl: String(pl.coverImgUrl || '').replace(/^http:\/\//i, 'https://'),
        tracks: allTracks,
      };
    }

    async function openNeteasePlaylist(playlistId, playlistName) {
      const summary = playlists.find((p) => p.id === String(playlistId));
      selectedPlaylist = {
        id: String(playlistId),
        name: playlistName || (summary && summary.name) || '网易云歌单',
        coverUrl: (summary && summary.coverUrl) || '',
        trackCount: (summary && summary.trackCount) || 0,
        tracks: [],
        loading: true,
      };
      activeTab = 'playlists';
      ctx.ui.refreshPanel();
      try {
        const res = await fetchNeteasePlaylistTracks(playlistId);
        if (selectedPlaylist && selectedPlaylist.id === String(playlistId)) {
          selectedPlaylist = {
            ...selectedPlaylist,
            name: res.name || selectedPlaylist.name,
            coverUrl: res.coverUrl || selectedPlaylist.coverUrl,
            trackCount: res.tracks.length,
            tracks: res.tracks,
            loading: false,
          };
        }
      } catch (e) {
        ctx.ui.toast(`加载网易云歌单失败：${(e && e.message) || '请稍后重试'}`);
        if (selectedPlaylist && selectedPlaylist.id === String(playlistId)) {
          selectedPlaylist = { ...selectedPlaylist, loading: false };
        }
      } finally {
        ctx.ui.refreshPanel();
      }
    }

    async function expandShortUrlIfNeeded(rawText) {
      const text = String(rawText || '').trim();
      const shortMatch = /https?:\/\/(?:163cn\.tv|163cn\.link)\/[A-Za-z0-9_-]+/i.exec(text);
      if (!shortMatch) return text;
      try {
        const res = await ctx.http.request({
          method: 'GET',
          url: shortMatch[0],
          headers: { 'User-Agent': NCM_PC_UA },
          connectTimeoutMs: 6000,
          readTimeoutMs: 8000,
        });
        const loc =
          (res && res.finalUrl) ||
          (res && res.headers && (res.headers.location || res.headers.Location)) ||
          '';
        const bodyUrl =
          res && typeof res.body === 'string'
            ? (res.body.match(/https?:\/\/(?:y\.)?music\.163\.com\/[^\s"'<>]+/i) || [])[0] || ''
            : '';
        return `${text} ${loc} ${bodyUrl}`.trim();
      } catch {
        return text;
      }
    }

    async function handlePublicLinkOrUidSubmit(rawValue) {
      const initial = String(rawValue || '').trim();
      if (!initial) {
        ctx.ui.toast('请粘贴网易云歌单分享链接、个人主页链接或数字 UID');
        return;
      }
      parsingLink = true;
      ctx.ui.refreshPanel();
      try {
        const expanded = await expandShortUrlIfNeeded(initial);

        // 1. Explicit Playlist URL
        const plMatch =
          /playlist(?:\?[^#\s]*?id=|\/)(\d+)/i.exec(expanded) ||
          /my\/m\/music\/playlist\?id=(\d+)/i.exec(expanded);
        if (plMatch && plMatch[1]) {
          linkInput = '';
          ctx.ui.haptic('light');
          await openNeteasePlaylist(plMatch[1], '网易云分享歌单');
          return;
        }

        // 2. Explicit User Profile URL
        const userMatch =
          /user(?:\/home)?\?[^#\s]*?id=(\d+)/i.exec(expanded) ||
          /user\/(\d+)/i.exec(expanded);
        if (userMatch && userMatch[1]) {
          linkInput = '';
          const uid = userMatch[1];
          selectedPlaylist = null;
          activeTab = 'playlists';
          const ok = await loadUserPlaylists(uid);
          if (ok) {
            ctx.ui.haptic('success');
            ctx.ui.toast(`已免登录读取 ${publicProfile.nickname || `UID ${uid}`} 的 ${playlists.length} 个公开歌单`);
          } else {
            ctx.ui.toast('未读取到公开歌单，请确认该账号未关闭公开歌单展示');
          }
          return;
        }

        // 3. Pure numeric input -> try Playlist Detail first if >= 8 digits, else User UID (with automatic cross-fallback!)
        const pureDigits = /^\d{4,}$/.exec(expanded);
        if (pureDigits) {
          const numId = pureDigits[0];
          const tryAsPlaylistFirst = numId.length >= 9;
          if (tryAsPlaylistFirst) {
            try {
              const res = await fetchNeteasePlaylistTracks(numId);
              if (res && res.tracks.length > 0) {
                linkInput = '';
                selectedPlaylist = {
                  id: numId,
                  name: res.name || '网易云歌单',
                  coverUrl: res.coverUrl || '',
                  trackCount: res.tracks.length,
                  tracks: res.tracks,
                  loading: false,
                };
                activeTab = 'playlists';
                ctx.ui.haptic('success');
                ctx.ui.toast(`已打开歌单「${res.name}」（共 ${res.tracks.length} 首）`);
                ctx.ui.refreshPanel();
                return;
              }
            } catch {
              // Fall through to UID lookup
            }
          }
          selectedPlaylist = null;
          activeTab = 'playlists';
          const okUid = await loadUserPlaylists(numId);
          if (okUid) {
            linkInput = '';
            ctx.ui.haptic('success');
            ctx.ui.toast(`已免登录读取 UID ${numId} 的 ${playlists.length} 个公开歌单`);
            return;
          }
          if (!tryAsPlaylistFirst) {
            await openNeteasePlaylist(numId, '网易云歌单');
            linkInput = '';
            return;
          }
          ctx.ui.toast('未能识别该数字对应的歌单或用户公开歌单');
          return;
        }

        ctx.ui.toast('未识别到网易云歌单链接或 UID，请在网易云点击「分享 → 复制链接」后粘贴');
      } finally {
        parsingLink = false;
        ctx.ui.refreshPanel();
      }
    }

    async function playNeteasePlaylistAt(startIndex) {
      if (!selectedPlaylist || !selectedPlaylist.tracks.length) {
        ctx.ui.toast('该歌单暂无可播放曲目');
        return;
      }
      if (!ctx.player || typeof ctx.player.playTracks !== 'function') {
        ctx.ui.toast('当前版本不支持插件直播，请升级弥音客户端');
        return;
      }
      const safeIdx = Math.max(0, Math.min(selectedPlaylist.tracks.length - 1, Number(startIndex) || 0));
      const target = selectedPlaylist.tracks[safeIdx];
      let firstResolvedUrl = '';
      try {
        const direct = await resolveNeteaseTrackUrl(target.ncmId, prefs.level === 'lossless' ? 'flac' : '320');
        if (direct && direct.url) {
          firstResolvedUrl = direct.url;
        }
      } catch {
        // Fallback to audio.resolver during playback
      }

      const queueSongs = selectedPlaylist.tracks.map((t, idx) => ({
        id: `ncm_${t.ncmId}`,
        hash: '',
        title: t.title,
        artist: t.artist,
        album: t.album,
        coverUrl: t.coverUrl,
        duration: t.duration,
        ...(idx === safeIdx && firstResolvedUrl ? { resolvedUrl: firstResolvedUrl } : {}),
      }));

      await ctx.player.playTracks(queueSongs, safeIdx);
      ctx.ui.haptic('light');
      if (!firstResolvedUrl) {
        ctx.ui.toast(`正在通过网易云音源解析《${target.title}》…`);
      }
    }

    async function startQrLogin() {
      stopQrPolling();
      qrState = { unikey: '', url: '', status: 'waiting', statusText: '正在通过 PC 桌面通道生成安全二维码…' };
      activeTab = 'login';
      ctx.ui.refreshPanel();
      try {
        // Upgraded NeteaseCloudMusicApiEnhanced PC channel (type: 3) + persistent per-device hex deviceId
        const keyRes = await eapiPost('/api/login/qrcode/unikey', { type: 3 });
        const keyCode = Number((keyRes && keyRes.json && keyRes.json.code) || 0);
        const unikey = String((keyRes && keyRes.json && keyRes.json.unikey) || '').trim();
        if (keyCode === -462 || keyCode === 8821) {
          qrState = {
            unikey: '',
            url: '',
            status: 'blocked',
            statusText: `网易云风控拦截 (${keyCode})：请切换上方「免登录直读」或粘贴 MUSIC_U Cookie 登录`,
          };
          ctx.ui.refreshPanel();
          return;
        }
        if (!unikey) throw new Error((keyRes && keyRes.json && keyRes.json.message) || '获取二维码凭证失败');
        qrState = {
          unikey,
          url: `https://music.163.com/login?codekey=${unikey}`,
          status: 'waiting',
          statusText: 'PC 通道已就绪 · 建议用手机摄像头直接扫电脑/另一台设备屏幕',
        };
        ctx.ui.refreshPanel();

        qrPollTimer = setInterval(async () => {
          if (!qrState.unikey || qrState.status === 'success' || qrState.status === 'expired' || qrState.status === 'blocked') {
            stopQrPolling();
            return;
          }
          try {
            const chk = await eapiPost('/api/login/qrcode/client/login', {
              key: qrState.unikey,
              type: 3,
            });
            const code = Number((chk && chk.json && chk.json.code) || 0);
            if (code === 800) {
              qrState = { ...qrState, status: 'expired', statusText: '二维码已过期，点击刷新重新生成' };
              stopQrPolling();
              ctx.ui.refreshPanel();
            } else if (code === 802) {
              const nick = String((chk && chk.json && chk.json.nickname) || '').trim();
              qrState = {
                ...qrState,
                status: 'scanned',
                statusText: nick ? `已扫码（${nick}），请在网易云 App 点击确认` : '已扫码，请在网易云 App 点击确认登录',
              };
              ctx.ui.refreshPanel();
            } else if (code === -462 || code === 8821) {
              qrState = {
                ...qrState,
                status: 'blocked',
                statusText: `网易云 App 触发环境校验 (${code})，建议使用「免登录直读」或 Cookie 登录`,
              };
              stopQrPolling();
              ctx.ui.refreshPanel();
            } else if (code === 803) {
              const cookieFromHeader = extractMusicU(chk.setCookies);
              const cookieFromBody = extractMusicU((chk.json && chk.json.cookie) || '');
              const musicU = cookieFromHeader || cookieFromBody;
              stopQrPolling();
              if (!musicU) {
                qrState = { ...qrState, status: 'expired', statusText: '登录成功但未捕获凭证，请改用 Cookie 登录' };
                ctx.ui.refreshPanel();
                return;
              }
              auth = { ...auth, musicU };
              await ctx.storage.set(STORAGE_AUTH_KEY, auth);
              const ok = await fetchAccountProfile();
              qrState = { ...qrState, status: 'success', statusText: ok ? `欢迎回来，${auth.nickname}` : '登录成功' };
              activeTab = 'playlists';
              ctx.ui.haptic('success');
              ctx.ui.toast(`已登录网易云账号：${auth.nickname || '已认证'}`);
              void loadUserPlaylists();
            }
          } catch {
            // transient poll error ignored
          }
        }, 2500);
      } catch (e) {
        qrState = { unikey: '', url: '', status: 'expired', statusText: `二维码生成失败：${(e && e.message) || '网络异常'}` };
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

    async function matchToKugouSong(ncmTrack) {
      const primaryArtist = String(ncmTrack.artist || '').split(/[/、&,，]+/)[0] || '';
      const kw = `${ncmTrack.title} ${primaryArtist}`.trim();
      if (!kw) return null;
      const { songs } = await ctx.kugou.searchSongs(kw, 1, 8);
      if (!Array.isArray(songs) || !songs.length) return null;
      const targetTitle = normalizeCmp(ncmTrack.title);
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
        if (ncmTrack.duration > 0 && cand.duration > 0 && Math.abs(ncmTrack.duration - cand.duration) <= 8) score += 0.1;
        if (!cand.isGray) score += 0.05;
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      return bestScore >= 0.62 ? best : null;
    }

    async function importNeteasePlaylist(playlistId, playlistName) {
      if (importing.active) {
        ctx.ui.toast('已有歌单正在导入中，请稍候');
        return;
      }
      importing = {
        active: true,
        playlistName: playlistName || '网易云歌单',
        done: 0,
        total: 0,
        matched: 0,
        statusText: '正在读取网易云歌单曲目…',
      };
      ctx.ui.refreshPanel();
      try {
        const preloaded =
          selectedPlaylist && selectedPlaylist.id === String(playlistId) && selectedPlaylist.tracks.length > 0
            ? { name: selectedPlaylist.name, tracks: selectedPlaylist.tracks }
            : await fetchNeteasePlaylistTracks(playlistId);
        const { name, tracks } = preloaded;
        if (!tracks.length) throw new Error('该歌单中没有可导入曲目');
        importing.playlistName = name;
        importing.total = tracks.length;
        importing.statusText = `已拉取 ${tracks.length} 首，正在 4 并发匹配弥音曲库…`;
        ctx.ui.refreshPanel();

        // 4-concurrency worker pool preserving track order
        const results = new Array(tracks.length).fill(null);
        let cursor = 0;
        let finished = 0;
        let matchedCount = 0;
        const workerCount = Math.min(4, tracks.length);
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
              importing.statusText = `正在匹配 ${finished}/${tracks.length}（已命中 ${matchedCount} 首）`;
              ctx.ui.refreshPanel();
            }
          }
        };
        await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

        const matchedSongs = results.filter(Boolean);
        if (!matchedSongs.length) {
          throw new Error('未能匹配到酷狗曲库曲目，请检查酷狗登录态');
        }
        importing.statusText = `正在创建云端歌单「${name}」并写入 ${matchedSongs.length} 首…`;
        ctx.ui.refreshPanel();

        const created = await ctx.kugou.createPlaylist(name, false);
        const listId = created && (created.listId || created.id);
        if (!listId) {
          throw new Error('创建目标歌单失败，请先登录弥音酷狗账号');
        }
        for (let i = 0; i < matchedSongs.length; i += 30) {
          const batch = matchedSongs.slice(i, i + 30);
          await ctx.kugou.addTracksToPlaylist(listId, batch);
        }
        await ctx.kugou.refreshPlaylists();
        ctx.ui.haptic('success');
        const missed = tracks.length - matchedSongs.length;
        ctx.ui.toast(
          missed > 0
            ? `已导入「${name}」：成功写入 ${matchedSongs.length}/${tracks.length} 首（${missed} 首未匹配）`
            : `已导入「${name}」：全部 ${matchedSongs.length} 首匹配成功`,
          3600,
        );
      } catch (e) {
        ctx.ui.toast(`导入失败：${(e && e.message) || '未知错误'}`, 3500);
      } finally {
        importing = { active: false, playlistName: '', done: 0, total: 0, matched: 0, statusText: '' };
        ctx.ui.refreshPanel();
      }
    }

    async function searchNeteaseDirect(song) {
      const primaryArtist = String(song.artist || '').split(/[/、&,，]+/)[0] || '';
      const kw = `${song.title} ${primaryArtist}`.trim();
      if (!kw) return [];
      const res = await eapiPost('/api/cloudsearch/pc', {
        s: kw,
        type: 1,
        limit: 8,
        offset: 0,
      });
      const list = (res && res.json && res.json.result && Array.isArray(res.json.result.songs) && res.json.result.songs) || [];
      const targetT = normalizeCmp(song.title);
      const targetA = normalizeCmp(primaryArtist);
      const out = [];
      for (const raw of list) {
        const norm = normalizeNcmTrack(raw);
        if (!norm) continue;
        const ct = normalizeCmp(norm.title);
        const ca = normalizeCmp(norm.artist);
        let score = 0;
        if (ct === targetT) score += 0.55;
        else if (ct.includes(targetT) || targetT.includes(ct)) score += 0.38;
        else continue;
        if (targetA && (ca.includes(targetA) || targetA.includes(ca))) score += 0.35;
        else if (targetA) continue;
        if (song.duration > 0 && norm.duration > 0) {
          const diff = Math.abs(song.duration - norm.duration);
          if (diff > 18) continue;
          score += diff <= 4 ? 0.1 : 0.05;
        }
        out.push({
          id: `external:netease-eapi:${norm.ncmId}`,
          channel: 'external',
          channelLabel: auth.musicU ? '网易云登录源' : '网易云直连',
          provider: 'custom',
          sourcePlatform: 'netease',
          externalId: norm.ncmId,
          title: norm.title,
          artist: norm.artist,
          album: norm.album,
          duration: norm.duration,
          quality: prefs.level === 'lossless' ? 'flac' : '320',
          score: Math.min(1, Number(score.toFixed(3))),
        });
      }
      return out.sort((a, b) => b.score - a.score).slice(0, 4);
    }

    async function resolveNeteaseTrackUrl(ncmId, quality) {
      const level =
        quality === 'high' || quality === 'flac' || prefs.level === 'lossless'
          ? 'lossless'
          : quality === '320' || prefs.level === 'exhigh'
            ? 'exhigh'
            : 'standard';
      const res = await eapiPost('/api/song/enhance/player/url/v1', {
        ids: JSON.stringify([Number(ncmId)]),
        level,
        encodeType: 'flac',
      });
      const first = res && res.json && Array.isArray(res.json.data) ? res.json.data[0] : null;
      const url = String((first && first.url) || '').trim();
      if (!/^https?:\/\//i.test(url)) return null;
      // Reject 30s VIP preview snippets when user is not entitled
      if (first && first.freeTrialInfo && first.freeTrialInfo.end > 0) return null;
      const br = Number((first && first.br) || 0);
      const q = br >= 700000 || /\.flac(?:\?|$)/i.test(url) ? 'flac' : br >= 256000 ? '320' : '128';
      return {
        url: url.replace(/^http:\/\//i, 'https://'),
        quality: q,
        sourceTag: auth.musicU ? '网易云账号源' : '网易云音源',
      };
    }

    ctx.registerAudioResolver({
      id: 'melune-netease-cloud',
      label: '网易云音乐扩展源',
      async searchCandidates(song) {
        if (!prefs.enableAsAudioSource) return [];
        const rawId = String((song && song.id) || '');
        if (rawId.startsWith('ncm_')) {
          const ncmId = rawId.slice(4);
          if (/^\d+$/.test(ncmId)) {
            return [
              {
                id: `external:netease-eapi:${ncmId}`,
                channel: 'external',
                channelLabel: auth.musicU ? '网易云登录源' : '网易云直连',
                provider: 'custom',
                sourcePlatform: 'netease',
                externalId: ncmId,
                title: song.title || '',
                artist: song.artist || '',
                album: song.album || '',
                duration: song.duration || 0,
                quality: prefs.level === 'lossless' ? 'flac' : '320',
                score: 1,
              },
            ];
          }
        }
        return searchNeteaseDirect(song).catch(() => []);
      },
      async resolveCandidate(cand, quality) {
        if (!cand || cand.sourcePlatform !== 'netease' || !cand.externalId) return null;
        return resolveNeteaseTrackUrl(cand.externalId, quality);
      },
      async resolveFallback(song, quality) {
        const rawId = String((song && song.id) || '');
        if (rawId.startsWith('ncm_')) {
          const ncmId = rawId.slice(4);
          if (/^\d+$/.test(ncmId)) {
            const direct = await resolveNeteaseTrackUrl(ncmId, quality).catch(() => null);
            if (direct && direct.url) return direct;
          }
        }
        if (!prefs.enableAsAudioSource || !auth.musicU) return null;
        const cands = await searchNeteaseDirect(song).catch(() => []);
        for (const c of cands.slice(0, 2)) {
          const resolved = await resolveNeteaseTrackUrl(c.externalId, quality);
          if (resolved && resolved.url) return resolved;
        }
        return null;
      },
    });

    if ((auth && auth.musicU && auth.uid) || (publicProfile && publicProfile.uid)) {
      void loadUserPlaylists();
    }

    ctx.registerPanel({
      getBadge() {
        if (importing.active) return { text: `导入 ${importing.done}/${importing.total}`, tone: 'accent' };
        if (auth && auth.musicU) return { text: auth.nickname || '已登录', tone: 'success' };
        if (publicProfile && publicProfile.uid) return { text: publicProfile.nickname || '已绑定 UID', tone: 'accent' };
        return { text: '未登录', tone: 'muted' };
      },

      render() {
        const loggedIn = Boolean(auth && auth.musicU);
        const hasPublic = Boolean(publicProfile && publicProfile.uid);
        const canShowPlaylists = loggedIn || hasPublic || Boolean(selectedPlaylist);
        const safeTab = !canShowPlaylists && activeTab === 'playlists' ? 'link' : activeTab;

        const sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'ncmTab',
                value: safeTab,
                action: 'switchTab',
                options: [
                  { id: 'playlists', label: '歌单', badge: playlists.length ? String(playlists.length) : undefined },
                  { id: 'link', label: '免登录直读' },
                  { id: 'login', label: loggedIn ? '账号' : '扫码/Cookie' },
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

        if (safeTab === 'link') {
          sections.push({
            title: '免登录直读网易云歌单 / 个人主页（零风控）',
            blocks: [
              {
                type: 'hero-banner',
                title: '粘贴链接即可听歌与导入',
                subtitle: '无需登录网易云账号，彻底避开扫码风控！支持粘贴任意网易云歌单分享链接、个人主页分享链接、短链或纯数字 UID。',
                badge: '零风控直连',
                tone: 'indigo',
              },
              {
                type: 'text-input',
                id: 'ncmPublicLinkInput',
                label: '歌单链接 / 个人主页链接 / 数字 UID',
                placeholder: '例如 https://music.163.com/playlist?id=... 或你的网易云 UID',
                value: linkInput,
                action: 'openPublicLink',
                submitLabel: parsingLink ? '解析中…' : '立即读取',
              },
              ...(hasPublic
                ? [
                    {
                      type: 'button-row',
                      buttons: [
                        { id: 'ncmViewBoundUid', label: `查看 ${publicProfile.nickname} 的歌单`, action: 'viewPublicPlaylists', variant: 'primary' },
                        { id: 'ncmClearBoundUid', label: '解绑当前 UID', action: 'clearPublicUid', variant: 'secondary' },
                      ],
                    },
                  ]
                : []),
              {
                type: 'notice',
                tone: 'info',
                text: '获取方法：在网易云音乐 App 打开「我的主页」或任意歌单 → 点击右上角「分享 → 复制链接」，直接粘贴到上方即可。',
              },
            ],
          });
        } else if (safeTab === 'login') {
          if (loggedIn) {
            sections.push({
              title: '已登录网易云账号',
              blocks: [
                {
                  type: 'kv-grid',
                  columns: 2,
                  items: [
                    { label: '昵称', value: auth.nickname || '网易云用户', accent: true },
                    { label: 'UID', value: auth.uid || '—' },
                    { label: 'VIP 等级', value: auth.vipType > 0 ? '黑胶 VIP' : '普通账号' },
                    { label: '已加载歌单', value: `${playlists.length} 个` },
                  ],
                },
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'ncmRefreshPls', label: '刷新我的歌单', action: 'refreshPlaylists', variant: 'primary' },
                    { id: 'ncmLogout', label: '退出网易云登录', action: 'logout', variant: 'danger' },
                  ],
                },
              ],
            });
          } else {
            sections.push({
              title: '方式一：PC 安全通道扫码登录（type: 3）',
              blocks: [
                ...(qrState.url
                  ? [
                      {
                        type: 'qr-card',
                        id: 'ncmQrLogin',
                        value: qrState.url,
                        title: '网易云音乐 PC 通道扫码',
                        statusText: qrState.statusText,
                        subtitle: '提示：请尽量用另一部手机直接扫屏；网易云 App 对「本机截图后相册识别」容易触发风控拦截。',
                        actionLabel: qrState.status === 'expired' || qrState.status === 'blocked' ? '重新生成二维码' : '刷新二维码',
                        action: 'startQr',
                      },
                    ]
                  : [
                      {
                        type: 'hero-banner',
                        title: '连接网易云音乐账号',
                        subtitle: '已升级为独立随机设备指纹 + PC 桌面端 type:3 通道。如仅需导入/收听歌单，推荐使用上方「免登录直读」。',
                        badge: 'EAPI PC v1.2',
                        tone: 'rose',
                        primaryAction: { label: '生成登录二维码', action: 'startQr' },
                      },
                    ]),
              ],
            });
            sections.push({
              title: '方式二：粘贴 MUSIC_U Cookie 登录（100% 避开风控）',
              blocks: [
                {
                  type: 'text-input',
                  id: 'ncmCookieInput',
                  label: '粘贴 MUSIC_U 值或完整 Cookie',
                  placeholder: '支持直接粘贴 MUSIC_U=... 或整段浏览器 Cookie…',
                  value: manualCookieInput,
                  action: 'loginWithCookie',
                  submitLabel: '验证并登录',
                },
                {
                  type: 'notice',
                  tone: 'info',
                  text: '获取步骤：电脑浏览器打开 music.163.com 登录 → 按 F12 → Application → Cookies → 复制 MUSIC_U 的值粘贴到上方即可。',
                },
              ],
            });
          }
        } else if (safeTab === 'playlists') {
          if (selectedPlaylist) {
            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: selectedPlaylist.name,
                  subtitle: selectedPlaylist.loading
                    ? '正在读取歌单曲目…'
                    : `共 ${selectedPlaylist.tracks.length} 首 · 点单曲可直接播放，或一键迁移至弥音歌单`,
                  primaryAction: {
                    label: '播放全部',
                    action: 'playTrackAt',
                    payload: { index: 0 },
                    loading: selectedPlaylist.loading,
                  },
                },
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'ncmBackPls', label: playlists.length ? '返回歌单列表' : '读取其他链接', action: 'closePlaylist', variant: 'secondary' },
                    {
                      id: 'ncmImportCur',
                      label: '导入至弥音酷狗歌单',
                      action: 'importPlaylist',
                      payload: { id: selectedPlaylist.id, name: selectedPlaylist.name },
                      variant: 'primary',
                    },
                  ],
                },
                {
                  type: 'track-list',
                  title: '歌单曲目（点击直接播放）',
                  emptyText: selectedPlaylist.loading ? '正在拉取网易云曲目…' : '该歌单暂无曲目',
                  items: selectedPlaylist.tracks.slice(0, 150).map((t, idx) => ({
                    id: t.ncmId,
                    title: t.title,
                    artist: [t.artist, t.album].filter(Boolean).join(' · '),
                    coverUrl: t.coverUrl,
                    badge: `${Math.floor(t.duration / 60)}:${String(t.duration % 60).padStart(2, '0')}`,
                    badgeTone: 'muted',
                    action: 'playTrackAt',
                    payload: { index: idx },
                  })),
                },
              ],
            });
          } else {
            const ownerTitle = loggedIn
              ? `${auth.nickname || '网易云'} 的歌单`
              : `${publicProfile.nickname || '网易云'} 的公开歌单（免登录）`;
            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: ownerTitle,
                  subtitle: loadingPlaylists ? '正在拉取网易云歌单…' : `共 ${playlists.length} 个歌单 · 点击展开直听，右侧一键导入弥音`,
                  primaryAction: { label: '刷新歌单', action: 'refreshPlaylists', loading: loadingPlaylists },
                },
                {
                  type: 'track-list',
                  title: '自建与收藏歌单',
                  emptyText: loadingPlaylists ? '加载中…' : '暂无歌单，可前往「免登录直读」粘贴歌单链接',
                  items: playlists.map((pl) => ({
                    id: pl.id,
                    title: pl.name,
                    artist: `${pl.trackCount} 首 · ${pl.isOwned ? '我创建的' : pl.creator || '收藏歌单'}`,
                    coverUrl: pl.coverUrl,
                    badge: pl.isOwned ? '自建' : '收藏',
                    badgeTone: pl.isOwned ? 'accent' : 'muted',
                    action: 'openPlaylist',
                    payload: { id: pl.id, name: pl.name },
                    secondaryAction: {
                      label: '导入弥音',
                      icon: 'wand',
                      action: 'importPlaylist',
                      payload: { id: pl.id, name: pl.name },
                    },
                  })),
                },
              ],
            });
          }
        } else {
          sections.push({
            title: '网易云音源扩展设置',
            blocks: [
              {
                type: 'toggle',
                id: 'ncmEnableSource',
                label: '作为弥音解灰 / 换源音源通道',
                sub: '开启后，酷狗灰歌或换源面板将自动调用网易云直连搜索与播流',
                value: Boolean(prefs.enableAsAudioSource),
                action: 'toggleAudioSource',
              },
              {
                type: 'filter-chips',
                title: '首选网易云音质',
                items: [
                  { id: 'ncm-std', label: '标准', active: prefs.level === 'standard', action: 'setLevel', payload: { level: 'standard' } },
                  { id: 'ncm-hq', label: '极高 320k', active: prefs.level === 'exhigh', action: 'setLevel', payload: { level: 'exhigh' } },
                  { id: 'ncm-sq', label: '无损 FLAC', active: prefs.level === 'lossless', action: 'setLevel', payload: { level: 'lossless' } },
                ],
              },
              {
                type: 'button-row',
                buttons: [
                  { id: 'ncmResetFingerprint', label: '刷新随机设备指纹', action: 'resetDeviceId', variant: 'secondary' },
                ],
              },
              {
                type: 'notice',
                tone: 'info',
                text: `当前独立设备指纹：${deviceProfile.deviceId.slice(0, 12)}…（每台设备自动独立持久化）。如遇风控，可尝试刷新设备指纹或使用免登录链接/Cookie 通道。`,
              },
            ],
          });
        }

        return {
          displayMode: 'page',
          subtitle: '网易云 PC 通道直连 · 免登录链接/UID直读 · 扫码与 Cookie · 4 并发一键迁移',
          sections,
        };
      },

      async onAction(action, payload) {
        if (action === 'switchTab' && payload && payload.value) {
          activeTab = String(payload.value);
          if (activeTab !== 'login') stopQrPolling();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'startQr') {
          await startQrLogin();
          return;
        }
        if (action === 'openPublicLink') {
          await handlePublicLinkOrUidSubmit(payload && payload.value);
          return;
        }
        if (action === 'viewPublicPlaylists') {
          selectedPlaylist = null;
          activeTab = 'playlists';
          await loadUserPlaylists(publicProfile.uid);
          return;
        }
        if (action === 'clearPublicUid') {
          publicProfile = { uid: '', nickname: '' };
          await ctx.storage.set(STORAGE_PUBLIC_KEY, publicProfile);
          if (!auth.musicU) {
            playlists = [];
            selectedPlaylist = null;
          }
          ctx.ui.toast('已解绑免登录 UID');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'loginWithCookie') {
          const raw = String((payload && payload.value) || '').trim();
          const cleaned = extractMusicU(raw) || raw.replace(/^MUSIC_U=/i, '').split(';')[0].trim();
          if (cleaned.length < 16) {
            ctx.ui.toast('请输入有效的 MUSIC_U Cookie 值');
            return;
          }
          manualCookieInput = '';
          auth = { ...auth, musicU: cleaned };
          await ctx.storage.set(STORAGE_AUTH_KEY, auth);
          const ok = await fetchAccountProfile();
          if (!ok) {
            auth = { musicU: '', uid: '', nickname: '', avatar: '', vipType: 0 };
            await ctx.storage.set(STORAGE_AUTH_KEY, auth);
            ctx.ui.toast('Cookie 无效或已过期，请检查后重试');
            return;
          }
          activeTab = 'playlists';
          ctx.ui.haptic('success');
          ctx.ui.toast(`网易云登录成功：${auth.nickname}`);
          await loadUserPlaylists();
          return;
        }
        if (action === 'refreshPlaylists') {
          selectedPlaylist = null;
          await loadUserPlaylists();
          return;
        }
        if (action === 'openPlaylist' && payload && payload.id) {
          await openNeteasePlaylist(String(payload.id), String(payload.name || '网易云歌单'));
          return;
        }
        if (action === 'closePlaylist') {
          selectedPlaylist = null;
          if (!playlists.length) activeTab = 'link';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playTrackAt' && payload) {
          await playNeteasePlaylistAt(Number(payload.index || 0));
          return;
        }
        if (action === 'importPlaylist' && payload && payload.id) {
          await importNeteasePlaylist(String(payload.id), String(payload.name || '网易云歌单'));
          return;
        }
        if (action === 'resetDeviceId') {
          deviceProfile = {
            deviceId: randomHex(52, true),
            nmtid: randomHex(32, false),
            createdAt: Date.now(),
          };
          await ctx.storage.set(STORAGE_DEVICE_KEY, deviceProfile);
          qrState = { unikey: '', url: '', status: 'idle', statusText: '' };
          ctx.ui.haptic('selection');
          ctx.ui.toast('已生成全新独立设备指纹');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'logout') {
          stopQrPolling();
          auth = { musicU: '', uid: '', nickname: '', avatar: '', vipType: 0 };
          playlists = [];
          selectedPlaylist = null;
          qrState = { unikey: '', url: '', status: 'idle', statusText: '' };
          await ctx.storage.set(STORAGE_AUTH_KEY, auth);
          if (publicProfile && publicProfile.uid) {
            void loadUserPlaylists(publicProfile.uid);
          } else {
            activeTab = 'login';
          }
          ctx.ui.toast('已退出网易云登录');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'toggleAudioSource') {
          prefs = { ...prefs, enableAsAudioSource: !prefs.enableAsAudioSource };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setLevel' && payload && payload.level) {
          prefs = { ...prefs, level: String(payload.level) };
          await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
          ctx.ui.refreshPanel();
        }
      },
    });
  },
});
