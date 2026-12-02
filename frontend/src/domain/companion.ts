import type { EntryRow } from '@/data/types'
import type { CompanionVerdict, SeedbedWaterReport, WaterEvidence } from '@/api/companion-types'
import {
  EVIDENCE_FIELD,
  HANDLING_NO_FIELD,
  OCCURRED_AT_FIELD,
  PLAN_LITERS_FIELD,
  REVOKED_AT_FIELD,
  SEEDBED_FIELD,
  WORKER_FIELD,
  isActualRow,
  isPlanRow,
  parseBusinessTime,
  parseLiters,
  textOf,
} from './water'

// 施肥配套核对的业务规则集中在这里，local-service 与页面都只调用这里的纯函数。
//
// 三条不可绕过的核对口径：
// 1. 计划用水只是计划：没有带办理号/凭据且已确认的真实实做，就不能供施肥核销。
// 2. 撤销后才发生的实做，不能回头冒充已撤销原计划项的执行结果。
// 3. 同一现场办理号的重复提交只算一次用水（聚合按办理号去重）。

function roundLiters(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function buildEvidence(row: EntryRow, revokedAt: number | null, revokedAtText?: string): WaterEvidence | null {
  const handlingNo = textOf(row, HANDLING_NO_FIELD)
  const liters = parseLiters(row['浇水量升'])
  if (!handlingNo || liters === null) {
    return null
  }
  const occurredAt = textOf(row, OCCURRED_AT_FIELD) || String(row['浇水日期'] ?? '')
  const occurredTime = parseBusinessTime(occurredAt)
  const evidence: WaterEvidence = {
    rowId: Number(row.id) || 0,
    handlingNo,
    seedbed: textOf(row, SEEDBED_FIELD),
    liters,
    occurredAt,
    occurredTime,
    evidence: textOf(row, EVIDENCE_FIELD),
    worker: textOf(row, WORKER_FIELD),
    status: String(row.status ?? ''),
    eligible: true,
    revokedAt,
    revokedAtText,
  }
  if (row.status !== '已确认') {
    evidence.eligible = false
    evidence.ineligibleReason = `实做记录状态为「${row.status}」，尚未确认，不能作为浇水确认结果`
    return evidence
  }
  if (!evidence.evidence) {
    evidence.eligible = false
    evidence.ineligibleReason = '缺少实做凭据，无法证明真实办过，不能供施肥核销'
    return evidence
  }
  if (revokedAt !== null && occurredTime !== null && occurredTime > revokedAt) {
    evidence.eligible = false
    evidence.ineligibleReason = `实做时间（${occurredAt}）晚于计划撤销时间（${revokedAtText ?? ''}），不能凭已撤销的旧计划冒充原项`
  }
  return evidence
}

/** 汇总某个苗床的计划、撤销与真实实做三类结果。 */
export function seedbedWaterReport(waterRows: EntryRow[], seedbed: string): SeedbedWaterReport {
  const target = seedbed.trim()
  const rows = waterRows.filter((row) => textOf(row, SEEDBED_FIELD) === target)
  const plans = rows.filter(isPlanRow).filter((row) => row.status !== '已撤回')
  const revokedPlans = rows.filter(isPlanRow).filter((row) => row.status === '已撤回')

  const plannedLiters = roundLiters(
    plans.reduce((sum, row) => sum + (parseLiters(row[PLAN_LITERS_FIELD]) ?? 0), 0),
  )
  const revokedPlannedLiters = roundLiters(
    revokedPlans.reduce((sum, row) => sum + (parseLiters(row[PLAN_LITERS_FIELD]) ?? 0), 0),
  )

  // 该苗床最早的撤销时间：撤销之后发生的实做不能再挂到被撤的原计划上。
  const revocationTimes = revokedPlans
    .map((row) => ({ time: parseBusinessTime(row[REVOKED_AT_FIELD]), text: textOf(row, REVOKED_AT_FIELD) }))
    .filter((item): item is { time: number; text: string } => item.time !== null)
    .sort((a, b) => a.time - b.time)
  const earliestRevocation = revocationTimes[0] ?? null

  // 显式实做行 + 带办理号的已确认行都视为真实实做；按办理号去重。
  const evidenceByCode = new Map<string, WaterEvidence>()
  for (const row of rows) {
    const looksLikeActual = isActualRow(row) || (textOf(row, HANDLING_NO_FIELD) && parseLiters(row['浇水量升']) !== null)
    if (!looksLikeActual) {
      continue
    }
    const evidence = buildEvidence(row, earliestRevocation?.time ?? null, earliestRevocation?.text)
    if (!evidence) {
      continue
    }
    const existing = evidenceByCode.get(evidence.handlingNo)
    if (!existing || (evidence.eligible && !existing.eligible)) {
      evidenceByCode.set(evidence.handlingNo, evidence)
    }
  }

  const evidenceList = [...evidenceByCode.values()].sort((a, b) => (a.occurredTime ?? 0) - (b.occurredTime ?? 0))
  const actualLiters = roundLiters(evidenceList.reduce((sum, item) => sum + item.liters, 0))
  const eligibleLiters = roundLiters(
    evidenceList.filter((item) => item.eligible).reduce((sum, item) => sum + item.liters, 0),
  )

  return {
    seedbed: target,
    plannedLiters,
    revokedPlannedLiters,
    actualLiters,
    eligibleLiters,
    evidence: evidenceList,
    plans,
    revokedPlans,
  }
}

export function allSeedbeds(waterRows: EntryRow[]): string[] {
  const set = new Set<string>()
  for (const row of waterRows) {
    const seedbed = textOf(row, SEEDBED_FIELD)
    if (seedbed) {
      set.add(seedbed)
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

function formatEvidence(evidence: WaterEvidence): string {
  return `办理号 ${evidence.handlingNo}：真实浇水 ${evidence.liters} 升（苗床 ${evidence.seedbed}，实做时间 ${evidence.occurredAt || '未记录'}，凭据 ${evidence.evidence}${evidence.worker ? `，工人 ${evidence.worker}` : ''}）`
}

/** 以一条施肥记录为锚点，核对其苗床是否具备可核销的真实浇水结果。 */
export function evaluateCompanion(waterRows: EntryRow[], fertilizerRow: EntryRow | undefined): CompanionVerdict {
  const checkedAt = new Date().toISOString()
  const seedbed = fertilizerRow ? textOf(fertilizerRow, SEEDBED_FIELD) : ''
  if (!seedbed) {
    return {
      ok: true,
      canClose: false,
      seedbed: '',
      message: '施肥记录未填写苗床编号，无法办理对应苗床的浇水配套，请先在施肥记录上补全苗床。',
      blockers: ['缺少苗床编号'],
      checkedAt,
    }
  }

  const report = seedbedWaterReport(waterRows, seedbed)
  const blockers: string[] = []
  const eligible = report.evidence.filter((item) => item.eligible)
  const preferredCode = fertilizerRow ? textOf(fertilizerRow, '配套浇水号') : ''
  const matched = (preferredCode && eligible.find((item) => item.handlingNo === preferredCode)) || eligible[0]

  if (matched) {
    return {
      ok: true,
      canClose: true,
      seedbed,
      matched,
      report,
      blockers,
      checkedAt,
      message: `苗床 ${seedbed} 配套核对通过：施肥只能使用这份真实浇水结果——${formatEvidence(matched)}；`
        + `它早于（或无）计划撤销，未使用任何计划用量。该施肥项可以核销结案，用水量按办理号仅计 ${matched.liters} 升。`,
    }
  }

  if (report.evidence.length === 0) {
    if (report.revokedPlans.length > 0) {
      blockers.push('原计划用水已撤销且没有补传真实实做')
      return {
        ok: true,
        canClose: false,
        seedbed,
        report,
        blockers,
        checkedAt,
        message: `苗床 ${seedbed} 的一项计划用水已在原登记撤销（撤销计划 ${report.revokedPlannedLiters} 升），`
          + '但工作台还没有带现场办理号与凭据、且已确认的真实浇水实做。'
          + '当前未实际用水的计划不能供施肥核销，迟到的实做补传前，这项配套确实还不能结案。',
      }
    }
    if (report.plans.length > 0) {
      blockers.push('只有计划用水，没有真实实做')
      return {
        ok: true,
        canClose: false,
        seedbed,
        report,
        blockers,
        checkedAt,
        message: `苗床 ${seedbed} 目前只有计划用水（${report.plannedLiters} 升），没有已确认的真实浇水实做；`
          + '计划不能供施肥核销，本项配套暂不能结案。',
      }
    }
    blockers.push('该苗床没有任何浇水记录')
    return {
      ok: true,
      canClose: false,
      seedbed,
      report,
      blockers,
      checkedAt,
      message: `苗床 ${seedbed} 查不到浇水记录，无法办理施肥配套，本项暂不能结案。`,
    }
  }

  // 有实做但全部不合格：把每条原因如实列出（撤销后实做 / 未确认 / 缺凭据）。
  for (const item of report.evidence) {
    if (!item.eligible && item.ineligibleReason) {
      blockers.push(item.ineligibleReason)
    }
  }
  return {
    ok: true,
    canClose: false,
    seedbed,
    report,
    blockers,
    checkedAt,
    message: `苗床 ${seedbed} 虽有迟到的浇水实做，但不能作为原计划项的配套凭据：${blockers.join('；')}。`
      + '撤销后才开始的用水不能凭旧计划冒充原项，本项配套暂不能结案。',
  }
}

/** 按苗床直接核对（面板上的「申请该苗床配套」入口）。 */
export function evaluateSeedbedCompanion(waterRows: EntryRow[], seedbed: string): CompanionVerdict {
  const pseudoFertilizer = { [SEEDBED_FIELD]: seedbed } as unknown as EntryRow
  return evaluateCompanion(waterRows, pseudoFertilizer)
}
