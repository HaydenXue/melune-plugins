// melune-smart-unblock v2.0.0 (melune-ext/v1)
// Precision 6-channel audio source resolver with strict artist/duration verification,
// Mandarin-first lossless channels (KuGou Alt + NetEase + Kuwo + Migu + JOOX + Bilibili),
// and KuGou Concept ppage_id=356753938 favorite unlock support.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    const CONFIG_KEY = 'config.v2';
    const LEGACY_CONFIG_KEY = 'config.v1';
    const PINNED_KEY = 'pinned.v1';
    const PINNED_TTL_MS = 8 * 60 * 1000;
    const MOBILE_UA =
      'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36';
    const UNWANTED_RE =
      /(伴奏|卡拉ok|karaoke|instrumental|off\s*vocal|纯音乐版|纯钢琴|吉他弹唱|dj版|dj\s*remix|\bremix\b|慢摇|喊麦|翻唱|\bcover\b|live|现场版|演唱会|饭拍|纯享|剪辑|变速|0\.8x|0\.85x|1\.2x|sped\s*up|教学|鬼畜|reaction)/i;

    let savedCfg = await ctx.storage.get(CONFIG_KEY, null);
    if (!savedCfg || typeof savedCfg !== 'object') {
      const legacy = await ctx.storage.get(LEGACY_CONFIG_KEY, {});
      const legacyCh = (legacy && legacy.channels) || {};
      savedCfg = {
        autoFallback: legacy && typeof legacy.autoFallback === 'boolean' ? legacy.autoFallback : true,
        channels: {
          kugouAlt: legacyCh.kugouAlt !== false,
          netease: true,
          kuwo: legacyCh.kuwo !== false,
          migu: true,
          joox: legacyCh.joox !== false,
          bilibili: Boolean(legacyCh.bilibili),
        },
      };
    }
    let config = {
      autoFallback: savedCfg.autoFallback !== false,
      channels: {
        kugouAlt: savedCfg.channels ? savedCfg.channels.kugouAlt !== false : true,
        netease: savedCfg.channels ? savedCfg.channels.netease !== false : true,
        kuwo: savedCfg.channels ? savedCfg.channels.kuwo !== false : true,
        migu: savedCfg.channels ? savedCfg.channels.migu !== false : true,
        joox: savedCfg.channels ? savedCfg.channels.joox !== false : true,
        bilibili: savedCfg.channels ? Boolean(savedCfg.channels.bilibili) : false,
      },
    };
    let pinnedMap = await ctx.storage.get(PINNED_KEY, {});
    let biliCookie = '';
    let biliCookieAt = 0;

    function stripNoiseParens(val) {
      return String(val || '')
        .replace(/[（(【\[][^）)\]】]{0,42}[）)\]】]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function normalizeText(val) {
      return String(val || '')
        .toLowerCase()
        .replace(/<[^>]+>/g, '')
        .replace(/[（(【\[].*?[）)\]】]/g, '')
        .replace(/\b(feat\.?|ft\.?|live|ver\.?|version|remaster(?:ed)?|hi-?res|flac|无损|音质|原唱|官方)\b/gi, '')
        .replace(/[^\p{L}\p{N}]/gu, '')
        .trim();
    }

    function escapeRegex(s) {
      return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function decodeHtml(input) {
      return String(input || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&apos;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/<[^>]+>/g, '')
        .trim();
    }

    function parseDuration(raw) {
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
      }
      const str = String(raw || '').trim();
      if (!str) return 0;
      if (/^\d+$/.test(str)) {
        const n = Number(str);
        return n > 10000 ? Math.round(n / 1000) : n;
      }
      const parts = str.split(':').map(Number);
      if (parts.every(Number.isFinite)) {
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      }
      return 0;
    }

    function getTrackKey(song) {
      if (song.hash) return `hash:${String(song.hash).toLowerCase()}`;
      if (song.id) return `id:${song.id}`;
      return `meta:${normalizeText(song.artist)}:${normalizeText(song.title)}`;
    }

    function buildSearchQuery(song) {
      const cleanTitle = stripNoiseParens(song.title) || String(song.title || '').trim();
      const firstArtist = String(song.artist || '')
        .split(/[/、&,，;；]+/)
        .map((s) => s.trim())
        .filter((s) => s && s !== '未知歌手')[0] || '';
      return `${cleanTitle} ${firstArtist}`.trim();
    }

    function matchSingleArtist(targetPart, candParts, candRawCombined) {
      const normPart = normalizeText(targetPart);
      if (!normPart) return 0;
      for (const cp of candParts) {
        if (cp === normPart) return 1;
        // Short Latin/digit artist names (e.g. "Kc", "GAI", "A-Lin") MUST match strictly or on token boundary
        if (/^[a-z0-9]{1,3}$/i.test(normPart)) {
          const re = new RegExp(`(?:^|[\\s/、&,，·\\-_(\\[【])${escapeRegex(normPart)}(?:$|[\\s/、&,，·\\-_)\\]】])`, 'i');
          if (re.test(cp)) return 0.94;
          continue;
        }
        if (cp.includes(normPart) || normPart.includes(cp)) {
          const ratio = Math.min(cp.length, normPart.length) / Math.max(cp.length, normPart.length);
          if (ratio >= 0.5) return 0.9;
        }
      }
      // Secondary boundary check inside raw candidate text (useful for Bilibili titles like "Kc - 反面教材")
      if (/^[a-z0-9]{1,3}$/i.test(normPart)) {
        const re = new RegExp(`(?:^|[\\s/、&,，·\\-_(\\[【《])${escapeRegex(normPart)}(?:$|[\\s/、&,，·\\-_)\\]】》])`, 'i');
        return re.test(candRawCombined) ? 0.84 : 0;
      }
      if (normPart.length >= 2 && candRawCombined.toLowerCase().includes(normPart)) {
        return 0.8;
      }
      return 0;
    }

    function scoreCandidate(target, cand, opts = {}) {
      const targetTitleRaw = String(target.title || '');
      const candTitleRaw = String(cand.title || '');
      const a = normalizeText(targetTitleRaw);
      const b = normalizeText(candTitleRaw);
      if (!a || !b) return 0;

      // Hard reject unwanted cover/live/instrumental/remix/sped-up versions unless target itself asks for them
      if (!UNWANTED_RE.test(targetTitleRaw) && UNWANTED_RE.test(candTitleRaw)) {
        return 0;
      }

      let titleScore = 0;
      if (a === b) {
        titleScore = 1;
      } else if (a.includes(b) || b.includes(a)) {
        const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
        titleScore = ratio >= 0.62 ? 0.92 : ratio >= 0.42 ? 0.72 : 0.35;
      } else {
        const setA = new Set(a);
        const setB = new Set(b);
        let inter = 0;
        for (const ch of setA) if (setB.has(ch)) inter += 1;
        const union = setA.size + setB.size - inter;
        titleScore = union > 0 ? inter / union : 0;
      }
      if (titleScore < 0.55) return 0;

      // Strict Artist Verification Gate: NEVER let wrong-artist tracks pass solely via title match!
      const rawArtistA = String(target.artist || '').trim();
      const hasKnownArtist = Boolean(rawArtistA && rawArtistA !== '未知歌手');
      let artistScore = 0.7;
      if (hasKnownArtist) {
        const partsA = rawArtistA.split(/[/、&,，;；]+/).map((s) => s.trim()).filter(Boolean);
        const partsB = String(cand.artist || '')
          .split(/[/、&,，;；]+/)
          .map(normalizeText)
          .filter(Boolean);
        const rawCombined = `${cand.artist || ''} ${candTitleRaw}`;
        let bestPart = 0;
        let matchedCount = 0;
        for (const pa of partsA) {
          const s = matchSingleArtist(pa, partsB, rawCombined);
          if (s > bestPart) bestPart = s;
          if (s >= 0.78) matchedCount += 1;
        }
        artistScore = bestPart;
        if (partsA.length > 1 && matchedCount >= 2) {
          artistScore = Math.min(1, artistScore + 0.06);
        }
        // Hard reject wrong artist!
        if (artistScore < 0.45) return 0;
      }

      // Hard Duration Gate when both durations are known
      let durScore = 0.68;
      if (target.duration > 0 && cand.duration > 0) {
        const diff = Math.abs(target.duration - cand.duration);
        const maxDiff = opts.strictDuration ? 10 : 20;
        if (diff > maxDiff) return 0;
        if (diff <= 2) durScore = 1;
        else if (diff <= 5) durScore = 0.92;
        else if (diff <= 10) durScore = 0.76;
        else durScore = 0.5;
      }

      return Number((titleScore * 0.46 + artistScore * 0.38 + durScore * 0.16).toFixed(3));
    }

    function extractUrls(payload) {
      const urls = [];
      const visit = (val) => {
        if (!val) return;
        if (typeof val === 'string') {
          const t = val.trim();
          if (/^https?:\/\//i.test(t) && !urls.includes(t)) urls.push(t);
          return;
        }
        if (Array.isArray(val)) {
          val.forEach(visit);
          return;
        }
        if (typeof val === 'object') {
          ['url', 'play_url', 'playUrl', 'backupUrl', 'backup_url', 'backupUrls', 'data', 'info'].forEach((k) => {
            if (val[k]) visit(val[k]);
          });
        }
      };
      visit(payload);
      return urls;
    }

    async function verifyReachable(url, headers = {}) {
      if (!/^https?:\/\//i.test(url)) return false;
      try {
        const res = await ctx.http.request({
          method: 'GET',
          url,
          headers: { 'User-Agent': MOBILE_UA, Range: 'bytes=0-1', ...headers },
          responseType: 'base64',
          connectTimeoutMs: 3200,
          readTimeoutMs: 3600,
          followRedirects: true,
        });
        if (res.status !== 200 && res.status !== 206) return false;
        const ct = String((res.headers && res.headers['content-type']) || '').toLowerCase();
        return !ct.includes('text/html') && !ct.includes('application/json') && !ct.includes('text/plain');
      } catch {
        return false;
      }
    }

    async function findGdstudioSource(song, source, label, scoreBonus = 0) {
      const kw = buildSearchQuery(song);
      if (!kw) return [];
      const list = await ctx.http.getJson(
        `https://music-api.gdstudio.xyz/api.php?types=search&source=${encodeURIComponent(source)}&name=${encodeURIComponent(kw)}&count=8&pages=1`,
        { 'User-Agent': MOBILE_UA },
        6500,
      );
      if (!Array.isArray(list)) return [];
      const out = [];
      for (const item of list) {
        const candTitle = String((item && (item.name ?? item.title)) || '').trim();
        const candArtist = Array.isArray(item && item.artist)
          ? item.artist.join(' / ')
          : String((item && item.artist) || '').trim();
        const trackId = String((item && (item.url_id ?? item.id)) || '').trim();
        if (!trackId || !candTitle) continue;
        const candDur = parseDuration(item && item.duration);
        const score = scoreCandidate(song, { title: candTitle, artist: candArtist, duration: candDur });
        if (score < 0.68) continue;
        out.push({
          id: `external:${source}:${trackId}`,
          channel: 'external',
          channelLabel: label,
          provider: 'gdstudio',
          sourcePlatform: source,
          externalId: trackId,
          title: candTitle,
          artist: candArtist,
          album: String((item && item.album) || ''),
          duration: candDur,
          quality: 'flac',
          score: Math.min(1, Number((score + scoreBonus).toFixed(3))),
        });
      }
      return out.sort((a, b) => b.score - a.score).slice(0, 3);
    }

    async function findKugouAlt(song, quality) {
      if (!config.channels.kugouAlt) return [];
      const kw = buildSearchQuery(song);
      if (!kw) return [];
      try {
        const { songs } = await ctx.kugou.searchSongs(kw, 1, 16);
        const curHash = String(song.hash || '').toLowerCase();
        const out = [];
        for (const item of songs) {
          if (item.isGray) continue;
          const primaryHash =
            (quality === 'high' && (item.hashHigh || item.hashFlac)) ||
            (quality === 'flac' && item.hashFlac) ||
            (quality !== '128' && item.hash320) ||
            item.hash;
          if (!primaryHash || primaryHash.toLowerCase() === curHash) continue;
          const score = scoreCandidate(song, item);
          if (score < 0.7) continue;
          out.push({
            id: `kugou-alt:${primaryHash}`,
            channel: 'kugou-alt',
            channelLabel: '酷狗异版',
            hash: primaryHash,
            fallbackHashes: [item.hashHigh, item.hashFlac, item.hash320, item.hash].filter(Boolean),
            albumId: item.albumId,
            mixSongId: item.mixSongId,
            title: item.title,
            artist: item.artist,
            album: item.album,
            duration: item.duration,
            quality:
              primaryHash === item.hashHigh
                ? 'high'
                : primaryHash === item.hashFlac
                  ? 'flac'
                  : primaryHash === item.hash320
                    ? '320'
                    : '128',
            score: Math.min(1, Number((score + 0.04).toFixed(3))),
          });
        }
        return out.sort((a, b) => b.score - a.score).slice(0, 3);
      } catch {
        return [];
      }
    }

    async function getBiliCookie() {
      if (biliCookie && Date.now() - biliCookieAt < 60 * 60 * 1000) return biliCookie;
      const spi = await ctx.http.getJson('https://api.bilibili.com/x/frontend/finger/spi', { 'User-Agent': MOBILE_UA }, 4000);
      if (spi && spi.data && spi.data.b_3) {
        biliCookie = `buvid3=${spi.data.b_3}; buvid4=${spi.data.b_4 || ''}`;
        biliCookieAt = Date.now();
      }
      return biliCookie;
    }

    async function findBili(song) {
      if (!config.channels.bilibili) return [];
      const kw = `${buildSearchQuery(song)} 原版`;
      if (!kw.trim()) return [];
      const cookie = await getBiliCookie();
      const headers = { Referer: 'https://www.bilibili.com/', 'User-Agent': MOBILE_UA, ...(cookie ? { Cookie: cookie } : {}) };
      const sr = await ctx.http.getJson(
        `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(kw)}&page_size=6`,
        headers,
        5500,
      );
      const list = sr && sr.data && sr.data.result;
      if (!Array.isArray(list)) return [];
      const out = [];
      for (const item of list) {
        const bvid = String((item && item.bvid) || '').trim();
        const rawTitle = decodeHtml((item && item.title) || '');
        const dur = parseDuration(item && item.duration);
        if (!bvid || !rawTitle || (dur > 0 && (dur < 60 || dur > 660))) continue;
        const score = scoreCandidate(
          song,
          { title: rawTitle, artist: String((item && item.author) || ''), duration: dur },
          { strictDuration: true },
        );
        if (score < 0.72) continue;
        out.push({
          id: `external:bilibili:${bvid}`,
          channel: 'external',
          channelLabel: 'B站纯音频',
          provider: 'bilibili-dash',
          sourcePlatform: 'bilibili',
          externalId: bvid,
          title: rawTitle,
          artist: String((item && item.author) || song.artist),
          album: 'Bilibili 音频流',
          duration: dur,
          quality: '320',
          score: Number((score - 0.08).toFixed(3)),
        });
      }
      return out.sort((a, b) => b.score - a.score).slice(0, 2);
    }

    function formatTag(cand) {
      if (cand.channel === 'kugou-alt') return '酷狗异版';
      if (cand.sourcePlatform === 'netease') return '解灰 · 网易云';
      if (cand.sourcePlatform === 'kuwo') return '解灰 · 酷我';
      if (cand.sourcePlatform === 'migu') return '解灰 · 咪咕';
      if (cand.sourcePlatform === 'joox') return '解灰 · JOOX';
      if (cand.sourcePlatform === 'bilibili') return '解灰 · B站音频';
      return `解灰 · ${(cand.sourcePlatform || 'EXT').toUpperCase()}`;
    }

    async function resolveCandidate(cand, quality = '320', expectedDurationSec = 0) {
      if (cand.url && /^https?:\/\//i.test(cand.url)) {
        return { url: cand.url, quality: cand.quality || '320', headers: cand.headers, sourceTag: formatTag(cand) };
      }
      if (cand.channel === 'kugou-alt') {
        const hashes = Array.from(new Set([cand.hash, ...(cand.fallbackHashes || [])].filter(Boolean)));
        const qs = quality === 'high' ? ['high', 'flac', '320', '128', ''] : quality === 'flac' ? ['flac', '320', '128', ''] : ['320', '128', ''];
        for (const h of hashes) {
          for (const q of qs) {
            try {
              const res = await ctx.kugou.getSongUrl(h, q, {
                albumId: cand.albumId,
                albumAudioId: cand.mixSongId,
              });
              const urls = extractUrls(res && res.body);
              const rawLen = Number((res && res.body && (res.body.timeLength ?? (res.body.data && res.body.data.timeLength))) || 0);
              const actualSec = rawLen > 1000 ? rawLen / 1000 : rawLen;
              const targetDur = expectedDurationSec || cand.duration || 0;
              const shortTrial = targetDur >= 90 && actualSec > 0 && actualSec <= 75 && targetDur - actualSec >= 30;
              if (urls.length > 0 && !(res.body && res.body.free_part) && !(res.body && res.body.is_try_listen) && !shortTrial) {
                return { url: urls[0], quality: q || cand.quality || '128', sourceTag: formatTag(cand) };
              }
            } catch {
              // continue
            }
          }
        }
        // Try ppage_id=356753938 on primary alternate hash as well
        if (cand.hash) {
          try {
            const favRes = await ctx.kugou.getSongUrl(cand.hash, '', {
              albumId: cand.albumId,
              albumAudioId: cand.mixSongId,
              ppageId: '356753938',
            });
            const urls = extractUrls(favRes && favRes.body);
            if (urls.length > 0 && !(favRes.body && favRes.body.free_part)) {
              return { url: urls[0], quality: '128', sourceTag: formatTag(cand) };
            }
          } catch {
            // continue
          }
        }
        return null;
      }
      if ((cand.provider === 'gdstudio' || cand.provider === 'gdstudio-joox') && cand.externalId) {
        const brList = quality === 'flac' || quality === 'high' ? ['999', '320', '192'] : quality === '320' ? ['320', '192'] : ['192', '128'];
        for (const br of brList) {
          const data = await ctx.http.getJson(
            `https://music-api.gdstudio.xyz/api.php?types=url&source=${encodeURIComponent(cand.sourcePlatform || 'netease')}&id=${encodeURIComponent(cand.externalId)}&br=${br}`,
            { 'User-Agent': MOBILE_UA },
            6500,
          );
          const resolvedUrl = String((data && data.url) || '').trim();
          if (!/^https?:\/\//i.test(resolvedUrl)) continue;
          const actualBr = Number((data && data.br) || 0);
          const resolvedQuality = actualBr >= 700 || /\.flac(?:\?|$)/i.test(resolvedUrl) ? 'flac' : actualBr >= 256 ? '320' : '128';
          return {
            url: resolvedUrl,
            quality: resolvedQuality,
            sourceTag: formatTag(cand),
          };
        }
        return null;
      }
      if (cand.provider === 'bilibili-dash' && cand.externalId) {
        const cookie = await getBiliCookie();
        const reqHeaders = { Referer: 'https://www.bilibili.com/', 'User-Agent': MOBILE_UA, ...(cookie ? { Cookie: cookie } : {}) };
        const view = await ctx.http.getJson(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(cand.externalId)}`, reqHeaders, 4500);
        const cid = view && view.data && view.data.cid;
        if (!cid) return null;
        const play = await ctx.http.getJson(
          `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(cand.externalId)}&cid=${cid}&fnval=16`,
          reqHeaders,
          5000,
        );
        const audios = (play && play.data && play.data.dash && play.data.dash.audio) || [];
        if (!audios.length) return null;
        const best = [...audios].sort((a, b) => Number((b && b.bandwidth) || 0) - Number((a && a.bandwidth) || 0))[0];
        const url = String((best && (best.baseUrl || best.base_url || (best.backupUrl && best.backupUrl[0]))) || '').trim();
        if (!/^https?:\/\//i.test(url)) return null;
        return {
          url,
          quality: Number((best && best.bandwidth) || 0) >= 180000 ? '320' : '128',
          headers: { Referer: 'https://www.bilibili.com/', 'User-Agent': MOBILE_UA },
          sourceTag: formatTag(cand),
        };
      }
      return null;
    }

    ctx.registerAudioResolver({
      id: 'melune-smart-unblock',
      label: '多通道精准解灰 v2',

      async getPinned(song) {
        return pinnedMap[getTrackKey(song)] || null;
      },

      async pin(song, candidate, resolvedUrl, headers) {
        const key = getTrackKey(song);
        pinnedMap[key] = {
          trackKey: key,
          channel: candidate.channel,
          provider: candidate.provider,
          sourcePlatform: candidate.sourcePlatform,
          externalId: candidate.externalId,
          hash: candidate.hash,
          fallbackHashes: candidate.fallbackHashes,
          title: candidate.title,
          artist: candidate.artist,
          quality: candidate.quality,
          url: resolvedUrl,
          headers: headers || candidate.headers,
          urlCachedAt: Date.now(),
        };
        await ctx.storage.set(PINNED_KEY, pinnedMap);
        ctx.ui.refreshPanel();
      },

      async unpin(song) {
        const key = getTrackKey(song);
        if (key in pinnedMap) {
          delete pinnedMap[key];
          await ctx.storage.set(PINNED_KEY, pinnedMap);
          ctx.ui.refreshPanel();
        }
      },

      async searchCandidates(song, quality) {
        const jobs = [
          config.channels.kugouAlt ? findKugouAlt(song, quality) : Promise.resolve([]),
          config.channels.netease ? findGdstudioSource(song, 'netease', '网易云无损', 0.03) : Promise.resolve([]),
          config.channels.kuwo ? findGdstudioSource(song, 'kuwo', '酷我无损', 0.025) : Promise.resolve([]),
          config.channels.migu ? findGdstudioSource(song, 'migu', '咪咕无损', 0.015) : Promise.resolve([]),
          config.channels.joox ? findGdstudioSource(song, 'joox', 'JOOX 320k', 0) : Promise.resolve([]),
          config.channels.bilibili ? findBili(song) : Promise.resolve([]),
        ];
        const settled = await Promise.allSettled(jobs);
        const merged = [];
        for (const s of settled) {
          if (s.status === 'fulfilled' && Array.isArray(s.value)) merged.push(...s.value);
        }
        return merged.sort((a, b) => b.score - a.score).slice(0, 14);
      },

      resolveCandidate,

      async resolveFallback(song, quality) {
        const pinned = pinnedMap[getTrackKey(song)];
        if (pinned) {
          if (pinned.url && Date.now() - pinned.urlCachedAt <= PINNED_TTL_MS) {
            return { url: pinned.url, quality: pinned.quality, sourceTag: formatTag(pinned), headers: pinned.headers };
          }
          const refreshed = await resolveCandidate(pinned, quality, song.duration);
          if (refreshed && refreshed.url) {
            pinnedMap[pinned.trackKey] = { ...pinned, url: refreshed.url, headers: refreshed.headers, urlCachedAt: Date.now() };
            void ctx.storage.set(PINNED_KEY, pinnedMap);
            return { url: refreshed.url, quality: refreshed.quality, sourceTag: formatTag(pinned), headers: refreshed.headers };
          }
        }

        if (!config.autoFallback) return null;

        // Tier 1 (highest accuracy & Mandarin lossless hit rate): KuGou Alt + NetEase + Kuwo
        const [kgList, neList, kwList] = await Promise.all([
          config.channels.kugouAlt ? findKugouAlt(song, quality).catch(() => []) : Promise.resolve([]),
          config.channels.netease ? findGdstudioSource(song, 'netease', '网易云无损', 0.03).catch(() => []) : Promise.resolve([]),
          config.channels.kuwo ? findGdstudioSource(song, 'kuwo', '酷我无损', 0.025).catch(() => []) : Promise.resolve([]),
        ]);
        const tier1 = [...kgList.slice(0, 2), ...neList.slice(0, 2), ...kwList.slice(0, 2)].sort((a, b) => b.score - a.score);
        for (const cand of tier1) {
          const r = await resolveCandidate(cand, quality, song.duration);
          if (r && r.url && (await verifyReachable(r.url, r.headers))) {
            return { url: r.url, quality: r.quality, sourceTag: formatTag(cand), headers: r.headers };
          }
        }

        // Tier 2: Migu + JOOX + (optional) Bilibili strict原版
        const [miguList, jooxList, biliList] = await Promise.all([
          config.channels.migu ? findGdstudioSource(song, 'migu', '咪咕无损', 0.015).catch(() => []) : Promise.resolve([]),
          config.channels.joox ? findGdstudioSource(song, 'joox', 'JOOX 320k', 0).catch(() => []) : Promise.resolve([]),
          config.channels.bilibili ? findBili(song).catch(() => []) : Promise.resolve([]),
        ]);
        const tier2 = [...miguList.slice(0, 2), ...jooxList.slice(0, 2), ...biliList.slice(0, 1)].sort((a, b) => b.score - a.score);
        for (const cand of tier2) {
          const r = await resolveCandidate(cand, quality, song.duration);
          if (r && r.url && (await verifyReachable(r.url, r.headers))) {
            return { url: r.url, quality: r.quality, sourceTag: formatTag(cand), headers: r.headers };
          }
        }
        return null;
      },
    });

    ctx.registerPanel({
      getBadge() {
        const ch = config.channels || {};
        const enabledCh = [ch.kugouAlt, ch.netease, ch.kuwo, ch.migu, ch.joox, ch.bilibili].filter(Boolean).length;
        const pinnedCount = Object.keys(pinnedMap || {}).length;
        if (!config.autoFallback) return { text: '仅手动换源', tone: 'muted' };
        return {
          text: pinnedCount > 0 ? `${enabledCh}通道 · 锁${pinnedCount}首` : `${enabledCh}通道精准解灰`,
          tone: 'success',
        };
      },

      render() {
        const pinnedCount = Object.keys(pinnedMap || {}).length;
        return {
          subtitle: 'v2.0 严格歌手边界与时长核验（杜绝翻唱/错歌），优先匹配酷狗异版、网易云、酷我、咪咕无损通道。',
          sections: [
            {
              title: '精准解灰通道',
              blocks: [
                {
                  type: 'toggle',
                  id: 'autoFallback',
                  label: '官方与收藏页均无完整源时自动解灰',
                  sub: '优先走酷狗官方与收藏解锁，未解锁时再启用多通道精准匹配',
                  value: Boolean(config.autoFallback),
                  action: 'toggle_auto',
                },
                {
                  type: 'toggle',
                  id: 'showPlayerShortcut',
                  label: '在播放页显示换源快捷按钮',
                  sub: '随时手动试听或锁定单曲音源',
                  value: typeof ctx.ui.getPlayerShortcutVisible === 'function' ? Boolean(ctx.ui.getPlayerShortcutVisible()) : true,
                  action: 'toggle_player_shortcut',
                },
                {
                  type: 'badge-list',
                  title: '启用的检索通道（点击开关）',
                  items: [
                    { label: '酷狗异版', active: Boolean(config.channels.kugouAlt), action: 'toggle_channel', payload: { key: 'kugouAlt' } },
                    { label: '网易云无损', active: Boolean(config.channels.netease), action: 'toggle_channel', payload: { key: 'netease' } },
                    { label: '酷我无损', active: Boolean(config.channels.kuwo), action: 'toggle_channel', payload: { key: 'kuwo' } },
                    { label: '咪咕无损', active: Boolean(config.channels.migu), action: 'toggle_channel', payload: { key: 'migu' } },
                    { label: 'JOOX 320k', active: Boolean(config.channels.joox), action: 'toggle_channel', payload: { key: 'joox' } },
                    { label: 'B站原版音频', active: Boolean(config.channels.bilibili), action: 'toggle_channel', payload: { key: 'bilibili' } },
                  ],
                },
              ],
            },
            {
              title: '单曲锁定与验活',
              blocks: [
                {
                  type: 'kv-grid',
                  columns: 2,
                  items: [
                    { label: '已锁定曲目', value: `${pinnedCount} 首`, accent: pinnedCount > 0 },
                    { label: '匹配策略', value: '严格歌手 + 时长核验' },
                  ],
                },
                ...(pinnedCount > 0
                  ? [
                      {
                        type: 'button-row',
                        buttons: [{ id: 'clear-pins', label: '清空全部锁定音源', action: 'clear_pins', variant: 'danger' }],
                      },
                    ]
                  : []),
              ],
            },
          ],
        };
      },

      async onAction(action, payload) {
        if (action === 'toggle_auto') {
          config = { ...config, autoFallback: !config.autoFallback };
          await ctx.storage.set(CONFIG_KEY, config);
        } else if (action === 'toggle_player_shortcut') {
          const cur = typeof ctx.ui.getPlayerShortcutVisible === 'function' ? Boolean(ctx.ui.getPlayerShortcutVisible()) : true;
          if (typeof ctx.ui.setPlayerShortcutVisible === 'function') {
            ctx.ui.setPlayerShortcutVisible(!cur);
            ctx.ui.refreshPanel();
            ctx.ui.toast(!cur ? '已在播放页显示解灰换源按钮' : '已隐藏播放页解灰换源按钮');
          }
        } else if (action === 'toggle_channel' && payload && payload.key) {
          const k = payload.key;
          config = { ...config, channels: { ...config.channels, [k]: !config.channels[k] } };
          await ctx.storage.set(CONFIG_KEY, config);
        } else if (action === 'clear_pins') {
          pinnedMap = {};
          await ctx.storage.set(PINNED_KEY, pinnedMap);
          ctx.ui.toast('已清空全部锁定音源');
        }
      },
    });
  },
});
