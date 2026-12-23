# AGENTS.md — 弥音官方纯净插件仓库 (`HaydenXue/melune-plugins`)

This guide helps AI coding agents (**Antigravity, Claude Code, Codex, Cursor**, etc.) and human developers build, test, and package compliant `melune-ext/v1` plugins for MELUNE.

---

## 1. Repository Layout

- `plugins/<plugin-id>/melune-plugin.json` — Plugin manifest (`id`, `name`, `version`, `platforms`, `permissions`, `entry`, etc.)
- `plugins/<plugin-id>/index.js` — Single-file plugin implementation
- `scripts/build-registry.mjs` — Validates ES2019 syntax, computes SHA-256 hashes, and regenerates `melune-registry.json` & `melune-desktop-registry.json`
- `templates/starter-plugin/` — 5-minute single-plugin starter template (`pack-local.mjs` outputs an importable `.melune` bundle)
- `templates/third-party-registry/` — 3-minute forkable independent third-party registry template with GitHub Actions

---

## 2. Strict Rules for Official Plugins

1. **Strict ES2019 Syntax (CRITICAL for older Android / Car WebViews)**:
   - **FORBIDDEN** anywhere in `plugins/*/index.js` (including comments!):
     - Optional chaining `?.`
     - Nullish coalescing `??`
     - Unicode property escapes `\p{...}`
   - Always use plain `&&` checks, explicit `!== undefined && !== null`, and standard ES2019 JS.
2. **Compliance & Non-Commercial Shield**:
   - Official repository plugins must remain 100% compliant (e.g., local/private media servers like Subsonic/Navidrome/Jellyfin, lyric utilities, scrobblers, visualizers, LAN sync, playlist tools).
   - Never add copyright-circumvention scrapers, DRM crackers, automated VIP/check-in scripts, or donation/commercial links.
3. **Minimal Permissions**:
   - Declare only the exact `permissions` / `hostPermissions` needed in `melune-plugin.json`.
   - Set accurate `platforms` (`["android", "ios", "desktop"]` or subset) so mobile-only plugins are not pushed to desktop users.

---

## 3. Mandatory Verification Before Submitting a PR

After modifying or adding any plugin:

```bash
# 1. Rebuild registries & update SHA-256 checksums
node scripts/build-registry.mjs

# 2. Verify ES2019 compliance, manifest schema & hash integrity (must exit 0)
node scripts/build-registry.mjs --check
```

Keep PRs tightly scoped to one plugin, test the packed `.melune` bundle in MELUNE (mobile or desktop), and include screenshots for any UI panel changes.
