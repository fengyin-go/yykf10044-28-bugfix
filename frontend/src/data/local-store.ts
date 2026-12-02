import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'nursery-marker:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readRaw(): Record<string, EntryRow[]> | null {
  if (!hasLocalStorage()) {
    return null
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    return null
  }
  try {
    return JSON.parse(raw) as Record<string, EntryRow[]>
  } catch {
    return null
  }
}

// 示例数据始终作为兜底：新增模块键或旧数据缺键时不会读到 undefined。
function mergeWithSeed(parsed: Record<string, EntryRow[]>): Record<string, EntryRow[]> {
  return { ...clone(SEED_ROWS), ...parsed }
}

function writeRaw(next: Record<string, EntryRow[]>): void {
  if (hasLocalStorage()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

function seedStorage(): Record<string, EntryRow[]> {
  const seeded = clone(SEED_ROWS)
  writeRaw(seeded)
  return seeded
}

let cache: Record<string, EntryRow[]> | null = null
const changeListeners = new Set<() => void>()

function notifyChange(): void {
  changeListeners.forEach((listener) => {
    try {
      listener()
    } catch {
      // 订阅方出错不影响落盘
    }
  })
}

// 跨标签页同步：其它标签写入同一存储键后，本标签的内存镜像立即刷新，
// 避免旧页面继续拿着整包旧快照操作。
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) {
      return
    }
    const parsed = readRaw()
    cache = parsed ? mergeWithSeed(parsed) : cache
    notifyChange()
  })
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    const parsed = readRaw()
    cache = parsed ? mergeWithSeed(parsed) : seedStorage()
  }
  return cache
}

// 放弃内存镜像，从 localStorage 重新读取最新整包数据。
export function refreshRows(): Record<string, EntryRow[]> {
  const parsed = readRaw()
  if (parsed) {
    cache = mergeWithSeed(parsed)
  } else if (cache === null) {
    cache = seedStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

// 动作办理前读取该模块的最新落盘行，降低同模块跨标签互相覆盖的窗口。
export function freshListRows(key: string): EntryRow[] {
  return refreshRows()[key] ?? []
}

// 关键修复：写入单个模块时，先以 localStorage 里的最新整包为基底再替换本模块，
// 而不是把本标签启动时缓存的整包原样写回。这样旧施肥页面的一次保存，
// 不会把另一个标签里较早确认的浇水记录（以及任何其它模块）回滚成草稿。
export function saveRows(key: string, rows: EntryRow[]): void {
  const latest = refreshRows()
  const next = { ...latest, [key]: rows }
  cache = next
  writeRaw(next)
  notifyChange()
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

// 订阅本标签内的数据落盘与跨标签 storage 事件，供面板刷新核对结果。
export function subscribeRows(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => {
    changeListeners.delete(listener)
  }
}
