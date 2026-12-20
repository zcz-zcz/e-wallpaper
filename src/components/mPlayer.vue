<template>
  <div>

  </div>
</template>

<script>
export default {
name: '',
components: {},
props: {},
data() {
  return {

  }
},
computed: {},
watch: {},
created() {},
mounted() {},
activited() {},
update() {},
beforeRouteUpdate() {},
methods: {
  init() {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
    const analyser = audioCtx.createAnalyser()
    analyser.fftSize = 256
  },
},
filter: {}
}
</script>

<style lang="less" scoped>

</style>
