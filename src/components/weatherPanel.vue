<template>
  <div ref="panel" class="weather-panel" :class="skyClass" :style="posStyle" @click.stop>
    <!-- 夜色场景：月亮 + 层叠山丘，视觉参照 CodePen _Sabine/QzzBve -->
    <div class="wp-scene" aria-hidden="true">
      <div class="wp-moon">
        <span class="wp-crater wp-crater-1"></span>
        <span class="wp-crater wp-crater-2"></span>
      </div>
      <i v-for="(s, i) in stars" :key="'s' + i" class="wp-star" :style="s"></i>
      <div class="wp-hill wp-hill-back-1"></div>
      <div class="wp-hill wp-hill-back-2"></div>
      <div class="wp-hill wp-hill-front-1"></div>
      <div class="wp-hill wp-hill-front-2"></div>
      <div class="wp-hill wp-hill-front-3"></div>
      <i
        v-for="(p, i) in particles"
        :key="'p' + i"
        class="wp-particle"
        :class="'wp-particle-' + particleKind"
        :style="p"
      ></i>
    </div>

    <div class="wp-close" :title="$t('home.weatherPanel.close')" @click="$emit('close')">
      <i class="el-icon-close"></i>
    </div>

    <div class="wp-content">
      <div class="wp-city">
        <span class="wp-symbol">{{ symbol }}</span>
        {{ weather.city }} · {{ weatherText }}
      </div>

      <div class="wp-main">
        <div class="wp-temp">{{ Math.round(weather.temperature) }}<span>°</span></div>
        <div v-if="weather.max !== null || weather.min !== null" class="wp-range">
          {{ weather.max !== null ? Math.round(weather.max) : '--' }}° /
          {{ weather.min !== null ? Math.round(weather.min) : '--' }}°
        </div>
        <div class="wp-metrics">
          <span class="wp-metric">
            <i class="wp-metric-icon">≈</i>
            {{ weather.wind === null ? '--' : Math.round(weather.wind) }}
            <small>{{ $t('home.weather.windUnit') }}</small>
          </span>
          <span class="wp-metric">
            <i class="wp-metric-icon">◈</i>
            {{ weather.humidity === null ? '--' : Math.round(weather.humidity) }}%
          </span>
        </div>
      </div>

      <table v-if="forecastDays.length" class="wp-forecast">
        <tbody>
          <tr v-for="day in forecastDays" :key="day.date">
            <td class="wp-day">{{ day.label }}</td>
            <td class="wp-day-symbol">{{ day.symbol }}</td>
            <td class="wp-day-temp">
              {{ day.max === null ? '--' : Math.round(day.max) }}° |
              {{ day.min === null ? '--' : Math.round(day.min) }}°
            </td>
          </tr>
        </tbody>
      </table>

      <div class="wp-foot">
        <div class="wp-proverb">{{ proverb }}</div>
        <div class="wp-source">Open-Meteo · CC BY 4.0</div>
      </div>
    </div>
  </div>
</template>

<script>
import { getLocale } from '@/utils/i18n.js'

const RAIN_KEYS = ['rain', 'drizzle', 'showers', 'freezingRain', 'freezingDrizzle', 'thunderstorm', 'hail']
const SNOW_KEYS = ['snow', 'snowShowers']
const SPARK_KEYS = ['clear', 'partlyCloudy']

// 稳定伪随机：同一位置每次展开的粒子分布一致，避免闪烁
function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

export default {
  name: 'WeatherPanel',
  props: {
    weather: { type: Object, required: true },
    weatherText: { type: String, default: '' },
    // 锚点：顶栏天气图标的位置矩形，面板据此贴到图标正下方
    anchorRect: { type: Object, default: null }
  },
  data() {
    const particles = []
    for (let i = 0; i < 26; i++) {
      particles.push({
        left: (4 + hash01(i * 3 + 1) * 92).toFixed(2) + '%',
        animationDelay: (-hash01(i * 5 + 2) * 2.4).toFixed(2) + 's',
        animationDuration: (0.85 + hash01(i * 7 + 3) * 1.5).toFixed(2) + 's',
        opacity: (0.35 + hash01(i * 11 + 4) * 0.5).toFixed(2)
      })
    }
    const stars = []
    for (let i = 0; i < 18; i++) {
      stars.push({
        left: (5 + hash01(i * 13 + 5) * 90).toFixed(2) + '%',
        top: (5 + hash01(i * 17 + 6) * 48).toFixed(2) + '%',
        opacity: (0.2 + hash01(i * 19 + 7) * 0.5).toFixed(2),
        animationDelay: (-hash01(i * 23 + 8) * 4).toFixed(2) + 's'
      })
    }
    return { particles, stars, posStyle: {} }
  },
  watch: {
    anchorRect() { this.updatePosition() }
  },
  mounted() {
    this.updatePosition()
    window.addEventListener('resize', this.updatePosition)
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.updatePosition)
  },
  methods: {
    /**
     * 贴到天气图标正下方居中。
     * 面板尺寸固定（364×344），左右 / 上下都夹在视口内，
     * 拿不到锚点矩形时回退到原来的右上角位置。
     */
    updatePosition() {
      const W = 364
      const H = 344
      const M = 12
      const GAP = 12
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 790
      const a = this.anchorRect
      if (!a || (!a.width && !a.height)) {
        this.posStyle = { top: '38px', right: '14px' }
        return
      }
      let left = a.left + a.width / 2 - W / 2
      left = Math.min(Math.max(left, M), Math.max(M, vw - W - M))
      let top = a.top + a.height + GAP
      if (top + H > vh - M) top = Math.max(M, vh - H - M)
      this.posStyle = { left: Math.round(left) + 'px', top: Math.round(top) + 'px' }
    }
  },
  computed: {
    key() {
      return this.weather.codeKey || 'unknown'
    },
    skyClass() {
      if (RAIN_KEYS.indexOf(this.key) >= 0) return 'wp-rainy'
      if (SNOW_KEYS.indexOf(this.key) >= 0) return 'wp-snowy'
      if (SPARK_KEYS.indexOf(this.key) >= 0) return 'wp-clear'
      return 'wp-cloudy'
    },
    particleKind() {
      if (SNOW_KEYS.indexOf(this.key) >= 0) return 'snow'
      if (RAIN_KEYS.indexOf(this.key) >= 0) return 'rain'
      if (SPARK_KEYS.indexOf(this.key) >= 0) return 'spark'
      return 'none'
    },
    symbol() {
      if (SNOW_KEYS.indexOf(this.key) >= 0) return '❄'
      if (this.key === 'thunderstorm' || this.key === 'hail') return '⚡'
      if (RAIN_KEYS.indexOf(this.key) >= 0) return '☂'
      if (this.key === 'fog' || this.key === 'overcast') return '☁'
      if (SPARK_KEYS.indexOf(this.key) >= 0) return '☀'
      return '◌'
    },
    proverb() {
      let kind = 'cloudy'
      if (SNOW_KEYS.indexOf(this.key) >= 0) kind = 'snow'
      else if (RAIN_KEYS.indexOf(this.key) >= 0) kind = 'rain'
      else if (SPARK_KEYS.indexOf(this.key) >= 0) kind = 'clear'
      return this.$t('home.weatherPanel.proverb.' + kind)
    },
    forecastDays() {
      const list = Array.isArray(this.weather.forecast) ? this.weather.forecast.slice(0, 3) : []
      const locale = getLocale() === 'en-US' ? 'en-US' : 'zh-CN'
      return list.map(d => {
        let label = '--'
        if (d.date) {
          const date = new Date(d.date + 'T12:00:00')
          if (!Number.isNaN(date.getTime())) {
            label = date.toLocaleDateString(locale, { weekday: 'short' })
          }
        }
        let symbol = '◌'
        if (SNOW_KEYS.indexOf(d.codeKey) >= 0) symbol = '❄'
        else if (d.codeKey === 'thunderstorm' || d.codeKey === 'hail') symbol = '⚡'
        else if (RAIN_KEYS.indexOf(d.codeKey) >= 0) symbol = '☂'
        else if (d.codeKey === 'fog' || d.codeKey === 'overcast' || d.codeKey === 'partlyCloudy') symbol = '☁'
        else if (SPARK_KEYS.indexOf(d.codeKey) >= 0) symbol = '☀'
        return { ...d, label, symbol }
      })
    }
  }
}
</script>

<style lang="less" scoped>
.weather-panel {
  position: fixed;
  z-index: 2026;
  width: 364px;
  height: 344px;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 14px 42px rgba(0, 0, 0, 0.46), 0 1px 0 rgba(255, 255, 255, 0.08) inset;
  color: #e9e2ee;
  font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
  font-weight: 300;
  user-select: none;
  background: linear-gradient(to top, #40334f, #2f273c 55%, #272232 78%, #201c29);
  animation: wp-appear 0.22s ease-out;
  &.wp-rainy { background: linear-gradient(to top, #393047, #262333 55%, #201d2b 78%, #191722); }
  &.wp-snowy { background: linear-gradient(to top, #4a4a63, #35374e 55%, #2c3043 78%, #252a3b); }
  &.wp-clear { background: linear-gradient(to top, #46344f, #34283e 55%, #2b2233 78%, #231d2b); }
}
@keyframes wp-appear {
  from { opacity: 0; transform: translateY(-8px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.wp-scene,
.wp-content { position: absolute; inset: 0; }
.wp-scene { overflow: hidden; pointer-events: none; }

.wp-moon {
  position: absolute;
  top: 16px;
  left: 22px;
  width: 58px;
  height: 58px;
  border-radius: 50%;
  background: linear-gradient(to left top, #c6c4d9, #9894ab 42%, #6b657c 72%, #4b4359);
  box-shadow: 0 0 42px rgba(190, 185, 220, 0.24);
  animation: wp-rise 0.8s ease-out;
  .wp-snowy & { filter: brightness(1.12); }
  .wp-rainy &, .wp-cloudy & { opacity: 0.68; }
}
.wp-crater {
  position: absolute;
  border-radius: 50%;
  background: rgba(60, 52, 68, 0.14);
  &.wp-crater-1 { width: 16px; height: 16px; top: 9px; left: 8px; border: 2px solid rgba(60, 52, 68, 0.08); background: none; }
  &.wp-crater-2 { width: 13px; height: 13px; top: 32px; left: 27px; }
}
.wp-star {
  position: absolute;
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: #d9d4ef;
  box-shadow: 0 0 5px rgba(217, 212, 239, 0.8);
  animation: wp-twinkle 3.6s ease-in-out infinite;
  .wp-rainy &, .wp-cloudy & { opacity: 0.25 !important; }
}

.wp-hill {
  position: absolute;
  border-radius: 50%;
  box-shadow: -6px 0 14px rgba(0, 0, 0, 0.2);
}
.wp-hill-back-1 { width: 340px; height: 230px; top: 176px; left: -74px; background: #4d3a5c; }
.wp-hill-back-2 { width: 300px; height: 205px; top: 148px; left: 176px; background: #513b60; }
.wp-hill-front-1 { width: 290px; height: 175px; top: 236px; left: -104px; background: #3a2b47; }
.wp-hill-front-2 { width: 330px; height: 190px; top: 214px; left: 138px; background: #332741; }
.wp-hill-front-3 { width: 250px; height: 150px; top: 268px; left: 52px; background: #2a2036; }
.wp-snowy & .wp-hill { background: #3f4259; }

.wp-particle { position: absolute; top: -18px; pointer-events: none; animation-name: wp-fall; animation-timing-function: linear; animation-iteration-count: infinite; }
.wp-particle-rain { width: 1px; height: 14px; background: linear-gradient(to bottom, rgba(190, 200, 235, 0), rgba(178, 194, 231, 0.85)); }
.wp-particle-snow { width: 4px; height: 4px; border-radius: 50%; background: #e7edff; box-shadow: 0 0 6px rgba(220, 232, 255, 0.7); animation-name: wp-fall-snow; }
.wp-particle-spark { width: 3px; height: 3px; border-radius: 50%; background: #f4eac0; box-shadow: 0 0 9px 2px rgba(244, 234, 192, 0.5); animation-name: wp-fall-snow; }
.wp-particle-none { display: none; }
@keyframes wp-fall {
  0% { transform: translateY(-24px); }
  100% { transform: translateY(380px); }
}
@keyframes wp-fall-snow {
  0% { transform: translateY(-20px) translateX(0); }
  100% { transform: translateY(370px) translateX(18px); }
}
@keyframes wp-twinkle {
  0%, 100% { transform: scale(0.7); }
  50% { transform: scale(1.5); }
}
@keyframes wp-rise {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}

.wp-close {
  position: absolute;
  top: 10px;
  right: 12px;
  z-index: 5;
  width: 22px;
  height: 22px;
  line-height: 22px;
  text-align: center;
  border-radius: 50%;
  color: rgba(235, 229, 242, 0.65);
  cursor: pointer;
  transition: background 0.18s, color 0.18s;
  &:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
}

.wp-content { z-index: 3; padding: 22px 20px 0; }
.wp-city {
  margin-left: 68px; // 左上角留给月亮，避免文字被球体压住
  font-size: 12px;
  letter-spacing: 0.04em;
  color: rgba(233, 226, 238, 0.78);
  .wp-symbol { font-size: 14px; margin-right: 5px; color: #f1dcaa; }
}
.wp-main { display: flex; align-items: flex-start; gap: 12px; margin-top: 26px; }
.wp-temp {
  font-size: 52px;
  line-height: 76px;
  letter-spacing: -0.04em;
  color: #f4eef6;
  text-shadow: 0 2px 12px rgba(0, 0, 0, 0.24);
  span { font-size: 34px; vertical-align: top; line-height: 62px; }
}
.wp-range { margin-top: 22px; font-size: 12px; color: rgba(233, 226, 238, 0.7); }
.wp-metrics { margin-top: 21px; font-size: 12px; color: #d8cbe0; line-height: 18px; }
.wp-metric { display: block; white-space: nowrap; small { font-size: 10px; opacity: 0.72; } }
.wp-metric-icon { display: inline-block; width: 16px; color: #a99ab8; font-style: normal; }

.wp-forecast {
  position: absolute;
  top: 106px;
  right: 20px;
  border-collapse: collapse;
  font-size: 12px;
  text-align: right;
  td { padding: 3px 0 3px 10px; white-space: nowrap; }
  .wp-day { color: rgba(233, 226, 238, 0.72); }
  .wp-day-symbol { width: 20px; color: #f1dcaa; text-align: center; }
  .wp-day-temp { color: #e9e2ee; font-weight: 400; }
}
.wp-foot { position: absolute; left: 20px; right: 20px; bottom: 14px; }
.wp-proverb {
  font-size: 12px;
  line-height: 17px;
  color: rgba(233, 226, 238, 0.74);
  font-style: italic;
}
.wp-source {
  margin-top: 6px;
  font-size: 9px;
  letter-spacing: 0.06em;
  color: rgba(233, 226, 238, 0.36);
}

@media (prefers-reduced-motion: reduce) {
  .weather-panel, .wp-moon, .wp-star, .wp-particle { animation: none !important; }
}
</style>
