/**
 * 天气 API 纯逻辑（Open-Meteo，免 API key）：URL 构造、响应规范化、WMO 天气码映射。
 *
 * 网络请求由主进程用 net.fetch 执行（绕开 file:// 页面直连外部 API 的 CORS 限制），
 * 这个文件只放纯函数，便于用 node 直接自检。
 * 数据来自 Open-Meteo，许可 CC BY 4.0 —— 界面与README 都保留署名。
 */

export const WEATHER_FORECAST_API = 'https://api.open-meteo.com/v1/forecast'
export const WEATHER_GEOCODE_API = 'https://geocoding-api.open-meteo.com/v1/search'

// 天气数据由模式每 15 分钟更新一次，10 分钟内复用缓存即可
export const WEATHER_CACHE_MS = 10 * 60 * 1000
// 城市 → 经纬度几乎不变，缓存一天
export const WEATHER_GEO_CACHE_MS = 24 * 60 * 60 * 1000

// 请求字段：当前天气 + 今日最高/最低温 + 未来几天的天气码与温度区间（展开面板用）
const CURRENT_FIELDS = [
  'temperature_2m',
  'relative_humidity_2m',
  'apparent_temperature',
  'precipitation',
  'weather_code',
  'wind_speed_10m'
].join(',')
const DAILY_FIELDS = 'weather_code,temperature_2m_max,temperature_2m_min'
// 今天 + 未来 3 天，展开面板最多展示 3 行预报
const FORECAST_DAYS = 4

/**
 * 城市名 → 经纬度查询（支持中文 / 英文，实测国内可直连）。
 * language=zh 让返回结果里的 name / country 是中文。
 */
export function buildGeocodeUrl(city) {
  const u = new URL(WEATHER_GEOCODE_API)
  u.searchParams.set('name', String(city || '').trim())
  u.searchParams.set('count', '1')
  u.searchParams.set('language', 'zh')
  u.searchParams.set('format', 'json')
  return u.toString()
}

/** 经纬度 → 当前天气 + 今日/未来温度区间；timezone=auto 适配任意城市。 */
export function buildForecastUrl(lat, lon) {
  const u = new URL(WEATHER_FORECAST_API)
  u.searchParams.set('latitude', String(lat))
  u.searchParams.set('longitude', String(lon))
  u.searchParams.set('current', CURRENT_FIELDS)
  u.searchParams.set('daily', DAILY_FIELDS)
  u.searchParams.set('timezone', 'auto')
  u.searchParams.set('forecast_days', String(FORECAST_DAYS))
  return u.toString()
}

/**
 * 常用城市兜底表：geocoding 请求失败（离线 / 网络抖动）时仍能取到天气。
 * 用户输入的其它城市名仍走 Open-Meteo geocoding。
 */
export const FALLBACK_CITIES = {
  '北京': [39.9042, 116.4074],
  '上海': [31.2304, 121.4737],
  '广州': [23.1291, 113.2644],
  '深圳': [22.5431, 114.0579],
  '杭州': [30.2741, 120.1551],
  '成都': [30.5728, 104.0668],
  '南京': [32.0603, 118.7969],
  '武汉': [30.5928, 114.3055],
  '西安': [34.3416, 108.9398],
  '重庆': [29.5630, 106.5516],
  '天津': [39.3434, 117.3616],
  '苏州': [31.2989, 120.5853],
  '无锡': [31.56887, 120.28857],
  '常州': [31.8107, 119.9734],
  '长沙': [28.2282, 112.9388],
  '青岛': [36.0671, 120.3826],
  '厦门': [24.4798, 118.0894]
}

/** 从 geocoding 响应里取第一个结果；没有结果返回 null。 */
export function pickGeo(json) {
  const list = json && Array.isArray(json.results) ? json.results : []
  if (!list.length) return null
  const r = list[0]
  const lat = Number(r.latitude)
  const lon = Number(r.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return {
    name: String(r.name || '').trim(),
    lat,
    lon,
    country: String(r.country || '').trim()
  }
}

/** WMO weather_code → 语言包 key 后缀（前缀 home.weather. 由渲染层拼）。 */
export function weatherCodeKey(code) {
  const c = Number(code)
  if (c === 0) return 'clear'
  if (c === 1 || c === 2) return 'partlyCloudy'
  if (c === 3) return 'overcast'
  if (c === 45 || c === 48) return 'fog'
  if (c === 51 || c === 53 || c === 55) return 'drizzle'
  if (c === 56 || c === 57) return 'freezingDrizzle'
  if (c === 61 || c === 63 || c === 65) return 'rain'
  if (c === 66 || c === 67) return 'freezingRain'
  if (c === 71 || c === 73 || c === 75 || c === 77) return 'snow'
  if (c === 80 || c === 81 || c === 82) return 'showers'
  if (c === 85 || c === 86) return 'snowShowers'
  if (c === 95) return 'thunderstorm'
  if (c === 96 || c === 99) return 'hail'
  return 'unknown'
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** 把 Open-Meteo forecast 响应压成顶栏需要的字段；失败返回 null。 */
export function normalizeWeather(json, city, geo) {
  const cur = json && json.current
  const daily = json && json.daily
  if (!cur || typeof cur !== 'object') return null
  const temp = num(cur.temperature_2m)
  if (temp === null) return null
  const code = num(cur.weather_code)
  // 展开面板的未来三天预报；缺字段时返回空数组，界面自动隐藏表格
  const forecast = []
  if (daily && Array.isArray(daily.time)) {
    for (let i = 1; i < Math.min(daily.time.length, FORECAST_DAYS); i++) {
      const dayCode = num(daily.weather_code && daily.weather_code[i])
      forecast.push({
        date: String(daily.time[i] || ''),
        code: dayCode,
        codeKey: weatherCodeKey(dayCode),
        max: daily.temperature_2m_max ? num(daily.temperature_2m_max[i]) : null,
        min: daily.temperature_2m_min ? num(daily.temperature_2m_min[i]) : null
      })
    }
  }
  return {
    city: String((geo && geo.name) || city || '').trim(),
    country: String((geo && geo.country) || '').trim(),
    time: String(cur.time || ''),
    temperature: temp,
    apparent: num(cur.apparent_temperature),
    humidity: num(cur.relative_humidity_2m),
    wind: num(cur.wind_speed_10m),
    precipitation: num(cur.precipitation),
    code,
    codeKey: weatherCodeKey(code),
    max: daily && Array.isArray(daily.temperature_2m_max) ? num(daily.temperature_2m_max[0]) : null,
    min: daily && Array.isArray(daily.temperature_2m_min) ? num(daily.temperature_2m_min[0]) : null,
    forecast,
    updatedAt: Date.now()
  }
}
