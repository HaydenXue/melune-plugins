# 弥音 · MELUNE 官方纯净扩展源（`melune-ext/v1`）

[![Protocol](https://img.shields.io/badge/Protocol-melune--ext%2Fv1-3456be)](melune-registry.json)
[![Mobile Registry](https://img.shields.io/badge/Mobile-melune--registry.json-brightgreen)](melune-registry.json)
[![Desktop Registry](https://img.shields.io/badge/Desktop-melune--desktop--registry.json-3456be)](melune-desktop-registry.json)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

本仓库是面向 **[弥音 · MELUNE](https://github.com/HaydenXue/puretone)** 的官方社区纯净扩展仓库。主程序与官方商店均严格遵守开源合规原则，不托管、不分发任何第三方平台版权内容抓取、自动化权益脚本或音视频下载插件；全部扩展均支持**独立热更新**、强制 **SHA-256 校验**、**离线导出（`.melune-ext.json` / `.melune-pack.json`）** 与隔离沙箱运行。

> **双端同仓分流**：
> - **移动 / 平板 / 车机 / TV 端** 自动拉取 [`melune-registry.json`](melune-registry.json)（收录 7 款纯净工具与视觉扩展）。
> - **Windows / macOS PC 桌面端** 自动拉取 [`melune-desktop-registry.json`](melune-desktop-registry.json)（收录 4 款桌面跨平台扩展；本地音乐与歌单迁移已内置于桌面原生工作台）。

---

## 🧩 精选 7 款官方纯净扩展

| 名称 | 插件 ID | 版本 | 适配平台 | 简介 |
| :--- | :--- | :---: | :---: | :--- |
| **弥音接力** | [`melune-connect`](plugins/melune-connect) | `v2.0.0` | 全平台 | 局域网跨端无缝接力（同 Wi-Fi 扫码直连、实时进度同步、本机无损曲库互享与 WebDAV 档案合并） |
| **封面视界** | [`melune-folia`](plugins/melune-folia) | `v3.2.0` | 移动端 | 「流光黑胶画廊」视觉舞台包：竖版动态极光封面墙 + 横屏旋转黑胶矩阵 + 3D 倒影 CoverFlow |
| **本地音乐** | [`melune-local-music`](plugins/melune-local-music) | `v2.5.1` | 移动端 | MediaStore + SAF 无损本地扫描播放、原生内嵌封面/歌词读取与主流 ROM 通话录音过滤 |
| **歌词净化** | [`melune-lyric-cleaner`](plugins/melune-lyric-cleaner) | `v1.2.0` | 全平台 | 自动剔除歌词首尾制作人员与平台水印行，还原纯净逐字歌词 |
| **听歌识曲** | [`melune-audio-match`](plugins/melune-audio-match) | `v2.0.1` | Android & PC | 常驻可控识曲悬浮球与快捷入口，适配多端音频采集 |
| **歌单导入** | [`melune-playlist-import`](plugins/melune-playlist-import) | `v2.0.2` | 移动端 | 纯文本与歌单曲目清单迁入工具，支持预览勾选与分卷写入 |
| **自定音源** | [`melune-lx-source-adapter`](plugins/melune-lx-source-adapter) | `v1.0.2` | 全平台 | 纯空壳 `globalThis.lx v2` 脚本协议兼容层（零内置源、零分发，需用户确认免责后自主导入） |

---

## 📦 离线包导出与导入

在 **MELUNE `v2.8.6-beta.3+`** 中，用户可在「扩展中心」对任意已安装插件执行**单包导出（`.melune-ext.json`）**或**全量备份导出（`.melune-pack.json`）**，并在新设备上通过「导入本地包」一键离线恢复。所有离线包均强制校验 SHA-256 完整性。

---

## 📖 开发你自己的 `melune-ext/v1` 扩展

完整开发规范与安全红线详见主仓库 👉 **[`docs/PLUGIN_SPEC.md`](https://github.com/HaydenXue/puretone/blob/main/docs/PLUGIN_SPEC.md)**。

修改插件后请运行以下命令生成 LF 规范下的 SHA-256 并通过校验：

```bash
node scripts/build-registry.mjs
node scripts/build-registry.mjs --check
```
