# 弥音 · MELUNE 官方纯净扩展源（`melune-ext/v1`）

[![Protocol](https://img.shields.io/badge/Protocol-melune--ext%2Fv1-3456be)](melune-registry.json)
[![Mobile Registry](https://img.shields.io/badge/Mobile-11%20Plugins-brightgreen)](melune-registry.json)
[![Desktop Registry](https://img.shields.io/badge/Desktop-7%20Plugins-3456be)](melune-desktop-registry.json)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

本仓库是面向 **[弥音 · MELUNE](https://github.com/HaydenXue/puretone)** 的官方社区纯净扩展仓库。所有官方扩展均支持**独立热更新（OTA）**、强制 **SHA-256 完整性校验**、**专属 `.melune` 离线包导出/导入** 与隔离沙箱运行。

> **双端自动分流**：
> - **移动 / 平板 / 车机 / TV 端** 自动拉取 [`melune-registry.json`](melune-registry.json)（当前收录 **11 款**纯净工具、歌词视觉、开源电台与私有库扩展）。
> - **Windows / macOS PC 桌面端** 自动拉取 [`melune-desktop-registry.json`](melune-desktop-registry.json)（当前收录 **7 款**桌面跨平台扩展；本地音乐与歌单迁移已内置于桌面原生工作台）。

> [!IMPORTANT]
> **第三方插件独立免责声明**
> 弥音 · MELUNE 主程序及本协议仅提供开放的 `melune-ext/v1` 扩展规范与沙箱运行环境。官方商店严格遵守开源合规原则，不托管、不分发任何版权内容抓取、音视频下载或自动化权益脚本。
> **任何由第三方个人或社区独立编写的插件、外部扩展源及离线 `.melune` 文件，均与弥音 · MELUNE 及作者无任何隶属、授权或背书关系**；使用第三方扩展所产生的一切风险与合规责任均由用户及对应插件开发者自行承担。

---

## 🧩 精选 11 款官方纯净扩展

| 名称 | 插件 ID | 版本 | 适配平台 | 简介 |
| :--- | :--- | :---: | :---: | :--- |
| **弥音接力** | [`melune-connect`](plugins/melune-connect) | `v2.1.0` | 全平台 | 局域网跨端无缝接力（同 Wi-Fi 扫码直连、实时进度同步、本机无损曲库互享、**已装插件双向同步**与 WebDAV 档案合并） |
| **弥音一起听** | [`melune-listen-together`](plugins/melune-listen-together) | `v1.0.0` | 全平台 | 众乐房一起听：封面流光液态玻璃房间、实时弹幕与酷狗概念版/EchoMusic 房号互通（按需选装） |
| **私有媒体库** | [`melune-media-server`](plugins/melune-media-server) | `v1.0.0` | 全平台 | 原生接入自建 Navidrome / Subsonic / Jellyfin 私有无损音乐库，与硬件独占直通完美配合 |
| **封面视界** | [`melune-folia`](plugins/melune-folia) | `v3.4.0` | 全平台 | 纯 GPU 120Hz 单画布重力 3D 封面流、双指缩放矩阵与 StandBy 黑胶时钟屏保 |
| **本地音乐** | [`melune-local-music`](plugins/melune-local-music) | `v2.7.0` | 全平台 | MediaStore + SAF 无损本地扫描播放、专辑原曲目号排序、内嵌封面歌词解析与通话录音过滤 |
| **歌词增强 · AMLL 与净化** | [`melune-lyric-cleaner`](plugins/melune-lyric-cleaner) | `v2.0.0` | 全平台 | 开源 MIT AMLL-TTML 逐字歌词增强、自动剔除歌词首尾制作人员与平台水印、日语假名罗马音补全 |
| **超清母版封面** | [`melune-motion-cover`](plugins/melune-motion-cover) | `v1.0.0` | 全平台 | 公开 Apple iTunes 目录检索 1400×1400 / 3000×3000 无压缩母版封面与专辑发行元数据 |
| **全球开源电台与白噪音** | [`melune-radio-ambience`](plugins/melune-radio-ambience) | `v1.0.0` | 全平台 | 接入开源 Radio Browser 全球电台目录（Lo-Fi / 白噪音 / 爵士 / 古典 / 华语 / 日音），免登录零广告直听 |
| **听歌识曲** | [`melune-audio-match`](plugins/melune-audio-match) | `v2.0.1` | Android / 桌面 | 常驻可控声纹/哼唱识曲悬浮球与快捷入口 |
| **歌单导入** | [`melune-playlist-import`](plugins/melune-playlist-import) | `v2.1.0` | 全平台 | 跨平台纯文本与公开链接歌单曲目清单迁入工具，支持预览勾选与分卷写入 |
| **自定音源** | [`melune-lx-source-adapter`](plugins/melune-lx-source-adapter) | `v1.0.4` | 全平台 | 纯空壳 `globalThis.lx v2` 脚本协议兼容层（零内置源，支持单曲锁源与链接导入脚本一键热更新） |

---

## 📦 `.melune` 离线插件包导出与安装

在 **MELUNE `v2.8.6+`** 全端扩展中心中，用户可将任意已安装插件导出为自包含的单插件或合集 **`.melune`** 文件（向下兼容旧版 `.json`），并通过拖入 PC 窗口、双击打开、微信/QQ 分享打开或手机「导入本地包」一键完成 SHA-256 校验与离线安装。

---

## 🚀 5 分钟开发你的第一款 `melune-ext/v1` 插件

无需配置 Android / Rust / Swift 编译环境，只需要 Node.js 和一个纯 JavaScript 文件即可开始：

### 第 1 步：复制开箱即用的起手模板

```bash
git clone https://github.com/HaydenXue/melune-plugins.git
cd melune-plugins
cp -r templates/starter-plugin plugins/my-awesome-plugin
```

模板位于 [`templates/starter-plugin/`](templates/starter-plugin/)，包含完整注释的 `melune-plugin.json`、`index.js`（ES2019 规范）与一键本地打包脚本 `pack-local.mjs`。

### 第 2 步：本地一键打包为 `.melune` 真机/桌面实测

```bash
node templates/starter-plugin/pack-local.mjs plugins/my-awesome-plugin
```

脚本会自动执行 **低版本 WebView ES2019 语法检查** + **SHA-256 计算**，并输出 `my-awesome-plugin-v1.0.0.melune`：
- **PC 桌面端**：直接把 `.melune` 文件拖进弥音窗口，或在「扩展中心 → 导入本地包」确认安装；
- **Android / iOS**：传到手机后在「扩展中心 → 设置 → 导入本地插件包」打开即可实时调试！

### 第 3 步：提交 PR 收录到官方纯净扩展商店

1. 确保插件代码严格遵守 **ES2019 语法**（禁止 `?.`、`??`、`\p{...}`，保障 Android 6–10 车机与电视兼容）；
2. 确保插件严格遵守开源合规原则（纯工具/视觉/私有协议，不含版权抓取、下载或自动化权益脚本）；
3. 运行构建与完整性检查并提交 PR：

```bash
node scripts/build-registry.mjs
node scripts/build-registry.mjs --check
```

完整协议 API、权限列表与声明式面板组件文档详见主仓库 👉 **[`docs/PLUGIN_SPEC.md`](https://github.com/HaydenXue/puretone/blob/main/docs/PLUGIN_SPEC.md)**。

---

## 🌐 3 分钟自建独立的第三方插件源

除了向官方纯净商店提 PR，任何社区开发者都可以使用 [`templates/third-party-registry/`](templates/third-party-registry/) 在自己的 GitHub 仓库托管独立扩展源（内置 GitHub Actions 自动生成 `melune-registry.json` 并计算 SHA-256）：

- 用户在弥音全端「扩展插件 → 扩展源管理」直接填入 `你的用户名/你的仓库名` 或扫 `melune://ext/registry?url=...` 二维码即可一键订阅、多源合并浏览并自动接收独立热更新。
- **开发者 / 插件共建 QQ 群**：`1057534066`（仅限弥音本体 PR 与纯净 `melune-ext/v1` 插件技术交流，申请时需填写 GitHub ID 及熟悉技术栈人工审核；群内严禁讨论或分发灰色/违规音源脚本）。
- **独立免责与非商业声明**：本项目完全免费且开源，**不接受任何商业合作、广告或捐赠**；第三方插件源均由各自作者独立维护并承担全部合规责任，与弥音官方无任何关联。
