<template>
  <section class="workflow-card" data-testid="fertilizer-workflow">
    <header class="workflow-head">
      <div>
        <h3>苗床配套 · 浇水核销核对</h3>
        <p class="workflow-hint">
          施肥记录按<strong>苗床编号</strong>申请浇水配套。系统只承认<strong>撤销前已经实做、带现场办理号与凭据且已确认</strong>的真实浇水；
          未实际用水的计划不能核销，撤销后才开始的用水不能冒充原项，同一办理号的 4 升不会重复计。
        </p>
      </div>
    </header>

    <form class="companion-form" @submit.prevent="checkSeedbed" data-testid="companion-form">
      <label class="wf-field">
        <span>申请配套的苗床编号</span>
        <input v-model="seedbed" data-testid="companion-seedbed" placeholder="例如 A2" />
      </label>
      <button class="btn primary" data-testid="companion-check-seedbed" type="submit" :disabled="checking">
        {{ checking ? '核对中…' : '实际申请该苗床配套核对' }}
      </button>
    </form>

    <div v-if="verdict" class="verdict-box" :class="verdict.canClose ? 'ok' : 'block'" data-testid="companion-verdict">
      <p class="verdict-title">
        {{ verdict.canClose ? '核对通过：可以核销结案' : '核对结果：这项确实还不能结案' }}
        <span class="verdict-seedbed">苗床 {{ verdict.seedbed || '（未填写）' }}</span>
      </p>
      <p class="verdict-message" data-testid="companion-message">{{ verdict.message }}</p>
      <dl v-if="verdict.matched" class="matched-grid" data-testid="companion-matched">
        <dt>现场办理号</dt><dd data-testid="matched-handling-no">{{ verdict.matched.handlingNo }}</dd>
        <dt>真实浇水量</dt><dd data-testid="matched-liters">{{ verdict.matched.liters }} 升</dd>
        <dt>实做时间</dt><dd>{{ verdict.matched.occurredAt || '—' }}</dd>
        <dt>实做凭据</dt><dd>{{ verdict.matched.evidence }}</dd>
        <dt>操作工人</dt><dd>{{ verdict.matched.worker || '—' }}</dd>
      </dl>
      <ul v-if="verdict.blockers.length" class="blocker-list" data-testid="companion-blockers">
        <li v-for="(blocker, index) in verdict.blockers" :key="index">{{ blocker }}</li>
      </ul>
    </div>

    <h4 class="report-title">本页施肥记录的配套状态</h4>
    <div class="table-scroll">
      <table class="data-table" data-testid="fertilizer-companion-list">
        <thead>
          <tr>
            <th>内部编号</th>
            <th>登记编号</th>
            <th>苗床</th>
            <th>施肥状态</th>
            <th>配套状态</th>
            <th>配套浇水号 / 水量</th>
            <th>核对说明</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in seedbedFertilizers" :key="String(row.id)" :data-testid="`fert-companion-row-${row.id}`">
            <td>#{{ row.id }}</td>
            <td>{{ row['登记编号'] ?? '—' }}</td>
            <td>{{ row['苗床编号'] || '—' }}</td>
            <td>{{ row.status }}</td>
            <td>
              <span :class="statusClass(String(row['配套状态'] ?? ''))">{{ row['配套状态'] || '未核对' }}</span>
            </td>
            <td>
              <template v-if="row['配套浇水号']">
                {{ row['配套浇水号'] }} · {{ row['配套水量升'] }}升
              </template>
              <span v-else class="muted">—</span>
            </td>
            <td class="note-cell">{{ row['核对说明'] || '—' }}</td>
          </tr>
          <tr v-if="!seedbedFertilizers.length">
            <td colspan="7" class="empty-state">还没有填写苗床编号的施肥记录。</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { inspectSeedbedCompanion, listEntries } from '@/api/local-service'
import { subscribeRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type { CompanionVerdict } from '@/api/companion-types'

const seedbed = ref('A2')
const checking = ref(false)
const verdict = ref<CompanionVerdict | null>(null)
const fertilizers = ref<EntryRow[]>([])
let unsubscribeRows: (() => void) | null = null

const seedbedFertilizers = computed(() =>
  fertilizers.value.filter((row) => String(row['苗床编号'] ?? '').trim() !== ''),
)

async function refreshFertilizers() {
  const payload = await listEntries('fertilizer')
  fertilizers.value = payload.items
}

function checkSeedbed() {
  checking.value = true
  try {
    verdict.value = inspectSeedbedCompanion(seedbed.value)
  } finally {
    checking.value = false
  }
}

function statusClass(status: string): string {
  if (status === '可核销' || status === '已核销结案') return 'verdict-ok'
  if (status === '不能结案') return 'verdict-block'
  return 'muted'
}

onMounted(() => {
  void refreshFertilizers()
  unsubscribeRows = subscribeRows(() => {
    void refreshFertilizers()
  })
})

onUnmounted(() => {
  unsubscribeRows?.()
})
</script>

<style scoped>
.workflow-card {
  margin: 18px 0 8px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
}
.workflow-head h3 { margin: 0 0 6px; font-size: 17px; color: #173c32; }
.workflow-hint { margin: 0 0 14px; font-size: 13px; color: var(--muted); line-height: 1.7; }
.companion-form { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; padding: 14px; background: #f6f8f4; border: 1px dashed #9eafa4; border-radius: 10px; }
.wf-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); min-width: 260px; flex: 1; }
.wf-field input { font: inherit; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; }
.verdict-box { margin-top: 14px; border-radius: 10px; padding: 14px 16px; border: 1px solid; }
.verdict-box.ok { background: #eef7f1; border-color: #9ec9b4; }
.verdict-box.block { background: #fef3f2; border-color: #f2c4c0; }
.verdict-title { margin: 0 0 6px; font-size: 15px; font-weight: 700; }
.verdict-box.ok .verdict-title { color: #175849; }
.verdict-box.block .verdict-title { color: #b42318; }
.verdict-seedbed { margin-left: 8px; font-size: 12px; font-weight: 400; color: var(--muted); }
.verdict-message { margin: 0; font-size: 13px; line-height: 1.8; color: #1f2937; white-space: pre-wrap; }
.matched-grid { display: grid; grid-template-columns: 110px 1fr; gap: 4px 12px; margin: 10px 0 0; font-size: 13px; }
.matched-grid dt { color: var(--muted); }
.matched-grid dd { margin: 0; }
.blocker-list { margin: 8px 0 0; padding-left: 20px; font-size: 13px; color: #b42318; line-height: 1.7; }
.report-title { margin: 18px 0 8px; font-size: 15px; color: #173c32; }
.note-cell { min-width: 260px; font-size: 12px; color: #4b5563; line-height: 1.6; }
.verdict-ok { color: #175849; font-weight: 700; font-size: 12px; }
.verdict-block { color: #b42318; font-weight: 700; font-size: 12px; }
.muted { color: var(--muted); font-size: 12px; }
</style>
