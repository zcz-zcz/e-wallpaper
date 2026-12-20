/**
 * 生成授权激活码用的 Ed25519 密钥对。
 *
 * - 私钥 scripts/license-private.pem：只保存在发行方手里，用于签发票；
 *   已加入 .gitignore，绝不随安装包分发（electron-builder.yml 的 files 只含 out/** 与 package.json）。
 * - 公钥 src/main/licenseKeys.js：编译进主进程，用于本地验签；可以随包发布。
 *
 * 用法：
 *   node scripts/gen-license-keys.mjs          首次生成
 *   node scripts/gen-license-keys.mjs --force  覆盖（会让此前发出的所有激活码失效）
 */
import { generateKeyPairSync } from 'node:crypto'
import { writeFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const privateFile = resolve(root, 'scripts', 'license-private.pem')
const publicFile = resolve(root, 'src', 'main', 'licenseKeys.js')

if (existsSync(privateFile) && !process.argv.includes('--force')) {
  console.error('[license] 私钥已存在：' + privateFile)
  console.error('[license] 覆盖会使所有已发放的激活码失效；确需重生成请加 --force')
  process.exit(1)
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
})

writeFileSync(privateFile, privateKey, { encoding: 'utf8', mode: 0o600 })

// 公钥以 PEM 字符串写进一个普通 ESM 模块，主进程直接 import，Vite 会把它打进 bundle。
// 用 JSON.stringify 生成字面量，避免 PEM 里的换行破坏字符串语法。
const source = `/**
 * 授权激活码验签公钥（由 scripts/gen-license-keys.mjs 生成，请勿手改）。
 * 私钥在 scripts/license-private.pem，仅发行方持有，不随安装包发布。
 */
export const PUBLIC_KEY_PEM = ${JSON.stringify(publicKey)}

export default PUBLIC_KEY_PEM
`
writeFileSync(publicFile, source, 'utf8')

console.log('[license] 私钥：' + privateFile)
console.log('[license] 公钥：' + publicFile)
console.log('[license] 密钥对已生成（Ed25519）')
