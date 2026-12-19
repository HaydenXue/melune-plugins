#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'plugins');
const REGISTRY_PATH = path.join(ROOT, 'melune-registry.json');
const DESKTOP_REGISTRY_PATH = path.join(ROOT, 'melune-desktop-registry.json');
const DESKTOP_CURATED_IDS = [
  'melune-connect',
  'melune-netease-cloud',
  'melune-qq-music',
  'melune-qishui-music',
  'melune-lx-source-adapter',
  'melune-song-download',
  'melune-smart-unblock',
  'melune-lyric-cleaner',
  'melune-daily-checkin',
  'melune-team-vip',
];
const RAW_BASE = 'https://raw.githubusercontent.com/HaydenXue/melune-plugins/main';
const checkOnly = process.argv.includes('--check');

function sha256Utf8(content) {
  return crypto.createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex').toLowerCase();
}

/**
 * Strips single/double/template strings & comments before checking ES2020/ES2018 syntax
 * that crashes Android 6–10 WebViews (Chrome 61–79, e.g. BYD DiLink 3.0 / Xiaomi TV 4C).
 */
function checkLegacyWebViewSyntax(pluginId, code) {
  const errors = [];
  try {
    // Validate JS syntax cleanly
    // eslint-disable-next-line no-new-func
    new Function(code);
  } catch (err) {
    errors.push(`SyntaxError: ${err && err.message ? err.message : String(err)}`);
  }
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
  if (/\?\.(?!\d)/.test(stripped)) {
    errors.push('Contains ES2020 optional chaining (?.) incompatible with Android 6-10 WebView (Chrome < 80)');
  }
  if (/\?\?/.test(stripped)) {
    errors.push('Contains ES2020 nullish coalescing (??) incompatible with Android 6-10 WebView (Chrome < 80)');
  }
  if (/\\p\{[^}]+\}/i.test(code)) {
    errors.push('Contains ES2018 Unicode property regex (\\p{...}) incompatible with Chrome < 64');
  }
  if (errors.length) {
    throw new Error(`[LEGACY SYNTAX GUARD FAILED] ${pluginId}:\n  - ${errors.join('\n  - ')}`);
  }
}

const dirs = fs
  .readdirSync(PLUGINS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const plugins = [];
let hasMismatch = false;

for (const dir of dirs) {
  const pluginDir = path.join(PLUGINS_DIR, dir);
  const manifestPath = path.join(pluginDir, 'melune-plugin.json');
  if (!fs.existsSync(manifestPath)) continue;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const entry = manifest.entry || 'index.js';
  const entryPath = path.join(pluginDir, entry);
  if (!fs.existsSync(entryPath)) {
    throw new Error(`Missing entry file for ${dir}: ${entryPath}`);
  }

  const code = fs.readFileSync(entryPath, 'utf8');
  checkLegacyWebViewSyntax(manifest.id || dir, code);
  const digest = sha256Utf8(code);

  if (manifest.sha256 !== digest) {
    if (checkOnly) {
      console.error(`[SHA MISMATCH] ${manifest.id}: manifest=${manifest.sha256} actual=${digest}`);
      hasMismatch = true;
    } else {
      manifest.sha256 = digest;
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    }
  }

  plugins.push({
    ...manifest,
    sha256: digest,
    downloadUrl: `${RAW_BASE}/plugins/${dir}/${entry}`,
  });
}

const registry = {
  protocol: 'melune-registry/v1',
  id: 'haydenxue-melune-plugins',
  name: '弥音 · MELUNE 官方社区扩展源',
  maintainer: 'Hayden Xue (@HaydenXue)',
  description: '面向 MELUNE v2.5.0+（melune-ext/v1）的独立开源扩展仓库，全部插件均附带强制 SHA-256 校验。',
  homepage: 'https://github.com/HaydenXue/melune-plugins',
  updatedAt: new Date().toISOString().slice(0, 10),
  plugins,
};

const desktopPlugins = DESKTOP_CURATED_IDS
  .map((id) => plugins.find((p) => p.id === id))
  .filter(Boolean);

const desktopRegistry = {
  protocol: 'melune-registry/v1',
  id: 'haydenxue-melune-desktop-plugins',
  name: '弥音 · MELUNE PC 桌面官方扩展源',
  maintainer: 'Hayden Xue (@HaydenXue)',
  description: '面向 MELUNE PC 桌面版（melune-ext/v1）的独立桌面扩展清单：含弥音接力、网易云 / QQ 音乐 / 汽水音乐音源、歌曲下载、音源解灰等跨平台官方插件，全部附带 SHA-256 强制校验。',
  homepage: 'https://github.com/HaydenXue/melune-plugins',
  updatedAt: new Date().toISOString().slice(0, 10),
  plugins: desktopPlugins,
};

const serialized = `${JSON.stringify(registry, null, 2)}\n`;
const serializedDesktop = `${JSON.stringify(desktopRegistry, null, 2)}\n`;

if (checkOnly) {
  const existing = fs.existsSync(REGISTRY_PATH) ? fs.readFileSync(REGISTRY_PATH, 'utf8') : '';
  const parsedExisting = existing ? JSON.parse(existing) : null;
  if (!parsedExisting || JSON.stringify(parsedExisting.plugins) !== JSON.stringify(registry.plugins)) {
    console.error('[REGISTRY MISMATCH] melune-registry.json is out of sync with plugin bundles');
    hasMismatch = true;
  }
  const existingDesktop = fs.existsSync(DESKTOP_REGISTRY_PATH) ? fs.readFileSync(DESKTOP_REGISTRY_PATH, 'utf8') : '';
  const parsedDesktop = existingDesktop ? JSON.parse(existingDesktop) : null;
  if (!parsedDesktop || JSON.stringify(parsedDesktop.plugins) !== JSON.stringify(desktopRegistry.plugins)) {
    console.error('[REGISTRY MISMATCH] melune-desktop-registry.json is out of sync with plugin bundles');
    hasMismatch = true;
  }
  if (hasMismatch) process.exit(1);
  console.log(`Verified ${plugins.length} mobile & ${desktopPlugins.length} desktop melune-ext/v1 plugin(s) cleanly.`);
} else {
  fs.writeFileSync(REGISTRY_PATH, serialized, 'utf8');
  fs.writeFileSync(DESKTOP_REGISTRY_PATH, serializedDesktop, 'utf8');
  console.log(`Built melune-registry.json (${plugins.length}) & melune-desktop-registry.json (${desktopPlugins.length}):`);
  for (const p of plugins) {
    console.log(`  - ${p.id}@${p.version} sha256=${p.sha256.slice(0, 16)}…`);
  }
}
