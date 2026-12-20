/**
 * 视频壁纸资源清单 —— 安装包瘦身用。
 *
 * 背景：11 段 4K 视频壁纸合计约 140MB，占安装包 85% 以上。
 * 打包进安装包会让首次下载极慢、商店审核也不好看。
 * 方案：安装包只带本清单（几 KB），视频本体在用户首次选中该壁纸时
 * 从远程下载到 userData/wallpapers/，之后一直走本地文件。
 *
 * 清单结构：
 *   id     壁纸标识（与 sysConfig.bgList 中的 key 对应）
 *   name   显示名
 *   file   落地文件名（下载到 userData/wallpapers/ 下）
 *   url    远程下载地址（BASE_URL + file）
 *   size   字节数（仅用于展示/预估）
 *   thumb  缩略图（仍随安装包分发，很小）
 *
 * BASE_URL 可在打包时通过环境变量 WALLPAPER_ASSET_BASE 覆盖，
 * 便于把资源托管到 CDN 或自己的对象存储。
 */
export const BASE_URL = 'https://assets.wallwhisper.app/wallpapers/v1/'

export const VIDEO_ASSETS = [
  {
    id: 'beru',
    name: 'Beru-Solo-Levelling',
    file: 'Beru-Solo-Levelling.mp4',
    size: 7333060
  },
  {
    id: 'breeze',
    name: 'Breeze Tree',
    file: 'Breeze Tree.mp4',
    size: 4525246
  },
  {
    id: 'butterfly',
    name: 'Butterfly',
    file: 'Butterfly.mp4',
    size: 28885219
  },
  {
    id: 'crosswalk',
    name: 'Crosswalk Rain',
    file: 'Crosswalk Rain.mp4',
    size: 11962184
  },
  {
    id: 'devil',
    name: 'Devil-May-Cry-V-Wings',
    file: 'Devil-May-Cry-V-Wings.mp4',
    size: 4343972
  },
  {
    id: 'dino',
    name: 'DINO - Ruined City_Animated',
    file: 'DINO - Ruined City_Animated.mp4',
    size: 10376159
  },
  {
    id: 'fantasy',
    name: 'Fantasy Nature',
    file: 'Fantasy Nature.mp4',
    size: 5960521
  },
  {
    id: 'stars',
    name: 'Landscape-Rising-Stars-4K',
    file: 'Landscape-Rising-Stars-4K.mp4',
    size: 4273792
  },
  {
    id: 'cherry',
    name: 'Lone Cherry Blossom',
    file: 'Lone Cherry Blossom.mp4',
    size: 5226388
  },
  {
    id: 'petals',
    name: 'Petals On Road',
    file: 'Petals On Road.mp4',
    size: 5618087
  },
  {
    id: 'portal',
    name: 'Portal-Tree-4K',
    file: 'Portal-Tree-4K.mp4',
    size: 7368577
  }
]

/** 按文件名（bgList 里的 path 尾段）查清单项 */
export function findAssetByFile(fileName) {
  if (!fileName) return null
  const norm = String(fileName).replace(/\\/g, '/').split('/').pop()
  return VIDEO_ASSETS.find(a => a.file === norm) || null
}
