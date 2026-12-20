/**
 * 渲染层共享的授权状态工具。
 * - 状态真值在主进程，这里只负责拉取与广播；
 * - 查询不到 electronAPI 时（纯浏览器调试）默认视为已授权，不阻塞本地开发。
 */
export const LICENSE_CHANGED = 'license-changed'

export async function fetchLicenseStatus() {
  const api = window.electronAPI
  if (!api || typeof api.licenseStatus !== 'function') {
    return { licensed: true, devMode: true, activated: false, deviceId: '', seats: 0, seatsUsed: 0 }
  }
  try {
    return await api.licenseStatus()
  } catch (e) {
    console.warn('[license] 查询授权状态失败，按未授权处理:', e)
    return { licensed: false, devMode: false, activated: false, deviceId: '', seats: 0, seatsUsed: 0 }
  }
}

export function broadcastLicense(status) {
  try {
    window.dispatchEvent(new CustomEvent(LICENSE_CHANGED, { detail: status }))
  } catch (_e) {
    /* 非浏览器环境忽略 */
  }
}
