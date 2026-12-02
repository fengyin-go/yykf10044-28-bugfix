import type { EntryRow } from '@/data/types'

/** 离线手机 / 补传提交的一条真实浇水实做。 */
export type WaterActualInput = {
  /** 苗床编号，例如 A2 —— 浇水与施肥配套核对的共同锚点 */
  seedbed: string
  /** 实做工人，例如 A2 片区工人 */
  worker?: string
  /** 实做水量（升），场景中为 4 */
  liters: number | string
  /** 实做时间，支持 'YYYY-MM-DD' 或 'YYYY-MM-DD HH:mm' */
  occurredAt?: string
  /** 现场办理号：离线办理留下的唯一凭据号，也是重复提交的幂等键 */
  handlingNo: string
  /** 实做凭据：照片/签认/凭证编号等 */
  evidence: string
  /** 浇水方式（可选） */
  method?: string
  /** 水源类型（可选） */
  source?: string
  /** 浇水日期（可选，缺省从实做时间截取） */
  date?: string
}

export type WaterEvidence = {
  rowId: number
  handlingNo: string
  seedbed: string
  liters: number
  occurredAt: string
  occurredTime: number | null
  evidence: string
  worker: string
  status: string
  /** 是否可作为撤销前原计划项的真实实做凭据 */
  eligible: boolean
  ineligibleReason?: string
  revokedAt: number | null
  revokedAtText?: string
}

export type SeedbedWaterReport = {
  seedbed: string
  /** 仍有效的计划用水合计（升），只是计划，不是已用水 */
  plannedLiters: number
  /** 已撤销计划用水合计（升） */
  revokedPlannedLiters: number
  /** 真实实做合计（升），按现场办理号去重，重复提交只计一次 */
  actualLiters: number
  /** 其中可用于原计划/施肥核销的实做合计 */
  eligibleLiters: number
  /** 按办理号去重后的真实实做记录 */
  evidence: WaterEvidence[]
  plans: EntryRow[]
  revokedPlans: EntryRow[]
}

export type CompanionVerdict = {
  /** 核对动作本身是否执行成功 */
  ok: boolean
  /** 是否具备施肥核销/结案条件 */
  canClose: boolean
  seedbed: string
  message: string
  matched?: WaterEvidence
  report?: SeedbedWaterReport
  blockers: string[]
  checkedAt: string
}

export type CompanionActionResult = {
  ok: boolean
  message: string
  verdict?: CompanionVerdict
  rowId?: number
  duplicated?: boolean
}
