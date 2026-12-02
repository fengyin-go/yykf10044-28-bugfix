import type { EntryRow } from '@/data/types'

export const MODULE = 'water'
export const ENTITY = '浇水日志'
export const NAME = '浇水日志'
export const OPERATION_TERM = "确认浇水"
export const FIELDS = [
  "浇水日期",
  "苗床编号",
  "记录类别",
  "计划用量升",
  "浇水量升",
  "浇水方式",
  "水源类型",
  "现场办理号",
  "实做凭据",
  "实做时间",
  "操作工人",
  "撤销时间",
  "撤销说明",
  "登记编号",
  "负责人",
  "附注",
]
export const REQUIRED_FIELDS = ["浇水日期", "浇水量升", "浇水方式"]
// 筛选栏与登记弹窗的必填项仍沿用原有业务约定，不随列顺序变化。
export const FILTER_FIELDS = ["浇水日期", "苗床编号", "记录类别", "现场办理号"]
export const CREATE_REQUIRED_FIELDS = ["浇水日期", "浇水量升", "浇水方式"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = { "确认浇水": "已确认", "提交确认": "待确认", "撤回记录": "已撤回" }

// 苗床配套与离线补传使用的字段名集中在此，页面与服务共用同一套键。
export const SEEDBED_FIELD = '苗床编号'
export const KIND_FIELD = '记录类别'
export const KIND_PLAN = '计划用水'
export const KIND_ACTUAL = '实做浇水'
export const PLAN_LITERS_FIELD = '计划用量升'
export const ACTUAL_LITERS_FIELD = '浇水量升'
export const HANDLING_NO_FIELD = '现场办理号'
export const EVIDENCE_FIELD = '实做凭据'
export const OCCURRED_AT_FIELD = '实做时间'
export const WORKER_FIELD = '操作工人'
export const REVOKED_AT_FIELD = '撤销时间'
export const REVOKE_NOTE_FIELD = '撤销说明'
export const COMPANION_STATUS_FIELD = '配套状态'
export const COMPANION_CODE_FIELD = '配套浇水号'
export const COMPANION_LITERS_FIELD = '配套水量升'
export const COMPANION_NOTE_FIELD = '核对说明'
export const COMPANION_TIME_FIELD = '核对时间'

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

/**
 * 通用登记入口也要守住办理号唯一：同一现场办理号重复登记时直接拒绝，
 * 避免绕过补传服务的路径产生第二笔、导致用水重复累计。
 */
export function validateCreate(values: Record<string, string>, rows: EntryRow[]): string | null {
  const code = values[HANDLING_NO_FIELD]?.trim()
  if (code) {
    const duplicate = rows.find((row) => textOf(row, HANDLING_NO_FIELD) === code)
    if (duplicate) {
      return `现场办理号 ${code} 已存在于浇水日志（内部编号 #${duplicate.id}，状态「${duplicate.status}」），重复提交已忽略，用水只计一次`
    }
  }
  return null
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function textOf(row: EntryRow, field: string): string {
  return String(row[field] ?? '').trim()
}

export function rowSeedbed(row: EntryRow): string {
  return textOf(row, SEEDBED_FIELD)
}

/** 显式标记为「计划用水」的登记行；没有类别标记的旧示例记录按普通日志处理。 */
export function isPlanRow(row: EntryRow): boolean {
  return textOf(row, KIND_FIELD) === KIND_PLAN
}

/** 显式标记为「实做浇水」的行（离线补传 / 现场实做）。 */
export function isActualRow(row: EntryRow): boolean {
  return textOf(row, KIND_FIELD) === KIND_ACTUAL
}

export function parseLiters(value: unknown): number | null {
  const text = String(value ?? '').trim()
  if (!text) {
    return null
  }
  const number = Number(text.replace(/[^\d.]/g, ''))
  return Number.isFinite(number) && number > 0 ? number : null
}

/**
 * 解析业务时间：支持 'YYYY-MM-DD' 与 'YYYY-MM-DD HH:mm[:ss]'。
 * 纯日期按当地零点处理，保证「实做日期早于撤销日期」这类核对可比较。
 */
export function parseBusinessTime(value: unknown): number | null {
  const text = String(value ?? '').trim()
  if (!text) {
    return null
  }
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/)
  if (match) {
    const [, year, month, day, hour = '0', minute = '0', second = '0'] = match
    return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)).getTime()
  }
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}

export function nowText(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function dateTextOf(value: unknown): string {
  const text = String(value ?? '').trim()
  return text.slice(0, 10) || nowText().slice(0, 10)
}

/**
 * 动作落盘前的领域补强：撤销计划用水时记下撤销时间与说明，
 * 让「撤销」成为可与迟到实做分别核对的独立结果。
 */
export function enrichAction(row: EntryRow, action: string, updated: EntryRow): EntryRow {
  if (action.includes('撤回') || action.includes('撤销')) {
    return {
      ...updated,
      [REVOKED_AT_FIELD]: textOf(updated, REVOKED_AT_FIELD) || nowText(),
      [REVOKE_NOTE_FIELD]: textOf(updated, REVOKE_NOTE_FIELD)
        || (isPlanRow(row) ? '管理员在原登记撤掉该项计划用水' : '管理员撤回该浇水记录'),
    }
  }
  return updated
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
