/**
 * 桌面环境效果：雨 / 雪 / 闪电 / 樱花 / 涟漪 / 放大镜 六种 Canvas 2D 效果。
 *
 * 设计要点：
 * - 纯函数式，不碰 DOM / window，只依赖传入的 ctx、画布尺寸、dt（秒）与 mouse。
 * - 每个效果统一暴露 { resize(w,h), update(dt, mouse), draw(ctx, mouse) }，由
 *   envEffect.vue 的单条 rAF 统一驱动；动画全部按 dt 推进，与帧率解耦（30fps / 隐藏停绘）。
 * - 前四种为自主粒子动画（忽略 mouse）；涟漪 / 放大镜为鼠标跟随效果，依赖 mouse：
 *     mouse = { x, y, active, down, source }
 *   source 是壁纸的 <img>/<video> 元素（放大镜据此做真实局部放大），webview 壁纸为 null。
 * - 粒子数量适中 + 上限封顶，避免长期挂桌面吃 CPU；离屏对象及时回收。
 * - 放大镜只用 drawImage「画」壁纸像素（canvas 可能被 taint，但只画不读不受影响），
 *   不调用 getImageData / toDataURL；取不到像素时降级为玻璃透镜外观。
 *
 * 随机工具
 */
const rand = (a, b) => a + Math.random() * (b - a)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

/** ---------- 雨 ---------- */
// 斜向落下的细线 + 落地涟漪；风向固定微倾，速度有个体差异。
function createRain(w, h) {
  let drops = []
  let ripples = []
  const COUNT = 120
  const makeDrop = (initial) => ({
    x: rand(-w * 0.2, w * 1.1),
    y: initial ? rand(-h, h) : rand(-h * 0.4, -10),
    len: rand(12, 26),
    speed: rand(620, 980),     // px/s
    drift: rand(90, 150),      // 水平风 px/s
    alpha: rand(0.18, 0.5),
    width: rand(0.8, 1.6)
  })
  const reset = () => {
    drops = Array.from({ length: COUNT }, () => makeDrop(true))
    ripples = []
  }
  reset()
  return {
    resize(nw, nh) {
      const sx = nw / (w || 1), sy = nh / (h || 1)
      w = nw; h = nh
      drops.forEach(d => { d.x *= sx; d.y *= sy })
      ripples = []
    },
    update(dt) {
      for (const d of drops) {
        d.y += d.speed * dt
        d.x += d.drift * dt
        if (d.y > h) {
          if (Math.random() < 0.35 && ripples.length < 40) {
            ripples.push({ x: d.x, y: h - rand(0, 6), r: 0, life: 1 })
          }
          Object.assign(d, makeDrop(false))
        }
        if (d.x > w * 1.15) d.x = -w * 0.15
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i]
        r.r += 60 * dt
        r.life -= 2.4 * dt
        if (r.life <= 0) ripples.splice(i, 1)
      }
    },
    draw(ctx) {
      ctx.save()
      ctx.lineCap = 'round'
      for (const d of drops) {
        ctx.strokeStyle = `rgba(174,204,244,${d.alpha})`
        ctx.lineWidth = d.width
        ctx.beginPath()
        ctx.moveTo(d.x, d.y)
        ctx.lineTo(d.x - d.drift * 0.022, d.y - d.len)
        ctx.stroke()
      }
      for (const r of ripples) {
        ctx.strokeStyle = `rgba(180,215,255,${0.28 * r.life})`
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.ellipse(r.x, r.y, r.r, r.r * 0.28, 0, Math.PI, 0)
        ctx.stroke()
      }
      ctx.restore()
    }
  }
}

/** ---------- 雪 ---------- */
// 缓慢飘落的雪花：正弦横摆 + 个体差异的大小 / 透明度 / 速度。
function createSnow(w, h) {
  let flakes = []
  const COUNT = 90
  const makeFlake = (initial) => ({
    x: rand(0, w),
    y: initial ? rand(-h, h) : rand(-h * 0.3, -10),
    r: rand(1.2, 3.6),
    speed: rand(28, 72),
    swing: rand(10, 34),
    phase: rand(0, Math.PI * 2),
    freq: rand(0.5, 1.4),
    alpha: rand(0.35, 0.9)
  })
  const reset = () => { flakes = Array.from({ length: COUNT }, () => makeFlake(true)) }
  reset()
  let t = 0
  return {
    resize(nw, nh) {
      const sx = nw / (w || 1), sy = nh / (h || 1)
      w = nw; h = nh
      flakes.forEach(f => { f.x *= sx; f.y *= sy })
    },
    update(dt) {
      t += dt
      for (const f of flakes) {
        f.y += f.speed * dt
        f.x += Math.sin(t * f.freq + f.phase) * f.swing * dt
        if (f.y - f.r > h) Object.assign(f, makeFlake(false))
        if (f.x < -10) f.x = w + 10
        else if (f.x > w + 10) f.x = -10
      }
    },
    draw(ctx) {
      ctx.save()
      for (const f of flakes) {
        ctx.fillStyle = `rgba(255,255,255,${f.alpha})`
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }
}

/** ---------- 闪电 ---------- */
// 间歇性枝状闪电 + 全屏泛白闪光。静态间隔长，触发时连续 2~3 道分叉。
function createLightning(w, h) {
  let timer = rand(2.5, 6)      // 距下次触发
  let flashes = []              // 活动闪道 { points, life, width }
  let glow = 0                  // 全屏泛白强度 0..1

  const buildBolt = () => {
    const startX = rand(w * 0.15, w * 0.85)
    const points = [[startX, -20]]
    let x = startX
    let y = -20
    const stepY = rand(26, 46)
    while (y < h * rand(0.55, 0.9)) {
      y += stepY
      x += rand(-38, 38)
      points.push([x, y])
    }
    // 主道
    flashes.push({ points, life: 1, width: rand(1.6, 2.8), main: true })
    // 分叉：从主道中段某点斜向下
    const branchCount = Math.floor(rand(1, 3))
    for (let b = 0; b < branchCount; b++) {
      const idx = Math.floor(rand(1, Math.max(2, points.length - 1)))
      const [bx, by] = points[idx]
      const bp = [[bx, by]]
      let cx = bx, cy = by
      const segs = Math.floor(rand(3, 6))
      for (let s = 0; s < segs; s++) {
        cx += rand(-52, 52); cy += rand(22, 46)
        bp.push([cx, cy])
      }
      flashes.push({ points: bp, life: 0.85, width: 1, main: false })
    }
    glow = 1
  }

  return {
    resize(nw, nh) { w = nw; h = nh },
    update(dt) {
      timer -= dt
      if (timer <= 0) {
        buildBolt()
        timer = rand(3.2, 7.5)
      }
      glow = Math.max(0, glow - dt * 3.2)
      for (let i = flashes.length - 1; i >= 0; i--) {
        flashes[i].life -= dt * (flashes[i].main ? 5.5 : 7)
        if (flashes[i].life <= 0) flashes.splice(i, 1)
      }
    },
    draw(ctx) {
      ctx.save()
      if (glow > 0.01) {
        ctx.fillStyle = `rgba(210,225,255,${0.16 * glow})`
        ctx.fillRect(0, 0, w, h)
      }
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      for (const f of flashes) {
        // 外发光
        ctx.strokeStyle = `rgba(150,190,255,${0.28 * f.life})`
        ctx.lineWidth = f.width * 5
        ctx.beginPath()
        f.points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
        ctx.stroke()
        // 亮芯
        ctx.strokeStyle = `rgba(245,250,255,${0.95 * f.life})`
        ctx.lineWidth = f.width
        ctx.beginPath()
        f.points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
        ctx.stroke()
      }
      ctx.restore()
    }
  }
}

/** ---------- 樱花 ---------- */
// 粉色花瓣旋转飘落：椭圆花瓣 + 自转 + 左右摆动 + 上下浮动。
function createSakura(w, h) {
  let petals = []
  const COUNT = 46
  const COLORS = [
    'rgba(255,183,197,', 'rgba(255,203,214,', 'rgba(255,166,188,', 'rgba(255,222,230,'
  ]
  const makePetal = (initial) => ({
    x: rand(0, w),
    y: initial ? rand(-h, h) : rand(-h * 0.3, -20),
    size: rand(5, 11),
    speed: rand(34, 78),
    swing: rand(14, 40),
    phase: rand(0, Math.PI * 2),
    freq: rand(0.4, 1.1),
    rot: rand(0, Math.PI * 2),
    spin: rand(-1.8, 1.8),
    color: COLORS[Math.floor(rand(0, COLORS.length))],
    alpha: rand(0.55, 0.92)
  })
  const reset = () => { petals = Array.from({ length: COUNT }, () => makePetal(true)) }
  reset()
  let t = 0
  return {
    resize(nw, nh) {
      const sx = nw / (w || 1), sy = nh / (h || 1)
      w = nw; h = nh
      petals.forEach(p => { p.x *= sx; p.y *= sy })
    },
    update(dt) {
      t += dt
      for (const p of petals) {
        p.y += p.speed * dt
        p.x += Math.sin(t * p.freq + p.phase) * p.swing * dt
        p.rot += p.spin * dt
        if (p.y - p.size > h) Object.assign(p, makePetal(false))
        if (p.x < -20) p.x = w + 20
        else if (p.x > w + 20) p.x = -20
      }
    },
    draw(ctx) {
      ctx.save()
      for (const p of petals) {
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color + p.alpha + ')'
        // 椭圆花瓣：用二次贝塞尔画出尖端 + 圆钝底部
        ctx.beginPath()
        ctx.moveTo(0, -p.size)
        ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.4, p.size * 0.7, p.size * 0.8, 0, p.size)
        ctx.bezierCurveTo(-p.size * 0.7, p.size * 0.8, -p.size * 0.9, -p.size * 0.4, 0, -p.size)
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }
  }
}

/** ---------- 涟漪（鼠标跟随） ---------- */
// 鼠标划过时沿移动路径撒下水波环：外圈冷蓝扩散 + 内圈淡白回波，随时间放大并淡出。
// 静止不生成；按下生成更强的双环（带节流）。所有壁纸类型通用（纯绘制、不读像素）。
function createRipple(w, h) {
  let rings = []
  let lastX = null, lastY = null
  let downPulse = 0
  const STEP = 26          // 鼠标每移动多少 px 撒一个环
  const MAX = 30           // 存活环上限，防止长期快速移动堆积
  return {
    resize(nw, nh) {
      w = nw; h = nh
      rings = []
      lastX = null; lastY = null
    },
    update(dt, mouse) {
      if (mouse && mouse.active) {
        if (lastX == null) { lastX = mouse.x; lastY = mouse.y }
        const dx = mouse.x - lastX
        const dy = mouse.y - lastY
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist >= STEP) {
          // 沿本帧移动路径插值补环，快速划动也能形成连续水波而非稀疏几个点
          const steps = Math.min(6, Math.floor(dist / STEP))
          for (let s = 1; s <= steps; s++) {
            const t = s / steps
            rings.push({ x: lastX + dx * t, y: lastY + dy * t, r: 3, life: 1, strong: false })
          }
          lastX = mouse.x; lastY = mouse.y
          if (rings.length > MAX) rings.splice(0, rings.length - MAX)
        }
        if (mouse.down && downPulse <= 0) {
          rings.push({ x: mouse.x, y: mouse.y, r: 4, life: 1, strong: true })
          rings.push({ x: mouse.x, y: mouse.y, r: 2, life: 1, strong: true })
          downPulse = 0.16
          if (rings.length > MAX) rings.splice(0, rings.length - MAX)
        }
      } else {
        lastX = null; lastY = null
      }
      downPulse = Math.max(0, downPulse - dt)
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]
        r.r += (r.strong ? 172 : 108) * dt
        r.life -= (r.strong ? 1.5 : 1.85) * dt
        if (r.life <= 0) rings.splice(i, 1)
      }
    },
    draw(ctx, mouse) {
      ctx.save()
      for (const r of rings) {
        const a = Math.max(0, r.life)
        ctx.strokeStyle = `rgba(126,206,255,${(r.strong ? 0.62 : 0.42) * a})`
        ctx.lineWidth = r.strong ? 2.2 : 1.3
        ctx.beginPath()
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.strokeStyle = `rgba(235,248,255,${0.3 * a})`
        ctx.lineWidth = 0.9
        ctx.beginPath()
        ctx.arc(r.x, r.y, r.r * 0.66, 0, Math.PI * 2)
        ctx.stroke()
      }
      // 光标处柔光点：让「跟随」有明确落点
      if (mouse && mouse.active) {
        const g = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 15)
        g.addColorStop(0, 'rgba(190,232,255,0.32)')
        g.addColorStop(1, 'rgba(190,232,255,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(mouse.x, mouse.y, 15, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }
}

/** ---------- 放大镜（鼠标跟随） ---------- */
// 跟随光标的圆形透镜：优先从壁纸 <img>/<video> 采样局部并放大（真放大，object-fit:cover 映射）；
// webview 壁纸取不到像素时降级为玻璃透镜 + 准星。按下时放大倍数临时提高。
function createLens(w, h) {
  const R = 86                 // 透镜半径（CSS px）
  const ZOOM = 2.1             // 常态放大倍数
  return {
    resize(nw, nh) { w = nw; h = nh },
    update() {},
    draw(ctx, mouse) {
      if (!mouse || !mouse.active) return
      const mx = mouse.x
      const my = mouse.y
      const zoom = mouse.down ? ZOOM * 1.4 : ZOOM
      // 外阴影让透镜从壁纸上「浮」起来
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.5)'
      ctx.shadowBlur = 16
      ctx.fillStyle = 'rgba(12,24,48,0.42)'
      ctx.beginPath()
      ctx.arc(mx, my, R + 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      ctx.save()
      ctx.beginPath()
      ctx.arc(mx, my, R, 0, Math.PI * 2)
      ctx.clip()
      let drew = false
      const src = mouse.source
      if (src) {
        const sw = src.naturalWidth || src.videoWidth || 0
        const sh = src.naturalHeight || src.videoHeight || 0
        if (sw > 0 && sh > 0) {
          try {
            // 壁纸是 object-fit:cover 铺满 w×h：反推鼠标对应的源图像素坐标
            const scale = Math.max(w / sw, h / sh)
            const offX = (w - sw * scale) / 2
            const offY = (h - sh * scale) / 2
            const sx = (mx - offX) / scale
            const sy = (my - offY) / scale
            const sample = (2 * R / zoom) / scale   // 要采样的源区域边长
            const half = sample / 2
            // 中心夹取到合法范围，避免靠近边缘时 drawImage 采样越界出现拉伸/黑边
            const csx = sw >= sample ? clamp(sx, half, sw - half) : sw / 2
            const csy = sh >= sample ? clamp(sy, half, sh - half) : sh / 2
            ctx.drawImage(
              src,
              csx - half, csy - half, sample, sample,
              mx - R, my - R, R * 2, R * 2
            )
            drew = true
          } catch (e) { drew = false }
        }
      }
      if (!drew) {
        // 降级：webview 壁纸 / 无像素源时的玻璃透镜外观 + 十字准星
        const g = ctx.createRadialGradient(mx - R * 0.35, my - R * 0.35, 2, mx, my, R)
        g.addColorStop(0, 'rgba(150,205,255,0.24)')
        g.addColorStop(1, 'rgba(16,34,68,0.42)')
        ctx.fillStyle = g
        ctx.fillRect(mx - R, my - R, R * 2, R * 2)
        ctx.strokeStyle = 'rgba(180,220,255,0.22)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(mx - R, my); ctx.lineTo(mx + R, my)
        ctx.moveTo(mx, my - R); ctx.lineTo(mx, my + R)
        ctx.stroke()
      }
      // 玻璃斜向反光（放大成功也叠一层，强化镜片质感）
      const hl = ctx.createLinearGradient(mx - R, my - R, mx + R, my + R)
      hl.addColorStop(0, 'rgba(255,255,255,0.16)')
      hl.addColorStop(0.45, 'rgba(255,255,255,0)')
      hl.addColorStop(1, 'rgba(120,190,255,0.1)')
      ctx.fillStyle = hl
      ctx.fillRect(mx - R, my - R, R * 2, R * 2)
      ctx.restore()

      // 镜框与高光弧（不参与裁剪）
      ctx.save()
      ctx.strokeStyle = 'rgba(120,190,255,0.35)'
      ctx.lineWidth = 7
      ctx.beginPath()
      ctx.arc(mx, my, R + 3, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(195,232,255,0.9)'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.arc(mx, my, R, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.arc(mx, my, R - 4, Math.PI * 1.05, Math.PI * 1.55)
      ctx.stroke()
      ctx.restore()
    }
  }
}

/** ---------- 环绕箭头（鼠标跟随） ---------- */
// 多个小箭头沿圆周同向巡游跟随光标；鼠标移到桌面应用图标上时，圆心与半径平滑过渡到
// 图标中心 / 图标外沿，让箭头环绕图标。圆心、半径、透明度都按 dt 缓动，切换不跳变。
// 画布在图标层下方（z-index 1 < desk-box 2），箭头只在图标外沿可见，不会盖住图标。
function createArrowOrbit(w, h) {
  const N = 10                 // 箭头数量
  const R_CURSOR = 20          // 跟随光标时的轨道半径（常态收紧，箭头几何同步缩小避免拥挤）
  const PAD = 18               // 环绕图标时在图标外沿再留的间距
  let cx = -999, cy = -999     // 缓动后的圆心（负值表示尚未初始化）
  let rad = R_CURSOR           // 缓动后的半径
  let spin = 0                 // 巡游相位
  let alpha = 0                // 淡入淡出
  let pointIn = 0              // 0=切线巡游，1=箭头指向圆心（图标中心）
  return {
    resize(nw, nh) { w = nw; h = nh },
    update(dt, mouse) {
      if (!mouse || !mouse.active) {
        alpha = Math.max(0, alpha - dt * 4)
        pointIn += (0 - pointIn) * (1 - Math.exp(-dt * 8))
        return
      }
      alpha = Math.min(1, alpha + dt * 5)
      let tx = mouse.x, ty = mouse.y, tr = R_CURSOR
      const box = mouse.iconBox
      if (box) {
        tx = box.x
        ty = box.y
        tr = Math.max(box.w, box.h) / 2 + PAD
      }
      // 悬停图标时箭头朝向平滑转为「指向图标中心」，离开后回到切线巡游
      pointIn += ((box ? 1 : 0) - pointIn) * (1 - Math.exp(-dt * 8))
      // 指数缓动：与帧率无关，第一帧直接吸附避免从屏幕外飞入
      const k = 1 - Math.exp(-dt * 9)
      if (cx < -900) { cx = tx; cy = ty; rad = tr } else {
        cx += (tx - cx) * k
        cy += (ty - cy) * k
        rad += (tr - rad) * k
      }
      spin += dt * (box ? 1.1 : 1.7)   // 环绕图标时转得慢一些，更稳
    },
    draw(ctx, mouse) {
      if (alpha <= 0.01) return
      ctx.save()
      ctx.globalAlpha = alpha
      // 极淡的轨道环，让「环绕」关系更清晰
      ctx.strokeStyle = 'rgba(130,200,255,0.16)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.stroke()
      for (let i = 0; i < N; i++) {
        const a = spin + (i / N) * Math.PI * 2
        const ax = cx + Math.cos(a) * rad
        const ay = cy + Math.sin(a) * rad
        ctx.save()
        ctx.translate(ax, ay)
        // 切线巡游(π/2) → 径向指向圆心(π)：悬停图标时箭头尖端朝图标中心
        ctx.rotate(a + Math.PI / 2 + pointIn * (Math.PI / 2))
        // 常态轨道更紧、箭头同步缩小(0.65)；悬停图标态恢复原尺寸
        const s = 0.65 + pointIn * 0.35
        ctx.scale(s, s)
        ctx.fillStyle = 'rgba(160,224,255,0.95)'
        ctx.shadowColor = 'rgba(90,170,255,0.9)'
        ctx.shadowBlur = 8
        ctx.beginPath()
        ctx.moveTo(7, 0)
        ctx.lineTo(-4, -5)
        ctx.lineTo(-1, 0)
        ctx.lineTo(-4, 5)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }
  }
}

const FACTORIES = {
  rain: createRain,
  snow: createSnow,
  lightning: createLightning,
  sakura: createSakura,
  ripple: createRipple,
  lens: createLens,
  arrows: createArrowOrbit
}

export const ENV_EFFECT_TYPES = ['off', 'rain', 'snow', 'lightning', 'sakura', 'ripple', 'lens', 'arrows']

/** 创建一个效果实例；未知 / off 类型返回 null（组件据此停绘）。 */
export function createEnvEffect(type, w, h) {
  const f = FACTORIES[type]
  return f ? f(Math.max(1, w || 1), Math.max(1, h || 1)) : null
}
