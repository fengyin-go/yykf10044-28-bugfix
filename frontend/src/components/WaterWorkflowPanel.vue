<template>
  <section class="workflow-card" data-testid="water-workflow">
    <header class="workflow-head">
      <div>
        <h3>离线手机 · 实做补传与苗床核对</h3>
        <p class="workflow-hint">
          工人在田间旧手机上记下的真实浇水先留在离线队列（暂不送到工作台）；补传时按<strong>现场办理号</strong>幂等入账，
          同一办理号重复提交只计一次。计划用水、已撤销计划、真实实做三类结果分开核对。
        </p>
      </div>
    </header>

    <form class="offline-form" @submit.prevent="recordDraft" data-testid="offline-form">
      <label class="wf-field">
        <span>苗床编号</span>
        <input v-model="form.seedbed" data-testid="offline-seedbed" placeholder="例如 A2" />
      </label>
      <label class="wf-field">
        <span>操作工人</span>
        <input v-model="form.worker" data-testid="offline-worker" placeholder="例如 A2 工人" />
      </label>
      <label class="wf-field">
        <span>实做水量（升）</span>
        <input v-model="form.liters" inputmode="decimal" data-testid="offline-liters" placeholder="例如 4" />
      </label>
      <label class="wf-field">
        <span>实做时间</span>
        <input v-model="form.occurredAt" data-testid="offline-occurred-at" placeholder="YYYY-MM-DD HH:mm" />
      </label>
      <label class="wf-field wide">
        <span>现场办理号</span>
        <input v-model="form.handlingNo" data-testid="offline-handling-no" placeholder="离线办理留下的唯一编号" />
      </label>
      <label class="wf-field wide">
        <span>实做凭据</span>
        <input v-model="form.evidence" data-testid="offline-evidence" placeholder="现场照片编号 / 签认单号等" />
      </label>
      <div class="wf-actions">
        <button class="btn primary" data-testid="offline-record" type="submit" :disabled="recording">
          {{ recording ? '记录中…' : '记在离线手机（暂不送出）' }}
        </button>
        <button class="btn" data-testid="offline-reset" type="button" @click="resetForm">清空表单</button>
      </div>
    </form>

    <p v-if="message" class="wf-message" :class="{ error: !messageOk }" data-testid="offline-message">{{ message }}</p>

    <div class="table-scroll outbox-scroll">
      <table class="data-table" data-testid="offline-outbox">
        <thead>
          <tr>
            <th>现场办理号</th>
            <th>苗床</th>
            <th>工人</th>
            <th>实做升数</th>
            <th>实做时间</th>
            <th>实做凭据</th>
            <th>队列状态</th>
            <th>补传操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="draft in outbox" :key="draft.localId" :data-testid="`outbox-item-${draft.handlingNo}`">
            <td>{{ draft.handlingNo }}</td>
            <td>{{ draft.seedbed }}</td>
            <td>{{ draft.worker || '—' }}</td>
            <td>{{ draft.liters }}</td>
            <td>{{ draft.occurredAt || '—' }}</td>
            <td>{{ draft.evidence }}</td>
            <td>
              <span class="queue-state" :class="draft.state === '已补传' ? 'done' : 'pending'">{{ draft.state }}</span>
              <span v-if="draft.duplicated" class="dup-tag">重复已忽略</span>
            </td>
            <td class="row-actions">
              <button
                class="link"
                type="button"
                :data-testid="`outbox-submit-${draft.handlingNo}`"
                @click="submitDraft(draft.localId)"
              >
                {{ draft.state === '已补传' ? '再次提交（幂等）' : '补传工作台' }}
              </button>
            </td>
          </tr>
          <tr v-if="!outbox.length">
            <td colspan="8" class="empty-state">离线手机队列是空的：工人尚未在旧手机上登记实做，或已全部补传。</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h4 class="report-title">苗床用水核对（原计划 / 撤销 / 真实实做）</h4>
    <div class="table-scroll">
      <table class="data-table" data-testid="water-seedbed-report">
        <thead>
          <tr>
            <th>苗床</th>
            <th>有效计划（升）</th>
            <th>已撤销计划（升）</th>
            <th>真实实做去重（升）</th>
            <th>可核销实做（升）</th>
            <th>真实实做凭据</th>
            <th>核对结论</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="report in reports" :key="report.seedbed" :data-testid="`seedbed-report-${report.seedbed}`">
            <td><strong>{{ report.seedbed }}</strong></td>
            <td>{{ report.plannedLiters || '—' }}</td>
            <td>{{ report.revokedPlannedLiters || '—' }}</td>
            <td>{{ report.actualLiters || '—' }}</td>
            <td>{{ report.eligibleLiters || '—' }}</td>
            <td>
              <span v-for="item in report.evidence" :key="item.handlingNo" class="evidence-chip" :class="{ bad: !item.eligible }">
                {{ item.handlingNo }} · {{ item.liters }}升<template v-if="!item.eligible">（不可用：{{ item.ineligibleReason }}）</template>
              </span>
              <span v-if="!report.evidence.length" class="muted">无真实实做</span>
            </td>
            <td>
              <span :class="report.eligibleLiters > 0 ? 'verdict-ok' : 'verdict-block'">
                {{ report.eligibleLiters > 0 ? '真实浇水可用于施肥配套' : '尚不能供施肥核销' }}
              </span>
            </td>
          </tr>
          <tr v-if="!reports.length">
            <td colspan="7" class="empty-state">还没有带苗床编号的浇水记录。</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue'

import {
  getOfflineWaterList,
  getWaterSeedbedReports,
  recordOfflineWater,
  submitOfflineWater,
} from '@/api/local-service'
import { subscribeRows } from '@/data/local-store'
import { subscribeOfflineWater } from '@/data/offline-store'
import type { OfflineWaterDraft } from '@/data/offline-store'
import type { SeedbedWaterReport } from '@/api/companion-types'

function yesterdayText(): string {
  const date = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} 09:00`
}

function defaultForm() {
  return {
    seedbed: 'A2',
    worker: 'A2工人',
    liters: '4',
    occurredAt: yesterdayText(),
    handlingNo: 'SL-A2-4L-01',
    evidence: 'A2现场照片与签认单',
  }
}

const form = reactive(defaultForm())
const outbox = ref<OfflineWaterDraft[]>([])
const reports = ref<SeedbedWaterReport[]>([])
const message = ref('')
const messageOk = ref(true)
const recording = ref(false)

let unsubscribeRows: (() => void) | null = null
let unsubscribeOutbox: (() => void) | null = null

function refresh() {
  outbox.value = getOfflineWaterList()
  reports.value = getWaterSeedbedReports()
}

function resetForm() {
  Object.assign(form, defaultForm())
  message.value = ''
}

async function recordDraft() {
  recording.value = true
  message.value = ''
  try {
    const result = recordOfflineWater({ ...form })
    messageOk.value = result.ok
    message.value = result.message
    if (result.ok) {
      refresh()
    }
  } finally {
    recording.value = false
  }
}

function submitDraft(localId: string) {
  const result = submitOfflineWater(localId)
  messageOk.value = result.ok
  message.value = result.message
  refresh()
}

onMounted(() => {
  refresh()
  unsubscribeRows = subscribeRows(refresh)
  unsubscribeOutbox = subscribeOfflineWater(refresh)
})

onUnmounted(() => {
  unsubscribeRows?.()
  unsubscribeOutbox?.()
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
.offline-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px 12px;
  padding: 14px;
  background: #f6f8f4;
  border: 1px dashed #9eafa4;
  border-radius: 10px;
}
.wf-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.wf-field.wide { grid-column: span 2; }
.wf-field input {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  background: #fff;
}
.wf-actions { display: flex; gap: 10px; align-items: flex-end; grid-column: 1 / -1; }
.wf-message { margin: 10px 0 0; padding: 9px 12px; border-radius: 8px; font-size: 13px; line-height: 1.6; background: #eef7f1; color: #175849; border: 1px solid #9ec9b4; }
.wf-message.error { background: #fef3f2; color: #b42318; border-color: #f2c4c0; }
.outbox-scroll { margin-top: 14px; }
.report-title { margin: 18px 0 8px; font-size: 15px; color: #173c32; }
.queue-state { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; }
.queue-state.pending { background: #fff4e5; color: #9a5b06; }
.queue-state.done { background: #e7f4ec; color: #175849; }
.dup-tag { margin-left: 6px; font-size: 12px; color: #8a5a12; }
.evidence-chip { display: inline-block; margin: 2px 4px 2px 0; padding: 2px 8px; border-radius: 6px; background: #eef2f7; font-size: 12px; color: #344e40; }
.evidence-chip.bad { background: #fef3f2; color: #b42318; }
.muted { color: var(--muted); font-size: 12px; }
.verdict-ok { color: #175849; font-weight: 700; font-size: 12px; }
.verdict-block { color: #b42318; font-weight: 700; font-size: 12px; }
</style>
