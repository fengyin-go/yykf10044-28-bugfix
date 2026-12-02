import type { EntryRow } from '@/data/types'
import * as plot from './plot'
import * as seedling from './seedling'
import * as growth from './growth'
import * as pest from './pest'
import * as soil from './soil'
import * as photo from './photo'
import * as water from './water'
import * as fertilizer from './fertilizer'
import * as transplant from './transplant'
import * as death from './death'
import * as species from './species'
import * as supplier from './supplier'
import * as zone from './zone'
import * as climate from './climate'
import * as pruning from './pruning'
import * as stake from './stake'
import * as mulch from './mulch'
import * as root from './root'
import * as canopy from './canopy'
import * as seed from './seed'

const DOMAINS = {
  plot,
  seedling,
  growth,
  pest,
  soil,
  photo,
  water,
  fertilizer,
  transplant,
  death,
  species,
  supplier,
  zone,
  climate,
  pruning,
  stake,
  mulch,
  root,
  canopy,
  seed,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}

/**
 * 动作落盘前的领域补强钩子（可选）。
 * 共享服务只负责状态流转与持久化，模块特有的字段留痕（如浇水撤销时间）在这里处理。
 */
export function enrichDomainAction(
  key: string,
  row: EntryRow,
  action: string,
  updated: EntryRow,
): EntryRow {
  const domain = domainFor(key) as {
    enrichAction?: (row: EntryRow, action: string, updated: EntryRow) => EntryRow
  }
  return typeof domain.enrichAction === 'function' ? domain.enrichAction(row, action, updated) : updated
}

/**
 * 登记前的领域级重复/一致性校验（可选钩子）。
 * 返回非空字符串表示拒绝登记的原因；返回 null 表示通过。
 */
export function validateDomainCreate(
  key: string,
  values: Record<string, string>,
  rows: EntryRow[],
): string | null {
  const domain = domainFor(key) as {
    validateCreate?: (values: Record<string, string>, rows: EntryRow[]) => string | null
  }
  return typeof domain.validateCreate === 'function' ? domain.validateCreate(values, rows) : null
}
