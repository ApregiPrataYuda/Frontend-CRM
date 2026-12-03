<script setup>
/**
 * Data Reports > Sales Report (per bulan).
 * GET /mobile/sales-report?month=YYYY-MM          -> ringkasan, per company, per sales, produk terlaris
 * GET /mobile/sales-report/{salesId}?month=...    -> rincian satu sales (target per customer, produk, invoice)
 * Omzet = invoice posted sebelum pajak (sama dengan Target Sales di aplikasi).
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
const companyId = ref('')
const teamKey = ref('')
const salesId = ref('')
const tab = ref('company') // company | sales | products
const sortBy = ref('percent')

async function load() {
  loading.value = true
  details.value = {}
  expanded.value = new Set()
  try {
    const res = await api.get('/mobile/sales-report', { params: { month: month.value } })
    data.value = res.data?.data ?? null
  } catch (e) {
    data.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat sales report')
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
const rows = computed(() => allSales.value.filter(s => inTeam(s) && (!salesId.value || s.sales_id === Number(salesId.value))))
watch(teamKey, () => { salesId.value = '' })
watch(companyId, () => { teamKey.value = ''; salesId.value = '' })
watch(data, () => { if (!multiCompany.value && tab.value === 'company') tab.value = 'sales' })
watch(salesId, v => { if (v) loadDetail(Number(v)) })

// ── RINGKASAN (ikut filter) ──
const summary = computed(() => {
  const sum = k => rows.value.reduce((a, r) => a + (Number(r[k]) || 0), 0)
  const t = sum('target'), a = sum('achieved')
  return {
    target: t, achieved: a, tax: sum('tax'), total: sum('total'), remaining: Math.max(0, t - a),
    percent: t > 0 ? Math.round(a / t * 100) : null,
    invoices: sum('invoices'), refunds: sum('refunds'), customers: sum('customers'),
    so_count: sum('so_count'), so_amount: sum('so_amount'),
    quo_count: sum('quo_count'), quo_amount: sum('quo_amount'), failed: sum('failed'),
    achieved_count: rows.value.filter(r => r.status === 'achieved').length,
    on_track_count: rows.value.filter(r => r.status === 'on_track').length,
    below_count: rows.value.filter(r => r.status === 'below_target').length,
  }
})
const companyRows = computed(() => companies.value.filter(inCompany))

// ── PER SALES ──
const sortedRows = computed(() => {
  const nz = v => (v === null || v === undefined ? -1 : v)
  const by = {
    percent: (a, b) => nz(a.percent) - nz(b.percent),
    achieved: (a, b) => b.achieved - a.achieved,
    remaining: (a, b) => b.remaining - a.remaining,
    so: (a, b) => b.so_amount - a.so_amount,
    name: (a, b) => a.name.localeCompare(b.name),
  }[sortBy.value]
  return rows.value.slice().sort((a, b) => (a.company_name || '').localeCompare(b.company_name || '') || by(a, b) || a.name.localeCompare(b.name))
})
const salesByCompany = computed(() => {
  const g = new Map()
  for (const r of sortedRows.value) {
    const k = ckey(r)
    if (!g.has(k)) g.set(k, { key: k, name: r.company_name, rows: [] })
    g.get(k).rows.push(r)
  }
  return [...g.values()]
})

// Detail (dimuat saat baris dibuka)
const expanded = ref(new Set())
const details = ref({}) // sales_id -> { loading, data }
async function loadDetail(sid) {
  if (details.value[sid]?.data || details.value[sid]?.loading) return
  details.value = { ...details.value, [sid]: { loading: true, data: null } }
  try {
    const res = await api.get(`/mobile/sales-report/${sid}`, { params: { month: month.value } })
    details.value = { ...details.value, [sid]: { loading: false, data: res.data?.data ?? null } }
  } catch (e) {
    details.value = { ...details.value, [sid]: { loading: false, data: null } }
    toast.error(e?.response?.data?.message || 'Gagal memuat rincian sales')
  }
}
function toggleRow(r) {
  const s = new Set(expanded.value)
  if (s.has(r.sales_id)) s.delete(r.sales_id)
  else { s.add(r.sales_id); loadDetail(r.sales_id) }
  expanded.value = s
}
const openLines = ref(new Set()) // "sid-partner" untuk rincian brand/produk per customer
function toggleLines(sid, pid) {
  const k = `${sid}-${pid}`, s = new Set(openLines.value)
  s.has(k) ? s.delete(k) : s.add(k)
  openLines.value = s
}

// ── PRODUK TERLARIS ──
// Satu sales dipilih -> produk sales itu; selain itu -> seluruh cakupan.
const products = computed(() => {
  if (salesId.value) return details.value[Number(salesId.value)]?.data?.products ?? []
  return data.value?.products ?? []
})
const productNote = computed(() => (salesId.value
  ? `Produk ${rows.value[0]?.name ?? 'sales terpilih'}`
  : 'Seluruh sales dalam cakupan Anda (pilih satu sales untuk melihat produknya)'))

// ── FORMAT ──
const rp = v => 'Rp ' + Math.round(Number(v) || 0).toLocaleString('id-ID')
const rpShort = v => {
  const n = Number(v) || 0, a = Math.abs(n)
  if (a >= 1e9) return 'Rp ' + (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M'
  if (a >= 1e6) return 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt'
  return rp(n)
}
const num = v => (Number(v) || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })
const pctClass = p => (p === null || p === undefined ? 'muted' : p >= 100 ? 'good' : p >= 70 ? 'warn' : 'bad')
const statusClass = s => ({ achieved: 'good', on_track: 'info', below_target: 'bad', no_target: 'muted' }[s] || 'muted')
const fmtDate = d => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-')
const payLabel = p => ({ not_paid: 'Belum bayar', partial: 'Sebagian', in_payment: 'Proses bayar', paid: 'Lunas', reversed: 'Dibalik' }[p] || p || '-')
const payClass = p => ({ paid: 'good', in_payment: 'info', partial: 'warn', not_paid: 'bad' }[p] || 'muted')

// ── EXPORT CSV ──
function exportCsv() {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = []
  const add = arr => lines.push(arr.map(esc).join(';'))
  const n = v => Math.round(Number(v) || 0)
  add([`Sales Report ${monthLabel.value}`])
  add(['Omzet = invoice posted (dikurangi credit note). Target & pencapaian dihitung dari omzet SEBELUM pajak'])
  add([])
  add(['PER COMPANY'])
  add(['Company', 'Sales', 'Target', 'Omzet sblm pajak', 'Pajak', 'Total + pajak', 'Sisa', '%', 'Invoice', 'SO', 'Nilai SO', 'Quotation', 'Nilai Quotation', 'Customer'])
  for (const c of companyRows.value) add([c.company_name, c.sales, n(c.target), n(c.achieved), n(c.tax), n(c.total), n(c.remaining), c.percent ?? '', c.invoices, c.so_count, n(c.so_amount), c.quo_count, n(c.quo_amount), c.customers])
  add([])
  add(['PER SALES'])
  add(['Company', 'Sales', 'Tim', 'Target', 'Omzet sblm pajak', 'Pajak', 'Total + pajak', 'Sisa', '%', 'Status', 'Invoice', 'Credit note', 'Customer', 'SO', 'Nilai SO', 'Quotation', 'Nilai Quotation', 'Transaksi gagal'])
  for (const r of sortedRows.value) {
    add([r.company_name, r.name, r.team_label, n(r.target), n(r.achieved), n(r.tax), n(r.total), n(r.remaining), r.percent ?? '', r.status_label, r.invoices, n(r.refunds), r.customers,
         r.so_count, n(r.so_amount), r.quo_count, n(r.quo_amount), r.failed])
  }
  for (const r of sortedRows.value) {
    const d = details.value[r.sales_id]?.data
    if (!d) continue
    add([])
    add([`RINCIAN ${r.name}`])
    add(['Customer', 'Target', 'Omzet', '%'])
    for (const c of d.customers) add([c.name, n(c.target), n(c.achieved), c.percent ?? ''])
    for (const c of d.other_customers) add([c.name + ' (di luar target)', '', n(c.achieved), ''])
    add([])
    add(['Invoice', 'Tanggal', 'Customer', 'SO', 'Sblm pajak', 'Pajak', 'Total', 'Pembayaran'])
    for (const iv of d.invoices) add([iv.number, iv.date, iv.customer, iv.origin ?? '', n(iv.amount), n(iv.tax), n(iv.total), payLabel(iv.payment)])
  }
  add([])
  add(['PRODUK TERLARIS', productNote.value])
  add(['Kode', 'Produk', 'Brand', 'Qty', 'Satuan', 'Isi karton', 'Qty karton', 'Omzet sblm pajak', 'Pajak', 'Total + pajak', 'Customer'])
  for (const p of products.value) add([p.code ?? '', p.name, p.brand ?? '', p.qty, p.uom ?? '', p.carton_qty ?? '', p.cartons ?? '', n(p.amount), n(p.tax), n(p.total), p.customers])

  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `sales-report-${month.value}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="h-100 d-flex flex-column sales-report">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="chart-bar" /> Sales Report</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Sales Report</span>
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
      <span class="td-muted">{{ monthLabel }} · {{ rows.length }} sales<template v-if="data?.up_to"> · data s.d. {{ fmtDate(data.up_to) }}</template></span>
    </div>

    <div v-if="loading" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <!-- ── KARTU RINGKASAN ── -->
      <div class="kpi-grid">
        <div class="kpi kpi-main">
          <div class="kpi-label"><font-awesome-icon icon="bullseye" /> Omzet vs Target <span class="hint">(sebelum pajak)</span></div>
          <div class="kpi-value" :class="pctClass(summary.percent)">{{ summary.percent ?? '-' }}<small v-if="summary.percent !== null">%</small></div>
          <div class="bar"><div class="fill" :class="pctClass(summary.percent)" :style="{ width: Math.min(100, summary.percent ?? 0) + '%' }"></div></div>
          <div class="kpi-sub">{{ rpShort(summary.achieved) }} dari {{ rpShort(summary.target) }}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="file-invoice" /> Omzet + Pajak</div>
          <div class="kpi-value sm">{{ rpShort(summary.total) }}</div>
          <div class="kpi-sub tax-lines">
            <span>Sblm pajak <b>{{ rpShort(summary.achieved) }}</b></span>
            <span>Pajak <b>{{ rpShort(summary.tax) }}</b></span>
          </div>
          <div class="kpi-sub">{{ summary.invoices }} invoice · {{ summary.customers }} customer<template v-if="summary.refunds"> · CN {{ rpShort(summary.refunds) }}</template></div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="hourglass-half" /> Sisa Target</div>
          <div class="kpi-value sm bad">{{ rpShort(summary.remaining) }}</div>
          <div class="kpi-sub">{{ summary.achieved_count }} achieved · {{ summary.on_track_count }} on track · {{ summary.below_count }} below</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="cart-shopping" /> Sales Order</div>
          <div class="kpi-value sm">{{ rpShort(summary.so_amount) }}</div>
          <div class="kpi-sub">{{ summary.so_count }} SO terkonfirmasi bulan ini</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="file-lines" /> Quotation Terbuka</div>
          <div class="kpi-value sm">{{ rpShort(summary.quo_amount) }}</div>
          <div class="kpi-sub">{{ summary.quo_count }} quotation belum jadi SO</div>
        </div>
      </div>

      <div v-if="summary.failed" class="alert-fail">
        <font-awesome-icon icon="circle-info" /> {{ summary.failed }} transaksi bulan ini <b>gagal terkirim ke Odoo</b> dan belum masuk omzet. Cek kolom "Gagal" di tabel Per Sales.
      </div>

      <!-- ── TAB ── -->
      <div class="list-card flex-grow-1 mb-3">
        <div class="tab-bar">
          <div class="tabs">
            <button v-if="multiCompany" :class="{ active: tab === 'company' }" @click="tab = 'company'"><font-awesome-icon icon="building" /> Per Company</button>
            <button :class="{ active: tab === 'sales' }" @click="tab = 'sales'"><font-awesome-icon icon="users" /> Per Sales</button>
            <button :class="{ active: tab === 'products' }" @click="tab = 'products'"><font-awesome-icon icon="box" /> Produk Terlaris</button>
          </div>
          <select v-if="tab === 'sales'" v-model="sortBy" class="form-select-sm">
            <option value="percent">Urut: pencapaian terendah</option>
            <option value="achieved">Urut: omzet terbesar</option>
            <option value="remaining">Urut: sisa target terbesar</option>
            <option value="so">Urut: nilai SO terbesar</option>
            <option value="name">Urut: nama</option>
          </select>
        </div>

        <!-- PER COMPANY -->
        <div v-if="tab === 'company'" class="table-wrap">
          <table class="rpt-table">
            <thead>
              <tr><th>Company</th><th class="num">Sales</th><th class="num">Target</th><th class="num">Omzet sblm pajak</th><th class="num">Pajak</th><th class="num">Total + pajak</th><th class="bar-col">Pencapaian</th>
                  <th class="num">Sisa</th><th class="num">SO</th><th class="num">Quotation</th><th class="num">Customer</th></tr>
            </thead>
            <tbody>
              <tr v-for="c in companyRows" :key="ckey(c)" class="clickable" title="Klik untuk lihat sales di company ini" @click="companyId = ckey(c); tab = 'sales'">
                <td><div class="s-name"><font-awesome-icon icon="building" class="co-icon" /> {{ c.company_name }}</div></td>
                <td class="num">{{ c.sales }}</td>
                <td class="num">{{ rp(c.target) }}</td>
                <td class="num good-t">{{ rp(c.achieved) }}</td>
                <td class="num">{{ rp(c.tax) }}</td>
                <td class="num">{{ rp(c.total) }}</td>
                <td class="bar-col">
                  <div class="bar"><div class="fill" :class="pctClass(c.percent)" :style="{ width: Math.min(100, c.percent ?? 0) + '%' }"></div></div>
                  <span class="bar-text">{{ c.percent === null ? 'belum ada target' : c.percent + '%' }}</span>
                </td>
                <td class="num">{{ rp(c.remaining) }}</td>
                <td class="num">{{ c.so_count }} · {{ rpShort(c.so_amount) }}</td>
                <td class="num">{{ c.quo_count }} · {{ rpShort(c.quo_amount) }}</td>
                <td class="num">{{ c.customers }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- PER SALES -->
        <div v-else-if="tab === 'sales'" class="table-wrap">
          <div v-if="!sortedRows.length" class="td-center">Tidak ada sales.</div>
          <table v-else class="rpt-table">
            <thead>
              <tr><th>Sales</th><th class="num">Target</th><th class="num">Omzet sblm pajak</th><th class="num">Pajak</th><th class="num">Total + pajak</th><th class="bar-col">Pencapaian</th><th class="num">Sisa</th>
                  <th class="num">Invoice</th><th class="num">SO</th><th class="num">Quotation</th><th class="num">Gagal</th></tr>
            </thead>
            <tbody v-for="g in salesByCompany" :key="g.key">
              <tr v-if="multiCompany" class="co-row"><td colspan="11"><font-awesome-icon icon="building" /> {{ g.name }} <span class="td-muted">· {{ g.rows.length }} sales</span></td></tr>
              <template v-for="r in g.rows" :key="r.sales_id">
                <tr class="clickable" :class="{ 'row-open': expanded.has(r.sales_id) }" title="Klik untuk lihat rincian" @click="toggleRow(r)">
                  <td>
                    <div class="s-name">
                      <font-awesome-icon :icon="expanded.has(r.sales_id) ? 'chevron-down' : 'chevron-right'" class="caret" /> {{ r.name }}
                    </div>
                    <div class="td-muted small">{{ r.team_label }}</div>
                  </td>
                  <td class="num">{{ rp(r.target) }}</td>
                  <td class="num good-t">{{ rp(r.achieved) }}</td>
                  <td class="num">{{ rp(r.tax) }}</td>
                  <td class="num">{{ rp(r.total) }}</td>
                  <td class="bar-col">
                    <template v-if="r.target">
                      <div class="bar"><div class="fill" :class="pctClass(r.percent)" :style="{ width: Math.min(100, r.percent ?? 0) + '%' }"></div></div>
                      <span class="bar-text">{{ r.percent }}% <span class="chip" :class="statusClass(r.status)">{{ r.status_label }}</span></span>
                    </template>
                    <span v-else class="td-muted small">Belum ada target</span>
                  </td>
                  <td class="num" :class="{ 'bad-t': r.remaining }">{{ rp(r.remaining) }}</td>
                  <td class="num">{{ r.invoices }}<div class="td-muted small">{{ r.customers }} cust</div></td>
                  <td class="num">{{ r.so_count }}<div class="td-muted small">{{ rpShort(r.so_amount) }}</div></td>
                  <td class="num">{{ r.quo_count }}<div class="td-muted small">{{ rpShort(r.quo_amount) }}</div></td>
                  <td class="num" :class="{ 'bad-t': r.failed }">{{ r.failed || '-' }}</td>
                </tr>

                <!-- ── DETAIL SALES ── -->
                <tr v-if="expanded.has(r.sales_id)" class="detail-row">
                  <td colspan="11">
                    <div class="detail-box">
                      <div v-if="details[r.sales_id]?.loading" class="td-center small-pad"><div class="spinner-custom"></div></div>
                      <template v-else-if="details[r.sales_id]?.data">
                        <template v-for="d in [details[r.sales_id].data]" :key="'d' + r.sales_id">
                          <div class="detail-stats">
                            <div><span>Target</span><b>{{ rp(d.target) }}</b></div>
                            <div><span>Omzet</span><b class="good-t">{{ rp(d.achieved) }}</b></div>
                            <div><span>Pencapaian</span><b>{{ d.percent ?? '-' }}<template v-if="d.percent !== null">%</template></b></div>
                            <div><span>Target dialokasikan ke customer</span><b>{{ rp(d.allocated) }}</b></div>
                            <div v-if="d.unallocated > 0"><span>Belum dialokasikan</span><b class="warn-t">{{ rp(d.unallocated) }}</b></div>
                          </div>

                          <div class="detail-grid">
                            <div>
                              <div class="detail-title">Target per customer</div>
                              <div v-if="!d.customers.length" class="td-muted small">Target belum dialokasikan ke customer.</div>
                              <table v-else class="sub-table">
                                <thead><tr><th>Customer</th><th class="num">Target</th><th class="num">Omzet</th><th class="bar-col">%</th></tr></thead>
                                <tbody>
                                  <template v-for="c in d.customers" :key="c.partner_id">
                                    <tr :class="{ clickable: c.lines?.length }" @click="c.lines?.length && toggleLines(r.sales_id, c.partner_id)">
                                      <td>
                                        <font-awesome-icon v-if="c.lines?.length" :icon="openLines.has(`${r.sales_id}-${c.partner_id}`) ? 'chevron-down' : 'chevron-right'" class="caret" />
                                        {{ c.name }}
                                      </td>
                                      <td class="num">{{ rpShort(c.target) }}</td>
                                      <td class="num good-t">{{ rpShort(c.achieved) }}</td>
                                      <td class="bar-col">
                                        <div class="bar"><div class="fill" :class="pctClass(c.percent)" :style="{ width: Math.min(100, c.percent ?? 0) + '%' }"></div></div>
                                        <span class="bar-text">{{ c.percent ?? 0 }}%</span>
                                      </td>
                                    </tr>
                                    <tr v-for="l in (openLines.has(`${r.sales_id}-${c.partner_id}`) ? c.lines : [])" :key="c.partner_id + '-' + l.type + (l.brand_id || l.product_id)" class="line-row">
                                      <td><span class="chip muted">{{ l.type === 'brand' ? 'Brand' : 'Produk' }}</span> {{ l.name }}</td>
                                      <td class="num">{{ rpShort(l.target) }}</td>
                                      <td class="num">{{ rpShort(l.achieved) }}</td>
                                      <td class="num">{{ l.percent ?? 0 }}%</td>
                                    </tr>
                                  </template>
                                  <tr v-for="c in d.other_customers" :key="'o' + c.partner_id" class="other-row">
                                    <td>{{ c.name }} <span class="chip muted">di luar target</span></td>
                                    <td class="num">-</td>
                                    <td class="num">{{ rpShort(c.achieved) }}</td>
                                    <td></td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>

                            <div>
                              <div class="detail-title">Produk terlaris</div>
                              <div v-if="!d.products.length" class="td-muted small">Belum ada penjualan.</div>
                              <table v-else class="sub-table">
                                <thead><tr><th>Produk</th><th class="num">Qty</th><th class="num">Karton</th><th class="num">Sblm pajak</th><th class="num">+ Pajak</th></tr></thead>
                                <tbody>
                                  <tr v-for="p in d.products.slice(0, 10)" :key="p.product_id">
                                    <td><span v-if="p.code" class="td-muted">[{{ p.code }}]</span> {{ p.name }}<div v-if="p.brand" class="td-muted small">{{ p.brand }}</div></td>
                                    <td class="num">{{ num(p.qty) }} <span class="td-muted small">{{ p.uom || '' }}</span></td>
                                    <td class="num">{{ p.cartons !== null ? num(p.cartons) + ' ctn' : '-' }}</td>
                                    <td class="num">{{ rpShort(p.amount) }}</td>
                                    <td class="num">{{ rpShort(p.total) }}</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>

                          <div class="detail-title">Invoice bulan ini ({{ d.invoices.length }})</div>
                          <div v-if="!d.invoices.length" class="td-muted small">Belum ada invoice.</div>
                          <div v-else class="inv-scroll">
                            <table class="sub-table">
                              <thead><tr><th>Tanggal</th><th>No. Invoice</th><th>Customer</th><th>SO</th><th class="num">Sblm pajak</th><th class="num">Pajak</th><th class="num">Total</th><th>Jatuh tempo</th><th>Pembayaran</th></tr></thead>
                              <tbody>
                                <tr v-for="iv in d.invoices" :key="iv.id">
                                  <td>{{ fmtDate(iv.date) }}</td>
                                  <td>{{ iv.number }} <span v-if="iv.type === 'refund'" class="chip bad">Credit note</span></td>
                                  <td>{{ iv.customer }}</td>
                                  <td class="td-muted">{{ iv.origin || '-' }}</td>
                                  <td class="num" :class="{ 'bad-t': iv.amount < 0 }">{{ rp(iv.amount) }}</td>
                                  <td class="num">{{ rp(iv.tax) }}</td>
                                  <td class="num" :class="{ 'bad-t': iv.total < 0 }"><b>{{ rp(iv.total) }}</b></td>
                                  <td>{{ fmtDate(iv.due) }}</td>
                                  <td><span class="chip" :class="payClass(iv.payment)">{{ payLabel(iv.payment) }}</span></td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </template>
                      </template>
                      <div v-else class="td-muted small">Rincian tidak tersedia.</div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- PRODUK TERLARIS -->
        <div v-else class="table-wrap">
          <div class="td-muted small mb-2">{{ productNote }}</div>
          <div v-if="salesId && details[Number(salesId)]?.loading" class="td-center"><div class="spinner-custom"></div></div>
          <div v-else-if="!products.length" class="td-center">Belum ada penjualan di bulan ini.</div>
          <table v-else class="rpt-table">
            <thead><tr><th>#</th><th>Produk</th><th>Brand</th><th class="num">Qty</th><th class="num">Karton</th><th class="num">Omzet sblm pajak</th><th class="num">Pajak</th><th class="num">Total + pajak</th><th class="bar-col">Porsi</th><th class="num">Customer</th></tr></thead>
            <tbody>
              <tr v-for="(p, i) in products" :key="p.product_id">
                <td class="td-muted">{{ i + 1 }}</td>
                <td><span v-if="p.code" class="td-muted">[{{ p.code }}]</span> {{ p.name }}</td>
                <td>{{ p.brand || '-' }}</td>
                <td class="num">{{ num(p.qty) }} <span class="td-muted small">{{ p.uom || '' }}</span></td>
                <td class="num">
                  <template v-if="p.cartons !== null">{{ num(p.cartons) }} ctn<div class="td-muted small">isi {{ num(p.carton_qty) }}</div></template>
                  <span v-else class="td-muted">-</span>
                </td>
                <td class="num good-t">{{ rp(p.amount) }}</td>
                <td class="num">{{ rp(p.tax) }}</td>
                <td class="num">{{ rp(p.total) }}</td>
                <td class="bar-col">
                  <div class="bar"><div class="fill info" :style="{ width: (products[0].amount > 0 ? Math.max(0, p.amount / products[0].amount * 100) : 0) + '%' }"></div></div>
                </td>
                <td class="num">{{ p.customers }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sales-report { --text-muted: #64748b; }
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
.company-select select { min-width: 220px; }
.btn-icon { width: 34px; height: 34px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-card); color: var(--text-primary); cursor: pointer; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; }
.btn-outline-purple { border: 1px solid #6366f1; background: transparent; color: #4f46e5; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }

.kpi-grid { display: grid; grid-template-columns: 1.3fr repeat(4, 1fr); gap: 10px; margin-bottom: 12px; }
.kpi { padding: 14px 16px; min-width: 0; }
.kpi-label { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); display: flex; align-items: center; gap: 6px; }
.kpi-label svg { color: #6366f1; }
.kpi-value { font-size: 1.7rem; font-weight: 800; color: var(--text-primary); margin: 4px 0 4px; white-space: nowrap; }
.kpi-value.sm { font-size: 1.3rem; }
.kpi-value small { font-size: 0.9rem; margin-left: 2px; }
.kpi-sub { font-size: 0.74rem; color: var(--text-muted); margin-top: 4px; }
.kpi-value.muted { color: var(--text-muted); }
@media (max-width: 1100px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }

.hint { font-weight: 500; font-size: 0.68rem; }
.tax-lines { display: flex; gap: 12px; flex-wrap: wrap; }
.tax-lines b { color: var(--text-primary); }
.alert-fail { margin-bottom: 12px; padding: 10px 14px; border-radius: 10px; background: rgba(239,68,68,0.08); color: #b91c1c; font-size: 0.82rem; }

.list-card { padding: 12px 16px; }
.tab-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: none; border-radius: 8px; background: transparent; color: var(--text-muted); font-size: 0.82rem; font-weight: 700; cursor: pointer; }
.tabs button.active { background: #6366f1; color: #fff; }

.table-wrap { overflow-x: auto; }
.rpt-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.rpt-table th { text-align: left; padding: 8px 10px; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.rpt-table td { padding: 9px 10px; border-bottom: 1px solid var(--border-main); color: var(--text-primary); vertical-align: middle; }
.clickable { cursor: pointer; }
.rpt-table tr.clickable:hover td { background: var(--bg-nav-hover); }
.num { text-align: right !important; white-space: nowrap; }
.s-name { font-weight: 700; }
.small { font-size: 0.72rem; }
.bar-col { min-width: 160px; }
.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.bar-text { display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 0.74rem; color: var(--text-muted); }

.good { color: #16a34a; } .fill.good { background: #22c55e; }
.warn { color: #d97706; } .fill.warn { background: #f59e0b; }
.bad { color: #dc2626; } .fill.bad { background: #ef4444; }
.fill.info { background: #6366f1; }
.fill.muted { background: transparent; }
.good-t { color: #16a34a; font-weight: 700; }
.bad-t { color: #dc2626; font-weight: 700; }
.warn-t { color: #d97706; font-weight: 700; }

.chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.good { background: rgba(34,197,94,0.12); color: #16a34a; }
.chip.info { background: rgba(99,102,241,0.12); color: #4f46e5; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }

.caret { font-size: 0.65rem; color: #6366f1; margin-right: 4px; width: 10px; }
.row-open td { background: rgba(99,102,241,0.05); }
.co-row td { background: rgba(99,102,241,0.06); font-weight: 800; color: #4f46e5; font-size: 0.8rem; padding: 7px 10px; }
.co-row svg, .co-icon { color: #6366f1; margin-right: 4px; }
.detail-row > td { padding: 0 10px 12px; background: rgba(99,102,241,0.03); }
.detail-box { border: 1px solid var(--border-main); border-radius: 10px; padding: 12px 14px; background: var(--bg-card); }
.detail-stats { display: flex; flex-wrap: wrap; gap: 8px 24px; margin-bottom: 8px; }
.detail-stats > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.detail-stats b { font-size: 0.98rem; color: var(--text-primary); }
.detail-grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; }
@media (max-width: 1000px) { .detail-grid { grid-template-columns: 1fr; } }
.detail-title { font-size: 0.78rem; font-weight: 800; color: var(--text-primary); margin: 10px 0 6px; }
.sub-table { width: 100%; border-collapse: collapse; font-size: 0.79rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); }
.line-row td { background: var(--bg-input); font-size: 0.76rem; padding-left: 22px; }
.other-row td { color: var(--text-muted); }
.inv-scroll { max-height: 320px; overflow: auto; }
.small-pad { padding: 16px; }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
</style>