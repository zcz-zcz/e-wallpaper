// 渲染进程数据层（不依赖任何 Node 内置模块）
// 数据实际存放在主进程管理的 userDataPath/json 下，由主进程读写；
// 渲染进程启动时通过 preload(electronAPI.dbLoadAll) 拉取全部集合到内存缓存，
// 之后 this.mydb('xxx') 的读写都基于该缓存，写操作再通过 electronAPI.dbSave 落盘。
// 这样渲染进程完全不引入 fs / lowdb，避免 Vite 在 dev 下把 fs 替换成浏览器空壳导致白屏。

let cache = {}
let initialized = false

// 启动时由 main.js 调用，拉取全部集合
export async function initDb() {
  try {
    if (window.electronAPI && typeof window.electronAPI.dbLoadAll === 'function') {
      const data = await window.electronAPI.dbLoadAll()
      if (data && typeof data === 'object' && Object.keys(data).length) {
        cache = data
        initialized = true
        return cache
      }
      console.warn('[datastore] dbLoadAll 返回为空，尝试静态资源回退')
    } else {
      console.warn('[datastore] 未找到 electronAPI.dbLoadAll，尝试静态资源回退')
    }
  } catch (e) {
    console.error('[datastore] IPC 加载失败，尝试静态资源回退:', e)
  }

  // 回退：开发环境下 Vite 直接在 /json/ 提供 public/json 静态资源
  try {
    const names = ['sysConfig', 'db']
    const fallback = {}
    await Promise.all(
      names.map(async (n) => {
        try {
          const res = await fetch(`./json/${n}.json`)
          fallback[n] = res.ok ? await res.json() : {}
        } catch {
          fallback[n] = {}
        }
      })
    )
    if (Object.keys(fallback).some((k) => fallback[k] && Object.keys(fallback[k]).length)) {
      console.warn('[datastore] 已通过静态资源回退加载数据')
      cache = fallback
    }
  } catch (e) {
    console.error('[datastore] 静态资源回退失败:', e)
  }

  initialized = true
  if (!cache || !Object.keys(cache).length) {
    console.error('[datastore] 警告：数据层初始化后仍为空，this.mydb(...) 将读不到数据')
  }
  return cache
}

export function isDbReady() {
  return initialized
}

// 重新从主进程拉取磁盘最新配置并替换内存缓存。
// 设置弹窗是 destroy-on-close，每次打开都会重建：借此同步外部（如启动合并逻辑、
// 其它窗口）对配置文件的改动，避免「新增壁纸要重启应用才看得到」。
// 拉取失败时保留现有缓存，绝不清空，防止误写覆盖有效数据。
export async function reloadDb() {
  try {
    if (window.electronAPI && typeof window.electronAPI.dbLoadAll === 'function') {
      const data = await window.electronAPI.dbLoadAll()
      if (data && typeof data === 'object' && Object.keys(data).length) {
        cache = data
        initialized = true
        return cache
      }
    }
  } catch (e) {
    console.warn('[datastore] reloadDb 失败，保留现有缓存:', e)
  }
  return cache
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

// 简单对象匹配（用于 find/remove 的 query）
function matches(item, query) {
  if (!item || typeof item !== 'object') return false
  return Object.keys(query).every((k) => item[k] === query[k])
}

// 构建一个与 lowdb 调用风格兼容的链对象
function makeChain(collection) {
  if (!cache[collection]) cache[collection] = {}
  const root = cache[collection]
  let currentKey = null
  let current = root

  const chain = {
    get(key) {
      currentKey = key
      current = root[key]
      return chain
    },
    find(query) {
      if (Array.isArray(current)) {
        const idx = current.findIndex((el) => matches(el, query))
        if (idx >= 0) current = current[idx]
      }
      return chain
    },
    push(item) {
      if (!Array.isArray(current)) {
        current = []
        if (currentKey) root[currentKey] = current
      }
      current.push(item)
      return chain
    },
    remove(query) {
      if (Array.isArray(current) && currentKey) {
        root[currentKey] = current.filter((el) => !matches(el, query))
        current = root[currentKey]
      }
      return chain
    },
    assign(obj) {
      if (current && typeof current === 'object') {
        Object.assign(current, obj)
      }
      return chain
    },
    // 与 lowdb 的 set 对齐：整体替换集合根上的某个字段
    // （应用列表同步 / 编辑需要按数组整体写回，用 push / remove 表达不了）
    set(key, value) {
      root[key] = value
      current = value
      currentKey = key
      return chain
    },
    value() {
      return clone(current)
    },
    write() {
      // 防止空缓存（如初始化失败）把有效数据覆盖成 {}，造成“死亡螺旋”
      if (!root || (typeof root === 'object' && !Array.isArray(root) && Object.keys(root).length === 0)) {
        console.warn(`[datastore] 跳过写空集合 ${collection}，避免覆盖有效数据`)
        return clone(current)
      }
      if (window.electronAPI && typeof window.electronAPI.dbSave === 'function') {
        window.electronAPI.dbSave(collection, clone(root))
      }
      return clone(current)
    }
  }
  return chain
}

export default {
  install(Vue) {
    // 维持原有 this.mydb('xxx') 的调用方式，组件代码无需改动
    Vue.prototype.mydb = function (collection) {
      return makeChain(collection)
    }
  }
}
