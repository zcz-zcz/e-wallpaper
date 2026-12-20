<template>
  <div class="calendar-panel" :class="'cal-' + season" @click.stop>
    <div class="cal-close" :title="$t('home.calendar.close')" @click="$emit('close')">
      <i class="el-icon-close"></i>
    </div>

    <!-- 季节装饰：雪花 / 花朵 / 太阳 / 落叶，随当前查看月份切换（视觉参照 CodePen keukenrolletje/mRjvXY） -->
    <div class="cal-season" aria-hidden="true">
      <svg viewBox="0 0 350 82" preserveAspectRatio="xMidYMid meet">
        <g v-if="season === 'winter'" class="cal-season-winter">
          <path class="cal-season-stem" d="M10,40 C40,20 70,64 100,40 C130,16 165,66 200,40 C235,14 270,66 340,40"></path>
          <g transform="translate(20,10)">
            <circle cx="10" cy="10" r="7" fill="#FFFFFF" stroke="none"></circle>
            <path d="M10,0 L10,20 M1,5 L19,15 M1,15 L19,5" stroke="#8dcfff" stroke-width="1.4" fill="none" stroke-linecap="round"></path>
          </g>
        </g>
        <g v-else-if="season === 'spring'" class="cal-season-spring">
          <path class="cal-season-stem" d="M10,40 C40,20 70,64 100,40 C130,16 165,66 200,40 C235,14 270,66 340,40"></path>
          <g transform="translate(10,6)">
            <path d="M14,22 C14,34 12,44 10,56" stroke="#2F590B" stroke-width="1.4" fill="none"></path>
            <circle cx="15" cy="11" r="5" fill="#ECF158" stroke="#979797" stroke-width="0.6"></circle>
            <ellipse cx="15" cy="3" rx="6" ry="4.5" fill="#E9B0B0" stroke="#979797" stroke-width="0.6"></ellipse>
            <ellipse cx="24" cy="10" rx="6" ry="4.5" fill="#C47474" stroke="#979797" stroke-width="0.6"></ellipse>
            <ellipse cx="21" cy="20" rx="6" ry="4.5" fill="#C57070" stroke="#979797" stroke-width="0.6"></ellipse>
            <ellipse cx="9" cy="20" rx="6" ry="4.5" fill="#E78282" stroke="#979797" stroke-width="0.6"></ellipse>
            <ellipse cx="6" cy="10" rx="6" ry="4.5" fill="#D07A7A" stroke="#979797" stroke-width="0.6"></ellipse>
          </g>
        </g>
        <g v-else-if="season === 'summer'" class="cal-season-summer">
          <path class="cal-season-stem" d="M10,40 C40,20 70,64 100,40 C130,16 165,66 200,40 C235,14 270,66 340,40"></path>
          <g transform="translate(8,4)">
            <circle cx="30" cy="32" r="15" fill="#ffc500"></circle>
            <path
              v-for="i in 8"
              :key="'ray' + i"
              d="M30,8 L30,1"
              stroke="#ffc500"
              stroke-width="1.6"
              stroke-linecap="round"
              fill="none"
              :transform="'rotate(' + (i - 1) * 45 + ' 30 32)'"
            ></path>
          </g>
        </g>
        <g v-else class="cal-season-fall">
          <path class="cal-season-stem" d="M10,40 C40,20 70,64 100,40 C130,16 165,66 200,40 C235,14 270,66 340,40"></path>
          <g transform="translate(12,6)">
            <path d="M10,32 C12,8 20,15 39,10 C43,9 47,1 51,5 C55,9 51,16 50,21 C45,38 24,60 11,37 L10,32 Z" fill="#d47d02" stroke="#804400" stroke-width="1"></path>
            <path d="M-1,42 C21,32 41,25 53,3" stroke="#804400" stroke-width="1.2" fill="none"></path>
          </g>
        </g>
      </svg>
    </div>

    <div class="cal-header">
      <span class="cal-nav cal-prev" :title="$t('home.calendar.prev')" @click="shiftMonth(-1)">
        <i class="el-icon-arrow-left"></i>
      </span>
      <span class="cal-month-year">
        <span class="cal-month">{{ monthLabel }}</span>
        <span class="cal-year">{{ viewYear }}</span>
      </span>
      <span class="cal-nav cal-next" :title="$t('home.calendar.next')" @click="shiftMonth(1)">
        <i class="el-icon-arrow-right"></i>
      </span>
    </div>

    <div class="cal-body">
      <div class="cal-weekdays">
        <span v-for="(w, i) in weekdayLabels" :key="'w' + i" class="cal-weekday">{{ w }}</span>
      </div>
      <div class="cal-days">
        <div
          v-for="cell in cells"
          :key="cell.key"
          class="cal-day"
          :class="{ muted: cell.muted, today: cell.today, selected: cell.selected }"
          :title="cell.title"
          @click="selectDay(cell)"
        >
          <svg v-if="cell.today || cell.selected" class="cal-ring" viewBox="0 0 44 44" aria-hidden="true">
            <path class="cal-ring-path" :d="ringPath"></path>
          </svg>
          <span class="cal-day-number">{{ cell.day }}</span>
        </div>
      </div>
    </div>

    <div class="cal-foot">
      <span class="cal-hint">{{ $t('home.calendar.hint') }}</span>
      <span class="cal-today-btn" @click="goToday">{{ $t('home.calendar.today') }}</span>
    </div>
  </div>
</template>

<script>
import { getLocale } from '@/utils/i18n.js'

// 手绘不规则圆：用 stroke-dasharray 动画一圈圈画出，参照原 Pen 的 circle-1
const RING_PATH =
  'M22,3 C33,2 41,10 41,21 C41,33 32,41 21,41 C10,41 3,32 3,21 C3,10 11,4 22,3'

function daysInMonth(year, month) {
  // month 为 0-based
  return new Date(year, month + 1, 0).getDate()
}

// 0-based month -> 季节
function seasonOfMonth(month) {
  if (month === 11 || month === 0 || month === 1) return 'winter'
  if (month >= 2 && month <= 4) return 'spring'
  if (month >= 5 && month <= 7) return 'summer'
  return 'fall'
}

export default {
  name: 'CalendarPanel',
  data() {
    const now = new Date()
    return {
      viewYear: now.getFullYear(),
      viewMonth: now.getMonth(),
      selected: { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() },
      ringPath: RING_PATH,
      baseToday: now
    }
  },
  computed: {
    locale() {
      return getLocale() === 'en-US' ? 'en-US' : 'zh-CN'
    },
    season() {
      return seasonOfMonth(this.viewMonth)
    },
    monthLabel() {
      const date = new Date(this.viewYear, this.viewMonth, 1)
      return date.toLocaleDateString(this.locale, { month: 'long' })
    },
    weekdayLabels() {
      const out = []
      // 周一为周首：取三个已知周一附近的日期，按 locale 输出短星期名
      const base = new Date(2024, 0, 1) // 2024-01-01 是周一
      for (let i = 0; i < 7; i++) {
        const d = new Date(base.getTime() + i * 86400000)
        out.push(d.toLocaleDateString(this.locale, { weekday: 'short' }))
      }
      return out
    },
    cells() {
      const { viewYear: y, viewMonth: m } = this
      const total = daysInMonth(y, m)
      const firstWeekday = (new Date(y, m, 1).getDay() + 6) % 7 // 0=周一
      const prevTotal = daysInMonth(y, m - 1 < 0 ? 11 : m - 1, m - 1 < 0 ? y - 1 : y)
      const out = []
      const today = this.baseToday

      for (let i = 0; i < 42; i++) {
        const dayIndex = i - firstWeekday
        let day, cellYear = y, cellMonth = m, muted = false
        if (dayIndex < 0) {
          day = prevTotal + dayIndex + 1
          cellMonth = m - 1 < 0 ? 11 : m - 1
          if (m === 0) cellYear = y - 1
          muted = true
        } else if (dayIndex >= total) {
          day = dayIndex - total + 1
          cellMonth = m + 1 > 11 ? 0 : m + 1
          if (m === 11) cellYear = y + 1
          muted = true
        } else {
          day = dayIndex + 1
        }

        const isToday =
          !muted &&
          y === today.getFullYear() &&
          m === today.getMonth() &&
          day === today.getDate()
        const isSelected =
          this.selected &&
          this.selected.y === cellYear &&
          this.selected.m === cellMonth &&
          this.selected.d === day

        const d = new Date(cellYear, cellMonth, day)
        out.push({
          key: cellYear + '-' + cellMonth + '-' + day,
          day,
          muted,
          today: isToday,
          selected: isSelected,
          title: d.toLocaleDateString(this.locale, { year: 'numeric', month: 'long', day: 'numeric' })
        })
      }
      return out
    }
  },
  methods: {
    shiftMonth(step) {
      let m = this.viewMonth + step
      let y = this.viewYear
      if (m < 0) { m = 11; y-- }
      if (m > 11) { m = 0; y++ }
      this.viewMonth = m
      this.viewYear = y
    },
    selectDay(cell) {
      if (cell.muted) {
        // 点到上/下月的日期，先切月再选中
        this.viewYear = cell.key ? Number(cell.key.split('-')[0]) : this.viewYear
        this.viewMonth = Number(cell.key.split('-')[1])
      }
      const parts = cell.key.split('-')
      this.selected = { y: Number(parts[0]), m: Number(parts[1]), d: Number(parts[2]) }
    },
    goToday() {
      const now = new Date()
      this.viewYear = now.getFullYear()
      this.viewMonth = now.getMonth()
      this.selected = { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() }
    }
  }
}
</script>

<style lang="less" scoped>
.calendar-panel {
  position: fixed;
  top: 38px;
  right: 14px;
  z-index: 2026;
  width: 350px;
  background: #ffffff;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 14px 42px rgba(0, 0, 0, 0.46), 0 1px 0 rgba(255, 255, 255, 0.5) inset;
  color: #222222;
  font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
  user-select: none;
  animation: cal-in 0.18s ease-out;

  --cal-theme: #8dcfff;
  &.cal-spring { --cal-theme: #9bd36f; }
  &.cal-summer { --cal-theme: #ffc500; }
  &.cal-fall { --cal-theme: #e8944a; }
}
@keyframes cal-in {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}

.cal-close {
  position: absolute;
  top: 8px;
  right: 10px;
  z-index: 3;
  width: 22px;
  height: 22px;
  line-height: 22px;
  text-align: center;
  border-radius: 50%;
  color: #7b8894;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.18s, color 0.18s;
  &:hover { background: rgba(0, 0, 0, 0.06); color: #222; }
}

.cal-season {
  height: 66px;
  background: #f7fbff;
  overflow: hidden;
  svg { width: 100%; height: 66px; display: block; }
  .cal-season-stem { fill: none; stroke: #dfe9f2; stroke-width: 1.6; stroke-dasharray: 4 5; }
}

.cal-header {
  background: var(--cal-theme);
  color: #fff;
  text-align: center;
  padding: 9px 0 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  transition: background 0.35s ease;
}
.cal-nav {
  width: 24px;
  height: 24px;
  line-height: 24px;
  text-align: center;
  border-radius: 50%;
  cursor: pointer;
  font-size: 14px;
  transition: background 0.18s;
  &:hover { background: rgba(255, 255, 255, 0.28); }
}
.cal-month-year {
  min-width: 132px;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
}
.cal-month { font-size: 20px; font-weight: 700; letter-spacing: 0.02em; }
.cal-year { font-size: 12px; opacity: 0.85; }

.cal-body { padding: 8px 10px 6px; }
.cal-weekdays, .cal-days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}
.cal-weekdays {
  padding: 2px 0 6px;
  border-bottom: 1px solid #eef2f6;
  margin-bottom: 4px;
}
.cal-weekday {
  text-align: center;
  font-size: 11px;
  color: #9aa5b1;
  font-weight: 600;
}
.cal-days { grid-auto-rows: 40px; }
.cal-day {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 50%;
  transition: background 0.15s;
  &:hover { background: rgba(141, 207, 255, 0.16); }
  &.muted { opacity: 0.32; }
  &.today .cal-day-number { color: #222; font-weight: 700; }
  &.selected .cal-day-number { color: #1a1a1a; font-weight: 700; }
}
.cal-day-number {
  position: relative;
  z-index: 2;
  font-size: 13px;
  width: 34px;
  height: 34px;
  line-height: 34px;
  text-align: center;
}
.cal-ring {
  position: absolute;
  z-index: 1;
  width: 44px;
  height: 44px;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  overflow: visible;
  pointer-events: none;
}
.cal-ring-path {
  fill: none;
  stroke: var(--cal-theme);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 130;
  stroke-dashoffset: 130;
  animation: cal-draw 0.55s ease-out forwards;
}
@keyframes cal-draw {
  to { stroke-dashoffset: 0; }
}

.cal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px 10px;
  border-top: 1px solid #eef2f6;
  font-size: 11px;
}
.cal-hint { color: #a3adb8; }
.cal-today-btn {
  color: var(--cal-theme);
  font-weight: 600;
  cursor: pointer;
  padding: 2px 8px;
  border-radius: 10px;
  &:hover { background: rgba(0, 0, 0, 0.05); }
}
@media (prefers-reduced-motion: reduce) {
  .calendar-panel, .cal-ring-path { animation: none !important; }
  .cal-ring-path { stroke-dashoffset: 0; }
}
</style>
