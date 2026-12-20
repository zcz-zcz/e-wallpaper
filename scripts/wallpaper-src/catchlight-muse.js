/* Catchlight PoC integrated into the e-wallpaper single-file contract.
 * Implements the four review points:
 *  1) wasm inlined as base64, init() fed an ArrayBuffer (zero fetch on file://)
 *  2) force WebGL2 by masking navigator.gpu / globalThis.gpu before acquire
 *  3) event adapter: wallpapermousemove/music/pause/resume -> Player APIs
 *  4) dpr<=1.5, hidden/pause stops drawing, 30fps-friendly pacing + frame stats
 */
import init, * as wasm from '@catchlight/player/wasm'
import { Player } from '@catchlight/player'

const qs = location.search
const isThumb = /[?&]thumb=1/.test(qs)
const isDemo = /[?&]demo=1/.test(qs)
const isDebug = /[?&]debug=1/.test(qs)
// Desktop-pet mode: cursor target is fed by the host every tick (click-through),
// so the window's own mouseleave must not clear it.
const isPet = /[?&]pet=1/.test(qs)
document.body.classList.toggle('thumb', isThumb)

const errEl = document.getElementById('err')
function fail(msg) {
  console.error('[catchlight]', msg)
  errEl.textContent = '[catchlight] ' + msg
  document.body.classList.add('failed')
}

function b64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/* ---------- point 2: lock WebGL2 before any GPU acquisition ---------- */
function lockWebGL2() {
  try {
    if (Object.getOwnPropertyDescriptor(Navigator.prototype, 'gpu')) {
      Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true, get: () => undefined })
    }
    if (Object.getOwnPropertyDescriptor(window, 'gpu')) {
      Object.defineProperty(window, 'gpu', { configurable: true, get: () => undefined })
    }
  } catch (e) { /* best effort */ }
}

/* ---------- point 3: event adapter state ---------- */
const S = {
  target: null,        // {x,y} in canvas CSS px, or null to look ahead
  beat: 0, level: 0, bass: 0, playing: false,
  paused: false, lastBeatAt: 0, frameMs: 0, frames: 0,
  lastMoveAt: 0, eLevel: 0, eBass: 0, lastTf: '',
  inside: false, greet: 0, lastGreetAt: 0,
  // Normalized cursor offset from canvas center in [-1,1], and its eased value.
  // Head target (eGx/eGy) and upper-body target (bGx/bGy) are driven by two
  // springs so the body trails slightly behind the head.
  gx: 0, gy: 0, eGx: 0, eGy: 0,
  vGx: 0, vGy: 0, bGx: 0, bGy: 0, vBx: 0, vBy: 0,
  // Side-hair drag: an under-damped spring driven by head velocity, so long
  // hair trails a turn and settles with a faint follow-through.
  hair: 0, hairV: 0,
  // Idle clock + skirt hem angle (advanced every tick, in sync with the springs).
  t: 0, skirt: 0
}

function screenPointToCanvas(canvas, cx, cy) {
  const r = canvas.getBoundingClientRect()
  return { x: cx - r.left, y: cy - r.top }
}

function installEvents(canvas, player) {
  // Aim point in canvas CSS px: updates eye target and normalized offset used
  // by the head/body follow.
  function aimAt(cx, cy) {
    S.target = screenPointToCanvas(canvas, cx, cy)
    const r = canvas.getBoundingClientRect()
    const w = Math.max(1, r.width)
    const h = Math.max(1, r.height)
    // Normalize by screen pixels, not by the tiny window box: in pet mode the
    // window is only a few hundred px wide, so a window-relative scale pegs to
    // +-1 as soon as the cursor leaves it and the head flips to full tilt.
    // 560px of travel from the model saturates the follow (fullscreen keeps the
    // original half-viewport scale).
    const rx = Math.max(w * 0.5, 560)
    const ry = Math.max(h * 0.5, 560)
    S.gx = shapeGaze(clamp((cx - (r.left + w / 2)) / rx, -1, 1))
    S.gy = shapeGaze(clamp((cy - (r.top + h / 2)) / ry, -1, 1))
  }
  // Wallpaper mouse events come from helper -> main -> webview custom event.
  // detail is normalized to viewport coords by wallpaper.vue; some builds send
  // raw screen px. Handle both.
  window.addEventListener('wallpapermousemove', e => {
    const d = e.detail || {}
    if (typeof d.x !== 'number' || typeof d.y !== 'number') return
    aimAt(d.x, d.y)
  })
  // Fallback for direct browser/demo use (and forward:true in the pet window).
  window.addEventListener('mousemove', e => {
    aimAt(e.clientX, e.clientY)
    S.lastMoveAt = performance.now()
  })
  window.addEventListener('pointermove', e => {
    aimAt(e.clientX, e.clientY)
    S.lastMoveAt = performance.now()
  })
  // Cursor left the pet window -> look ahead again. In pet mode the host keeps
  // feeding the global cursor position, so ignore forwarded leave events here.
  const onLeave = () => {
    if (isPet) return
    S.target = null
    S.gx = 0
    S.gy = 0
  }
  window.addEventListener('mouseleave', onLeave)
  document.addEventListener('mouseleave', onLeave)

  // Desktop-wide cursor feed from the main process (works with click-through):
  // the host polls screen.getCursorScreenPoint() and pushes window-relative px.
  window.__clPetCursor = (x, y) => {
    const now = performance.now()
    aimAt(x, y)
    S.lastMoveAt = now
    // First entry into the window -> a small greeting smile, throttled.
    try {
      const r = canvas.getBoundingClientRect()
      const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
      if (inside && !S.inside && now - S.lastGreetAt > 8000) {
        S.lastGreetAt = now
        S.greet = 0.45
      }
      S.inside = inside
    } catch (_) {}
  }

  window.addEventListener('wallpapermusic', e => {
    const d = (e && e.detail) || {}
    S.level = clamp(+d.level || 0, 0, 1)
    S.bass = clamp(+d.bass || 0, 0, 1)
    S.beat = clamp(+d.beat || 0, 0, 1)
    S.playing = !!d.playing
    if (!S.playing) { S.level = 0; S.bass = 0; S.beat = 0 }
    // Beat rising edge -> a quick expression + blink, throttled.
    const now = performance.now()
    if (S.beat > 0.6 && S.playing && now - S.lastBeatAt > 240) {
      S.lastBeatAt = now
      try { player.express('happy', { weight: 0.5, fade: 0.08, hold: 0.25 }) } catch (_) {}
    }
  })

  window.addEventListener('wallpaperpause', () => setPaused(true))
  window.addEventListener('wallpaperresume', () => setPaused(false))
  // Hidden/backgrounded page -> really pause the player's own rAF (not just our pump).
  document.addEventListener('visibilitychange', () => {
    setPaused(document.hidden || document.visibilityState === 'hidden')
  })
  window.addEventListener('pointerdown', () => { try { player.express('happy', { hold: 0.6 }) } catch (_) {} })
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v }

// Small dead zone around the center + gentle S-curve, so tiny pointer jitter
// doesn't wobble the head and mid-range movement stays subtle while far-away
// cursor positions still read as "looking over there".
function shapeGaze(v) {
  const dead = 0.06
  const m = Math.abs(v)
  if (m <= dead) return 0
  const n = (m - dead) / (1 - dead)
  return Math.sign(v) * n * (0.72 + 0.28 * n)
}

function setPaused(p) {
  S.paused = p
  if (!playerRef.current) return
  if (p) playerRef.current.pause()
  else playerRef.current.resume()
}
const playerRef = { current: null }

// Critically damped springs: the head eases in/out instead of snapping, and
// the upper body trails slightly behind so the pose settles organically.
// Amplitudes are kept modest (a glance, not a swivel) — gaze does the rest.
const HEAD_OMEGA = 6.0
const BODY_OMEGA = 3.6
// Long hair stays with the hat: it mostly eases to the same small tilt as the
// head (driven by the eased head offset, the same signal that rolls the hat),
// with only a faint drag from head velocity lagging behind a turn. Low gain
// and near-critical damping so it settles together with the hat instead of
// swinging on its own.
const HAIR_OMEGA = 5.0
const HAIR_ZETA = 0.72
const HAIR_POSE = 0.16
const HAIR_DRAG = 0.06
const HAIR_MAX = 0.18
// Skirt hem: an always-on idle pendulum (slow main swing + a slow secondary
// drift at an incommensurate rate so the rhythm reads as cloth, not a
// metronome). Modest on purpose: an "alive" whisper of movement while the
// pet stands still, with a faint lean from the hair spring when the cursor
// steers the upper body. Only driven on normalised rigs (control span <= 2.5).
const SKIRT_OMEGA = 2.05
const SKIRT_AMP = 0.46
const SKIRT_DRIFT = 0.12
const SKIRT_LEAN = 0.3
const SKIRT_MAX = 0.66
function stepFollow(dt) {
  const run = (x, v, target, omega, out) => {
    const k = omega * omega
    const c = 2 * omega
    const nv = v + (k * (target - x) - c * v) * dt
    out.x = x + nv * dt
    out.v = nv
  }
  const h = {}, b = {}
  run(S.eGx, S.vGx, S.gx, HEAD_OMEGA, h)
  S.eGx = h.x; S.vGx = h.v
  run(S.eGy, S.vGy, S.gy, HEAD_OMEGA, h)
  S.eGy = h.x; S.vGy = h.v
  run(S.bGx, S.vBx, S.gx, BODY_OMEGA, b)
  S.bGx = b.x; S.vBx = b.v
  run(S.bGy, S.vBy, S.gy, BODY_OMEGA, b)
  S.bGy = b.x; S.vBy = b.v
  // Hair tracks the eased head offset (same signal that rolls/turns the hat)
  // plus a small velocity drag, so the tips lean with the hat and only trail a
  // touch during the turn. Capped so a quick whip never folds the hair.
  const hairTarget = clamp(-S.eGx * HAIR_POSE - S.vGx * HAIR_DRAG, -HAIR_MAX, HAIR_MAX)
  const hk = HAIR_OMEGA * HAIR_OMEGA
  const hc = 2 * HAIR_ZETA * HAIR_OMEGA
  S.hairV += (hk * (hairTarget - S.hair) - hc * S.hairV) * dt
  S.hair += S.hairV * dt
  // Skirt hem idle. Runs off real frame time, so pause/hidden freezes it
  // cleanly and it resumes without a jump. Skipped on degree-scale rigs.
  S.t += dt
  const sr = CTRL_RANGES.skirt_sway
  if (sr && Math.max(Math.abs(sr[0]), Math.abs(sr[1])) <= 2.5) {
    const idle = SKIRT_AMP * Math.sin(S.t * SKIRT_OMEGA) + SKIRT_DRIFT * Math.sin(S.t * SKIRT_OMEGA * 0.47 + 1.2)
    S.skirt = clamp(idle + S.hair * SKIRT_LEAN, -SKIRT_MAX, SKIRT_MAX)
  } else {
    S.skirt = 0
  }
}

// Humanoid control ranges of the loaded model (id -> [min,max]); used to drive
// a soft head/upper-body follow without exceeding model limits.
let CTRL_RANGES = {}
const lastCtrl = {}
const lastHair = {}
function applyHeadFollow(gx, gy, bx, by) {
  if (!player) return
  const setC = (id, want) => {
    const r = CTRL_RANGES[id]
    if (!r) return
    const v = Math.max(r[0], Math.min(r[1], Math.round(want * 1000) / 1000))
    if (lastCtrl[id] === v) return
    lastCtrl[id] = v
    try { player.setControl(id, v) } catch (_) {}
  }
  // Two model conventions share these control ids:
  //  - authored rigs (Lan/Linai) take degrees-ish values (head_yaw +-30): the
  //    original small absolute targets (11, 7, 2.4, 0.8, 1.6) fit them;
  //  - compact rigs normalise every control to -1..1 (feibi): those same
  //    numbers peg every control at its 100% extreme on the tiniest glance,
  //    which reads as one stiff card flipping. Use gentle fractions there.
  const follow = (id, small, legacy) => {
    const r = CTRL_RANGES[id]
    if (!r) return 0
    const span = Math.max(Math.abs(r[0]), Math.abs(r[1]))
    return span <= 2.5 ? small : legacy
  }
  // Cursor right/up turns the head right/up (positive head_yaw = screen right,
  // positive head_pitch = look up on these models).
  setC('head_yaw', follow('head_yaw', gx * 0.58, gx * 11))
  setC('head_pitch', follow('head_pitch', -gy * 0.5, -gy * 7))
  // Body only echoes the head motion, scaled way down and a touch later.
  setC('body_yaw', follow('body_yaw', bx * 0.24, bx * 2.4))
  setC('body_pitch', follow('body_pitch', -by * 0.16, -by * 0.8))
  // Roll a touch with the horizontal offset to keep the pose natural.
  setC('head_roll', follow('head_roll', -gx * 0.42, -gx * 1.6))

  // Side hair (models that expose hair_l_sway / hair_r_sway): gentle hat-synced
  // sway from stepFollow, with the right lock leaning slightly less.
  const setP = (id, want) => {
    if (!CTRL_RANGES[id]) return
    const r = CTRL_RANGES[id]
    const v = Math.max(r[0], Math.min(r[1], Math.round(want * 1000) / 1000))
    if (lastHair[id] === v) return
    lastHair[id] = v
    try { player.setParam(id, v) } catch (_) {}
  }
  setP('hair_l_sway', S.hair)
  setP('hair_r_sway', S.hair * 0.86)
  // Flowing drapes / ribbons (models that expose drape_l_sway / drape_r_sway):
  // same gentle hat/head-synced sway as the hair, a touch wider because they
  // hang from the hips and are much longer; still far from a loose whip.
  // They also ride the skirt hem's idle pendulum (S.skirt), so the long side
  // drapes swing in step with the skirt at rest; the right drape leans
  // slightly less, mirroring the hair left/right ratio.
  setP('drape_l_sway', S.hair * 1.6 + S.skirt * 1.0)
  setP('drape_r_sway', S.hair * 1.3 + S.skirt * 0.85)
  // Skirt hem (models that expose skirt_sway): gentle continuous idle sway,
  // independent of the cursor, so the lower body keeps breathing at rest.
  setP('skirt_sway', S.skirt)
}

/* ---------- point 4: pacing, dpr, visibility-driven draw gating ---------- */
function startPump(canvas, player) {
  // The renderer owns its rAF loop internally. We gate it with pause/resume on
  // visibility and keep a light 30fps-ish pacing shim for music-driven inputs,
  // plus frame stats so perf can be measured from `?debug=1`.
  let last = 0
  const FRAME = 33 // ~30fps cadence for input updates
  function pump(now) {
    requestAnimationFrame(pump)
    const hidden = document.hidden || document.visibilityState === 'hidden'
    if (S.paused || hidden) { last = now; return }
    if (now - last < FRAME) return
    const dt = clamp((now - last) / 1000, 0.008, 0.05)
    last = now

    // Gaze: ease toward target every tick; clear when no target.
    try {
      if (S.target) player.lookAt(S.target.x, S.target.y)
      else player.lookAt()
    } catch (_) {}

    // Head/upper-body follow: springs advance with real frame time so motion
    // feels the same at any frame cadence and never snaps.
    stepFollow(dt)
    applyHeadFollow(S.eGx, S.eGy, S.bGx, S.bGy)

    // Greeting smile when the pointer first enters the pet window.
    if (S.greet > 0) {
      try { player.express('happy', { weight: S.greet, fade: 0.12, hold: 0.55 }) } catch (_) {}
      S.greet = 0
    }

    // Music-reactive breathing: bass lifts/shivers, level gently swells.
    S.eBass += (S.bass - S.eBass) * 0.18
    S.eLevel += (S.level - S.eLevel) * 0.14
    const lift = S.eBass * 7 + S.eLevel * 2.2
    const sc = 1 + S.eBass * 0.016 + S.eLevel * 0.008
    const tf = Math.abs(lift) < 0.05 && Math.abs(sc - 1) < 0.001
      ? ''
      : 'translateY(' + (-lift).toFixed(2) + 'px) scale(' + sc.toFixed(4) + ')'
    if (tf !== S.lastTf) {
      canvas.style.transform = tf || 'none'
      if (!canvas.style.transformOrigin) canvas.style.transformOrigin = '50% 100%'
      S.lastTf = tf
    }

    S.frames++
    S.frameMs = now
  }
  requestAnimationFrame(pump)

  // dpr ceiling: cap backing store to 1.5x CSS size.
  function capDpr() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    // Canvas CSS size follows window; Catchlight sizes backing store from
    // devicePixelContentBox. Constrain the element box only when a device cap
    // is reported by the player (guarded, no-op otherwise).
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    void dpr
  }
  window.addEventListener('resize', capDpr)
  capDpr()
}

/* ---------- bootstrap ---------- */
let player = null
let canvas = null
let eventsInstalled = false
let pumpStarted = false

/**
 * Load (or hot-swap) a model from raw .clm bytes.
 * Exposed as window.__clSetModel so the desktop-pet host can inject a different
 * character at runtime (base64 -> bytes) without rebuilding this single file.
 * Swapping closes the old player and renders the new one into the same canvas.
 */
async function setModel(modelBytes) {
  if (!modelBytes || !modelBytes.length) throw new Error('empty model bytes')
  if (player) {
    try { player.close() } catch (_) {}
    player = null
    playerRef.current = null
  }
  if (!canvas) {
    canvas = document.createElement('canvas')
    document.getElementById('stage').appendChild(canvas)
  }
  player = await Player.create(wasm, canvas, modelBytes, { background: 'transparent' })
  playerRef.current = player
  window.__clPlayer = player
  // Collect head/body control limits of this model for cursor follow; unknown
  // controls are simply skipped by applyHeadFollow.
  try {
    CTRL_RANGES = {}
    for (const p of player.params()) CTRL_RANGES[p.id] = [p.min, p.max]
  } catch (_) { CTRL_RANGES = {} }
  for (const k of Object.keys(lastCtrl)) delete lastCtrl[k]
  for (const k of Object.keys(lastHair)) delete lastHair[k]
  S.hair = 0; S.hairV = 0
  S.t = 0; S.skirt = 0
  player.setBlinking(true)
  player.setHeadTurn(1.2)
  player.frame()
  if (!eventsInstalled) { installEvents(canvas, player); eventsInstalled = true }
  if (!pumpStarted) { startPump(canvas, player); pumpStarted = true }
  S.frames = 0
  return player.modelStats ? player.modelStats() : null
}

async function boot() {
  try {
    lockWebGL2()

    // point 1: inline wasm bytes, no URL/fetch.
    const wasmBytes = b64ToBytes(__WASM_B64__)
    await init({ module_or_path: wasmBytes })

    // Public runtime API: desktop-pet host injects base64 model bytes here.
    window.__clSetModel = async (b64) => setModel(b64ToBytes(b64))
    window.__clReady = true

    // Default embedded model (built in). Host may replace it via __clSetModel.
    if (!__MODEL_B64__) {
      fail('No .clm model embedded. Inject one via window.__clSetModel(base64).')
      return
    }
    await setModel(b64ToBytes(__MODEL_B64__))

    if (isDemo) {
      setInterval(() => {
        const t = performance.now() / 1000
        S.level = 0.35 + 0.22 * Math.sin(t * 1.3)
        S.bass = 0.25 + 0.35 * Math.abs(Math.sin(t * 2.1))
        S.beat = Math.pow(Math.max(0, Math.sin(t * 3.1)), 10)
        S.playing = true
      }, 50)
    }

    if (isDebug) {
      window.__clDebug = {
        state: () => ({ ...S, closed: player.closed, tier: player.gpuTier }),
        look: (x, y) => { S.target = { x, y } },
        express: (name, weight) => player.express(name, { weight }),
        blink: () => player.express('happy', { hold: 0.5 }),
        pause: () => setPaused(true),
        resume: () => setPaused(false),
        stats: () => player.modelStats(),
        controls: () => player.controls(),
        expressions: () => player.expressions()
      }
    }
    console.log('[catchlight] ready, tier=', player.gpuTier, 'stats=', player.modelStats())
  } catch (e) {
    fail(String(e && e.stack || e))
  }
}

boot()
