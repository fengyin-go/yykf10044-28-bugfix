import * as localService from './local-service'
import * as localStore from '@/data/local-store'
import * as offlineStore from '@/data/offline-store'

// 验收/排查用：页面内可通过 window.__nurseryMarker 调用与 UI 完全相同的数据服务。
export function installDebugApi(): void {
  if (typeof window === 'undefined') {
    return
  }
  const api = {
    ...localService,
    ...localStore,
    ...offlineStore,
    version: '2.0.0-water-companion',
  }
  ;(window as unknown as { __nurseryMarker?: typeof api }).__nurseryMarker = api
}
