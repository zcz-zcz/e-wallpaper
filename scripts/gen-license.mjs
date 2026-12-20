/**
 * 签发离线激活码（永久授权 / 多席位）。
 *
 * 激活码格式：WW1-<base64url(payload)>.<base64url(Ed25519 签名)>
 * 签名对象是「payload 的 base64url 字符串」原文，避免 JSON 序列化差异导致验签失败。
 *
 * 用法：
 *   node scripts/gen-license.mjs --id WW-2026-0001 --name "示例客户" --seats 3
 *   node scripts/gen-license.mjs --id WW-2026-0002 --expires 2027-12-31
 *
 * 参数：
 *   --id        授权编号（必填，建议唯一）
 *   --name      授权名称 / 客户名
 *   --email     客户邮箱
 *   --seats     可用席位（默认 3）
 *   --expires   到期日期 YYYY-MM-DD；不填即永久有效
 *   --out       把激活码追加写入指定文件（便于批量发放）
 */
import { sign, createPrivateKey } from 'node:crypto'
import { readFileSync, existsSync, appendFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const privateFile = resolve(root, 'scripts', 'license-private.pem')

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const eq = arg.indexOf('=')
    const key = (eq >= 0 ? arg.slice(2, eq) : arg.slice(2)).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    const value = eq >= 0 ? arg.slice(eq + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true')
    out[key] = value
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
if (!args.id) {
  console.error('[license] 缺少 --id，示例：node scripts/gen-license.mjs --id WW-2026-0001 --name 测试客户')
  process.exit(1)
}
if (!existsSync(privateFile)) {
  console.error('[license] 未找到私钥 ' + privateFile + '，请先运行 node scripts/gen-license-keys.mjs')
  process.exit(1)
}

const seats = Math.max(1, Math.min(100, parseInt(args.seats || '3', 10) || 3))
let expiresAt = null
if (args.expires) {
  const ms = Date.parse(args.expires)
  if (!Number.isFinite(ms)) {
    console.error('[license] --expires 日期无效：' + args.expires)
    process.exit(1)
  }
  expiresAt = new Date(ms).toISOString()
}

const payload = {
  v: 1,
  id: String(args.id),
  name: String(args.name || ''),
  email: String(args.email || ''),
  type: 'permanent', // 永久授权；带 expiresAt 时为例外的时间限制授权
  seats,
  issuedAt: new Date().toISOString(),
  expiresAt
}

const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
const privateKey = createPrivateKey(readFileSync(privateFile, 'utf8'))
const sig = sign(null, Buffer.from(payloadB64, 'utf8'), privateKey).toString('base64url')
const code = 'WW1-' + payloadB64 + '.' + sig

console.log(code)
if (args.out) {
  appendFileSync(resolve(root, args.out), `${args.id}\t${code}\n`, 'utf8')
  console.error('[license] 已追加写入 ' + args.out)
}
