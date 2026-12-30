// melune-media-server v1.1.0 (melune-ext/v1, MELUNE v3 & v2.9)
// Official Hi-Fi Personal Music Library Extension for MELUNE:
// - OpenSubsonic / Navidrome (salted MD5 token auth, albums, playlists, artists, search3, raw lossless stream)
// - Jellyfin / Emby (API Key or Username/Password auth, albums, playlists, artists, search, static lossless stream)
// - WebDAV / Alist (PROPFIND XML directory browser, cover.jpg detection, filename parser, Basic Auth stream)
// - Registers MELUNE Global Search Provider & Audio Resolver (survives app restarts via deterministic msrv: IDs)
// Strict ES2019 (zero optional chaining / nullish coalescing) for Android 6-10 WebView compatibility.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var STORAGE_SERVERS_KEY = 'msrv.servers.v1';
    var STORAGE_PREFS_KEY = 'msrv.prefs.v1';
    var STORAGE_ACTIVE_KEY = 'msrv.active.v1';
    var AUDIO_EXT_RE = /\.(flac|alac|wav|aiff|aif|m4a|mp3|aac|ogg|oga|opus|wma)$/i;
    var LOSSLESS_EXT_RE = /\.(flac|alac|wav|aiff|aif)$/i;
    var COVER_FILE_RE = /^(cover|folder|front|album|artwork)\.(jpg|jpeg|png|webp)$/i;

    // ---- Pure-JS RFC 1321 MD5 (fallback when ctx.crypto.md5Hex is unavailable) ----
    function pureMd5Hex(input) {
      var str = unescape(encodeURIComponent(String(input || '')));
      var x = [];
      var len = str.length;
      for (var i = 0; i < len; i += 1) {
        x[i >> 2] |= (str.charCodeAt(i) & 0xff) << ((i % 4) * 8);
      }
      x[len >> 2] |= 0x80 << ((len % 4) * 8);
      var bitLen = len * 8;
      var wordCount = (((len + 8) >> 6) + 1) * 16;
      x[wordCount - 2] = bitLen & 0xffffffff;
      x[wordCount - 1] = Math.floor(bitLen / 4294967296);

      function add(a, b) {
        var lsw = (a & 0xffff) + (b & 0xffff);
        var msw = (a >> 16) + (b >> 16) + (lsw >> 16);
        return (msw << 16) | (lsw & 0xffff);
      }
      function rol(num, cnt) {
        return (num << cnt) | (num >>> (32 - cnt));
      }
      function cmn(q, a, b, xk, s, t) {
        return add(rol(add(add(a, q), add(xk || 0, t)), s), b);
      }
      function ff(a, b, c, d, xk, s, t) {
        return cmn((b & c) | (~b & d), a, b, xk, s, t);
      }
      function gg(a, b, c, d, xk, s, t) {
        return cmn((b & d) | (c & ~d), a, b, xk, s, t);
      }
      function hh(a, b, c, d, xk, s, t) {
        return cmn(b ^ c ^ d, a, b, xk, s, t);
      }
      function ii(a, b, c, d, xk, s, t) {
        return cmn(c ^ (b | ~d), a, b, xk, s, t);
      }

      var a = 1732584193;
      var b = -271733879;
      var c = -1732584194;
      var d = 271733878;

      for (var k = 0; k < wordCount; k += 16) {
        var oa = a;
        var ob = b;
        var oc = c;
        var od = d;
        a = ff(a, b, c, d, x[k + 0], 7, -680876936);
        d = ff(d, a, b, c, x[k + 1], 12, -389564586);
        c = ff(c, d, a, b, x[k + 2], 17, 606105819);
        b = ff(b, c, d, a, x[k + 3], 22, -1044525330);
        a = ff(a, b, c, d, x[k + 4], 7, -176418897);
        d = ff(d, a, b, c, x[k + 5], 12, 1200080426);
        c = ff(c, d, a, b, x[k + 6], 17, -1473231341);
        b = ff(b, c, d, a, x[k + 7], 22, -45705983);
        a = ff(a, b, c, d, x[k + 8], 7, 1770035416);
        d = ff(d, a, b, c, x[k + 9], 12, -1958414417);
        c = ff(c, d, a, b, x[k + 10], 17, -42063);
        b = ff(b, c, d, a, x[k + 11], 22, -1990404162);
        a = ff(a, b, c, d, x[k + 12], 7, 1804603682);
        d = ff(d, a, b, c, x[k + 13], 12, -40341101);
        c = ff(c, d, a, b, x[k + 14], 17, -1502002290);
        b = ff(b, c, d, a, x[k + 15], 22, 1236535329);

        a = gg(a, b, c, d, x[k + 1], 5, -165796510);
        d = gg(d, a, b, c, x[k + 6], 9, -1069501632);
        c = gg(c, d, a, b, x[k + 11], 14, 643717713);
        b = gg(b, c, d, a, x[k + 0], 20, -373897302);
        a = gg(a, b, c, d, x[k + 5], 5, -701558691);
        d = gg(d, a, b, c, x[k + 10], 9, 38016083);
        c = gg(c, d, a, b, x[k + 15], 14, -660478335);
        b = gg(b, c, d, a, x[k + 4], 20, -405537848);
        a = gg(a, b, c, d, x[k + 9], 5, 568446438);
        d = gg(d, a, b, c, x[k + 14], 9, -1019803690);
        c = gg(c, d, a, b, x[k + 3], 14, -187363961);
        b = gg(b, c, d, a, x[k + 8], 20, 1163531501);
        a = gg(a, b, c, d, x[k + 13], 5, -1444681467);
        d = gg(d, a, b, c, x[k + 2], 9, -51403784);
        c = gg(c, d, a, b, x[k + 7], 14, 1735328473);
        b = gg(b, c, d, a, x[k + 12], 20, -1926607734);

        a = hh(a, b, c, d, x[k + 5], 4, -378558);
        d = hh(d, a, b, c, x[k + 8], 11, -2022574463);
        c = hh(c, d, a, b, x[k + 11], 16, 1839030562);
        b = hh(b, c, d, a, x[k + 14], 23, -35309556);
        a = hh(a, b, c, d, x[k + 1], 4, -1530992060);
        d = hh(d, a, b, c, x[k + 4], 11, 1272893353);
        c = hh(c, d, a, b, x[k + 7], 16, -155497632);
        b = hh(b, c, d, a, x[k + 10], 23, -1094730640);
        a = hh(a, b, c, d, x[k + 13], 4, 681279174);
        d = hh(d, a, b, c, x[k + 0], 11, -358537222);
        c = hh(c, d, a, b, x[k + 3], 16, -722521979);
        b = hh(b, c, d, a, x[k + 6], 23, 76029189);
        a = hh(a, b, c, d, x[k + 9], 4, -640364487);
        d = hh(d, a, b, c, x[k + 12], 11, -421815835);
        c = hh(c, d, a, b, x[k + 15], 16, 530742520);
        b = hh(b, c, d, a, x[k + 2], 23, -995338651);

        a = ii(a, b, c, d, x[k + 0], 6, -198630844);
        d = ii(d, a, b, c, x[k + 7], 10, 1126891415);
        c = ii(c, d, a, b, x[k + 14], 15, -1416354905);
        b = ii(b, c, d, a, x[k + 5], 21, -57434055);
        a = ii(a, b, c, d, x[k + 12], 6, 1700485571);
        d = ii(d, a, b, c, x[k + 3], 10, -1894986606);
        c = ii(c, d, a, b, x[k + 10], 15, -1051523);
        b = ii(b, c, d, a, x[k + 1], 21, -2054922799);
        a = ii(a, b, c, d, x[k + 8], 6, 1873313359);
        d = ii(d, a, b, c, x[k + 15], 10, -30611744);
        c = ii(c, d, a, b, x[k + 6], 15, -1560198380);
        b = ii(b, c, d, a, x[k + 13], 21, 1309151649);
        a = ii(a, b, c, d, x[k + 4], 6, -145523070);
        d = ii(d, a, b, c, x[k + 11], 10, -1120210379);
        c = ii(c, d, a, b, x[k + 2], 15, 718787259);
        b = ii(b, c, d, a, x[k + 9], 21, -343485551);

        a = add(a, oa);
        b = add(b, ob);
        c = add(c, oc);
        d = add(d, od);
      }

      var words = [a, b, c, d];
      var hex = '';
      var chars = '0123456789abcdef';
      for (var w = 0; w < 4; w += 1) {
        for (var j = 0; j < 4; j += 1) {
          var byteVal = (words[w] >>> (j * 8)) & 0xff;
          hex += chars.charAt((byteVal >>> 4) & 0x0f) + chars.charAt(byteVal & 0x0f);
        }
      }
      return hex;
    }

    function md5Hex(text) {
      if (ctx.crypto && typeof ctx.crypto.md5Hex === 'function') {
        return String(ctx.crypto.md5Hex(String(text || ''))).toLowerCase();
      }
      return pureMd5Hex(text);
    }

    function utf8ToBase64(input) {
      var bytes = [];
      var str = String(input || '');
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
            0x80 | (cp & 0x3f),
          );
          i += 1;
        } else {
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      }
      var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      var out = '';
      for (var j = 0; j < bytes.length; j += 3) {
        var b1 = bytes[j];
        var b2 = j + 1 < bytes.length ? bytes[j + 1] : 0;
        var b3 = j + 2 < bytes.length ? bytes[j + 2] : 0;
        var trip = (b1 << 16) | (b2 << 8) | b3;
        out += alphabet.charAt((trip >> 18) & 0x3f);
        out += alphabet.charAt((trip >> 12) & 0x3f);
        out += j + 1 < bytes.length ? alphabet.charAt((trip >> 6) & 0x3f) : '=';
        out += j + 2 < bytes.length ? alphabet.charAt(trip & 0x3f) : '=';
      }
      return out;
    }

    function randomSalt(len) {
      var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      var out = '';
      for (var i = 0; i < (len || 8); i += 1) {
        out += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return out;
    }

    function normalizeBaseUrl(raw) {
      var s = String(raw || '').trim();
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
      return s.replace(/\/+$/, '');
    }

    function buildQueryString(params) {
      var parts = [];
      var keys = Object.keys(params || {});
      for (var i = 0; i < keys.length; i += 1) {
        var k = keys[i];
        var v = params[k];
        if (v === undefined || v === null || v === '') continue;
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
      }
      return parts.join('&');
    }

    function formatDuration(sec) {
      var n = Math.max(0, Math.floor(Number(sec) || 0));
      if (!n) return '';
      var m = Math.floor(n / 60);
      var s = n % 60;
      return m + ':' + (s < 10 ? '0' + s : String(s));
    }

    function normalizeCmp(s) {
      return String(s || '')
        .toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】/g, '')
        .replace(/[\s\-_'".,·•!！?？/\\]+/g, '')
        .trim();
    }

    function inferQuality(suffix, bitRate, bitDepth, samplingRate) {
      var ext = String(suffix || '').toLowerCase().replace(/^\./, '');
      var br = Number(bitRate) || 0;
      var bd = Number(bitDepth) || 0;
      var sr = Number(samplingRate) || 0;
      if (ext === 'flac' || ext === 'alac' || ext === 'wav' || ext === 'aiff' || ext === 'aif') {
        if (bd >= 24 || sr >= 88200) return 'high';
        return 'flac';
      }
      if (br >= 700) return 'flac';
      if (br >= 256) return '320';
      return '128';
    }

    function qualityBadge(q, suffix, bitRate) {
      var ext = String(suffix || '').toUpperCase().replace(/^\./, '');
      if (q === 'high') return ext ? 'Hi-Res ' + ext : 'Hi-Res';
      if (q === 'flac') return ext || 'FLAC';
      if (Number(bitRate) > 0) return (ext ? ext + ' ' : '') + Math.round(Number(bitRate)) + 'k';
      return ext || (q === '320' ? 'HQ 320k' : '原盘');
    }

    function decodeXmlEntities(text) {
      return String(text || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'");
    }

    function safeDecodeUri(str) {
      try {
        return decodeURIComponent(str);
      } catch (_e) {
        return str;
      }
    }

    function extractOrigin(url) {
      var m = String(url || '').match(/^(https?:\/\/[^/]+)/i);
      return m ? m[1] : '';
    }

    function extractPath(url) {
      var m = String(url || '').match(/^https?:\/\/[^/]+(\/.*)?$/i);
      return m && m[1] ? m[1] : '/';
    }

    // ---- State ----
    var servers = await ctx.storage.get(STORAGE_SERVERS_KEY, []);
    if (!Array.isArray(servers)) servers = [];
    var activeServerId = await ctx.storage.get(STORAGE_ACTIVE_KEY, '');
    if (!activeServerId && servers.length > 0) activeServerId = servers[0].id;
    var prefs = await ctx.storage.get(STORAGE_PREFS_KEY, {
      enableSearchProvider: true,
      enableAudioResolver: true,
      rawLossless: true,
      mobileTranscode320: false,
    });

    var activeTab = servers.length > 0 ? 'library' : 'servers'; // 'library' | 'search' | 'servers' | 'settings'
    var browseKind = 'albums'; // 'albums' | 'playlists' | 'artists'
    var albumSort = 'newest'; // 'newest' | 'random' | 'frequent'
    var loading = false;
    var statusError = '';

    // Library browse cache
    var albumsList = [];
    var playlistsList = [];
    var artistsList = [];
    var detailView = null; // { kind: 'album'|'playlist'|'artist', title, subtitle, coverUrl, tracks: [], albums: [] }
    var webdavPath = '';
    var webdavFolders = [];
    var webdavTracks = [];
    var webdavCoverUrl = '';
    var webdavTrackIndex = []; // cached tracks for quick WebDAV search

    // Search state
    var searchQuery = '';
    var searching = false;
    var searchSongs = [];

    // Server editor draft
    var draft = {
      id: '',
      type: 'subsonic', // 'subsonic' | 'jellyfin' | 'webdav'
      name: '',
      url: '',
      username: '',
      password: '',
      apiKey: '',
      userId: '',
      accessToken: '',
      testing: false,
      testMessage: '',
    };

    function getServerById(id) {
      for (var i = 0; i < servers.length; i += 1) {
        if (servers[i] && servers[i].id === id) return servers[i];
      }
      return null;
    }

    function getActiveServer() {
      var s = getServerById(activeServerId);
      if (s) return s;
      return servers.length > 0 ? servers[0] : null;
    }

    async function persistServers() {
      await ctx.storage.set(STORAGE_SERVERS_KEY, servers);
      await ctx.storage.set(STORAGE_ACTIVE_KEY, activeServerId);
    }

    async function persistPrefs() {
      await ctx.storage.set(STORAGE_PREFS_KEY, prefs);
    }

    function typeLabel(t) {
      if (t === 'jellyfin') return 'Jellyfin / Emby';
      if (t === 'webdav') return 'WebDAV / Alist';
      return 'Subsonic / Navidrome';
    }

    // ---- Protocol 1: OpenSubsonic / Navidrome ----
    function subsonicAuthParams(srv) {
      var salt = randomSalt(8);
      var token = md5Hex(String(srv.password || '') + salt);
      return {
        u: String(srv.username || ''),
        t: token,
        s: salt,
        v: '1.16.1',
        c: 'MELUNE',
        f: 'json',
      };
    }

    function subsonicUrl(srv, endpoint, extra) {
      var base = normalizeBaseUrl(srv.url);
      var params = subsonicAuthParams(srv);
      if (extra) {
        var keys = Object.keys(extra);
        for (var i = 0; i < keys.length; i += 1) {
          params[keys[i]] = extra[keys[i]];
        }
      }
      return base + '/rest/' + endpoint + '.view?' + buildQueryString(params);
    }

    async function subsonicCall(srv, endpoint, extra) {
      var url = subsonicUrl(srv, endpoint, extra);
      var res = await ctx.http.request({
        method: 'GET',
        url: url,
        headers: { Accept: 'application/json' },
        readTimeoutMs: 12000,
      });
      if (!res || res.status < 200 || res.status >= 400) {
        throw new Error('Subsonic HTTP ' + (res ? res.status : '网络错误'));
      }
      var parsed = null;
      try {
        parsed = JSON.parse(res.body || '{}');
      } catch (_e) {
        throw new Error('服务器返回的不是有效的 Subsonic JSON');
      }
      var root = parsed && parsed['subsonic-response'];
      if (!root) throw new Error('无效的 Subsonic 响应体');
      if (root.status !== 'ok') {
        var errMsg = (root.error && root.error.message) || '鉴权或接口失败';
        throw new Error(errMsg);
      }
      return root;
    }

    function subsonicCover(srv, coverId) {
      if (!coverId) return '';
      return subsonicUrl(srv, 'getCoverArt', { id: String(coverId), size: 500 });
    }

    function subsonicStreamUrl(srv, songId) {
      var extra = { id: String(songId) };
      if (prefs.rawLossless && !prefs.mobileTranscode320) {
        extra.format = 'raw';
      } else {
        extra.format = 'mp3';
        extra.maxBitRate = '320';
      }
      return subsonicUrl(srv, 'stream', extra);
    }

    function toArray(val) {
      if (Array.isArray(val)) return val;
      if (val && typeof val === 'object') return [val];
      return [];
    }

    function normalizeSubsonicSong(srv, item) {
      if (!item || !item.id) return null;
      var suffix = String(item.suffix || '').toLowerCase();
      var q = inferQuality(suffix, item.bitRate, item.bitDepth, item.samplingRate);
      var dur = Number(item.duration || 0);
      var msrvId = 'msrv:' + srv.id + ':sub:' + encodeURIComponent(String(item.id));
      return {
        id: msrvId,
        hash: '',
        title: String(item.title || '未知曲目'),
        artist: String(item.artist || '未知歌手'),
        album: String(item.album || ''),
        duration: dur,
        durationSec: dur,
        fileFormat: suffix ? suffix.toUpperCase() : (q === 'flac' || q === 'high' ? 'FLAC' : 'MP3'),
        coverUrl: subsonicCover(srv, item.coverArt || item.albumId || item.id),
        sourcePluginId: 'melune-media-server',
        sourcePlatform: 'media-server',
        extra: { msrvId: msrvId, serverId: srv.id, proto: 'sub' },
        _msrvQuality: q,
        _msrvBadge: qualityBadge(q, suffix, item.bitRate),
      };
    }

    // ---- Protocol 2: Jellyfin / Emby ----
    function jellyfinAuthHeader(srv) {
      var tokenPart = srv.accessToken || srv.apiKey ? ', Token="' + String(srv.accessToken || srv.apiKey) + '"' : '';
      return (
        'MediaBrowser Client="MELUNE", Device="MELUNE", DeviceId="melune-' +
        String(srv.id || 'client') +
        '", Version="1.1.0"' +
        tokenPart
      );
    }

    function jellyfinHeaders(srv) {
      var h = {
        Accept: 'application/json',
        'X-Emby-Authorization': jellyfinAuthHeader(srv),
      };
      var tok = srv.accessToken || srv.apiKey;
      if (tok) h['X-Emby-Token'] = tok;
      return h;
    }

    async function ensureJellyfinSession(srv) {
      var base = normalizeBaseUrl(srv.url);
      if (!srv.accessToken && srv.apiKey) {
        srv.accessToken = srv.apiKey;
      }
      if (!srv.accessToken && srv.username) {
        var authRes = await ctx.http.postJson(
          base + '/Users/AuthenticateByName',
          { Username: srv.username, Pw: srv.password || '' },
          { 'X-Emby-Authorization': jellyfinAuthHeader(srv) },
          10000,
        );
        if (!authRes || authRes.status < 200 || authRes.status >= 300 || !authRes.json || !authRes.json.AccessToken) {
          throw new Error('Jellyfin 账号或密码验证失败 (HTTP ' + (authRes ? authRes.status : '错误') + ')');
        }
        srv.accessToken = String(authRes.json.AccessToken);
        if (authRes.json.User && authRes.json.User.Id) {
          srv.userId = String(authRes.json.User.Id);
        }
        await persistServers();
      }
      if (!srv.accessToken) {
        throw new Error('请填写 Jellyfin API Key 或用户名密码');
      }
      if (!srv.userId) {
        var usersRes = await ctx.http.request({
          method: 'GET',
          url: base + '/Users',
          headers: jellyfinHeaders(srv),
          readTimeoutMs: 10000,
        });
        if (usersRes && usersRes.status >= 200 && usersRes.status < 300) {
          try {
            var arr = JSON.parse(usersRes.body || '[]');
            if (Array.isArray(arr) && arr[0] && arr[0].Id) {
              srv.userId = String(arr[0].Id);
              await persistServers();
            }
          } catch (_e) {
            // ignore
          }
        }
      }
      if (!srv.userId) {
        throw new Error('未能获取 Jellyfin UserId，请改用用户名密码或在服务器确认权限');
      }
      return srv;
    }

    async function jellyfinGetJson(srv, pathAndQuery) {
      await ensureJellyfinSession(srv);
      var base = normalizeBaseUrl(srv.url);
      var res = await ctx.http.request({
        method: 'GET',
        url: base + pathAndQuery,
        headers: jellyfinHeaders(srv),
        readTimeoutMs: 12000,
      });
      if (!res || res.status < 200 || res.status >= 400) {
        throw new Error('Jellyfin HTTP ' + (res ? res.status : '网络错误'));
      }
      return JSON.parse(res.body || '{}');
    }

    function jellyfinCover(srv, itemId) {
      if (!itemId) return '';
      var base = normalizeBaseUrl(srv.url);
      var tok = srv.accessToken || srv.apiKey || '';
      return base + '/Items/' + encodeURIComponent(String(itemId)) + '/Images/Primary?maxWidth=500&quality=90' + (tok ? '&api_key=' + encodeURIComponent(tok) : '');
    }

    function jellyfinStreamInfo(srv, itemId) {
      var base = normalizeBaseUrl(srv.url);
      var tok = srv.accessToken || srv.apiKey || '';
      var qs = prefs.rawLossless && !prefs.mobileTranscode320
        ? 'static=true'
        : 'audioCodec=mp3&audioBitRate=320000';
      if (tok) qs += '&api_key=' + encodeURIComponent(tok);
      return {
        url: base + '/Audio/' + encodeURIComponent(String(itemId)) + '/stream?' + qs,
        headers: jellyfinHeaders(srv),
      };
    }

    function normalizeJellyfinSong(srv, item) {
      if (!item || !item.Id) return null;
      var artists = Array.isArray(item.Artists) && item.Artists.length ? item.Artists.join(' / ') : item.AlbumArtist || '未知歌手';
      var dur = item.RunTimeTicks ? Math.round(Number(item.RunTimeTicks) / 10000000) : 0;
      var ms = Array.isArray(item.MediaSources) && item.MediaSources[0] ? item.MediaSources[0] : null;
      var container = (ms && ms.Container) || '';
      var br = ms && ms.Bitrate ? Math.round(Number(ms.Bitrate) / 1000) : 0;
      var q = inferQuality(container, br, 0, 0);
      var imgId = item.ImageTags && item.ImageTags.Primary ? item.Id : item.AlbumId || item.Id;
      var msrvId = 'msrv:' + srv.id + ':jf:' + encodeURIComponent(String(item.Id));
      return {
        id: msrvId,
        hash: '',
        title: String(item.Name || '未知曲目'),
        artist: String(artists),
        album: String(item.Album || ''),
        duration: dur,
        durationSec: dur,
        fileFormat: container ? String(container).toUpperCase() : (q === 'flac' || q === 'high' ? 'FLAC' : 'MP3'),
        coverUrl: jellyfinCover(srv, imgId),
        sourcePluginId: 'melune-media-server',
        sourcePlatform: 'media-server',
        extra: { msrvId: msrvId, serverId: srv.id, proto: 'jf' },
        _msrvQuality: q,
        _msrvBadge: qualityBadge(q, container, br),
      };
    }

    // ---- Protocol 3: WebDAV / Alist ----
    function webdavHeaders(srv, extra) {
      var h = {};
      if (srv.username || srv.password) {
        h.Authorization = 'Basic ' + utf8ToBase64(String(srv.username || '') + ':' + String(srv.password || ''));
      }
      if (extra) {
        var keys = Object.keys(extra);
        for (var i = 0; i < keys.length; i += 1) {
          h[keys[i]] = extra[keys[i]];
        }
      }
      return h;
    }

    function joinWebdavUrl(srv, relPath) {
      var base = normalizeBaseUrl(srv.url);
      var cleanRel = String(relPath || '').replace(/^\/+/, '');
      if (!cleanRel) return base + '/';
      var segs = cleanRel.split('/').filter(Boolean).map(function (seg) {
        return encodeURIComponent(safeDecodeUri(seg));
      });
      return base + '/' + segs.join('/');
    }

    function parseAudioFilename(filename, folderName) {
      var baseName = String(filename || '').replace(AUDIO_EXT_RE, '').trim();
      var extMatch = String(filename || '').match(AUDIO_EXT_RE);
      var ext = extMatch ? extMatch[1].toLowerCase() : '';
      // Strip leading track numbers like "01. ", "02 - ", "03_"
      baseName = baseName.replace(/^\d{1,3}\s*[-._)]\s*/, '').trim();
      var title = baseName || filename;
      var artist = '私有曲库';
      var dashIdx = baseName.indexOf(' - ');
      if (dashIdx > 0 && dashIdx < baseName.length - 3) {
        artist = baseName.slice(0, dashIdx).trim();
        title = baseName.slice(dashIdx + 3).trim();
      }
      return {
        title: title,
        artist: artist,
        album: folderName || 'WebDAV',
        ext: ext,
      };
    }

    function parseWebdavMultistatus(xmlText, reqUrl, srv) {
      var xml = String(xmlText || '');
      var respRegex = /<(?:[a-zA-Z0-9_-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?response>/gi;
      var baseOrigin = extractOrigin(srv.url);
      var basePath = extractPath(normalizeBaseUrl(srv.url)).replace(/\/+$/, '');
      var reqNormPath = safeDecodeUri(extractPath(reqUrl)).replace(/\/+$/, '') || '/';
      var folders = [];
      var files = [];
      var coverUrl = '';
      var m;

      while ((m = respRegex.exec(xml)) !== null) {
        var block = m[1];
        var hrefMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?href>/i);
        if (!hrefMatch) continue;
        var rawHref = decodeXmlEntities(hrefMatch[1].trim());
        var absUrl = /^https?:\/\//i.test(rawHref)
          ? rawHref
          : baseOrigin + (rawHref.charAt(0) === '/' ? rawHref : '/' + rawHref);
        var entryPath = safeDecodeUri(extractPath(absUrl)).replace(/\/+$/, '') || '/';
        if (entryPath === reqNormPath) continue;

        var isDir =
          /<(?:[a-zA-Z0-9_-]+:)?collection\b/i.test(block) ||
          rawHref.charAt(rawHref.length - 1) === '/';
        var dispMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?displayname\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?displayname>/i);
        var segs = entryPath.split('/').filter(Boolean);
        var lastSeg = segs.length ? segs[segs.length - 1] : entryPath;
        var name = dispMatch && dispMatch[1].trim() ? decodeXmlEntities(dispMatch[1].trim()) : lastSeg;

        // Compute relative path under server basePath
        var relPath = entryPath;
        if (basePath && basePath !== '/' && entryPath.indexOf(basePath) === 0) {
          relPath = entryPath.slice(basePath.length);
        }
        relPath = relPath.replace(/^\/+/, '');

        if (isDir) {
          folders.push({ name: name, relPath: relPath });
        } else if (COVER_FILE_RE.test(name)) {
          coverUrl = absUrl;
        } else if (AUDIO_EXT_RE.test(name)) {
          files.push({ name: name, relPath: relPath, absUrl: absUrl });
        }
      }

      folders.sort(function (a, b) {
        return a.name.localeCompare(b.name);
      });
      files.sort(function (a, b) {
        return a.name.localeCompare(b.name);
      });

      var parentSegs = reqNormPath.split('/').filter(Boolean);
      var folderTitle = parentSegs.length ? parentSegs[parentSegs.length - 1] : srv.name || 'WebDAV';
      var tracks = files.map(function (f) {
        var meta = parseAudioFilename(f.name, folderTitle);
        var q = LOSSLESS_EXT_RE.test(f.name) ? 'flac' : '320';
        var msrvId = 'msrv:' + srv.id + ':dav:' + encodeURIComponent(f.relPath);
        return {
          id: msrvId,
          hash: '',
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          duration: 0,
          durationSec: 0,
          fileFormat: meta.ext ? meta.ext.toUpperCase() : 'AUDIO',
          coverUrl: coverUrl,
          sourcePluginId: 'melune-media-server',
          sourcePlatform: 'media-server',
          extra: { msrvId: msrvId, serverId: srv.id, proto: 'dav' },
          _msrvQuality: q,
          _msrvBadge: qualityBadge(q, meta.ext, 0),
        };
      });

      return { folders: folders, tracks: tracks, coverUrl: coverUrl };
    }

    async function webdavListDir(srv, relPath) {
      var targetUrl = joinWebdavUrl(srv, relPath);
      if (targetUrl.charAt(targetUrl.length - 1) !== '/') targetUrl += '/';
      var propBody =
        '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getcontenttype/></d:prop></d:propfind>';
      var res = await ctx.http.request({
        method: 'PROPFIND',
        url: targetUrl,
        headers: webdavHeaders(srv, {
          Depth: '1',
          'Content-Type': 'application/xml; charset=utf-8',
        }),
        body: propBody,
        readTimeoutMs: 12000,
      });
      if (!res || (res.status !== 207 && (res.status < 200 || res.status >= 300))) {
        throw new Error('WebDAV PROPFIND 失败 (HTTP ' + (res ? res.status : '网络错误') + ')');
      }
      return parseWebdavMultistatus(res.body || '', targetUrl, srv);
    }

    // ---- Connection Test ----
    async function testServerConnection(srv) {
      var cleanUrl = normalizeBaseUrl(srv.url);
      if (!cleanUrl) throw new Error('请先输入服务器地址');
      var probe = {
        id: srv.id || 'probe',
        type: srv.type,
        name: srv.name || '测试',
        url: cleanUrl,
        username: srv.username || '',
        password: srv.password || '',
        apiKey: srv.apiKey || '',
        userId: srv.userId || '',
        accessToken: srv.accessToken || '',
      };

      if (probe.type === 'subsonic') {
        var root = await subsonicCall(probe, 'ping');
        var ver = root.serverVersion || root.version || '1.16.1';
        var srvType = root.type ? root.type + ' ' : '';
        return { ok: true, message: '连接成功 · ' + srvType + 'OpenSubsonic ' + ver, updated: probe };
      }

      if (probe.type === 'jellyfin') {
        await ensureJellyfinSession(probe);
        var info = await jellyfinGetJson(probe, '/System/Info/Public').catch(function () {
          return {};
        });
        var sName = info.ServerName || 'Jellyfin';
        var sVer = info.Version || '';
        return { ok: true, message: '连接成功 · ' + sName + (sVer ? ' v' + sVer : ''), updated: probe };
      }

      if (probe.type === 'webdav') {
        var listed = await webdavListDir(probe, '');
        return {
          ok: true,
          message: '连接成功 · 根目录发现 ' + listed.folders.length + ' 个目录、' + listed.tracks.length + ' 首音频',
          updated: probe,
        };
      }

      throw new Error('未知协议类型');
    }

    // ---- Library Loaders ----
    async function loadLibraryBrowse(force) {
      var srv = getActiveServer();
      if (!srv) return;
      if (loading && !force) return;
      loading = true;
      statusError = '';
      ctx.ui.refreshPanel();
      try {
        if (srv.type === 'webdav') {
          var listed = await webdavListDir(srv, webdavPath);
          webdavFolders = listed.folders;
          webdavTracks = listed.tracks;
          webdavCoverUrl = listed.coverUrl;
          // Merge into search cache (dedup by id)
          var seen = {};
          var nextIdx = [];
          var all = webdavTracks.concat(webdavTrackIndex);
          for (var i = 0; i < all.length && nextIdx.length < 400; i += 1) {
            if (!seen[all[i].id]) {
              seen[all[i].id] = true;
              nextIdx.push(all[i]);
            }
          }
          webdavTrackIndex = nextIdx;
        } else if (srv.type === 'subsonic') {
          if (browseKind === 'albums') {
            var albRes = await subsonicCall(srv, 'getAlbumList2', { type: albumSort, size: 36 });
            var rawAlbs = toArray(albRes.albumList2 && albRes.albumList2.album);
            albumsList = rawAlbs.map(function (a) {
              return {
                id: String(a.id),
                title: String(a.name || a.title || '未知专辑'),
                subtitle: String(a.artist || '未知歌手') + (a.year ? ' · ' + a.year : ''),
                badge: a.songCount ? a.songCount + ' 首' : '',
                coverUrl: subsonicCover(srv, a.coverArt || a.id),
              };
            });
          } else if (browseKind === 'playlists') {
            var plRes = await subsonicCall(srv, 'getPlaylists');
            var rawPls = toArray(plRes.playlists && plRes.playlists.playlist);
            playlistsList = rawPls.map(function (p) {
              return {
                id: String(p.id),
                title: String(p.name || '未命名歌单'),
                subtitle: (p.songCount || 0) + ' 首曲目',
                badge: p.public ? '公开' : '私有',
                coverUrl: subsonicCover(srv, p.coverArt || p.id),
              };
            });
          } else {
            var artRes = await subsonicCall(srv, 'getArtists');
            var indexes = toArray(artRes.artists && artRes.artists.index);
            var arts = [];
            for (var ix = 0; ix < indexes.length; ix += 1) {
              var arr = toArray(indexes[ix] && indexes[ix].artist);
              for (var j = 0; j < arr.length; j += 1) {
                var ar = arr[j];
                arts.push({
                  id: String(ar.id),
                  title: String(ar.name || '未知歌手'),
                  subtitle: (ar.albumCount || 0) + ' 张专辑',
                  coverUrl: subsonicCover(srv, ar.coverArt || ar.id),
                });
              }
            }
            artistsList = arts.slice(0, 60);
          }
        } else if (srv.type === 'jellyfin') {
          await ensureJellyfinSession(srv);
          if (browseKind === 'albums') {
            var sortBy = albumSort === 'random' ? 'Random' : albumSort === 'frequent' ? 'PlayCount,SortName' : 'DateCreated,SortName';
            var jfAlbs = await jellyfinGetJson(
              srv,
              '/Users/' + encodeURIComponent(srv.userId) + '/Items?IncludeItemTypes=MusicAlbum&Recursive=true&SortBy=' + encodeURIComponent(sortBy) + '&SortOrder=Descending&Limit=36',
            );
            albumsList = ((jfAlbs && jfAlbs.Items) || []).map(function (a) {
              return {
                id: String(a.Id),
                title: String(a.Name || '未知专辑'),
                subtitle: String(a.AlbumArtist || '未知歌手') + (a.ProductionYear ? ' · ' + a.ProductionYear : ''),
                badge: a.ChildCount ? a.ChildCount + ' 首' : '',
                coverUrl: jellyfinCover(srv, a.Id),
              };
            });
          } else if (browseKind === 'playlists') {
            var jfPls = await jellyfinGetJson(
              srv,
              '/Users/' + encodeURIComponent(srv.userId) + '/Items?IncludeItemTypes=Playlist&Recursive=true&Limit=40',
            );
            playlistsList = ((jfPls && jfPls.Items) || []).map(function (p) {
              return {
                id: String(p.Id),
                title: String(p.Name || '未命名歌单'),
                subtitle: (p.ChildCount || 0) + ' 首曲目',
                badge: 'Jellyfin',
                coverUrl: jellyfinCover(srv, p.Id),
              };
            });
          } else {
            var jfArts = await jellyfinGetJson(
              srv,
              '/Artists/AlbumArtists?UserId=' + encodeURIComponent(srv.userId) + '&Limit=48',
            );
            artistsList = ((jfArts && jfArts.Items) || []).map(function (ar) {
              return {
                id: String(ar.Id),
                title: String(ar.Name || '未知歌手'),
                subtitle: ar.AlbumCount ? ar.AlbumCount + ' 张专辑' : '歌手',
                coverUrl: jellyfinCover(srv, ar.Id),
              };
            });
          }
        }
      } catch (err) {
        statusError = (err && err.message) || String(err || '加载曲库失败');
      } finally {
        loading = false;
        ctx.ui.refreshPanel();
      }
    }

    async function openDetail(kind, id, title, subtitle, coverUrl) {
      var srv = getActiveServer();
      if (!srv) return;
      loading = true;
      statusError = '';
      ctx.ui.refreshPanel();
      try {
        if (srv.type === 'subsonic') {
          if (kind === 'album') {
            var r1 = await subsonicCall(srv, 'getAlbum', { id: id });
            var alb = r1.album || {};
            var tracks1 = toArray(alb.song).map(function (s) { return normalizeSubsonicSong(srv, s); }).filter(Boolean);
            detailView = {
              kind: 'album',
              title: alb.name || title,
              subtitle: (alb.artist || subtitle || '') + ' · ' + tracks1.length + ' 首',
              coverUrl: coverUrl || subsonicCover(srv, alb.coverArt || id),
              tracks: tracks1,
              albums: [],
            };
          } else if (kind === 'playlist') {
            var r2 = await subsonicCall(srv, 'getPlaylist', { id: id });
            var pl = r2.playlist || {};
            var tracks2 = toArray(pl.entry).map(function (s) { return normalizeSubsonicSong(srv, s); }).filter(Boolean);
            detailView = {
              kind: 'playlist',
              title: pl.name || title,
              subtitle: tracks2.length + ' 首曲目',
              coverUrl: coverUrl || subsonicCover(srv, pl.coverArt || id),
              tracks: tracks2,
              albums: [],
            };
          } else if (kind === 'artist') {
            var r3 = await subsonicCall(srv, 'getArtist', { id: id });
            var ar = r3.artist || {};
            var arAlbs = toArray(ar.album).map(function (a) {
              return {
                id: String(a.id),
                title: String(a.name || '未知专辑'),
                subtitle: (a.year ? a.year + ' · ' : '') + (a.songCount || 0) + ' 首',
                coverUrl: subsonicCover(srv, a.coverArt || a.id),
              };
            });
            detailView = {
              kind: 'artist',
              title: ar.name || title,
              subtitle: arAlbs.length + ' 张专辑',
              coverUrl: coverUrl,
              tracks: [],
              albums: arAlbs,
            };
          }
        } else if (srv.type === 'jellyfin') {
          await ensureJellyfinSession(srv);
          if (kind === 'album') {
            var jr1 = await jellyfinGetJson(
              srv,
              '/Users/' + encodeURIComponent(srv.userId) + '/Items?ParentId=' + encodeURIComponent(id) + '&IncludeItemTypes=Audio&SortBy=ParentIndexNumber,IndexNumber,SortName&Fields=MediaSources',
            );
            var jTracks1 = ((jr1 && jr1.Items) || []).map(function (s) { return normalizeJellyfinSong(srv, s); }).filter(Boolean);
            detailView = {
              kind: 'album',
              title: title,
              subtitle: (subtitle || '') + ' · ' + jTracks1.length + ' 首',
              coverUrl: coverUrl,
              tracks: jTracks1,
              albums: [],
            };
          } else if (kind === 'playlist') {
            var jr2 = await jellyfinGetJson(
              srv,
              '/Playlists/' + encodeURIComponent(id) + '/Items?UserId=' + encodeURIComponent(srv.userId) + '&Fields=MediaSources',
            );
            var jTracks2 = ((jr2 && jr2.Items) || []).map(function (s) { return normalizeJellyfinSong(srv, s); }).filter(Boolean);
            detailView = {
              kind: 'playlist',
              title: title,
              subtitle: jTracks2.length + ' 首曲目',
              coverUrl: coverUrl,
              tracks: jTracks2,
              albums: [],
            };
          } else if (kind === 'artist') {
            var jr3 = await jellyfinGetJson(
              srv,
              '/Users/' + encodeURIComponent(srv.userId) + '/Items?AlbumArtistIds=' + encodeURIComponent(id) + '&IncludeItemTypes=MusicAlbum&Recursive=true&Limit=40',
            );
            var jAlbs = ((jr3 && jr3.Items) || []).map(function (a) {
              return {
                id: String(a.Id),
                title: String(a.Name || '未知专辑'),
                subtitle: a.ProductionYear ? String(a.ProductionYear) : '',
                coverUrl: jellyfinCover(srv, a.Id),
              };
            });
            detailView = {
              kind: 'artist',
              title: title,
              subtitle: jAlbs.length + ' 张专辑',
              coverUrl: coverUrl,
              tracks: [],
              albums: jAlbs,
            };
          }
        }
      } catch (err) {
        statusError = (err && err.message) || String(err || '加载详情失败');
      } finally {
        loading = false;
        ctx.ui.refreshPanel();
      }
    }

    // ---- Search across active server (or all servers for resolver) ----
    async function searchOnServer(srv, query, limit) {
      var kw = String(query || '').trim();
      if (!srv || !kw) return [];
      var maxCount = Math.max(1, Math.min(50, Number(limit) || 30));

      if (srv.type === 'subsonic') {
        var r = await subsonicCall(srv, 'search3', { query: kw, songCount: maxCount, albumCount: 0, artistCount: 0 });
        var raw = toArray(r.searchResult3 && r.searchResult3.song);
        return raw.map(function (s) { return normalizeSubsonicSong(srv, s); }).filter(Boolean);
      }

      if (srv.type === 'jellyfin') {
        await ensureJellyfinSession(srv);
        var jr = await jellyfinGetJson(
          srv,
          '/Users/' + encodeURIComponent(srv.userId) + '/Items?SearchTerm=' + encodeURIComponent(kw) + '&IncludeItemTypes=Audio&Recursive=true&Limit=' + maxCount + '&Fields=MediaSources',
        );
        return ((jr && jr.Items) || []).map(function (s) { return normalizeJellyfinSong(srv, s); }).filter(Boolean);
      }

      if (srv.type === 'webdav') {
        var needle = kw.toLowerCase();
        var pool = webdavTrackIndex.length ? webdavTrackIndex : webdavTracks;
        if (!pool.length) {
          var listed = await webdavListDir(srv, webdavPath).catch(function () { return { tracks: [] }; });
          pool = listed.tracks || [];
        }
        return pool.filter(function (t) {
          return (
            String(t.title || '').toLowerCase().indexOf(needle) !== -1 ||
            String(t.artist || '').toLowerCase().indexOf(needle) !== -1 ||
            String(t.album || '').toLowerCase().indexOf(needle) !== -1
          );
        }).slice(0, maxCount);
      }

      return [];
    }

    // ---- Deterministic Stream Resolution by msrv:<serverId>:<proto>:<encodedItemId> ----
    async function resolveByMsrvId(msrvId) {
      var raw = String(msrvId || '');
      if (raw.indexOf('msrv:') !== 0) return null;
      var parts = raw.split(':');
      if (parts.length < 4) return null;
      var sid = parts[1];
      var proto = parts[2];
      var encodedItem = parts.slice(3).join(':');
      var itemId = safeDecodeUri(encodedItem);
      var srv = getServerById(sid);
      if (!srv) return null;

      if (proto === 'sub') {
        return {
          url: subsonicStreamUrl(srv, itemId),
          quality: prefs.rawLossless && !prefs.mobileTranscode320 ? 'flac' : '320',
          sourceTag: (srv.name || 'Subsonic') + ' · 无损直通',
          sourcePlatform: 'media-server',
          externalId: raw,
        };
      }

      if (proto === 'jf') {
        await ensureJellyfinSession(srv);
        var info = jellyfinStreamInfo(srv, itemId);
        return {
          url: info.url,
          headers: info.headers,
          quality: prefs.rawLossless && !prefs.mobileTranscode320 ? 'flac' : '320',
          sourceTag: (srv.name || 'Jellyfin') + ' · 原盘直通',
          sourcePlatform: 'media-server',
          externalId: raw,
        };
      }

      if (proto === 'dav') {
        var fullUrl = joinWebdavUrl(srv, itemId);
        var hdrs = webdavHeaders(srv);
        return {
          url: fullUrl,
          headers: Object.keys(hdrs).length ? hdrs : undefined,
          quality: LOSSLESS_EXT_RE.test(itemId) ? 'flac' : '320',
          sourceTag: (srv.name || 'WebDAV') + ' · 原盘',
          sourcePlatform: 'media-server',
          externalId: raw,
        };
      }

      return null;
    }

    // ---- Register Audio Resolver ----
    ctx.registerAudioResolver({
      id: 'melune-media-server',
      label: '私有曲库 (NAS)',
      async searchCandidates(song) {
        var rawId = String((song && (song.id || (song.extra && song.extra.msrvId))) || '');
        if (rawId.indexOf('msrv:') === 0) {
          return [
            {
              id: 'external:msrv:' + rawId,
              channel: 'external',
              channelLabel: '私有曲库直通',
              sourceName: '私有曲库 · 原盘直通',
              provider: 'custom',
              sourcePlatform: 'media-server',
              externalId: rawId,
              title: (song && song.title) || '',
              artist: (song && song.artist) || '',
              album: (song && song.album) || '',
              duration: (song && (song.duration || song.durationSec)) || 0,
              durationSec: (song && (song.duration || song.durationSec)) || 0,
              quality: prefs.rawLossless && !prefs.mobileTranscode320 ? 'flac' : '320',
              score: 1,
            },
          ];
        }
        if (!prefs.enableAudioResolver || !servers.length) return [];
        var srv = getActiveServer();
        if (!srv || !song || !song.title) return [];
        var hits = await searchOnServer(srv, song.title, 10).catch(function () { return []; });
        var targetT = normalizeCmp(song.title);
        var targetA = normalizeCmp(song.artist);
        var out = [];
        for (var i = 0; i < hits.length; i += 1) {
          var h = hits[i];
          var ct = normalizeCmp(h.title);
          var ca = normalizeCmp(h.artist);
          var score = 0;
          if (ct === targetT) score += 0.6;
          else if (targetT && (ct.indexOf(targetT) !== -1 || targetT.indexOf(ct) !== -1)) score += 0.4;
          else continue;
          if (targetA && (ca.indexOf(targetA) !== -1 || targetA.indexOf(ca) !== -1)) score += 0.32;
          if (song.duration > 0 && h.duration > 0) {
            var diff = Math.abs(song.duration - h.duration);
            if (diff > 15) continue;
            score += diff <= 4 ? 0.08 : 0.03;
          }
          out.push({
            id: 'external:msrv:' + h.id,
            channel: 'external',
            channelLabel: (srv.name || '私有曲库') + ' · 无损',
            sourceName: (srv.name || '私有曲库') + ' · 无损',
            provider: 'custom',
            sourcePlatform: 'media-server',
            externalId: h.id,
            title: h.title,
            artist: h.artist,
            album: h.album,
            duration: h.duration,
            durationSec: h.duration,
            quality: h._msrvQuality || 'flac',
            score: Math.min(1, Number(score.toFixed(3))),
          });
        }
        return out.sort(function (a, b) { return b.score - a.score; }).slice(0, 4);
      },
      async resolveCandidate(cand) {
        if (!cand || cand.sourcePlatform !== 'media-server' || !cand.externalId) return null;
        return resolveByMsrvId(cand.externalId);
      },
      async resolveFallback(song) {
        var rawId = String((song && (song.id || (song.extra && song.extra.msrvId))) || '');
        if (rawId.indexOf('msrv:') === 0) {
          return resolveByMsrvId(rawId);
        }
        if (!prefs.enableAudioResolver || !servers.length) return null;
        var srv = getActiveServer();
        if (!srv || !song || !song.title) return null;
        var hits = await searchOnServer(srv, song.title, 6).catch(function () { return []; });
        var targetT = normalizeCmp(song.title);
        var targetA = normalizeCmp(song.artist);
        for (var i = 0; i < hits.length; i += 1) {
          var h = hits[i];
          var ct = normalizeCmp(h.title);
          var ca = normalizeCmp(h.artist);
          if (ct !== targetT && ct.indexOf(targetT) === -1) continue;
          if (targetA && ca.indexOf(targetA) === -1 && targetA.indexOf(ca) === -1) continue;
          return resolveByMsrvId(h.id);
        }
        return null;
      },
    });

    // ---- Register Global Search Provider ----
    if (typeof ctx.registerSearchProvider === 'function') {
      ctx.registerSearchProvider({
        id: 'melune-media-server',
        label: '私有曲库',
        badge: 'NAS',
        async search(query, _page, pageSize) {
          if (!prefs.enableSearchProvider || !servers.length) return { songs: [], total: 0 };
          var srv = getActiveServer();
          if (!srv) return { songs: [], total: 0 };
          var songs = await searchOnServer(srv, query, pageSize || 30).catch(function () { return []; });
          return { songs: songs, total: songs.length };
        },
      });
    }

    // ---- Declarative Liquid Glass Panel ----
    function resetDraft(type) {
      draft = {
        id: '',
        type: type || 'subsonic',
        name: '',
        url: '',
        username: '',
        password: '',
        apiKey: '',
        userId: '',
        accessToken: '',
        testing: false,
        testMessage: '',
      };
    }

    function toTrackListItems(tracks, actionName) {
      return tracks.map(function (t, idx) {
        return {
          id: t.id || String(idx),
          title: t.title,
          artist: t.artist + (t.album ? ' · ' + t.album : ''),
          coverUrl: t.coverUrl || '',
          badge: t._msrvBadge || '无损',
          badgeTone: t._msrvQuality === 'high' || t._msrvQuality === 'flac' ? 'success' : 'accent',
          durationText: formatDuration(t.duration),
          action: actionName,
          payload: { index: idx },
        };
      });
    }

    ctx.registerPanel({
      title: '私有曲库',
      subtitle: 'Navidrome · OpenSubsonic · Jellyfin · WebDAV 原盘直通',
      getBadge: function () {
        var srv = getActiveServer();
        if (!srv) return { text: '未连接', tone: 'neutral' };
        return { text: srv.name || typeLabel(srv.type), tone: 'success' };
      },
      render: function () {
        var srv = getActiveServer();
        var sections = [
          {
            blocks: [
              {
                type: 'segmented',
                id: 'msrvTab',
                value: activeTab,
                action: 'switchTab',
                options: [
                  { id: 'library', label: '曲库' },
                  { id: 'search', label: '搜索' },
                  { id: 'servers', label: '服务器', badge: servers.length ? String(servers.length) : undefined },
                  { id: 'settings', label: '设置' },
                ],
              },
            ],
          },
        ];

        // ---- TAB 1: LIBRARY ----
        if (activeTab === 'library') {
          if (!srv) {
            sections.push({
              blocks: [
                {
                  type: 'hero-banner',
                  title: '连接你的私人无损曲库',
                  subtitle: '支持 Navidrome / OpenSubsonic、Jellyfin / Emby 与 WebDAV / Alist，默认原盘无损直通，搭配 WASAPI / USB DAC 零重采样。',
                  badge: 'Hi-Fi NAS',
                  tone: 'indigo',
                  primaryAction: { label: '立即添加服务器', action: 'goAddServer' },
                },
              ],
            });
            return { sections: sections };
          }

          if (servers.length > 1) {
            sections.push({
              blocks: [
                {
                  type: 'filter-chips',
                  title: '切换服务器',
                  items: servers.map(function (s) {
                    return {
                      id: 'srv-' + s.id,
                      label: s.name || typeLabel(s.type),
                      active: s.id === srv.id,
                      action: 'selectServer',
                      payload: { id: s.id },
                    };
                  }),
                },
              ],
            });
          }

          if (statusError) {
            sections.push({
              blocks: [{ type: 'notice', tone: 'error', text: statusError }],
            });
          }

          if (srv.type === 'webdav') {
            var parentPath = webdavPath
              ? webdavPath.split('/').filter(Boolean).slice(0, -1).join('/')
              : '';
            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: srv.name || 'WebDAV 曲库',
                  subtitle: '/' + (webdavPath || ''),
                  coverUrl: webdavCoverUrl || undefined,
                  badge: webdavTracks.length ? webdavTracks.length + ' 首音频' : '目录浏览',
                  tone: 'teal',
                  backAction: webdavPath
                    ? { label: '返回上级', action: 'webdavOpenDir', payload: { path: parentPath } }
                    : undefined,
                  primaryAction: webdavTracks.length
                    ? { label: '播放本目录', action: 'playWebdavAll' }
                    : { label: loading ? '读取中…' : '刷新目录', action: 'refreshLibrary', loading: loading },
                  secondaryAction: webdavPath
                    ? { label: '根目录', action: 'webdavOpenDir', payload: { path: '' } }
                    : undefined,
                },
              ],
            });

            if (webdavFolders.length > 0) {
              sections.push({
                title: '子目录',
                blocks: [
                  {
                    type: 'filter-chips',
                    items: webdavFolders.map(function (f) {
                      return {
                        id: 'dir-' + f.relPath,
                        label: '📁 ' + f.name,
                        action: 'webdavOpenDir',
                        payload: { path: f.relPath },
                      };
                    }),
                  },
                ],
              });
            }

            sections.push({
              title: '目录内音频',
              blocks: [
                {
                  type: 'track-list',
                  emptyText: loading ? '正在扫描 WebDAV 目录…' : '当前目录无音频文件，可点上方子目录进入或点击刷新',
                  items: toTrackListItems(webdavTracks, 'playWebdavTrack'),
                },
              ],
            });
          } else if (detailView) {
            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: detailView.title,
                  subtitle: detailView.subtitle,
                  coverUrl: detailView.coverUrl || undefined,
                  badge: detailView.kind === 'artist' ? '歌手' : detailView.kind === 'playlist' ? '歌单' : '专辑',
                  tone: 'indigo',
                  backAction: { label: '返回列表', action: 'closeDetail' },
                  primaryAction: detailView.tracks.length
                    ? { label: '全部播放', action: 'playDetailAll' }
                    : undefined,
                },
              ],
            });
            if (detailView.albums && detailView.albums.length > 0) {
              sections.push({
                title: '专辑列表',
                blocks: [
                  {
                    type: 'media-grid',
                    columns: 2,
                    items: detailView.albums.map(function (a) {
                      return {
                        id: a.id,
                        title: a.title,
                        subtitle: a.subtitle,
                        coverUrl: a.coverUrl,
                        action: 'openDetail',
                        payload: { kind: 'album', id: a.id, title: a.title, subtitle: a.subtitle, coverUrl: a.coverUrl },
                      };
                    }),
                  },
                ],
              });
            }
            if (detailView.tracks && detailView.tracks.length > 0) {
              sections.push({
                blocks: [
                  {
                    type: 'track-list',
                    emptyText: '暂无曲目',
                    items: toTrackListItems(detailView.tracks, 'playDetailTrack'),
                  },
                ],
              });
            }
          } else {
            sections.push({
              blocks: [
                {
                  type: 'compact-header',
                  title: srv.name || typeLabel(srv.type),
                  subtitle: typeLabel(srv.type) + ' · ' + (prefs.rawLossless && !prefs.mobileTranscode320 ? '原盘无损直通' : '320k 省流模式'),
                  badge: '已连接',
                  tone: 'emerald',
                  primaryAction: { label: loading ? '加载中…' : '刷新曲库', action: 'refreshLibrary', loading: loading },
                },
                {
                  type: 'filter-chips',
                  items: [
                    { id: 'bk-albums', label: '专辑', active: browseKind === 'albums', action: 'setBrowseKind', payload: { kind: 'albums' } },
                    { id: 'bk-playlists', label: '歌单', active: browseKind === 'playlists', action: 'setBrowseKind', payload: { kind: 'playlists' } },
                    { id: 'bk-artists', label: '歌手', active: browseKind === 'artists', action: 'setBrowseKind', payload: { kind: 'artists' } },
                  ],
                },
              ],
            });

            if (browseKind === 'albums') {
              sections.push({
                blocks: [
                  {
                    type: 'filter-chips',
                    items: [
                      { id: 'as-newest', label: '最新入库', active: albumSort === 'newest', action: 'setAlbumSort', payload: { sort: 'newest' } },
                      { id: 'as-random', label: '随机漫游', active: albumSort === 'random', action: 'setAlbumSort', payload: { sort: 'random' } },
                      { id: 'as-frequent', label: '高频常听', active: albumSort === 'frequent', action: 'setAlbumSort', payload: { sort: 'frequent' } },
                    ],
                  },
                  {
                    type: 'media-grid',
                    columns: 2,
                    emptyText: loading ? '正在拉取私有专辑…' : '暂无专辑，点击上方「刷新曲库」加载',
                    items: albumsList.map(function (a) {
                      return {
                        id: a.id,
                        title: a.title,
                        subtitle: a.subtitle,
                        badge: a.badge,
                        coverUrl: a.coverUrl,
                        action: 'openDetail',
                        payload: { kind: 'album', id: a.id, title: a.title, subtitle: a.subtitle, coverUrl: a.coverUrl },
                      };
                    }),
                  },
                ],
              });
            } else if (browseKind === 'playlists') {
              sections.push({
                blocks: [
                  {
                    type: 'media-grid',
                    columns: 2,
                    emptyText: loading ? '正在拉取歌单…' : '当前服务器暂无歌单',
                    items: playlistsList.map(function (p) {
                      return {
                        id: p.id,
                        title: p.title,
                        subtitle: p.subtitle,
                        badge: p.badge,
                        coverUrl: p.coverUrl,
                        action: 'openDetail',
                        payload: { kind: 'playlist', id: p.id, title: p.title, subtitle: p.subtitle, coverUrl: p.coverUrl },
                      };
                    }),
                  },
                ],
              });
            } else {
              sections.push({
                blocks: [
                  {
                    type: 'media-grid',
                    columns: 3,
                    circle: true,
                    emptyText: loading ? '正在拉取歌手索引…' : '暂无歌手数据',
                    items: artistsList.map(function (ar) {
                      return {
                        id: ar.id,
                        title: ar.title,
                        subtitle: ar.subtitle,
                        coverUrl: ar.coverUrl,
                        action: 'openDetail',
                        payload: { kind: 'artist', id: ar.id, title: ar.title, subtitle: ar.subtitle, coverUrl: ar.coverUrl },
                      };
                    }),
                  },
                ],
              });
            }
          }
        }

        // ---- TAB 2: SEARCH ----
        else if (activeTab === 'search') {
          sections.push({
            blocks: [
              {
                type: 'search-bar',
                id: 'msrvSearch',
                placeholder: srv ? '在「' + (srv.name || typeLabel(srv.type)) + '」中搜索曲名/歌手…' : '请先在「服务器」页添加私有库',
                value: searchQuery,
                submitLabel: searching ? '搜索中' : '搜索',
                action: 'runSearch',
                clearAction: 'clearSearch',
              },
              {
                type: 'track-list',
                emptyText: searching
                  ? '正在检索私有曲库…'
                  : searchQuery
                    ? '未找到匹配曲目'
                    : '支持直接在此检索，也会同步接入弥音主搜索栏的「私有曲库」标签',
                items: toTrackListItems(searchSongs, 'playSearchTrack'),
              },
            ],
          });
        }

        // ---- TAB 3: SERVERS ----
        else if (activeTab === 'servers') {
          if (servers.length > 0) {
            sections.push({
              title: '已保存的服务器',
              blocks: [
                {
                  type: 'steps',
                  items: servers.map(function (s) {
                    return {
                      label: (s.id === activeServerId ? '★ ' : '') + (s.name || typeLabel(s.type)),
                      status: s.id === activeServerId ? 'success' : 'pending',
                      detail: typeLabel(s.type) + ' · ' + s.url,
                    };
                  }),
                },
                {
                  type: 'filter-chips',
                  title: '点击切换当前服务器',
                  items: servers.map(function (s) {
                    return {
                      id: 'pick-' + s.id,
                      label: s.name || s.url,
                      active: s.id === activeServerId,
                      action: 'selectServer',
                      payload: { id: s.id },
                    };
                  }),
                },
                {
                  type: 'button-row',
                  buttons: [
                    { id: 'editActive', label: '编辑当前服务器', action: 'editActiveServer', variant: 'secondary' },
                    { id: 'delActive', label: '删除当前服务器', action: 'deleteActiveServer', variant: 'danger' },
                  ],
                },
              ],
            });
          }

          var urlPlaceholder =
            draft.type === 'jellyfin'
              ? '例如：http://192.168.1.10:8096 或 https://jf.example.com'
              : draft.type === 'webdav'
                ? '例如：http://192.168.1.10:5244/dav/Music'
                : '例如：http://192.168.1.10:4533 或 https://music.example.com';

          var formBlocks = [
            {
              type: 'segmented',
              id: 'draftType',
              value: draft.type,
              action: 'setDraftType',
              size: 'sm',
              options: [
                { id: 'subsonic', label: 'Navidrome / Subsonic' },
                { id: 'jellyfin', label: 'Jellyfin / Emby' },
                { id: 'webdav', label: 'WebDAV / Alist' },
              ],
            },
            {
              type: 'text-input',
              id: 'draftQuickPaste',
              label: '一键快速填入（可选，每行依次：地址 / 用户名 / 密码或API Key / 备注名）',
              placeholder:
                draft.type === 'jellyfin'
                  ? 'http://192.168.1.10:8096\n你的用户名或留空\n你的密码或API Key\n客厅 Jellyfin'
                  : draft.type === 'webdav'
                    ? 'http://192.168.1.10:5244/dav/Music\nadmin\npassword\nAlist 音乐库'
                    : 'http://192.168.1.10:4533\nadmin\npassword\n家里的 Navidrome',
              value: '',
              multiline: true,
              rows: 3,
              clearable: true,
              submitLabel: '一键填入下方表单',
              action: 'applyQuickConfig',
            },
            {
              type: 'text-input',
              id: 'draftName',
              label: '服务器备注名' + (draft.name ? '（已填：' + draft.name + '）' : ''),
              placeholder: '例如：家里的 Navidrome',
              value: draft.name,
              submitLabel: '确认',
              action: 'setDraftName',
            },
            {
              type: 'text-input',
              id: 'draftUrl',
              label: '服务器地址 (HTTP / HTTPS)' + (draft.url ? '（已填）' : ''),
              placeholder: urlPlaceholder,
              value: draft.url,
              submitLabel: '确认',
              action: 'setDraftUrl',
            },
            {
              type: 'text-input',
              id: 'draftUser',
              label: (draft.type === 'jellyfin' ? '用户名（用 API Key 时可留空）' : '用户名（匿名 WebDAV 可留空）') + (draft.username ? '（已填）' : ''),
              placeholder: '输入用户名',
              value: draft.username,
              submitLabel: '确认',
              action: 'setDraftUser',
            },
            {
              type: 'text-input',
              id: 'draftPass',
              label: (draft.type === 'jellyfin' ? '密码（用 API Key 时可留空）' : '密码') + (draft.password ? '（已填）' : ''),
              placeholder: '输入密码（仅保存在本地插件沙盒）',
              value: draft.password,
              password: true,
              submitLabel: '确认',
              action: 'setDraftPass',
            },
          ];

          if (draft.type === 'jellyfin') {
            formBlocks.push({
              type: 'text-input',
              id: 'draftApiKey',
              label: 'API Key（可选，与用户名密码二选一）' + (draft.apiKey ? '（已填）' : ''),
              placeholder: 'Jellyfin 控制台 -> API 密钥',
              value: draft.apiKey,
              password: true,
              submitLabel: '确认',
              action: 'setDraftApiKey',
            });
          }

          if (draft.testMessage) {
            formBlocks.push({
              type: 'notice',
              tone: draft.testMessage.indexOf('连接成功') === 0 ? 'success' : 'error',
              text: draft.testMessage,
            });
          }

          formBlocks.push({
            type: 'button-row',
            buttons: [
              {
                id: 'btnTest',
                label: draft.testing ? '测试中…' : '测试连接',
                action: 'testDraft',
                variant: 'secondary',
                loading: draft.testing,
              },
              {
                id: 'btnSave',
                label: draft.id ? '保存修改' : '保存并连接',
                action: 'saveDraft',
                variant: 'primary',
              },
            ],
          });

          sections.push({
            title: draft.id ? '编辑服务器配置' : '新增私有音乐服务器',
            blocks: formBlocks,
          });
        }

        // ---- TAB 4: SETTINGS ----
        else if (activeTab === 'settings') {
          sections.push({
            title: '播放与音质策略',
            blocks: [
              {
                type: 'toggle',
                id: 'rawLossless',
                label: '原盘无损直通（不转码）',
                sub: 'Subsonic 强制 format=raw，Jellyfin 强制 static=true，配合 USB DAC / 独占模式原汁原味输出',
                value: prefs.rawLossless && !prefs.mobileTranscode320,
                action: 'toggleRawLossless',
              },
              {
                type: 'toggle',
                id: 'enableSearch',
                label: '接入弥音全局搜索栏',
                sub: '在搜索页新增「私有曲库 (NAS)」分栏，一键搜自建曲库',
                value: prefs.enableSearchProvider,
                action: 'toggleSearchProvider',
              },
              {
                type: 'toggle',
                id: 'enableResolver',
                label: '作为备用音源参与换源与解灰',
                sub: '当其他曲目灰歌或换源时，自动优先匹配你私有库里的无损版本',
                value: prefs.enableAudioResolver,
                action: 'toggleAudioResolver',
              },
              {
                type: 'notice',
                tone: 'info',
                text: '提示：局域网 HTTP 地址（如 192.168.x.x:4533）与公网 HTTPS 域名均受支持；凭据仅加密存放在本机插件隔离存储中，绝不上传至任何第三方服务器。',
              },
            ],
          });
        }

        return { sections: sections };
      },

      async onAction(action, payload) {
        var p = payload || {};
        if (action === 'switchTab') {
          activeTab = String(p.value || 'library');
          ctx.ui.refreshPanel();
          if (activeTab === 'library' && getActiveServer() && !albumsList.length && !playlistsList.length && !webdavTracks.length && !webdavFolders.length) {
            void loadLibraryBrowse(false);
          }
          return;
        }
        if (action === 'goAddServer') {
          resetDraft('subsonic');
          activeTab = 'servers';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'selectServer') {
          activeServerId = String(p.id || '');
          detailView = null;
          webdavPath = '';
          albumsList = [];
          playlistsList = [];
          artistsList = [];
          webdavFolders = [];
          webdavTracks = [];
          await persistServers();
          activeTab = 'library';
          ctx.ui.refreshPanel();
          await loadLibraryBrowse(true);
          return;
        }
        if (action === 'setBrowseKind') {
          browseKind = String(p.kind || 'albums');
          detailView = null;
          await loadLibraryBrowse(true);
          return;
        }
        if (action === 'setAlbumSort') {
          albumSort = String(p.sort || 'newest');
          await loadLibraryBrowse(true);
          return;
        }
        if (action === 'refreshLibrary') {
          await loadLibraryBrowse(true);
          return;
        }
        if (action === 'openDetail') {
          await openDetail(p.kind, p.id, p.title, p.subtitle, p.coverUrl);
          return;
        }
        if (action === 'closeDetail') {
          detailView = null;
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'webdavOpenDir') {
          webdavPath = String(p.path || '');
          await loadLibraryBrowse(true);
          return;
        }
        if (action === 'playDetailAll' && detailView && detailView.tracks.length) {
          await ctx.player.playTracks(detailView.tracks, 0);
          return;
        }
        if (action === 'playDetailTrack' && detailView && detailView.tracks.length) {
          await ctx.player.playTracks(detailView.tracks, Number(p.index || 0));
          return;
        }
        if (action === 'playWebdavAll' && webdavTracks.length) {
          await ctx.player.playTracks(webdavTracks, 0);
          return;
        }
        if (action === 'playWebdavTrack' && webdavTracks.length) {
          await ctx.player.playTracks(webdavTracks, Number(p.index || 0));
          return;
        }
        if (action === 'runSearch') {
          searchQuery = String(p.value || '').trim();
          var srv = getActiveServer();
          if (!srv) {
            ctx.ui.toast('请先添加并连接服务器');
            return;
          }
          if (!searchQuery) {
            searchSongs = [];
            ctx.ui.refreshPanel();
            return;
          }
          searching = true;
          ctx.ui.refreshPanel();
          try {
            searchSongs = await searchOnServer(srv, searchQuery, 40);
          } catch (err) {
            ctx.ui.toast((err && err.message) || '搜索失败');
          } finally {
            searching = false;
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'clearSearch') {
          searchQuery = '';
          searchSongs = [];
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'playSearchTrack' && searchSongs.length) {
          await ctx.player.playTracks(searchSongs, Number(p.index || 0));
          return;
        }
        if (action === 'setDraftType') {
          draft.type = String(p.value || 'subsonic');
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'applyQuickConfig') {
          var rawLines = String(p.value || '')
            .split(/\r?\n/)
            .map(function (l) { return l.trim(); });
          if (rawLines.length === 1 && rawLines[0].indexOf('|') !== -1) {
            rawLines = rawLines[0].split('|').map(function (l) { return l.trim(); });
          }
          if (rawLines[0]) draft.url = rawLines[0];
          if (rawLines.length > 1) draft.username = rawLines[1];
          if (rawLines.length > 2) {
            if (draft.type === 'jellyfin' && !draft.username && rawLines[2].length >= 24) {
              draft.apiKey = rawLines[2];
            } else {
              draft.password = rawLines[2];
            }
          }
          if (rawLines[3]) draft.name = rawLines[3];
          draft.testMessage = '';
          ctx.ui.toast('已填入服务器配置，可点「测试连接」或直接保存');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setDraftName') {
          draft.name = String(p.value || '').trim();
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setDraftUrl') {
          draft.url = String(p.value || '').trim();
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setDraftUser') {
          draft.username = String(p.value || '').trim();
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setDraftPass') {
          draft.password = String(p.value || '').trim();
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setDraftApiKey') {
          draft.apiKey = String(p.value || '').trim();
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'setDraftField') {
          var field = String(p.field || '');
          if (field && Object.prototype.hasOwnProperty.call(draft, field)) {
            draft[field] = String(p.value || '').trim();
            draft.testMessage = '';
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'editActiveServer') {
          var cur = getActiveServer();
          if (cur) {
            draft = {
              id: cur.id,
              type: cur.type,
              name: cur.name || '',
              url: cur.url || '',
              username: cur.username || '',
              password: cur.password || '',
              apiKey: cur.apiKey || '',
              userId: cur.userId || '',
              accessToken: cur.accessToken || '',
              testing: false,
              testMessage: '',
            };
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'deleteActiveServer') {
          var delId = activeServerId;
          servers = servers.filter(function (s) { return s.id !== delId; });
          activeServerId = servers.length ? servers[0].id : '';
          detailView = null;
          albumsList = [];
          playlistsList = [];
          artistsList = [];
          webdavFolders = [];
          webdavTracks = [];
          await persistServers();
          ctx.ui.toast('已删除服务器配置');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'testDraft') {
          draft.testing = true;
          draft.testMessage = '';
          ctx.ui.refreshPanel();
          try {
            var res = await testServerConnection(draft);
            draft.testMessage = res.message;
            if (res.updated) {
              draft.userId = res.updated.userId || draft.userId;
              draft.accessToken = res.updated.accessToken || draft.accessToken;
            }
            ctx.ui.haptic('success');
          } catch (err) {
            draft.testMessage = '连接失败：' + ((err && err.message) || String(err));
          } finally {
            draft.testing = false;
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'saveDraft') {
          var cleanUrl = normalizeBaseUrl(draft.url);
          if (!cleanUrl) {
            ctx.ui.toast('请先填写服务器地址');
            return;
          }
          var entryId = draft.id || 's' + randomSalt(6);
          var entry = {
            id: entryId,
            type: draft.type,
            name: draft.name || typeLabel(draft.type),
            url: cleanUrl,
            username: draft.username || '',
            password: draft.password || '',
            apiKey: draft.apiKey || '',
            userId: draft.userId || '',
            accessToken: draft.accessToken || '',
          };
          var replaced = false;
          for (var i = 0; i < servers.length; i += 1) {
            if (servers[i].id === entryId) {
              servers[i] = entry;
              replaced = true;
              break;
            }
          }
          if (!replaced) servers.push(entry);
          activeServerId = entryId;
          await persistServers();
          resetDraft(entry.type);
          activeTab = 'library';
          detailView = null;
          webdavPath = '';
          ctx.ui.haptic('success');
          ctx.ui.toast('已保存并切换到「' + entry.name + '」');
          ctx.ui.refreshPanel();
          await loadLibraryBrowse(true);
          return;
        }
        if (action === 'toggleRawLossless') {
          var nextRaw = !(prefs.rawLossless && !prefs.mobileTranscode320);
          prefs.rawLossless = nextRaw;
          prefs.mobileTranscode320 = !nextRaw;
          await persistPrefs();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'toggleSearchProvider') {
          prefs.enableSearchProvider = !prefs.enableSearchProvider;
          await persistPrefs();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'toggleAudioResolver') {
          prefs.enableAudioResolver = !prefs.enableAudioResolver;
          await persistPrefs();
          ctx.ui.refreshPanel();
          return;
        }
      },
    });

    if (servers.length > 0) {
      void loadLibraryBrowse(false);
    }
  },
});
