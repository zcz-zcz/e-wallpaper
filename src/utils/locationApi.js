/**
 * 网络（IP）定位纯逻辑：免费接口 URL、响应解析与结果规范化。
 *
 * 请求由主进程用 net.fetch 发起（绕开 file:// 页面的 CORS），此文件只放纯函数，
 * 便于用 node 自检。IP 定位是「网络粗定位」：拿到的是运营商出口的经纬度，
 * 不是设备 GPS，精度到城市级；用于天气查询足够，界面文案也如实标注。
 */

// 定位缓存 6 小时：出口 IP 很少变化，避免每次顶栏刷新都请求第三方
export const LOCATION_CACHE_MS = 6 * 60 * 60 * 1000
// 单个接口的超时；两个接口串行回退，总耗时上限约两倍
export const LOCATION_TIMEOUT_MS = 10000

// 首选：国内运营商 IP 城市库，能落到「市」级（如无锡 320200），比国际库的省会粗定位准得多。
// 返回 GBK 编码 JSON，且只给城市名不给经纬度，由主进程再用城市名换坐标。
export const PCONLINE_URL = 'https://whois.pconline.com.cn/ipJson.jsp?json=true'
// 次选：返回中文城市名 + 经纬度，免费额度 45 次/分钟（http 可用，主进程无混合内容限制）
export const IP_API_URL =
  'http://ip-api.com/json/?lang=zh-CN&fields=status,message,country,regionName,city,lat,lon,query'
// 末选：HTTPS，接口本身无需 key
export const IPWHOIS_URL = 'https://ipwho.is/'

function validLat(lat) {
  return typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90
}

function validLon(lon) {
  return typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180
}

/** 统一输出结构；经纬度非法时返回 null，绝不把 NaN 写进 URL。 */
export function makeLocation(lat, lon, city, country, provider) {
  const la = Number(lat)
  const lo = Number(lon)
  if (!validLat(la) || !validLon(lo)) return null
  return {
    lat: la,
    lon: lo,
    city: String(city || '').trim(),
    country: String(country || '').trim(),
    provider: String(provider || '').trim(),
    fetchedAt: Date.now()
  }
}

/**
 * PConline：GBK JSON，形如 { city:'无锡市', cityCode:'320200', pro:'江苏省', err:'' }。
 * 该接口不返回经纬度，标记 needsGeo 让主进程拿城市名去换坐标。
 */
export function parsePconline(json) {
  if (!json || (json.err && json.err !== '0')) return null
  const city = String(json.city || '').trim()
  if (!city) return null
  return {
    city,
    region: String(json.pro || '').trim(),
    cityCode: String(json.cityCode || '').trim(),
    country: '中国',
    lat: null,
    lon: null,
    provider: 'pconline',
    needsGeo: true,
    fetchedAt: Date.now()
  }
}

/** 城市名转 geocoding 查询词：Open-Meteo 对「无锡」有结果，对「无锡市」反而没有。 */
export function stripCitySuffix(city) {
  return String(city || '').trim().replace(/[市省区]$/, '')
}

/** ip-api.com：status=success + lat/lon；city 已是中文。 */
export function parseIpApi(json) {
  if (!json || json.status !== 'success') return null
  return makeLocation(json.lat, json.lon, json.city, json.country, 'ip-api')
}

/** ipwho.is：success=true + latitude/longitude；country/city 可能已是中文。 */
export function parseIpWhois(json) {
  if (!json || json.success !== true) return null
  return makeLocation(json.latitude, json.longitude, json.city, json.country, 'ipwho.is')
}

/** 依次尝试的定位源：顺序即优先级。 */
export const LOCATION_PROVIDERS = [
  { id: 'pconline', url: PCONLINE_URL, encoding: 'gbk', parse: parsePconline },
  { id: 'ip-api', url: IP_API_URL, parse: parseIpApi },
  { id: 'ipwho.is', url: IPWHOIS_URL, parse: parseIpWhois }
]
