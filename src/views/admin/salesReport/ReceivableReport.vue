<script setup>
/**
 * Data Reports > Receivable Report (Piutang) -- posisi hari ini.
 * GET /mobile/receivable-report                          -> ringkasan, per company / sales / customer, invoice overdue & segera jatuh tempo
 * GET /mobile/receivable-report/customers/{partnerId}    -> invoice terbuka satu customer
 * Piutang = sisa tagihan invoice posted (termasuk In Payment), sama dengan credit di aplikasi.
 */
import { ref, computed, watch, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import api from '@/services/api'

const toast = useToast()

const loading = ref(false)
const data = ref(null)
const companyId = ref('')
const teamKey = ref('')
const salesId = ref('')
const tab = ref('company') // company | sales | customers | overdue | soon
const search = ref('')
const onlyOverdue = ref(false)

async function load() {
  loading.value = true
  invoicesOf.value = {}
  openCust.value = new Set()
  try {
    const res = await api.get('/mobile/receivable-report')
    data.value = res.data?.data ?? null
  } catch (e) {
    data.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat receivable report')
  } finally {
    loading.value = false
  }
}
onMounted(load)

const BUCKETS = [
  { key: 'current', label: 'Belum jatuh tempo', cls: 'b-cur' },
  { key: 'd1_30', label: '1–30 hari', cls: 'b-30' },
  { key: 'd31_60', label: '31–60 hari', cls: 'b-60' },
  { key: 'd61_90', label: '61–90 hari', cls: 'b-90' },
  { key: 'd90', label: '> 90 hari', cls: 'b-90p' },
]

// ── FILTER ──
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
const salesOptions = computed(() => allSales.value.filter(inTeam).slice().sort((a, b) => a.name.localeCompare(b.name)))
const salesRows = computed(() => allSales.value.filter(s => inTeam(s) && (!salesId.value || s.sales_id === Number(salesId.value))))
const visibleSales = computed(() => new Set(salesRows.value.map(s => s.sales_id)))
watch(teamKey, () => { salesId.value = '' })
watch(companyId, () => { teamKey.value = ''; salesId.value = '' })
watch(data, () => { if (!multiCompany.value && tab.value === 'company') tab.value = 'sales' })

const customers = computed(() => (data.value?.customers ?? []).filter(c => visibleSales.value.has(c.sales_id)))
const filteredCustomers = computed(() => {
  const q = search.value.trim().toLowerCase()
  return customers.value
    .filter(c => !onlyOverdue.value || c.overdue > 0)
    .filter(c => !q || [c.name, c.code, c.sales, c.area].some(x => (x || '').toLowerCase().includes(q)))
})
const overdueInv = computed(() => (data.value?.overdue_invoices ?? []).filter(i => visibleSales.value.has(i.sales_id)))
const dueSoon = computed(() => (data.value?.due_soon ?? []).filter(i => visibleSales.value.has(i.sales_id)))
const companyRows = computed(() => companies.value.filter(inCompany))

// ── RINGKASAN (ikut filter) ──
const summary = computed(() => {
  const cs = customers.value
  const sum = k => cs.reduce((a, c) => a + (Number(c[k]) || 0), 0)
  const total = sum('total'), overdue = sum('overdue')
  const out = { total, overdue, in_payment: sum('in_payment'), invoices: sum('invoices'), customers: cs.length,
    overdue_customers: cs.filter(c => c.overdue > 0).length, blocked: cs.filter(c => c.blocked).length,
    over_limit: cs.filter(c => (c.usage ?? 0) > 100).length,
    overdue_percent: total > 0 ? Math.round(overdue / total * 100) : null }
  for (const b of BUCKETS) out[b.key] = sum(b.key)
  return out
})

// ── PER SALES: buka daftar customer ──
const openSales = ref(new Set())
function toggleSales(r) {
  const s = new Set(openSales.value)
  s.has(r.sales_id) ? s.delete(r.sales_id) : s.add(r.sales_id)
  openSales.value = s
}
const customersOf = sid => customers.value.filter(c => c.sales_id === sid)

// ── CUSTOMER: buka invoice terbuka ──
const openCust = ref(new Set())
const invoicesOf = ref({}) // partner_id -> { loading, items }
async function toggleCustomer(c) {
  const s = new Set(openCust.value)
  if (s.has(c.partner_id)) { s.delete(c.partner_id); openCust.value = s; return }
  s.add(c.partner_id)
  openCust.value = s
  if (invoicesOf.value[c.partner_id]?.items) return
  invoicesOf.value = { ...invoicesOf.value, [c.partner_id]: { loading: true, items: null } }
  try {
    const res = await api.get(`/mobile/receivable-report/customers/${c.partner_id}`)
    invoicesOf.value = { ...invoicesOf.value, [c.partner_id]: { loading: false, items: res.data?.data ?? [] } }
  } catch (e) {
    invoicesOf.value = { ...invoicesOf.value, [c.partner_id]: { loading: false, items: [] } }
    toast.error(e?.response?.data?.message || 'Gagal memuat invoice customer')
  }
}

// ── PAGINATION list panjang ──
const page = ref(1)
const perPage = 25
const activeList = computed(() => (tab.value === 'customers' ? filteredCustomers.value : tab.value === 'overdue' ? overdueInv.value : tab.value === 'soon' ? dueSoon.value : []))
const totalPages = computed(() => Math.max(1, Math.ceil(activeList.value.length / perPage)))
const paged = computed(() => activeList.value.slice((page.value - 1) * perPage, page.value * perPage))
watch([tab, companyId, teamKey, salesId, search, onlyOverdue, data], () => { page.value = 1 })

// ── FORMAT ──
const rp = v => 'Rp ' + Math.round(Number(v) || 0).toLocaleString('id-ID')
const rpShort = v => {
  const n = Number(v) || 0, a = Math.abs(n)
  if (a >= 1e9) return 'Rp ' + (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M'
  if (a >= 1e6) return 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt'
  return rp(n)
}
const fmtDate = d => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-')
const payLabel = p => ({ not_paid: 'Belum bayar', partial: 'Sebagian', in_payment: 'Proses bayar', paid: 'Lunas' }[p] || p || '-')
const payClass = p => ({ in_payment: 'info', partial: 'warn', not_paid: 'bad' }[p] || 'muted')
const daysText = d => (d === null || d === undefined ? '-' : d > 0 ? `${d} hari lewat` : d === 0 ? 'Hari ini' : `${-d} hari lagi`)
const daysClass = d => (d === null || d === undefined ? '' : d > 90 ? 'bad-t' : d > 30 ? 'warn-t' : d > 0 ? 'warn-t' : 'muted-t')
const pctW = (v, total) => (total > 0 ? Math.max(0, v / total * 100) : 0)

// ── EXPORT CSV ──
function exportCsv() {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = []
  const add = arr => lines.push(arr.map(esc).join(';'))
  const n = v => Math.round(Number(v) || 0)
  const bh = BUCKETS.map(b => b.label)
  add([`Receivable Report per ${fmtDate(data.value.as_of)}`])
  add(['Piutang = sisa tagihan invoice posted (termasuk In Payment)'])
  add([])
  add(['PER COMPANY'])
  add(['Company', 'Total piutang', ...bh, 'Overdue', 'Customer', 'Diblokir'])
  for (const c of companyRows.value) add([c.company_name, n(c.total), ...BUCKETS.map(b => n(c[b.key])), n(c.overdue), c.customers, c.blocked])
  add([])
  add(['PER SALES'])
  add(['Company', 'Sales', 'Tim', 'Total piutang', ...bh, 'Overdue', '% overdue', 'Customer', 'Diblokir'])
  for (const r of salesRows.value) add([r.company_name, r.name, r.team_label, n(r.total), ...BUCKETS.map(b => n(r[b.key])), n(r.overdue), r.overdue_percent ?? '', r.customers, r.blocked])
  add([])
  add(['PER CUSTOMER'])
  add(['Customer', 'Kode', 'Sales', 'Termin', 'Limit', 'Pemakaian %', 'Total piutang', ...bh, 'Overdue', 'Overdue terlama (hari)', 'Invoice', 'Diblokir'])
  for (const c of customers.value) add([c.name, c.code ?? '', c.sales, c.payment_term ?? '', c.limit !== null ? n(c.limit) : '', c.usage ?? '', n(c.total), ...BUCKETS.map(b => n(c[b.key])), n(c.overdue), c.max_days, c.invoices, c.blocked ? 'Ya' : ''])
  add([])
  add(['INVOICE OVERDUE'])
  add(['Invoice', 'Customer', 'Sales', 'SO', 'Tanggal', 'Jatuh tempo', 'Hari lewat', 'Total', 'Sisa', 'Status'])
  for (const i of overdueInv.value) add([i.number, i.customer, i.sales, i.origin ?? '', i.date, i.due, i.days, n(i.total), n(i.residual), payLabel(i.payment)])
  add([])
  add([`JATUH TEMPO ${data.value.settings?.due_soon_days ?? 7} HARI KE DEPAN`])
  add(['Invoice', 'Customer', 'Sales', 'Jatuh tempo', 'Sisa'])
  for (const i of dueSoon.value) add([i.number, i.customer, i.sales, i.due, n(i.residual)])

  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `receivable-report-${data.value.as_of}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="h-100 d-flex flex-column ar-report">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="file-invoice" /> Receivable Report</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Receivable Report</span>
        </div>
      </div>
      <div class="head-actions">
        <button class="btn-toolbar btn-outline-purple" :disabled="loading" @click="load"><font-awesome-icon icon="rotate" /> Muat ulang</button>
        <button class="btn-toolbar btn-outline-purple" :disabled="!data || loading" @click="exportCsv"><font-awesome-icon icon="file-excel" /> Export Excel</button>
      </div>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-left">
        <span class="asof"><font-awesome-icon icon="calendar-check" /> Posisi per {{ data ? fmtDate(data.as_of) : 'hari ini' }}</span>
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
      <span class="td-muted">{{ summary.customers }} customer · {{ summary.invoices }} invoice terbuka</span>
    </div>

    <div v-if="loading" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <!-- ── KARTU ── -->
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="file-invoice" /> Total Piutang</div>
          <div class="kpi-value sm">{{ rpShort(summary.total) }}</div>
          <div class="kpi-sub">{{ summary.invoices }} invoice · {{ summary.customers }} customer<template v-if="summary.in_payment"> · proses bayar {{ rpShort(summary.in_payment) }}</template></div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="calendar-check" /> Belum Jatuh Tempo</div>
          <div class="kpi-value sm good">{{ rpShort(summary.current) }}</div>
          <div class="kpi-sub">{{ dueSoon.length }} invoice jatuh tempo ≤ {{ data.settings?.due_soon_days ?? 7 }} hari</div>
        </div>
        <div class="kpi clickable" @click="tab = 'overdue'">
          <div class="kpi-label"><font-awesome-icon icon="hourglass-half" /> Overdue</div>
          <div class="kpi-value sm bad">{{ rpShort(summary.overdue) }}<small v-if="summary.overdue_percent !== null"> {{ summary.overdue_percent }}%</small></div>
          <div class="kpi-sub">{{ summary.overdue_customers }} customer · {{ overdueInv.length }} invoice</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="circle-xmark" /> Overdue &gt; 90 hari</div>
          <div class="kpi-value sm bad">{{ rpShort(summary.d90) }}</div>
          <div class="kpi-sub">perlu penanganan khusus</div>
        </div>
        <div class="kpi clickable" @click="tab = 'customers'; onlyOverdue = true">
          <div class="kpi-label"><font-awesome-icon icon="ban" /> Customer Diblokir SO</div>
          <div class="kpi-value sm warn">{{ summary.blocked }}</div>
          <div class="kpi-sub">overdue &gt; {{ rpShort(data.settings?.block_amount) }}<template v-if="summary.over_limit"> · {{ summary.over_limit }} melebihi limit</template></div>
        </div>
      </div>

      <!-- ── UMUR PIUTANG ── -->
      <div class="aging-card">
        <div class="aging-title">Umur piutang</div>
        <div class="aging-bar">
          <div v-for="b in BUCKETS" :key="b.key" class="seg" :class="b.cls" :style="{ width: pctW(summary[b.key], summary.total) + '%' }" :title="`${b.label}: ${rp(summary[b.key])}`"></div>
        </div>
        <div class="aging-legend">
          <div v-for="b in BUCKETS" :key="b.key"><span class="dot" :class="b.cls"></span>{{ b.label }} <b>{{ rpShort(summary[b.key]) }}</b></div>
        </div>
      </div>

      <!-- ── TAB ── -->
      <div class="list-card flex-grow-1 mb-3">
        <div class="tab-bar">
          <div class="tabs">
            <button v-if="multiCompany" :class="{ active: tab === 'company' }" @click="tab = 'company'"><font-awesome-icon icon="building" /> Per Company</button>
            <button :class="{ active: tab === 'sales' }" @click="tab = 'sales'"><font-awesome-icon icon="users" /> Per Sales</button>
            <button :class="{ active: tab === 'customers' }" @click="tab = 'customers'"><font-awesome-icon icon="user" /> Per Customer <span class="badge-n muted">{{ customers.length }}</span></button>
            <button :class="{ active: tab === 'overdue' }" @click="tab = 'overdue'"><font-awesome-icon icon="hourglass-half" /> Invoice Overdue <span class="badge-n">{{ overdueInv.length }}</span></button>
            <button :class="{ active: tab === 'soon' }" @click="tab = 'soon'"><font-awesome-icon icon="calendar-check" /> Jatuh Tempo {{ data.settings?.due_soon_days ?? 7 }} Hari <span class="badge-n info">{{ dueSoon.length }}</span></button>
          </div>
          <div v-if="tab === 'customers'" class="cust-tools">
            <label class="chk"><input v-model="onlyOverdue" type="checkbox" /> Hanya yang overdue</label>
            <div class="search-box">
              <font-awesome-icon icon="magnifying-glass" />
              <input v-model="search" placeholder="Cari customer / kode / sales..." />
            </div>
          </div>
        </div>

        <!-- PER COMPANY -->
        <div v-if="tab === 'company'" class="table-wrap">
          <table class="rpt-table">
            <thead>
              <tr><th>Company</th><th class="num">Total piutang</th><th v-for="b in BUCKETS" :key="b.key" class="num">{{ b.label }}</th><th class="num">Overdue</th><th class="num">Customer</th><th class="num">Diblokir</th></tr>
            </thead>
            <tbody>
              <tr v-for="c in companyRows" :key="ckey(c)" class="clickable" @click="companyId = ckey(c); tab = 'sales'">
                <td class="s-name"><font-awesome-icon icon="building" class="co-icon" /> {{ c.company_name }}</td>
                <td class="num"><b>{{ rp(c.total) }}</b></td>
                <td v-for="b in BUCKETS" :key="b.key" class="num" :class="b.key !== 'current' && c[b.key] ? 'bad-t' : ''">{{ c[b.key] ? rp(c[b.key]) : '-' }}</td>
                <td class="num bad-t">{{ rp(c.overdue) }}<div class="td-muted small">{{ c.overdue_percent ?? 0 }}%</div></td>
                <td class="num">{{ c.customers }}</td>
                <td class="num" :class="{ 'warn-t': c.blocked }">{{ c.blocked }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- PER SALES -->
        <div v-else-if="tab === 'sales'" class="table-wrap">
          <table class="rpt-table">
            <thead>
              <tr><th>Sales</th><th class="num">Total piutang</th><th v-for="b in BUCKETS" :key="b.key" class="num">{{ b.label }}</th><th class="bar-col">Overdue</th><th class="num">Customer</th><th class="num">Diblokir</th></tr>
            </thead>
            <tbody>
              <template v-for="r in salesRows" :key="r.sales_id">
                <tr class="clickable" :class="{ 'row-open': openSales.has(r.sales_id) }" @click="toggleSales(r)">
                  <td>
                    <div class="s-name"><font-awesome-icon :icon="openSales.has(r.sales_id) ? 'chevron-down' : 'chevron-right'" class="caret" /> {{ r.name }}</div>
                    <div class="td-muted small">{{ multiCompany ? r.company_name + ' · ' : '' }}{{ r.team_label }}</div>
                  </td>
                  <td class="num"><b>{{ r.total ? rp(r.total) : '-' }}</b></td>
                  <td v-for="b in BUCKETS" :key="b.key" class="num" :class="b.key !== 'current' && r[b.key] ? 'bad-t' : ''">{{ r[b.key] ? rpShort(r[b.key]) : '-' }}</td>
                  <td class="bar-col">
                    <template v-if="r.total">
                      <div class="bar"><div class="fill bad" :style="{ width: (r.overdue_percent ?? 0) + '%' }"></div></div>
                      <span class="bar-text">{{ rpShort(r.overdue) }} · {{ r.overdue_percent ?? 0 }}%</span>
                    </template>
                    <span v-else class="td-muted small">Tidak ada piutang</span>
                  </td>
                  <td class="num">{{ r.customers }}</td>
                  <td class="num" :class="{ 'warn-t': r.blocked }">{{ r.blocked || '-' }}</td>
                </tr>
                <tr v-if="openSales.has(r.sales_id)" class="detail-row">
                  <td :colspan="5 + BUCKETS.length">
                    <div class="detail-box">
                      <div v-if="!customersOf(r.sales_id).length" class="td-muted small">Tidak ada piutang terbuka.</div>
                      <table v-else class="sub-table">
                        <thead><tr><th>Customer</th><th>Termin</th><th class="num">Limit</th><th class="num">Piutang</th><th class="num">Overdue</th><th class="num">Terlama</th><th class="num">Invoice</th><th></th></tr></thead>
                        <tbody>
                          <tr v-for="c in customersOf(r.sales_id)" :key="c.partner_id" class="clickable" @click="tab = 'customers'; search = c.name; onlyOverdue = false">
                            <td>{{ c.name }} <span v-if="c.code" class="td-muted">· {{ c.code }}</span></td>
                            <td class="td-muted">{{ c.payment_term || '-' }}</td>
                            <td class="num">{{ c.limit !== null ? rpShort(c.limit) : '-' }}<div v-if="c.usage !== null" class="small" :class="c.usage > 100 ? 'bad-t' : 'td-muted'">{{ c.usage }}% terpakai</div></td>
                            <td class="num"><b>{{ rp(c.total) }}</b></td>
                            <td class="num" :class="{ 'bad-t': c.overdue }">{{ c.overdue ? rp(c.overdue) : '-' }}</td>
                            <td class="num" :class="daysClass(c.max_days)">{{ c.max_days ? c.max_days + ' hari' : '-' }}</td>
                            <td class="num">{{ c.invoices }}</td>
                            <td><span v-if="c.blocked" class="chip bad">Diblokir SO</span></td>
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

        <!-- PER CUSTOMER -->
        <div v-else-if="tab === 'customers'" class="table-wrap">
          <div v-if="!filteredCustomers.length" class="td-center">Tidak ada customer dengan piutang terbuka.</div>
          <table v-else class="rpt-table">
            <thead>
              <tr><th>Customer</th><th>Sales</th><th class="num">Limit</th><th class="num">Piutang</th><th v-for="b in BUCKETS" :key="b.key" class="num">{{ b.label }}</th><th class="num">Terlama</th></tr>
            </thead>
            <tbody>
              <template v-for="c in paged" :key="c.partner_id + '-' + c.sales_id">
                <tr class="clickable" :class="{ 'row-open': openCust.has(c.partner_id) }" @click="toggleCustomer(c)">
                  <td>
                    <div class="s-name"><font-awesome-icon :icon="openCust.has(c.partner_id) ? 'chevron-down' : 'chevron-right'" class="caret" /> {{ c.name }}
                      <span v-if="c.blocked" class="chip bad">Diblokir SO</span>
                    </div>
                    <div class="td-muted small">{{ [c.code, c.area, c.payment_term].filter(Boolean).join(' · ') }}</div>
                  </td>
                  <td>{{ c.sales }}</td>
                  <td class="num">{{ c.limit !== null ? rpShort(c.limit) : '-' }}<div v-if="c.usage !== null" class="small" :class="c.usage > 100 ? 'bad-t' : 'td-muted'">{{ c.usage }}%</div></td>
                  <td class="num"><b>{{ rp(c.total) }}</b></td>
                  <td v-for="b in BUCKETS" :key="b.key" class="num" :class="b.key !== 'current' && c[b.key] ? 'bad-t' : ''">{{ c[b.key] ? rpShort(c[b.key]) : '-' }}</td>
                  <td class="num" :class="daysClass(c.max_days)">{{ c.max_days ? c.max_days + ' hari' : '-' }}</td>
                </tr>
                <tr v-if="openCust.has(c.partner_id)" class="detail-row">
                  <td :colspan="5 + BUCKETS.length">
                    <div class="detail-box">
                      <div v-if="invoicesOf[c.partner_id]?.loading" class="td-center small-pad"><div class="spinner-custom"></div></div>
                      <table v-else class="sub-table">
                        <thead><tr><th>Invoice</th><th>SO</th><th>Dikirim ke</th><th>Tanggal</th><th>Jatuh tempo</th><th>Umur</th><th class="num">Total</th><th class="num">Dibayar</th><th class="num">Sisa</th><th>Status</th></tr></thead>
                        <tbody>
                          <tr v-for="i in invoicesOf[c.partner_id]?.items ?? []" :key="i.id">
                            <td>{{ i.number }}</td>
                            <td class="td-muted">{{ i.origin || '-' }}</td>
                            <td class="td-muted">{{ i.ship_to || '-' }}</td>
                            <td>{{ fmtDate(i.date) }}</td>
                            <td>{{ fmtDate(i.due) }}</td>
                            <td :class="daysClass(i.days)">{{ daysText(i.days) }}</td>
                            <td class="num">{{ rp(i.total) }}</td>
                            <td class="num">{{ i.paid ? rp(i.paid) : '-' }}</td>
                            <td class="num"><b>{{ rp(i.residual) }}</b></td>
                            <td><span class="chip" :class="payClass(i.payment)">{{ payLabel(i.payment) }}</span></td>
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

        <!-- INVOICE OVERDUE / JATUH TEMPO -->
        <div v-else class="table-wrap">
          <div v-if="!activeList.length" class="td-center">
            <font-awesome-icon icon="circle-check" size="2x" class="good-t" />
            <div class="mt-2">{{ tab === 'overdue' ? 'Tidak ada invoice overdue.' : 'Tidak ada invoice yang jatuh tempo dalam waktu dekat.' }}</div>
          </div>
          <table v-else class="rpt-table">
            <thead><tr><th>Invoice</th><th>Customer</th><th>Sales</th><th>SO</th><th>Tanggal</th><th>Jatuh tempo</th><th>Umur</th><th class="num">Total</th><th class="num">Sisa</th><th>Status</th></tr></thead>
            <tbody>
              <tr v-for="i in paged" :key="i.id">
                <td>{{ i.number }}</td>
                <td>{{ i.customer }}</td>
                <td>{{ i.sales }}</td>
                <td class="td-muted">{{ i.origin || '-' }}</td>
                <td>{{ fmtDate(i.date) }}</td>
                <td>{{ fmtDate(i.due) }}</td>
                <td :class="daysClass(i.days)">{{ daysText(i.days) }}</td>
                <td class="num">{{ rp(i.total) }}</td>
                <td class="num"><b>{{ rp(i.residual) }}</b></td>
                <td><span class="chip" :class="payClass(i.payment)">{{ payLabel(i.payment) }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- PAGINATION -->
        <div v-if="activeList.length > perPage" class="pager">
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
.ar-report { --text-muted: #64748b; }
.breadcrumb-card, .controls-card, .list-card, .kpi, .aging-card { background: var(--bg-card); border-radius: 10px; box-shadow: 0 1px 3px var(--shadow-color); }
.breadcrumb-card { padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.breadcrumb-left { display: flex; flex-direction: column; gap: 6px; }
.breadcrumb-title { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-primary); }
.breadcrumb-title svg { color: #6366f1; }
.breadcrumb-path { display: flex; align-items: center; gap: 8px; }
.breadcrumb-item { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-muted); }
.breadcrumb-item.active { color: #6366f1; font-weight: 700; }
.breadcrumb-separator { font-size: 0.7rem; color: var(--text-muted); opacity: 0.6; }
.head-actions { display: flex; gap: 8px; }

.controls-card { padding: 12px 16px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.controls-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.asof { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 8px; background: rgba(99,102,241,0.08); color: #4f46e5; font-size: 0.82rem; font-weight: 700; }
.form-select-sm { padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.sales-select { min-width: 200px; }
.team-select { position: relative; display: inline-flex; align-items: center; }
.team-select .team-icon { position: absolute; left: 10px; color: #6366f1; font-size: 0.8rem; pointer-events: none; }
.team-select select { padding-left: 30px; min-width: 200px; font-weight: 600; color: #4f46e5; background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.3); }
.company-select select { min-width: 220px; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; }
.btn-outline-purple { border: 1px solid #6366f1; background: transparent; color: #4f46e5; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }

.kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 12px; }
@media (max-width: 1100px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }
.kpi { padding: 14px 16px; min-width: 0; }
.kpi.clickable { cursor: pointer; }
.kpi.clickable:hover { box-shadow: 0 0 0 1px #6366f1; }
.kpi-label { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); display: flex; align-items: center; gap: 6px; }
.kpi-label svg { color: #6366f1; }
.kpi-value { font-size: 1.3rem; font-weight: 800; color: var(--text-primary); margin: 4px 0; white-space: nowrap; }
.kpi-value small { font-size: 0.8rem; }
.kpi-sub { font-size: 0.74rem; color: var(--text-muted); }

.aging-card { padding: 12px 16px; margin-bottom: 12px; }
.aging-title { font-size: 0.78rem; font-weight: 800; color: var(--text-primary); margin-bottom: 8px; }
.aging-bar { display: flex; height: 14px; border-radius: 99px; overflow: hidden; background: var(--border-main); }
.seg { height: 100%; }
.aging-legend { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 8px; font-size: 0.76rem; color: var(--text-muted); }
.aging-legend b { color: var(--text-primary); margin-left: 4px; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; }
.b-cur { background: #22c55e; } .b-30 { background: #facc15; } .b-60 { background: #f59e0b; } .b-90 { background: #f97316; } .b-90p { background: #dc2626; }

.list-card { padding: 12px 16px; }
.tab-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: none; border-radius: 8px; background: transparent; color: var(--text-muted); font-size: 0.82rem; font-weight: 700; cursor: pointer; }
.tabs button.active { background: #6366f1; color: #fff; }
.badge-n { min-width: 20px; padding: 0 6px; border-radius: 99px; background: rgba(239,68,68,0.15); color: #dc2626; font-size: 0.7rem; }
.badge-n.info { background: rgba(99,102,241,0.15); color: #4f46e5; }
.badge-n.muted { background: var(--bg-input); color: var(--text-muted); }
.tabs button.active .badge-n { background: rgba(255,255,255,0.25); color: #fff; }
.cust-tools { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; color: var(--text-primary); cursor: pointer; }
.search-box { display: flex; align-items: center; gap: 8px; min-width: 240px; padding: 5px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-muted); }
.search-box input { flex: 1; border: none; outline: none; background: transparent; color: var(--text-primary); font-size: 0.82rem; }

.table-wrap { overflow-x: auto; }
.rpt-table { width: 100%; border-collapse: collapse; font-size: 0.81rem; }
.rpt-table th { text-align: left; padding: 8px 10px; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.rpt-table td { padding: 9px 10px; border-bottom: 1px solid var(--border-main); color: var(--text-primary); vertical-align: middle; }
.clickable { cursor: pointer; }
.rpt-table tr.clickable:hover td, .sub-table tr.clickable:hover td { background: var(--bg-nav-hover); }
.num { text-align: right !important; white-space: nowrap; }
.s-name { font-weight: 700; }
.small { font-size: 0.72rem; }
.bar-col { min-width: 150px; }
.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.fill.bad { background: #ef4444; }
.bar-text { display: inline-block; margin-top: 4px; font-size: 0.74rem; color: var(--text-muted); }

.good { color: #16a34a; } .bad { color: #dc2626; } .warn { color: #d97706; }
.good-t { color: #16a34a; font-weight: 700; }
.bad-t { color: #dc2626; font-weight: 700; }
.warn-t { color: #d97706; font-weight: 700; }
.muted-t { color: var(--text-muted); }

.chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.info { background: rgba(99,102,241,0.12); color: #4f46e5; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }

.caret { font-size: 0.65rem; color: #6366f1; margin-right: 4px; width: 10px; }
.co-icon { color: #6366f1; margin-right: 4px; }
.row-open td { background: rgba(99,102,241,0.05); }
.detail-row > td { padding: 0 10px 12px; background: rgba(99,102,241,0.03); }
.detail-box { border: 1px solid var(--border-main); border-radius: 10px; padding: 10px 12px; background: var(--bg-card); overflow-x: auto; }
.sub-table { width: 100%; border-collapse: collapse; font-size: 0.79rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); }

.pager { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 10px; font-size: 0.8rem; }
.pager-right { display: flex; align-items: center; gap: 6px; }
.pg-btn { width: 30px; height: 30px; border: 1px solid var(--border-main); border-radius: 6px; background: var(--bg-card); color: var(--text-primary); cursor: pointer; }
.pg-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.small-pad { padding: 16px; }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
</style>