// melune-motion-cover v1.0.0 (melune-ext/v1, strict ES2019)
// Public Apple iTunes Search API 3000x3000 uncompressed artwork & release metadata matcher.

module.exports = defineMelunePlugin({
  async setup(ctx) {
    var busy = false;
    var region = 'hk';
    var matched = null;
    var statusText = '点下方按钮为当前正在播放的歌曲匹配 Apple Music 超清母版封面';

    function toSize(url, size) {
      return String(url || '')
        .replace(/\/\d+x\d+(?:bb|cc)?\.(jpg|png|webp)/i, '/' + size + 'x' + size + 'bb.jpg')
        .replace(/^http:\/\//i, 'https://');
    }

    async function matchCurrentTrack() {
      var cur = ctx.player.getCurrentTrack();
      if (!cur || !cur.title) {
        statusText = '当前没有正在播放的歌曲';
        ctx.ui.refreshPanel();
        return;
      }
      busy = true;
      matched = null;
      ctx.ui.refreshPanel();
      try {
        var kw = cur.title + (cur.artist ? ' ' + cur.artist : '');
        var url =
          'https://itunes.apple.com/search?media=music&entity=song&limit=6&country=' +
          encodeURIComponent(region) +
          '&term=' +
          encodeURIComponent(kw);
        var res = await ctx.http.request({ url: url, method: 'GET', timeoutMs: 12000 });
        var json = JSON.parse((res && res.body) || '{}');
        var rows = (json && json.results) || [];
        if (!rows.length) {
          statusText = '在 Apple Music (' + region.toUpperCase() + ') 未匹配到该曲目，可切换区服重试';
        } else {
          var hit = rows[0];
          var rawArt = String(hit.artworkUrl100 || hit.artworkUrl60 || '');
          matched = {
            title: String(hit.trackName || cur.title),
            artist: String(hit.artistName || cur.artist),
            album: String(hit.collectionName || ''),
            releaseDate: String(hit.releaseDate || '').slice(0, 10),
            genre: String(hit.primaryGenreName || ''),
            cover600: toSize(rawArt, 600),
            cover1400: toSize(rawArt, 1400),
            cover3000: toSize(rawArt, 3000),
            appleUrl: String(hit.trackViewUrl || hit.collectionViewUrl || '')
          };
          statusText = '已匹配 Apple Music 母版元数据（发行日期 ' + (matched.releaseDate || '未知') + '）';
        }
      } catch (e) {
        statusText = '检索失败：' + ((e && e.message) || '请检查网络或代理');
      } finally {
        busy = false;
        ctx.ui.refreshPanel();
      }
    }

    ctx.registerPanel({
      title: '超清母版封面',
      getBadge: function () {
        if (matched) return { text: '3000px 就绪', tone: 'success' };
        return { text: region.toUpperCase(), tone: 'muted' };
      },
      async render() {
        var cur = ctx.player.getCurrentTrack();
        var blocks = [
          {
            type: 'compact-header',
            title: matched ? matched.album || matched.title : (cur ? cur.title : '超清母版封面'),
            subtitle: matched ? matched.artist + ' · ' + matched.genre + ' · ' + matched.releaseDate : statusText,
            coverUrl: matched ? matched.cover600 : (cur ? cur.coverUrl : undefined),
            primaryAction: { label: busy ? '匹配中…' : '匹配当前曲目', action: 'matchNow', loading: busy }
          },
          {
            type: 'filter-chips',
            title: '匹配区服',
            items: [
              { id: 'mc-hk', label: '港区 HK', active: region === 'hk', action: 'setRegion', payload: { region: 'hk' } },
              { id: 'mc-cn', label: '国区 CN', active: region === 'cn', action: 'setRegion', payload: { region: 'cn' } },
              { id: 'mc-jp', label: '日区 JP', active: region === 'jp', action: 'setRegion', payload: { region: 'jp' } },
              { id: 'mc-us', label: '美区 US', active: region === 'us', action: 'setRegion', payload: { region: 'us' } }
            ]
          }
        ];
        if (matched) {
          blocks.push({
            type: 'button-row',
            buttons: [
              { id: 'copy1400', label: '复制 1400px 封面', action: 'copy1400', variant: 'secondary' },
              { id: 'copy3000', label: '复制 3000px 无压缩原图', action: 'copy3000', variant: 'primary' }
            ]
          });
        }
        return { displayMode: 'sheet', sections: [{ blocks: blocks }] };
      },
      async onAction(action, payload) {
        if (action === 'setRegion' && payload && payload.region) {
          region = String(payload.region);
          await matchCurrentTrack();
          return;
        }
        if (action === 'matchNow') {
          await matchCurrentTrack();
          return;
        }
        if (action === 'copy1400' && matched) {
          await ctx.ui.copy(matched.cover1400);
          ctx.ui.toast('已复制 1400×1400 高清封面链接');
          return;
        }
        if (action === 'copy3000' && matched) {
          await ctx.ui.copy(matched.cover3000);
          ctx.ui.toast('已复制 3000×3000 母版无压缩封面链接');
        }
      }
    });
  }
});
