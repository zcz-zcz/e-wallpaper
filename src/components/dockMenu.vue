<template>
  <div class="dock-menu">
    <el-row style="padding: 10px;height: 100%;">
      <el-col :span="24" class="sys-part">
        <div class="sys-item" v-for="(item, i) in appList" :key="i">
          <img :src="resolveAppIcon(item.icon, defaultAppIcon)" alt="" class="item-img" @click="handleClick(item)">
        </div>
      </el-col>
    </el-row>
  </div>
</template>

<script>
import gsap from 'gsap'
import { DEFAULT_APP_ICON, resolveAppIcon } from '@/utils/appIcon.js'
export default {
name: 'dockMenu',
components: {},
props: {
  applicationList: {
    type: Array,
    default: () => []
  }
},
data() {
  return {
    appList: [],
    defaultAppIcon: DEFAULT_APP_ICON,
    timer: null,
    _dock: null,
    _onDockMove: null,
    _onDockLeave: null
  }
},
computed: {},
watch: {},
created() {
},
  mounted() {
    const that = this
    let step = 0
    // 必须给延迟：不传第二个参数会以 ~4ms 高频轮询 DOM，直到图标渲染出来为止，
    // 组件重建期间属于纯 CPU 空转。30ms 足够，最多 100 次（step>3000）后放弃。
    that.timer = setInterval(() => {
      step += 30
      that.appList = that.applicationList.filter((item, i) => i <= 16)
      let icons = document.querySelectorAll(".sys-item")
      if (icons.length > 0 || step > 3000) {
        clearInterval(that.timer)
        that.timer = null
        that.init()
      }
    }, 30)
  },
  beforeDestroy() {
    // 应用列表变更会让 HomeView 重建本组件，避免残留轮询定时器与 dock 事件监听
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    if (this._dock && this._onDockMove) this._dock.removeEventListener("mousemove", this._onDockMove)
    if (this._dock && this._onDockLeave) this._dock.removeEventListener("mouseleave", this._onDockLeave)
    this._dock = null
    this._onDockMove = null
    this._onDockLeave = null
  },
activited() {},
update() {},
beforeRouteUpdate() {},
methods: {
  resolveAppIcon,
  init() {
    let icons = document.querySelectorAll(".sys-item");
    let dock = document.querySelector(".sys-part");
    // 组件可能已销毁 / DOM 未就绪，避免持有 null 触发异常
    if (!dock || !icons.length) return
    let firstIcon = icons[0]
    this._dock = dock
    let min = 48; // 40 + margin
    let max = 120;
    let bound = min * Math.PI
    gsap.set(icons, {
      transformOrigin: "50% 120%",  
      height: 40
    })
    gsap.set(dock, {
      position: "relative",  
      height: 60
    })
    // 具名回调并保存引用，beforeDestroy 成对移除
    this._onDockMove = (event) => {
      let offset = dock.getBoundingClientRect().left + firstIcon.offsetLeft;  
      updateIcons(event.clientX - offset);
    }
    this._onDockLeave = () => {
      gsap.to(icons, {
        duration: 0.3,
        scale: 1,
        x: 0
      });
    }
    dock.addEventListener("mousemove", this._onDockMove)
    dock.addEventListener("mouseleave", this._onDockLeave)
    function updateIcons(pointer) {
      for (let i = 0; i < icons.length; i++) {
        let icon = icons[i];        
        let distance = (i * min + min / 2) - pointer;    
        let x = 0;
        let scale = 1;
        if (-bound < distance && distance < bound) {
          let rad = distance / min * 0.5;
          scale = 1 + (max / min - 1) * Math.cos(rad);  
          x = 2 * (max - min) * Math.sin(rad);
        } else {
          x = (-bound < distance ? 2 : -2) * (max - min);    
        }
        gsap.to(icon, {
          duration: 0.3,
          x: x,
          scale: scale
        });    
      }
    }
  },
  handleClick(val) {
    if (val.isUrl) {
      window.electronAPI.shell.openExternal(val.path)
    } else {
      // 直接 openPath 即可启动 .exe/.lnk/.app 等，spawn 无法直接拉起 .lnk 快捷方式
      window.electronAPI.shell.openPath(val.path)
    }
  }
},
filter: {}
}
</script>

<style lang="less" scoped>
.dock-menu {
  width: 100%;
  height: 100%;
  .sys-part {
    height: 100%;
    display: flex;
    justify-content: center;
    .sys-item {
      height: 100%;
      width: 75px;
      text-align: center;
      .item-img {
        cursor: pointer;
        width: 50px;
        height: 50px;
        transition: all 0.5s;
        transform-origin: bottom center;
        border-radius: 50%;
        border: 1px solid #eee;
      }
    }
  }
}
</style>
