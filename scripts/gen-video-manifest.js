// 生成 public/video-assets.json —— 视频壁纸资源清单
// 安装包不再内置 4K 视频（省 140MB），视频本体发布到 CDN 后按需下载。
// 本清单同时供发布/排查使用：线上 CDN 目录下的文件应与 assets[].file 一一对应。
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'videoAssets.js'), 'utf8');

const baseMatch = src.match(/export const BASE_URL\s*=\s*'([^']+)'/);
if (!baseMatch) throw new Error('BASE_URL not found in videoAssets.js');
const baseUrl = baseMatch[1];

const start = src.indexOf('export const VIDEO_ASSETS = [');
const openBracket = src.indexOf('[', start);
const closeBracket = src.indexOf('\n]', openBracket);
const block = src.slice(openBracket, closeBracket);

const assetRe = /\{\s*id:\s*'([^']+)'\s*,\s*name:\s*'([^']+)'\s*,\s*file:\s*'([^']+)'\s*,\s*size:\s*(\d+)\s*\}/g;
const assets = [];
let m;
while ((m = assetRe.exec(block))) {
  assets.push({ id: m[1], name: m[2], file: m[3], size: Number(m[4]) });
}
if (!assets.length) throw new Error('no assets parsed');

// size 以本地实际文件为准：清单里的 size 用于下载后校验完整性，
// 写错会导致「下载内容不完整」而始终无法落地。
const videoDir = path.join(__dirname, '..', 'public', 'video');
for (const a of assets) {
  const p = path.join(videoDir, a.file);
  if (fs.existsSync(p)) {
    const real = fs.statSync(p).size;
    if (real !== a.size) {
      console.log(`  size 校正: ${a.file} ${a.size} -> ${real}`);
      a.size = real;
    }
  } else {
    console.log(`  警告: 找不到 ${a.file}（发布前需把视频上传到 CDN）`);
  }
}

const out = {
  baseUrl,
  generatedAt: new Date().toISOString(),
  assets: assets.map(a => ({ ...a, url: baseUrl + encodeURIComponent(a.file) }))
};

const target = path.join(__dirname, '..', 'public', 'video-assets.json');
fs.writeFileSync(target, JSON.stringify(out, null, 2) + '\n');
console.log('written', target, out.assets.length, 'assets, total',
  (assets.reduce((n, a) => n + a.size, 0) / 1024 / 1024).toFixed(1) + 'MB');
