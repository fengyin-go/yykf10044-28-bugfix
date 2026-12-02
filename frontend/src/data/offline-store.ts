// 离线手机待补传队列：工人在田间旧手机上记下的实做浇水先留在这里，
// 尚未送到当前工作台的浇水日志，因此工作台列表在补传前看不到这条实做。
import type { WaterActualInput } from '@/api/companion-types'

const OUTBOX_KEY = 'nursery-marker:offline-water-outbox'

export type OfflineWaterDraft = WaterActualInput & {
  localId: string
  createdAt: string
  state: '待补传' | '已补传'
  attempts: number
  waterRowId?: number
  duplicated?: boolean
  message?: string
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function hasStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readOutbox(): OfflineWaterDraft[] {
  if (!hasStorage()) {
    return []
  }
  const raw = window.localStorage.getItem(OUTBOX_KEY)
  if (!raw) {
    return []
  }
  try {
    const parsed = JSON.parse(raw) as OfflineWaterDraft[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

let outboxCache: OfflineWaterDraft[] | null = null
const listeners = new Set<() => void>()

function persist(rows: OfflineWaterDraft[]): void {
  outboxCache = rows
  if (hasStorage()) {
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(rows))
  }
  listeners.forEach((fn) => {
    try {
      fn()
    } catch {
      // 订阅方异常不影响队列落盘
    }
  })
}

export function listOfflineWater(): OfflineWaterDraft[] {
  if (outboxCache === null) {
    outboxCache = readOutbox()
  }
  return clone(outboxCache)
}

export function addOfflineWater(input: WaterActualInput): OfflineWaterDraft {
  const rows = listOfflineWater()
  const draft: OfflineWaterDraft = {
    ...input,
    handlingNo: input.handlingNo.trim(),
    seedbed: input.seedbed.trim(),
    evidence: input.evidence.trim(),
    worker: input.worker?.trim() ?? '',
    liters: String(input.liters).trim(),
    localId: `offline-water-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    state: '待补传',
    attempts: 0,
  }
  persist([...rows, draft])
  return clone(draft)
}

export function updateOfflineWater(localId: string, patch: Partial<OfflineWaterDraft>): OfflineWaterDraft | null {
  const rows = listOfflineWater()
  const index = rows.findIndex((item) => item.localId === localId)
  if (index < 0) {
    return null
  }
  const updated: OfflineWaterDraft = { ...rows[index], ...patch }
  const next = [...rows]
  next[index] = updated
  persist(next)
  return clone(updated)
}

export function getOfflineWater(localId: string): OfflineWaterDraft | null {
  return listOfflineWater().find((item) => item.localId === localId) ?? null
}

export function offlineStorageKey(): string {
  return OUTBOX_KEY
}

export function subscribeOfflineWater(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
