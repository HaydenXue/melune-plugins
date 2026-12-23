# 3 分钟发布你自己的弥音（MELUNE）第三方插件源

弥音支持全端（Android 手机 / 平板 / 车机 / TV · Windows · macOS · iOS）**多源扩展商店**。任何社区开发者都可以用自己的 GitHub 仓库托管独立插件源，让用户像使用官方商店一样一键订阅、安装与自动热更新。

> **独立责任声明**：第三方插件源由各自作者独立开发与维护，**与弥音（MELUNE）及官方作者无关**。请勿在插件中收集用户隐私或进行任何违法违规行为。

## 3 分钟建源步骤

1. **新建你的 GitHub 仓库**（例如 `yourname/my-melune-plugins`，默认分支 `main`）。
2. **拷贝本目录的 2 个模板文件到你的仓库**：
   - `build-third-party-registry.mjs` -> 放到 `scripts/build-third-party-registry.mjs`
   - `publish-registry.yml` -> 放到 `.github/workflows/publish-registry.yml`
3. **放入你的插件目录**：
   - 参考 [`../starter-plugin`](../starter-plugin) 在 `plugins/<your-plugin-id>/` 下放入 `melune-plugin.json` 与 `index.js`（须严格使用 ES2019 语法以兼容老车机/电视 WebView，避免 `?.` 和 `??`）。
4. **Push 到 `main` 分支**：
   - GitHub Actions 会自动校验语法、计算全部插件的 64 位 SHA-256 并生成仓库根目录的 `melune-registry.json`！
5. **分享给用户一键订阅**：
   - 用户在弥音「扩展插件 → 扩展源管理」直接输入 **`yourname/my-melune-plugins`**（会自动补全为 `melune-registry.json`）；
   - 或者在你的 README / 帖子中贴出深度链接或生成二维码，用户手机扫码即可 1 秒订阅：
     ```text
     melune://ext/registry?url=yourname/my-melune-plugins
     ```
