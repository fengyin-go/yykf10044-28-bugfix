import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, freshListRows, listRows, resetRows, saveRows } from '@/data/local-store'
import {
  addOfflineWater,
  getOfflineWater,
  listOfflineWater,
  updateOfflineWater,
  type OfflineWaterDraft,
} from '@/data/offline-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { enrichDomainAction, domainFor, validateDomainCreate } from '@/domain'
import {
  COMPANION_CODE_FIELD,
  COMPANION_LITERS_FIELD,
  COMPANION_NOTE_FIELD,
  COMPANION_STATUS_FIELD,
  COMPANION_TIME_FIELD,
  EVIDENCE_FIELD,
  HANDLING_NO_FIELD,
  KIND_FIELD,
  KIND_ACTUAL,
  PLAN_LITERS_FIELD,
  SEEDBED_FIELD,
  dateTextOf,
  nowText,
  parseLiters,
} from '@/domain/water'
import { evaluateCompanion, evaluateSeedbedCompanion, seedbedWaterReport, allSeedbeds } from '@/domain/companion'
import type { CompanionActionResult, CompanionVerdict, WaterActualInput } from './companion-types'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  // 以最新落盘行为准生成内部编号，避免两个标签同时登记时拿到同一个 id。
  const rows = freshListRows(key)
  const createError = validateDomainCreate(key, values, rows)
  if (createError) {
    return { ok: false, message: createError }
  }
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  // 动作基于最新落盘行办理；saveRows 还会按模块合并最新整包，杜绝旧页面整包覆盖。
  const rows = freshListRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const enriched = enrichDomainAction(key, rows[index], action, updated)
  const next = [...rows]
  next[index] = enriched
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}

// ---------------------------------------------------------------------------
// 浇水实做离线补传 + 施肥苗床配套核对
// ---------------------------------------------------------------------------

export type WaterSubmitResult = ActionResult & { rowId?: number; duplicated?: boolean }

/**
 * 按现场办理号幂等补传一条真实浇水实做。
 * 同一办理号重复提交不会新增记录、不会重复计水量；返回已有记录即视为成功。
 */
export function submitWaterActual(input: WaterActualInput): WaterSubmitResult {
  const handlingNo = input.handlingNo?.trim() ?? ''
  const seedbed = input.seedbed?.trim() ?? ''
  const evidence = input.evidence?.trim() ?? ''
  const liters = parseLiters(input.liters)
  if (!handlingNo) {
    return { ok: false, message: '缺少现场办理号，无法把实做与原办理对应起来' }
  }
  if (!seedbed) {
    return { ok: false, message: '缺少苗床编号，浇水结果无法对应到施肥配套的苗床' }
  }
  if (liters === null) {
    return { ok: false, message: '浇水量升必须是大于 0 的数字（A2 实做为 4 升）' }
  }
  if (!evidence) {
    return { ok: false, message: '缺少实做凭据（现场照片/签认单号等），不能确认真实办成' }
  }

  const rows = freshListRows('water')
  const existing = rows.find((row) => String(row[HANDLING_NO_FIELD] ?? '').trim() === handlingNo)
  if (existing) {
    const existingLiters = parseLiters(existing['浇水量升'])
    const sameCore = String(existing[SEEDBED_FIELD] ?? '').trim() === seedbed && existingLiters === liters
    if (!sameCore) {
      return {
        ok: false,
        message: `现场办理号 ${handlingNo} 已对应另一笔实做（苗床 ${existing[SEEDBED_FIELD] ?? '—'}、${existing['浇水量升'] ?? '—'}升），不能用同一编号提交不同结果`,
      }
    }
    return {
      ok: true,
      duplicated: true,
      rowId: Number(existing.id),
      message: `现场办理号 ${handlingNo} 的 ${liters} 升实做已在浇水日志中确认，重复提交已忽略，该苗床用水只计一次`,
    }
  }

  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const occurredAt = input.occurredAt?.trim() ?? ''
  const entry: EntryRow = {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    '浇水日期': input.date?.trim() || dateTextOf(occurredAt),
    [SEEDBED_FIELD]: seedbed,
    [KIND_FIELD]: KIND_ACTUAL,
    [PLAN_LITERS_FIELD]: '',
    '浇水量升': String(liters),
    '浇水方式': input.method?.trim() || '现场实浇',
    '水源类型': input.source?.trim() || '现场水源',
    [HANDLING_NO_FIELD]: handlingNo,
    [EVIDENCE_FIELD]: evidence,
    '实做时间': occurredAt || dateTextOf(occurredAt),
    '操作工人': input.worker?.trim() ?? '',
    '撤销时间': '',
    '撤销说明': '',
    '登记编号': handlingNo,
    '负责人': input.worker?.trim() || '现场工人',
    '附注': `离线手机实做补传，凭据：${evidence}`,
  }
  saveRows('water', [...rows, entry])
  return {
    ok: true,
    rowId: id,
    duplicated: false,
    message: `浇水实做 ${liters} 升已按现场办理号 ${handlingNo} 补传并确认，保留原实做与对应苗床 ${seedbed}`,
  }
}

// 把工人在旧手机上登记的实做先放进离线队列（不进入工作台浇水列表）。
export function recordOfflineWater(input: WaterActualInput): ActionResult & { draftId?: string } {
  const check = submitWaterActualShape(input)
  if (!check.ok) {
    return check
  }
  const draft = addOfflineWater(input)
  return { ok: true, draftId: draft.localId, message: `已记在离线手机（办理号 ${draft.handlingNo}，${String(draft.liters)}升），尚未送出到当前工作台` }
}

function submitWaterActualShape(input: WaterActualInput): ActionResult {
  if (!input.handlingNo?.trim()) return { ok: false, message: '缺少现场办理号' }
  if (!input.seedbed?.trim()) return { ok: false, message: '缺少苗床编号' }
  if (parseLiters(input.liters) === null) return { ok: false, message: '实做升数必须是大于 0 的数字' }
  if (!input.evidence?.trim()) return { ok: false, message: '缺少实做凭据' }
  return { ok: true, message: '' }
}

export function getOfflineWaterList(): OfflineWaterDraft[] {
  return listOfflineWater()
}

/** 把一条离线手机记录补传到工作台；重复补传走幂等逻辑，用水不重复计。 */
export function submitOfflineWater(localId: string): WaterSubmitResult & { draft?: OfflineWaterDraft } {
  const draft = getOfflineWater(localId)
  if (!draft) {
    return { ok: false, message: '离线手机里找不到这条实做记录' }
  }
  const result = submitWaterActual({
    seedbed: draft.seedbed,
    worker: draft.worker,
    liters: draft.liters,
    occurredAt: draft.occurredAt,
    handlingNo: draft.handlingNo,
    evidence: draft.evidence,
    method: draft.method,
    source: draft.source,
    date: draft.date,
  })
  updateOfflineWater(localId, {
    attempts: draft.attempts + 1,
    state: result.ok ? '已补传' : draft.state,
    waterRowId: result.rowId,
    duplicated: result.duplicated,
    message: result.message,
  })
  return { ...result, draft: getOfflineWater(localId) ?? undefined }
}

/** 某个苗床的三类浇水结果汇总（原计划/撤销/真实实做，实做按办理号去重）。 */
export function getWaterSeedbedReports() {
  const waterRows = freshListRows('water')
  return allSeedbeds(waterRows).map((seedbed) => seedbedWaterReport(waterRows, seedbed))
}

/** 面板按苗床直接申请配套核对。 */
export function inspectSeedbedCompanion(seedbed: string): CompanionVerdict {
  return evaluateSeedbedCompanion(freshListRows('water'), seedbed)
}

/** 施肥记录上的「申请苗床配套」：执行核对并把结论写回该施肥行。 */
export function applyFertilizerCompanionCheck(id: number): CompanionActionResult {
  const rows = freshListRows('fertilizer')
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的施肥记录` }
  }
  const verdict = evaluateCompanion(freshListRows('water'), rows[index])
  const updated: EntryRow = {
    ...rows[index],
    [COMPANION_STATUS_FIELD]: verdict.canClose ? '可核销' : '不能结案',
    [COMPANION_CODE_FIELD]: verdict.matched?.handlingNo ?? '',
    [COMPANION_LITERS_FIELD]: verdict.matched ? String(verdict.matched.liters) : '',
    [COMPANION_NOTE_FIELD]: verdict.message,
    [COMPANION_TIME_FIELD]: nowText(),
  }
  const next = [...rows]
  next[index] = updated
  saveRows('fertilizer', next)
  return { ok: true, message: verdict.message, verdict, rowId: id }
}

/**
 * 施肥配套核销结案：只有核对通过（存在撤销前已实做并确认的真实浇水）才允许把施肥置为已确认。
 * 核对不通过时保持原状态，并返回「还不能结案」的具体原因。
 */
export function closeFertilizerCompanion(id: number): CompanionActionResult {
  const rows = freshListRows('fertilizer')
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的施肥记录` }
  }
  const verdict = evaluateCompanion(freshListRows('water'), rows[index])
  if (!verdict.canClose) {
    // 把最新核对结论也落盘，便于重开列表后看到同一结论。
    const blocked: EntryRow = {
      ...rows[index],
      [COMPANION_STATUS_FIELD]: '不能结案',
      [COMPANION_CODE_FIELD]: '',
      [COMPANION_LITERS_FIELD]: '',
      [COMPANION_NOTE_FIELD]: verdict.message,
      [COMPANION_TIME_FIELD]: nowText(),
    }
    const next = [...rows]
    next[index] = blocked
    saveRows('fertilizer', next)
    return { ok: false, message: verdict.message, verdict, rowId: id }
  }
  const updated: EntryRow = {
    ...rows[index],
    status: '已确认',
    pending: false,
    abnormal: false,
    [COMPANION_STATUS_FIELD]: '已核销结案',
    [COMPANION_CODE_FIELD]: verdict.matched?.handlingNo ?? '',
    [COMPANION_LITERS_FIELD]: verdict.matched ? String(verdict.matched.liters) : '',
    [COMPANION_NOTE_FIELD]: verdict.message,
    [COMPANION_TIME_FIELD]: nowText(),
  }
  const next = [...rows]
  next[index] = updated
  saveRows('fertilizer', next)
  return {
    ok: true,
    message: `施肥记录已凭真实浇水结果核销结案：${verdict.message}`,
    verdict,
    rowId: id,
  }
}
