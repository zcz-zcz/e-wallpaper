// 本地绝对路径 -> localmedia:// 同源 URL 的公共工具。
// 注意：必须逐段编码并保留「/」层级。若把整条路径 encodeURIComponent 压成一个 path 段，
// 页面/模型里以相对路径引用的子资源（纹理、脚本等）经 new URL(relative, base) 解析时会丢目录。
export function toLocalMediaUrl(absPath) {
  const normalized = (absPath || '').replace(/\\/g, '/')
  const segs = normalized.split('/').map((s) => encodeURIComponent(s))
  let p = segs.join('/')
  if (!p.startsWith('/')) p = '/' + p // Windows 盘符路径 E:/... 需要补前导斜杠
  return 'localmedia://localhost' + p
}

// 判断是否为本机绝对路径（Windows 盘符或 Unix 绝对路径）
export function isAbsoluteLocalPath(p) {
  if (!p) return false
  const normalized = p.replace(/\\/g, '/')
  return /^[a-zA-Z]:\//.test(normalized) || normalized.startsWith('/')
}

// 任意路径 -> 可直接被渲染进程加载的 URL：
// 绝对路径走 localmedia://（同源协议），相对路径与 http(s) 网址原样返回。
export function toLoadableUrl(p) {
  if (!p) return ''
  if (isAbsoluteLocalPath(p)) return toLocalMediaUrl(p)
  return p
}

// 取文件名（含扩展名）
export function baseName(p) {
  if (!p) return ''
  const parts = String(p).replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || ''
}
