<template>
  <canvas ref="cv" class="dialog-fx"></canvas>
</template>

<script>
import { DIALOG_MOTION_PLAY, getSettings } from '@/utils/appSettings.js'

// 两套花哨效果：粒子爆炸 / 彩虹飘带。只在抽中它们时播放，单 rAF、时长固定、
// 播完立即清屏并隐藏 canvas；pointer-events:none 保证完全不挡设置页操作。
const FX_DURATION = { particles: 860, ribbon: 940 }
const DPR_LIMIT = 1.5
const PI2 = Math.PI * 2

export default {
  name: 'DialogFx',
  created() {
    // 非响应式实例属性：不进 data，避免 Vue2 代理开销与 _ 前缀字段不代理的坑
    this._raf = 0
    this._motion = ''
    this._w = 0
    this._h = 0
    this._particles = null
    this._reduce = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    this._onPlay = (e) => {
      const motion = e && e.detail && e.detail.motion
      if (motion) this.play(motion)
    }
    this._onResize = () => {
      if (this._raf) this.fit()
    }
  },
  mounted() {
    const cv = this.$refs.cv
    if (cv) cv.style.display = 'none'
    window.addEventListener(DIALOG_MOTION_PLAY, this._onPlay)
    window.addEventListener('resize', this._onResize)
  },
  beforeDestroy() {
    this.stop()
    window.removeEventListener(DIALOG_MOTION_PLAY, this._onPlay)
    window.removeEventListener('resize', this._onResize)
  },
  methods: {
    fit() {
      const cv = this.$refs.cv
      if (!cv) return
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_LIMIT)
      const w = window.innerWidth
      const h = window.innerHeight
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      cv.style.width = w + 'px'
      cv.style.height = h + 'px'
      const ctx = cv.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      this._w = w
      this._h = h
    },
    stop() {
      if (this._raf) cancelAnimationFrame(this._raf)
      this._raf = 0
      this._motion = ''
      this._particles = null
      const cv = this.$refs.cv
      if (cv) {
        const ctx = cv.getContext('2d')
        ctx.clearRect(0, 0, this._w || window.innerWidth, this._h || window.innerHeight)
        cv.style.display = 'none'
      }
    },
    play(motion) {
      if (!FX_DURATION[motion]) return
      // 开关关闭 / 系统减少动态效果 / 页面隐藏：都不播放
      if (!getSettings().dialogMotionEnabled) return
      if (this._reduce && this._reduce.matches) return
      if (document.hidden) return
      this.stop()
      const cv = this.$refs.cv
      if (!cv) return
      cv.style.display = 'block'
      this.fit()
      this._motion = motion
      this._duration = FX_DURATION[motion]
      this._start = performance.now()
      if (motion === 'particles') this._particles = this.buildParticles()
      const tick = (now) => {
        if (document.hidden) {
          this.stop()
          return
        }
        const elapsed = now - this._start
        const p = Math.min(1, elapsed / this._duration)
        const ctx = cv.getContext('2d')
        ctx.clearRect(0, 0, this._w, this._h)
        if (this._motion === 'particles') this.drawParticles(ctx, p)
        else this.drawRibbon(ctx, p)
        if (p >= 1) {
          this.stop()
          return
        }
        this._raf = requestAnimationFrame(tick)
      }
      this._raf = requestAnimationFrame(tick)
    },
    buildParticles() {
      const n = 110
      const arr = []
      for (let i = 0; i < n; i += 1) {
        arr.push({
          a: (i / n) * PI2 + (Math.random() - 0.5) * 0.3,
          // speed 是扩散半径倍数：先快后慢，最终能铺满半个屏幕
          speed: 0.55 + Math.random() * 0.75,
          size: 1.6 + Math.random() * 3.4,
          hue: Math.random() * 360,
          life: 0.6 + Math.random() * 0.4,
          wobble: Math.random() * PI2
        })
      }
      return arr
    },
    drawParticles(ctx, p) {
      const cx = this._w / 2
      const cy = this._h / 2
      const maxR = Math.min(this._w, this._h) * 0.46
      const ease = 1 - Math.pow(1 - p, 2.2)
      const alpha = 1 - p
      ctx.save()
      // 设置弹窗是浅色底，用实色 + 低明度比 lighter 叠加更醒目
      ctx.globalCompositeOperation = 'source-over'
      // 中心一闪而过的亮光
      if (p < 0.35) {
        const flash = (0.35 - p) / 0.35
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 90 + 90 * flash)
        g.addColorStop(0, `hsla(45, 100%, 72%, ${flash * 0.65})`)
        g.addColorStop(1, 'hsla(45, 100%, 72%, 0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(cx, cy, 180, 0, PI2)
        ctx.fill()
      }
      // 向外扩散的冲击环
      ctx.strokeStyle = `hsla(${(190 + p * 160) % 360}, 92%, 52%, ${alpha * 0.8})`
      ctx.lineWidth = Math.max(1, 6 * (1 - p))
      ctx.beginPath()
      ctx.arc(cx, cy, 18 + maxR * 1.12 * ease, 0, PI2)
      ctx.stroke()
      for (const q of this._particles) {
        const d = q.speed * maxR * ease
        const ca = Math.cos(q.a)
        const sa = Math.sin(q.a)
        const x = cx + ca * d + Math.sin(q.wobble + p * 6) * 6 * p
        const y = cy + sa * d + 0.06 * d * d / maxR
        const a2 = Math.min(1, alpha * q.life * 1.6)
        // 拖尾火花：从上一位置拉一条短线到当前位置
        const td = Math.max(0, d - (10 + q.speed * 26))
        ctx.strokeStyle = `hsla(${q.hue}, 94%, 50%, ${a2 * 0.85})`
        ctx.lineWidth = Math.max(0.8, q.size * (1 - p) * 0.9)
        ctx.beginPath()
        ctx.moveTo(cx + ca * td, cy + sa * td)
        ctx.lineTo(x, y)
        ctx.stroke()
        // 粒子头
        ctx.fillStyle = `hsla(${q.hue}, 96%, 52%, ${a2})`
        ctx.beginPath()
        ctx.arc(x, y, q.size * (1 - p * 0.5), 0, PI2)
        ctx.fill()
      }
      ctx.restore()
    },
    drawRibbon(ctx, p) {
      const W = this._w
      const H = this._h
      const bands = 7
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      for (let i = 0; i < bands; i += 1) {
        const yBase = H * (0.28 + i * 0.062)
        const sweep = (p * 1.55 - 0.28) * W
        const grad = ctx.createLinearGradient(0, 0, W, 0)
        for (let s = 0; s <= 6; s += 1) {
          const hue = (s * 52 + i * 26 + p * 110) % 360
          grad.addColorStop(s / 6, `hsla(${hue}, 92%, 63%, ${(1 - p) * 0.62})`)
        }
        ctx.strokeStyle = grad
        ctx.lineWidth = 8 + i * 1.6
        ctx.lineCap = 'round'
        ctx.beginPath()
        for (let x = -40; x <= W + 40; x += 14) {
          const y = yBase + Math.sin((x - sweep) * 0.009 + i * 0.85 + p * 5) * (26 - i * 1.6)
          if (x === -40) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.restore()
    }
  }
}
</script>

<style lang="less" scoped>
.dialog-fx {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 9999;
  pointer-events: none;
}
</style>
