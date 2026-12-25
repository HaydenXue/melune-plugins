/**
 * melune-folia (封面视界) — v3.5.0
 *
 * Official melune-ext/v1 full visual stage package:
 * 1) 竖版封面视界 (歌单 | 专辑 | 歌手 Apple Watch 球面蜂窝 | 在播队列)
 * 2) 横屏四大舞台: 沉浸工作台 (studio) + 手机自适应封面矩阵 (mosaic)
 *    + 纯画布 120Hz Coda 镜面画廊 / 极光影院 3D 封面流 (coverflow) + 黑胶时钟屏保 (clock)
 * Disabling/uninstalling restores MELUNE to a pure minimalist portrait core.
 */

const STORAGE_KEY = 'folia.prefs.v3';
const LEGACY_KEY_V2 = 'folia.prefs.v2';
const LEGACY_KEY_V1 = 'folia.prefs.v1';

const DEFAULT_PREFS = {
  activeUiTab: 'portrait', // 'portrait' | 'landscape'
  portraitDefaultTab: 'albums',
  portraitGap: 8,
  portraitShowCaptions: false,
  enableStudio: true,
  enableMosaic: true,
  enableCoverFlow: true,
  enableClock: true,
  tileGap: 2,
  showTileCaptions: false,
  rimGlow: true,
  autoRecenter: true,
  showVinyl: true,
  mosaicDensity: 'auto', // 'auto' | 'compact' | 'spacious'
  coverFlowScale: 'large', // 'large' | 'compact'
  coverFlowSpread: 'wide', // 'wide' | 'balanced'
  coverFlowStyle: 'coda', // 'coda' (日白夜黑极简镜面画廊) | 'aurora' (极光影院暗底)
  clockStyle: 'vinyl-desk', // 'vinyl-desk' | 'standby' | 'minimal'
  clockShowSeconds: false,
  gravityParallax: true,
  gravityStrength: 'normal', // 'subtle' | 'normal' | 'vivid'
  gravityScroll: true, // 重力倾斜滑动翻阅 3D 封面
  gravityScrollSensitivity: 'normal', // 'gentle' | 'normal' | 'brisk'
};

function sanitizePrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const gapNum = Number(src.tileGap);
  const tileGap = gapNum === 0 || gapNum === 2 || gapNum === 6 ? gapNum : 2;
  const pGapNum = Number(src.portraitGap);
  const portraitGap = pGapNum === 0 || pGapNum === 8 || pGapNum === 12 ? pGapNum : 8;
  const activeUiTab = src.activeUiTab === 'landscape' ? 'landscape' : 'portrait';
  const portraitDefaultTab =
    src.portraitDefaultTab === 'playlists' || src.portraitDefaultTab === 'artists' || src.portraitDefaultTab === 'queue'
      ? src.portraitDefaultTab
      : 'albums';
  const mosaicDensity =
    src.mosaicDensity === 'compact' || src.mosaicDensity === 'spacious' ? src.mosaicDensity : 'auto';
  const clockStyle =
    src.clockStyle === 'standby' || src.clockStyle === 'minimal' ? src.clockStyle : 'vinyl-desk';
  // Backwards compatible with v3.4 prefs:
  // - explicit 'aurora' is preserved unless unset
  // - legacy 'minimal' and unset default cleanly to 'coda' (Coda 极简镜面画廊)
  const coverFlowStyle = src.coverFlowStyle === 'aurora' ? 'aurora' : 'coda';
  const gravityScrollSensitivity =
    src.gravityScrollSensitivity === 'gentle' || src.gravityScrollSensitivity === 'brisk'
      ? src.gravityScrollSensitivity
      : 'normal';

  return {
    activeUiTab,
    portraitDefaultTab,
    portraitGap,
    portraitShowCaptions: Boolean(src.portraitShowCaptions),
    enableStudio: src.enableStudio !== false,
    enableMosaic: src.enableMosaic !== false,
    enableCoverFlow: src.enableCoverFlow !== false,
    enableClock: src.enableClock !== false,
    tileGap,
    showTileCaptions: Boolean(src.showTileCaptions),
    rimGlow: src.rimGlow !== false,
    autoRecenter: src.autoRecenter !== false,
    showVinyl: src.showVinyl !== false,
    mosaicDensity,
    coverFlowScale: src.coverFlowScale === 'compact' ? 'compact' : 'large',
    coverFlowSpread: src.coverFlowSpread === 'balanced' ? 'balanced' : 'wide',
    coverFlowStyle,
    clockStyle,
    clockShowSeconds: Boolean(src.clockShowSeconds),
    gravityParallax: src.gravityParallax !== false,
    gravityStrength:
      src.gravityStrength === 'subtle' || src.gravityStrength === 'vivid' ? src.gravityStrength : 'normal',
    gravityScroll: src.gravityScroll !== false,
    gravityScrollSensitivity,
  };
}

function stageLabel(stage) {
  if (stage === 'mosaic') return '封面矩阵';
  if (stage === 'coverflow') return '3D 封面';
  if (stage === 'clock') return '黑胶时钟';
  return '沉浸台';
}

module.exports = defineMelunePlugin({
  async setup(ctx) {
    const isDesktop = Boolean(ctx.env && ctx.env.isDesktop);
    const legacyV2 = await ctx.storage.get(LEGACY_KEY_V2, null);
    const legacyV1 = legacyV2 || (await ctx.storage.get(LEGACY_KEY_V1, null));
    let prefs = sanitizePrefs(
      await ctx.storage.get(
        STORAGE_KEY,
        legacyV1 || { ...DEFAULT_PREFS, activeUiTab: isDesktop ? 'landscape' : 'portrait' },
      ),
    );
    if (isDesktop && prefs.activeUiTab === 'portrait') {
      prefs = { ...prefs, activeUiTab: 'landscape' };
    }

    function registerCapabilities() {
      if (typeof ctx.clearLandscapeStages === 'function') {
        ctx.clearLandscapeStages();
      }
      if (prefs.enableStudio) {
        ctx.registerLandscapeStage({
          id: 'studio',
          label: '沉浸工作台',
          shortLabel: '沉浸台',
          engine: 'landscape-studio',
          opaque: false,
          supportsPortraitWall: true,
        });
      }
      if (prefs.enableMosaic) {
        ctx.registerLandscapeStage({
          id: 'mosaic',
          label: 'Folia 封面矩阵',
          shortLabel: '封面矩阵',
          engine: 'folia-canvas-mosaic',
          opaque: true,
          supportsPortraitWall: true,
          options: {
            gap: prefs.tileGap,
            showTileCaptions: prefs.showTileCaptions,
            rimGlow: prefs.rimGlow,
            autoRecenter: prefs.autoRecenter,
            showVinyl: prefs.showVinyl,
            mosaicDensity: prefs.mosaicDensity,
            portraitGap: prefs.portraitGap,
            portraitShowCaptions: prefs.portraitShowCaptions,
            portraitDefaultTab: prefs.portraitDefaultTab,
            gravityParallax: prefs.gravityParallax,
            gravityStrength: prefs.gravityStrength,
          },
        });
      }
      if (prefs.enableCoverFlow) {
        ctx.registerLandscapeStage({
          id: 'coverflow',
          label: '3D 封面墙',
          shortLabel: '3D 封面',
          engine: 'coverflow-3d',
          opaque: false,
          supportsPortraitWall: true,
          options: {
            coverFlowScale: prefs.coverFlowScale,
            coverFlowSpread: prefs.coverFlowSpread,
            coverFlowStyle: prefs.coverFlowStyle,
            gravityParallax: prefs.gravityParallax,
            gravityStrength: prefs.gravityStrength,
            gravityScroll: prefs.gravityScroll,
            gravityScrollSensitivity: prefs.gravityScrollSensitivity,
          },
        });
      }
      if (prefs.enableClock) {
        ctx.registerLandscapeStage({
          id: 'clock',
          label: '黑胶时钟屏保',
          shortLabel: '黑胶时钟',
          engine: 'folia-vinyl-clock',
          opaque: true,
          supportsPortraitWall: false,
          options: {
            clockStyle: prefs.clockStyle,
            clockShowSeconds: prefs.clockShowSeconds,
          },
        });
      }
    }

    async function savePrefs(nextPatch) {
      prefs = sanitizePrefs({ ...prefs, ...nextPatch });
      await ctx.storage.set(STORAGE_KEY, prefs);
      registerCapabilities();
      ctx.ui.refreshPanel();
    }

    registerCapabilities();
    ctx.log(
      'info',
      `封面视界 v3.5.0 已就绪 (tab=${prefs.activeUiTab}, studio=${prefs.enableStudio}, mosaic=${prefs.enableMosaic}, coverflow=${prefs.enableCoverFlow}, style=${prefs.coverFlowStyle}, gravityScroll=${prefs.gravityScroll}/${prefs.gravityScrollSensitivity}, clock=${prefs.enableClock})`,
    );

    ctx.registerPanel({
      getBadge() {
        const curStage = ctx.ui.getLandscapeStage ? ctx.ui.getLandscapeStage() : 'studio';
        if (curStage === 'mosaic' && prefs.enableMosaic) {
          return { text: '矩阵生效', tone: 'accent' };
        }
        if (curStage === 'coverflow' && prefs.enableCoverFlow) {
          return { text: '3D 封面', tone: 'accent' };
        }
        if (curStage === 'clock' && prefs.enableClock) {
          return { text: '黑胶时钟', tone: 'accent' };
        }
        return { text: 'v3.5.0 镜面画廊', tone: 'success' };
      },

      render() {
        const activeStage = ctx.ui.getLandscapeStage ? ctx.ui.getLandscapeStage() : 'studio';
        const curStageName = stageLabel(activeStage);
        const enabledStageCount = [
          prefs.enableStudio,
          prefs.enableMosaic,
          prefs.enableCoverFlow,
          prefs.enableClock,
        ].filter(Boolean).length;

        const effectiveTab = isDesktop ? 'landscape' : prefs.activeUiTab;
        const sections = isDesktop
          ? []
          : [
              {
                blocks: [
                  {
                    type: 'segmented',
                    id: 'folia-ui-tab',
                    value: prefs.activeUiTab,
                    action: 'switchUiTab',
                    options: [
                      { id: 'portrait', label: '竖版视界' },
                      { id: 'landscape', label: '横屏舞台' },
                    ],
                  },
                ],
              },
            ];

        if (effectiveTab === 'portrait') {
          sections.push(
            {
              blocks: [
                {
                  type: 'hero-banner',
                  title: '全屏竖版「封面视界」',
                  subtitle: 'Apple Watch 球面蜂窝零重叠歌手簇 + 离屏精灵池高帧绘制，支持四向惯性拖拽',
                  badge: '高帧视界',
                  tone: 'rose',
                  stats: [
                    {
                      label: '默认入口栏',
                      value:
                        prefs.portraitDefaultTab === 'playlists'
                          ? '歌单'
                          : prefs.portraitDefaultTab === 'artists'
                            ? '歌手'
                            : prefs.portraitDefaultTab === 'queue'
                              ? '队列'
                              : '专辑',
                    },
                    { label: '砖块间距', value: `${prefs.portraitGap === 0 ? 2 : prefs.portraitGap}px` },
                  ],
                  primaryAction: {
                    label: '立即进入竖版封面视界',
                    action: 'openPortraitCoverWall',
                  },
                  secondaryAction: prefs.enableClock
                    ? {
                        label: '进入黑胶时钟屏保',
                        action: 'previewLandscapeClock',
                      }
                    : undefined,
                },
              ],
            },
            {
              title: '竖版视界个性化偏好',
              blocks: [
                {
                  type: 'filter-chips',
                  title: '默认打开分类栏目',
                  items: [
                    { id: 'pt-alb', label: '专辑详情', active: prefs.portraitDefaultTab === 'albums', action: 'setPortraitTab', payload: { tab: 'albums' } },
                    { id: 'pt-pl', label: '云端歌单', active: prefs.portraitDefaultTab === 'playlists', action: 'setPortraitTab', payload: { tab: 'playlists' } },
                    { id: 'pt-art', label: '歌手头像', active: prefs.portraitDefaultTab === 'artists', action: 'setPortraitTab', payload: { tab: 'artists' } },
                    { id: 'pt-q', label: '在播队列', active: prefs.portraitDefaultTab === 'queue', action: 'setPortraitTab', payload: { tab: 'queue' } },
                  ],
                },
                {
                  type: 'filter-chips',
                  title: '竖版瓦片呼吸间距',
                  items: [
                    { id: 'pg-2', label: '紧凑 2px', active: prefs.portraitGap === 0, action: 'setPortraitGap', payload: { gap: 0 } },
                    { id: 'pg-8', label: '经典 8px', active: prefs.portraitGap === 8, action: 'setPortraitGap', payload: { gap: 8 } },
                    { id: 'pg-12', label: '宽松 12px', active: prefs.portraitGap === 12, action: 'setPortraitGap', payload: { gap: 12 } },
                  ],
                },
                {
                  type: 'toggle',
                  id: 'folia-pt-captions',
                  label: '专辑 / 队列瓦片显示标题底栏',
                  sub: '歌单与歌手默认显示名称，此开关控制专辑/队列封绘是否叠加底栏文字',
                  value: prefs.portraitShowCaptions,
                  action: 'togglePortraitCaptions',
                },
              ],
            },
          );
        } else {
          sections.push(
            {
              blocks: [
                {
                  type: 'hero-banner',
                  title: '横屏四大旗舰视觉舞台',
                  subtitle: '纯画布 120Hz 零闪烁 3D 封面流 + 手机双指缩放封面矩阵 + 全新黑胶时钟屏保，停用即卸载还原',
                  badge: `默认：${curStageName}`,
                  tone: 'emerald',
                  stats: [
                    { label: '默认横屏舞台', value: curStageName },
                    { label: '已启用舞台', value: `${enabledStageCount} / 4` },
                  ],
                  primaryAction: {
                    label: prefs.enableMosaic ? '立即体验 2×2 封面矩阵' : '立即体验零闪烁 3D 封面墙',
                    action: prefs.enableMosaic ? 'previewLandscapeMosaic' : 'previewLandscapeCoverFlow',
                    disabled: enabledStageCount === 0,
                  },
                  secondaryAction: {
                    label: prefs.enableCoverFlow ? '立即体验 3D 封面墙' : '打开黑胶时钟屏保',
                    action: prefs.enableCoverFlow ? 'previewLandscapeCoverFlow' : 'previewLandscapeClock',
                    disabled: enabledStageCount === 0,
                  },
                },
              ],
            },
            {
              title: '横屏舞台模块开关',
              blocks: [
                {
                  type: 'toggle',
                  id: 'folia-enable-studio',
                  label: '启用横屏「沉浸工作台」',
                  sub: '左封面黑胶转盘 + 右歌词与播控工作台',
                  value: prefs.enableStudio,
                  action: 'toggleStageModule',
                  payload: { key: 'enableStudio' },
                },
                {
                  type: 'toggle',
                  id: 'folia-enable-mosaic',
                  label: '启用横屏「2×2 封面矩阵」',
                  sub: '手机自适应密度 + 双指捏合缩放 + 点击背景隐身浮岛',
                  value: prefs.enableMosaic,
                  action: 'toggleStageModule',
                  payload: { key: 'enableMosaic' },
                },
                {
                  type: 'toggle',
                  id: 'folia-enable-coverflow',
                  label: '启用横屏「纯画布 3D 封面墙」',
                  sub: '单 Canvas 120Hz 透视与原生镜面倒影，彻底告别滑动闪屏',
                  value: prefs.enableCoverFlow,
                  action: 'toggleStageModule',
                  payload: { key: 'enableCoverFlow' },
                },
                {
                  type: 'toggle',
                  id: 'folia-enable-clock',
                  label: '启用「黑胶时钟屏保」（StandBy）',
                  sub: '充电摆台大时钟 + 旋转黑胶 + 实时歌词，内置 60 秒 OLED 防烧屏微移',
                  value: prefs.enableClock,
                  action: 'toggleStageModule',
                  payload: { key: 'enableClock' },
                },
                {
                  type: 'filter-chips',
                  title: '设为默认横屏入口舞台',
                  items: [
                    { id: 'def-studio', label: '沉浸台', active: activeStage === 'studio', action: 'setDefaultStage', payload: { stage: 'studio' } },
                    { id: 'def-mosaic', label: '封面矩阵', active: activeStage === 'mosaic', action: 'setDefaultStage', payload: { stage: 'mosaic' } },
                    { id: 'def-coverflow', label: '3D 封面', active: activeStage === 'coverflow', action: 'setDefaultStage', payload: { stage: 'coverflow' } },
                    { id: 'def-clock', label: '黑胶时钟', active: activeStage === 'clock', action: 'setDefaultStage', payload: { stage: 'clock' } },
                  ],
                },
                {
                  type: 'button-row',
                  buttons: [
                    {
                      id: 'quick-mosaic',
                      label: '预览封面矩阵',
                      action: 'previewLandscapeMosaic',
                      variant: 'secondary',
                      disabled: !prefs.enableMosaic,
                    },
                    {
                      id: 'quick-clock',
                      label: '进入黑胶时钟',
                      action: 'previewLandscapeClock',
                      variant: 'primary',
                      disabled: !prefs.enableClock,
                    },
                  ],
                },
              ],
            },
            {
              title: '3D 封面墙参数调校',
              blocks: [
                {
                  type: 'filter-chips',
                  title: '中心主卡尺寸',
                  items: [
                    { id: 'cf-large', label: '饱满大卡 (推荐)', active: prefs.coverFlowScale === 'large', action: 'setCoverFlowScale', payload: { value: 'large' } },
                    { id: 'cf-compact', label: '紧凑经典', active: prefs.coverFlowScale === 'compact', action: 'setCoverFlowScale', payload: { value: 'compact' } },
                  ],
                },
                {
                  type: 'filter-chips',
                  title: '侧翼扇面展开宽度',
                  items: [
                    { id: 'cf-wide', label: '宽幅扇面 (推荐)', active: prefs.coverFlowSpread === 'wide', action: 'setCoverFlowSpread', payload: { value: 'wide' } },
                    { id: 'cf-bal', label: '紧凑堆叠', active: prefs.coverFlowSpread === 'balanced', action: 'setCoverFlowSpread', payload: { value: 'balanced' } },
                  ],
                },
                {
                  type: 'filter-chips',
                  title: '舞台视觉风格',
                  items: [
                    { id: 'cfs-coda', label: 'Coda 镜面画廊 (日白夜黑)', active: prefs.coverFlowStyle === 'coda', action: 'setCoverFlowStyle', payload: { value: 'coda' } },
                    { id: 'cfs-aurora', label: '极光影院', active: prefs.coverFlowStyle === 'aurora', action: 'setCoverFlowStyle', payload: { value: 'aurora' } },
                  ],
                },
                {
                  type: 'toggle',
                  id: 'folia-gravity-scroll',
                  label: '重力倾斜滑动翻阅 3D 封面',
                  sub: '左右轻倾设备即可顺滑滚动 3D 封面画廊，回正自动阻尼停驻',
                  value: prefs.gravityScroll,
                  action: 'toggleGravityScroll',
                },
                ...(prefs.gravityScroll
                  ? [
                      {
                        type: 'filter-chips',
                        title: '重力倾斜滑动灵敏度',
                        items: [
                          { id: 'gs-gentle', label: '轻柔', active: prefs.gravityScrollSensitivity === 'gentle', action: 'setGravityScrollSensitivity', payload: { value: 'gentle' } },
                          { id: 'gs-normal', label: '标准 (推荐)', active: prefs.gravityScrollSensitivity === 'normal', action: 'setGravityScrollSensitivity', payload: { value: 'normal' } },
                          { id: 'gs-brisk', label: '敏捷', active: prefs.gravityScrollSensitivity === 'brisk', action: 'setGravityScrollSensitivity', payload: { value: 'brisk' } },
                        ],
                      },
                    ]
                  : []),
              ],
            },
            {
              title: '2×2 封面矩阵视觉微调',
              blocks: [
                {
                  type: 'filter-chips',
                  title: '手机与大屏砖块密度',
                  items: [
                    { id: 'md-auto', label: '智能适配 (推荐)', active: prefs.mosaicDensity === 'auto', action: 'setMosaicDensity', payload: { value: 'auto' } },
                    { id: 'md-compact', label: '紧凑多封面', active: prefs.mosaicDensity === 'compact', action: 'setMosaicDensity', payload: { value: 'compact' } },
                    { id: 'md-spacious', label: '大气特写', active: prefs.mosaicDensity === 'spacious', action: 'setMosaicDensity', payload: { value: 'spacious' } },
                  ],
                },
                {
                  type: 'filter-chips',
                  title: '封面砖块间距',
                  items: [
                    { id: 'gap-0', label: '无缝 0px', active: prefs.tileGap === 0, action: 'setGap', payload: { gap: 0 } },
                    { id: 'gap-2', label: '微缝 2px', active: prefs.tileGap === 2, action: 'setGap', payload: { gap: 2 } },
                    { id: 'gap-6', label: '宽松 6px', active: prefs.tileGap === 6, action: 'setGap', payload: { gap: 6 } },
                  ],
                },
                {
                  type: 'toggle',
                  id: 'folia-show-vinyl',
                  label: '中央主卡半露旋转黑胶',
                  sub: '开启时矩阵自动向左光学微移，保证主封面与黑胶整体居中',
                  value: prefs.showVinyl,
                  action: 'toggleShowVinyl',
                },
                {
                  type: 'toggle',
                  id: 'folia-captions',
                  label: '周围封面显示歌名底栏',
                  sub: '开启后在矩阵侧卡底部呈现半透歌名',
                  value: prefs.showTileCaptions,
                  action: 'toggleCaptions',
                },
                {
                  type: 'toggle',
                  id: 'folia-rim',
                  label: '当前主卡霓虹色调光环',
                  sub: '随封面主色实时渲染居中 2×2 高亮边框',
                  value: prefs.rimGlow,
                  action: 'toggleRimGlow',
                },
                {
                  type: 'toggle',
                  id: 'folia-recenter',
                  label: '切歌时自动居中回正',
                  sub: '在矩阵中切换曲目后平滑回焦中央播放卡',
                  value: prefs.autoRecenter,
                  action: 'toggleAutoRecenter',
                },
              ],
            },
            {
              title: '黑胶时钟屏保设置',
              blocks: [
                {
                  type: 'filter-chips',
                  title: '时钟视觉主题',
                  items: [
                    { id: 'clk-vinyl', label: '黑胶摆台', active: prefs.clockStyle === 'vinyl-desk', action: 'setClockStyle', payload: { value: 'vinyl-desk' } },
                    { id: 'clk-standby', label: '床头大字', active: prefs.clockStyle === 'standby', action: 'setClockStyle', payload: { value: 'standby' } },
                    { id: 'clk-minimal', label: '极简暗夜', active: prefs.clockStyle === 'minimal', action: 'setClockStyle', payload: { value: 'minimal' } },
                  ],
                },
                {
                  type: 'toggle',
                  id: 'folia-clock-seconds',
                  label: '时钟显示秒数',
                  sub: '开启后在主时间旁展示跳动秒钟',
                  value: prefs.clockShowSeconds,
                  action: 'toggleClockSeconds',
                },
              ],
            },
          );
        }

        sections.push({
          title: '3D 重力感应与光标视差',
          blocks: [
            {
              type: 'toggle',
              id: 'folia-gravity-parallax',
              label: '3D 封面随重力 / 光标倾斜与扫光',
              sub: '手机倾斜时 3D 唱片与矩阵产生实体视角偏转和镜面反光（自动以当前握持姿势为零点），桌面端随鼠标产生磁吸 3D 倾斜',
              value: prefs.gravityParallax,
              action: 'toggleGravityParallax',
            },
            ...(prefs.gravityParallax
              ? [
                  {
                    type: 'filter-chips',
                    title: '3D 视差倾斜强度',
                    items: [
                      { id: 'grav-sub', label: '轻柔', active: prefs.gravityStrength === 'subtle', action: 'setGravityStrength', payload: { value: 'subtle' } },
                      { id: 'grav-norm', label: '标准', active: prefs.gravityStrength === 'normal', action: 'setGravityStrength', payload: { value: 'normal' } },
                      { id: 'grav-viv', label: '强烈', active: prefs.gravityStrength === 'vivid', action: 'setGravityStrength', payload: { value: 'vivid' } },
                    ],
                  },
                ]
              : []),
          ],
        });

        sections.push({
          title: '播放页快捷入口',
          blocks: [
            {
              type: 'toggle',
              id: 'folia-player-shortcut',
              label: '在播放页显示封面视界与横屏按钮',
              sub: '关闭后播放页隐藏顶部左/右封面视界与横屏切换按钮，可在插件页或菜单随时打开',
              value: typeof ctx.ui.getPlayerShortcutVisible === 'function' ? Boolean(ctx.ui.getPlayerShortcutVisible()) : true,
              action: 'togglePlayerShortcut',
            },
          ],
        });

        return {
          subtitle: '封面视界 v3.5.0 · Coda 镜面画廊 + 重力倾斜滑动 + 120Hz 全舞台',
          sections,
        };
      },

      async onAction(action, payload) {
        if (action === 'switchUiTab') {
          const picked =
            (payload && payload.value) ||
            (payload && payload.id && payload.id !== 'folia-ui-tab' ? payload.id : '') ||
            'portrait';
          await savePrefs({ activeUiTab: String(picked) });
          return;
        }
        if (action === 'openPortraitCoverWall') {
          if (typeof ctx.ui.openPortraitCoverWall === 'function') {
            ctx.ui.openPortraitCoverWall(prefs.portraitDefaultTab);
          } else {
            ctx.ui.toast('请升级至最新版弥音客户端以体验竖版封面视界');
          }
          return;
        }
        if (action === 'setPortraitTab') {
          await savePrefs({ portraitDefaultTab: String((payload && payload.tab) || 'albums') });
          ctx.ui.toast('已更新竖版视界默认入口栏目');
          return;
        }
        if (action === 'setPortraitGap') {
          await savePrefs({ portraitGap: Number(payload && payload.gap) });
          ctx.ui.toast(`竖版砖墙间距已设为 ${prefs.portraitGap === 0 ? '2' : prefs.portraitGap}px`);
          return;
        }
        if (action === 'togglePortraitCaptions') {
          await savePrefs({ portraitShowCaptions: !prefs.portraitShowCaptions });
          ctx.ui.toast(prefs.portraitShowCaptions ? '已开启专辑与队列底栏标题' : '已开启纯净专辑墙视图');
          return;
        }
        if (action === 'toggleStageModule') {
          const key = String((payload && payload.key) || '');
          if (key === 'enableStudio' || key === 'enableMosaic' || key === 'enableCoverFlow' || key === 'enableClock') {
            await savePrefs({ [key]: !prefs[key] });
            ctx.ui.toast(prefs[key] ? '已启用该横屏舞台模块' : '已停用该横屏舞台模块');
          }
          return;
        }
        if (action === 'setDefaultStage') {
          const stage = String((payload && payload.stage) || 'studio');
          ctx.ui.setLandscapeStage && ctx.ui.setLandscapeStage(stage);
          ctx.ui.refreshPanel();
          ctx.ui.toast(`横屏默认舞台已设为：${stageLabel(stage)}`);
          return;
        }
        if (action === 'previewLandscapeMosaic') {
          if (!prefs.enableMosaic) await savePrefs({ enableMosaic: true });
          if (typeof ctx.ui.previewLandscapeStage === 'function') {
            ctx.ui.previewLandscapeStage('mosaic');
          } else {
            ctx.ui.setLandscapeStage && ctx.ui.setLandscapeStage('mosaic');
            ctx.ui.toast('已设为默认封面矩阵，旋转至横屏即可体验');
          }
          return;
        }
        if (action === 'previewLandscapeCoverFlow') {
          if (!prefs.enableCoverFlow) await savePrefs({ enableCoverFlow: true });
          if (typeof ctx.ui.previewLandscapeStage === 'function') {
            ctx.ui.previewLandscapeStage('coverflow');
          } else {
            ctx.ui.setLandscapeStage && ctx.ui.setLandscapeStage('coverflow');
            ctx.ui.toast('已设为默认 3D 封面墙，旋转至横屏即可体验');
          }
          return;
        }
        if (action === 'previewLandscapeClock') {
          if (!prefs.enableClock) await savePrefs({ enableClock: true });
          if (typeof ctx.ui.previewLandscapeStage === 'function') {
            ctx.ui.previewLandscapeStage('clock');
          } else {
            ctx.ui.setLandscapeStage && ctx.ui.setLandscapeStage('clock');
            ctx.ui.toast('已设为黑胶时钟屏保，旋转至横屏即可体验');
          }
          return;
        }
        if (action === 'setCoverFlowScale') {
          const v = payload && payload.value === 'compact' ? 'compact' : 'large';
          await savePrefs({ coverFlowScale: v });
          ctx.ui.toast(v === 'large' ? '3D 封面尺寸已设为饱满大卡' : '3D 封面尺寸已设为紧凑经典');
          return;
        }
        if (action === 'setCoverFlowSpread') {
          const v = payload && payload.value === 'balanced' ? 'balanced' : 'wide';
          await savePrefs({ coverFlowSpread: v });
          ctx.ui.toast(v === 'wide' ? '3D 封面扇面已设为宽幅展开' : '3D 封面扇面已设为紧凑堆叠');
          return;
        }
        if (action === 'setCoverFlowStyle') {
          const v = payload && payload.value === 'aurora' ? 'aurora' : 'coda';
          await savePrefs({ coverFlowStyle: v });
          ctx.ui.toast(
            v === 'coda' ? '3D 封面已切换为 Coda 镜面画廊（日白夜黑）' : '3D 封面已切换为极光影院风格',
          );
          return;
        }
        if (action === 'toggleGravityScroll') {
          await savePrefs({ gravityScroll: !prefs.gravityScroll });
          ctx.ui.toast(prefs.gravityScroll ? '已开启 3D 封面重力倾斜滑动' : '已关闭 3D 封面重力倾斜滑动');
          return;
        }
        if (action === 'setGravityScrollSensitivity') {
          const raw = String((payload && payload.value) || 'normal');
          const v = raw === 'gentle' || raw === 'brisk' ? raw : 'normal';
          await savePrefs({ gravityScrollSensitivity: v });
          ctx.ui.toast(
            v === 'gentle' ? '重力滑动灵敏度已设为轻柔' : v === 'brisk' ? '重力滑动灵敏度已设为敏捷' : '重力滑动灵敏度已设为标准',
          );
          return;
        }
        if (action === 'setMosaicDensity') {
          const raw = String((payload && payload.value) || 'auto');
          const v = raw === 'compact' || raw === 'spacious' ? raw : 'auto';
          await savePrefs({ mosaicDensity: v });
          ctx.ui.toast(
            v === 'compact' ? '封面矩阵密度已设为紧凑多封面' : v === 'spacious' ? '封面矩阵密度已设为大气特写' : '封面矩阵已设为智能自适应密度',
          );
          return;
        }
        if (action === 'toggleShowVinyl') {
          await savePrefs({ showVinyl: !prefs.showVinyl });
          ctx.ui.toast(prefs.showVinyl ? '已开启矩阵中央黑胶唱片' : '已切换为纯净封面矩阵');
          return;
        }
        if (action === 'setClockStyle') {
          const raw = String((payload && payload.value) || 'vinyl-desk');
          const v = raw === 'standby' || raw === 'minimal' ? raw : 'vinyl-desk';
          await savePrefs({ clockStyle: v });
          ctx.ui.toast(
            v === 'standby' ? '黑胶时钟主题已设为床头大字' : v === 'minimal' ? '黑胶时钟主题已设为极简暗夜' : '黑胶时钟主题已设为黑胶摆台',
          );
          return;
        }
        if (action === 'toggleClockSeconds') {
          await savePrefs({ clockShowSeconds: !prefs.clockShowSeconds });
          ctx.ui.toast(prefs.clockShowSeconds ? '黑胶时钟已开启秒数显示' : '黑胶时钟已隐藏秒数显示');
          return;
        }
        if (action === 'setGap') {
          await savePrefs({ tileGap: Number(payload && payload.gap) });
          ctx.ui.toast(`横屏矩阵间距已调整为 ${prefs.tileGap}px`);
          return;
        }
        if (action === 'toggleCaptions') {
          await savePrefs({ showTileCaptions: !prefs.showTileCaptions });
          ctx.ui.toast(prefs.showTileCaptions ? '已开启矩阵封面歌名底栏' : '已隐藏矩阵封面歌名底栏');
          return;
        }
        if (action === 'toggleRimGlow') {
          await savePrefs({ rimGlow: !prefs.rimGlow });
          ctx.ui.toast(prefs.rimGlow ? '已开启当前主卡霓虹光环' : '已关闭当前主卡霓虹光环');
          return;
        }
        if (action === 'toggleAutoRecenter') {
          await savePrefs({ autoRecenter: !prefs.autoRecenter });
          ctx.ui.toast(prefs.autoRecenter ? '已开启切歌自动居中回正' : '已关闭切歌自动居中回正');
          return;
        }
        if (action === 'toggleGravityParallax') {
          await savePrefs({ gravityParallax: !prefs.gravityParallax });
          ctx.ui.toast(prefs.gravityParallax ? '已开启 3D 重力 / 光标视差' : '已关闭 3D 重力 / 光标视差');
          return;
        }
        if (action === 'setGravityStrength') {
          const raw = String((payload && payload.value) || 'normal');
          const v = raw === 'subtle' || raw === 'vivid' ? raw : 'normal';
          await savePrefs({ gravityStrength: v });
          ctx.ui.toast(v === 'subtle' ? '3D 视差已设为轻柔' : v === 'vivid' ? '3D 视差已设为强烈' : '3D 视差已设为标准');
          return;
        }
        if (action === 'togglePlayerShortcut') {
          const cur = typeof ctx.ui.getPlayerShortcutVisible === 'function' ? Boolean(ctx.ui.getPlayerShortcutVisible()) : true;
          if (typeof ctx.ui.setPlayerShortcutVisible === 'function') {
            ctx.ui.setPlayerShortcutVisible(!cur);
            ctx.ui.refreshPanel();
            ctx.ui.toast(!cur ? '已在播放页显示封面视界与横屏按钮' : '已隐藏播放页顶部快捷入口');
          }
        }
      },
    });
  },
});
