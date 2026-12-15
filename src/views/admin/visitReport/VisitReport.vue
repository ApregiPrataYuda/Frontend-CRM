<script setup>
/**
 * Report Visit (per bulan) -- admin / manager.
 * Endpoint: GET /mobile/visits/report?month=YYYY-MM
 *  - Kepatuhan Visit Plan per sales
 *  - Pencapaian Target Visit
 *  - Visit bermasalah (lokasi / durasi) + Terlewat & Dibatalkan
 *  - Visit Tasks: kepatuhan tugas, strike rate, nilai order, rak terhitung, Skip & No Order
 */
import { ref, computed, watch, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import api from '@/services/api'

const toast = useToast()

const thisMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const month = ref(thisMonth())
const loading = ref(false)
const data = ref(null)
const companyId = ref('') // '' = semua company
const teamKey = ref('')
const salesId = ref('')
const tab = ref('company') // company | sales | tasks | issues | flagged | missed
const sortBy = ref('compliance')

async function load() {
  loading.value = true
  try {
    const res = await api.get('/mobile/visits/report', { params: { month: month.value } })
    data.value = res.data?.data ?? null
  } catch (e) {
    data.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat report visit')
  } finally {
    loading.value = false
  }
}
onMounted(load)

function shiftMonth(n) {
  const [y, m] = month.value.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  month.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  load()
}
const monthLabel = computed(() => {
  const [y, m] = month.value.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
})

// ── FILTER COMPANY / TIM / SALES ──
const companies = computed(() => data.value?.companies ?? [])
const multiCompany = computed(() => companies.value.length > 1)
const ckey = r => String(r.company_id ?? 0)
const inCompany = r => !companyId.value || ckey(r) === companyId.value
const allSales = computed(() => (data.value?.sales ?? []).filter(inCompany))
const teams = computed(() => {
  const m = new Map()
  for (const s of allSales.value) {
    const k = s.team_key ? String(s.team_key) : 'none'
    if (!m.has(k)) m.set(k, { key: k, label: s.team_key ? s.team_label : 'Tanpa atasan', count: 0 })
    m.get(k).count++
  }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label))
})
const inTeam = s => !teamKey.value || (s.team_key ? String(s.team_key) : 'none') === teamKey.value
const salesOptions = computed(() => {
  const seen = new Map()
  for (const s of allSales.value.filter(inTeam)) if (!seen.has(s.sales_id)) seen.set(s.sales_id, s)
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
})
const visibleIds = computed(() => new Set(allSales.value.filter(s => inTeam(s) && (!salesId.value || s.sales_id === Number(salesId.value))).map(s => s.sales_id)))
watch(teamKey, () => { salesId.value = '' })
watch(companyId, () => { teamKey.value = ''; salesId.value = '' })
watch(data, () => { if (!multiCompany.value && tab.value === 'company') tab.value = 'sales' })

// ── RINGKASAN (mengikuti filter) ──
const rows = computed(() => allSales.value.filter(s => visibleIds.value.has(s.sales_id)))
const companyRows = computed(() => companies.value.filter(inCompany))
const summary = computed(() => {
  const sum = k => rows.value.reduce((a, r) => a + (r[k] || 0), 0)
  const due = sum('plan_done') + sum('overdue') + sum('in_progress')
  const tT = sum('target_total')
  return {
    plan_total: sum('plan_total'), plan_done: sum('plan_done'), overdue: sum('overdue'),
    cancelled: sum('cancelled'), skipped: sum('skipped'), upcoming: sum('upcoming'),
    compliance: due > 0 ? Math.round(sum('plan_done') / due * 100) : null,
    visits_done: sum('visits_done'), blind: sum('blind'),
    target_total: tT, target_done: sum('target_done'),
    target_percent: tT > 0 ? Math.min(100, Math.round(sum('target_done') / tT * 100)) : null,
    flagged: flagged.value.length,
    // Visit Tasks
    task_visits: sum('task_visits'), tasks_complete: sum('tasks_complete'),
    tasks_complete_pct: sum('task_visits') ? Math.round(sum('tasks_complete') / sum('task_visits') * 100) : null,
    orders: sum('orders'), strike_rate: sum('task_visits') ? Math.round(sum('orders') / sum('task_visits') * 100) : null,
    order_value: sum('order_value'), avg_order_value: sum('task_visits') ? Math.round(sum('order_value') / sum('task_visits')) : null,
    no_order: sum('no_order'), task_skips: sum('task_skips'),
    racks_total: sum('racks_total'), racks_counted: sum('racks_counted'),
  }
})

// ── TABEL PER SALES ──
const sortedRows = computed(() => {
  const r = rows.value.slice()
  const nz = v => (v === null || v === undefined ? -1 : v)
  const by = {
    compliance: (a, b) => nz(a.compliance) - nz(b.compliance),
    target: (a, b) => nz(a.target_percent) - nz(b.target_percent),
    overdue: (a, b) => b.overdue - a.overdue,
    flagged: (a, b) => b.flagged - a.flagged,
    tasks: (a, b) => nz(a.tasks_complete_pct) - nz(b.tasks_complete_pct),
    strike: (a, b) => nz(a.strike_rate) - nz(b.strike_rate),
    value: (a, b) => (b.order_value || 0) - (a.order_value || 0),
    name: (a, b) => a.name.localeCompare(b.name),
  }[sortBy.value]
  return r.sort((a, b) => (a.company_name || '').localeCompare(b.company_name || '') || by(a, b) || a.name.localeCompare(b.name))
})
// Kelompok per company untuk tabel Per Sales
const salesByCompany = computed(() => {
  const g = new Map()
  for (const r of sortedRows.value) {
    const k = ckey(r)
    if (!g.has(k)) g.set(k, { key: k, name: r.company_name, rows: [] })
    g.get(k).rows.push(r)
  }
  return [...g.values()]
})

// ── LIST: BERMASALAH & TERLEWAT (paginasi) ──
const onlyCheckoutFar = ref(false)
const flagged = computed(() => (data.value?.flagged ?? []).filter(v => inCompany(v) && visibleIds.value.has(v.sales_id)
  && (!onlyCheckoutFar.value || v.checkout_far)))
const checkoutFarCount = computed(() => (data.value?.flagged ?? []).filter(v => inCompany(v) && visibleIds.value.has(v.sales_id) && v.checkout_far).length)
const missed = computed(() => (data.value?.missed ?? []).filter(v => inCompany(v) && visibleIds.value.has(v.sales_id)))
// Skip & No order (Visit Tasks)
const issueType = ref('') // '' | skipped | no_order
const issueTask = ref('')
const issues = computed(() => (data.value?.task_issues ?? []).filter(v => inCompany(v) && visibleIds.value.has(v.sales_id)
  && (!issueType.value || v.type === issueType.value) && (!issueTask.value || v.task === issueTask.value)))
const reasons = computed(() => data.value?.task_reasons ?? [])
const page = ref(1)
const perPage = 20
const activeList = computed(() => (tab.value === 'flagged' ? flagged.value : tab.value === 'missed' ? missed.value : tab.value === 'issues' ? issues.value : []))
const totalPages = computed(() => Math.max(1, Math.ceil(activeList.value.length / perPage)))
const pagedList = computed(() => activeList.value.slice((page.value - 1) * perPage, page.value * perPage))
watch([tab, companyId, teamKey, salesId, data, issueType, issueTask, onlyCheckoutFar], () => { page.value = 1 })

function openSales(r) {
  salesId.value = String(r.sales_id)
}
// Detail per sales (rincian target per customer) -- buka / tutup
const expanded = ref(new Set())
const rowKey = r => `${r.sales_id}-${ckey(r)}`
function toggleRow(r) {
  const k = rowKey(r)
  const s = new Set(expanded.value)
  s.has(k) ? s.delete(k) : s.add(k)
  expanded.value = s
}
function showList(r, which) {
  salesId.value = String(r.sales_id)
  tab.value = which
}
function openCompany(c) {
  companyId.value = String(c.company_id ?? 0)
  tab.value = 'sales'
}

// ── FORMAT ──
const pctClass = p => (p === null || p === undefined ? 'muted' : p >= 90 ? 'good' : p >= 70 ? 'warn' : 'bad')
const targetClass = s => ({ achieved: 'good', on_track: 'info', below_target: 'bad', no_target: 'muted' }[s] || 'muted')
const fmtDate = iso => (iso ? new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-')
const fmtDateTime = iso => (iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-')
const fmtTime = iso => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-')
const fmtRp = v => 'Rp ' + Math.round(v || 0).toLocaleString('id-ID')
const fmtRpShort = v => {
  const n = Math.round(v || 0)
  if (n >= 1e9) return 'Rp ' + (n / 1e9).toFixed(1).replace('.', ',') + ' M'
  if (n >= 1e6) return 'Rp ' + (n / 1e6).toFixed(1).replace('.', ',') + ' jt'
  return fmtRp(n)
}
const taskMark = st => ({ done: '✓', no_order: '✓', skipped: '✗', pending: '–' }[st] || '–')
const taskCls = st => ({ done: 'good', no_order: 'muted', skipped: 'bad', pending: 'muted' }[st] || 'muted')
const taskOf = (v, key) => (v.tasks || []).find(t => t.key === key) || {}
const fmtDist = m => (m === null || m === undefined ? '-' : m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`)

// ── EXPORT CSV (bisa dibuka di Excel) ──
function exportCsv() {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = []
  const add = arr => lines.push(arr.map(esc).join(';'))
  add([`Report Visit ${monthLabel.value}`])
  add([])
  add([])
  add(['PER COMPANY'])
  add(['Company', 'Sales', 'Plan', 'Done', 'Terlewat', 'Batal', 'Kepatuhan %', 'Visit selesai', 'Target', 'Tercapai', 'Target %', 'Bermasalah'])
  for (const c of companyRows.value) {
    add([c.company_name, c.sales, c.plan_total, c.plan_done, c.overdue, c.cancelled, c.compliance ?? '', c.visits_done, c.target_total, c.target_done, c.target_percent ?? '', c.flagged])
  }
  add([])
  add(['PER SALES'])
  add(['Company', 'Sales', 'Tim', 'Plan', 'Done', 'Terlewat', 'Batal', 'Akan datang', 'Kepatuhan %', 'Visit selesai', 'Blind', 'Customer dikunjungi',
       'Target', 'Tercapai', 'Target %', 'Status target', 'Bermasalah', 'Rata-rata durasi (menit)'])
  for (const r of sortedRows.value) {
    add([r.company_name, r.name, r.team_label, r.plan_total, r.plan_done, r.overdue, r.cancelled, r.upcoming, r.compliance ?? '', r.visits_done, r.blind,
         r.customers, r.target_total, r.target_done, r.target_percent ?? '', r.target_label, r.flagged, r.avg_duration ?? ''])
  }
  add([])
  add(['TUGAS VISIT PER SALES'])
  add(['Company', 'Sales', 'Visit dinilai', 'Tugas lengkap', 'Tugas lengkap %', 'Population', 'Inventory', 'Order', 'Strike rate %', 'Nilai order', 'Rata-rata / visit', 'No order', 'Tugas di-skip', 'Rak dihitung', 'Total rak'])
  for (const r of sortedRows.value) {
    add([r.company_name, r.name, r.task_visits ?? 0, r.tasks_complete ?? 0, r.tasks_complete_pct ?? '', r.population_done ?? 0, r.inventory_done ?? 0,
         r.orders ?? 0, r.strike_rate ?? '', Math.round(r.order_value || 0), r.avg_order_value ?? '', r.no_order ?? 0, r.task_skips ?? 0, r.racks_counted ?? 0, r.racks_total ?? 0])
  }
  add([])
  add(['SKIP & NO ORDER'])
  add(['Company', 'Tanggal', 'Sales', 'Customer', 'Tugas', 'Jenis', 'Alasan'])
  for (const v of issues.value) add([v.company_name, v.date, v.sales, v.customer, v.task_name, v.type_label, v.note ?? ''])
  add([])
  add(['RINCIAN TARGET VISIT PER CUSTOMER'])
  add(['Company', 'Sales', 'Customer', 'Status', 'Area', 'Target', 'Visit', 'Sisa', 'Progress %', 'Visit terakhir'])
  for (const r of sortedRows.value) {
    for (const c of r.target_customers ?? []) {
      add([r.company_name, r.name, c.name, c.status === 'lead' ? 'Lead' : 'Customer', c.area ?? '', c.target, c.achieved, c.remaining, c.percent ?? 0, c.last_visit ?? ''])
    }
  }
  add([])
  add(['VISIT BERMASALAH'])
  add(['Company', 'Tanggal', 'Sales', 'Customer', 'Check-in', 'Check-out', 'Jarak check-in (m)', 'Jarak check-out (m)', 'Durasi (menit)', 'Alasan check-in', 'Catatan alasan', 'Catatan'])
  for (const v of flagged.value) add([v.company_name, v.date, v.sales, v.customer, fmtTime(v.check_in_at), fmtTime(v.check_out_at), v.distance_m ?? '', v.checkout_distance_m ?? '', v.duration ?? '', v.out_of_range_reason ?? '', v.out_of_range_note ?? '', v.flags.join(', ')])
  add([])
  add(['TERLEWAT & DIBATALKAN'])
  add(['Company', 'Jadwal', 'Sales', 'Customer', 'Status', 'Alasan batal', 'Dijadwal ulang'])
  for (const v of missed.value) add([v.company_name, fmtDateTime(v.planned_at), v.sales, v.customer, v.label, v.remark ?? '', v.rescheduled ? 'Ya' : 'Tidak'])

  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  const cName = companyId.value ? (companies.value.find(c => ckey(c) === companyId.value)?.company_name || '') : ''
  a.download = `report-visit-${month.value}${cName ? '-' + cName.replace(/[^\w]+/g, '_') : ''}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="h-100 d-flex flex-column visit-report">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="chart-line" /> Report Visit</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Report Visit</span>
        </div>
      </div>
      <button class="btn-toolbar btn-outline-purple" :disabled="!data || loading" @click="exportCsv">
        <font-awesome-icon icon="file-excel" /> Export Excel
      </button>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-left">
        <button class="btn-icon" title="Bulan sebelumnya" @click="shiftMonth(-1)"><font-awesome-icon icon="chevron-left" /></button>
        <input v-model="month" type="month" class="form-select-sm month-input" @change="load" />
        <button class="btn-icon" title="Bulan berikutnya" @click="shiftMonth(1)"><font-awesome-icon icon="chevron-right" /></button>

        <div v-if="multiCompany" class="team-select company-select">
          <font-awesome-icon icon="building" class="team-icon" />
          <select v-model="companyId" class="form-select-sm">
            <option value="">Semua company</option>
            <option v-for="c in companies" :key="ckey(c)" :value="ckey(c)">{{ c.company_name }}</option>
          </select>
        </div>

        <div class="team-select">
          <font-awesome-icon icon="sitemap" class="team-icon" />
          <select v-model="teamKey" class="form-select-sm">
            <option value="">Semua tim</option>
            <option v-for="t in teams" :key="t.key" :value="t.key">{{ t.label }} ({{ t.count }})</option>
          </select>
        </div>
        <select v-model="salesId" class="form-select-sm sales-select">
          <option value="">Semua sales</option>
          <option v-for="s in salesOptions" :key="s.sales_id" :value="String(s.sales_id)">{{ s.name }}</option>
        </select>
      </div>
      <span class="td-muted">{{ monthLabel }} · {{ new Set(rows.map(r => r.sales_id)).size }} sales<template v-if="multiCompany"> · {{ companyRows.length }} company</template></span>
    </div>

    <div v-if="loading" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <!-- ── KARTU RINGKASAN ── -->
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="calendar-check" /> Kepatuhan Plan</div>
          <div class="kpi-value" :class="pctClass(summary.compliance)">{{ summary.compliance ?? '-' }}<small v-if="summary.compliance !== null">%</small></div>
          <div class="kpi-sub">{{ summary.plan_done }} done dari {{ summary.plan_total }} plan</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="bullseye" /> Target Visit</div>
          <div class="kpi-value" :class="pctClass(summary.target_percent)">{{ summary.target_percent ?? '-' }}<small v-if="summary.target_percent !== null">%</small></div>
          <div class="kpi-sub">{{ summary.target_done }} / {{ summary.target_total }} visit terhitung</div>
        </div>
        <div class="kpi clickable" @click="tab = 'missed'">
          <div class="kpi-label"><font-awesome-icon icon="hourglass-half" /> Terlewat</div>
          <div class="kpi-value bad">{{ summary.overdue }}</div>
          <div class="kpi-sub">{{ summary.cancelled }} dibatalkan · {{ summary.skipped }} di-skip · {{ summary.upcoming }} akan datang</div>
        </div>
        <div class="kpi clickable" @click="tab = 'flagged'">
          <div class="kpi-label"><font-awesome-icon icon="location-dot" /> Visit Bermasalah</div>
          <div class="kpi-value warn">{{ summary.flagged }}</div>
          <div class="kpi-sub">di luar {{ data.settings.radius_m }} m / &lt; {{ data.settings.short_minutes }} menit (jarak ≥ {{ data.settings.trusted_radius_m ?? 15 }} m)</div>
        </div>
        <div class="kpi clickable" @click="tab = 'tasks'">
          <div class="kpi-label"><font-awesome-icon icon="circle-check" /> Kepatuhan Tugas</div>
          <div class="kpi-value" :class="pctClass(summary.tasks_complete_pct)">{{ summary.tasks_complete_pct ?? '-' }}<small v-if="summary.tasks_complete_pct !== null">%</small></div>
          <div class="kpi-sub">{{ summary.tasks_complete }} dari {{ summary.task_visits }} visit lengkap · {{ summary.task_skips }} tugas di-skip</div>
        </div>
        <div class="kpi clickable" @click="tab = 'tasks'">
          <div class="kpi-label"><font-awesome-icon icon="chart-line" /> Strike Rate</div>
          <div class="kpi-value" :class="pctClass(summary.strike_rate)">{{ summary.strike_rate ?? '-' }}<small v-if="summary.strike_rate !== null">%</small></div>
          <div class="kpi-sub">{{ summary.orders }} visit dengan order · {{ fmtRpShort(summary.order_value) }}<template v-if="summary.avg_order_value !== null"> · {{ fmtRpShort(summary.avg_order_value) }}/visit</template></div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="calendar-check" /> Rak Terhitung</div>
          <div class="kpi-value" :class="pctClass(summary.racks_total ? Math.round(summary.racks_counted / summary.racks_total * 100) : null)">{{ summary.racks_counted }}<small> / {{ summary.racks_total }}</small></div>
          <div class="kpi-sub">rak di toko yang dikunjungi</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="circle-check" /> Visit Selesai</div>
          <div class="kpi-value">{{ summary.visits_done }}</div>
          <div class="kpi-sub">{{ summary.blind }} tanpa plan (blind)</div>
        </div>
      </div>

      <!-- ── TAB ── -->
      <div class="list-card flex-grow-1 mb-3">
        <div class="tab-bar">
          <div class="tabs">
            <button v-if="multiCompany" :class="{ active: tab === 'company' }" @click="tab = 'company'"><font-awesome-icon icon="building" /> Per Company</button>
            <button :class="{ active: tab === 'sales' }" @click="tab = 'sales'"><font-awesome-icon icon="users" /> Per Sales</button>
            <button :class="{ active: tab === 'tasks' }" @click="tab = 'tasks'"><font-awesome-icon icon="circle-check" /> Tugas Visit</button>
            <button :class="{ active: tab === 'issues' }" @click="tab = 'issues'">
              <font-awesome-icon icon="ban" /> Skip &amp; No Order <span class="badge-n">{{ issues.length }}</span>
            </button>
            <button :class="{ active: tab === 'flagged' }" @click="tab = 'flagged'">
              <font-awesome-icon icon="location-dot" /> Visit Bermasalah <span class="badge-n">{{ flagged.length }}</span>
            </button>
            <button :class="{ active: tab === 'missed' }" @click="tab = 'missed'">
              <font-awesome-icon icon="ban" /> Terlewat &amp; Batal <span class="badge-n">{{ missed.length }}</span>
            </button>
          </div>
          <div v-if="tab === 'issues'" class="controls-left">
            <select v-model="issueType" class="form-select-sm">
              <option value="">Semua jenis</option>
              <option value="skipped">Di-skip</option>
              <option value="no_order">No order</option>
            </select>
            <select v-model="issueTask" class="form-select-sm">
              <option value="">Semua tugas</option>
              <option value="population">Population</option>
              <option value="inventory">Inventory</option>
              <option value="skp">SKP</option>
              <option value="order">Order</option>
            </select>
          </div>
          <label v-if="tab === 'flagged'" class="chk-inline">
            <input v-model="onlyCheckoutFar" type="checkbox" /> Hanya check-out di luar lokasi ({{ checkoutFarCount }})
          </label>
          <select v-if="tab === 'sales' || tab === 'tasks'" v-model="sortBy" class="form-select-sm">
            <option v-if="tab === 'tasks'" value="tasks">Urut: tugas lengkap terendah</option>
            <option v-if="tab === 'tasks'" value="strike">Urut: strike rate terendah</option>
            <option v-if="tab === 'tasks'" value="value">Urut: nilai order terbesar</option>
            <option value="compliance">Urut: kepatuhan terendah</option>
            <option value="target">Urut: target terendah</option>
            <option value="overdue">Urut: terlewat terbanyak</option>
            <option value="flagged">Urut: bermasalah terbanyak</option>
            <option value="name">Urut: nama</option>
          </select>
        </div>

        <!-- PER COMPANY -->
        <div v-if="tab === 'company'" class="table-wrap">
          <table class="rpt-table">
            <thead>
              <tr>
                <th>Company</th>
                <th class="num">Sales</th>
                <th class="num">Plan</th>
                <th class="num">Done</th>
                <th class="num">Terlewat</th>
                <th class="num">Batal</th>
                <th class="bar-col">Kepatuhan</th>
                <th class="bar-col">Target Visit</th>
                <th class="num">Visit selesai</th>
                <th class="num">Bermasalah</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in companyRows" :key="ckey(c)" class="clickable" title="Klik untuk lihat sales di company ini" @click="openCompany(c)">
                <td><div class="s-name"><font-awesome-icon icon="building" class="co-icon" /> {{ c.company_name }}</div></td>
                <td class="num">{{ c.sales }}</td>
                <td class="num">{{ c.plan_total }}</td>
                <td class="num good-t">{{ c.plan_done }}</td>
                <td class="num" :class="{ 'bad-t': c.overdue }">{{ c.overdue }}</td>
                <td class="num">{{ c.cancelled }}</td>
                <td class="bar-col">
                  <div class="bar"><div class="fill" :class="pctClass(c.compliance)" :style="{ width: (c.compliance ?? 0) + '%' }"></div></div>
                  <span class="bar-text">{{ c.compliance === null ? '-' : c.compliance + '%' }}</span>
                </td>
                <td class="bar-col">
                  <template v-if="c.target_total">
                    <div class="bar"><div class="fill" :class="pctClass(c.target_percent)" :style="{ width: (c.target_percent ?? 0) + '%' }"></div></div>
                    <span class="bar-text">{{ c.target_done }}/{{ c.target_total }} · {{ c.target_percent }}%</span>
                  </template>
                  <span v-else class="td-muted small">Belum ada target</span>
                </td>
                <td class="num">{{ c.visits_done }}</td>
                <td class="num" :class="{ 'warn-t': c.flagged }">{{ c.flagged }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- PER SALES -->
        <div v-else-if="tab === 'sales'" class="table-wrap">
          <div v-if="!sortedRows.length" class="td-center">Tidak ada sales.</div>
          <table v-else class="rpt-table">
            <thead>
              <tr>
                <th>Sales</th>
                <th class="num">Plan</th>
                <th class="num">Done</th>
                <th class="num">Terlewat</th>
                <th class="num">Batal</th>
                <th class="bar-col">Kepatuhan</th>
                <th class="bar-col">Target Visit</th>
                <th class="num">Bermasalah</th>
                <th class="num">Rata² durasi</th>
              </tr>
            </thead>
            <tbody v-for="g in salesByCompany" :key="g.key">
              <tr v-if="multiCompany" class="co-row"><td colspan="9"><font-awesome-icon icon="building" /> {{ g.name }} <span class="td-muted">· {{ g.rows.length }} sales</span></td></tr>
              <template v-for="r in g.rows" :key="rowKey(r)">
              <tr class="clickable" :class="{ 'row-open': expanded.has(rowKey(r)) }" title="Klik untuk lihat detail" @click="toggleRow(r)">
                <td>
                  <div class="s-name">
                    <font-awesome-icon :icon="expanded.has(rowKey(r)) ? 'chevron-down' : 'chevron-right'" class="caret" />
                    {{ r.name }}
                  </div>
                  <div class="td-muted small">{{ r.team_label }}</div>
                </td>
                <td class="num">{{ r.plan_total }}</td>
                <td class="num good-t">{{ r.plan_done }}</td>
                <td class="num" :class="{ 'bad-t': r.overdue }">{{ r.overdue }}</td>
                <td class="num">{{ r.cancelled }}</td>
                <td class="bar-col">
                  <div class="bar"><div class="fill" :class="pctClass(r.compliance)" :style="{ width: (r.compliance ?? 0) + '%' }"></div></div>
                  <span class="bar-text">{{ r.compliance === null ? 'belum ada plan jatuh tempo' : r.compliance + '%' }}</span>
                </td>
                <td class="bar-col">
                  <template v-if="r.target_total">
                    <div class="bar"><div class="fill" :class="pctClass(r.target_percent)" :style="{ width: (r.target_percent ?? 0) + '%' }"></div></div>
                    <span class="bar-text">{{ r.target_done }}/{{ r.target_total }} · {{ r.target_percent }}%
                      <span class="chip" :class="targetClass(r.target_status)">{{ r.target_label }}</span>
                    </span>
                  </template>
                  <span v-else class="td-muted small">Belum ada target</span>
                </td>
                <td class="num" :class="{ 'warn-t': r.flagged }">{{ r.flagged }}</td>
                <td class="num">{{ r.avg_duration !== null ? r.avg_duration + ' mnt' : '-' }}</td>
              </tr>

              <!-- ── DETAIL SALES ── -->
              <tr v-if="expanded.has(rowKey(r))" class="detail-row">
                <td colspan="9">
                  <div class="detail-box">
                    <div class="detail-stats">
                      <div><span>Target</span><b>{{ r.target_done }} / {{ r.target_total }}</b></div>
                      <div><span>Customer</span><b>{{ r.customers_done }} / {{ r.customers_target }}</b></div>
                      <div><span>Leads</span><b>{{ r.leads_done }} / {{ r.leads_target }}</b></div>
                      <div><span>Customer dikunjungi</span><b>{{ r.customers }}</b></div>
                      <div><span>Visit selesai</span><b>{{ r.visits_done }}</b><small v-if="r.blind"> ({{ r.blind }} blind)</small></div>
                      <div class="detail-links">
                        <button class="btn-link" :disabled="!r.overdue && !r.cancelled" @click.stop="showList(r, 'missed')">Lihat terlewat / batal ({{ r.overdue + r.cancelled }})</button>
                        <button class="btn-link" :disabled="!r.flagged" @click.stop="showList(r, 'flagged')">Lihat bermasalah ({{ r.flagged }})</button>
                      </div>
                    </div>

                    <div class="detail-title">Rincian Target Visit per customer</div>
                    <div v-if="!r.target_customers?.length" class="td-muted small">Belum ada Target Visit untuk bulan ini.</div>
                    <table v-else class="sub-table">
                      <thead>
                        <tr><th>Customer</th><th>Area</th><th class="num">Target</th><th class="num">Visit</th><th class="num">Sisa</th><th class="bar-col">Progress</th><th>Visit terakhir</th></tr>
                      </thead>
                      <tbody>
                        <tr v-for="c in r.target_customers" :key="c.partner_id">
                          <td>{{ c.name }} <span v-if="c.status === 'lead'" class="chip info">Lead</span></td>
                          <td class="td-muted">{{ c.area || '-' }}</td>
                          <td class="num">{{ c.target }}</td>
                          <td class="num good-t">{{ c.achieved }}</td>
                          <td class="num" :class="{ 'bad-t': c.remaining }">{{ c.remaining }}</td>
                          <td class="bar-col">
                            <div class="bar"><div class="fill" :class="pctClass(c.percent)" :style="{ width: (c.percent ?? 0) + '%' }"></div></div>
                            <span class="bar-text">{{ c.achieved }}/{{ c.target }} · {{ c.percent ?? 0 }}%</span>
                          </td>
                          <td>{{ c.last_visit ? fmtDate(c.last_visit) : '-' }}</td>
                        </tr>
                      </tbody>
                    </table>

                    <template v-if="r.extra_visits?.length">
                      <div class="detail-title">Visit di luar target <span class="td-muted">(tidak menambah persen)</span></div>
                      <table class="sub-table">
                        <thead><tr><th>Customer</th><th>Area</th><th class="num">Visit</th><th>Visit terakhir</th></tr></thead>
                        <tbody>
                          <tr v-for="c in r.extra_visits" :key="c.partner_id">
                            <td>{{ c.name }}</td><td class="td-muted">{{ c.area || '-' }}</td>
                            <td class="num">{{ c.achieved }}</td><td>{{ c.last_visit ? fmtDate(c.last_visit) : '-' }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </template>
                  </div>
                </td>
              </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- TUGAS VISIT (per sales) -->
        <div v-else-if="tab === 'tasks'" class="table-wrap">
          <div class="td-muted small tasks-note">Dinilai dari visit selesai yang check-in sejak {{ fmtDate(data.tasks_since) }}. Tugas lengkap = Population, Inventory, Order selesai tanpa skip (SKP belum dihitung).</div>
          <div v-if="!sortedRows.some(r => r.task_visits)" class="td-center">Belum ada visit dengan Tugas di bulan ini.</div>
          <table v-else class="rpt-table">
            <thead>
              <tr>
                <th>Sales</th>
                <th class="num">Visit</th>
                <th class="bar-col">Tugas lengkap</th>
                <th class="num">Population</th>
                <th class="num">Inventory</th>
                <th class="bar-col">Order / Strike</th>
                <th class="num">Nilai order</th>
                <th class="num">No order</th>
                <th class="num">Skip</th>
                <th class="num">Rak</th>
              </tr>
            </thead>
            <tbody v-for="g in salesByCompany" :key="'t' + g.key">
              <tr v-if="multiCompany" class="co-row"><td colspan="10"><font-awesome-icon icon="building" /> {{ g.name }}</td></tr>
              <template v-for="r in g.rows" :key="'t' + rowKey(r)">
              <tr class="clickable" :class="{ 'row-open': expanded.has('t' + rowKey(r)) }" @click="toggleRow({ ...r, sales_id: 't' + r.sales_id })">
                <td>
                  <div class="s-name">
                    <font-awesome-icon :icon="expanded.has('t' + rowKey(r)) ? 'chevron-down' : 'chevron-right'" class="caret" />
                    {{ r.name }}
                  </div>
                  <div class="td-muted small">{{ r.team_label }}</div>
                </td>
                <td class="num">{{ r.task_visits ?? 0 }}</td>
                <td class="bar-col">
                  <template v-if="r.task_visits">
                    <div class="bar"><div class="fill" :class="pctClass(r.tasks_complete_pct)" :style="{ width: (r.tasks_complete_pct ?? 0) + '%' }"></div></div>
                    <span class="bar-text">{{ r.tasks_complete }}/{{ r.task_visits }} · {{ r.tasks_complete_pct }}%</span>
                  </template>
                  <span v-else class="td-muted small">-</span>
                </td>
                <td class="num">{{ r.population_done ?? 0 }}</td>
                <td class="num">{{ r.inventory_done ?? 0 }}</td>
                <td class="bar-col">
                  <template v-if="r.task_visits">
                    <div class="bar"><div class="fill" :class="pctClass(r.strike_rate)" :style="{ width: (r.strike_rate ?? 0) + '%' }"></div></div>
                    <span class="bar-text">{{ r.orders }}/{{ r.task_visits }} · {{ r.strike_rate }}%</span>
                  </template>
                  <span v-else class="td-muted small">-</span>
                </td>
                <td class="num">{{ r.order_value ? fmtRpShort(r.order_value) : '-' }}</td>
                <td class="num">{{ r.no_order ?? 0 }}</td>
                <td class="num" :class="{ 'warn-t': r.task_skips }">{{ r.task_skips ?? 0 }}</td>
                <td class="num">{{ r.racks_counted ?? 0 }}/{{ r.racks_total ?? 0 }}</td>
              </tr>
              <tr v-if="expanded.has('t' + rowKey(r))" class="detail-row">
                <td colspan="10">
                  <div class="detail-box">
                    <div v-if="!r.task_visit_list?.length" class="td-muted small">Belum ada visit dengan Tugas.</div>
                    <table v-else class="sub-table">
                      <thead>
                        <tr><th>Tanggal</th><th>Customer</th><th class="num">Durasi</th><th class="tk">Pop</th><th class="tk">Inv</th><th class="tk">SKP</th><th class="tk">Order</th><th>Order / catatan</th><th class="num">Nilai</th></tr>
                      </thead>
                      <tbody>
                        <tr v-for="v in r.task_visit_list" :key="v.id">
                          <td>{{ fmtDate(v.date) }} <span class="td-muted">{{ fmtTime(v.check_in_at) }}</span></td>
                          <td>{{ v.customer }} <span v-if="!v.complete" class="chip warn">Belum lengkap</span></td>
                          <td class="num">{{ v.duration !== null ? v.duration + ' mnt' : '-' }}</td>
                          <td v-for="k in ['population', 'inventory', 'skp', 'order']" :key="k" class="tk">
                            <span class="tk-mark" :class="taskCls(taskOf(v, k).status)" :title="taskOf(v, k).note || taskOf(v, k).status">{{ taskMark(taskOf(v, k).status) }}</span>
                          </td>
                          <td>
                            <template v-if="v.order">{{ v.order.name }}</template>
                            <template v-else-if="v.no_order">No order · {{ taskOf(v, 'order').note }}</template>
                            <span v-else class="td-muted">-</span>
                            <div v-for="t in v.tasks.filter(t => t.status === 'skipped' && t.key !== 'skp')" :key="t.key" class="td-muted small">{{ t.name }} di-skip: {{ t.note }}</div>
                          </td>
                          <td class="num">{{ v.order_value ? fmtRp(v.order_value) : '-' }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </td>
              </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- SKIP & NO ORDER -->
        <div v-else-if="tab === 'issues'" class="table-wrap">
          <div v-if="reasons.length" class="reasons">
            <div class="detail-title">Alasan paling sering</div>
            <span v-for="x in reasons" :key="x.task + x.reason" class="chip" :class="x.type === 'no_order' ? 'muted' : 'warn'">{{ x.task }}: {{ x.reason }} · {{ x.count }}×</span>
          </div>
          <div v-if="!issues.length" class="td-center"><font-awesome-icon icon="circle-check" size="2x" class="good-t" /><div class="mt-2">Tidak ada tugas di-skip / visit tanpa order.</div></div>
          <table v-else class="rpt-table">
            <thead>
              <tr><th v-if="multiCompany">Company</th><th>Tanggal</th><th>Sales</th><th>Customer</th><th>Tugas</th><th>Jenis</th><th>Alasan</th></tr>
            </thead>
            <tbody>
              <tr v-for="v in pagedList" :key="v.visit_id + v.task">
                <td v-if="multiCompany">{{ v.company_name }}</td>
                <td>{{ fmtDate(v.date) }}</td>
                <td>{{ v.sales }}</td>
                <td>{{ v.customer }}</td>
                <td>{{ v.task_name }}</td>
                <td><span class="chip" :class="v.type === 'no_order' ? 'muted' : 'warn'">{{ v.type_label }}</span></td>
                <td>{{ v.note || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- VISIT BERMASALAH -->
        <div v-else-if="tab === 'flagged'" class="table-wrap">
          <div v-if="!flagged.length" class="td-center"><font-awesome-icon icon="circle-check" size="2x" class="good-t" /><div class="mt-2">Tidak ada visit bermasalah di bulan ini.</div></div>
          <table v-else class="rpt-table">
            <thead>
              <tr><th v-if="multiCompany">Company</th><th>Tanggal</th><th>Sales</th><th>Customer</th><th>Check-in / out</th><th class="num">Jarak in / out</th><th class="num">Durasi</th><th>Alasan</th><th>Catatan</th></tr>
            </thead>
            <tbody>
              <tr v-for="v in pagedList" :key="v.id">
                <td v-if="multiCompany">{{ v.company_name }}</td>
                <td>{{ fmtDate(v.date) }}</td>
                <td>{{ v.sales }}</td>
                <td>{{ v.customer }} <span v-if="v.blind" class="chip muted">Blind</span></td>
                <td>{{ fmtTime(v.check_in_at) }} – {{ fmtTime(v.check_out_at) }}</td>
                <td class="num">
                  <span :class="{ 'bad-t': v.distance_m > data.settings.radius_m }">{{ fmtDist(v.distance_m) }}</span>
                  <span class="td-muted"> / </span>
                  <span :class="{ 'warn-t': v.checkout_far }">{{ fmtDist(v.checkout_distance_m) }}</span>
                </td>
                <td class="num" :class="{ 'warn-t': v.duration !== null && v.duration < data.settings.short_minutes && (v.distance_m === null || v.distance_m >= (data.settings.trusted_radius_m ?? 15)) }">{{ v.duration !== null ? v.duration + ' mnt' : '-' }}</td>
                <!-- Alasan check-in di luar radius / GPS lemah (diisi sales); catatan di tooltip -->
                <td>
                  <span v-if="v.out_of_range_reason" class="chip info" :title="v.out_of_range_note || v.out_of_range_reason">
                    {{ v.out_of_range_reason }}<font-awesome-icon v-if="v.out_of_range_note" icon="circle-info" style="margin-left: 4px" />
                  </span>
                  <span v-else class="td-muted">–</span>
                </td>
                <td><span v-for="f in v.flags" :key="f" class="chip" :class="f.startsWith('Check-out') ? 'muted' : 'warn'">{{ f }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- TERLEWAT & BATAL -->
        <div v-else class="table-wrap">
          <div v-if="!missed.length" class="td-center"><font-awesome-icon icon="circle-check" size="2x" class="good-t" /><div class="mt-2">Tidak ada visit terlewat / dibatalkan.</div></div>
          <table v-else class="rpt-table">
            <thead>
              <tr><th v-if="multiCompany">Company</th><th>Jadwal</th><th>Sales</th><th>Customer</th><th>Status</th><th>Alasan batal / skip</th><th>Dijadwal ulang</th></tr>
            </thead>
            <tbody>
              <tr v-for="v in pagedList" :key="v.id">
                <td v-if="multiCompany">{{ v.company_name }}</td>
                <td>{{ fmtDateTime(v.planned_at) }}</td>
                <td>{{ v.sales }}</td>
                <td>{{ v.customer }}</td>
                <td><span class="chip" :class="v.status === 'overdue' ? 'bad' : 'muted'">{{ v.label }}</span></td>
                <td>{{ v.remark || '-' }}</td>
                <td>{{ v.status !== 'overdue' ? (v.rescheduled ? 'Ya' : 'Tidak') : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- PAGINATION (list) -->
        <div v-if="['flagged', 'missed', 'issues'].includes(tab) && activeList.length > perPage" class="pager">
          <span class="td-muted">{{ (page - 1) * perPage + 1 }}–{{ Math.min(page * perPage, activeList.length) }} dari {{ activeList.length }}</span>
          <div class="pager-right">
            <button class="pg-btn" :disabled="page === 1" @click="page--"><font-awesome-icon icon="chevron-left" /></button>
            <span class="pg-info">Hal. {{ page }} / {{ totalPages }}</span>
            <button class="pg-btn" :disabled="page === totalPages" @click="page++"><font-awesome-icon icon="chevron-right" /></button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.visit-report { --text-muted: #64748b; }
.tasks-note { padding: 0 4px 10px; }
.chk-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: #475569; cursor: pointer; }
.reasons { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 0 4px 12px; }
.reasons .detail-title { width: 100%; margin: 0 0 2px; }
.tk { text-align: center; width: 46px; }
.tk-mark { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; font-size: 0.75rem; font-weight: 800; }
.tk-mark.good { background: rgba(34,197,94,0.15); color: #16a34a; }
.tk-mark.bad { background: rgba(239,68,68,0.15); color: #dc2626; }
.tk-mark.muted { background: rgba(100,116,139,0.12); color: #64748b; }
.breadcrumb-card, .controls-card, .list-card, .kpi { background: var(--bg-card); border-radius: 10px; box-shadow: 0 1px 3px var(--shadow-color); }
.breadcrumb-card { padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.breadcrumb-left { display: flex; flex-direction: column; gap: 6px; }
.breadcrumb-title { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-primary); }
.breadcrumb-title svg { color: #6366f1; }
.breadcrumb-path { display: flex; align-items: center; gap: 8px; }
.breadcrumb-item { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-muted); }
.breadcrumb-item.active { color: #6366f1; font-weight: 700; }
.breadcrumb-separator { font-size: 0.7rem; color: var(--text-muted); opacity: 0.6; }

.controls-card { padding: 12px 16px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.controls-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.form-select-sm { padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.month-input { width: 160px; }
.sales-select { min-width: 200px; }
.team-select { position: relative; display: inline-flex; align-items: center; }
.team-select .team-icon { position: absolute; left: 10px; color: #6366f1; font-size: 0.8rem; pointer-events: none; }
.team-select select { padding-left: 30px; min-width: 200px; font-weight: 600; color: #4f46e5; background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.3); }
.btn-icon { width: 34px; height: 34px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-card); color: var(--text-primary); cursor: pointer; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; }
.btn-outline-purple { border: 1px solid #6366f1; background: transparent; color: #4f46e5; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }

.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 12px; }
.kpi { padding: 14px 16px; }
.kpi.clickable { cursor: pointer; }
.kpi.clickable:hover { box-shadow: 0 0 0 1px #6366f1; }
.kpi-label { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); display: flex; align-items: center; gap: 6px; }
.kpi-label svg { color: #6366f1; }
.kpi-value { font-size: 1.7rem; font-weight: 800; color: var(--text-primary); margin: 4px 0 2px; }
.kpi-value small { font-size: 0.9rem; margin-left: 2px; }
.kpi-sub { font-size: 0.74rem; color: var(--text-muted); }

.list-card { padding: 12px 16px; }
.tab-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: none; border-radius: 8px; background: transparent; color: var(--text-muted); font-size: 0.82rem; font-weight: 700; cursor: pointer; }
.tabs button.active { background: #6366f1; color: #fff; }
.badge-n { min-width: 20px; padding: 0 6px; border-radius: 99px; background: rgba(239,68,68,0.15); color: #dc2626; font-size: 0.7rem; }
.tabs button.active .badge-n { background: rgba(255,255,255,0.25); color: #fff; }

.table-wrap { overflow-x: auto; }
.rpt-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.rpt-table th { text-align: left; padding: 8px 10px; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.rpt-table td { padding: 9px 10px; border-bottom: 1px solid var(--border-main); color: var(--text-primary); vertical-align: middle; }
.rpt-table tr.clickable { cursor: pointer; }
.rpt-table tr.clickable:hover td { background: var(--bg-nav-hover); }
.num { text-align: right !important; white-space: nowrap; }
.s-name { font-weight: 700; }
.small { font-size: 0.72rem; }
.bar-col { min-width: 180px; }
.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.bar-text { display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 0.74rem; color: var(--text-muted); }

.good, .fill.good { color: #16a34a; } .fill.good { background: #22c55e; }
.warn, .fill.warn { color: #d97706; } .fill.warn { background: #f59e0b; }
.bad, .fill.bad { color: #dc2626; } .fill.bad { background: #ef4444; }
.fill.muted { background: transparent; }
.kpi-value.muted { color: var(--text-muted); }
.good-t { color: #16a34a; font-weight: 700; }
.bad-t { color: #dc2626; font-weight: 700; }
.warn-t { color: #d97706; font-weight: 700; }

.chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.good { background: rgba(34,197,94,0.12); color: #16a34a; }
.chip.info { background: rgba(99,102,241,0.12); color: #4f46e5; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }

.pager { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 10px; font-size: 0.8rem; }
.pager-right { display: flex; align-items: center; gap: 6px; }
.pg-btn { width: 30px; height: 30px; border: 1px solid var(--border-main); border-radius: 6px; background: var(--bg-card); color: var(--text-primary); cursor: pointer; }
.pg-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.caret { font-size: 0.65rem; color: #6366f1; margin-right: 4px; width: 10px; }
.row-open td { background: rgba(99,102,241,0.05); }
.detail-row > td { padding: 0 10px 12px; background: rgba(99,102,241,0.03); }
.detail-box { border: 1px solid var(--border-main); border-radius: 10px; padding: 12px 14px; background: var(--bg-card); }
.detail-stats { display: flex; flex-wrap: wrap; gap: 8px 22px; align-items: center; margin-bottom: 10px; }
.detail-stats > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.detail-stats b { font-size: 1rem; color: var(--text-primary); }
.detail-links { flex-direction: row !important; gap: 14px; margin-left: auto; }
.btn-link { border: none; background: none; color: #4f46e5; font-size: 0.78rem; font-weight: 600; cursor: pointer; padding: 0; text-decoration: underline; }
.btn-link:disabled { color: var(--text-muted); text-decoration: none; cursor: default; }
.detail-title { font-size: 0.78rem; font-weight: 800; color: var(--text-primary); margin: 10px 0 6px; }
.sub-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); }
.co-row td { background: rgba(99,102,241,0.06); font-weight: 800; color: #4f46e5; font-size: 0.8rem; padding: 7px 10px; }
.co-row svg, .co-icon { color: #6366f1; margin-right: 4px; }
.company-select select { min-width: 220px; }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
</style>