// 按 name+path 对背景列表去重，保留首次出现项；若后续重复副本中任一被勾选 / 收藏，
// 则继承到保留项（保证当前壁纸与自动切换列表不会因去重而丢失状态）。
// 用于根治多实例并发写入 / 历史残留导致的「背景重复」问题。
export function dedupeBgList(list) {
  const arr = Array.isArray(list) ? list : []
  const seen = new Map()
  const out = []
  for (const it of arr) {
    const k = ((it && it.name) || '') + '|' + ((it && it.path) || '')
    if (seen.has(k)) {
      const kept = seen.get(k)
      if (it && it.checked && !(kept && kept.checked)) kept.checked = true
      if (it && it.favorite && !(kept && kept.favorite)) kept.favorite = true
      continue
    }
    seen.set(k, it)
    out.push(it)
  }
  return out
}
