'use strict';

/**
 * melune-listen-together (弥音一起听 · 众乐房) — v1.0.0
 *
 * Official optional social listening plugin:
 * - Interoperates directly with KuGou Concept Edition & EchoMusic rooms via Room ID.
 * - Keeps core MELUNE 100% single-player when uninstalled or disabled.
 */

module.exports = defineMelunePlugin({
  async setup(ctx) {
    function getStatus() {
      try {
        if (ctx.listenTogether && typeof ctx.listenTogether.getStatus === 'function') {
          return ctx.listenTogether.getStatus();
        }
      } catch (_e) {
        // ignore
      }
      return {
        joined: false,
        roomId: '',
        roomName: '',
        memberCount: 0,
        isOwner: false,
        currentSongTitle: '',
      };
    }

    if (typeof ctx.registerListenTogether === 'function') {
      ctx.registerListenTogether({
        openWorkbench() {
          if (ctx.listenTogether && typeof ctx.listenTogether.openWorkbench === 'function') {
            ctx.listenTogether.openWorkbench();
          }
        },
        getBadge() {
          const st = getStatus();
          if (st && st.joined) {
            return {
              text: st.memberCount > 0 ? `${st.memberCount} 人同听` : '房间在线',
              tone: 'success',
            };
          }
          return null;
        },
      });
    }

    ctx.registerPanel({
      getBadge() {
        const st = getStatus();
        if (st && st.joined) {
          return {
            text: st.memberCount > 0 ? `${st.memberCount} 人同听` : '同步中',
            tone: 'success',
          };
        }
        return { text: '众乐房', tone: 'accent' };
      },

      render() {
        const st = getStatus();
        const isDesktop = Boolean(ctx.env && ctx.env.isDesktop);
        const subtitle = st.joined
          ? `当前位于「${st.roomName || '众乐房'}」(#${st.roomId}) · ${st.isOwner ? '房主控场' : '实时跟随'}`
          : '输入房间号直连酷狗概念版 / EchoMusic 众乐房，或创建专属房间与好友同步听歌';

        return {
          displayMode: isDesktop ? 'page' : 'sheet',
          subtitle: '官方可选一起听插件 · 停用即恢复纯单机播放器',
          sections: [
            {
              blocks: [
                {
                  type: 'hero-banner',
                  title: st.joined ? `一起听 · ${st.roomName || '众乐房'}` : '弥音一起听 · 众乐房',
                  subtitle,
                  badge: st.joined ? (st.isOwner ? '房主在线' : '同听中') : 'v1.0.0',
                  tone: 'indigo',
                  primaryAction: {
                    label: st.joined ? '回到当前众乐房' : '打开一起听广场',
                    action: 'open-workbench',
                  },
                  secondaryAction: st.joined
                    ? {
                        label: '退出当前房间',
                        action: 'leave-room',
                      }
                    : {
                        label: '刷新房间状态',
                        action: 'refresh',
                      },
                },
              ],
            },
            {
              title: '连接状态',
              blocks: [
                {
                  type: 'kv-grid',
                  columns: 2,
                  items: [
                    {
                      label: '当前状态',
                      value: st.joined ? '已加入众乐房' : '未加入房间',
                      accent: Boolean(st.joined),
                    },
                    {
                      label: '房间号',
                      value: st.joined && st.roomId ? `#${st.roomId}` : '—',
                    },
                    {
                      label: '在线人数',
                      value: st.joined ? `${st.memberCount || 1} 人` : '—',
                    },
                    {
                      label: '正在同听',
                      value: st.joined && st.currentSongTitle ? st.currentSongTitle : '—',
                    },
                  ],
                },
                {
                  type: 'notice',
                  tone: 'info',
                  text: '使用当前已登录的酷狗概念版账号直接同步，无需额外服务器；支持与酷狗概念版和 EchoMusic 好友互填房间号一起听，并可在房间内一键生成「一起听邀请海报卡」。',
                },
              ],
            },
          ],
        };
      },

      async onAction(action) {
        if (action === 'open-workbench') {
          if (ctx.listenTogether && typeof ctx.listenTogether.openWorkbench === 'function') {
            ctx.listenTogether.openWorkbench();
          } else {
            ctx.ui.toast('请升级至 MELUNE v2.8.6-beta.6+ 以体验一起听');
          }
          return;
        }
        if (action === 'leave-room') {
          if (ctx.listenTogether && typeof ctx.listenTogether.leaveRoom === 'function') {
            await ctx.listenTogether.leaveRoom();
            ctx.ui.toast('已退出众乐房');
            ctx.ui.refreshPanel();
          }
          return;
        }
        if (action === 'refresh') {
          ctx.ui.refreshPanel();
        }
      },
    });
  },
});
