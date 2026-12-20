/**
 * 壁纸资源下载服务 —— 主进程专用（打包后安装包不再内置 4K 视频）。
 *
 * 职责：
 * - 把视频壁纸从远程拉到 userData/wallpapers/，落地后可被 <video> 直接播放；
 * - 断点/重试：失败的下载不留下半截文件（写 .part 再改名）；
 * - 同一资源并发请求时复用同一个 Promise，避免重复下载；
 * - 已下载的文件直接命中，不重复走网络。
 *
 * 远程地址由 videoAssets.js 的 BASE_URL 决定；打包时可用
 * 环境变量 WALLPAPER_ASSET_BASE 覆盖（构建脚本注入）。
 */
import fs from 'fs/promises'
import path from 'path'
import { app, net } from 'electron'
import { BASE_URL, findAssetByFile } from '../utils/videoAssets.js'

const ASSET_BASE = process.env.WALLPAPER_ASSET_BASE || BASE_URL

/** 下载目录：userData/wallpapers */
export function wallpapersDir() {
  return path.join(app.getPath('userData'), 'wallpapers')
}

function assetUrl(asset) {
  const base = ASSET_BASE.endsWith('/') ? ASSET_BASE : ASSET_BASE + '/'
  return base + encodeURIComponent(asset.file)
}

/** 目标文件的最终路径 */
export function localPathFor(asset) {
  return path.join(wallpapersDir(), asset.file)
}

/** 是否已经下载完成（存在且大小与清单一致） */
export async function isDownloaded(asset) {
  try {
    const st = await fs.stat(localPathFor(asset))
    if (!st.isFile() || st.size <= 0) return false
    // 清单里有 size 时校验大小，避免把没下完的 .part 当成成品
    if (asset.size && Math.abs(st.size - asset.size) > 1024) return false
    return true
  } catch (_e) {
    return false
  }
}

// 进行中的下载：key → Promise
const inflight = new Map()

/**
 * 下载一个视频资源，返回落地后的绝对路径。
 * @param {object} asset 清单项
 * @param {(pct:number)=>void} onProgress 进度回调 0~1
 */
export async function downloadAsset(asset, onProgress) {
  if (!asset || !asset.file) throw new Error('invalid asset')

  if (await isDownloaded(asset)) return localPathFor(asset)
  if (inflight.has(asset.file)) return inflight.get(asset.file)

  const task = (async () => {
    await fs.mkdir(wallpapersDir(), { recursive: true })
    const target = localPathFor(asset)
    const tmp = target + '.part'
    const url = assetUrl(asset)

    // 用主进程 net.fetch：绕过渲染层 CORS，且能拿到流式进度
    const res = await net.fetch(url)
    if (!res.ok || !res.body) {
      throw new Error(`下载失败 HTTP ${res.status}`)
    }

    const total = Number(res.headers.get('content-length')) || asset.size || 0
    let received = 0
    const out = await fs.open(tmp, 'w')
    try {
      for await (const chunk of res.body) {
        const buf = Buffer.from(chunk)
        await out.write(buf)
        received += buf.length
        if (onProgress) {
          onProgress(total ? Math.min(1, received / total) : 0)
        }
      }
    } finally {
      await out.close()
    }

    // 校验大小：不符则删掉半成品，避免装了个坏视频
    if (total && Math.abs(received - total) > 1024) {
      await fs.unlink(tmp).catch(() => {})
      throw new Error('下载内容不完整')
    }

    await fs.rename(tmp, target)
    return target
  })().finally(() => {
    inflight.delete(asset.file)
  })

  inflight.set(asset.file, task)
  return task
}

/**
 * 解析 bgList 里的视频条目：
 * - 开发态（未打包）：public/video/ 里有原始视频，直接给本地绝对路径，无需下载
 * - 已下载 → 返回绝对路径
 * - 未下载 → 返回 { needDownload: true, asset }
 */
export async function resolveVideoAsset(fileName) {
  const asset = findAssetByFile(fileName)
  if (!asset) return null

  // 开发态：本地就有原始视频，直接用
  if (!app.isPackaged) {
    const devPath = path.join(app.getAppPath(), 'public', 'video', asset.file)
    try {
      const st = await fs.stat(devPath)
      if (st.isFile() && st.size > 0) {
        return { path: devPath, needDownload: false, asset, localDevPath: devPath }
      }
    } catch (_e) {
      // 找不到就退回下载流程
    }
  }

  if (await isDownloaded(asset)) {
    return { path: localPathFor(asset), needDownload: false, asset }
  }
  return { path: null, needDownload: true, asset }
}

/** 列出所有资源的下载状态，供设置页展示 */
export async function assetStatusList(assets) {
  const out = []
  for (const a of assets) {
    const ok = await isDownloaded(a)
    out.push({
      id: a.id,
      name: a.name,
      file: a.file,
      size: a.size,
      url: assetUrl(a),
      downloaded: ok,
      path: ok ? localPathFor(a) : null
    })
  }
  return out
}

/** 删除已下载的视频（设置页「清理壁纸缓存」） */
export async function clearDownloaded(assets) {
  let removed = 0
  let freed = 0
  for (const a of assets) {
    const p = localPathFor(a)
    try {
      const st = await fs.stat(p)
      await fs.unlink(p)
      removed++
      freed += st.size
    } catch (_e) {
      /* 不存在或占用，忽略 */
    }
  }
  return { removed, freed }
}
