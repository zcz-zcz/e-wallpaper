<template>
  <div class="license-gate">
    <div class="license-card">
      <div class="license-mark">W</div>
      <h1 class="license-title">{{ $t('license.gate.title') }}</h1>
      <p class="license-subtitle">{{ $t('license.gate.subtitle') }}</p>

      <div class="license-input-wrap">
        <el-input
          v-model="code"
          type="textarea"
          :rows="3"
          :disabled="activating"
          :placeholder="$t('license.gate.placeholder')"
          spellcheck="false"
          autocomplete="off"
          resize="none"
        ></el-input>
      </div>

      <div v-if="errorMsg" class="license-error">
        <i class="el-icon-warning-outline"></i><span>{{ errorMsg }}</span>
      </div>

      <el-button
        class="license-submit"
        type="primary"
        :loading="activating"
        :disabled="!code.trim()"
        @click="onActivate"
      >{{ $t('license.gate.button') }}</el-button>

      <div class="license-device">
        <span>{{ $t('license.gate.device') }}</span>
        <code>{{ status.deviceId || '—' }}</code>
        <span class="license-copy" @click="copyDevice">{{ $t('license.gate.copy') }}</span>
      </div>
      <p class="license-footnote">{{ $t('license.gate.footnote') }}</p>
    </div>
  </div>
</template>

<script>
import { broadcastLicense } from '@/utils/licenseState.js'

const ERROR_KEYS = {
  'invalid-format': 'license.error.invalidFormat',
  'bad-signature': 'license.error.badSignature',
  'unsupported-version': 'license.error.unsupportedVersion',
  'unsupported-type': 'license.error.unsupportedType',
  'invalid-seats': 'license.error.invalidSeats',
  expired: 'license.error.expired',
  'seats-full': 'license.error.seatsFull'
}

export default {
  name: 'LicenseGate',
  props: {
    status: { type: Object, default: () => ({}) }
  },
  data() {
    return {
      code: '',
      activating: false,
      errorMsg: ''
    }
  },
  methods: {
    async onActivate() {
      const code = (this.code || '').trim()
      if (!code || this.activating) return
      this.activating = true
      this.errorMsg = ''
      try {
        const api = window.electronAPI
        if (!api || typeof api.licenseActivate !== 'function') {
          this.errorMsg = this.$t('license.error.unknown')
          return
        }
        const result = await api.licenseActivate(code)
        if (result && result.ok) {
          broadcastLicense(result)
          this.$toast.success(this.$t('license.toast.activated'))
          this.$emit('activated', result)
        } else {
          const key = ERROR_KEYS[(result && result.errorCode) || ''] || 'license.error.unknown'
          this.errorMsg = this.$t(key)
        }
      } catch (e) {
        this.errorMsg = this.$t('license.error.unknown')
      } finally {
        this.activating = false
      }
    },
    async copyDevice() {
      const id = (this.status && this.status.deviceId) || ''
      if (!id) return
      try {
        await navigator.clipboard.writeText(id)
        this.$toast.success(this.$t('license.toast.deviceCopied'))
      } catch (_e) {
        this.$toast.warning(this.$t('license.toast.deviceCopyFailed'))
      }
    }
  }
}
</script>

<style lang="less" scoped>
.license-gate {
  position: fixed;
  inset: 0;
  z-index: 100000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  box-sizing: border-box;
  background:
    radial-gradient(1100px 620px at 22% 18%, rgba(59, 92, 168, 0.55), transparent 68%),
    radial-gradient(900px 600px at 82% 82%, rgba(112, 66, 152, 0.45), transparent 70%),
    linear-gradient(145deg, #111827, #0b1220 58%, #070b14);
}

.license-card {
  width: 100%;
  max-width: 460px;
  padding: 38px 40px 30px;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(26px) saturate(140%);
  -webkit-backdrop-filter: blur(26px) saturate(140%);
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  text-align: center;
  color: #f3f5f9;
}

.license-mark {
  width: 58px;
  height: 58px;
  margin: 0 auto 18px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -1px;
  color: #fff;
  background: linear-gradient(135deg, #4f8cff, #8b5cf6);
  box-shadow: 0 10px 26px rgba(79, 140, 255, 0.45);
}

.license-title {
  margin: 0;
  font-size: 23px;
  font-weight: 700;
  letter-spacing: 0.4px;
}

.license-subtitle {
  margin: 10px 0 24px;
  font-size: 13px;
  line-height: 1.7;
  color: rgba(235, 240, 250, 0.72);
}

.license-input-wrap {
  text-align: left;
  /deep/ .el-textarea__inner {
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
    font-size: 12px;
    line-height: 1.6;
    color: #e8edf7;
    background: rgba(7, 12, 22, 0.55);
    border-color: rgba(255, 255, 255, 0.2);
    border-radius: 10px;
    padding: 10px 12px;
    word-break: break-all;
    &::placeholder { color: rgba(220, 228, 242, 0.38); }
    &:focus { border-color: #4f8cff; }
  }
}

.license-error {
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  gap: 7px;
  text-align: left;
  font-size: 12px;
  line-height: 1.5;
  color: #ffc4c4;
  background: rgba(240, 68, 56, 0.16);
  border: 1px solid rgba(240, 68, 56, 0.32);
  i { font-size: 15px; flex: 0 0 auto; }
}

.license-submit {
  width: 100%;
  height: 40px;
  margin-top: 18px;
  border: none;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 1px;
  background: linear-gradient(135deg, #3f7df0, #7c4de0);
  &:hover { background: linear-gradient(135deg, #518bf5, #8b5cf6); }
}

.license-device {
  margin-top: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11px;
  color: rgba(226, 233, 245, 0.6);
  code {
    font-family: 'SFMono-Regular', Consolas, monospace;
    color: rgba(226, 233, 245, 0.9);
    background: rgba(255, 255, 255, 0.09);
    padding: 3px 7px;
    border-radius: 5px;
  }
}

.license-copy {
  cursor: pointer;
  color: #7fb0ff;
  &:hover { text-decoration: underline; }
}

.license-footnote {
  margin: 16px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: rgba(226, 233, 245, 0.42);
}
</style>
