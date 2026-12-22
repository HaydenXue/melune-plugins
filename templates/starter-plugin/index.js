/**
 * MELUNE Plugin Starter Template (melune-ext/v1)
 *
 * 语法规范（重要）：
 * - 为兼容 Android 6-10 车机/电视 WebView，请严格使用 ES2019 语法：
 *   禁止使用可选链 (?.)、空值合并 (??) 与 ES2018 Unicode 属性正则。
 * - 运行 `node templates/starter-plugin/pack-local.mjs <插件目录>` 即可自动校验并打包 .melune。
 */
module.exports = {
  activate: function (ctx) {
    var STORAGE_KEY = 'starter_notes_v1';
    var state = {
      count: 0,
      lastTrack: '尚未播放曲目',
      note: ''
    };

    function loadState() {
      return ctx.storage.get(STORAGE_KEY).then(function (raw) {
        if (!raw) return;
        try {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            state.count = Number(parsed.count || 0);
            state.note = String(parsed.note || '');
          }
        } catch (e) {
          // ignore malformed storage
        }
      });
    }

    function saveState() {
      return ctx.storage.set(STORAGE_KEY, JSON.stringify({
        count: state.count,
        note: state.note
      }));
    }

    function refreshCurrentTrack() {
      try {
        var cur = ctx.player && ctx.player.getCurrentSong ? ctx.player.getCurrentSong() : null;
        if (cur && cur.title) {
          state.lastTrack = cur.title + (cur.artist ? ' - ' + cur.artist : '');
        }
      } catch (e) {
        // ignore
      }
    }

    // 监听切歌事件（取消函数由框架自动清理，也可在 deactivate 中手动调用）
    var unsubTrack = null;
    if (ctx.player && typeof ctx.player.onTrackChange === 'function') {
      unsubTrack = ctx.player.onTrackChange(function (song) {
        if (song && song.title) {
          state.count += 1;
          state.lastTrack = song.title + (song.artist ? ' - ' + song.artist : '');
          saveState();
          if (ctx.ui && typeof ctx.ui.refreshPanel === 'function') {
            ctx.ui.refreshPanel();
          }
        }
      });
    }

    // 注册扩展中心可视化面板（支持移动端与桌面端自适应渲染）
    ctx.registerPanel({
      title: '示例扩展 · Starter',
      render: function () {
        refreshCurrentTrack();
        return {
          badge: { text: '已记录 ' + state.count + ' 次切歌', tone: 'accent' },
          blocks: [
            {
              type: 'hero',
              title: '你好，弥音插件开发者！',
              subtitle: '当前正在播放：' + state.lastTrack,
              badge: 'melune-ext/v1'
            },
            {
              type: 'input',
              id: 'note_input',
              label: '持久化备注（保存在插件私有沙盒中）',
              placeholder: '输入一段文字试试，重启弥音后依然保留…',
              value: state.note,
              submitLabel: '保存',
              action: 'save_note'
            },
            {
              type: 'actions',
              items: [
                { id: 'bump', label: '计数 +1', style: 'primary' },
                { id: 'reset', label: '清零重置', style: 'secondary' }
              ]
            }
          ]
        };
      },
      onAction: function (actionId, payload) {
        if (actionId === 'bump') {
          state.count += 1;
          return saveState().then(function () {
            ctx.ui.toast('当前计数：' + state.count);
          });
        }
        if (actionId === 'reset') {
          state.count = 0;
          state.note = '';
          return saveState().then(function () {
            ctx.ui.toast('已重置示例数据');
          });
        }
        if (actionId === 'save_note') {
          state.note = payload && payload.value ? String(payload.value).trim() : '';
          return saveState().then(function () {
            ctx.ui.toast('已保存到本地沙盒');
          });
        }
      }
    });

    loadState();

    return {
      deactivate: function () {
        if (typeof unsubTrack === 'function') {
          unsubTrack();
        }
      }
    };
  }
};
