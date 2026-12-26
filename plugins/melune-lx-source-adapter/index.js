/* global defineMelunePlugin */
// Pure Empty-Shell Custom Source Script Adapter (melune-ext/v1, strict ES2019)
// Compliance Notice: Contains ZERO built-in third-party audio sources, URLs, or scripts.
// Users must explicitly acknowledge third-party script responsibility and import their own scripts.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var STORAGE_KEY = 'lx_adapter.state.v1';
    var MAX_SCRIPTS = 8;
    var MAX_SCRIPT_CHARS = 2000000;
    var MAX_CANDIDATE_SONG_CACHE = 200;
    var MAX_CROSS_MATCH_CACHE = 200;
    var CROSS_MATCH_TTL_MS = 30 * 60 * 1000;
    var CROSS_MATCH_MISS_TTL_MS = 5 * 60 * 1000;
    var ASYNC_INIT_TIMEOUT_MS = 1500;
    var DESKTOP_UA =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    var SEARCHABLE_PLATFORMS = ['tx', 'kw', 'wy', 'kg', 'mg'];

    function safeLog(level, message) {
      try {
        if (typeof ctx.log === 'function') {
          var lv = level === 'error' || level === 'warn' ? level : 'info';
          ctx.log(lv, String(message || ''));
        }
      } catch (_e) {
        // ignore logging failure
      }
    }

    function safeJsonStringify(val) {
      try {
        return JSON.stringify(val);
      } catch (_e) {
        return String(val);
      }
    }

    var state = {
      disclaimerAccepted: false,
      enableAsAudioSource: true,
      scripts: [], // [{ id, name, version, author, description, homepage, sourceUrl, code, enabled, addedAt, updatedAt }]
      pinnedMap: {}, // { [trackKey]: PinnedSource }
    };

    try {
      var saved = await ctx.storage.get(STORAGE_KEY, null);
      if (saved && typeof saved === 'object') {
        state = {
          disclaimerAccepted: Boolean(saved.disclaimerAccepted),
          enableAsAudioSource: saved.enableAsAudioSource !== false,
          scripts: Array.isArray(saved.scripts)
            ? saved.scripts.filter(function (s) {
                return Boolean(s && typeof s.code === 'string');
              })
            : [],
          pinnedMap:
            saved.pinnedMap && typeof saved.pinnedMap === 'object' && !Array.isArray(saved.pinnedMap)
              ? saved.pinnedMap
              : {},
        };
      }
    } catch (_e) {
      // use clean empty default
    }

    var urlInput = '';
    var codeInput = '';
    var importing = false;
    var updatingScriptId = '';
    var updatingAll = false;
    var testingScriptId = '';
    var testResults = {}; // { [scriptId]: { ok, latencyMs, message, testedAt } }
    var activeTab = 'scripts'; // 'scripts' | 'import' | 'about'
    var lastObservedSong = null;

    // Compiled script runtime instances keyed by script.id
    var runtimes = new Map();
    // Bounded cache of full Song metadata from searchCandidates -> resolveCandidate
    var candidateSongCache = new Map();
    // Bounded LRU cache of cross-platform matched musicInfo (max 200)
    var crossMatchCache = new Map();

    function rememberCandidateSong(candId, song) {
      if (!candId || !song) return;
      if (candidateSongCache.has(candId)) {
        candidateSongCache.delete(candId);
      } else if (candidateSongCache.size >= MAX_CANDIDATE_SONG_CACHE) {
        var oldestKey = candidateSongCache.keys().next().value;
        if (oldestKey !== undefined) candidateSongCache.delete(oldestKey);
      }
      candidateSongCache.set(candId, song);
    }

    function getCrossMatchCache(key) {
      if (!key || !crossMatchCache.has(key)) return null;
      var entry = crossMatchCache.get(key);
      var ttl = entry && entry.miss ? CROSS_MATCH_MISS_TTL_MS : CROSS_MATCH_TTL_MS;
      if (!entry || Date.now() - entry.ts > ttl) {
        crossMatchCache.delete(key);
        return null;
      }
      // Refresh LRU order
      crossMatchCache.delete(key);
      crossMatchCache.set(key, entry);
      return entry;
    }

    function setCrossMatchCache(key, musicInfo) {
      if (!key) return;
      if (crossMatchCache.has(key)) {
        crossMatchCache.delete(key);
      } else if (crossMatchCache.size >= MAX_CROSS_MATCH_CACHE) {
        var oldestKey = crossMatchCache.keys().next().value;
        if (oldestKey !== undefined) crossMatchCache.delete(oldestKey);
      }
      crossMatchCache.set(key, {
        musicInfo: musicInfo || null,
        miss: !musicInfo,
        ts: Date.now(),
      });
    }

    async function saveState() {
      await ctx.storage.set(STORAGE_KEY, state);
    }

    function parseScriptHeader(code) {
      var text = String(code || '');
      function readTag(tag) {
        var re = new RegExp('^\\s*(?:\\/\\/|\\*)?\\s*@' + tag + '\\s+(.+)$', 'mi');
        var m = re.exec(text);
        return m ? m[1].trim() : '';
      }
      return {
        name: readTag('name') || '未命名自定义音源脚本',
        description: readTag('description') || '用户自行导入的自定义音源脚本',
        version: readTag('version') || '1.0.0',
        author: readTag('author') || '第三方作者',
        homepage: readTag('homepage') || '',
      };
    }

    function detectCustomScriptKind(rawCode) {
      var trimmed = String(rawCode || '').replace(/^\uFEFF/, '').trim();
      if (!trimmed) return 'lx';
      if (trimmed.charAt(0) === '{' && trimmed.charAt(trimmed.length - 1) === '}') {
        try {
          var obj = JSON.parse(trimmed);
          if (obj && typeof obj === 'object' && (obj.type === 'http-api' || typeof obj.urlTemplate === 'string')) {
            return 'http-api';
          }
        } catch (_e) {
          // not JSON
        }
      }
      var hasLxHint =
        /\bglobalThis\.lx\b|\bwindow\.lx\b|\blx\.on\s*\(|\blx\.send\s*\(|EVENT_NAMES\.request/.test(trimmed);
      var hasMfHint =
        /\bmodule\.exports\b|\bexports\./.test(trimmed) &&
        (/\bgetMediaSource\b/.test(trimmed) || /\bplatform\s*:/.test(trimmed) || /\bgetLyric\b/.test(trimmed));
      if (hasMfHint && !hasLxHint) return 'musicfree';
      return 'lx';
    }

    function normalizeMediaHeaders(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
      var out = {};
      var count = 0;
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i += 1) {
        var k = String(keys[i] || '').trim();
        var v = raw[keys[i]];
        if (!k || v === undefined || v === null) continue;
        var sv = String(v).trim();
        if (!sv) continue;
        out[k] = sv;
        count += 1;
      }
      return count > 0 ? out : undefined;
    }

    function extractResolvedMediaPayload(result) {
      if (!result) return null;
      if (typeof result === 'object') {
        var ekey =
          typeof result.ekey === 'string'
            ? result.ekey.trim()
            : typeof result.eKey === 'string'
              ? result.eKey.trim()
              : '';
        if (ekey.length > 0 || result.encrypted === true || result.protectedStream === true) {
          return null;
        }
      }
      var url =
        typeof result === 'string'
          ? result.trim()
          : String((result && (result.url || result.src || result.playUrl)) || '').trim();
      if (!/^https?:\/\//i.test(url)) return null;
      if (/\.(?:mflac0?|mgg[01]?|mmp[34]|qmc(?:flac|ogg|[023])|kgm|kgg|vpr|ncm)(?:[?#]|$)/i.test(url)) {
        return null;
      }
      var hdrs = null;
      if (result && typeof result === 'object') {
        hdrs = normalizeMediaHeaders(result.headers || result.header) || {};
        if (result.referer && !hasHeader(hdrs, 'referer')) hdrs.Referer = String(result.referer).trim();
        if (result.userAgent && !hasHeader(hdrs, 'user-agent')) hdrs['User-Agent'] = String(result.userAgent).trim();
        if (result.cookie && !hasHeader(hdrs, 'cookie')) hdrs.Cookie = String(result.cookie).trim();
        if (Object.keys(hdrs).length === 0) hdrs = undefined;
      }
      return { url: url, headers: hdrs };
    }

    function normalizePluginLyricResult(raw, sourceLabel) {
      if (!raw) return null;
      if (typeof raw === 'string') {
        var text = raw.trim();
        return text ? { lyric: text, sourceLabel: sourceLabel } : null;
      }
      if (typeof raw !== 'object') return null;
      var lyric = String(raw.lyric || raw.rawLrc || raw.lrc || raw.lxlyric || '').trim();
      var tlyric = String(raw.tlyric || raw.translation || raw.tlrc || '').trim();
      var rlyric = String(raw.rlyric || raw.roma || raw.rlrc || '').trim();
      var crlyric = String(raw.crlyric || raw.lxlyric || '').trim();
      if (!lyric && !crlyric) return null;
      return {
        lyric: lyric || crlyric,
        tlyric: tlyric || undefined,
        rlyric: rlyric || undefined,
        crlyric: crlyric || undefined,
        sourceLabel: String(raw.sourceLabel || sourceLabel || '自定音源'),
      };
    }

    function readJsonPath(obj, pathStr) {
      var p = String(pathStr || '').trim();
      if (!p) return obj;
      var cur = obj;
      var segs = p.split('.');
      for (var i = 0; i < segs.length; i += 1) {
        if (cur === null || cur === undefined) return undefined;
        var key = segs[i];
        if (!key) continue;
        cur = cur[key];
      }
      return cur;
    }

    // ---- Pure-JS RFC 1950 / RFC 1951 Inflate & Stored Deflate (ES2019 safe) ----
    var INFLATE_LEN_BASE = [
      3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
      35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
    ];
    var INFLATE_LEN_EXTRA = [
      0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
      3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
    ];
    var INFLATE_DIST_BASE = [
      1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
      257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
    ];
    var INFLATE_DIST_EXTRA = [
      0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
      7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
    ];
    var INFLATE_CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

    function buildHuffmanTree(lengths) {
      var maxLen = 0;
      var i;
      for (i = 0; i < lengths.length; i += 1) {
        if (lengths[i] > maxLen) maxLen = lengths[i];
      }
      if (maxLen === 0) return { counts: [0], symbols: [], maxLen: 0 };
      var counts = new Int32Array(maxLen + 1);
      for (i = 0; i < lengths.length; i += 1) {
        if (lengths[i] > 0) counts[lengths[i]] += 1;
      }
      var offsets = new Int32Array(maxLen + 1);
      var total = 0;
      for (var bits = 1; bits <= maxLen; bits += 1) {
        offsets[bits] = total;
        total += counts[bits];
      }
      var symbols = new Int32Array(total);
      for (i = 0; i < lengths.length; i += 1) {
        var l = lengths[i];
        if (l > 0) {
          symbols[offsets[l]] = i;
          offsets[l] += 1;
        }
      }
      return { counts: counts, symbols: symbols, maxLen: maxLen };
    }

    var FIXED_LIT_TREE = (function () {
      var lens = new Uint8Array(288);
      var i;
      for (i = 0; i <= 143; i += 1) lens[i] = 8;
      for (i = 144; i <= 255; i += 1) lens[i] = 9;
      for (i = 256; i <= 279; i += 1) lens[i] = 7;
      for (i = 280; i <= 287; i += 1) lens[i] = 8;
      return buildHuffmanTree(lens);
    })();

    var FIXED_DIST_TREE = (function () {
      var lens = new Uint8Array(32);
      for (var i = 0; i < 32; i += 1) lens[i] = 5;
      return buildHuffmanTree(lens);
    })();

    function pureInflateRaw(bytes, startOffset) {
      var pos = startOffset || 0;
      var bitBuf = 0;
      var bitCnt = 0;
      var out = [];

      function readBits(n) {
        while (bitCnt < n) {
          if (pos >= bytes.length) throw new Error('Unexpected EOF in DEFLATE stream');
          bitBuf |= bytes[pos++] << bitCnt;
          bitCnt += 8;
        }
        var val = bitBuf & ((1 << n) - 1);
        bitBuf >>>= n;
        bitCnt -= n;
        return val;
      }

      function alignByte() {
        bitBuf = 0;
        bitCnt = 0;
      }

      function decodeSym(tree) {
        var code = 0;
        var first = 0;
        var index = 0;
        for (var len = 1; len <= tree.maxLen; len += 1) {
          code |= readBits(1);
          var count = tree.counts[len];
          if (code - count < first) {
            return tree.symbols[index + (code - first)];
          }
          index += count;
          first = (first + count) << 1;
          code <<= 1;
        }
        throw new Error('Invalid Huffman symbol in DEFLATE stream');
      }

      var bfinal = 0;
      while (!bfinal) {
        bfinal = readBits(1);
        var btype = readBits(2);
        if (btype === 0) {
          alignByte();
          if (pos + 4 > bytes.length) throw new Error('Truncated stored DEFLATE block');
          var len = bytes[pos] | (bytes[pos + 1] << 8);
          var nlen = bytes[pos + 2] | (bytes[pos + 3] << 8);
          pos += 4;
          if ((len ^ 0xffff) !== nlen) throw new Error('Corrupt stored DEFLATE block length');
          if (pos + len > bytes.length) throw new Error('Truncated stored DEFLATE payload');
          for (var si = 0; si < len; si += 1) {
            out.push(bytes[pos++]);
          }
        } else if (btype === 1 || btype === 2) {
          var litTree = FIXED_LIT_TREE;
          var distTree = FIXED_DIST_TREE;
          if (btype === 2) {
            var hlit = readBits(5) + 257;
            var hdist = readBits(5) + 1;
            var hclen = readBits(4) + 4;
            var clLens = new Uint8Array(19);
            for (var ci = 0; ci < hclen; ci += 1) {
              clLens[INFLATE_CL_ORDER[ci]] = readBits(3);
            }
            var clTree = buildHuffmanTree(clLens);
            var totalLens = hlit + hdist;
            var allLens = new Uint8Array(totalLens);
            var idx = 0;
            while (idx < totalLens) {
              var sym = decodeSym(clTree);
              if (sym < 16) {
                allLens[idx++] = sym;
              } else if (sym === 16) {
                if (idx === 0) throw new Error('Invalid repeat in DEFLATE header');
                var rep16 = readBits(2) + 3;
                var prev = allLens[idx - 1];
                for (var r16 = 0; r16 < rep16 && idx < totalLens; r16 += 1) allLens[idx++] = prev;
              } else if (sym === 17) {
                var rep17 = readBits(3) + 3;
                for (var r17 = 0; r17 < rep17 && idx < totalLens; r17 += 1) allLens[idx++] = 0;
              } else if (sym === 18) {
                var rep18 = readBits(7) + 11;
                for (var r18 = 0; r18 < rep18 && idx < totalLens; r18 += 1) allLens[idx++] = 0;
              } else {
                throw new Error('Invalid code length symbol: ' + sym);
              }
            }
            litTree = buildHuffmanTree(allLens.subarray(0, hlit));
            distTree = buildHuffmanTree(allLens.subarray(hlit, totalLens));
          }

          while (true) {
            var codeSym = decodeSym(litTree);
            if (codeSym < 256) {
              out.push(codeSym);
            } else if (codeSym === 256) {
              break;
            } else if (codeSym <= 285) {
              var lIdx = codeSym - 257;
              var copyLen = INFLATE_LEN_BASE[lIdx] + (INFLATE_LEN_EXTRA[lIdx] ? readBits(INFLATE_LEN_EXTRA[lIdx]) : 0);
              var dSym = decodeSym(distTree);
              if (dSym > 29) throw new Error('Invalid distance symbol');
              var dist = INFLATE_DIST_BASE[dSym] + (INFLATE_DIST_EXTRA[dSym] ? readBits(INFLATE_DIST_EXTRA[dSym]) : 0);
              if (dist > out.length) throw new Error('Invalid back-reference distance');
              for (var k = 0; k < copyLen; k += 1) {
                out.push(out[out.length - dist]);
              }
            } else {
              throw new Error('Invalid literal/length symbol: ' + codeSym);
            }
          }
        } else {
          throw new Error('Invalid DEFLATE block type: ' + btype);
        }
      }
      return new Uint8Array(out);
    }

    function pureInflateBytes(inputBytes, rawMode) {
      var bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes || 0);
      if (bytes.length === 0) return new Uint8Array(0);
      if (rawMode) {
        return pureInflateRaw(bytes, 0);
      }
      // GZIP (RFC 1952)
      if (bytes.length >= 10 && bytes[0] === 0x1f && bytes[1] === 0x8b && bytes[2] === 8) {
        var flg = bytes[3];
        var off = 10;
        if (flg & 4) {
          var xlen = bytes[off] | (bytes[off + 1] << 8);
          off += 2 + xlen;
        }
        if (flg & 8) {
          while (off < bytes.length && bytes[off] !== 0) off += 1;
          off += 1;
        }
        if (flg & 16) {
          while (off < bytes.length && bytes[off] !== 0) off += 1;
          off += 1;
        }
        if (flg & 2) off += 2;
        return pureInflateRaw(bytes, off);
      }
      // ZLIB (RFC 1950)
      if (
        bytes.length >= 6 &&
        (bytes[0] & 0x0f) === 8 &&
        (bytes[0] >> 4) <= 7 &&
        (((bytes[0] << 8) | bytes[1]) % 31 === 0)
      ) {
        var zOff = (bytes[1] & 0x20) ? 6 : 2;
        return pureInflateRaw(bytes, zOff);
      }
      return pureInflateRaw(bytes, 0);
    }

    function pureDeflateStoredBytes(inputBytes) {
      var bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes || 0);
      var out = [0x78, 0x01]; // zlib CMF/FLG (no compression level)
      var offset = 0;
      var s1 = 1;
      var s2 = 0;
      for (var i = 0; i < bytes.length; i += 1) {
        s1 = (s1 + bytes[i]) % 65521;
        s2 = (s2 + s1) % 65521;
      }
      if (bytes.length === 0) {
        out.push(0x01, 0x00, 0x00, 0xff, 0xff);
      } else {
        while (offset < bytes.length) {
          var chunk = Math.min(65535, bytes.length - offset);
          var isLast = offset + chunk >= bytes.length ? 1 : 0;
          var nlen = chunk ^ 0xffff;
          out.push(isLast, chunk & 0xff, (chunk >> 8) & 0xff, nlen & 0xff, (nlen >> 8) & 0xff);
          for (var j = 0; j < chunk; j += 1) {
            out.push(bytes[offset + j]);
          }
          offset += chunk;
        }
      }
      var adler = ((s2 << 16) | s1) >>> 0;
      out.push((adler >>> 24) & 0xff, (adler >>> 16) & 0xff, (adler >>> 8) & 0xff, adler & 0xff);
      return new Uint8Array(out);
    }

    // ---- Pure-JS Buffer & Encoding Polyfill (ES2019 safe) ----
    var BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var BASE64_LOOKUP = (function () {
      var arr = new Int16Array(128);
      for (var i = 0; i < 128; i += 1) arr[i] = -1;
      for (var j = 0; j < BASE64_CHARS.length; j += 1) {
        arr[BASE64_CHARS.charCodeAt(j)] = j;
      }
      return arr;
    })();

    function utf8ToBytes(str) {
      var encoded = encodeURIComponent(String(str || ''));
      var bytes = [];
      for (var i = 0; i < encoded.length; i += 1) {
        if (encoded.charAt(i) === '%') {
          bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
          i += 2;
        } else {
          bytes.push(encoded.charCodeAt(i));
        }
      }
      return new Uint8Array(bytes);
    }

    function latin1ToBytes(str) {
      var s = String(str || '');
      var out = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i += 1) {
        out[i] = s.charCodeAt(i) & 0xff;
      }
      return out;
    }

    function bytesToUtf8(bytes) {
      var s = '';
      for (var i = 0; i < bytes.length; i += 1) {
        var h = bytes[i].toString(16);
        s += '%' + (h.length < 2 ? '0' + h : h);
      }
      try {
        return decodeURIComponent(s);
      } catch (_e) {
        var out = '';
        for (var j = 0; j < bytes.length; j += 1) {
          out += String.fromCharCode(bytes[j]);
        }
        return out;
      }
    }

    function bytesToHex(bytes) {
      var out = '';
      for (var i = 0; i < bytes.length; i += 1) {
        var h = bytes[i].toString(16);
        out += h.length < 2 ? '0' + h : h;
      }
      return out;
    }

    function hexToBytes(hex) {
      var clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
      var out = new Uint8Array(Math.floor(clean.length / 2));
      for (var i = 0; i < out.length; i += 1) {
        out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
      }
      return out;
    }

    function bytesToBase64(bytes) {
      var out = '';
      var len = bytes.length;
      for (var i = 0; i < len; i += 3) {
        var b1 = bytes[i];
        var b2 = i + 1 < len ? bytes[i + 1] : 0;
        var b3 = i + 2 < len ? bytes[i + 2] : 0;
        var trip = (b1 << 16) | (b2 << 8) | b3;
        out += BASE64_CHARS.charAt((trip >> 18) & 0x3f);
        out += BASE64_CHARS.charAt((trip >> 12) & 0x3f);
        out += i + 1 < len ? BASE64_CHARS.charAt((trip >> 6) & 0x3f) : '=';
        out += i + 2 < len ? BASE64_CHARS.charAt(trip & 0x3f) : '=';
      }
      return out;
    }

    function base64ToBytes(b64) {
      var clean = String(b64 || '')
        .replace(/[\r\n\s]+/g, '')
        .replace(/-/g, '+')
        .replace(/_/g, '/');
      if (!clean) return new Uint8Array(0);
      while (clean.length % 4 !== 0) clean += '=';
      var out = [];
      for (var i = 0; i < clean.length; i += 4) {
        var c0 = clean.charCodeAt(i);
        var c1 = clean.charCodeAt(i + 1);
        var c2 = clean.charCodeAt(i + 2);
        var c3 = clean.charCodeAt(i + 3);
        var v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
        var v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
        var v2 = c2 === 61 ? -2 : c2 < 128 ? BASE64_LOOKUP[c2] : -1;
        var v3 = c3 === 61 ? -2 : c3 < 128 ? BASE64_LOOKUP[c3] : -1;
        if (v0 < 0 || v1 < 0) continue;
        out.push((v0 << 2) | (v1 >> 4));
        if (v2 >= 0) {
          out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
          if (v3 >= 0) {
            out.push(((v2 & 0x03) << 6) | v3);
          }
        }
      }
      return new Uint8Array(out);
    }

    function wrapBuffer(u8) {
      var bytes = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8 || 0);
      try {
        Object.defineProperty(bytes, 'toString', {
          configurable: true,
          writable: true,
          enumerable: false,
          value: function (format) {
            var fmt = String(format || 'utf8').toLowerCase();
            if (fmt === 'hex') return bytesToHex(bytes);
            if (fmt === 'base64' || fmt === 'base64url') {
              var b = bytesToBase64(bytes);
              return fmt === 'base64url' ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
            }
            if (fmt === 'latin1' || fmt === 'binary') {
              var s = '';
              for (var i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
              return s;
            }
            return bytesToUtf8(bytes);
          },
        });
      } catch (_e) {
        // ignore
      }
      return bytes;
    }

    function makePureBufferPolyfill() {
      function from(input, encoding) {
        if (input instanceof Uint8Array) return wrapBuffer(new Uint8Array(input));
        if (input instanceof ArrayBuffer) return wrapBuffer(new Uint8Array(input));
        if (Array.isArray(input)) return wrapBuffer(new Uint8Array(input));
        var enc = String(encoding || 'utf8').toLowerCase();
        if (enc === 'hex') return wrapBuffer(hexToBytes(input));
        if (enc === 'base64' || enc === 'base64url') return wrapBuffer(base64ToBytes(input));
        if (enc === 'latin1' || enc === 'binary') return wrapBuffer(latin1ToBytes(input));
        return wrapBuffer(utf8ToBytes(String(input || '')));
      }

      function bufToString(buf, format) {
        if (typeof buf === 'string') {
          var fmtStr = String(format || 'utf8').toLowerCase();
          if (fmtStr === 'utf8' || fmtStr === 'utf-8') return buf;
          buf = utf8ToBytes(buf);
        }
        var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf || 0);
        var fmt = String(format || 'utf8').toLowerCase();
        if (fmt === 'hex') return bytesToHex(bytes);
        if (fmt === 'base64' || fmt === 'base64url') {
          var b = bytesToBase64(bytes);
          return fmt === 'base64url' ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
        }
        if (fmt === 'latin1' || fmt === 'binary') {
          var s = '';
          for (var i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
          return s;
        }
        return bytesToUtf8(bytes);
      }

      function alloc(size, fill) {
        var n = Math.max(0, Number(size) || 0);
        var out = new Uint8Array(n);
        if (typeof fill === 'number') {
          out.fill(fill & 0xff);
        }
        return wrapBuffer(out);
      }

      function concat(list) {
        var arr = Array.isArray(list) ? list : [];
        var total = 0;
        var parts = [];
        for (var i = 0; i < arr.length; i += 1) {
          var p = arr[i] instanceof Uint8Array ? arr[i] : from(arr[i]);
          parts.push(p);
          total += p.length;
        }
        var out = new Uint8Array(total);
        var offset = 0;
        for (var j = 0; j < parts.length; j += 1) {
          out.set(parts[j], offset);
          offset += parts[j].length;
        }
        return wrapBuffer(out);
      }

      return {
        from: from,
        bufToString: bufToString,
        alloc: alloc,
        concat: concat,
        isBuffer: function (v) {
          return v instanceof Uint8Array;
        },
      };
    }

    // ---- Pure-JS Crypto Fallbacks (MD5, SHA-256, AES-128/192/256 ECB/CBC PKCS#7) ----
    function pureMd5Bytes(bytes) {
      var len = bytes.length;
      var wordCount = (((len + 8) >> 6) + 1) * 16;
      var x = new Array(wordCount);
      for (var z = 0; z < wordCount; z += 1) x[z] = 0;
      for (var i = 0; i < len; i += 1) {
        x[i >> 2] |= (bytes[i] & 0xff) << ((i % 4) * 8);
      }
      x[len >> 2] |= 0x80 << ((len % 4) * 8);
      var bitLen = len * 8;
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

    var SHA256_K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    function pureSha256Bytes(bytes) {
      var len = bytes.length;
      var padLen = ((len + 9 + 63) >> 6) << 6;
      var msg = new Uint8Array(padLen);
      msg.set(bytes, 0);
      msg[len] = 0x80;
      var bitLenHi = Math.floor((len * 8) / 4294967296);
      var bitLenLo = (len * 8) >>> 0;
      msg[padLen - 8] = (bitLenHi >>> 24) & 0xff;
      msg[padLen - 7] = (bitLenHi >>> 16) & 0xff;
      msg[padLen - 6] = (bitLenHi >>> 8) & 0xff;
      msg[padLen - 5] = bitLenHi & 0xff;
      msg[padLen - 4] = (bitLenLo >>> 24) & 0xff;
      msg[padLen - 3] = (bitLenLo >>> 16) & 0xff;
      msg[padLen - 2] = (bitLenLo >>> 8) & 0xff;
      msg[padLen - 1] = bitLenLo & 0xff;

      var H0 = 0x6a09e667;
      var H1 = 0xbb67ae85;
      var H2 = 0x3c6ef372;
      var H3 = 0xa54ff53a;
      var H4 = 0x510e527f;
      var H5 = 0x9b05688c;
      var H6 = 0x1f83d9ab;
      var H7 = 0x5be0cd19;
      var W = new Int32Array(64);

      function rotr(v, n) {
        return (v >>> n) | (v << (32 - n));
      }

      for (var off = 0; off < padLen; off += 64) {
        for (var i = 0; i < 16; i += 1) {
          var p = off + i * 4;
          W[i] = ((msg[p] << 24) | (msg[p + 1] << 16) | (msg[p + 2] << 8) | msg[p + 3]) | 0;
        }
        for (var j = 16; j < 64; j += 1) {
          var s0 = rotr(W[j - 15], 7) ^ rotr(W[j - 15], 18) ^ (W[j - 15] >>> 3);
          var s1 = rotr(W[j - 2], 17) ^ rotr(W[j - 2], 19) ^ (W[j - 2] >>> 10);
          W[j] = (W[j - 16] + s0 + W[j - 7] + s1) | 0;
        }
        var a = H0;
        var b = H1;
        var c = H2;
        var d = H3;
        var e = H4;
        var f = H5;
        var g = H6;
        var h = H7;
        for (var t = 0; t < 64; t += 1) {
          var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
          var ch = (e & f) ^ (~e & g);
          var t1 = (h + S1 + ch + SHA256_K[t] + W[t]) | 0;
          var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
          var maj = (a & b) ^ (a & c) ^ (b & c);
          var t2 = (S0 + maj) | 0;
          h = g;
          g = f;
          f = e;
          e = (d + t1) | 0;
          d = c;
          c = b;
          b = a;
          a = (t1 + t2) | 0;
        }
        H0 = (H0 + a) | 0;
        H1 = (H1 + b) | 0;
        H2 = (H2 + c) | 0;
        H3 = (H3 + d) | 0;
        H4 = (H4 + e) | 0;
        H5 = (H5 + f) | 0;
        H6 = (H6 + g) | 0;
        H7 = (H7 + h) | 0;
      }

      var hs = [H0, H1, H2, H3, H4, H5, H6, H7];
      var out = '';
      for (var u = 0; u < 8; u += 1) {
        var chunk = (hs[u] >>> 0).toString(16);
        while (chunk.length < 8) chunk = '0' + chunk;
        out += chunk;
      }
      return out;
    }

    // Pure-JS FIPS-197 AES (128 / 192 / 256-bit) ECB & CBC with PKCS#7 padding
    var AES_SBOX = new Uint8Array([
      0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
      0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
      0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
      0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
      0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
      0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
      0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
      0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
      0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
      0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
      0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
      0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
      0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
      0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
      0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
      0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16,
    ]);
    var AES_RCON = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

    function aesXtime(a) {
      return ((a << 1) ^ (a & 0x80 ? 0x1b : 0x00)) & 0xff;
    }

    function aesExpandKey(keyBytes) {
      var nk = Math.floor(keyBytes.length / 4);
      var nr = nk + 6;
      var totalWords = 4 * (nr + 1);
      var w = new Uint8Array(totalWords * 4);
      w.set(keyBytes, 0);
      for (var i = nk; i < totalWords; i += 1) {
        var t0 = w[(i - 1) * 4];
        var t1 = w[(i - 1) * 4 + 1];
        var t2 = w[(i - 1) * 4 + 2];
        var t3 = w[(i - 1) * 4 + 3];
        if (i % nk === 0) {
          var tmp = t0;
          t0 = AES_SBOX[t1] ^ AES_RCON[i / nk];
          t1 = AES_SBOX[t2];
          t2 = AES_SBOX[t3];
          t3 = AES_SBOX[tmp];
        } else if (nk > 6 && i % nk === 4) {
          t0 = AES_SBOX[t0];
          t1 = AES_SBOX[t1];
          t2 = AES_SBOX[t2];
          t3 = AES_SBOX[t3];
        }
        var p = (i - nk) * 4;
        w[i * 4] = w[p] ^ t0;
        w[i * 4 + 1] = w[p + 1] ^ t1;
        w[i * 4 + 2] = w[p + 2] ^ t2;
        w[i * 4 + 3] = w[p + 3] ^ t3;
      }
      return { w: w, nr: nr };
    }

    function aesEncryptBlock(block16, exp) {
      var s = new Uint8Array(16);
      var w = exp.w;
      var nr = exp.nr;
      for (var i = 0; i < 16; i += 1) s[i] = block16[i] ^ w[i];

      for (var round = 1; round <= nr; round += 1) {
        // SubBytes
        for (var j = 0; j < 16; j += 1) s[j] = AES_SBOX[s[j]];
        // ShiftRows (column-major layout)
        var t = s[1];
        s[1] = s[5];
        s[5] = s[9];
        s[9] = s[13];
        s[13] = t;
        t = s[2];
        s[2] = s[10];
        s[10] = t;
        t = s[6];
        s[6] = s[14];
        s[14] = t;
        t = s[15];
        s[15] = s[11];
        s[11] = s[7];
        s[7] = s[3];
        s[3] = t;

        if (round < nr) {
          // MixColumns
          for (var c = 0; c < 4; c += 1) {
            var idx = c * 4;
            var a0 = s[idx];
            var a1 = s[idx + 1];
            var a2 = s[idx + 2];
            var a3 = s[idx + 3];
            var xorAll = a0 ^ a1 ^ a2 ^ a3;
            s[idx] = a0 ^ xorAll ^ aesXtime(a0 ^ a1);
            s[idx + 1] = a1 ^ xorAll ^ aesXtime(a1 ^ a2);
            s[idx + 2] = a2 ^ xorAll ^ aesXtime(a2 ^ a3);
            s[idx + 3] = a3 ^ xorAll ^ aesXtime(a3 ^ a0);
          }
        }
        // AddRoundKey
        var rkOff = round * 16;
        for (var k = 0; k < 16; k += 1) s[k] ^= w[rkOff + k];
      }
      return s;
    }

    function normalizeKeyLength(rawKeyBytes, targetLen) {
      var out = new Uint8Array(targetLen);
      out.set(rawKeyBytes.subarray(0, Math.min(rawKeyBytes.length, targetLen)), 0);
      return out;
    }

    function pureAesEncrypt(plainBytes, modeStr, keyBytes, ivBytes) {
      var isCbc = modeStr.indexOf('cbc') >= 0;
      var keyLen = 16;
      if (modeStr.indexOf('256') >= 0) keyLen = 32;
      else if (modeStr.indexOf('192') >= 0) keyLen = 24;
      else if (keyBytes.length === 32) keyLen = 32;
      else if (keyBytes.length === 24) keyLen = 24;

      var normKey = normalizeKeyLength(keyBytes, keyLen);
      var exp = aesExpandKey(normKey);

      // PKCS#7 padding
      var pad = 16 - (plainBytes.length % 16);
      var padded = new Uint8Array(plainBytes.length + pad);
      padded.set(plainBytes, 0);
      for (var p = plainBytes.length; p < padded.length; p += 1) {
        padded[p] = pad;
      }

      var out = new Uint8Array(padded.length);
      var prev = new Uint8Array(16);
      if (isCbc && ivBytes && ivBytes.length > 0) {
        prev.set(ivBytes.subarray(0, Math.min(16, ivBytes.length)), 0);
      }

      var block = new Uint8Array(16);
      for (var off = 0; off < padded.length; off += 16) {
        for (var b = 0; b < 16; b += 1) {
          block[b] = isCbc ? padded[off + b] ^ prev[b] : padded[off + b];
        }
        var enc = aesEncryptBlock(block, exp);
        out.set(enc, off);
        if (isCbc) prev = enc;
      }
      return wrapBuffer(out);
    }

    function computeMd5Hex(input) {
      if (input instanceof Uint8Array) {
        return pureMd5Bytes(input);
      }
      var text = String(input === undefined || input === null ? '' : input);
      if (ctx.crypto && typeof ctx.crypto.md5Hex === 'function') {
        try {
          return String(ctx.crypto.md5Hex(text)).toLowerCase();
        } catch (_e) {
          // fallback to pure JS
        }
      }
      return pureMd5Bytes(utf8ToBytes(text));
    }

    function computeSha256Hex(input) {
      if (input instanceof Uint8Array) {
        return pureSha256Bytes(input);
      }
      var text = String(input === undefined || input === null ? '' : input);
      if (ctx.crypto && typeof ctx.crypto.sha256Hex === 'function') {
        try {
          return String(ctx.crypto.sha256Hex(text)).toLowerCase();
        } catch (_e) {
          // fallback to pure JS
        }
      }
      return pureSha256Bytes(utf8ToBytes(text));
    }

    function bytesEqual(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (var i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
      }
      return true;
    }

    function encodeFormBody(obj) {
      if (!obj) return '';
      if (typeof obj === 'string') return obj;
      if (typeof obj !== 'object') return String(obj);
      var keys = Object.keys(obj);
      var parts = [];
      for (var i = 0; i < keys.length; i += 1) {
        var k = keys[i];
        var v = obj[k];
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v === undefined || v === null ? '' : v)));
      }
      return parts.join('&');
    }

    function hasHeader(headers, targetLower) {
      var keys = Object.keys(headers || {});
      for (var i = 0; i < keys.length; i += 1) {
        if (keys[i].toLowerCase() === targetLower) return true;
      }
      return false;
    }

    function normalizeRequestHeaders(rawHeaders) {
      var out = {};
      if (rawHeaders && typeof rawHeaders === 'object') {
        var keys = Object.keys(rawHeaders);
        for (var i = 0; i < keys.length; i += 1) {
          var k = keys[i];
          var v = rawHeaders[k];
          if (v === undefined || v === null) continue;
          out[k] = String(v);
        }
      }
      if (!hasHeader(out, 'user-agent')) {
        out['User-Agent'] = DESKTOP_UA;
      }
      if (!hasHeader(out, 'accept')) {
        out.Accept = '*/*';
      }
      return out;
    }

    function summarizeUrlForLog(rawUrl) {
      var s = String(rawUrl || '').trim();
      var m = /^https?:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(s);
      if (!m) return s.slice(0, 48);
      var path = m[2] || '';
      if (path.length > 36) path = path.slice(0, 36) + '…';
      return m[1] + path;
    }

    function createSandboxedLxRuntime(scriptRecord, onAsyncInited) {
      var EVENT_NAMES = {
        request: 'request',
        inited: 'inited',
        updateAlert: 'updateAlert',
      };
      var handlers = {};
      var initedInfo = {
        openDevTools: false,
        status: false,
        sources: {},
      };
      var initedReceived = false;
      var initedWaiters = [];
      var lastError = '';
      var lastRequestError = '';
      var disposed = false;
      var activeTimeouts = new Set();
      var activeIntervals = new Set();
      var bufferUtil = makePureBufferPolyfill();

      function flushInitedWaiters() {
        var list = initedWaiters.slice();
        initedWaiters = [];
        for (var i = 0; i < list.length; i += 1) {
          try {
            list[i]();
          } catch (_e) {
            // ignore
          }
        }
      }

      function trackedSetTimeout(fn, delay) {
        if (disposed) return 0;
        var tid = setTimeout(function () {
          activeTimeouts.delete(tid);
          if (disposed) return;
          try {
            if (typeof fn === 'function') fn();
          } catch (err) {
            var msg = err && err.message ? err.message : String(err || 'Timer error');
            safeLog('warn', '[LX:' + scriptRecord.name + '] timer error: ' + msg);
          }
        }, Math.max(0, Number(delay) || 0));
        activeTimeouts.add(tid);
        return tid;
      }

      function trackedClearTimeout(tid) {
        activeTimeouts.delete(tid);
        clearTimeout(tid);
      }

      function trackedSetInterval(fn, delay) {
        if (disposed) return 0;
        var safeDelay = Math.max(50, Number(delay) || 1000);
        var tid = setInterval(function () {
          if (disposed) {
            clearInterval(tid);
            activeIntervals.delete(tid);
            return;
          }
          try {
            if (typeof fn === 'function') fn();
          } catch (err) {
            var msg = err && err.message ? err.message : String(err || 'Interval error');
            safeLog('warn', '[LX:' + scriptRecord.name + '] interval error: ' + msg);
          }
        }, safeDelay);
        activeIntervals.add(tid);
        return tid;
      }

      function trackedClearInterval(tid) {
        activeIntervals.delete(tid);
        clearInterval(tid);
      }

      var lx = {
        EVENT_NAMES: EVENT_NAMES,
        version: '2.0.0',
        env: ctx.env && ctx.env.isDesktop ? 'desktop' : 'mobile',
        currentScriptInfo: {
          name: scriptRecord.name,
          description: scriptRecord.description,
          version: scriptRecord.version,
          author: scriptRecord.author,
          homepage: scriptRecord.homepage,
          rawScript: scriptRecord.code,
        },
        on: function (eventName, handler) {
          if (typeof handler === 'function') {
            handlers[String(eventName)] = handler;
            if (String(eventName) === EVENT_NAMES.request && initedReceived) {
              flushInitedWaiters();
            }
          }
        },
        send: function (eventName, data) {
          if (String(eventName) === EVENT_NAMES.inited && data && typeof data === 'object') {
            initedInfo = {
              openDevTools: Boolean(data.openDevTools),
              status: data.status !== false,
              sources: data.sources && typeof data.sources === 'object' ? data.sources : {},
            };
            initedReceived = true;
            flushInitedWaiters();
            if (!disposed && typeof onAsyncInited === 'function') {
              try {
                onAsyncInited();
              } catch (_e) {
                // ignore
              }
            }
          }
          return Promise.resolve();
        },
        request: function (url, options, callback) {
          var opts = (typeof options === 'function' ? {} : options) || {};
          var cb = typeof options === 'function' ? options : callback;
          var method = String(opts.method || 'GET').toUpperCase();
          var headers = normalizeRequestHeaders(opts.headers);
          var finalUrl = String(url || '').trim();

          var queryObj =
            opts.params && typeof opts.params === 'object'
              ? opts.params
              : opts.qs && typeof opts.qs === 'object'
                ? opts.qs
                : null;
          if (queryObj) {
            var qStr = encodeFormBody(queryObj);
            if (qStr) {
              finalUrl += (finalUrl.indexOf('?') >= 0 ? '&' : '?') + qStr;
            }
          }

          var body;
          if (opts.formUrlEncoded !== undefined && opts.formUrlEncoded !== null) {
            body = encodeFormBody(opts.formUrlEncoded);
            if (!hasHeader(headers, 'content-type')) {
              headers['Content-Type'] = 'application/x-www-form-urlencoded';
            }
          } else if (opts.form !== undefined && opts.form !== null) {
            body = encodeFormBody(opts.form);
            if (!hasHeader(headers, 'content-type')) {
              headers['Content-Type'] = 'application/x-www-form-urlencoded';
            }
          } else if (opts.json && typeof opts.json === 'object') {
            body = JSON.stringify(opts.json);
            if (!hasHeader(headers, 'content-type')) {
              headers['Content-Type'] = 'application/json';
            }
          } else if (opts.body !== undefined && opts.body !== null) {
            if (opts.body instanceof Uint8Array) {
              body = bytesToUtf8(opts.body);
            } else if (typeof opts.body === 'object') {
              body = JSON.stringify(opts.body);
              if (!hasHeader(headers, 'content-type')) {
                headers['Content-Type'] = 'application/json';
              }
            } else {
              body = String(opts.body);
              if (opts.json === true && !hasHeader(headers, 'content-type')) {
                headers['Content-Type'] = 'application/json';
              }
            }
          }

          var cancelled = false;
          var timeoutMs = Math.max(3000, Math.min(25000, Number(opts.timeout) || 12000));
          var urlSummary = summarizeUrlForLog(finalUrl);

          var reqPromise = ctx.http
            .request({
              method: method,
              url: finalUrl,
              headers: headers,
              body: body,
              connectTimeoutMs: Math.min(timeoutMs, 8000),
              readTimeoutMs: timeoutMs,
            })
            .then(function (res) {
              if (cancelled || disposed) return null;
              var rawBody = res && res.body !== undefined && res.body !== null ? String(res.body) : '';
              var statusCode = Number((res && res.status) || 0);
              var respHeaders = res && res.headers && typeof res.headers === 'object' ? res.headers : {};
              var parsedBody = rawBody;
              var trimmed = rawBody.trim();
              if (
                trimmed.length > 0 &&
                ((trimmed.charAt(0) === '{' && trimmed.charAt(trimmed.length - 1) === '}') ||
                  (trimmed.charAt(0) === '[' && trimmed.charAt(trimmed.length - 1) === ']'))
              ) {
                try {
                  parsedBody = JSON.parse(trimmed);
                } catch (_parseErr) {
                  parsedBody = rawBody;
                }
              }
              if (statusCode >= 400 || statusCode === 0) {
                lastRequestError = 'HTTP ' + (statusCode || '无响应') + ' @ ' + urlSummary;
                safeLog('warn', '[LX:' + scriptRecord.name + '] request failed: ' + lastRequestError);
              }
              var respObj = {
                statusCode: statusCode || 200,
                status: statusCode || 200,
                headers: respHeaders,
                body: parsedBody,
                raw: rawBody,
              };
              if (typeof cb === 'function') {
                try {
                  cb(null, respObj, parsedBody);
                } catch (cbErr) {
                  var cbMsg = cbErr && cbErr.message ? cbErr.message : String(cbErr || 'callback error');
                  lastRequestError = '回调异常: ' + cbMsg;
                  safeLog('warn', '[LX:' + scriptRecord.name + '] callback error: ' + cbMsg);
                }
              }
              return respObj;
            })
            .catch(function (err) {
              if (cancelled || disposed) return null;
              var errObj = err instanceof Error ? err : new Error(String(err || 'Network error'));
              var msg = errObj.message || 'Network error';
              lastRequestError = msg + ' @ ' + urlSummary;
              safeLog('warn', '[LX:' + scriptRecord.name + '] network error: ' + lastRequestError);
              if (typeof cb === 'function') {
                try {
                  cb(errObj, null, null);
                } catch (_cbErr) {
                  // ignore
                }
                return null;
              }
              throw errObj;
            });

          if (typeof cb === 'function') {
            return function cancel() {
              cancelled = true;
            };
          }
          reqPromise.cancel = function () {
            cancelled = true;
          };
          return reqPromise;
        },
        utils: {
          buffer: bufferUtil,
          crypto: {
            md5: function (str) {
              return computeMd5Hex(str);
            },
            sha256: function (str) {
              return computeSha256Hex(str);
            },
            randomBytes: function (size) {
              var n = Math.max(0, Math.min(256, Number(size) || 16));
              var out = new Uint8Array(n);
              for (var i = 0; i < n; i += 1) {
                out[i] = Math.floor(Math.random() * 256);
              }
              return wrapBuffer(out);
            },
            aesEncrypt: function (buffer, mode, key, iv) {
              var modeStr = String(mode || 'aes-128-ecb').toLowerCase();
              var plainBytes = buffer instanceof Uint8Array ? buffer : utf8ToBytes(String(buffer || ''));
              var keyBytes = key instanceof Uint8Array ? key : utf8ToBytes(String(key || ''));
              var ivBytes = iv instanceof Uint8Array ? iv : utf8ToBytes(String(iv || ''));

              var isAes128Ecb =
                modeStr.indexOf('ecb') >= 0 &&
                modeStr.indexOf('192') < 0 &&
                modeStr.indexOf('256') < 0 &&
                keyBytes.length === 16;

              if (isAes128Ecb && ctx.crypto && typeof ctx.crypto.aes128EcbHex === 'function') {
                var plainStr = typeof buffer === 'string' ? buffer : bytesToUtf8(plainBytes);
                var keyStr = typeof key === 'string' ? key : bytesToUtf8(keyBytes);
                var canUseHost =
                  (typeof buffer === 'string' || bytesEqual(utf8ToBytes(plainStr), plainBytes)) &&
                  (typeof key === 'string' || bytesEqual(utf8ToBytes(keyStr), keyBytes));
                if (canUseHost) {
                  try {
                    var hex = ctx.crypto.aes128EcbHex(plainStr, keyStr);
                    if (hex) return bufferUtil.from(hex, 'hex');
                  } catch (_e) {
                    // fall back to pure JS AES below
                  }
                }
              }

              return pureAesEncrypt(plainBytes, modeStr, keyBytes, ivBytes);
            },
          },
          zlib: {
            inflate: function (buf) {
              try {
                var u8 = buf instanceof Uint8Array ? buf : bufferUtil.from(buf);
                return Promise.resolve(wrapBuffer(pureInflateBytes(u8, false)));
              } catch (err) {
                safeLog('warn', '[LX:' + scriptRecord.name + '] zlib.inflate fallback: ' + (err && err.message ? err.message : String(err)));
                return Promise.resolve(bufferUtil.from(buf));
              }
            },
            inflateRaw: function (buf) {
              try {
                var u8 = buf instanceof Uint8Array ? buf : bufferUtil.from(buf);
                return Promise.resolve(wrapBuffer(pureInflateBytes(u8, true)));
              } catch (_err) {
                return Promise.resolve(bufferUtil.from(buf));
              }
            },
            deflate: function (buf) {
              try {
                var u8 = buf instanceof Uint8Array ? buf : bufferUtil.from(buf);
                return Promise.resolve(wrapBuffer(pureDeflateStoredBytes(u8)));
              } catch (_err) {
                return Promise.resolve(bufferUtil.from(buf));
              }
            },
          },
        },
      };

      function formatConsoleArgs(argsLike) {
        var parts = [];
        for (var i = 0; i < argsLike.length; i += 1) {
          var item = argsLike[i];
          if (item && typeof item === 'object') {
            parts.push(safeJsonStringify(item));
          } else {
            parts.push(String(item));
          }
        }
        return parts.join(' ');
      }

      try {
        var sandboxGlobal = {
          lx: lx,
          Buffer: bufferUtil,
          console: {
            log: function () {
              safeLog('info', '[LX:' + scriptRecord.name + '] ' + formatConsoleArgs(arguments));
            },
            info: function () {
              safeLog('info', '[LX:' + scriptRecord.name + '] ' + formatConsoleArgs(arguments));
            },
            debug: function () {
              safeLog('info', '[LX:' + scriptRecord.name + '] ' + formatConsoleArgs(arguments));
            },
            warn: function () {
              safeLog('warn', '[LX:' + scriptRecord.name + '] ' + formatConsoleArgs(arguments));
            },
            error: function () {
              safeLog('error', '[LX:' + scriptRecord.name + '] ' + formatConsoleArgs(arguments));
            },
          },
          setTimeout: trackedSetTimeout,
          clearTimeout: trackedClearTimeout,
          setInterval: trackedSetInterval,
          clearInterval: trackedClearInterval,
          Promise: Promise,
          JSON: JSON,
          Math: Math,
          Date: Date,
          URL: URL,
          URLSearchParams: URLSearchParams,
          encodeURIComponent: encodeURIComponent,
          decodeURIComponent: decodeURIComponent,
          encodeURI: encodeURI,
          decodeURI: decodeURI,
          escape: escape,
          unescape: unescape,
          Uint8Array: Uint8Array,
          Int8Array: Int8Array,
          Uint16Array: Uint16Array,
          Int16Array: Int16Array,
          Uint32Array: Uint32Array,
          Int32Array: Int32Array,
          ArrayBuffer: ArrayBuffer,
          DataView: DataView,
          Map: Map,
          Set: Set,
          WeakMap: WeakMap,
          WeakSet: WeakSet,
          RegExp: RegExp,
          Error: Error,
          TypeError: TypeError,
          RangeError: RangeError,
          SyntaxError: SyntaxError,
          Array: Array,
          Object: Object,
          String: String,
          Number: Number,
          Boolean: Boolean,
          Symbol: Symbol,
          parseInt: parseInt,
          parseFloat: parseFloat,
          isNaN: isNaN,
          isFinite: isFinite,
          atob:
            typeof atob === 'function'
              ? atob
              : function (s) {
                  return bufferUtil.bufToString(base64ToBytes(s), 'latin1');
                },
          btoa:
            typeof btoa === 'function'
              ? btoa
              : function (s) {
                  return bytesToBase64(latin1ToBytes(s));
                },
        };
        sandboxGlobal.globalThis = sandboxGlobal;
        sandboxGlobal.window = sandboxGlobal;
        sandboxGlobal.self = sandboxGlobal;

        var runner = new Function(
          'lx',
          'globalThis',
          'window',
          'self',
          'console',
          'Buffer',
          'setTimeout',
          'clearTimeout',
          'setInterval',
          'clearInterval',
          '"use strict";\n' + scriptRecord.code,
        );
        runner(
          lx,
          sandboxGlobal,
          sandboxGlobal,
          sandboxGlobal,
          sandboxGlobal.console,
          bufferUtil,
          trackedSetTimeout,
          trackedClearTimeout,
          trackedSetInterval,
          trackedClearInterval,
        );
      } catch (err) {
        lastError = err && err.message ? err.message : String(err || '脚本初始化异常');
        safeLog('warn', 'LX script init failed (' + scriptRecord.name + '): ' + lastError);
      }

      return {
        kind: 'lx',
        record: scriptRecord,
        get status() {
          return Boolean(!lastError && typeof handlers[EVENT_NAMES.request] === 'function');
        },
        get initedReceived() {
          return initedReceived;
        },
        get sources() {
          return initedInfo.sources || {};
        },
        get error() {
          return lastError;
        },
        get lastRequestError() {
          return lastRequestError;
        },
        clearLastRequestError: function () {
          lastRequestError = '';
        },
        waitForInited: function (timeoutMs) {
          var waitMs = Math.max(100, Number(timeoutMs) || ASYNC_INIT_TIMEOUT_MS);
          if (lastError || (initedReceived && typeof handlers[EVENT_NAMES.request] === 'function')) {
            return Promise.resolve();
          }
          return new Promise(function (resolve) {
            var done = false;
            var timer = setTimeout(function () {
              if (done) return;
              done = true;
              resolve();
            }, waitMs);
            initedWaiters.push(function () {
              if (done) return;
              // Allow a short microtask/tick in case lx.on('request') registers immediately after lx.send('inited')
              setTimeout(function () {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve();
              }, 25);
            });
          });
        },
        dispose: function () {
          disposed = true;
          activeTimeouts.forEach(function (tid) {
            clearTimeout(tid);
          });
          activeTimeouts.clear();
          activeIntervals.forEach(function (tid) {
            clearInterval(tid);
          });
          activeIntervals.clear();
          flushInitedWaiters();
        },
        requestMusicUrl: async function (source, lxQuality, musicInfo) {
          if (!initedReceived && !lastError) {
            await this.waitForInited(ASYNC_INIT_TIMEOUT_MS);
          }
          var fn = handlers[EVENT_NAMES.request];
          if (typeof fn !== 'function') return null;
          var result;
          try {
            result = await fn({
              source: source,
              action: 'musicUrl',
              info: {
                type: lxQuality,
                musicInfo: musicInfo,
              },
            });
          } catch (err) {
            var msg = err && err.message ? err.message : String(err || '脚本返回异常');
            lastRequestError = msg;
            safeLog('warn', '[LX:' + scriptRecord.name + '] requestMusicUrl(' + source + '/' + lxQuality + ') failed: ' + msg);
            return null;
          }
          var payload = extractResolvedMediaPayload(result);
          if (!payload) return null;
          lastRequestError = '';
          return payload;
        },
        requestLyric: async function (source, musicInfo) {
          if (!initedReceived && !lastError) {
            await this.waitForInited(ASYNC_INIT_TIMEOUT_MS);
          }
          var fn = handlers[EVENT_NAMES.request];
          if (typeof fn !== 'function') return null;
          var srcCfg = (initedInfo.sources && initedInfo.sources[source]) || null;
          if (srcCfg && Array.isArray(srcCfg.actions) && srcCfg.actions.indexOf('lyric') < 0) {
            return null;
          }
          try {
            var res = await fn({
              source: source,
              action: 'lyric',
              info: {
                musicInfo: musicInfo,
              },
            });
            return normalizePluginLyricResult(res, '自定义源 · ' + scriptRecord.name);
          } catch (_err) {
            return null;
          }
        },
      };
    }

    // ---- Sandboxed MusicFree JS Plugin Runtime (ES2019 safe) ----
    function createSandboxedMusicFreeRuntime(scriptRecord) {
      var bufferUtil = makePureBufferPolyfill();
      var lastError = '';
      var lastRequestError = '';
      var exportedMod = null;
      var mfMatchCache = new Map();

      function buildAxiosAdapter(baseConfig) {
        var defaults = baseConfig || {};
        async function axiosReq(urlOrCfg, maybeCfg) {
          var cfg = typeof urlOrCfg === 'string'
            ? Object.assign({}, maybeCfg || {}, { url: urlOrCfg })
            : Object.assign({}, urlOrCfg || {});
          var method = String(cfg.method || defaults.method || 'GET').toUpperCase();
          var baseURL = String(cfg.baseURL || defaults.baseURL || '').trim();
          var rawUrl = String(cfg.url || '').trim();
          var fullUrl = rawUrl;
          if (baseURL && !/^https?:\/\//i.test(rawUrl)) {
            fullUrl = baseURL.replace(/\/+$/, '') + '/' + rawUrl.replace(/^\/+/, '');
          }
          if (cfg.params && typeof cfg.params === 'object') {
            var q = encodeFormBody(cfg.params);
            if (q) fullUrl += (fullUrl.indexOf('?') >= 0 ? '&' : '?') + q;
          }
          var hdrs = normalizeRequestHeaders(Object.assign({}, defaults.headers || {}, cfg.headers || {}));
          var body;
          if (cfg.data !== undefined && cfg.data !== null) {
            if (typeof cfg.data === 'string') {
              body = cfg.data;
            } else if (cfg.data instanceof Uint8Array) {
              body = bytesToUtf8(cfg.data);
            } else {
              body = JSON.stringify(cfg.data);
              if (!hasHeader(hdrs, 'content-type')) hdrs['Content-Type'] = 'application/json';
            }
          }
          var timeoutMs = Math.max(3000, Math.min(25000, Number(cfg.timeout || defaults.timeout) || 12000));
          var res = await ctx.http.request({
            method: method,
            url: fullUrl,
            headers: hdrs,
            body: body,
            connectTimeoutMs: Math.min(timeoutMs, 8000),
            readTimeoutMs: timeoutMs,
          });
          var rawBody = res && res.body !== undefined && res.body !== null ? String(res.body) : '';
          var data = rawBody;
          if (cfg.responseType !== 'text') {
            var trimmed = rawBody.trim();
            if (
              trimmed.length > 0 &&
              ((trimmed.charAt(0) === '{' && trimmed.charAt(trimmed.length - 1) === '}') ||
                (trimmed.charAt(0) === '[' && trimmed.charAt(trimmed.length - 1) === ']'))
            ) {
              try {
                data = JSON.parse(trimmed);
              } catch (_e) {
                data = rawBody;
              }
            }
          }
          return {
            status: Number((res && res.status) || 200),
            statusText: '',
            headers: (res && res.headers) || {},
            data: data,
            config: cfg,
          };
        }
        axiosReq.request = axiosReq;
        axiosReq.get = function (u, c) { return axiosReq(Object.assign({}, c || {}, { method: 'GET', url: u })); };
        axiosReq.delete = function (u, c) { return axiosReq(Object.assign({}, c || {}, { method: 'DELETE', url: u })); };
        axiosReq.head = function (u, c) { return axiosReq(Object.assign({}, c || {}, { method: 'HEAD', url: u })); };
        axiosReq.post = function (u, d, c) { return axiosReq(Object.assign({}, c || {}, { method: 'POST', url: u, data: d })); };
        axiosReq.put = function (u, d, c) { return axiosReq(Object.assign({}, c || {}, { method: 'PUT', url: u, data: d })); };
        axiosReq.create = function (c) { return buildAxiosAdapter(c); };
        axiosReq.defaults = defaults;
        axiosReq.default = axiosReq;
        return axiosReq;
      }

      function makeWordObj(bytes) {
        var u8 = bytes instanceof Uint8Array ? bytes : utf8ToBytes(String(bytes || ''));
        return {
          _bytes: u8,
          toString: function (encoder) {
            if (encoder && typeof encoder.stringify === 'function') {
              return encoder.stringify({ _bytes: u8 });
            }
            return bytesToHex(u8);
          },
        };
      }

      var cryptoJsShim = {
        enc: {
          Utf8: {
            parse: function (s) { return makeWordObj(utf8ToBytes(String(s || ''))); },
            stringify: function (w) { return bytesToUtf8((w && w._bytes) || new Uint8Array(0)); },
          },
          Hex: {
            parse: function (s) { return makeWordObj(hexToBytes(String(s || ''))); },
            stringify: function (w) { return bytesToHex((w && w._bytes) || new Uint8Array(0)); },
          },
          Base64: {
            parse: function (s) { return makeWordObj(base64ToBytes(String(s || ''))); },
            stringify: function (w) { return bytesToBase64((w && w._bytes) || new Uint8Array(0)); },
          },
          Latin1: {
            parse: function (s) { return makeWordObj(latin1ToBytes(String(s || ''))); },
            stringify: function (w) { return bufferUtil.bufToString((w && w._bytes) || new Uint8Array(0), 'latin1'); },
          },
        },
        mode: { ECB: 'ecb', CBC: 'cbc' },
        pad: { Pkcs7: 'pkcs7' },
        MD5: function (input) {
          var raw = input && input._bytes ? input._bytes : String(input || '');
          return makeWordObj(hexToBytes(computeMd5Hex(raw)));
        },
        SHA256: function (input) {
          var raw = input && input._bytes ? input._bytes : String(input || '');
          return makeWordObj(hexToBytes(computeSha256Hex(raw)));
        },
        AES: {
          encrypt: function (msg, key, cfg) {
            var pBytes = msg && msg._bytes ? msg._bytes : utf8ToBytes(String(msg || ''));
            var kBytes = key && key._bytes ? key._bytes : utf8ToBytes(String(key || ''));
            var ivBytes = cfg && cfg.iv && cfg.iv._bytes ? cfg.iv._bytes : new Uint8Array(0);
            var modeStr = cfg && cfg.mode === 'ecb' ? 'aes-128-ecb' : 'aes-128-cbc';
            if (kBytes.length === 32) modeStr = modeStr.replace('128', '256');
            else if (kBytes.length === 24) modeStr = modeStr.replace('128', '192');
            var encBytes = pureAesEncrypt(pBytes, modeStr, kBytes, ivBytes);
            return {
              ciphertext: makeWordObj(encBytes),
              toString: function (encoder) {
                if (encoder && typeof encoder.stringify === 'function') {
                  return encoder.stringify({ _bytes: encBytes });
                }
                return bytesToBase64(encBytes);
              },
            };
          },
        },
      };

      var axiosShim = buildAxiosAdapter({});
      var heShim = {
        decode: function (s) { return decodeHtmlEntities(s); },
        encode: function (s) {
          return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        },
      };
      var qsShim = {
        stringify: function (obj) { return encodeFormBody(obj); },
        parse: function (str) {
          var out = {};
          var parts = String(str || '').replace(/^\?/, '').split('&');
          for (var i = 0; i < parts.length; i += 1) {
            var idx = parts[i].indexOf('=');
            if (idx < 0) continue;
            var k = decodeURIComponent(parts[i].slice(0, idx));
            var v = decodeURIComponent(parts[i].slice(idx + 1));
            out[k] = v;
          }
          return out;
        },
      };
      function dayjsShim(val) {
        var d = val ? new Date(val) : new Date();
        function pad2(n) { return n < 10 ? '0' + n : String(n); }
        return {
          valueOf: function () { return d.getTime(); },
          unix: function () { return Math.floor(d.getTime() / 1000); },
          format: function (fmt) {
            return String(fmt || 'YYYY-MM-DD HH:mm:ss')
              .replace(/YYYY/g, String(d.getFullYear()))
              .replace(/MM/g, pad2(d.getMonth() + 1))
              .replace(/DD/g, pad2(d.getDate()))
              .replace(/HH/g, pad2(d.getHours()))
              .replace(/mm/g, pad2(d.getMinutes()))
              .replace(/ss/g, pad2(d.getSeconds()));
          },
        };
      }
      dayjsShim.unix = function (sec) { return dayjsShim(Number(sec || 0) * 1000); };

      function sandboxRequire(modName) {
        var m = String(modName || '').trim().toLowerCase();
        if (m === 'axios') return axiosShim;
        if (m === 'crypto-js') return cryptoJsShim;
        if (m === 'he') return heShim;
        if (m === 'qs' || m === 'querystring') return qsShim;
        if (m === 'dayjs') return dayjsShim;
        if (m === 'buffer') return { Buffer: bufferUtil };
        throw new Error('MusicFree 沙箱暂不支持内置模块: ' + modName);
      }

      try {
        var modObj = { exports: {} };
        var runner = new Function(
          'module',
          'exports',
          'require',
          'Buffer',
          'console',
          '"use strict";\n' + scriptRecord.code,
        );
        runner(
          modObj,
          modObj.exports,
          sandboxRequire,
          bufferUtil,
          {
            log: function () {},
            warn: function () {},
            error: function () {},
            info: function () {},
          },
        );
        exportedMod = (modObj.exports && modObj.exports.default) || modObj.exports;
        if (!exportedMod || typeof exportedMod !== 'object' || typeof exportedMod.getMediaSource !== 'function') {
          lastError = '未导出有效 MusicFree 插件（缺少 getMediaSource 方法）';
        }
      } catch (err) {
        lastError = err && err.message ? err.message : String(err || 'MusicFree 脚本加载异常');
        safeLog('warn', 'MusicFree script init failed (' + scriptRecord.name + '): ' + lastError);
      }

      var platLabel = String((exportedMod && exportedMod.platform) || scriptRecord.name || 'MusicFree').trim();

      async function findMusicFreeItem(song) {
        if (!exportedMod || typeof exportedMod.search !== 'function') return null;
        var title = String((song && song.title) || '').trim();
        if (!title) return null;
        var cacheKey = normalizeText(title) + '|' + normalizeText(getPrimaryArtistName(song));
        if (mfMatchCache.has(cacheKey)) return mfMatchCache.get(cacheKey);
        var kw = buildSearchKeyword(song);
        try {
          var searchRes = await exportedMod.search(kw, 1, 'music');
          var list = (searchRes && Array.isArray(searchRes.data)) ? searchRes.data : [];
          var best = null;
          var bestScore = -1;
          for (var i = 0; i < list.length; i += 1) {
            var it = list[i];
            if (!it) continue;
            var sc = scoreSearchCandidate(song, {
              title: String(it.title || it.name || ''),
              artist: String(it.artist || it.singer || ''),
              duration: parseDurationToSeconds(it.duration),
            });
            if (sc >= 42 && sc > bestScore) {
              bestScore = sc;
              best = it;
            }
          }
          if (mfMatchCache.size >= 120) {
            var oldK = mfMatchCache.keys().next().value;
            if (oldK !== undefined) mfMatchCache.delete(oldK);
          }
          mfMatchCache.set(cacheKey, best);
          return best;
        } catch (err) {
          lastRequestError = err && err.message ? err.message : String(err || 'MusicFree 搜索失败');
          return null;
        }
      }

      return {
        kind: 'musicfree',
        record: scriptRecord,
        get status() {
          return Boolean(!lastError && exportedMod && typeof exportedMod.getMediaSource === 'function');
        },
        get initedReceived() {
          return true;
        },
        get sources() {
          var actions = ['musicUrl'];
          if (exportedMod && typeof exportedMod.getLyric === 'function') actions.push('lyric');
          var map = {};
          map[platLabel] = {
            name: platLabel,
            type: 'music',
            actions: actions,
            qualitys: ['128k', '320k', 'flac'],
          };
          return map;
        },
        get error() {
          return lastError;
        },
        get lastRequestError() {
          return lastRequestError;
        },
        clearLastRequestError: function () {
          lastRequestError = '';
        },
        waitForInited: function () {
          return Promise.resolve();
        },
        dispose: function () {
          mfMatchCache.clear();
        },
        resolveMusicFree: async function (song, preferredQuality) {
          if (!exportedMod || typeof exportedMod.getMediaSource !== 'function') return null;
          var item = await findMusicFreeItem(song);
          if (!item) return null;
          var mfOrder =
            preferredQuality === 'high' || preferredQuality === 'flac'
              ? ['super', 'high', 'standard', 'low']
              : preferredQuality === '320'
                ? ['high', 'standard', 'low']
                : ['standard', 'low'];
          for (var i = 0; i < mfOrder.length; i += 1) {
            var q = mfOrder[i];
            try {
              var res = await exportedMod.getMediaSource(item, q);
              var payload = extractResolvedMediaPayload(res);
              if (payload && payload.url) {
                lastRequestError = '';
                return {
                  url: payload.url,
                  headers: payload.headers,
                  quality: q === 'super' ? 'flac' : q === 'high' ? '320' : '128',
                  sourceTag: 'MusicFree · ' + platLabel,
                  sourcePlatform: 'mf-' + platLabel,
                  externalId: String(item.id || ''),
                };
              }
            } catch (err) {
              lastRequestError = err && err.message ? err.message : String(err || 'getMediaSource 失败');
            }
          }
          return null;
        },
        resolveLyricForSong: async function (song) {
          if (!exportedMod || typeof exportedMod.getLyric !== 'function') return null;
          var item = await findMusicFreeItem(song);
          if (!item) return null;
          try {
            var res = await exportedMod.getLyric(item);
            return normalizePluginLyricResult(res, 'MusicFree · ' + platLabel);
          } catch (_err) {
            return null;
          }
        },
      };
    }

    // ---- Generic HTTP Custom API Rule Runtime (JSON config, ES2019 safe) ----
    function createHttpApiRuntime(scriptRecord) {
      var lastError = '';
      var lastRequestError = '';
      var cfg = null;
      try {
        cfg = JSON.parse(scriptRecord.code);
        if (!cfg || typeof cfg !== 'object' || typeof cfg.urlTemplate !== 'string' || !/^https?:\/\//i.test(cfg.urlTemplate.trim())) {
          lastError = 'HTTP API 规则缺少有效的 urlTemplate (http/https)';
        }
      } catch (err) {
        lastError = 'HTTP API 规则 JSON 解析失败：' + (err && err.message ? err.message : String(err));
      }

      var declaredList =
        cfg && Array.isArray(cfg.sources) && cfg.sources.length
          ? cfg.sources.map(function (s) { return String(s || '').trim().toLowerCase(); }).filter(Boolean)
          : ['kg', 'wy', 'tx', 'kw', 'mg'];
      var declaredQualities =
        cfg && Array.isArray(cfg.qualitys) && cfg.qualitys.length
          ? cfg.qualitys
          : ['128k', '320k', 'flac', 'flac24bit'];

      function fillTemplate(tpl, vars) {
        return String(tpl || '').replace(/\{([a-zA-Z0-9_]+)\}/g, function (_m, key) {
          var val = vars[key];
          return encodeURIComponent(val === undefined || val === null ? '' : String(val));
        });
      }

      function buildVars(source, lxQuality, musicInfo) {
        var idVal = String((musicInfo && (musicInfo.songmid || musicInfo.hash || musicInfo.id)) || '');
        return {
          source: String(source || ''),
          id: idVal,
          hash: String((musicInfo && musicInfo.hash) || idVal),
          songmid: String((musicInfo && musicInfo.songmid) || idVal),
          title: String((musicInfo && musicInfo.name) || ''),
          artist: String((musicInfo && musicInfo.singer) || ''),
          quality: lxQualityToMelune(lxQuality),
          lxQuality: String(lxQuality || '320k'),
        };
      }

      return {
        kind: 'http-api',
        record: scriptRecord,
        get status() {
          return Boolean(!lastError && cfg && cfg.urlTemplate);
        },
        get initedReceived() {
          return true;
        },
        get sources() {
          var map = {};
          var actions = ['musicUrl'];
          if (cfg && typeof cfg.lyricTemplate === 'string' && /^https?:\/\//i.test(cfg.lyricTemplate.trim())) {
            actions.push('lyric');
          }
          for (var i = 0; i < declaredList.length; i += 1) {
            map[declaredList[i]] = {
              name: declaredList[i],
              type: 'music',
              actions: actions,
              qualitys: declaredQualities,
            };
          }
          return map;
        },
        get error() {
          return lastError;
        },
        get lastRequestError() {
          return lastRequestError;
        },
        clearLastRequestError: function () {
          lastRequestError = '';
        },
        waitForInited: function () {
          return Promise.resolve();
        },
        dispose: function () {},
        requestMusicUrl: async function (source, lxQuality, musicInfo) {
          if (!cfg || !cfg.urlTemplate) return null;
          var vars = buildVars(source, lxQuality, musicInfo);
          var url = fillTemplate(cfg.urlTemplate.trim(), vars);
          var method = String(cfg.method || 'GET').toUpperCase();
          var headers = normalizeRequestHeaders(cfg.headers);
          var body;
          if (cfg.bodyTemplate) {
            body = typeof cfg.bodyTemplate === 'string'
              ? fillTemplate(cfg.bodyTemplate, vars)
              : JSON.stringify(cfg.bodyTemplate);
            if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/json';
          }
          try {
            var res = await ctx.http.request({
              method: method,
              url: url,
              headers: headers,
              body: body,
              connectTimeoutMs: 7000,
              readTimeoutMs: 12000,
            });
            if (!res || res.status < 200 || res.status >= 400 || !res.body) {
              lastRequestError = 'HTTP ' + ((res && res.status) || 0);
              return null;
            }
            var parsed = res.body;
            var trimmed = String(res.body).trim();
            if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {
              try { parsed = JSON.parse(trimmed); } catch (_e) { parsed = trimmed; }
            }
            var resolvedUrl = cfg.urlPath && typeof parsed === 'object'
              ? readJsonPath(parsed, cfg.urlPath)
              : typeof parsed === 'string'
                ? parsed
                : (parsed && (parsed.url || (parsed.data && parsed.data.url) || parsed.data));
            var resolvedHdrs = cfg.headersPath && typeof parsed === 'object'
              ? readJsonPath(parsed, cfg.headersPath)
              : (parsed && typeof parsed === 'object' ? (parsed.headers || (parsed.data && parsed.data.headers)) : undefined);
            var payload = extractResolvedMediaPayload(
              resolvedHdrs ? { url: resolvedUrl, headers: resolvedHdrs } : resolvedUrl,
            );
            if (!payload) return null;
            lastRequestError = '';
            return payload;
          } catch (err) {
            lastRequestError = err && err.message ? err.message : String(err || 'HTTP API 请求异常');
            return null;
          }
        },
        requestLyric: async function (source, musicInfo) {
          if (!cfg || typeof cfg.lyricTemplate !== 'string' || !/^https?:\/\//i.test(cfg.lyricTemplate.trim())) {
            return null;
          }
          var vars = buildVars(source, '320k', musicInfo);
          var url = fillTemplate(cfg.lyricTemplate.trim(), vars);
          try {
            var res = await ctx.http.request({
              method: 'GET',
              url: url,
              headers: normalizeRequestHeaders(cfg.headers),
              connectTimeoutMs: 6000,
              readTimeoutMs: 10000,
            });
            if (!res || res.status < 200 || res.status >= 400 || !res.body) return null;
            var parsed = res.body;
            var trimmed = String(res.body).trim();
            if (trimmed.charAt(0) === '{') {
              try { parsed = JSON.parse(trimmed); } catch (_e) { parsed = trimmed; }
            }
            if (typeof parsed === 'string') {
              return normalizePluginLyricResult(parsed, 'HTTP API · ' + scriptRecord.name);
            }
            var lrc = cfg.lyricPath ? readJsonPath(parsed, cfg.lyricPath) : (parsed.lyric || (parsed.data && parsed.data.lyric) || parsed.lrc);
            var tlrc = cfg.tlyricPath ? readJsonPath(parsed, cfg.tlyricPath) : (parsed.tlyric || (parsed.data && parsed.data.tlyric));
            var rlrc = cfg.rlyricPath ? readJsonPath(parsed, cfg.rlyricPath) : (parsed.rlyric || (parsed.data && parsed.data.rlyric));
            return normalizePluginLyricResult({ lyric: lrc, tlyric: tlrc, rlyric: rlrc }, 'HTTP API · ' + scriptRecord.name);
          } catch (_err) {
            return null;
          }
        },
      };
    }

    function createAdapterRuntime(scriptRecord, onAsyncInited) {
      var kind = scriptRecord.kind || detectCustomScriptKind(scriptRecord.code);
      if (kind === 'http-api') return createHttpApiRuntime(scriptRecord);
      if (kind === 'musicfree') return createSandboxedMusicFreeRuntime(scriptRecord);
      return createSandboxedLxRuntime(scriptRecord, onAsyncInited);
    }

    function disposeAllRuntimes() {
      runtimes.forEach(function (rt) {
        try {
          if (rt && typeof rt.dispose === 'function') rt.dispose();
        } catch (_e) {
          // ignore
        }
      });
      runtimes.clear();
    }

    function rebuildRuntimes() {
      disposeAllRuntimes();
      if (!state.disclaimerAccepted) return;
      var refreshTimer = null;
      function schedulePanelRefresh() {
        if (refreshTimer) return;
        refreshTimer = setTimeout(function () {
          refreshTimer = null;
          try {
            ctx.ui.refreshPanel();
          } catch (_e) {
            // ignore
          }
        }, 60);
      }
      for (var i = 0; i < state.scripts.length; i += 1) {
        var sc = state.scripts[i];
        if (!sc.enabled) continue;
        var rt = createAdapterRuntime(sc, schedulePanelRefresh);
        runtimes.set(sc.id, rt);
        if (!rt.initedReceived && !rt.error) {
          void rt.waitForInited(ASYNC_INIT_TIMEOUT_MS).then(schedulePanelRefresh);
        }
      }
    }

    rebuildRuntimes();

    // ---- Quality & Platform Metadata Mapping ----
    function mapQualityOrder(preferred) {
      if (preferred === 'high') return ['hires', 'flac24bit', 'master', 'atmos', 'flac', '320k', '128k'];
      if (preferred === 'flac') return ['flac', 'flac24bit', '320k', '128k'];
      if (preferred === '320') return ['320k', '128k'];
      return ['128k'];
    }

    function lxQualityToMelune(lxQ) {
      var q = String(lxQ || '').toLowerCase();
      if (
        q === 'flac24bit' ||
        q === 'hires' ||
        q === 'master' ||
        q === 'atmos' ||
        q === 'atmos_plus' ||
        q === 'flac_24bit'
      ) {
        return 'high';
      }
      if (q === 'flac') return 'flac';
      if (q === '320k') return '320';
      return '128';
    }

    function formatInterval(durationSec) {
      var secTotal = Math.max(0, Math.round(Number(durationSec) || 0));
      if (!secTotal) return '';
      var min = Math.floor(secTotal / 60);
      var sec = secTotal % 60;
      return String(min) + ':' + (sec < 10 ? '0' + sec : String(sec));
    }

    function formatLxSinger(song) {
      if (song && Array.isArray(song.artists) && song.artists.length > 0) {
        var joined = song.artists
          .map(function (a) {
            return String((a && a.name) || '').trim();
          })
          .filter(Boolean)
          .join('、');
        if (joined) return joined;
      }
      var raw = String((song && song.artist) || '').trim();
      if (!raw) return '';
      return raw.replace(/\s*[/／,，&]\s*/g, '、');
    }

    function buildLxTypes(song, sourceCode) {
      var typesObj = {};
      var typesArr = [];
      if (sourceCode === 'kg') {
        var h128 = String((song && song.hash) || '').trim();
        var h320 = String((song && song.hash320) || '').trim();
        var hFlac = String((song && song.hashFlac) || '').trim();
        var hHigh = String((song && song.hashHigh) || '').trim();
        function addKgType(key, hashVal) {
          if (!hashVal) return;
          typesObj[key] = { size: '', hash: hashVal };
          typesArr.push({ type: key, size: '', hash: hashVal });
        }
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
      var stdQualities = ['128k', '320k', 'flac', 'flac24bit', 'hires', 'master'];
      for (var i = 0; i < stdQualities.length; i += 1) {
        var key = stdQualities[i];
        typesObj[key] = { size: '' };
        typesArr.push({ type: key, size: '' });
      }
      return { _types: typesObj, types: typesArr };
    }

    function extractPlatformIdentifiers(song) {
      var rawId = String((song && song.id) || '').trim();
      var sourceTrackId = String((song && song.sourceTrackId) || '').trim();
      var sourcePlatform = String((song && song.sourcePlatform) || '').trim().toLowerCase();
      var extra = song && song.extra && typeof song.extra === 'object' ? song.extra : {};
      var hash = String((song && song.hash) || '').trim();
      var found = {};

      // KuGou (kg)
      if (
        hash ||
        rawId.indexOf('kg_') === 0 ||
        rawId.indexOf('omni:kugou:') === 0 ||
        sourceTrackId.indexOf('kugou:') === 0 ||
        sourcePlatform === 'kugou' ||
        sourcePlatform === 'kg'
      ) {
        var kgHash =
          hash ||
          String(extra.kugouHash || extra.hash || '').trim() ||
          sourceTrackId.replace(/^kugou:/i, '').trim() ||
          rawId.replace(/^(?:omni:kugou:|kg_)/i, '').trim();
        if (kgHash) {
          found.kg = { hash: kgHash };
        }
      }

      // NetEase (wy)
      if (
        rawId.indexOf('ncm_') === 0 ||
        rawId.indexOf('wy_') === 0 ||
        rawId.indexOf('omni:netease:') === 0 ||
        sourceTrackId.indexOf('netease:') === 0 ||
        sourcePlatform === 'netease' ||
        sourcePlatform === 'wy' ||
        sourcePlatform === 'ncm' ||
        extra.neteaseId ||
        extra.ncmId
      ) {
        var wyCandidate = String(
          extra.neteaseId ||
            extra.ncmId ||
            (sourceTrackId.indexOf('netease:') === 0 ? sourceTrackId.slice('netease:'.length) : '') ||
            (rawId.indexOf('omni:netease:') === 0 ? rawId.slice('omni:netease:'.length) : '') ||
            (rawId.indexOf('ncm_') === 0 ? rawId.slice(4) : '') ||
            (rawId.indexOf('wy_') === 0 ? rawId.slice(3) : '') ||
            sourceTrackId ||
            rawId,
        ).trim();
        var wyDigits = /(\d{4,})/.exec(wyCandidate);
        var wyId = wyDigits ? wyDigits[1] : wyCandidate.replace(/^(?:omni:netease:|netease:|ncm_|wy_)/i, '');
        if (wyId) {
          found.wy = { id: wyId };
        }
      }

      // QQ Music (tx)
      if (
        rawId.indexOf('qqm_') === 0 ||
        rawId.indexOf('tx_') === 0 ||
        rawId.indexOf('omni:qq:') === 0 ||
        sourceTrackId.indexOf('qq:') === 0 ||
        sourcePlatform === 'qq' ||
        sourcePlatform === 'tx' ||
        sourcePlatform === 'qqmusic' ||
        extra.qqMid ||
        extra.songmid
      ) {
        var qqMid = String(
          extra.qqMid ||
            extra.songmid ||
            (sourceTrackId.indexOf('qq:') === 0 ? sourceTrackId.slice('qq:'.length) : '') ||
            (rawId.indexOf('omni:qq:') === 0 ? rawId.slice('omni:qq:'.length) : '') ||
            (rawId.indexOf('qqm_') === 0 ? rawId.slice(4) : '') ||
            (rawId.indexOf('tx_') === 0 ? rawId.slice(3) : '') ||
            sourceTrackId ||
            rawId,
        ).trim();
        var mediaMid = String(extra.mediaMid || extra.strMediaMid || qqMid).trim();
        var qqSongId = String(extra.qqSongId || extra.songId || (song && song.mixSongId) || qqMid).trim();
        if (qqMid) {
          found.tx = {
            songmid: qqMid,
            strMediaMid: mediaMid || qqMid,
            songId: qqSongId || qqMid,
            albumMid: String(extra.albumMid || '').trim(),
          };
        }
      }

      // KuWo (kw)
      if (
        rawId.indexOf('kw_') === 0 ||
        rawId.indexOf('omni:kuwo:') === 0 ||
        sourceTrackId.indexOf('kuwo:') === 0 ||
        sourcePlatform === 'kuwo' ||
        sourcePlatform === 'kw' ||
        extra.kuwoRid ||
        extra.rid
      ) {
        var kwRid = String(
          extra.kuwoRid ||
            extra.rid ||
            (sourceTrackId.indexOf('kuwo:') === 0 ? sourceTrackId.slice('kuwo:'.length) : '') ||
            (rawId.indexOf('omni:kuwo:') === 0 ? rawId.slice('omni:kuwo:'.length) : '') ||
            (rawId.indexOf('kw_') === 0 ? rawId.slice(3) : '') ||
            sourceTrackId ||
            rawId,
        )
          .replace(/^MUSIC_/i, '')
          .trim();
        if (kwRid) {
          found.kw = { rid: kwRid };
        }
      }

      // Migu (mg)
      if (
        rawId.indexOf('mg_') === 0 ||
        rawId.indexOf('omni:migu:') === 0 ||
        sourceTrackId.indexOf('migu:') === 0 ||
        sourcePlatform === 'migu' ||
        sourcePlatform === 'mg' ||
        extra.miguCopyrightId ||
        extra.copyrightId
      ) {
        var mgCid = String(
          extra.miguCopyrightId ||
            extra.copyrightId ||
            (sourceTrackId.indexOf('migu:') === 0 ? sourceTrackId.slice('migu:'.length) : '') ||
            (rawId.indexOf('omni:migu:') === 0 ? rawId.slice('omni:migu:'.length) : '') ||
            (rawId.indexOf('mg_') === 0 ? rawId.slice(3) : '') ||
            sourceTrackId ||
            rawId,
        ).trim();
        if (mgCid) {
          found.mg = {
            copyrightId: mgCid,
            songId: String(extra.miguSongId || extra.songId || mgCid).trim(),
          };
        }
      }

      // Qishui (qs)
      if (rawId.indexOf('qishui_') === 0 || sourcePlatform === 'qishui' || sourcePlatform === 'qs') {
        var qsId = rawId.replace(/^qishui_/i, '').trim() || sourceTrackId;
        if (qsId) {
          found.qs = { id: qsId };
        }
      }

      return found;
    }

    function buildLxMusicInfo(song, sourceCode) {
      var ids = extractPlatformIdentifiers(song);
      var rawId = String((song && song.id) || '').trim();
      var cleanFallback = rawId.replace(/^(?:omni:[a-z]+:|ncm_|wy_|qqm_|tx_|qishui_|kw_|mg_|kg_)/i, '');
      var hash = String((song && song.hash) || (ids.kg && ids.kg.hash) || '').trim();
      var durationSec = Math.max(0, Math.round(Number((song && song.duration) || 0)));
      var builtTypes = buildLxTypes(song, sourceCode);
      var mixSongId = song && song.mixSongId ? String(song.mixSongId) : '';

      var primaryId = cleanFallback || hash;
      var songmid = primaryId;
      var strMediaMid = primaryId;
      var songId = mixSongId || primaryId;
      var copyrightId = '';
      var albumMid = '';

      if (sourceCode === 'kg') {
        primaryId = hash || cleanFallback;
        songmid = primaryId;
        strMediaMid = primaryId;
        songId = mixSongId || primaryId;
      } else if (sourceCode === 'wy' && ids.wy) {
        primaryId = ids.wy.id;
        songmid = ids.wy.id;
        strMediaMid = ids.wy.id;
        songId = ids.wy.id;
      } else if (sourceCode === 'tx' && ids.tx) {
        primaryId = ids.tx.songmid;
        songmid = ids.tx.songmid;
        strMediaMid = ids.tx.strMediaMid || ids.tx.songmid;
        songId = ids.tx.songId || ids.tx.songmid;
        albumMid = ids.tx.albumMid || '';
      } else if (sourceCode === 'kw' && ids.kw) {
        primaryId = ids.kw.rid;
        songmid = ids.kw.rid;
        strMediaMid = ids.kw.rid;
        songId = ids.kw.rid;
      } else if (sourceCode === 'mg' && ids.mg) {
        primaryId = ids.mg.copyrightId;
        songmid = ids.mg.copyrightId;
        strMediaMid = ids.mg.copyrightId;
        songId = ids.mg.songId || ids.mg.copyrightId;
        copyrightId = ids.mg.copyrightId;
      }

      var info = {
        id: primaryId,
        songmid: songmid,
        strMediaMid: strMediaMid,
        mediaMid: strMediaMid,
        songId: songId,
        hash: sourceCode === 'kg' ? hash || primaryId : hash || undefined,
        name: String((song && song.title) || '').trim(),
        singer: formatLxSinger(song),
        albumName: String((song && song.album) || '').trim(),
        albumId: song && song.albumId ? String(song.albumId) : '',
        interval: formatInterval(durationSec),
        source: sourceCode,
        _types: builtTypes._types,
        types: builtTypes.types,
      };
      if (sourceCode === 'kw') {
        info.rid = primaryId;
      }
      if (sourceCode === 'tx' && albumMid) {
        info.albumMid = albumMid;
      }
      if (sourceCode === 'mg' && copyrightId) {
        info.copyrightId = copyrightId;
      }
      return info;
    }

    function getDeclaredMusicUrlSources(declaredSources) {
      var keys = Object.keys(declaredSources || {});
      return keys.filter(function (k) {
        var cfg = declaredSources[k];
        return !cfg || !Array.isArray(cfg.actions) || cfg.actions.indexOf('musicUrl') >= 0;
      });
    }

    function resolveCandidateSourcesForSong(song, declaredSources) {
      var declared = getDeclaredMusicUrlSources(declaredSources);
      if (!declared.length) return [];
      var ids = extractPlatformIdentifiers(song);
      var preferred = [];
      var order = ['kg', 'wy', 'tx', 'kw', 'mg', 'qs'];
      for (var i = 0; i < order.length; i += 1) {
        var code = order[i];
        if (ids[code] && declared.indexOf(code) >= 0) {
          preferred.push(code);
        }
      }
      return preferred;
    }

    // ---- Cross-Platform Public Search Matching (LRU max 200) ----
    var UNWANTED_STRICT_KEYWORDS = [
      '伴奏',
      '纯音乐',
      'instrumental',
      'karaoke',
      'ktv',
      '翻唱',
      'cover',
      'dj',
      'remix',
      '加速版',
      '变速',
      '慢摇',
      '铃声',
      '片段',
      '试听',
      '戏腔',
      '唢呐',
      '吉他版',
      '钢琴版',
    ];

    function decodeHtmlEntities(str) {
      return String(str || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .trim();
    }

    function stripBrackets(s) {
      return String(s || '')
        .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function normalizeText(s) {
      return String(s || '')
        .toLowerCase()
        .replace(/[\s\-_'"`.,·•!！?？/\\()\[\]（）【】《》~～:：;；]+/g, '')
        .trim();
    }

    function splitArtists(artistStr) {
      return String(artistStr || '')
        .split(/\s*(?:[/／,，、&+]|feat\.?|ft\.?)\s*/i)
        .map(function (a) {
          return normalizeText(a);
        })
        .filter(Boolean);
    }

    function getPrimaryArtistName(song) {
      if (song && Array.isArray(song.artists) && song.artists.length > 0) {
        var first = String((song.artists[0] && song.artists[0].name) || '').trim();
        if (first) return first;
      }
      var raw = String((song && song.artist) || '').trim();
      if (!raw) return '';
      var parts = raw.split(/\s*(?:[/／,，、&]|feat\.?|ft\.?)\s*/i);
      return String(parts[0] || raw).trim();
    }

    function bigramDice(a, b) {
      if (!a || !b) return 0;
      if (a === b) return 1;
      if (a.length < 2 || b.length < 2) {
        return a.indexOf(b) >= 0 || b.indexOf(a) >= 0 ? 0.65 : 0;
      }
      var counts = {};
      for (var i = 0; i < a.length - 1; i += 1) {
        var bg = a.slice(i, i + 2);
        counts[bg] = (counts[bg] || 0) + 1;
      }
      var overlap = 0;
      for (var j = 0; j < b.length - 1; j += 1) {
        var bg2 = b.slice(j, j + 2);
        if (counts[bg2] > 0) {
          counts[bg2] -= 1;
          overlap += 1;
        }
      }
      return (2 * overlap) / (a.length - 1 + (b.length - 1));
    }

    function containsKeywordWord(lowerText, kw) {
      if (!lowerText) return false;
      if (/^[a-z]+$/.test(kw)) {
        var re = new RegExp('(^|[^a-z])' + kw + '([^a-z]|$)', 'i');
        return re.test(lowerText);
      }
      return lowerText.indexOf(kw) >= 0;
    }

    function scoreSearchCandidate(targetSong, cand) {
      if (!targetSong || !cand || !cand.title) return -1;
      var targetRawTitle = String(targetSong.title || '').trim();
      var targetRawAlbum = String(targetSong.album || '').trim();
      var targetCombinedLower = (targetRawTitle + ' ' + targetRawAlbum).toLowerCase();
      var candTitleLower = String(cand.title || '').toLowerCase();
      var candArtistLower = String(cand.artist || '').toLowerCase();
      var candCombinedLower = candTitleLower + ' ' + candArtistLower;

      // Reject 伴奏 / 翻唱 / DJ / Remix / 铃声 etc. unless target explicitly asks for them
      for (var k = 0; k < UNWANTED_STRICT_KEYWORDS.length; k += 1) {
        var kw = UNWANTED_STRICT_KEYWORDS[k];
        if (!containsKeywordWord(targetCombinedLower, kw) && containsKeywordWord(candCombinedLower, kw)) {
          return -1;
        }
      }

      var targetNormFull = normalizeText(targetRawTitle);
      var targetNormClean = normalizeText(stripBrackets(targetRawTitle)) || targetNormFull;
      var candNormFull = normalizeText(cand.title);
      var candNormClean = normalizeText(stripBrackets(cand.title)) || candNormFull;
      if (!targetNormFull || !candNormFull) return -1;

      var score = 0;

      // 1. Title similarity (0..60)
      var titlePts = 0;
      if (targetNormFull === candNormFull) {
        titlePts = 60;
      } else if (targetNormClean === candNormClean) {
        titlePts = 52;
      } else if (
        (candNormClean.indexOf(targetNormClean) >= 0 || targetNormClean.indexOf(candNormClean) >= 0) &&
        Math.min(targetNormClean.length, candNormClean.length) / Math.max(targetNormClean.length, candNormClean.length) >= 0.45
      ) {
        titlePts = 38;
      } else {
        titlePts = Math.round(bigramDice(targetNormClean, candNormClean) * 40);
      }
      if (titlePts < 18) return -1;
      score += titlePts;

      // Penalize live version when studio version is requested
      var targetWantsLive =
        containsKeywordWord(targetCombinedLower, 'live') || targetCombinedLower.indexOf('现场') >= 0;
      var candIsLive =
        containsKeywordWord(candTitleLower, 'live') || candTitleLower.indexOf('现场') >= 0;
      if (!targetWantsLive && candIsLive) {
        score -= 18;
      }

      // 2. Artist similarity (0..30)
      var targetArtists = splitArtists(formatLxSinger(targetSong));
      var candArtists = splitArtists(cand.artist);
      if (targetArtists.length > 0 && candArtists.length > 0) {
        var matchedArtist = false;
        var exactArtist = false;
        for (var i = 0; i < targetArtists.length; i += 1) {
          for (var j = 0; j < candArtists.length; j += 1) {
            if (targetArtists[i] === candArtists[j]) {
              exactArtist = true;
              matchedArtist = true;
              break;
            }
            if (
              targetArtists[i].length >= 2 &&
              candArtists[j].length >= 2 &&
              (targetArtists[i].indexOf(candArtists[j]) >= 0 || candArtists[j].indexOf(targetArtists[i]) >= 0)
            ) {
              matchedArtist = true;
            }
          }
          if (exactArtist) break;
        }
        if (exactArtist) {
          score += 30;
        } else if (matchedArtist) {
          score += 22;
        } else {
          score -= 26;
        }
      }

      // 3. Duration similarity (-25..+15)
      var targetDur = Math.round(Number(targetSong.duration) || 0);
      var candDur = Math.round(Number(cand.duration) || 0);
      if (targetDur > 0 && candDur > 0) {
        var diff = Math.abs(targetDur - candDur);
        if (diff > 60) return -1;
        if (diff <= 3) score += 15;
        else if (diff <= 8) score += 10;
        else if (diff <= 15) score += 3;
        else if (diff > 30) score -= 22;
      }

      return score;
    }

    function parseDurationToSeconds(val) {
      if (typeof val === 'number' && isFinite(val)) {
        return val > 10000 ? Math.round(val / 1000) : Math.round(val);
      }
      var s = String(val || '').trim();
      if (!s) return 0;
      if (/^\d+$/.test(s)) {
        var n = parseInt(s, 10);
        return n > 10000 ? Math.round(n / 1000) : n;
      }
      var m = /^(\d+):(\d{1,2})$/.exec(s);
      if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      return 0;
    }

    function buildSearchKeyword(song) {
      var rawTitle = String((song && song.title) || '').trim();
      var cleanTitle = stripBrackets(rawTitle) || rawTitle;
      var primaryArtist = getPrimaryArtistName(song);
      if (primaryArtist && cleanTitle.toLowerCase().indexOf(primaryArtist.toLowerCase()) < 0) {
        return cleanTitle + ' ' + primaryArtist;
      }
      return cleanTitle;
    }

    async function searchKuwoCatalog(keyword) {
      var url =
        'http://search.kuwo.cn/r.s?client=kt&all=' +
        encodeURIComponent(keyword) +
        '&pn=0&rn=10&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1';
      var res = await ctx.http.request({
        method: 'GET',
        url: url,
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'http://www.kuwo.cn/',
        },
        connectTimeoutMs: 4000,
        readTimeoutMs: 6500,
      });
      if (!res || res.status < 200 || res.status >= 400 || !res.body) return [];
      var parsed = null;
      try {
        parsed = JSON.parse(String(res.body).replace(/'/g, '"'));
      } catch (_e) {
        try {
          parsed = JSON.parse(String(res.body));
        } catch (_e2) {
          return [];
        }
      }
      var list = parsed && Array.isArray(parsed.abslist) ? parsed.abslist : [];
      var out = [];
      for (var i = 0; i < list.length; i += 1) {
        var it = list[i];
        if (!it) continue;
        var rid = String(it.MUSICRID || it.DC_TARGETID || '').replace(/^MUSIC_/i, '').trim();
        if (!rid) continue;
        var title = decodeHtmlEntities(it.SONGNAME || it.NAME || '');
        var artist = decodeHtmlEntities(String(it.ARTIST || '').replace(/&/g, '、'));
        var album = decodeHtmlEntities(it.ALBUM || '');
        var dur = parseDurationToSeconds(it.DURATION);
        var built = buildLxTypes(null, 'kw');
        out.push({
          title: title,
          artist: artist,
          album: album,
          duration: dur,
          musicInfo: {
            id: rid,
            rid: rid,
            songmid: rid,
            strMediaMid: rid,
            mediaMid: rid,
            songId: rid,
            name: title,
            singer: artist,
            albumName: album,
            albumId: String(it.ALBUMID || ''),
            interval: formatInterval(dur),
            source: 'kw',
            _types: built._types,
            types: built.types,
          },
        });
      }
      return out;
    }

    async function searchQqCatalog(keyword) {
      var list = [];
      try {
        var payload = {
          comm: { ct: '19', cv: '1859', uin: '0' },
          req: {
            method: 'DoSearchForQQMusicDesktop',
            module: 'music.search.SearchCgiService',
            param: {
              grp: 1,
              num_per_page: 10,
              page_num: 1,
              query: keyword,
              search_type: 0,
            },
          },
        };
        var res = await ctx.http.request({
          method: 'POST',
          url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
          headers: {
            'Content-Type': 'application/json',
            Referer: 'https://y.qq.com/',
            Origin: 'https://y.qq.com',
            'User-Agent': DESKTOP_UA,
          },
          body: JSON.stringify(payload),
          connectTimeoutMs: 4000,
          readTimeoutMs: 6500,
        });
        if (res && res.status >= 200 && res.status < 400 && res.body) {
          var data = JSON.parse(res.body);
          var rawList =
            data &&
            data.req &&
            data.req.data &&
            data.req.data.body &&
            data.req.data.body.song &&
            Array.isArray(data.req.data.body.song.list)
              ? data.req.data.body.song.list
              : [];
          list = rawList;
        }
      } catch (_e) {
        // try fallback endpoint
      }

      if (!list.length) {
        try {
          var fbRes = await ctx.http.request({
            method: 'GET',
            url:
              'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=' +
              encodeURIComponent(keyword) +
              '&p=1&n=10&format=json&cr=1&new_json=1',
            headers: {
              Referer: 'https://y.qq.com/',
              'User-Agent': DESKTOP_UA,
            },
            connectTimeoutMs: 4000,
            readTimeoutMs: 6500,
          });
          if (fbRes && fbRes.status >= 200 && fbRes.status < 400 && fbRes.body) {
            var fbData = JSON.parse(fbRes.body);
            if (fbData && fbData.data && fbData.data.song && Array.isArray(fbData.data.song.list)) {
              list = fbData.data.song.list;
            }
          }
        } catch (_e2) {
          return [];
        }
      }

      var out = [];
      for (var i = 0; i < list.length; i += 1) {
        var it = list[i];
        if (!it) continue;
        var mid = String(it.mid || it.songmid || '').trim();
        if (!mid) continue;
        var mediaMid = String((it.file && it.file.media_mid) || it.strMediaMid || mid).trim();
        var songId = String(it.id || it.songid || mid).trim();
        var title = decodeHtmlEntities(it.name || it.title || it.songname || '');
        var singers = Array.isArray(it.singer)
          ? it.singer
              .map(function (s) {
                return String((s && s.name) || '').trim();
              })
              .filter(Boolean)
              .join('、')
          : '';
        var album = decodeHtmlEntities((it.album && it.album.name) || it.albumname || '');
        var albumMid = String((it.album && it.album.mid) || it.albummid || '').trim();
        var dur = parseDurationToSeconds(it.interval);
        var built = buildLxTypes(null, 'tx');
        out.push({
          title: title,
          artist: singers,
          album: album,
          duration: dur,
          musicInfo: {
            id: mid,
            songmid: mid,
            strMediaMid: mediaMid || mid,
            mediaMid: mediaMid || mid,
            songId: songId,
            albumMid: albumMid,
            name: title,
            singer: singers,
            albumName: album,
            albumId: String((it.album && it.album.id) || ''),
            interval: formatInterval(dur),
            source: 'tx',
            _types: built._types,
            types: built.types,
          },
        });
      }
      return out;
    }

    async function searchNeteaseCatalog(keyword) {
      var list = [];
      try {
        var res = await ctx.http.request({
          method: 'POST',
          url: 'https://music.163.com/api/cloudsearch/pc',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Referer: 'https://music.163.com/',
            'User-Agent': DESKTOP_UA,
          },
          body: 's=' + encodeURIComponent(keyword) + '&type=1&offset=0&limit=10&total=true',
          connectTimeoutMs: 4000,
          readTimeoutMs: 6500,
        });
        if (res && res.status >= 200 && res.status < 400 && res.body) {
          var data = JSON.parse(res.body);
          if (data && data.result && Array.isArray(data.result.songs)) {
            list = data.result.songs;
          }
        }
      } catch (_e) {
        // fallback below
      }

      if (!list.length) {
        try {
          var fbRes = await ctx.http.request({
            method: 'GET',
            url:
              'https://music.163.com/api/search/get/web?s=' +
              encodeURIComponent(keyword) +
              '&type=1&offset=0&limit=10',
            headers: {
              Referer: 'https://music.163.com/',
              'User-Agent': DESKTOP_UA,
            },
            connectTimeoutMs: 4000,
            readTimeoutMs: 6500,
          });
          if (fbRes && fbRes.status >= 200 && fbRes.status < 400 && fbRes.body) {
            var fbData = JSON.parse(fbRes.body);
            if (fbData && fbData.result && Array.isArray(fbData.result.songs)) {
              list = fbData.result.songs;
            }
          }
        } catch (_e2) {
          return [];
        }
      }

      var out = [];
      for (var i = 0; i < list.length; i += 1) {
        var it = list[i];
        if (!it || !it.id) continue;
        var wyId = String(it.id).trim();
        var title = decodeHtmlEntities(it.name || '');
        var arArr = Array.isArray(it.ar) ? it.ar : Array.isArray(it.artists) ? it.artists : [];
        var singer = arArr
          .map(function (a) {
            return String((a && a.name) || '').trim();
          })
          .filter(Boolean)
          .join('、');
        var al = it.al || it.album || {};
        var album = decodeHtmlEntities(al.name || '');
        var dur = parseDurationToSeconds(it.dt || it.duration || 0);
        var built = buildLxTypes(null, 'wy');
        out.push({
          title: title,
          artist: singer,
          album: album,
          duration: dur,
          musicInfo: {
            id: wyId,
            songmid: wyId,
            strMediaMid: wyId,
            mediaMid: wyId,
            songId: wyId,
            name: title,
            singer: singer,
            albumName: album,
            albumId: al.id ? String(al.id) : '',
            interval: formatInterval(dur),
            source: 'wy',
            _types: built._types,
            types: built.types,
          },
        });
      }
      return out;
    }

    async function searchKugouCatalog(keyword) {
      // Use host ctx.kugou.searchSongs when kugou.api permission is granted
      var hasKugouPerm =
        Array.isArray(ctx.permissions) && ctx.permissions.indexOf('kugou.api') >= 0;
      if (hasKugouPerm && ctx.kugou && typeof ctx.kugou.searchSongs === 'function') {
        try {
          var hostRes = await ctx.kugou.searchSongs(keyword, 1, 10);
          var hostSongs = hostRes && Array.isArray(hostRes.songs) ? hostRes.songs : [];
          if (hostSongs.length > 0) {
            return hostSongs
              .filter(function (s) {
                return Boolean(s && s.hash);
              })
              .map(function (s) {
                return {
                  title: String(s.title || '').trim(),
                  artist: formatLxSinger(s),
                  album: String(s.album || '').trim(),
                  duration: parseDurationToSeconds(s.duration),
                  musicInfo: buildLxMusicInfo(s, 'kg'),
                };
              });
          }
        } catch (_e) {
          // fall back to public HTTP search
        }
      }

      var list = [];
      try {
        var res = await ctx.http.request({
          method: 'GET',
          url:
            'https://songsearch.kugou.com/song_search_v2?keyword=' +
            encodeURIComponent(keyword) +
            '&page=1&pagesize=10&platform=WebFilter&iscorrection=1',
          headers: {
            Referer: 'https://www.kugou.com/',
            'User-Agent': DESKTOP_UA,
          },
          connectTimeoutMs: 4000,
          readTimeoutMs: 6500,
        });
        if (res && res.status >= 200 && res.status < 400 && res.body) {
          var data = JSON.parse(res.body);
          if (data && data.data && Array.isArray(data.data.lists)) {
            list = data.data.lists;
          }
        }
      } catch (_e2) {
        // try mobilecdn fallback
      }

      if (!list.length) {
        try {
          var fb = await ctx.http.request({
            method: 'GET',
            url:
              'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' +
              encodeURIComponent(keyword) +
              '&page=1&pagesize=10',
            headers: {
              'User-Agent': DESKTOP_UA,
            },
            connectTimeoutMs: 4000,
            readTimeoutMs: 6500,
          });
          if (fb && fb.status >= 200 && fb.status < 400 && fb.body) {
            var fbData = JSON.parse(fb.body);
            if (fbData && fbData.data && Array.isArray(fbData.data.info)) {
              list = fbData.data.info;
            }
          }
        } catch (_e3) {
          return [];
        }
      }

      var out = [];
      for (var i = 0; i < list.length; i += 1) {
        var it = list[i];
        if (!it) continue;
        var h128 = String(it.FileHash || it.hash || '').trim();
        if (!h128) continue;
        var h320 = String(it.HQFileHash || it['320hash'] || '').trim();
        var hFlac = String(it.SQFileHash || it.sqhash || '').trim();
        var hHigh = String(it.ResFileHash || it.SuperFileHash || '').trim();
        var title = decodeHtmlEntities(it.SongName || it.songname || '');
        var singer = decodeHtmlEntities(it.SingerName || it.singername || '').replace(/\s*[/／,，&]\s*/g, '、');
        var album = decodeHtmlEntities(it.AlbumName || it.album_name || '');
        var dur = parseDurationToSeconds(it.Duration || it.duration || 0);
        var fakeSong = {
          id: 'kg_' + h128,
          hash: h128,
          hash320: h320,
          hashFlac: hFlac,
          hashHigh: hHigh,
          mixSongId: it.MixSongID || it.audio_id || '',
          albumId: String(it.AlbumID || it.album_id || ''),
          title: title,
          artist: singer,
          album: album,
          duration: dur,
        };
        out.push({
          title: title,
          artist: singer,
          album: album,
          duration: dur,
          musicInfo: buildLxMusicInfo(fakeSong, 'kg'),
        });
      }
      return out;
    }

    async function searchMiguCatalog(keyword) {
      var res = await ctx.http.request({
        method: 'GET',
        url:
          'https://pd.musicapp.migu.cn/MIGUM3.0/v1.0/content/search_all.do?text=' +
          encodeURIComponent(keyword) +
          '&pageNo=1&pageSize=10&searchSwitch=%7B%22song%22%3A1%7D',
        headers: {
          Referer: 'https://music.migu.cn/',
          channel: '0146921',
          'User-Agent': DESKTOP_UA,
        },
        connectTimeoutMs: 4000,
        readTimeoutMs: 6500,
      });
      if (!res || res.status < 200 || res.status >= 400 || !res.body) return [];
      var data = null;
      try {
        data = JSON.parse(res.body);
      } catch (_e) {
        return [];
      }
      var list =
        data && data.songResultData && Array.isArray(data.songResultData.result)
          ? data.songResultData.result
          : [];
      var out = [];
      for (var i = 0; i < list.length; i += 1) {
        var it = list[i];
        if (!it) continue;
        var cid = String(it.copyrightId || it.id || '').trim();
        if (!cid) continue;
        var title = decodeHtmlEntities(it.name || '');
        var singer = Array.isArray(it.singers)
          ? it.singers
              .map(function (s) {
                return String((s && s.name) || '').trim();
              })
              .filter(Boolean)
              .join('、')
          : '';
        var alb = Array.isArray(it.albums) && it.albums[0] ? it.albums[0] : {};
        var album = decodeHtmlEntities(alb.name || '');
        var dur = parseDurationToSeconds(it.duration || 0);
        var built = buildLxTypes(null, 'mg');
        out.push({
          title: title,
          artist: singer,
          album: album,
          duration: dur,
          musicInfo: {
            id: cid,
            copyrightId: cid,
            songmid: cid,
            strMediaMid: cid,
            mediaMid: cid,
            songId: String(it.id || cid),
            name: title,
            singer: singer,
            albumName: album,
            albumId: alb.id ? String(alb.id) : '',
            interval: formatInterval(dur),
            source: 'mg',
            _types: built._types,
            types: built.types,
          },
        });
      }
      return out;
    }

    async function searchPlatformCatalog(srcCode, keyword) {
      try {
        if (srcCode === 'kw') return await searchKuwoCatalog(keyword);
        if (srcCode === 'tx') return await searchQqCatalog(keyword);
        if (srcCode === 'wy') return await searchNeteaseCatalog(keyword);
        if (srcCode === 'kg') return await searchKugouCatalog(keyword);
        if (srcCode === 'mg') return await searchMiguCatalog(keyword);
      } catch (err) {
        safeLog(
          'warn',
          '[LX:cross-search:' + srcCode + '] ' + (err && err.message ? err.message : String(err || 'search failed')),
        );
      }
      return [];
    }

    async function findCrossPlatformMusicInfo(srcCode, song) {
      var title = String((song && song.title) || '').trim();
      if (!title) return null;
      var artistNorm = normalizeText(getPrimaryArtistName(song));
      var durBucket = Math.round((Number((song && song.duration) || 0) || 0) / 5);
      var cacheKey = srcCode + '|' + normalizeText(title) + '|' + artistNorm + '|' + durBucket;

      var cached = getCrossMatchCache(cacheKey);
      if (cached) {
        return cached.musicInfo;
      }

      var keyword = buildSearchKeyword(song);
      var candidates = await searchPlatformCatalog(srcCode, keyword);
      var best = null;
      var bestScore = -1;
      var minScore = artistNorm ? 48 : 40;

      for (var i = 0; i < candidates.length; i += 1) {
        var sc = scoreSearchCandidate(song, candidates[i]);
        if (sc >= minScore && sc > bestScore) {
          bestScore = sc;
          best = candidates[i];
        }
      }

      var matchedInfo = best ? best.musicInfo : null;
      setCrossMatchCache(cacheKey, matchedInfo);
      return matchedInfo;
    }

    async function tryResolveWithMusicInfo(rt, srcCode, musicInfo, preferredQuality) {
      var desiredOrder = mapQualityOrder(preferredQuality);
      var cfg = (rt.sources && rt.sources[srcCode]) || {};
      var supported =
        Array.isArray(cfg.qualitys) && cfg.qualitys.length ? cfg.qualitys : ['128k', '320k', 'flac'];
      var tryQualities = desiredOrder.filter(function (q) {
        return supported.indexOf(q) >= 0;
      });
      var finalQualities = tryQualities.length ? tryQualities : [supported[0]];
      for (var i = 0; i < finalQualities.length; i += 1) {
        var lxQ = finalQualities[i];
        try {
          var media = await rt.requestMusicUrl(srcCode, lxQ, musicInfo);
          if (media && media.url) {
            return {
              url: media.url,
              headers: media.headers,
              quality: lxQualityToMelune(lxQ),
              sourceTag: '自定义源 · ' + rt.record.name,
              sourcePlatform: srcCode === 'wy' ? 'netease' : 'lx-' + srcCode,
              externalId: String(musicInfo.songmid || musicInfo.id || ''),
            };
          }
        } catch (_e) {
          // try next quality
        }
      }
      return null;
    }

    async function resolveViaRuntime(rt, song, preferredQuality) {
      if (!rt) return null;
      if (!rt.initedReceived && !rt.error) {
        await rt.waitForInited(ASYNC_INIT_TIMEOUT_MS);
      }
      if (!rt.status) return null;

      if (rt.kind === 'musicfree' && typeof rt.resolveMusicFree === 'function') {
        return await rt.resolveMusicFree(song, preferredQuality);
      }

      // 1. Direct native platform ID match
      var directSources = resolveCandidateSourcesForSong(song, rt.sources);
      var triedIds = {};
      for (var i = 0; i < directSources.length; i += 1) {
        var srcCode = directSources[i];
        var directInfo = buildLxMusicInfo(song, srcCode);
        triedIds[srcCode + ':' + String(directInfo.songmid || directInfo.id || '')] = true;
        var directHit = await tryResolveWithMusicInfo(rt, srcCode, directInfo, preferredQuality);
        if (directHit && directHit.url) {
          return directHit;
        }
      }

      // 2. Cross-platform search matching across the script's declared supported platforms
      if (!song || !String(song.title || '').trim()) return null;
      var declared = getDeclaredMusicUrlSources(rt.sources);
      var effectiveDeclared = declared.length ? declared : SEARCHABLE_PLATFORMS;
      var crossPlatforms = [];
      for (var j = 0; j < SEARCHABLE_PLATFORMS.length; j += 1) {
        var p = SEARCHABLE_PLATFORMS[j];
        if (effectiveDeclared.indexOf(p) >= 0 && directSources.indexOf(p) < 0) {
          crossPlatforms.push(p);
        }
      }
      // Also allow re-matching direct platform if direct hash/id failed and search yields a different ID
      for (var k = 0; k < directSources.length; k += 1) {
        var dp = directSources[k];
        if (SEARCHABLE_PLATFORMS.indexOf(dp) >= 0 && crossPlatforms.indexOf(dp) < 0) {
          crossPlatforms.push(dp);
        }
      }

      for (var m = 0; m < crossPlatforms.length; m += 1) {
        var targetSrc = crossPlatforms[m];
        var matchedInfo = await findCrossPlatformMusicInfo(targetSrc, song);
        if (!matchedInfo) continue;
        var matchKey = targetSrc + ':' + String(matchedInfo.songmid || matchedInfo.id || '');
        if (triedIds[matchKey]) continue;
        triedIds[matchKey] = true;
        var crossHit = await tryResolveWithMusicInfo(rt, targetSrc, matchedInfo, preferredQuality);
        if (crossHit && crossHit.url) {
          return crossHit;
        }
      }

      return null;
    }

    // ---- Script Import / Update / Self-Test ----
    async function importScriptCode(rawCode, sourceUrl) {
      var srcUrl = sourceUrl === undefined ? '' : sourceUrl;
      if (!state.disclaimerAccepted) {
        ctx.ui.toast('请先阅读并确认空壳适配器免责声明');
        return false;
      }
      var code = String(rawCode || '').replace(/^\uFEFF/, '').trim();
      if (!code) {
        ctx.ui.toast('请先粘贴或选择自定义音源脚本源码');
        return false;
      }
      if (code.length > MAX_SCRIPT_CHARS) {
        ctx.ui.toast('脚本体积超过 2MB 安全上限，请精简后再导入');
        return false;
      }
      var kind = detectCustomScriptKind(code);
      var meta = parseScriptHeader(code);
      if (kind === 'http-api') {
        try {
          var apiCfg = JSON.parse(code);
          meta = {
            name: String((apiCfg && apiCfg.name) || '自定义 HTTP 音源规则'),
            description: String((apiCfg && apiCfg.description) || '通用 HTTP 自定义 API 解析规则'),
            version: String((apiCfg && apiCfg.version) || '1.0.0'),
            author: String((apiCfg && apiCfg.author) || '用户自建'),
            homepage: String((apiCfg && apiCfg.homepage) || ''),
          };
        } catch (_e) {
          // handled by probe
        }
      } else if (kind === 'musicfree') {
        var platM = /platform\s*:\s*['"]([^'"]+)['"]/.exec(code);
        var verM = /version\s*:\s*['"]([^'"]+)['"]/.exec(code);
        var authM = /author\s*:\s*['"]([^'"]+)['"]/.exec(code);
        if (platM && (!meta.name || meta.name === '未命名自定义音源脚本')) meta.name = platM[1].trim() + ' (MusicFree)';
        if (verM && meta.version === '1.0.0') meta.version = verM[1].trim();
        if (authM && meta.author === '第三方作者') meta.author = authM[1].trim();
      }
      var id = kind + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      var record = {
        id: id,
        kind: kind,
        name: meta.name,
        version: meta.version,
        author: meta.author,
        description: meta.description,
        homepage: meta.homepage,
        sourceUrl: String(srcUrl || '').trim(),
        code: code,
        enabled: true,
        addedAt: Date.now(),
      };
      var probe = createAdapterRuntime(record);
      try {
        await probe.waitForInited(ASYNC_INIT_TIMEOUT_MS);
        if (probe.error) {
          ctx.ui.toast('脚本初始化失败：' + probe.error, 3600);
          return false;
        }
        if (!probe.status) {
          ctx.ui.toast('未识别到有效的 LX v2 / MusicFree / HTTP API 自定义规则，请检查脚本格式', 3600);
          return false;
        }
        var kindLabel = kind === 'musicfree' ? 'MusicFree' : kind === 'http-api' ? 'HTTP API' : 'LX v2';
        var srcList = Object.keys(probe.sources || {}).join('/') || '通用';
        state.scripts = [record].concat(state.scripts).slice(0, MAX_SCRIPTS);
        await saveState();
        rebuildRuntimes();
        activeTab = 'scripts';
        codeInput = '';
        urlInput = '';
        ctx.ui.haptic('success');
        ctx.ui.toast('已导入 [' + kindLabel + ']「' + record.name + '」v' + record.version + '（平台：' + srcList + '）', 3200);
        ctx.ui.refreshPanel();
        return true;
      } finally {
        probe.dispose();
      }
    }

    async function importScriptFromUrl(rawUrl) {
      if (!state.disclaimerAccepted) {
        ctx.ui.toast('请先阅读并确认空壳适配器免责声明');
        return;
      }
      var url = String(rawUrl || '').trim();
      if (!/^https?:\/\/[^\s]+$/i.test(url)) {
        ctx.ui.toast('请输入有效的 http(s):// 脚本直链');
        return;
      }
      importing = true;
      ctx.ui.refreshPanel();
      try {
        var res = await ctx.http.request({
          method: 'GET',
          url: url,
          headers: {
            'User-Agent': 'MELUNE-CustomSourceAdapter/1.1',
            Accept: '*/*',
          },
          connectTimeoutMs: 12000,
          readTimeoutMs: 25000,
        });
        var status = Number((res && res.status) || 0);
        var body = String((res && res.body) || '');
        if (status >= 400 || !body.trim()) {
          throw new Error('HTTP ' + (status || '网络错误'));
        }
        await importScriptCode(body, url);
      } catch (err) {
        ctx.ui.toast('拉取脚本失败：' + ((err && err.message) || '请检查链接是否可访问'), 3500);
      } finally {
        importing = false;
        ctx.ui.refreshPanel();
      }
    }

    function isHttpScriptUrl(u) {
      return /^https?:\/\/[^\s]+$/i.test(String(u || '').trim());
    }

    function appendCacheBuster(rawUrl) {
      var clean = String(rawUrl || '').trim();
      var sep = clean.indexOf('?') >= 0 ? '&' : '?';
      return clean + sep + '_melune_t=' + Date.now();
    }

    function buildPinTrackKey(song) {
      var hash = String((song && song.hash) || '').trim().toLowerCase();
      if (hash) return 'hash:' + hash;
      var id = String((song && song.id) || '').trim().toLowerCase();
      if (id) return 'id:' + id;
      return '';
    }

    async function updateScriptFromUrl(scriptId, options) {
      var silent = Boolean(options && options.silent);
      var target = null;
      for (var i = 0; i < state.scripts.length; i += 1) {
        if (state.scripts[i].id === scriptId) {
          target = state.scripts[i];
          break;
        }
      }
      if (!target || !isHttpScriptUrl(target.sourceUrl)) {
        if (!silent) ctx.ui.toast('该脚本非链接导入，请重新选择本地文件或链接导入');
        return { ok: false, changed: false };
      }
      updatingScriptId = scriptId;
      ctx.ui.refreshPanel();
      var probe = null;
      try {
        var res = await ctx.http.request({
          method: 'GET',
          url: appendCacheBuster(target.sourceUrl),
          headers: {
            'User-Agent': 'MELUNE-CustomSourceAdapter/1.1',
            Accept: '*/*',
            'Cache-Control': 'no-cache',
          },
          connectTimeoutMs: 12000,
          readTimeoutMs: 25000,
        });
        var status = Number((res && res.status) || 0);
        var body = String((res && res.body) || '').replace(/^\uFEFF/, '').trim();
        if (status >= 400 || !body) {
          throw new Error('HTTP ' + (status || '网络错误'));
        }
        if (body.length > MAX_SCRIPT_CHARS) {
          throw new Error('远端脚本超过 2MB 体积上限');
        }
        var nextKind = detectCustomScriptKind(body);
        var meta = parseScriptHeader(body);
        if (nextKind === 'http-api') {
          try {
            var nextApiCfg = JSON.parse(body);
            meta = {
              name: String((nextApiCfg && nextApiCfg.name) || target.name),
              description: String((nextApiCfg && nextApiCfg.description) || target.description),
              version: String((nextApiCfg && nextApiCfg.version) || target.version),
              author: String((nextApiCfg && nextApiCfg.author) || target.author),
              homepage: String((nextApiCfg && nextApiCfg.homepage) || target.homepage || ''),
            };
          } catch (_e) {
            // keep defaults
          }
        }
        var nextRecord = Object.assign({}, target, {
          kind: nextKind,
          name: meta.name,
          version: meta.version,
          author: meta.author,
          description: meta.description,
          homepage: meta.homepage,
          code: body,
          updatedAt: Date.now(),
        });
        probe = createAdapterRuntime(nextRecord);
        await probe.waitForInited(ASYNC_INIT_TIMEOUT_MS);
        if (probe.error) {
          throw new Error('新脚本初始化失败：' + probe.error);
        }
        if (!probe.status) {
          throw new Error('远端内容不是有效的 LX v2 / MusicFree / HTTP API 脚本');
        }
        var changed = body !== target.code || meta.version !== target.version;
        state.scripts = state.scripts.map(function (s) {
          return s.id === scriptId ? nextRecord : s;
        });
        await saveState();
        rebuildRuntimes();
        if (!silent) {
          ctx.ui.haptic('success');
          if (changed) {
            ctx.ui.toast('已更新「' + nextRecord.name + '」v' + target.version + ' -> v' + nextRecord.version, 3200);
          } else {
            ctx.ui.toast('「' + nextRecord.name + '」已是最新脚本 (v' + nextRecord.version + ')', 2600);
          }
        }
        return { ok: true, changed: changed, prevVersion: target.version, nextVersion: nextRecord.version };
      } catch (err) {
        if (!silent) {
          ctx.ui.toast('更新「' + target.name + '」失败：' + ((err && err.message) || '网络异常'), 3500);
        }
        return { ok: false, changed: false };
      } finally {
        if (probe) probe.dispose();
        updatingScriptId = '';
        ctx.ui.refreshPanel();
      }
    }

    async function updateAllUrlScripts() {
      var targets = state.scripts.filter(function (s) {
        return isHttpScriptUrl(s.sourceUrl);
      });
      if (!targets.length || updatingAll) {
        ctx.ui.toast('当前没有可在线更新的链接导入脚本');
        return;
      }
      updatingAll = true;
      ctx.ui.refreshPanel();
      var updatedCount = 0;
      var okCount = 0;
      try {
        for (var i = 0; i < targets.length; i += 1) {
          var r = await updateScriptFromUrl(targets[i].id, { silent: true });
          if (r.ok) okCount += 1;
          if (r.changed) updatedCount += 1;
        }
        ctx.ui.haptic('success');
        if (updatedCount > 0) {
          ctx.ui.toast('已检查 ' + targets.length + ' 个脚本，成功更新 ' + updatedCount + ' 个', 3200);
        } else if (okCount > 0) {
          ctx.ui.toast('已检查 ' + okCount + ' 个链接脚本，全部为最新版本', 2800);
        } else {
          ctx.ui.toast('脚本源暂时无法访问，请检查网络或代理后重试', 3200);
        }
      } finally {
        updatingAll = false;
        ctx.ui.refreshPanel();
      }
    }

    function pickSelfTestSong() {
      // If player.control is granted, try reading the currently playing song
      var hasPlayerPerm =
        Array.isArray(ctx.permissions) && ctx.permissions.indexOf('player.control') >= 0;
      if (hasPlayerPerm && ctx.player && typeof ctx.player.getCurrentTrack === 'function') {
        try {
          var cur = ctx.player.getCurrentTrack();
          if (cur && String(cur.title || '').trim() && !cur.isLiveStream) {
            return cur;
          }
        } catch (_e) {
          // ignore
        }
      }
      if (lastObservedSong && String(lastObservedSong.title || '').trim() && !lastObservedSong.isLiveStream) {
        return lastObservedSong;
      }
      return {
        id: 'lx_selftest',
        hash: '',
        title: '晴天',
        artist: '周杰伦',
        album: '叶惠美',
        duration: 269,
      };
    }

    async function testScriptById(scriptId) {
      if (testingScriptId) return;
      var sc = null;
      for (var i = 0; i < state.scripts.length; i += 1) {
        if (state.scripts[i].id === scriptId) {
          sc = state.scripts[i];
          break;
        }
      }
      if (!sc) return;

      testingScriptId = scriptId;
      ctx.ui.refreshPanel();
      var t0 = Date.now();
      var tempRt = null;
      try {
        var rt = runtimes.get(scriptId);
        if (!rt) {
          tempRt = createAdapterRuntime(sc);
          rt = tempRt;
        }
        rt.clearLastRequestError();
        await rt.waitForInited(ASYNC_INIT_TIMEOUT_MS);
        if (rt.error) {
          throw new Error('初始化异常：' + rt.error);
        }
        if (!rt.status) {
          throw new Error('脚本未注册 request 解析回调');
        }
        var testSong = pickSelfTestSong();
        var hit = await resolveViaRuntime(rt, testSong, '320');
        var latencyMs = Math.max(1, Date.now() - t0);
        if (hit && hit.url) {
          var hostMatch = /^https?:\/\/([^/?#]+)/i.exec(hit.url);
          var host = hostMatch ? hostMatch[1] : 'http';
          var okMsg =
            '「' + testSong.title + '」取链成功 · ' + hit.quality + ' · 节点 ' + host;
          testResults[scriptId] = {
            ok: true,
            latencyMs: latencyMs,
            message: okMsg,
            testedAt: Date.now(),
          };
          ctx.ui.haptic('success');
          ctx.ui.toast('测试通过 (' + latencyMs + 'ms)：' + okMsg, 3200);
        } else {
          var detail =
            rt.lastRequestError ||
            rt.error ||
            '未返回可用音频直链（请检查脚本密钥、平台支持或网络）';
          var failMsg = '「' + testSong.title + '」' + detail;
          testResults[scriptId] = {
            ok: false,
            latencyMs: latencyMs,
            message: failMsg,
            testedAt: Date.now(),
          };
          ctx.ui.toast('测试失败 (' + latencyMs + 'ms)：' + detail, 3600);
        }
      } catch (err) {
        var errLatency = Math.max(1, Date.now() - t0);
        var errMsg = err && err.message ? err.message : String(err || '未知异常');
        testResults[scriptId] = {
          ok: false,
          latencyMs: errLatency,
          message: errMsg,
          testedAt: Date.now(),
        };
        ctx.ui.toast('测试失败：' + errMsg, 3600);
      } finally {
        if (tempRt) tempRt.dispose();
        testingScriptId = '';
        ctx.ui.refreshPanel();
      }
    }

    // ---- Audio Resolver Registration ----
    ctx.registerAudioResolver({
      id: 'melune-lx-source-adapter',
      label: '自定义音源脚本适配器',
      async getPinned(song) {
        var key = buildPinTrackKey(song);
        if (!key || !state.pinnedMap) return null;
        return state.pinnedMap[key] || null;
      },
      async pin(song, candidate, resolvedUrl, headers) {
        var key = buildPinTrackKey(song);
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
          candidate: candidate,
        };
        var keys = Object.keys(state.pinnedMap);
        if (keys.length > 150) {
          delete state.pinnedMap[keys[0]];
        }
        await saveState();
      },
      async unpin(song) {
        var key = buildPinTrackKey(song);
        if (!key || !state.pinnedMap || !state.pinnedMap[key]) return;
        delete state.pinnedMap[key];
        await saveState();
      },
      async searchCandidates(song, quality) {
        if (song && String(song.title || '').trim() && !song.isLiveStream) {
          lastObservedSong = song;
        }
        if (!state.disclaimerAccepted || !state.enableAsAudioSource || !runtimes.size) return [];
        var cands = [];
        var rtList = Array.from(runtimes.values());
        for (var i = 0; i < rtList.length; i += 1) {
          var rt = rtList[i];
          if (!rt.initedReceived && !rt.error) {
            await rt.waitForInited(ASYNC_INIT_TIMEOUT_MS);
          }
          if (!rt.status) continue;
          var srcs = resolveCandidateSourcesForSong(song, rt.sources);
          if (srcs.length > 0) {
            for (var j = 0; j < srcs.length; j += 1) {
              var srcCode = srcs[j];
              var candId =
                'external:lx-adapter:' +
                rt.record.id +
                ':' +
                srcCode +
                ':' +
                String(song.hash || song.id || '');
              rememberCandidateSong(candId, song);
              cands.push({
                id: candId,
                channel: 'external',
                channelLabel: '自定义源 · ' + rt.record.name,
                provider: 'custom',
                sourcePlatform: 'lx-adapter:' + rt.record.id + ':' + srcCode,
                externalId: String(song.hash || song.id || ''),
                title: song.title || '',
                artist: song.artist || '',
                album: song.album || '',
                duration: song.duration || 0,
                quality: quality || '320',
                score: 0.9,
              });
            }
          } else if (song && String(song.title || '').trim()) {
            // Expose cross-platform auto-matching candidate when native platform ID differs
            var autoCandId =
              'external:lx-adapter:' + rt.record.id + ':auto:' + String(song.hash || song.id || song.title);
            rememberCandidateSong(autoCandId, song);
            cands.push({
              id: autoCandId,
              channel: 'external',
              channelLabel: '自定义源 · ' + rt.record.name + ' (跨平台匹配)',
              provider: 'custom',
              sourcePlatform: 'lx-adapter:' + rt.record.id + ':auto',
              externalId: String(song.hash || song.id || ''),
              title: song.title || '',
              artist: song.artist || '',
              album: song.album || '',
              duration: song.duration || 0,
              quality: quality || '320',
              score: 0.85,
            });
          }
        }
        return cands;
      },
      async resolveCandidate(cand, quality) {
        if (
          !state.disclaimerAccepted ||
          !cand ||
          String(cand.sourcePlatform || '').indexOf('lx-adapter:') !== 0
        ) {
          return null;
        }
        var parts = String(cand.sourcePlatform).split(':');
        var scriptId = parts[1] || '';
        var srcCode = parts[2] || '';
        var rt = runtimes.get(scriptId);
        if (!rt) return null;
        if (!rt.initedReceived && !rt.error) {
          await rt.waitForInited(ASYNC_INIT_TIMEOUT_MS);
        }
        if (!rt.status) return null;

        var cachedSong = candidateSongCache.get(cand.id) || {
          id: cand.externalId,
          hash: srcCode === 'kg' ? cand.externalId : '',
          title: cand.title,
          artist: cand.artist,
          album: cand.album,
          duration: cand.duration,
        };

        if (srcCode === 'auto') {
          var autoHit = await resolveViaRuntime(rt, cachedSong, quality);
          if (autoHit && autoHit.url) {
            return {
              url: autoHit.url,
              headers: autoHit.headers,
              quality: autoHit.quality,
              sourceTag: autoHit.sourceTag,
            };
          }
          return null;
        }

        var musicInfo = buildLxMusicInfo(cachedSong, srcCode);
        var directHit = await tryResolveWithMusicInfo(rt, srcCode, musicInfo, quality);
        if (directHit && directHit.url) {
          return {
            url: directHit.url,
            headers: directHit.headers,
            quality: directHit.quality,
            sourceTag: directHit.sourceTag,
          };
        }
        // Fall back to cross-platform matching if direct ID resolution failed
        var fallbackHit = await resolveViaRuntime(rt, cachedSong, quality);
        if (fallbackHit && fallbackHit.url) {
          return {
            url: fallbackHit.url,
            headers: fallbackHit.headers,
            quality: fallbackHit.quality,
            sourceTag: fallbackHit.sourceTag,
          };
        }
        return null;
      },
      async resolveFallback(song, quality) {
        if (song && String(song.title || '').trim() && !song.isLiveStream) {
          lastObservedSong = song;
        }
        if (!state.disclaimerAccepted || !state.enableAsAudioSource || !runtimes.size) return null;
        var rtList = Array.from(runtimes.values());
        for (var i = 0; i < rtList.length; i += 1) {
          var hit = await resolveViaRuntime(rtList[i], song, quality);
          if (hit && hit.url) return hit;
        }
        return null;
      },
    });

    // ---- Lyric Provider Registration (v2.0.0: LX v2 lyric / MusicFree getLyric / HTTP API lyricTemplate) ----
    async function resolveLyricsViaRuntime(rt, song) {
      if (!rt || !song) return null;
      if (!rt.initedReceived && !rt.error) {
        await rt.waitForInited(ASYNC_INIT_TIMEOUT_MS);
      }
      if (!rt.status) return null;
      if (rt.kind === 'musicfree' && typeof rt.resolveLyricForSong === 'function') {
        return await rt.resolveLyricForSong(song);
      }
      if (typeof rt.requestLyric !== 'function') return null;

      var directSources = resolveCandidateSourcesForSong(song, rt.sources);
      var i;
      for (i = 0; i < directSources.length; i += 1) {
        var directHit = await rt.requestLyric(directSources[i], buildLxMusicInfo(song, directSources[i]));
        if (directHit && directHit.lyric) return directHit;
      }

      if (!String(song.title || '').trim()) return null;
      var declaredKeys = Object.keys(rt.sources || {});
      var candidatePlatforms = declaredKeys.length ? declaredKeys : SEARCHABLE_PLATFORMS;
      for (i = 0; i < SEARCHABLE_PLATFORMS.length; i += 1) {
        var p = SEARCHABLE_PLATFORMS[i];
        if (candidatePlatforms.indexOf(p) < 0 || directSources.indexOf(p) >= 0) continue;
        var matchedInfo = await findCrossPlatformMusicInfo(p, song);
        if (!matchedInfo) continue;
        var crossHit = await rt.requestLyric(p, matchedInfo);
        if (crossHit && crossHit.lyric) return crossHit;
      }
      return null;
    }

    if (typeof ctx.registerLyricProvider === 'function') {
      ctx.registerLyricProvider({
        id: 'melune-lx-source-adapter',
        label: '自定义音源歌词适配',
        async getLyrics(song) {
          if (!state.disclaimerAccepted || !state.enableAsAudioSource || !runtimes.size) return null;
          var rtList = Array.from(runtimes.values());
          for (var i = 0; i < rtList.length; i += 1) {
            var hit = await resolveLyricsViaRuntime(rtList[i], song);
            if (hit && (hit.lyric || hit.crlyric)) return hit;
          }
          return null;
        },
      });
    }

    // ---- Declarative Panel ----
    ctx.registerPanel({
      title: '自定音源 · 通用适配器',
      subtitle: '纯空壳 v2.0 · 兼容 LX v2 / MusicFree / HTTP API 与歌词 · 零内置源',
      render: function () {
        var activeCount = Array.from(runtimes.values()).filter(function (r) {
          return r.status;
        }).length;
        var sections = [];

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
          return { displayMode: 'page', sections: sections };
        }

        sections.push({
          blocks: [
            {
              type: 'segmented',
              id: 'lxTab',
              value: activeTab,
              action: 'switchTab',
              options: [
                { id: 'scripts', label: '已导入脚本 (' + state.scripts.length + ')' },
                { id: 'import', label: '导入脚本' },
                { id: 'about', label: '协议与设置' },
              ],
            },
          ],
        });

        if (activeTab === 'scripts') {
          var urlScriptCount = state.scripts.filter(function (s) {
            return isHttpScriptUrl(s.sourceUrl);
          }).length;
          sections.push({
            blocks: [
              {
                type: 'hero-banner',
                compact: true,
                title: activeCount > 0 ? '已就绪 ' + activeCount + ' 个自定义脚本' : '尚未导入任何自定义脚本',
                subtitle:
                  activeCount > 0
                    ? '已接入弥音「音源优先级」「单曲锁源」「换源」与跨平台自动匹配；支持一键测试取链与链接脚本热更新。'
                    : '本插件默认纯空壳，请切换到「导入脚本」页自行粘贴源码、选择本地文件或输入脚本链接。',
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
                      label: updatingAll
                        ? '正在检查脚本更新…'
                        : '一键更新全部链接脚本 (' + urlScriptCount + ')',
                      action: 'updateAllScripts',
                      variant: 'primary',
                    },
                  ],
                },
              ],
            });
          }

          if (state.scripts.length > 0) {
            for (var idx = 0; idx < state.scripts.length; idx += 1) {
              var sc = state.scripts[idx];
              var rt = runtimes.get(sc.id);
              var declaredKeys = rt ? Object.keys(rt.sources || {}) : [];
              var hasRemoteUrl = isHttpScriptUrl(sc.sourceUrl);
              var statusText = !sc.enabled
                ? '已停用'
                : rt && rt.status
                  ? '运行中 · 平台 ' + (declaredKeys.join('/') || '通用')
                  : rt && !rt.initedReceived && !rt.error
                    ? '异步初始化中…'
                    : '异常：' + ((rt && rt.error) || '未初始化');
              var reqErrSuffix =
                rt && rt.lastRequestError ? ' · 最近请求异常：' + rt.lastRequestError : '';

              var buttons = [
                {
                  id: 'test_' + sc.id,
                  label: testingScriptId === sc.id ? '测试取链中…' : '测试取链',
                  action: 'testScript',
                  payload: { id: sc.id },
                  variant: 'primary',
                  disabled: Boolean(testingScriptId),
                },
                {
                  id: 'toggle_' + sc.id,
                  label: sc.enabled ? '停用脚本' : '启用脚本',
                  action: 'toggleScript',
                  payload: { id: sc.id },
                  variant: 'secondary',
                },
              ];
              if (hasRemoteUrl) {
                buttons.push({
                  id: 'update_' + sc.id,
                  label: updatingScriptId === sc.id ? '更新中…' : '检查更新',
                  action: 'updateScript',
                  payload: { id: sc.id },
                  variant: 'secondary',
                });
              }
              buttons.push({
                id: 'remove_' + sc.id,
                label: '删除',
                action: 'deleteScript',
                payload: { id: sc.id },
                variant: 'danger',
              });

              var cardBlocks = [
                {
                  type: 'notice',
                  tone: sc.enabled && rt && rt.status && !rt.lastRequestError ? 'success' : 'warning',
                  text:
                    statusText +
                    ' · 作者：' +
                    sc.author +
                    (sc.description ? ' · ' + sc.description : '') +
                    reqErrSuffix,
                },
              ];

              var tRes = testResults[sc.id];
              if (tRes) {
                cardBlocks.push({
                  type: 'notice',
                  tone: tRes.ok ? 'success' : 'warning',
                  text:
                    (tRes.ok ? '取链测试通过' : '取链测试失败') +
                    ' (' +
                    tRes.latencyMs +
                    'ms) · ' +
                    tRes.message,
                });
              }

              cardBlocks.push({
                type: 'button-row',
                buttons: buttons,
              });

              sections.push({
                title: sc.name + ' v' + sc.version,
                blocks: cardBlocks,
              });
            }
          }
        } else if (activeTab === 'import') {
          sections.push({
            title: '方式一：从本地文件导入（支持 LX v2 / MusicFree .js / HTTP API .json，上限 2MB）',
            blocks: [
              {
                type: 'file-picker',
                id: 'lxLocalFileImport',
                label: '选择本地自定义音源脚本或规则文件',
                sub: '支持 .js / .json / .txt / .lx / 任意文本后缀，自动识别协议类型',
                buttonLabel: importing ? '导入中…' : '选择本地脚本 / 规则文件',
                accept: '.js,.json,.txt,.lx,.cjs,.mjs,*/*',
                action: 'importFile',
              },
            ],
          });
          sections.push({
            title: '方式二：从用户自定义链接导入（不限后缀）',
            blocks: [
              {
                type: 'text-input',
                id: 'lxScriptUrlInput',
                label: '自定义脚本 / JSON 规则直链',
                placeholder: 'https://example.com/your-custom-source.js',
                value: urlInput,
                action: 'importUrl',
                submitLabel: importing ? '拉取中…' : '拉取并导入',
                clearable: true,
              },
            ],
          });
          sections.push({
            title: '方式三：直接粘贴脚本源码或 HTTP API JSON 规则',
            blocks: [
              {
                type: 'text-input',
                id: 'lxScriptCodeInput',
                label: '粘贴 LX v2 / MusicFree JS 源码或 {"type":"http-api",...} 规则',
                placeholder: '// @name ...\n// 支持 globalThis.lx v2、MusicFree module.exports 或 {"type":"http-api","urlTemplate":"https://..."}',
                value: codeInput,
                action: 'importCode',
                submitLabel: '校验并导入',
                clearable: true,
              },
              {
                type: 'notice',
                tone: 'info',
                text: '安全提示：所有用户脚本仅在隔离沙箱中运行，不内置任何第三方源，无法读取您的酷狗登录凭证。完整透传防盗链 headers 与真实 zlib 解压。',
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
                text: '支持三类纯空壳协议：1) LX-Music v2（含真实 RFC1950/1951 zlib.inflate、headers 透传、musicUrl 与 lyric 歌词回调）；2) MusicFree JS 插件（内置沙箱 axios / crypto-js / he / dayjs / qs，支持取流与歌词）；3) 通用 HTTP 自定义 API JSON 规则（urlTemplate + lyricTemplate）。本插件不附带任何内置音源。',
              },
            ],
          });
        }

        return { displayMode: 'page', sections: sections };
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
          var content = String((payload && payload.content) || '');
          var fileName = String((payload && payload.fileName) || 'local-script');
          if (!content.trim()) {
            ctx.ui.toast('所选文件内容为空，请重新选择');
            return;
          }
          await importScriptCode(content, 'local://' + fileName);
          return;
        }
        if (action === 'testScript' && payload && payload.id) {
          await testScriptById(String(payload.id));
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
          var id = String(payload.id);
          state.scripts = state.scripts.map(function (s) {
            return s.id === id ? Object.assign({}, s, { enabled: !s.enabled }) : s;
          });
          await saveState();
          rebuildRuntimes();
          ctx.ui.refreshPanel();
          return;
        }
        if (action === 'deleteScript' && payload && payload.id) {
          var delId = String(payload.id);
          state.scripts = state.scripts.filter(function (s) {
            return s.id !== delId;
          });
          delete testResults[delId];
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
          testResults = {};
          await saveState();
          rebuildRuntimes();
          ctx.ui.toast('已清空全部自定义脚本');
          ctx.ui.refreshPanel();
        }
      },
    });
  },
});
