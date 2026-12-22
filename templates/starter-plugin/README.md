# 弥音插件 5 分钟起手模板 (`melune-ext/v1`)

本目录包含一份零依赖、开箱即用的弥音插件最小工程。

## 3 步跑通你的第一款插件

1. **复制模板**并修改 `melune-plugin.json` 中的 `id`、`name`、`author` 与 `permissions`；
2. **编辑 `index.js`** 编写你的逻辑（支持面板渲染、沙盒存储、网络请求、播放事件、搜索源、歌词后处理等，完整 API 见 [`docs/PLUGIN_SPEC.md`](https://github.com/HaydenXue/puretone/blob/main/docs/PLUGIN_SPEC.md)）；
3. **一键打包为 `.melune` 实测**：

```bash
node pack-local.mjs .
```

将生成的 `*.melune` 文件直接拖入弥音桌面端窗口，或在手机「扩展中心 → 设置 → 导入本地插件包」中导入即可体验。

## 提交到官方商店前请确认

- 仅使用 **ES2019 语法**（脚本会自动拦截 `?.`、`??`、`\p{...}`）；
- 不包含任何版权抓取、付费绕过、自动化权益或音视频下载逻辑；
- 放到 `plugins/<your-plugin-id>/` 目录后，在仓库根目录执行 `node scripts/build-registry.mjs --check` 确认零报错。
