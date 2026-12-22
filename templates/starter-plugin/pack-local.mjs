#!/usr/bin/env node
/**
 * 零依赖本地打包脚本：校验 ES2019 兼容性 + 计算 SHA-256 + 输出可直接拖入弥音安装的 `.melune` 离线包
 * 用法：node templates/starter-plugin/pack-local.mjs [插件目录，默认当前目录]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const targetDir = path.resolve(process.argv[2] || process.cwd());
const manifestPath = path.join(targetDir, 'melune-plugin.json');

if (!fs.existsSync(manifestPath)) {
  console.error(`[ERROR] 未找到 melune-plugin.json：${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const entryFile = manifest.entry || 'index.js';
const entryPath = path.join(targetDir, entryFile);

if (!fs.existsSync(entryPath)) {
  console.error(`[ERROR] 未找到入口脚本：${entryPath}`);
  process.exit(1);
}

const rawCode = fs.readFileSync(entryPath, 'utf8').replace(/\r\n/g, '\n');

// 1. 语法与 Android 6-10 低版本 WebView ES2019 严审
try {
  // eslint-disable-next-line no-new-func
  new Function(rawCode);
} catch (err) {
  console.error(`[SYNTAX ERROR] ${entryPath}: ${err && err.message ? err.message : String(err)}`);
  process.exit(1);
}

const stripped = rawCode
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
  .replace(/'(?:\\.|[^'\\])*'/g, "''")
  .replace(/"(?:\\.|[^"\\])*"/g, '""');

const violations = [];
if (/\?\.(?!\d)/.test(stripped)) violations.push('包含 ES2020 可选链 (?.)，请改为 a && a.b');
if (/\?\?/.test(stripped)) violations.push('包含 ES2020 空值合并 (??)，请改为三元或 ||');
if (/\\p\{[^}]+\}/i.test(rawCode)) violations.push('包含 ES2018 Unicode 正则 (\\p{...})');

if (violations.length) {
  console.error(`[ES2019 CHECK FAILED] ${manifest.id || targetDir}:\n - ${violations.join('\n - ')}`);
  process.exit(1);
}

// 2. 计算标准 LF SHA-256 并打包 .melune
const sha256 = crypto.createHash('sha256').update(Buffer.from(rawCode, 'utf8')).digest('hex').toLowerCase();
const cleanManifest = {
  ...manifest,
  protocol: manifest.protocol || 'melune-ext/v1',
  sha256,
};

const bundle = {
  format: 'melune-ext-bundle/v1',
  exportedAt: new Date().toISOString(),
  manifest: cleanManifest,
  code: rawCode,
};

const outName = `${cleanManifest.id}-v${cleanManifest.version}.melune`;
const outPath = path.join(targetDir, outName);
fs.writeFileSync(outPath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');

console.log(`✅ 打包成功：${outPath}`);
console.log(`   SHA-256: ${sha256}`);
console.log('   提示：直接拖入弥音 PC 窗口，或在手机「扩展中心 → 导入本地插件包」即可安装体验。');
