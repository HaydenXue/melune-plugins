// melune-qq-music v1.1.0 (melune-ext/v1)
// On-device QQ Music bridge plugin powered by musicu.fcg + c.y.qq.com:
// - Unified Apple Music Poster-Wall Workbench (zero outer chrome boxes!)
// - Dual-Channel Pure On-Device QR Login: WeChat QR (wx48db31d50e334801) + QQ PTLogin QR + Cookie fallback
// - Zero-login QQ Music official TopLists & direct search + registers MELUNE main Search Bar provider
// - Zero-login QQ Music shared playlist link / ID reader & 4-concurrency import into MELUNE
// - Registers audio.resolver for MELUNE direct FLAC/320K vkey playback & cross-source fallback

module.exports = defineMelunePlugin({
  async setup(ctx) {
    const STORAGE_AUTH_KEY = 'qqm.auth.v1';
    const STORAGE_PREFS_KEY = 'qqm.prefs.v1';
    const STORAGE_SAVED_KEY = 'qqm.saved.v1';
    const QQ_UA =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

    const QQ_CHARTS = [
      { topId: 26, name: 'QQ 热歌榜', sub: '全站高热单曲', color: '#10b981', coverUrl: '' },
      { topId: 62, name: 'QQ 飙升榜', sub: '每日急速上升', color: '#0ea5e9', coverUrl: '' },
      { topId: 27, name: 'QQ 新歌榜', sub: '华语与全球首发', color: '#6366f1', coverUrl: '' },
      { topId: 4, name: '流行指数榜', sub: '实时热度风向', color: '#f59e0b', coverUrl: '' },
      { topId: 60, name: '抖音热歌榜', sub: '爆款热门旋律', color: '#ec4899', coverUrl: '' },
      { topId: 59, name: '香港地区榜', sub: '粤语人气新作', color: '#8b5cf6', coverUrl: '' },
    ];
    const HOT_KEYWORDS = ['周杰伦', '林俊杰', '陈奕迅', '王菲', '邓紫棋', '陶喆', '五月天', '粤语金曲'];

    let auth = await ctx.storage.get(STORAGE_AUTH_KEY, {
      uin: '',
      qqmusicKey: '',
      rawCookie: '',
      nickname: '',
    });
    let savedPlaylists = await ctx.storage.get(STORAGE_SAVED_KEY, []);
    let prefs = await ctx.storage.get(STORAGE_PREFS_KEY, {
      enableAsAudioSource: true,
      level: 'flac', // 'standard' | '320' | 'flac'
    });

    let activeTab = 'browse'; // 'browse' | 'search' | 'connect' | 'settings'
    let chartCards = QQ_CHARTS.map((c) => ({ ...c }));
    let userPlaylists = [];
    let loadingUserPlaylists = false;
    let selectedPlaylist = null;
    let searchQuery = '';
    let searching = false;
    let searchResults = [];
    let linkInput = '';
    let parsingLink = false;
    let cookieInput = '';
    let qrState = { channel: 'wx', imageUrl: '', status: 'idle', statusText: '' };
    let qrPollGen = 0;
    let importing = { active: false, playlistName: '', done: 0, total: 0, matched: 0, statusText: '' };

    function stopQrPolling() {
      qrPollGen += 1;
    }

    function extractCookieFromList(setCookies, name) {
      const list = Array.isArray(setCookies) ? setCookies : setCookies ? [String(setCookies)] : [];
      const re = new RegExp(`(?:^|[,;\\s])${name}=([^;\\s,]+)`, 'i');
      for (const raw of list) {
        const m = re.exec(String(raw || ''));
        if (m && m[1]) return m[1];
      }
      return '';
    }

    function collectSetCookies(res) {
      const out = [];
      if (res && Array.isArray(res.setCookies)) out.push(...res.setCookies);
      if (res && res.headers && res.headers['set-cookie']) out.push(String(res.headers['set-cookie']));
      return out;
    }

    function computePtqrToken(qrsig) {
      let e = 0;
      const s = String(qrsig || '');
      for (let i = 0; i < s.length; i += 1) {
        e += (e << 5) + s.charCodeAt(i);
      }
      return 2147483647 & e;
    }

    function computeGtk(pSkey) {
      let h = 5381;
      const s = String(pSkey || '');
      for (let i = 0; i < s.length; i += 1) {
        h += (h << 5) + s.charCodeAt(i);
      }
      return h & 0x7fffffff;
    }

    async function exchangeQqMusicLoginCode(code, channel) {
      const isWx = channel === 'wx';
      const payload = {
        comm: { ct: 19, cv: 1859, uin: '0', tmeAppID: 'qqmusic' },
        login: {
          module: 'music.login.LoginServer',
          method: 'Login',
          param: isWx
            ? {
                code: String(code),
                strAppid: 'wx48db31d50e334801',
                platform: 2,
                tmeLoginType: 1,
                musickeyCreateTime: Math.floor(Date.now() / 1000),
              }
            : {
                code: String(code),
                strAppid: '100497308',
                platform: 2,
                tmeLoginType: 2,
                musickeyCreateTime: Math.floor(Date.now() / 1000),
              },
        },
      };
      const res = await ctx.http.request({
        method: 'POST',
        url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
        headers: {
          'User-Agent': QQ_UA,
          Referer: 'https://y.qq.com/',
          Origin: 'https://y.qq.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        connectTimeoutMs: 7000,
        readTimeoutMs: 12000,
      });
      const parsed = res && res.body ? JSON.parse(res.body) : null;
      const data = parsed && parsed.login && parsed.login.data;
      const uin = String((data && (data.musicid || data.uin || data.str_musicid)) || '').trim();
      const musickey = String((data && (data.musickey || data.qqmusic_key || data.qm_keyst)) || '').trim();
      if (!uin || !musickey) {
        throw new Error((data && data.errMsg) || '未能换取 QQ 音乐登录票据，请重试或改用 Cookie 登录');
      }
      const nickname = String((data && (data.nick || data.nickname)) || `QQ ${uin}`).trim();
      auth = {
        uin,
        qqmusicKey: musickey,
        rawCookie: `uin=${uin}; qqmusic_key=${musickey}; qm_keyst=${musickey}; tmeLoginType=${isWx ? 1 : 2}`,
        nickname,
      };
      await ctx.storage.set(STORAGE_AUTH_KEY, auth);
      stopQrPolling();
      qrState = { channel, imageUrl: '', status: 'idle', statusText: '' };
      activeTab = 'browse';
      ctx.ui.haptic('success');
      ctx.ui.toast(`QQ 音乐登录成功：${nickname}`);
      await loadUserQqPlaylists(auth.uin);
      ctx.ui.refreshPanel();
    }

    async function startWxQrLogin() {
      stopQrPolling();
      const myGen = qrPollGen;
      qrState = { channel: 'wx', imageUrl: '', status: 'waiting', statusText: '正在向微信开放平台申请登录二维码…' };
      ctx.ui.refreshPanel();
      try {
        const pageRes = await ctx.http.request({
          method: 'GET',
          url: 'https://open.weixin.qq.com/connect/qrconnect?appid=wx48db31d50e334801&redirect_uri=https%3A%2F%2Fy.qq.com%2Fportal%2Fwx_redirect.html%3Flogin_type%3D2%26surl%3Dhttps%253A%252F%252Fy.qq.com%252F&response_type=code&scope=snsapi_login&state=STATE&href=https%3A%2F%2Fy.qq.com%2Fmediastyle%2Fmusic_v17%2Fsrc%2Fcss%2Fpopup_wechat.css#wechat_redirect',
          headers: { 'User-Agent': QQ_UA, Referer: 'https://y.qq.com/' },
          connectTimeoutMs: 7000,
          readTimeoutMs: 12000,
        });
        const uuidMatch = /\/connect\/qrcode\/([a-zA-Z0-9_-]+)/.exec(String((pageRes && pageRes.body) || ''));
        if (!uuidMatch || !uuidMatch[1]) throw new Error('未能提取微信扫码 UUID');
        const uuid = uuidMatch[1];
        const imgRes = await ctx.http.request({
          method: 'GET',
          url: `https://open.weixin.qq.com/connect/qrcode/${uuid}`,
          headers: { 'User-Agent': QQ_UA, Referer: 'https://open.weixin.qq.com/' },
          responseType: 'base64',
          connectTimeoutMs: 7000,
          readTimeoutMs: 12000,
        });
        const b64 = String((imgRes && imgRes.body) || '').trim();
        const mime = b64.startsWith('iVBOR') ? 'image/png' : 'image/jpeg';
        const imageUrl = b64.length > 80 ? `data:${mime};base64,${b64}` : `https://open.weixin.qq.com/connect/qrcode/${uuid}`;
        if (myGen !== qrPollGen) return;
        qrState = { channel: 'wx', imageUrl, status: 'waiting', statusText: '请使用微信扫一扫授权登录 QQ 音乐' };
        ctx.ui.refreshPanel();

        // Serial long-poll loop (prevents overlapping requests)
        void (async () => {
          let lastCode = '';
          for (let round = 0; round < 45; round += 1) {
            if (myGen !== qrPollGen) return;
            try {
              const lpUrl = `https://lp.open.weixin.qq.com/connect/l/qrconnect?uuid=${encodeURIComponent(uuid)}&_=${Date.now()}${lastCode ? `&last=${lastCode}` : ''}`;
              const lpRes = await ctx.http.request({
                method: 'GET',
                url: lpUrl,
                headers: { 'User-Agent': QQ_UA, Referer: 'https://open.weixin.qq.com/' },
                connectTimeoutMs: 7000,
                readTimeoutMs: 22000,
                callTimeoutMs: 25000,
              });
              if (myGen !== qrPollGen) return;
              const body = String((lpRes && lpRes.body) || '');
              const errMatch = /window\.wx_errcode\s*=\s*(\d+)/.exec(body);
              const codeMatch = /window\.wx_code\s*=\s*['"]([^'"]*)['"]/.exec(body);
              const errCode = errMatch ? Number(errMatch[1]) : 408;
              if (errCode === 405 && codeMatch && codeMatch[1]) {
                qrState = { ...qrState, status: 'scanned', statusText: '授权成功，正在同步 QQ 音乐登录态…' };
                ctx.ui.refreshPanel();
                await exchangeQqMusicLoginCode(codeMatch[1], 'wx');
                return;
              }
              if (errCode === 404) {
                lastCode = '404';
                qrState = { ...qrState, status: 'scanned', statusText: '已扫码，请在微信上点击「确认登录」' };
                ctx.ui.refreshPanel();
                continue;
              }
              if (errCode === 402 || errCode === 403) {
                qrState = { ...qrState, status: 'expired', statusText: errCode === 403 ? '已取消授权，请重新生成二维码' : '二维码已过期，请点击刷新' };
                ctx.ui.refreshPanel();
                return;
              }
            } catch {
              await new Promise((r) => setTimeout(r, 1500));
            }
          }
          if (myGen === qrPollGen) {
            qrState = { ...qrState, status: 'expired', statusText: '扫码超时，请点击刷新二维码' };
            ctx.ui.refreshPanel();
          }
        })();
      } catch (e) {
        if (myGen !== qrPollGen) return;
        qrState = { channel: 'wx', imageUrl: '', status: 'error', statusText: `微信二维码生成失败：${(e && e.message) || '请稍后重试'}` };
        ctx.ui.refreshPanel();
      }
    }

    async function startQqQrLogin() {
      stopQrPolling();
      const myGen = qrPollGen;
      qrState = { channel: 'qq', imageUrl: '', status: 'waiting', statusText: '正在向 QQ 互联申请登录二维码…' };
      ctx.ui.refreshPanel();
      try {
        const showRes = await ctx.http.request({
          method: 'GET',
          url: `https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4&t=${Math.random()}&daid=383&pt_3rd_aid=100497308`,
          headers: { 'User-Agent': QQ_UA, Referer: 'https://xui.ptlogin2.qq.com/' },
          responseType: 'base64',
          connectTimeoutMs: 7000,
          readTimeoutMs: 12000,
        });
        const qrsig = extractCookieFromList(collectSetCookies(showRes), 'qrsig');
        const b64 = String((showRes && showRes.body) || '').trim();
        if (!qrsig || b64.length < 80) throw new Error('未能获取 QQ 登录二维码或 qrsig');
        const ptqrtoken = computePtqrToken(qrsig);
        if (myGen !== qrPollGen) return;
        qrState = {
          channel: 'qq',
          imageUrl: `data:image/png;base64,${b64}`,
          status: 'waiting',
          statusText: '请使用手机 QQ 扫一扫授权登录 QQ 音乐',
        };
        ctx.ui.refreshPanel();

        void (async () => {
          for (let round = 0; round < 70; round += 1) {
            await new Promise((r) => setTimeout(r, 2200));
            if (myGen !== qrPollGen) return;
            try {
              const pollUrl = `https://ssl.ptlogin2.qq.com/ptqrlogin?u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump&ptqrtoken=${ptqrtoken}&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-${Date.now()}&js_ver=20102616&js_type=1&login_sig=&pt_uistyle=40&aid=716027609&daid=383&pt_3rd_aid=100497308&has_onekey=1`;
              const pRes = await ctx.http.request({
                method: 'GET',
                url: pollUrl,
                headers: { 'User-Agent': QQ_UA, Referer: 'https://xui.ptlogin2.qq.com/', Cookie: `qrsig=${qrsig}` },
                connectTimeoutMs: 6000,
                readTimeoutMs: 10000,
              });
              if (myGen !== qrPollGen) return;
              const txt = String((pRes && pRes.body) || '');
              const cb = /ptuiCB\('([^']*)','([^']*)','([^']*)','([^']*)','([^']*)'/.exec(txt);
              if (!cb) continue;
              const code = cb[1];
              const redirectUrl = cb[3];
              if (code === '67') {
                qrState = { ...qrState, status: 'scanned', statusText: '已扫码，请在手机 QQ 上点击「确认授权」' };
                ctx.ui.refreshPanel();
                continue;
              }
              if (code === '65') {
                qrState = { ...qrState, status: 'expired', statusText: 'QQ 二维码已过期，请点击刷新' };
                ctx.ui.refreshPanel();
                return;
              }
              if (code === '0' && redirectUrl) {
                qrState = { ...qrState, status: 'scanned', statusText: 'QQ 授权通过，正在换取 QQ 音乐凭证…' };
                ctx.ui.refreshPanel();
                const jRes = await ctx.http.request({
                  method: 'GET',
                  url: redirectUrl,
                  headers: { 'User-Agent': QQ_UA, Referer: 'https://xui.ptlogin2.qq.com/' },
                  followRedirects: false,
                  connectTimeoutMs: 7000,
                  readTimeoutMs: 12000,
                });
                const sc = collectSetCookies(jRes);
                const pSkey = extractCookieFromList(sc, 'p_skey') || extractCookieFromList(sc, 'skey');
                const pUin = extractCookieFromList(sc, 'p_uin') || extractCookieFromList(sc, 'uin');
                if (!pSkey) throw new Error('未能提取 QQ OAuth p_skey，建议切换上方微信扫码');
                const gtk = computeGtk(pSkey);
                const authBody =
                  `response_type=code&client_id=100497308&redirect_uri=${encodeURIComponent('https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https%3A%2F%2Fy.qq.com%2F')}` +
                  `&scope=get_user_info&state=state&switch=&from_ptlogin=1&src=1&update_auth=1&openapi=1010_1030&g_tk=${gtk}&auth_time=${Date.now()}&ui=${Math.random().toString(16).slice(2)}`;
                const oauthRes = await ctx.http.request({
                  method: 'POST',
                  url: 'https://graph.qq.com/oauth2.0/authorize',
                  headers: {
                    'User-Agent': QQ_UA,
                    Referer: 'https://graph.qq.com/oauth2.0/show',
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Cookie: `p_skey=${pSkey}; p_uin=${pUin}; skey=${extractCookieFromList(sc, 'skey')}; uin=${pUin}`,
                  },
                  body: authBody,
                  followRedirects: false,
                  connectTimeoutMs: 7000,
                  readTimeoutMs: 12000,
                });
                const loc = String((oauthRes && oauthRes.headers && oauthRes.headers.location) || (oauthRes && oauthRes.url) || '');
                const codeM = /[?&]code=([^&#\s]+)/.exec(loc);
                if (!codeM || !codeM[1]) throw new Error('QQ 互联回调未返回授权码，建议改用微信扫码');
                await exchangeQqMusicLoginCode(codeM[1], 'qq');
                return;
              }
            } catch (err) {
              if (myGen === qrPollGen && err && err.message && /建议|票据|未能/.test(err.message)) {
                qrState = { ...qrState, status: 'error', statusText: err.message };
                ctx.ui.refreshPanel();
                return;
              }
            }
          }
          if (myGen === qrPollGen) {
            qrState = { ...qrState, status: 'expired', statusText: '扫码超时，请点击刷新二维码' };
            ctx.ui.refreshPanel();
          }
        })();
      } catch (e) {
        if (myGen !== qrPollGen) return;
        qrState = { channel: 'qq', imageUrl: '', status: 'error', statusText: `QQ 二维码生成失败：${(e && e.message) || '请稍后重试'}` };
        ctx.ui.refreshPanel();
      }
    }

    async function resolveKugouUrlViaHost(bridgedSong, quality) {
      if (!bridgedSong || !bridgedSong.hash || !ctx.kugou || typeof ctx.kugou.getSongUrl !== 'function') return null;
      const res = await ctx.kugou.getSongUrl(bridgedSong.hash, quality || '320', {
        albumId: bridgedSong.albumId,
        albumAudioId: bridgedSong.mixSongId,
      }).catch(() => null);
      const body = res && res.body;
      const urls = [];
      if (body && Array.isArray(body.url)) urls.push(...body.url);
      else if (body && typeof body.url === 'string') urls.push(body.url);
      if (body && body.data && Array.isArray(body.data.url)) urls.push(...body.data.url);
      else if (body && body.data && typeof body.data.url === 'string') urls.push(body.data.url);
      const first = urls.find((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
      if (!first) return null;
      return {
        url: first,
        quality: /\.flac(?:\?|$)/i.test(first) ? 'flac' : quality || '320',
      };
    }

    function buildQqHeaders(extra = {}) {
      const headers = {
        'User-Agent': QQ_UA,
        Referer: 'https://y.qq.com/',
        Origin: 'https://y.qq.com',
        ...extra,
      };
      if (auth && (auth.rawCookie || (auth.uin && auth.qqmusicKey))) {
        headers.Cookie =
          auth.rawCookie || `uin=${auth.uin}; qqmusic_key=${auth.qqmusicKey}; qm_keyst=${auth.qqmusicKey}`;
      }
      return headers;
    }

    async function musicuPost(bodyObj) {
      const comm = {
        ct: 19,
        cv: 1859,
        uin: auth && auth.uin ? String(auth.uin) : '0',
        ...(auth && auth.qqmusicKey ? { authst: auth.qqmusicKey } : {}),
      };
      const res = await ctx.http.request({
        method: 'POST',
        url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
        headers: buildQqHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ comm, ...bodyObj }),
        connectTimeoutMs: 7000,
        readTimeoutMs: 12000,
      });
      try {
        return res && res.body ? JSON.parse(res.body) : null;
      } catch {
        return null;
      }
    }

    function albumMidToCover(albumMid) {
      const m = String(albumMid || '').trim();
      return m ? `https://y.qq.com/music/photo_new/T002R300x300M000${m}.jpg` : '';
    }

    function normalizeQqSong(raw) {
      if (!raw) return null;
      const mid = String(raw.mid || raw.songmid || '').trim();
      const title = String(raw.title || raw.name || raw.songname || '').trim();
      if (!mid || !title) return null;
      const singers = Array.isArray(raw.singer)
        ? raw.singer.map((s) => String((s && (s.name || s.title)) || '').trim()).filter(Boolean)
        : [];
      const albumMid = String((raw.album && raw.album.mid) || raw.albummid || '').trim();
      const albumName = String((raw.album && (raw.album.name || raw.album.title)) || raw.albumname || '').trim();
      const mediaMid = String((raw.file && raw.file.media_mid) || raw.strMediaMid || mid).trim();
      return {
        qqMid: mid,
        mediaMid,
        title,
        artist: singers.join(' / ') || '未知歌手',
        album: albumName,
        coverUrl: albumMidToCover(albumMid),
        duration: Math.max(0, Math.round(Number(raw.interval || 0))),
      };
    }

    async function hydrateChartCovers() {
      try {
        const reqBody = {};
        for (const c of chartCards) {
          reqBody[`top_${c.topId}`] = {
            module: 'musicToplist.ToplistInfoServer',
            method: 'GetDetail',
            param: { topId: c.topId, offset: 0, num: 1, period: '' },
          };
        }
        const json = await musicuPost(reqBody);
        if (!json) return;
        chartCards = chartCards.map((c) => {
          const info = json[`top_${c.topId}`] && json[`top_${c.topId}`].data && json[`top_${c.topId}`].data.data;
          const cover = info && (info.frontPicUrl || info.mbFrontLogoUrl || info.headPicUrl);
          return cover
            ? {
                ...c,
                coverUrl: String(cover).replace(/^http:\/\//i, 'https://'),
                sub: String((info && info.updateTime) || c.sub),
              }
            : c;
        });
        ctx.ui.refreshPanel();
      } catch {
        // non-fatal
      }
    }

    async function openQqTopChart(topId, fallbackName) {
      const card = chartCards.find((c) => c.topId === Number(topId));
      selectedPlaylist = {
        id: `top_${topId}`,
        name: fallbackName || (card && card.name) || 'QQ 音乐榜单',
        coverUrl: (card && card.coverUrl) || '',
        tracks: [],
        loading: true,
      };
      activeTab = 'browse';
      ctx.ui.refreshPanel();
      try {
        const json = await musicuPost({
          detail: {
            module: 'musicToplist.ToplistInfoServer',
            method: 'GetDetail',
            param: { topId: Number(topId), offset: 0, num: 80, period: '' },
          },
        });
        const data = json && json.detail && json.detail.data;
        const list = (data && Array.isArray(data.songInfoList) && data.songInfoList) || [];
        const tracks = list.map(normalizeQqSong).filter(Boolean);
        if (selectedPlaylist && selectedPlaylist.id === `top_${topId}`) {
          selectedPlaylist = {
            ...selectedPlaylist,
            name: (data && data.data && data.data.title) || selectedPlaylist.name,
            tracks,
            loading: false,
          };
        }
      } catch {
        ctx.ui.toast('加载 QQ 音乐榜单失败，请稍后重试');
        if (selectedPlaylist && selectedPlaylist.id === `top_${topId}`) {
          selectedPlaylist = { ...selectedPlaylist, loading: false };
        }
      } finally {
        ctx.ui.refreshPanel();
      }
    }

    async function fetchQqPlaylistById(disstid) {
      const url = `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&disstid=${encodeURIComponent(disstid)}&format=json&inCharset=utf8&outCharset=utf-8`;
      const res = await ctx.http.request({
        method: 'GET',
        url,
        headers: buildQqHeaders(),
        connectTimeoutMs: 7000,
        readTimeoutMs: 12000,
      });
      const json = res && res.body ? JSON.parse(res.body) : null;
      const cd = json && Array.isArray(json.cdlist) ? json.cdlist[0] : null;
      if (!cd) throw new Error('无法读取该 QQ 音乐歌单，请确认链接正确且歌单公开');
      const tracks = (Array.isArray(cd.songlist) ? cd.songlist : []).map(normalizeQqSong).filter(Boolean);
      return {
        id: String(cd.disstid || disstid),
        name: String(cd.dissname || 'QQ 音乐歌单'),
        coverUrl: String(cd.logo || '').replace(/^http:\/\//i, 'https://'),
        tracks,
      };
    }

    async function openQqPlaylist(disstid, fallbackName) {
      selectedPlaylist = {
        id: String(disstid),
        name: fallbackName || 'QQ 音乐歌单',
        coverUrl: '',
        tracks: [],
        loading: true,
      };
      activeTab = 'browse';
      ctx.ui.refreshPanel();
      try {
        const res = await fetchQqPlaylistById(disstid);
        if (selectedPlaylist && selectedPlaylist.id === String(disstid)) {
          selectedPlaylist = { ...res, loading: false };
        }
        // Save to recent pinned QQ playlists for instant re-open
        const nextSaved = [
          { id: res.id, name: res.name, coverUrl: res.coverUrl, trackCount: res.tracks.length },
          ...savedPlaylists.filter((p) => p.id !== res.id),
        ].slice(0, 12);
        savedPlaylists = nextSaved;
        await ctx.storage.set(STORAGE_SAVED_KEY, nextSaved);
      } catch (e) {
        ctx.ui.toast(`加载歌单失败：${(e && e.message) || '请检查网络'}`);
        if (selectedPlaylist && selectedPlaylist.id === String(disstid)) {
          selectedPlaylist = { ...selectedPlaylist, loading: false };
        }
      } finally {
        ctx.ui.refreshPanel();
      }
    }

    async function loadUserQqPlaylists(targetUinOverride) {
      const targetUin = String(targetUinOverride || (auth && auth.uin) || '').replace(/\D/g, '');
      if (!targetUin) return false;
      loadingUserPlaylists = true;
      ctx.ui.refreshPanel();
      try {
        const res = await ctx.http.request({
          method: 'GET',
          url: `https://c.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?cid=205360838&ct=20&userid=${encodeURIComponent(targetUin)}&reqfrom=1&reqtype=0&format=json`,
          headers: buildQqHeaders(),
          connectTimeoutMs: 7000,
          readTimeoutMs: 12000,
        });
        const json = res && res.body ? JSON.parse(res.body) : null;
        const data = json && json.data;
        const creatorNick = String((data && data.creator && data.creator.nick) || auth.nickname || `QQ ${targetUin}`);
        const created = (data && data.mydiss && Array.isArray(data.mydiss.list) && data.mydiss.list) || [];
        const mymusic = (data && Array.isArray(data.mymusic) && data.mymusic) || [];
        const mapped = [];
        for (const m of mymusic) {
          if (m && m.id && Number(m.num0 || 0) > 0) {
            mapped.push({
              id: String(m.id),
              name: String(m.title || '我喜欢'),
              coverUrl: String(m.laypic || m.picurl || '').replace(/^http:\/\//i, 'https://'),
              trackCount: Number(m.num0 || 0),
              badge: '红心',
            });
          }
        }
        for (const d of created) {
          if (d && d.dissid) {
            mapped.push({
              id: String(d.dissid),
              name: String(d.title || '自建歌单'),
              coverUrl: String(d.picurl || '').replace(/^http:\/\//i, 'https://'),
              trackCount: Number(String(d.subtitle || '').replace(/\D/g, '') || 0),
              badge: '自建',
            });
          }
        }
        userPlaylists = mapped;
        if (auth.uin && creatorNick) {
          auth = { ...auth, nickname: creatorNick };
          await ctx.storage.set(STORAGE_AUTH_KEY, auth);
        }
        return mapped.length > 0;
      } catch {
        return false;
      } finally {
        loadingUserPlaylists = false;
        ctx.ui.refreshPanel();
      }
    }

    async function resolveQqTrackUrl(qqMid, mediaMid, quality) {
      const mMid = mediaMid || qqMid;
      const tiers = [];
      if (auth && auth.qqmusicKey && (quality === 'high' || quality === 'flac' || prefs.level === 'flac')) {
        tiers.push({ filename: `F000${mMid}.flac`, q: 'flac' });
      }
      if (auth && auth.qqmusicKey && (quality === '320' || prefs.level === '320' || prefs.level === 'flac')) {
        tiers.push({ filename: `M800${mMid}.mp3`, q: '320' });
      }
      tiers.push({ filename: `M500${mMid}.mp3`, q: '128' });

      for (const tier of tiers) {
        try {
          const json = await musicuPost({
            req_0: {
              module: 'vkey.GetVkeyServer',
              method: 'CgiGetVkey',
              param: {
                guid: '7823415620',
                songmid: [qqMid],
                songtype: [0],
                filename: [tier.filename],
                uin: auth && auth.uin ? String(auth.uin) : '0',
                loginflag: 1,
                platform: '20',
              },
            },
          });
          const data = json && json.req_0 && json.req_0.data;
          const info = data && Array.isArray(data.midurlinfo) ? data.midurlinfo[0] : null;
          const purl = String((info && info.purl) || '').trim();
          const sip = (data && Array.isArray(data.sip) && data.sip.find((s) => /^https?:\/\//i.test(s))) || 'https://ws.stream.qqmusic.qq.com/';
          if (purl) {
            const fullUrl = `${sip.replace(/^http:\/\//i, 'https://')}${purl}`;
            return {
              url: fullUrl,
              quality: tier.q,
              sourceTag: auth && auth.qqmusicKey ? 'QQ音乐账号源' : 'QQ音乐直连',
            };
          }
        } catch {
          // try lower tier
        }
      }
      return null;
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
      return bestScore >= 0.62 ? best : null;
    }

    async function playQqTrackList(tracks, startIndex) {
      if (!tracks || !tracks.length) return;
      if (!ctx.player || typeof ctx.player.playTracks !== 'function') {
        ctx.ui.toast('当前版本不支持插件直播，请升级弥音客户端');
        return;
      }
      const safeIdx = Math.max(0, Math.min(tracks.length - 1, Number(startIndex) || 0));
      const target = tracks[safeIdx];
      let firstUrl = '';
      try {
        const direct = await resolveQqTrackUrl(target.qqMid, target.mediaMid, prefs.level);
        if (direct && direct.url) firstUrl = direct.url;
      } catch {
        // fallback to audio.resolver / KuGou bridge
      }
      const queueSongs = tracks.map((t, idx) => ({
        id: `qqm_${t.qqMid}`,
        hash: '',
        title: t.title,
        artist: t.artist,
        album: t.album,
        coverUrl: t.coverUrl,
        duration: t.duration,
        ...(idx === safeIdx && firstUrl ? { resolvedUrl: firstUrl } : {}),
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
        const json = await musicuPost({
          req: {
            module: 'music.search.SearchCgiService',
            method: 'DoSearchForQQMusicDesktop',
            param: { query: kw, page_num: 1, num_per_page: 30, search_type: 0 },
          },
        });
        const list = (json && json.req && json.req.data && json.req.data.body && json.req.data.body.song && json.req.data.body.song.list) || [];
        searchResults = list.map(normalizeQqSong).filter(Boolean);
      } catch {
        searchResults = [];
        ctx.ui.toast('搜索 QQ 音乐失败，请稍后重试');
      } finally {
        searching = false;
        ctx.ui.refreshPanel();
      }
    }

    async function handleQqLinkSubmit(rawValue) {
      const initial = String(rawValue || '').trim();
      if (!initial) {
        ctx.ui.toast('请粘贴 QQ 音乐歌单分享链接或纯数字歌单 ID');
        return;
      }
      parsingLink = true;
      ctx.ui.refreshPanel();
      try {
        let text = initial;
        const shortUrl = /https?:\/\/(?:c6?\.y\.qq\.com|i\.y\.qq\.com|y\.qq\.com)\/[^\s"'<>]+/i.exec(initial);
        if (shortUrl && !/playlist\/\d+|id=\d+|disstid=\d+/i.test(shortUrl[0])) {
          try {
            const r = await ctx.http.request({
              method: 'GET',
              url: shortUrl[0],
              headers: buildQqHeaders(),
              connectTimeoutMs: 6000,
              readTimeoutMs: 8000,
            });
            text = `${initial} ${(r && r.finalUrl) || ''} ${(r && r.headers && (r.headers.location || r.headers.Location)) || ''} ${String((r && r.body) || '').slice(0, 2000)}`;
          } catch {
            // keep initial
          }
        }

        const plMatch =
          /(?:playlist\/|disstid=|[?&]id=)(\d{6,})/i.exec(text) ||
          /^\s*(\d{8,})\s*$/.exec(text);
        if (plMatch && plMatch[1]) {
          linkInput = '';
          await openQqPlaylist(plMatch[1], 'QQ 音乐分享歌单');
          return;
        }
        ctx.ui.toast('未识别到 QQ 音乐歌单 ID，请在 QQ 音乐点「分享 → 复制链接」后粘贴');
      } finally {
        parsingLink = false;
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
      const name = selectedPlaylist.name || 'QQ 音乐歌单';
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

    async function searchQqCandidates(song) {
      const primaryArtist = String(song.artist || '').split(/[/、&,，]+/)[0] || '';
      const kw = `${song.title} ${primaryArtist}`.trim();
      if (!kw) return [];
      const json = await musicuPost({
        req: {
          module: 'music.search.SearchCgiService',
          method: 'DoSearchForQQMusicDesktop',
          param: { query: kw, page_num: 1, num_per_page: 6, search_type: 0 },
        },
      });
      const list = (json && json.req && json.req.data && json.req.data.body && json.req.data.body.song && json.req.data.body.song.list) || [];
      const targetT = normalizeCmp(song.title);
      const targetA = normalizeCmp(primaryArtist);
      const out = [];
      for (const raw of list) {
        const norm = normalizeQqSong(raw);
        if (!norm) continue;
        const ct = normalizeCmp(norm.title);
        const ca = normalizeCmp(norm.artist);
        let score = 0;
        if (ct === targetT) score += 0.55;
        else if (ct.includes(targetT) || targetT.includes(ct)) score += 0.38;
        else continue;
        if (targetA && (ca.includes(targetA) || targetA.includes(ca))) score += 0.35;
        else if (targetA) continue;
        if (song.duration > 0 && norm.duration > 0 && Math.abs(song.duration - norm.duration) <= 10) score += 0.1;
        out.push({
          id: `external:qqmusic:${norm.qqMid}`,
          channel: 'external',
          channelLabel: auth.qqmusicKey ? 'QQ音乐登录源' : 'QQ音乐直连',
          provider: 'custom',
          sourcePlatform: 'qqmusic',
          externalId: `${norm.qqMid}::${norm.mediaMid}`,
          title: norm.title,
          artist: norm.artist,
          album: norm.album,
          duration: norm.duration,
          quality: prefs.level === 'flac' ? 'flac' : '320',
          score: Math.min(1, Number(score.toFixed(3))),
        });
      }
      return out.sort((a, b) => b.score - a.score).slice(0, 3);
    }

    ctx.registerAudioResolver({
      id: 'melune-qq-music',
      label: 'QQ 音乐扩展源',
      async searchCandidates(song) {
        if (!prefs.enableAsAudioSource) return [];
        const rawId = String((song && song.id) || '');
        if (rawId.startsWith('qqm_')) {
          const mid = rawId.slice(4);
          return [
            {
              id: `external:qqmusic:${mid}`,
              channel: 'external',
              channelLabel: auth.qqmusicKey ? 'QQ音乐登录源' : 'QQ音乐直连',
              provider: 'custom',
              sourcePlatform: 'qqmusic',
              externalId: `${mid}::${mid}`,
              title: song.title || '',
              artist: song.artist || '',
              album: song.album || '',
              duration: song.duration || 0,
              quality: prefs.level === 'flac' ? 'flac' : '320',
              score: 1,
            },
          ];
        }
        return searchQqCandidates(song).catch(() => []);
      },
      async resolveCandidate(cand, quality) {
        if (!cand || cand.sourcePlatform !== 'qqmusic' || !cand.externalId) return null;
        const [qqMid, mediaMid] = String(cand.externalId).split('::');
        return resolveQqTrackUrl(qqMid, mediaMid || qqMid, quality);
      },
      async resolveFallback(song, quality) {
        const rawId = String((song && song.id) || '');
        if (rawId.startsWith('qqm_')) {
          const mid = rawId.slice(4);
          const direct = await resolveQqTrackUrl(mid, mid, quality).catch(() => null);
          if (direct && direct.url) return direct;
          // Seamless KuGou bridge when user plays a VIP QQ track without QQ login
          const bridged = await matchToKugouSong(song).catch(() => null);
          const bridgedStream = await resolveKugouUrlViaHost(bridged, quality);
          if (bridgedStream && bridgedStream.url) {
            return { ...bridgedStream, sourceTag: 'QQ歌单 · 弥音桥接' };
          }
          return null;
        }
        if (!prefs.enableAsAudioSource) return null;
        const cands = await searchQqCandidates(song).catch(() => []);
        for (const c of cands.slice(0, 2)) {
          const [qqMid, mediaMid] = String(c.externalId).split('::');
          const resolved = await resolveQqTrackUrl(qqMid, mediaMid || qqMid, quality);
          if (resolved && resolved.url) return resolved;
        }
        return null;
      },
    });

    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: 'melune-qq-music',
        label: 'QQ音乐',
        badge: 'QQ',
        async search(query, page = 1, pageSize = 30) {
          const kw = String(query || '').trim();
          if (!kw) return { songs: [], total: 0 };
          const json = await musicuPost({
            req: {
              module: 'music.search.SearchCgiService',
              method: 'DoSearchForQQMusicDesktop',
              param: {
                query: kw,
                page_num: Math.max(1, Number(page) || 1),
                num_per_page: Math.max(1, Math.min(50, Number(pageSize) || 30)),
                search_type: 0,
              },
            },
          });
          const rawList = (json && json.req && json.req.data && json.req.data.body && json.req.data.body.song && json.req.data.body.song.list) || [];
          const total = Number((json && json.req && json.req.data && json.req.data.meta && json.req.data.meta.sum) || rawList.length) || 0;
          const songs = rawList
            .map(normalizeQqSong)
            .filter(Boolean)
            .map((t) => ({
              id: `qqm_${t.qqMid}`,
              hash: '',
              title: t.title,
              artist: t.artist,
              album: t.album || '',
              coverUrl: t.coverUrl || '',
              duration: t.duration || 0,
              sourcePluginId: 'melune-qq-music',
              sourceTag: 'QQ音乐',
            }));
          return { songs, total };
        },
      });
    }

    void hydrateChartCovers();
    if (auth && auth.uin) void loadUserQqPlaylists(auth.uin);

    ctx.registerPanel({
      getBadge() {
        if (importing.active) return { text: `导入 ${importing.done}/${importing.total}`, tone: 'accent' };
        if (auth && auth.qqmusicKey) return { text: auth.nickname || '已登录', tone: 'success' };
        return { text: '免登录可用', tone: 'muted' };
      },

      render() {
        const loggedIn = Boolean(auth && auth.uin && auth.qqmusicKey);

        const sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'qqmTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'browse', label: '发现与歌单' },
                  { id: 'search', label: '搜索' },
                  { id: 'connect', label: loggedIn ? '账号' : '扫码/链接' },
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
                    ? '正在读取 QQ 音乐曲目…'
                    : `共 ${selectedPlaylist.tracks.length} 首 · 点单曲即刻试听`,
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
                  buttons: [{ id: 'qqImportCur', label: '一键导入至弥音酷狗歌单', action: 'importSelected', variant: 'primary' }],
                },
                {
                  type: 'track-list',
                  emptyText: selectedPlaylist.loading ? '正在拉取歌单曲目…' : '暂无可显示曲目',
                  items: selectedPlaylist.tracks.slice(0, 150).map((t, idx) => ({
                    id: t.qqMid,
                    title: t.title,
                    artist: [t.artist, t.album].filter(Boolean).join(' · '),
                    coverUrl: t.coverUrl,
                    badge: `${Math.floor(t.duration / 60)}:${String(t.duration % 60).padStart(2, '0')}`,
                    badgeTone: 'muted',
                    action: 'playPlaylistAt',
                    payload: { index: idx },
                  })),
                },
              ],
            });
          } else {
            if (userPlaylists.length) {
              sections.push({
                blocks: [
                  {
                    type: 'compact-header',
                    title: `${auth.nickname || '我的'} QQ 歌单`,
                    subtitle: `共 ${userPlaylists.length} 个歌单`,
                    primaryAction: { label: '刷新', action: 'refreshUserPlaylists', loading: loadingUserPlaylists },
                  },
                  {
                    type: 'media-grid',
                    columns: 3,
                    items: userPlaylists.slice(0, 12).map((pl) => ({
                      id: pl.id,
                      title: pl.name,
                      subtitle: pl.trackCount ? `${pl.trackCount} 首` : 'QQ 歌单',
                      badge: pl.badge,
                      coverUrl: pl.coverUrl,
                      placeholderColor: '#10b981',
                      action: 'openPlaylist',
                      payload: { id: pl.id, name: pl.name },
                    })),
                  },
                ],
              });
            }

            if (savedPlaylists.length) {
              sections.push({
                blocks: [
                  { type: 'compact-header', title: '最近打开的 QQ 歌单', subtitle: '支持直接展开收听或导入弥音' },
                  {
                    type: 'media-grid',
                    columns: 3,
                    items: savedPlaylists.slice(0, 6).map((pl) => ({
                      id: pl.id,
                      title: pl.name,
                      subtitle: `${pl.trackCount} 首`,
                      coverUrl: pl.coverUrl,
                      placeholderColor: '#10b981',
                      action: 'openPlaylist',
                      payload: { id: pl.id, name: pl.name },
                    })),
                  },
                ],
              });
            }

            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: 'QQ 音乐官方排行榜',
                  subtitle: '纯本地直连 musicu.fcg · 免登录即刻探索',
                  secondaryAction: { label: '粘贴歌单链接', action: 'switchTab', payload: { value: 'connect' } },
                },
                {
                  type: 'media-grid',
                  columns: 3,
                  items: chartCards.map((c) => ({
                    id: String(c.topId),
                    title: c.name,
                    subtitle: c.sub,
                    coverUrl: c.coverUrl,
                    placeholderColor: c.color,
                    action: 'openTopChart',
                    payload: { topId: c.topId, name: c.name },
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
                id: 'qqSearch',
                placeholder: '搜索 QQ 音乐歌曲、歌手或专辑…',
                value: searchQuery,
                action: 'search',
                clearAction: 'clearSearch',
                submitLabel: searching ? '搜索中' : '搜索',
              },
              {
                type: 'filter-chips',
                items: HOT_KEYWORDS.map((kw) => ({
                  id: `qqkw-${kw}`,
                  label: kw,
                  active: searchQuery === kw,
                  action: 'search',
                  payload: { value: kw },
                })),
              },
              {
                type: 'track-list',
                title: searchResults.length ? `搜索结果（${searchResults.length}）` : undefined,
                emptyText: searching ? '正在搜索 QQ 音乐曲库…' : searchQuery ? '未找到匹配曲目' : '输入关键词或点选热词开始搜歌',
                items: searchResults.map((t, idx) => ({
                  id: t.qqMid,
                  title: t.title,
                  artist: [t.artist, t.album].filter(Boolean).join(' · '),
                  coverUrl: t.coverUrl,
                  badge: `${Math.floor(t.duration / 60)}:${String(t.duration % 60).padStart(2, '0')}`,
                  badgeTone: 'muted',
                  action: 'playSearchAt',
                  payload: { index: idx },
                })),
              },
            ],
          });
        } else if (activeTab === 'connect') {
          if (loggedIn) {
            sections.push({
              blocks: [
                {
                  type: 'hero-banner',
                  title: auth.nickname || `QQ ${auth.uin}`,
                  subtitle: `UIN ${auth.uin} · 已绑定 QQ 音乐 Cookie，支持拉取个人歌单与高音质 vkey 播流`,
                  badge: '已登录',
                  tone: 'emerald',
                  primaryAction: { label: '刷新个人歌单', action: 'refreshUserPlaylists' },
                  secondaryAction: { label: '退出登录', action: 'logout' },
                },
              ],
            });
          } else {
            sections.push({
              blocks: [
                {
                  type: 'hero-banner',
                  title: 'QQ 音乐扫码登录 · 解锁个人歌单与绿钻音质',
                  subtitle: '支持纯端侧微信扫码（推荐）与手机 QQ 扫码登录；不登录也可在下方直接读取任意分享歌单。',
                  badge: '双通道扫码',
                  tone: 'emerald',
                },
                ...(qrState.imageUrl
                  ? [
                      {
                        type: 'qr-card',
                        id: 'qqQrLoginCard',
                        value: '',
                        imageUrl: qrState.imageUrl,
                        title: qrState.channel === 'wx' ? '微信扫码登录 QQ 音乐' : '手机 QQ 扫码登录 QQ 音乐',
                        statusText: qrState.statusText,
                        subtitle:
                          qrState.channel === 'wx'
                            ? '打开微信扫一扫完成授权，自动同步个人歌单与直连音源。'
                            : '打开手机 QQ 扫一扫确认授权，自动换取 QQ 音乐凭证。',
                        actionLabel: '刷新二维码',
                        action: qrState.channel === 'wx' ? 'startWxQr' : 'startQqQr',
                      },
                    ]
                  : qrState.statusText
                    ? [{ type: 'notice', text: qrState.statusText, tone: qrState.status === 'error' ? 'warning' : 'info' }]
                    : []),
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'qqStartWxQr', label: '微信扫码登录（推荐）', action: 'startWxQr', variant: 'primary' },
                    { id: 'qqStartQqQr', label: 'QQ 扫码登录', action: 'startQqQr', variant: 'secondary' },
                  ],
                },
              ],
            });
          }

          sections.push({
            blocks: [
              {
                type: 'text-input',
                id: 'qqLinkInput',
                label: '免登录直读：粘贴 QQ 音乐歌单链接或 ID',
                placeholder: 'https://y.qq.com/n/ryqq/playlist/... 或纯数字 ID',
                value: linkInput,
                action: 'openLink',
                submitLabel: parsingLink ? '解析中…' : '立即读取',
                clearable: true,
              },
              {
                type: 'collapsible',
                id: 'qqCookieFold',
                title: loggedIn ? '更新 QQ 音乐 Cookie 凭证' : '备选：粘贴浏览器 Cookie 登录',
                badge: 'uin + qqmusic_key',
                blocks: [
                  {
                    type: 'text-input',
                    id: 'qqCookieInput',
                    label: '粘贴 y.qq.com 完整 Cookie',
                    placeholder: '浏览器登录 y.qq.com → F12 → Cookies → 复制含 uin 与 qqmusic_key 的 Cookie',
                    value: cookieInput,
                    action: 'loginWithCookie',
                    submitLabel: '保存并同步',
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
                id: 'qqEnableSource',
                label: '作为弥音解灰 / 换源音源通道',
                sub: '开启后，酷狗灰歌或换源面板可自动调用 QQ 音乐曲库匹配与播流',
                value: Boolean(prefs.enableAsAudioSource),
                action: 'toggleAudioSource',
              },
              {
                type: 'filter-chips',
                title: '首选 QQ 音乐播流音质',
                items: [
                  { id: 'qq-std', label: '标准 128K', active: prefs.level === 'standard', action: 'setLevel', payload: { level: 'standard' } },
                  { id: 'qq-hq', label: '高品 320K', active: prefs.level === '320', action: 'setLevel', payload: { level: '320' } },
                  { id: 'qq-sq', label: '无损 FLAC', active: prefs.level === 'flac', action: 'setLevel', payload: { level: 'flac' } },
                ],
              },
            ],
          });
        }

        return { displayMode: 'page', sections };
      },

      async onAction(action, payload) {
        if (action === 'switchTab' && payload && payload.value) {
          activeTab = String(payload.value);
          if (activeTab !== 'connect') stopQrPolling();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'startWxQr') {
          await startWxQrLogin();
          return;
        }
        if (action === 'startQqQr') {
          await startQqQrLogin();
          return;
        }
        if (action === 'openTopChart' && payload && payload.topId) {
          await openQqTopChart(Number(payload.topId), String(payload.name || ''));
          return;
        }
        if (action === 'openPlaylist' && payload && payload.id) {
          await openQqPlaylist(String(payload.id), String(payload.name || ''));
          return;
        }
        if (action === 'closePlaylist') {
          selectedPlaylist = null;
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playPlaylistAt' && payload && selectedPlaylist) {
          await playQqTrackList(selectedPlaylist.tracks, Number(payload.index || 0));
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
          await playQqTrackList(searchResults, Number(payload.index || 0));
          return;
        }
        if (action === 'openLink') {
          await handleQqLinkSubmit(payload && payload.value);
          return;
        }
        if (action === 'refreshUserPlaylists') {
          const ok = await loadUserQqPlaylists();
          if (!ok) ctx.ui.toast('未拉取到个人歌单，请检查 Cookie 是否有效');
          return;
        }
        if (action === 'loginWithCookie') {
          const raw = String((payload && payload.value) || '').trim();
          const uinMatch = /(?:^|[;\s])(?:p_)?uin=o?(\d{5,})/i.exec(raw);
          const keyMatch = /(?:^|[;\s])(?:qqmusic_key|qm_keyst)=([^;\s]+)/i.exec(raw);
          if (!uinMatch || !keyMatch) {
            ctx.ui.toast('未检测到有效的 uin 与 qqmusic_key/qm_keyst，请粘贴完整浏览器 Cookie');
            return;
          }
          cookieInput = '';
          auth = {
            uin: uinMatch[1],
            qqmusicKey: keyMatch[1],
            rawCookie: raw,
            nickname: `QQ ${uinMatch[1]}`,
          };
          await ctx.storage.set(STORAGE_AUTH_KEY, auth);
          ctx.ui.haptic('success');
          ctx.ui.toast('QQ 音乐 Cookie 已保存，正在同步个人歌单…');
          activeTab = 'browse';
          await loadUserQqPlaylists(auth.uin);
          return;
        }
        if (action === 'logout') {
          stopQrPolling();
          auth = { uin: '', qqmusicKey: '', rawCookie: '', nickname: '' };
          userPlaylists = [];
          qrState = { channel: 'wx', imageUrl: '', status: 'idle', statusText: '' };
          await ctx.storage.set(STORAGE_AUTH_KEY, auth);
          ctx.ui.toast('已退出 QQ 音乐登录');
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
  teardown() {
    // Cleanup handled via generation token inside closure
  },
});
