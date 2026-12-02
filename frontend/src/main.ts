import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/global.css'
import { installDebugApi } from './api/debug'

const app = createApp(App)
app.use(router)
app.mount('#app')

// 本地数据服务同时挂到 window，便于离线场景核对与自动化验收直接驱动同一套业务规则。
installDebugApi()
