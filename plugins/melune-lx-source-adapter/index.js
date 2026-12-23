/* global defineMelunePlugin */
// Pure Empty-Shell Custom Source Script Adapter (melune-ext/v1)
// Compliance Notice: Contains ZERO built-in third-party audio sources, URLs, or scripts.
// Users must explicitly acknowledge third-party script responsibility and import their own scripts.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    const STORAGE_KEY = 'lx_adapter.state.v1';
    const MAX_SCRIPTS = 8;
    const MAX_SCRIPT_CHARS = 2000000;

    let state = {
      disclaimerAccepted: false,
      enableAsAudioSource: true,
      scripts: [], // [{ id, name, version, author, description, homepage, sourceUrl, code, enabled, addedAt, updatedAt }]
      pinnedMap: {}, // { [trackKey]: PinnedSource }
    };

    try {
      const saved = await ctx.storage.get(STORAGE_KEY, null);
      if (saved && typeof saved === 'object') {
        state = {
          disclaimerAccepted: Boolean(saved.disclaimerAccepted),
          enableAsAudioSource: saved.enableAsAudioSource !== false,
          scripts: Array.isArray(saved.scripts) ? saved.scripts.filter((s) => s && typeof s.code === 'string') : [],
          pinnedMap: (saved.pinnedMap && typeof saved.pinnedMap === 'object' && !Array.isArray(saved.pinnedMap))
            ? saved.pinnedMap
            : {},
        };
      }
    } catch {
      // use clean empty default
    }

    let urlInput = '';
    let codeInput = '';
    let importing = false;
    let updatingScriptId = '';
    let updatingAll = false;
    let activeTab = 'scripts'; // 'scripts' | 'import' | 'about'

    // Compiled script runtime instances keyed by script.id
    const runtimes = new Map();
    // Bounded cache of full Song metadata from searchCandidates -> resolveCandidate
    const candidateSongCache = new Map();
    const MAX_CANDIDATE_SONG_CACHE = 200;

    function rememberCandidateSong(candId, song) {
      if (!candId || !song) return;
      if (candidateSongCache.size >= MAX_CANDIDATE_SONG_CACHE) {
        const oldestKey = candidateSongCache.keys().next().value;
        if (oldestKey) candidateSongCache.delete(oldestKey);
      }
      candidateSongCache.set(candId, song);
    }

    async function saveState() {
      await ctx.storage.set(STORAGE_KEY, state);
    }

    function parseScriptHeader(code) {
      const text = String(code || '');
      const readTag = (tag) => {
        const re = new RegExp(`^\\s*\\*?\\s*@${tag}\\s+(.+)$`, 'mi');
        const m = re.exec(text);
        return m ? m[1].trim() : '';
      };
      return {
        name: readTag('name') || '未命名自定义音源脚本',
        description: readTag('description') || '用户自行导入的自定义音源脚本',
        version: readTag('version') || '1.0.0',
        author: readTag('author') || '第三方作者',
        homepage: readTag('homepage') || '',
      };
    }

    function makePureBufferPolyfill() {
      function utf8ToBytes(str) {
        const encoded = encodeURIComponent(String(str || ''));
        const bytes = [];
        for (let i = 0; i < encoded.length; i += 1) {
          if (encoded[i] === '%') {
            bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
            i += 2;
          } else {
            bytes.push(encoded.charCodeAt(i));
          }
        }
        return new Uint8Array(bytes);
      }

      function bytesToUtf8(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i += 1) {
          s += `%${bytes[i].toString(16).padStart(2, '0')}`;
        }
        try {
          return decodeURIComponent(s);
        } catch {
          return String.fromCharCode.apply(null, Array.from(bytes));
        }
      }

      function bytesToHex(bytes) {
        let out = '';
        for (let i = 0; i < bytes.length; i += 1) {
          out += bytes[i].toString(16).padStart(2, '0');
        }
        return out;
      }

      function hexToBytes(hex) {
        const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
        const out = new Uint8Array(Math.floor(clean.length / 2));
        for (let i = 0; i < out.length; i += 1) {
          out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
        }
        return out;
      }

      function bytesToBase64(bytes) {
        if (typeof btoa === 'function') {
          let bin = '';
          for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
          return btoa(bin);
        }
        return '';
      }

      function base64ToBytes(b64) {
        if (typeof atob === 'function') {
          const bin = atob(String(b64 || '').trim());
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
          return out;
        }
        return new Uint8Array(0);
      }

      return {
        from(input, encoding) {
          if (input instanceof Uint8Array) return new Uint8Array(input);
          if (Array.isArray(input)) return new Uint8Array(input);
          const enc = String(encoding || 'utf8').toLowerCase();
          if (enc === 'hex') return hexToBytes(input);
          if (enc === 'base64') return base64ToBytes(input);
          return utf8ToBytes(String(input || ''));
        },
        bufToString(buf, format) {
          const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf || 0);
          const fmt = String(format || 'utf8').toLowerCase();
          if (fmt === 'hex') return bytesToHex(bytes);
          if (fmt === 'base64') return bytesToBase64(bytes);
          return bytesToUtf8(bytes);
        },
      };
    }

    function encodeFormBody(obj) {
      if (!obj || typeof obj !== 'object') return '';
      return Object.keys(obj)
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(obj[k] == null ? '' : obj[k]))}`)
        .join('&');
    }

    function createSandboxedLxRuntime(scriptRecord) {
      const EVENT_NAMES = {
        request: 'request',
        inited: 'inited',
        updateAlert: 'updateAlert',
      };
      const handlers = {};
      let initedInfo = {
        openDevTools: false,
        status: false,
        sources: {},
      };
      let lastError = '';
      const bufferUtil = makePureBufferPolyfill();

      const lx = {
        EVENT_NAMES,
        version: '2.0.0',
        env: 'desktop',
        currentScriptInfo: {
          name: scriptRecord.name,
          description: scriptRecord.description,
          version: scriptRecord.version,
          author: scriptRecord.author,
          homepage: scriptRecord.homepage,
          rawScript: scriptRecord.code,
        },
        on(eventName, handler) {
          if (typeof handler === 'function') {
            handlers[String(eventName)] = handler;
          }
        },
        send(eventName, data) {
          if (eventName === EVENT_NAMES.inited && data && typeof data === 'object') {
            initedInfo = {
              openDevTools: Boolean(data.openDevTools),
              status: data.status !== false,
              sources: (data.sources && typeof data.sources === 'object') ? data.sources : {},
            };
          }
          return Promise.resolve();
        },
        request(url, options, callback) {
          const opts = (typeof options === 'function' ? {} : options) || {};
          const cb = typeof options === 'function' ? options : callback;
          const method = String(opts.method || 'GET').toUpperCase();
          const headers = { ...(opts.headers || {}) };
          let body;
          if (opts.formUrlEncoded && typeof opts.formUrlEncoded === 'object') {
            body = encodeFormBody(opts.formUrlEncoded);
            if (!headers['Content-Type'] && !headers['content-type']) {
              headers['Content-Type'] = 'application/x-www-form-urlencoded';
            }
          } else if (opts.form && typeof opts.form === 'object') {
            body = encodeFormBody(opts.form);
            if (!headers['Content-Type'] && !headers['content-type']) {
              headers['Content-Type'] = 'application/x-www-form-urlencoded';
            }
          } else if (opts.body !== undefined) {
            if (typeof opts.body === 'object' && opts.body !== null) {
              body = JSON.stringify(opts.body);
              if (!headers['Content-Type'] && !headers['content-type']) {
                headers['Content-Type'] = 'application/json';
              }
            } else {
              body = String(opts.body);
            }
          }

          let cancelled = false;
          const timeoutMs = Math.max(3000, Math.min(20000, Number(opts.timeout) || 10000));
          ctx.http
            .request({
              method,
              url: String(url || '').trim(),
              headers,
              body,
              connectTimeoutMs: Math.min(timeoutMs, 8000),
              readTimeoutMs: timeoutMs,
            })
            .then((res) => {
              if (cancelled || typeof cb !== 'function') return;
              const rawBody = String((res && res.body) || '');
              let parsedBody = rawBody;
              const trimmed = rawBody.trim();
              if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
                try {
                  parsedBody = JSON.parse(trimmed);
                } catch {
                  parsedBody = rawBody;
                }
              }
              const respObj = {
                statusCode: Number((res && res.status) || 200),
                headers: (res && res.headers) || {},
                body: parsedBody,
                raw: rawBody,
              };
              cb(null, respObj, parsedBody);
            })
            .catch((err) => {
              if (cancelled || typeof cb !== 'function') return;
              cb(err instanceof Error ? err : new Error(String(err || 'Network error')), null, null);
            });

          return () => {
            cancelled = true;
          };
        },
        utils: {
          buffer: bufferUtil,
          crypto: {
            md5(str) {
              if (ctx.crypto && typeof ctx.crypto.md5 === 'function') {
                return ctx.crypto.md5(String(str || ''));
              }
              return '';
            },
            randomBytes(size) {
              const n = Math.max(0, Math.min(256, Number(size) || 16));
              const out = new Uint8Array(n);
              for (let i = 0; i < n; i += 1) {
                out[i] = Math.floor(Math.random() * 256);
              }
              return out;
            },
            aesEncrypt(buffer, mode, key, iv) {
              if (ctx.crypto && typeof ctx.crypto.aesEncrypt === 'function') {
                return ctx.crypto.aesEncrypt(buffer, mode, key, iv);
              }
              return bufferUtil.from(buffer);
            },
          },
          zlib: {
            inflate(buf) {
              return Promise.resolve(bufferUtil.from(buf));
            },
            deflate(buf) {
              return Promise.resolve(bufferUtil.from(buf));
            },
          },
        },
      };

      try {
        const sandboxGlobal = {
          lx,
          console: {
            log: (...args) => ctx.log.info(`[LX:${scriptRecord.name}] ${args.map(String).join(' ')}`),
            warn: (...args) => ctx.log.warn(`[LX:${scriptRecord.name}] ${args.map(String).join(' ')}`),
            error: (...args) => ctx.log.error(`[LX:${scriptRecord.name}] ${args.map(String).join(' ')}`),
          },
          setTimeout,
          clearTimeout,
          Promise,
          JSON,
          Math,
          Date,
          URL,
          URLSearchParams,
          encodeURIComponent,
          decodeURIComponent,
          Uint8Array,
          Map,
          Set,
          RegExp,
          Error,
          Array,
          Object,
          String,
          Number,
          Boolean,
          parseInt,
          parseFloat,
          isNaN,
          isFinite,
        };
        if (typeof atob === 'function') sandboxGlobal.atob = atob;
        if (typeof btoa === 'function') sandboxGlobal.btoa = btoa;
        sandboxGlobal.globalThis = sandboxGlobal;
        sandboxGlobal.window = sandboxGlobal;
        sandboxGlobal.self = sandboxGlobal;

        const runner = new Function(
          'lx',
          'globalThis',
          'window',
          'self',
          `"use strict";\n${scriptRecord.code}`,
        );
        runner(lx, sandboxGlobal, sandboxGlobal, sandboxGlobal);
      } catch (err) {
        lastError = (err && err.message) ? err.message : String(err || '脚本初始化异常');
        ctx.log.warn(`LX script init failed (${scriptRecord.name}): ${lastError}`);
      }

      return {
        record: scriptRecord,
        get status() {
          return Boolean(!lastError && typeof handlers[EVENT_NAMES.request] === 'function');
        },
        get sources() {
          return initedInfo.sources || {};
        },
        get error() {
          return lastError;
        },
        async requestMusicUrl(source, lxQuality, musicInfo) {
          const fn = handlers[EVENT_NAMES.request];
          if (typeof fn !== 'function') return '';
          const result = await fn({
            source,
            action: 'musicUrl',
            info: {
              type: lxQuality,
              musicInfo,
            },
          });
          if (!result) return '';
          if (typeof result === 'object') {
            // Reject DRM-encrypted QMC/MFLAC/MGG payloads carrying `ekey` so standard players
            // never attempt to play raw encrypted streams and can fall through to playable FLAC/320k.
            const ekey = typeof result.ekey === 'string'
              ? result.ekey.trim()
              : typeof result.eKey === 'string'
                ? result.eKey.trim()
                : '';
            if (ekey.length > 0 || result.encrypted === true || result.protectedStream === true) {
              return '';
            }
          }
          const url = typeof result === 'string' ? result.trim() : String((result && result.url) || '').trim();
          if (!/^https?:\/\//i.test(url)) return '';
          if (/\.(?:mflac0?|mgg[01]?|mmp[34]|qmc(?:flac|ogg|[023])|kgm|kgg|vpr|ncm)(?:[?#]|$)/i.test(url)) {
            return '';
          }
          return url;
        },
      };
    }

    function rebuildRuntimes() {
      runtimes.clear();
      if (!state.disclaimerAccepted) return;
      for (const sc of state.scripts) {
        if (!sc.enabled) continue;
        runtimes.set(sc.id, createSandboxedLxRuntime(sc));
      }
    }

    rebuildRuntimes();

    function mapQualityOrder(preferred) {
      if (preferred === 'high') return ['hires', 'flac24bit', 'master', 'atmos', 'flac', '320k', '128k'];
      if (preferred === 'flac') return ['flac', 'flac24bit', '320k', '128k'];
      if (preferred === '320') return ['320k', '128k'];
      return ['128k'];
    }

    function lxQualityToMelune(lxQ) {
      const q = String(lxQ || '').toLowerCase();
      if (q === 'flac24bit' || q === 'hires' || q === 'master' || q === 'atmos' || q === 'atmos_plus' || q === 'flac_24bit') {
        return 'high';
      }
      if (q === 'flac') return 'flac';
      if (q === '320k') return '320';
      return '128';
    }

    function formatLxSinger(song) {
      if (song && Array.isArray(song.artists) && song.artists.length > 0) {
        const joined = song.artists
          .map((a) => String((a && a.name) || '').trim())
          .filter(Boolean)
          .join('、');
        if (joined) return joined;
      }
      const raw = String((song && song.artist) || '').trim();
      if (!raw) return '';
      return raw.replace(/\s*[/／,，&]\s*/g, '、');
    }

    function buildLxTypes(song, sourceCode) {
      const typesObj = {};
      const typesArr = [];
      if (sourceCode === 'kg') {
        const h128 = String((song && song.hash) || '').trim();
        const h320 = String((song && song.hash320) || '').trim();
        const hFlac = String((song && song.hashFlac) || '').trim();
        const hHigh = String((song && song.hashHigh) || '').trim();
        const addKgType = (key, hashVal) => {
          if (!hashVal) return;
          typesObj[key] = { size: '', hash: hashVal };
          typesArr.push({ type: key, size: '', hash: hashVal });
        };
        addKgType('128k', h128);
        addKgType('320k', h320);
        addKgType('flac', hFlac);
        if (hHigh) {
          addKgType('flac24bit', hHigh);
          addKgType('hires', hHigh);
          addKgType('master', hHigh);
        }
        return { _types: typesObj, types: typesArr };
      }
      const stdQualities = ['128k', '320k', 'flac', 'flac24bit', 'hires', 'master'];
      for (let i = 0; i < stdQualities.length; i += 1) {
        const key = stdQualities[i];
        typesObj[key] = { size: '' };
        typesArr.push({ type: key, size: '' });
      }
      return { _types: typesObj, types: typesArr };
    }

    function buildLxMusicInfo(song, sourceCode) {
      const rawId = String((song && song.id) || '').trim();
      const cleanId = rawId.replace(/^(?:ncm|qqm|qishui|kw|mg)_/i, '');
      const hash = String((song && song.hash) || '').trim();
      const durationSec = Math.max(0, Math.round(Number((song && song.duration) || 0)));
      const min = Math.floor(durationSec / 60);
      const sec = String(durationSec % 60).padStart(2, '0');
      const primaryId = sourceCode === 'kg' && hash ? hash : cleanId || hash;
      const builtTypes = buildLxTypes(song, sourceCode);
      const mixSongId = song && song.mixSongId ? String(song.mixSongId) : '';
      return {
        id: primaryId,
        songmid: primaryId,
        strMediaMid: primaryId,
        songId: mixSongId || primaryId,
        hash: hash || undefined,
        name: String((song && song.title) || '').trim(),
        singer: formatLxSinger(song),
        albumName: String((song && song.album) || '').trim(),
        albumId: song && song.albumId ? String(song.albumId) : '',
        interval: durationSec > 0 ? `${min}:${sec}` : '',
        source: sourceCode,
        _types: builtTypes._types,
        types: builtTypes.types,
      };
    }

    function resolveCandidateSourcesForSong(song, declaredSources) {
      const declared = Object.keys(declaredSources || {}).filter((k) => {
        const cfg = declaredSources[k];
        return !cfg || !Array.isArray(cfg.actions) || cfg.actions.includes('musicUrl');
      });
      if (!declared.length) return [];
      const rawId = String((song && song.id) || '');
      const preferred = [];
      if (song && song.hash && declared.includes('kg')) preferred.push('kg');
      if (rawId.startsWith('ncm_') && declared.includes('wy')) preferred.push('wy');
      if (rawId.startsWith('qqm_') && declared.includes('tx')) preferred.push('tx');
      if (rawId.startsWith('qishui_') && declared.includes('qs')) preferred.push('qs');
      return preferred;
    }

    async function resolveViaRuntime(rt, song, preferredQuality) {
      if (!rt || !rt.status) return null;
      const candidateSources = resolveCandidateSourcesForSong(song, rt.sources);
      if (!candidateSources.length) return null;
      const desiredOrder = mapQualityOrder(preferredQuality);
      for (const srcCode of candidateSources) {
        const cfg = rt.sources[srcCode] || {};
        const supported = Array.isArray(cfg.qualitys) && cfg.qualitys.length ? cfg.qualitys : ['128k', '320k', 'flac'];
        const tryQualities = desiredOrder.filter((q) => supported.includes(q));
        const finalQualities = tryQualities.length ? tryQualities : [supported[0]];
        const musicInfo = buildLxMusicInfo(song, srcCode);
        for (const lxQ of finalQualities) {
          try {
            const url = await rt.requestMusicUrl(srcCode, lxQ, musicInfo);
            if (url) {
              return {
                url,
                quality: lxQualityToMelune(lxQ),
                sourceTag: `自定义源 · ${rt.record.name}`,
                sourcePlatform: srcCode === 'wy' ? 'netease' : `lx-${srcCode}`,
                externalId: srcCode === 'wy' ? String(musicInfo.songmid || '') : undefined,
              };
            }
          } catch {
            // try next quality/source
          }
        }
      }
      return null;
    }

    async function importScriptCode(rawCode, sourceUrl = '') {
      if (!state.disclaimerAccepted) {
        ctx.ui.toast('请先阅读并确认空壳适配器免责声明');
        return false;
      }
      const code = String(rawCode || '').replace(/^\uFEFF/, '').trim();
      if (!code) {
        ctx.ui.toast('请先粘贴或选择自定义音源脚本源码');
        return false;
      }
      if (code.length > MAX_SCRIPT_CHARS) {
        ctx.ui.toast('脚本体积超过 2MB 安全上限，请精简后再导入');
        return false;
      }
      const meta = parseScriptHeader(code);
      const id = `lx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const record = {
        id,
        name: meta.name,
        version: meta.version,
        author: meta.author,
        description: meta.description,
        homepage: meta.homepage,
        sourceUrl: String(sourceUrl || '').trim(),
        code,
        enabled: true,
        addedAt: Date.now(),
      };
      const probe = createSandboxedLxRuntime(record);
      if (probe.error) {
        ctx.ui.toast(`脚本初始化失败：${probe.error}`, 3600);
        return false;
      }
      if (!probe.status) {
        ctx.ui.toast('脚本未注册 lx.on("request") 音源解析器，请确认是有效的 LX v2 音源脚本', 3600);
        return false;
      }
      state.scripts = [record, ...state.scripts].slice(0, MAX_SCRIPTS);
      await saveState();
      rebuildRuntimes();
      activeTab = 'scripts';
      codeInput = '';
      urlInput = '';
      const srcList = Object.keys(probe.sources || {}).join('/') || '未知';
      ctx.ui.haptic('success');
      ctx.ui.toast(`已导入「${record.name}」v${record.version}（支持平台：${srcList}）`, 3200);
      ctx.ui.refreshPanel();
      return true;
    }

    async function importScriptFromUrl(rawUrl) {
      if (!state.disclaimerAccepted) {
        ctx.ui.toast('请先阅读并确认空壳适配器免责声明');
        return;
      }
      const url = String(rawUrl || '').trim();
      if (!/^https?:\/\/[^\s]+$/i.test(url)) {
        ctx.ui.toast('请输入有效的 http(s):// 脚本直链');
        return;
      }
      importing = true;
      ctx.ui.refreshPanel();
      try {
        const res = await ctx.http.request({
          method: 'GET',
          url,
          headers: {
            'User-Agent': 'MELUNE-CustomSourceAdapter/1.1',
            Accept: '*/*',
          },
          connectTimeoutMs: 12000,
          readTimeoutMs: 25000,
        });
        const status = Number((res && res.status) || 0);
        const body = String((res && res.body) || '');
        if (status >= 400 || !body.trim()) {
          throw new Error(`HTTP ${status || '网络错误'}`);
        }
        await importScriptCode(body, url);
      } catch (err) {
        ctx.ui.toast(`拉取脚本失败：${(err && err.message) || '请检查链接是否可访问'}`, 3500);
      } finally {
        importing = false;
        ctx.ui.refreshPanel();
      }
    }

    function isHttpScriptUrl(u) {
      return /^https?:\/\/[^\s]+$/i.test(String(u || '').trim());
    }

    function appendCacheBuster(rawUrl) {
      const clean = String(rawUrl || '').trim();
      const sep = clean.indexOf('?') >= 0 ? '&' : '?';
      return `${clean}${sep}_melune_t=${Date.now()}`;
    }

    function buildPinTrackKey(song) {
      const hash = String((song && song.hash) || '').trim().toLowerCase();
      if (hash) return `hash:${hash}`;
      const id = String((song && song.id) || '').trim().toLowerCase();
      if (id) return `id:${id}`;
      return '';
    }

    async function updateScriptFromUrl(scriptId, options) {
      const silent = Boolean(options && options.silent);
      const target = state.scripts.find((s) => s.id === scriptId);
      if (!target || !isHttpScriptUrl(target.sourceUrl)) {
        if (!silent) ctx.ui.toast('该脚本非链接导入，请重新选择本地文件或链接导入');
        return { ok: false, changed: false };
      }
      updatingScriptId = scriptId;
      ctx.ui.refreshPanel();
      try {
        const res = await ctx.http.request({
          method: 'GET',
          url: appendCacheBuster(target.sourceUrl),
          headers: {
            'User-Agent': 'MELUNE-CustomSourceAdapter/1.2',
            Accept: '*/*',
            'Cache-Control': 'no-cache',
          },
          connectTimeoutMs: 12000,
          readTimeoutMs: 25000,
        });
        const status = Number((res && res.status) || 0);
        const body = String((res && res.body) || '').replace(/^\uFEFF/, '').trim();
        if (status >= 400 || !body) {
          throw new Error(`HTTP ${status || '网络错误'}`);
        }
        if (body.length > MAX_SCRIPT_CHARS) {
          throw new Error('远端脚本超过 2MB 体积上限');
        }
        const meta = parseScriptHeader(body);
        const nextRecord = {
          ...target,
          name: meta.name,
          version: meta.version,
          author: meta.author,
          description: meta.description,
          homepage: meta.homepage,
          code: body,
          updatedAt: Date.now(),
        };
        const probe = createSandboxedLxRuntime(nextRecord);
        if (probe.error) {
          throw new Error(`新脚本初始化失败：${probe.error}`);
        }
        if (!probe.status) {
          throw new Error('远端内容不是有效的 LX v2 音源脚本');
        }
        const changed = body !== target.code || meta.version !== target.version;
        state.scripts = state.scripts.map((s) => (s.id === scriptId ? nextRecord : s));
        await saveState();
        rebuildRuntimes();
        if (!silent) {
          ctx.ui.haptic('success');
          if (changed) {
            ctx.ui.toast(`已更新「${nextRecord.name}」v${target.version} -> v${nextRecord.version}`, 3200);
          } else {
            ctx.ui.toast(`「${nextRecord.name}」已是最新脚本 (v${nextRecord.version})`, 2600);
          }
        }
        return { ok: true, changed, prevVersion: target.version, nextVersion: nextRecord.version };
      } catch (err) {
        if (!silent) {
          ctx.ui.toast(`更新「${target.name}」失败：${(err && err.message) || '网络异常'}`, 3500);
        }
        return { ok: false, changed: false };
      } finally {
        updatingScriptId = '';
        ctx.ui.refreshPanel();
      }
    }

    async function updateAllUrlScripts() {
      const targets = state.scripts.filter((s) => isHttpScriptUrl(s.sourceUrl));
      if (!targets.length || updatingAll) {
        ctx.ui.toast('当前没有可在线更新的链接导入脚本');
        return;
      }
      updatingAll = true;
      ctx.ui.refreshPanel();
      let updatedCount = 0;
      let okCount = 0;
      try {
        for (let i = 0; i < targets.length; i += 1) {
          const r = await updateScriptFromUrl(targets[i].id, { silent: true });
          if (r.ok) okCount += 1;
          if (r.changed) updatedCount += 1;
        }
        ctx.ui.haptic('success');
        if (updatedCount > 0) {
          ctx.ui.toast(`已检查 ${targets.length} 个脚本，成功更新 ${updatedCount} 个`, 3200);
        } else if (okCount > 0) {
          ctx.ui.toast(`已检查 ${okCount} 个链接脚本，全部为最新版本`, 2800);
        } else {
          ctx.ui.toast('脚本源暂时无法访问，请检查网络或代理后重试', 3200);
        }
      } finally {
        updatingAll = false;
        ctx.ui.refreshPanel();
      }
    }

    ctx.registerAudioResolver({
      id: 'melune-lx-source-adapter',
      label: '自定义音源脚本适配器',
      async getPinned(song) {
        const key = buildPinTrackKey(song);
        if (!key || !state.pinnedMap) return null;
        return state.pinnedMap[key] || null;
      },
      async pin(song, candidate, resolvedUrl, headers) {
        const key = buildPinTrackKey(song);
        if (!key || !candidate) return;
        if (!state.pinnedMap || typeof state.pinnedMap !== 'object') state.pinnedMap = {};
        state.pinnedMap[key] = {
          trackKey: key,
          channel: candidate.channel || 'external',
          channelLabel: candidate.channelLabel || '自定义音源',
          provider: candidate.provider || 'custom',
          sourcePlatform: candidate.sourcePlatform || '',
          externalId: candidate.externalId || '',
          hash: candidate.hash || '',
          title: candidate.title || (song && song.title) || '',
          artist: candidate.artist || (song && song.artist) || '',
          quality: candidate.quality || '320',
          url: resolvedUrl || '',
          headers: headers || undefined,
          urlCachedAt: Date.now(),
          candidate,
        };
        const keys = Object.keys(state.pinnedMap);
        if (keys.length > 150) {
          delete state.pinnedMap[keys[0]];
        }
        await saveState();
      },
      async unpin(song) {
        const key = buildPinTrackKey(song);
        if (!key || !state.pinnedMap || !state.pinnedMap[key]) return;
        delete state.pinnedMap[key];
        await saveState();
      },
      async searchCandidates(song, quality) {
        if (!state.disclaimerAccepted || !state.enableAsAudioSource || !runtimes.size) return [];
        const cands = [];
        for (const rt of runtimes.values()) {
          if (!rt.status) continue;
          const srcs = resolveCandidateSourcesForSong(song, rt.sources);
          for (const srcCode of srcs) {
            const candId = `external:lx-adapter:${rt.record.id}:${srcCode}:${String(song.hash || song.id || '')}`;
            rememberCandidateSong(candId, song);
            cands.push({
              id: candId,
              channel: 'external',
              channelLabel: `自定义源 · ${rt.record.name}`,
              provider: 'custom',
              sourcePlatform: `lx-adapter:${rt.record.id}:${srcCode}`,
              externalId: String(song.hash || song.id || ''),
              title: song.title || '',
              artist: song.artist || '',
              album: song.album || '',
              duration: song.duration || 0,
              quality: quality || '320',
              score: 0.9,
            });
          }
        }
        return cands;
      },
      async resolveCandidate(cand, quality) {
        if (!state.disclaimerAccepted || !cand || !String(cand.sourcePlatform || '').startsWith('lx-adapter:')) {
          return null;
        }
        const parts = String(cand.sourcePlatform).split(':');
        const scriptId = parts[1] || '';
        const srcCode = parts[2] || '';
        const rt = runtimes.get(scriptId);
        if (!rt || !rt.status) return null;
        const desiredOrder = mapQualityOrder(quality);
        const cfg = rt.sources[srcCode] || {};
        const supported = Array.isArray(cfg.qualitys) && cfg.qualitys.length ? cfg.qualitys : ['128k', '320k', 'flac'];
        const tryQualities = desiredOrder.filter((q) => supported.includes(q));
        const finalQualities = tryQualities.length ? tryQualities : [supported[0]];
        const cachedSong = candidateSongCache.get(cand.id) || null;
        const musicInfo = buildLxMusicInfo(
          cachedSong || {
            id: cand.externalId,
            hash: srcCode === 'kg' ? cand.externalId : '',
            title: cand.title,
            artist: cand.artist,
            album: cand.album,
            duration: cand.duration,
          },
          srcCode,
        );
        for (const lxQ of finalQualities) {
          try {
            const url = await rt.requestMusicUrl(srcCode, lxQ, musicInfo);
            if (url) {
              return {
                url,
                quality: lxQualityToMelune(lxQ),
                sourceTag: `自定义源 · ${rt.record.name}`,
              };
            }
          } catch {
            // continue
          }
        }
        return null;
      },
      async resolveFallback(song, quality) {
        if (!state.disclaimerAccepted || !state.enableAsAudioSource || !runtimes.size) return null;
        for (const rt of runtimes.values()) {
          const hit = await resolveViaRuntime(rt, song, quality);
          if (hit && hit.url) return hit;
        }
        return null;
      },
    });

    ctx.registerPanel({
      title: '自定义音源脚本适配器',
      subtitle: '纯空壳 LX 协议兼容层 · 零内置源',
      render() {
        const activeCount = Array.from(runtimes.values()).filter((r) => r.status).length;
        const sections = [];

        if (!state.disclaimerAccepted) {
          sections.push({
            blocks: [
              {
                type: 'hero-banner',
                compact: true,
                title: '纯空壳自定义音源协议适配器',
                subtitle:
                  '本插件仅为开源协议运行时兼容层，不内置、不提供、不推荐任何第三方音源脚本或音频接口。您自行导入的外部脚本完全由您个人承担合规责任。',
                badge: '纯空壳 · 零内置源',
                tone: 'slate',
              },
              {
                type: 'button-row',
                buttons: [
                  {
                    id: 'lxAcceptDisclaimer',
                    label: '我已知晓并启用空壳适配器',
                    action: 'acceptDisclaimer',
                    variant: 'primary',
                  },
                ],
              },
            ],
          });
          return { displayMode: 'page', sections };
        }

        sections.push({
          blocks: [
            {
              type: 'segmented',
              id: 'lxTab',
              value: activeTab,
              action: 'switchTab',
              options: [
                { id: 'scripts', label: `已导入脚本 (${state.scripts.length})` },
                { id: 'import', label: '导入脚本' },
                { id: 'about', label: '协议与设置' },
              ],
            },
          ],
        });

        if (activeTab === 'scripts') {
          const urlScriptCount = state.scripts.filter((s) => isHttpScriptUrl(s.sourceUrl)).length;
          sections.push({
            blocks: [
              {
                type: 'hero-banner',
                compact: true,
                title: activeCount > 0 ? `已就绪 ${activeCount} 个自定义脚本` : '尚未导入任何自定义脚本',
                subtitle:
                  activeCount > 0
                    ? '已接入弥音统一「音源优先级」、「单曲锁源」与「换源」链路；链接导入的脚本支持一键热更新。'
                    : '本插件默认纯空壳，请切换到「导入脚本」页自行粘贴源码或输入脚本链接。',
                badge: state.enableAsAudioSource ? '解析通道开启' : '解析已暂停',
                tone: activeCount > 0 ? 'indigo' : 'slate',
                primaryAction: { label: '导入新脚本', action: 'switchTab', payload: { value: 'import' } },
              },
            ],
          });

          if (urlScriptCount > 0) {
            sections.push({
              blocks: [
                {
                  type: 'button-row',
                  buttons: [
                    {
                      id: 'lxUpdateAllScripts',
                      label: updatingAll ? '正在检查脚本更新…' : `一键更新全部链接脚本 (${urlScriptCount})`,
                      action: 'updateAllScripts',
                      variant: 'primary',
                    },
                  ],
                },
              ],
            });
          }

          if (state.scripts.length > 0) {
            for (const sc of state.scripts) {
              const rt = runtimes.get(sc.id);
              const declaredKeys = rt ? Object.keys(rt.sources || {}) : [];
              const hasRemoteUrl = isHttpScriptUrl(sc.sourceUrl);
              const statusText = !sc.enabled
                ? '已停用'
                : rt && rt.status
                  ? `运行中 · 平台 ${declaredKeys.join('/') || '通用'}`
                  : `异常：${(rt && rt.error) || '未初始化'}`;
              const buttons = [
                {
                  id: `toggle_${sc.id}`,
                  label: sc.enabled ? '停用脚本' : '启用脚本',
                  action: 'toggleScript',
                  payload: { id: sc.id },
                  variant: sc.enabled ? 'secondary' : 'primary',
                },
              ];
              if (hasRemoteUrl) {
                buttons.push({
                  id: `update_${sc.id}`,
                  label: updatingScriptId === sc.id ? '更新中…' : '检查更新',
                  action: 'updateScript',
                  payload: { id: sc.id },
                  variant: 'secondary',
                });
              }
              buttons.push({
                id: `remove_${sc.id}`,
                label: '删除',
                action: 'deleteScript',
                payload: { id: sc.id },
                variant: 'danger',
              });
              sections.push({
                title: `${sc.name} v${sc.version}`,
                blocks: [
                  {
                    type: 'notice',
                    tone: sc.enabled && rt && rt.status ? 'success' : 'warning',
                    text: `${statusText} · 作者：${sc.author}${sc.description ? ` · ${sc.description}` : ''}`,
                  },
                  {
                    type: 'button-row',
                    buttons,
                  },
                ],
              });
            }
          }
        } else if (activeTab === 'import') {
          sections.push({
            title: '方式一：从本地文件导入（支持 .js / .txt / .lx / 无后缀脚本，上限 2MB）',
            blocks: [
              {
                type: 'file-picker',
                id: 'lxLocalFileImport',
                label: '选择本地自定义音源脚本文件',
                sub: '支持 .js / .txt / 聆澜等任意文本后缀，零后缀限制',
                buttonLabel: importing ? '导入中…' : '选择本地脚本文件',
                accept: '.js,.txt,.lx,.cjs,.mjs,*/*',
                action: 'importFile',
              },
            ],
          });
          sections.push({
            title: '方式二：从用户自定义链接导入（不限 .js 后缀）',
            blocks: [
              {
                type: 'text-input',
                id: 'lxScriptUrlInput',
                label: '自定义脚本 URL（支持任意直链与非 .js 后缀）',
                placeholder: 'https://example.com/your-custom-source',
                value: urlInput,
                action: 'importUrl',
                submitLabel: importing ? '拉取中…' : '拉取并导入',
                clearable: true,
              },
            ],
          });
          sections.push({
            title: '方式三：直接粘贴自定义脚本源码',
            blocks: [
              {
                type: 'text-input',
                id: 'lxScriptCodeInput',
                label: '粘贴标准 globalThis.lx v2 协议脚本源码',
                placeholder: '// @name ...\n// @version ...\nconst { EVENT_NAMES, on, send, request } = globalThis.lx; ...',
                value: codeInput,
                action: 'importCode',
                submitLabel: '校验并导入',
                clearable: true,
              },
              {
                type: 'notice',
                tone: 'info',
                text: '安全提示：所有用户脚本仅在隔离沙箱中运行，仅开放 lx.request / lx.utils.buffer / lx.utils.crypto 接口，无法读取您的酷狗登录凭证。',
              },
            ],
          });
        } else {
          sections.push({
            title: '运行开关与合规说明',
            blocks: [
              {
                type: 'button-row',
                buttons: [
                  {
                    id: 'lxToggleSource',
                    label: state.enableAsAudioSource ? '停用全局音源解析' : '启用全局音源解析',
                    action: 'toggleEnableSource',
                    variant: state.enableAsAudioSource ? 'secondary' : 'primary',
                  },
                  {
                    id: 'lxClearAll',
                    label: '清空全部脚本',
                    action: 'clearAllScripts',
                    variant: 'danger',
                  },
                ],
              },
              {
                type: 'notice',
                tone: 'info',
                text: '支持协议：LX-Music Custom Source v2（EVENT_NAMES.inited / EVENT_NAMES.request / musicUrl，自动映射 kg/wy/tx 平台与 128k/320k/flac/flac24bit 音质）。本插件不附带任何内置音源。',
              },
            ],
          });
        }

        return { displayMode: 'page', sections };
      },

      async onAction(action, payload) {
        if (action === 'acceptDisclaimer') {
          state.disclaimerAccepted = true;
          await saveState();
          rebuildRuntimes();
          ctx.ui.haptic('success');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'switchTab' && payload && payload.value) {
          activeTab = String(payload.value);
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'importUrl') {
          urlInput = String((payload && payload.value) || '');
          await importScriptFromUrl(urlInput);
          return;
        }
        if (action === 'importCode') {
          codeInput = String((payload && payload.value) || '');
          await importScriptCode(codeInput, '');
          return;
        }
        if (action === 'importFile') {
          const content = String((payload && payload.content) || '');
          const fileName = String((payload && payload.fileName) || 'local-script');
          if (!content.trim()) {
            ctx.ui.toast('所选文件内容为空，请重新选择');
            return;
          }
          await importScriptCode(content, `local://${fileName}`);
          return;
        }
        if (action === 'updateScript' && payload && payload.id) {
          await updateScriptFromUrl(String(payload.id));
          return;
        }
        if (action === 'updateAllScripts') {
          await updateAllUrlScripts();
          return;
        }
        if (action === 'toggleScript' && payload && payload.id) {
          const id = String(payload.id);
          state.scripts = state.scripts.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s));
          await saveState();
          rebuildRuntimes();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'deleteScript' && payload && payload.id) {
          const id = String(payload.id);
          state.scripts = state.scripts.filter((s) => s.id !== id);
          await saveState();
          rebuildRuntimes();
          ctx.ui.toast('已删除自定义脚本');
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'toggleEnableSource') {
          state.enableAsAudioSource = !state.enableAsAudioSource;
          await saveState();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'clearAllScripts') {
          state.scripts = [];
          await saveState();
          rebuildRuntimes();
          ctx.ui.toast('已清空全部自定义脚本');
          ctx.ui.refreshPanel();
        }
      },
    });
  },
});
