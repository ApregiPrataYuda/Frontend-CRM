<script setup>
/**
 * Data Reports > Sales Funnel.
 * GET /mobile/sales-funnel?month=YYYY-MM
 * Kohort: dokumen yang DIBUAT di bulan terpilih, dilihat sudah sampai tahap mana hari ini.
 * Daftar "Macet" = kondisi hari ini (tidak terikat bulan).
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
const tab = ref('sales') // company | sales | stuck | inquiry
const stuckTab = ref('expired_quotations')

async function load() {
  loading.value = true
  openSales.value = new Set()
  try {
    const res = await api.get('/mobile/sales-funnel', { params: { month: month.value } })
    data.value = res.data?.data ?? null
  } catch (e) {
    data.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat sales funnel')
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

const STAGES = [
  { key: 'quotation', label: 'Quotation', icon: 'file-lines' },
  { key: 'sales_order', label: 'Sales Order', icon: 'cart-shopping' },
  { key: 'delivered', label: 'Delivery', icon: 'box-open' },
  { key: 'invoiced', label: 'Invoice', icon: 'file-invoice' },
  { key: 'paid', label: 'Lunas', icon: 'circle-check' },
]
const RANK = { quotation: 0, sales_order: 1, delivered: 2, invoiced: 3, paid: 4 }
const STAGE_LABEL = { quotation: 'Quotation', sales_order: 'SO', delivered: 'Terkirim', invoiced: 'Ter-invoice', paid: 'Lunas', cancelled: 'Batal' }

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
const visible = computed(() => new Set(salesRows.value.map(s => s.sales_id)))
watch(teamKey, () => { salesId.value = '' })
watch(companyId, () => { teamKey.value = ''; salesId.value = '' })
const companyRows = computed(() => companies.value.filter(inCompany))

const orders = computed(() => (data.value?.orders ?? []).filter(o => visible.value.has(o.sales_id)))
const inquiries = computed(() => (data.value?.inquiries ?? []).filter(i => visible.value.has(i.sales_id)))

// ── FUNNEL (dihitung ulang sesuai filter; rumus sama dengan backend) ──
function funnelOf(os, iq) {
  const live = os.filter(o => !o.cancelled)
  const stages = {}
  let prev = null
  for (const s of STAGES) {
    const set = s.key === 'quotation' ? os : live.filter(o => (RANK[o.stage] ?? -1) >= RANK[s.key])
    const count = set.length
    stages[s.key] = { count, amount: set.reduce((a, o) => a + (o.amount || 0), 0), conversion: prev === null ? null : (prev > 0 ? Math.round(count / prev * 100) : null) }
    prev = count
  }
  const avg = arr => { const v = arr.filter(x => x !== null && x !== undefined); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null }
  const quoted = iq.filter(i => i.quoted).length
  const cancelled = os.filter(o => o.cancelled)
  return {
    inquiry: { count: iq.length, quoted, lost: iq.filter(i => i.closed && !i.quoted).length, conversion: iq.length ? Math.round(quoted / iq.length * 100) : null },
    stages,
    cancelled: { count: cancelled.length, amount: cancelled.reduce((a, o) => a + (o.amount || 0), 0) },
    win_rate: os.length ? Math.round(stages.sales_order.count / os.length * 100) : null,
    avg_days: {
      inquiry_to_quotation: avg(iq.map(i => i.days_to_quo)),
      quotation_to_so: avg(os.map(o => o.days_to_so)),
      so_to_delivery: avg(os.map(o => o.days_to_do)),
      delivery_to_invoice: avg(os.map(o => o.days_to_inv)),
    },
  }
}
const f = computed(() => funnelOf(orders.value, inquiries.value))
const rowFunnel = r => funnelOf(orders.value.filter(o => o.sales_id === r.sales_id), inquiries.value.filter(i => i.sales_id === r.sales_id))
const funnelMax = computed(() => Math.max(1, f.value.inquiry.count, f.value.stages.quotation.count))
const barW = n => Math.max(n ? 6 : 0, n / funnelMax.value * 100)

// ── PER SALES ──
const sortBy = ref('win')
const sortedSales = computed(() => {
  const rows = salesRows.value.map(r => ({ ...r, fx: rowFunnel(r) }))
  const nz = v => (v === null || v === undefined ? -1 : v)
  const by = {
    win: (a, b) => nz(a.fx.win_rate) - nz(b.fx.win_rate),
    quotation: (a, b) => b.fx.stages.quotation.count - a.fx.stages.quotation.count,
    so_amount: (a, b) => b.fx.stages.sales_order.amount - a.fx.stages.sales_order.amount,
    name: (a, b) => a.name.localeCompare(b.name),
  }[sortBy.value]
  return rows.sort((a, b) => (a.company_name || '').localeCompare(b.company_name || '') || by(a, b) || a.name.localeCompare(b.name))
})
const openSales = ref(new Set())
function toggleSales(r) {
  const s = new Set(openSales.value)
  s.has(r.sales_id) ? s.delete(r.sales_id) : s.add(r.sales_id)
  openSales.value = s
}
const ordersOf = sid => orders.value.filter(o => o.sales_id === sid).slice().sort((a, b) => String(b.created).localeCompare(String(a.created)))

// ── MACET ──
const STUCK = [
  { key: 'expired_quotations', label: 'Quotation kedaluwarsa', hint: 'Masa berlaku lewat, belum jadi SO', since: 'Kedaluwarsa' },
  { key: 'not_delivered', label: 'SO belum dikirim', hint: 'SO terkonfirmasi, DO belum selesai', since: 'Sejak konfirmasi' },
  { key: 'not_invoiced', label: 'Terkirim belum di-invoice', hint: 'DO selesai, invoice belum dibuat', since: 'Sejak terkirim' },
  { key: 'failed', label: 'Gagal masuk Odoo', hint: 'Transaksi CRM gagal terkirim ke Odoo', since: 'Dibuat' },
]
const stuckOf = k => (data.value?.stuck?.[k] ?? []).filter(x => visible.value.has(x.sales_id))
const stuckTotal = computed(() => STUCK.reduce((a, s) => a + stuckOf(s.key).length, 0))

// ── FORMAT ──
const rp = v => 'Rp ' + Math.round(Number(v) || 0).toLocaleString('id-ID')
const rpShort = v => {
  const n = Number(v) || 0, a = Math.abs(n)
  if (a >= 1e9) return 'Rp ' + (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M'
  if (a >= 1e6) return 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt'
  return rp(n)
}
const fmtDate = d => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-')
const dayTxt = v => (v === null || v === undefined ? '-' : `${String(v).replace('.', ',')} hari`)
const pctClass = p => (p === null || p === undefined ? 'muted' : p >= 70 ? 'good' : p >= 40 ? 'warn' : 'bad')
const stageClass = s => ({ quotation: 'muted', sales_order: 'info', delivered: 'info', invoiced: 'warn', paid: 'good', cancelled: 'bad' }[s] || 'muted')
const reasonLabel = r => ({ price: 'Harga', stock: 'Stok', competitor: 'Kompetitor', cancel: 'Batal', no_budget: 'Tidak ada budget', other: 'Lainnya' }[r] || r || '-')

// ── EXPORT CSV ──
function exportCsv() {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = []
  const add = arr => lines.push(arr.map(esc).join(';'))
  const n = v => Math.round(Number(v) || 0)
  const x = f.value
  add([`Sales Funnel ${monthLabel.value} (dokumen dibuat bulan ini, posisi hari ini)`])
  add([])
  add(['Tahap', 'Jumlah', 'Nilai (sblm pajak)', 'Konversi dari tahap sebelumnya %'])
  add(['Inquiry', x.inquiry.count, '', ''])
  add(['Inquiry jadi quotation', x.inquiry.quoted, '', x.inquiry.conversion ?? ''])
  for (const s of STAGES) add([s.label, x.stages[s.key].count, n(x.stages[s.key].amount), x.stages[s.key].conversion ?? ''])
  add(['Batal', x.cancelled.count, n(x.cancelled.amount), ''])
  add([])
  add(['Rata-rata hari', 'Inquiry→Quotation', 'Quotation→SO', 'SO→Delivery', 'Delivery→Invoice'])
  add(['', x.avg_days.inquiry_to_quotation ?? '', x.avg_days.quotation_to_so ?? '', x.avg_days.so_to_delivery ?? '', x.avg_days.delivery_to_invoice ?? ''])
  add([])
  add(['PER SALES'])
  add(['Company', 'Sales', 'Inquiry', 'Quotation', 'SO', 'Delivery', 'Invoice', 'Lunas', 'Batal', 'Win rate %', 'Nilai SO', 'Rata2 Quo→SO (hari)'])
  for (const r of sortedSales.value) {
    const s = r.fx.stages
    add([r.company_name, r.name, r.fx.inquiry.count, s.quotation.count, s.sales_order.count, s.delivered.count, s.invoiced.count, s.paid.count,
         r.fx.cancelled.count, r.fx.win_rate ?? '', n(s.sales_order.amount), r.fx.avg_days.quotation_to_so ?? ''])
  }
  add([])
  add(['DOKUMEN BULAN INI'])
  add(['No.', 'Sales', 'Customer', 'Dibuat', 'Tahap', 'Nilai'])
  for (const o of orders.value) add([o.number, salesName(o.sales_id), o.customer, fmtDate(o.created), STAGE_LABEL[o.stage] ?? o.stage, n(o.amount)])
  for (const s of STUCK) {
    add([])
    add([s.label.toUpperCase(), s.hint])
    add(['No.', 'Sales', 'Customer', 'Nilai', 'Hari', 'Keterangan'])
    for (const i of stuckOf(s.key)) add([i.number, i.sales, i.customer, n(i.amount), i.days ?? '', i.info ?? ''])
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `sales-funnel-${month.value}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
const salesName = sid => (data.value?.sales ?? []).find(s => s.sales_id === sid)?.name ?? '-'
</script>

<template>
  <div class="h-100 d-flex flex-column funnel-report">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="filter" /> Sales Funnel</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Sales Funnel</span>
        </div>
      </div>
      <button class="btn-toolbar btn-outline-purple" :disabled="!data || loading" @click="exportCsv"><font-awesome-icon icon="file-excel" /> Export Excel</button>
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
      <span class="td-muted">Dokumen dibuat {{ monthLabel }} · posisi hari ini</span>
    </div>

    <div v-if="loading" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <div class="top-grid">
        <!-- ── FUNNEL ── -->
        <div class="funnel-card">
          <div class="card-title">Funnel {{ monthLabel }}</div>
          <div class="f-row">
            <div class="f-label"><font-awesome-icon icon="inbox" /> Inquiry</div>
            <div class="f-bar-wrap"><div class="f-bar inq" :style="{ width: barW(f.inquiry.count) + '%' }"><span>{{ f.inquiry.count }}</span></div></div>
            <div class="f-val td-muted small">{{ f.inquiry.quoted }} jadi quotation<template v-if="f.inquiry.lost"> · {{ f.inquiry.lost }} hilang</template></div>
          </div>
          <div class="f-conv"><span :class="pctClass(f.inquiry.conversion)">↓ {{ f.inquiry.conversion ?? '-' }}<template v-if="f.inquiry.conversion !== null">%</template></span> inquiry → quotation</div>
          <template v-for="(s, i) in STAGES" :key="s.key">
            <div v-if="i > 0" class="f-conv"><span :class="pctClass(f.stages[s.key].conversion)">↓ {{ f.stages[s.key].conversion ?? '-' }}<template v-if="f.stages[s.key].conversion !== null">%</template></span></div>
            <div class="f-row">
              <div class="f-label"><font-awesome-icon :icon="s.icon" /> {{ s.label }}</div>
              <div class="f-bar-wrap"><div class="f-bar" :class="'s' + i" :style="{ width: barW(f.stages[s.key].count) + '%' }"><span>{{ f.stages[s.key].count }}</span></div></div>
              <div class="f-val">{{ rpShort(f.stages[s.key].amount) }}</div>
            </div>
          </template>
          <div class="f-cancel"><font-awesome-icon icon="ban" /> Batal: {{ f.cancelled.count }} quotation/SO · {{ rpShort(f.cancelled.amount) }}</div>
        </div>

        <!-- ── KPI ── -->
        <div class="side-kpis">
          <div class="kpi">
            <div class="kpi-label"><font-awesome-icon icon="bullseye" /> Win rate (Quotation → SO)</div>
            <div class="kpi-value" :class="pctClass(f.win_rate)">{{ f.win_rate ?? '-' }}<small v-if="f.win_rate !== null">%</small></div>
            <div class="kpi-sub">{{ f.stages.sales_order.count }} dari {{ f.stages.quotation.count }} quotation jadi SO</div>
          </div>
          <div class="kpi">
            <div class="kpi-label"><font-awesome-icon icon="clock" /> Rata-rata waktu antar tahap</div>
            <div class="days-grid">
              <div><span>Inquiry → Quotation</span><b>{{ dayTxt(f.avg_days.inquiry_to_quotation) }}</b></div>
              <div><span>Quotation → SO</span><b>{{ dayTxt(f.avg_days.quotation_to_so) }}</b></div>
              <div><span>SO → Delivery</span><b>{{ dayTxt(f.avg_days.so_to_delivery) }}</b></div>
              <div><span>Delivery → Invoice</span><b>{{ dayTxt(f.avg_days.delivery_to_invoice) }}</b></div>
            </div>
          </div>
          <div class="kpi clickable" @click="tab = 'stuck'">
            <div class="kpi-label"><font-awesome-icon icon="hourglass-half" /> Transaksi macet (hari ini)</div>
            <div class="kpi-value" :class="stuckTotal ? 'bad' : 'good'">{{ stuckTotal }}</div>
            <div class="kpi-sub">
              <span v-for="s in STUCK" :key="s.key" class="stuck-mini">{{ s.label }} <b>{{ stuckOf(s.key).length }}</b></span>
            </div>
          </div>
        </div>
      </div>

      <!-- ── TAB ── -->
      <div class="list-card flex-grow-1 mb-3">
        <div class="tab-bar">
          <div class="tabs">
            <button v-if="multiCompany" :class="{ active: tab === 'company' }" @click="tab = 'company'"><font-awesome-icon icon="building" /> Per Company</button>
            <button :class="{ active: tab === 'sales' }" @click="tab = 'sales'"><font-awesome-icon icon="users" /> Per Sales</button>
            <button :class="{ active: tab === 'stuck' }" @click="tab = 'stuck'"><font-awesome-icon icon="hourglass-half" /> Macet <span class="badge-n">{{ stuckTotal }}</span></button>
            <button :class="{ active: tab === 'inquiry' }" @click="tab = 'inquiry'"><font-awesome-icon icon="inbox" /> Inquiry <span class="badge-n muted">{{ inquiries.length }}</span></button>
          </div>
          <select v-if="tab === 'sales'" v-model="sortBy" class="form-select-sm">
            <option value="win">Urut: win rate terendah</option>
            <option value="quotation">Urut: quotation terbanyak</option>
            <option value="so_amount">Urut: nilai SO terbesar</option>
            <option value="name">Urut: nama</option>
          </select>
        </div>

        <!-- PER COMPANY -->
        <div v-if="tab === 'company'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr><th>Company</th><th class="num">Inquiry</th><th v-for="s in STAGES" :key="s.key" class="num">{{ s.label }}</th><th class="num">Batal</th><th class="num">Win rate</th><th class="num">Nilai SO</th></tr></thead>
            <tbody>
              <tr v-for="c in companyRows" :key="ckey(c)" class="clickable" @click="companyId = ckey(c); tab = 'sales'">
                <td class="s-name"><font-awesome-icon icon="building" class="co-icon" /> {{ c.company_name }}</td>
                <td class="num">{{ c.inquiry.count }}</td>
                <td v-for="s in STAGES" :key="s.key" class="num">{{ c.stages[s.key].count }}<div v-if="c.stages[s.key].conversion !== null" class="td-muted small">{{ c.stages[s.key].conversion }}%</div></td>
                <td class="num" :class="{ 'bad-t': c.cancelled.count }">{{ c.cancelled.count }}</td>
                <td class="num" :class="pctClass(c.win_rate) + '-t'">{{ c.win_rate ?? '-' }}<template v-if="c.win_rate !== null">%</template></td>
                <td class="num">{{ rpShort(c.stages.sales_order.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- PER SALES -->
        <div v-else-if="tab === 'sales'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr><th>Sales</th><th class="num">Inquiry</th><th v-for="s in STAGES" :key="s.key" class="num">{{ s.label }}</th><th class="num">Batal</th><th class="bar-col">Win rate</th><th class="num">Nilai SO</th><th class="num">Quo → SO</th></tr></thead>
            <tbody>
              <template v-for="r in sortedSales" :key="r.sales_id">
                <tr class="clickable" :class="{ 'row-open': openSales.has(r.sales_id) }" @click="toggleSales(r)">
                  <td>
                    <div class="s-name"><font-awesome-icon :icon="openSales.has(r.sales_id) ? 'chevron-down' : 'chevron-right'" class="caret" /> {{ r.name }}</div>
                    <div class="td-muted small">{{ multiCompany ? r.company_name + ' · ' : '' }}{{ r.team_label }}</div>
                  </td>
                  <td class="num">{{ r.fx.inquiry.count }}<div v-if="r.fx.inquiry.count" class="td-muted small">{{ r.fx.inquiry.quoted }} quoted</div></td>
                  <td v-for="s in STAGES" :key="s.key" class="num">{{ r.fx.stages[s.key].count }}<div v-if="r.fx.stages[s.key].conversion !== null" class="td-muted small">{{ r.fx.stages[s.key].conversion }}%</div></td>
                  <td class="num" :class="{ 'bad-t': r.fx.cancelled.count }">{{ r.fx.cancelled.count || '-' }}</td>
                  <td class="bar-col">
                    <template v-if="r.fx.win_rate !== null">
                      <div class="bar"><div class="fill" :class="pctClass(r.fx.win_rate)" :style="{ width: r.fx.win_rate + '%' }"></div></div>
                      <span class="bar-text">{{ r.fx.win_rate }}%</span>
                    </template>
                    <span v-else class="td-muted small">Belum ada quotation</span>
                  </td>
                  <td class="num">{{ rpShort(r.fx.stages.sales_order.amount) }}</td>
                  <td class="num">{{ dayTxt(r.fx.avg_days.quotation_to_so) }}</td>
                </tr>
                <tr v-if="openSales.has(r.sales_id)" class="detail-row">
                  <td :colspan="5 + STAGES.length">
                    <div class="detail-box">
                      <div v-if="!ordersOf(r.sales_id).length" class="td-muted small">Belum ada quotation/SO yang dibuat bulan ini.</div>
                      <table v-else class="sub-table">
                        <thead><tr><th>No.</th><th>Customer</th><th>Dibuat</th><th>Posisi</th><th class="num">Nilai</th><th class="num">Quo→SO</th><th class="num">SO→DO</th><th class="num">DO→Inv</th></tr></thead>
                        <tbody>
                          <tr v-for="o in ordersOf(r.sales_id)" :key="o.id">
                            <td>{{ o.number }}</td>
                            <td>{{ o.customer }}</td>
                            <td>{{ fmtDate(o.created) }}</td>
                            <td><span class="chip" :class="stageClass(o.stage)">{{ STAGE_LABEL[o.stage] ?? o.stage }}</span></td>
                            <td class="num">{{ rp(o.amount) }}</td>
                            <td class="num">{{ dayTxt(o.days_to_so) }}</td>
                            <td class="num">{{ dayTxt(o.days_to_do) }}</td>
                            <td class="num">{{ dayTxt(o.days_to_inv) }}</td>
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

        <!-- MACET -->
        <div v-else-if="tab === 'stuck'">
          <div class="stuck-tabs">
            <button v-for="s in STUCK" :key="s.key" :class="{ active: stuckTab === s.key }" @click="stuckTab = s.key">
              {{ s.label }} <span class="badge-n" :class="{ muted: !stuckOf(s.key).length }">{{ stuckOf(s.key).length }}</span>
            </button>
          </div>
          <div class="td-muted small mb-2">{{ STUCK.find(s => s.key === stuckTab)?.hint }} · kondisi hari ini, tidak terikat bulan</div>
          <div class="table-wrap">
            <div v-if="!stuckOf(stuckTab).length" class="td-center"><font-awesome-icon icon="circle-check" size="2x" class="good-t" /><div class="mt-2">Tidak ada.</div></div>
            <table v-else class="rpt-table">
              <thead><tr><th>No.</th><th>Sales</th><th>Customer</th><th class="num">Nilai</th><th>{{ STUCK.find(s => s.key === stuckTab)?.since }}</th><th class="num">Sudah</th><th>Keterangan</th></tr></thead>
              <tbody>
                <tr v-for="i in stuckOf(stuckTab)" :key="stuckTab + i.id">
                  <td>{{ i.number }}</td>
                  <td>{{ i.sales }}</td>
                  <td>{{ i.customer }}</td>
                  <td class="num">{{ rp(i.amount) }}</td>
                  <td>{{ fmtDate(i.since) }}</td>
                  <td class="num" :class="i.days > 14 ? 'bad-t' : i.days > 3 ? 'warn-t' : ''">{{ i.days !== null ? i.days + ' hari' : '-' }}</td>
                  <td class="td-muted info-col">{{ i.info || '-' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- INQUIRY -->
        <div v-else class="table-wrap">
          <div v-if="!inquiries.length" class="td-center">Belum ada inquiry di bulan ini.</div>
          <table v-else class="rpt-table">
            <thead><tr><th>No.</th><th>Sales</th><th>Customer</th><th>Dibuat</th><th>Status</th><th class="num">Ke quotation</th><th>Alasan tutup</th></tr></thead>
            <tbody>
              <tr v-for="i in inquiries" :key="i.id">
                <td>{{ i.number }}</td>
                <td>{{ salesName(i.sales_id) }}</td>
                <td>{{ i.customer }}</td>
                <td>{{ fmtDate(i.created) }}</td>
                <td>
                  <span v-if="i.quoted" class="chip good">Jadi quotation</span>
                  <span v-else-if="i.closed" class="chip bad">Ditutup</span>
                  <span v-else class="chip muted">Terbuka</span>
                </td>
                <td class="num">{{ dayTxt(i.days_to_quo) }}</td>
                <td class="td-muted">{{ i.closed ? reasonLabel(i.close_reason) + (i.close_note ? ' · ' + i.close_note : '') : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.funnel-report { --text-muted: #64748b; }
.breadcrumb-card, .controls-card, .list-card, .kpi, .funnel-card { background: var(--bg-card); border-radius: 10px; box-shadow: 0 1px 3px var(--shadow-color); }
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

.top-grid { display: grid; grid-template-columns: 1.6fr 1fr; gap: 12px; margin-bottom: 12px; }
@media (max-width: 1100px) { .top-grid { grid-template-columns: 1fr; } }
.funnel-card { padding: 14px 18px; }
.card-title { font-size: 0.82rem; font-weight: 800; color: var(--text-primary); margin-bottom: 10px; }
.f-row { display: grid; grid-template-columns: 130px 1fr 140px; align-items: center; gap: 10px; }
.f-label { font-size: 0.8rem; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 6px; }
.f-label svg { color: #6366f1; width: 14px; }
.f-bar-wrap { display: flex; justify-content: center; }
.f-bar { height: 30px; border-radius: 6px; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 800; font-size: 0.85rem; min-width: 28px; transition: width 0.3s; }
.f-bar.inq { background: #94a3b8; }
.f-bar.s0 { background: #818cf8; } .f-bar.s1 { background: #6366f1; } .f-bar.s2 { background: #4f46e5; } .f-bar.s3 { background: #4338ca; } .f-bar.s4 { background: #16a34a; }
.f-val { font-size: 0.8rem; font-weight: 700; color: var(--text-primary); text-align: right; }
.f-conv { text-align: center; font-size: 0.72rem; color: var(--text-muted); margin: 2px 0; }
.f-conv span { font-weight: 800; }
.f-cancel { margin-top: 10px; font-size: 0.76rem; color: #dc2626; }

.side-kpis { display: flex; flex-direction: column; gap: 10px; }
.kpi { padding: 14px 16px; }
.kpi.clickable { cursor: pointer; }
.kpi.clickable:hover { box-shadow: 0 0 0 1px #6366f1; }
.kpi-label { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); display: flex; align-items: center; gap: 6px; }
.kpi-label svg { color: #6366f1; }
.kpi-value { font-size: 1.6rem; font-weight: 800; color: var(--text-primary); margin: 4px 0; }
.kpi-value small { font-size: 0.9rem; }
.kpi-sub { font-size: 0.74rem; color: var(--text-muted); }
.days-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; margin-top: 8px; }
.days-grid > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.days-grid b { font-size: 0.95rem; color: var(--text-primary); }
.stuck-mini { display: inline-block; margin-right: 12px; }
.stuck-mini b { color: var(--text-primary); }

.list-card { padding: 12px 16px; }
.tab-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tabs, .stuck-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: none; border-radius: 8px; background: transparent; color: var(--text-muted); font-size: 0.82rem; font-weight: 700; cursor: pointer; }
.tabs button.active { background: #6366f1; color: #fff; }
.stuck-tabs { margin-bottom: 8px; }
.stuck-tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border: 1px solid var(--border-main); border-radius: 99px; background: var(--bg-input); color: var(--text-primary); font-size: 0.78rem; font-weight: 600; cursor: pointer; }
.stuck-tabs button.active { border-color: #6366f1; background: rgba(99,102,241,0.1); color: #4f46e5; }
.badge-n { min-width: 20px; padding: 0 6px; border-radius: 99px; background: rgba(239,68,68,0.15); color: #dc2626; font-size: 0.7rem; text-align: center; }
.badge-n.muted { background: var(--bg-input); color: var(--text-muted); }
.tabs button.active .badge-n { background: rgba(255,255,255,0.25); color: #fff; }

.table-wrap { overflow-x: auto; }
.rpt-table { width: 100%; border-collapse: collapse; font-size: 0.81rem; }
.rpt-table th { text-align: left; padding: 8px 10px; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.rpt-table td { padding: 9px 10px; border-bottom: 1px solid var(--border-main); color: var(--text-primary); vertical-align: middle; }
.clickable { cursor: pointer; }
.rpt-table tr.clickable:hover td { background: var(--bg-nav-hover); }
.num { text-align: right !important; white-space: nowrap; }
.s-name { font-weight: 700; }
.small { font-size: 0.72rem; }
.bar-col { min-width: 140px; }
.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.fill.good { background: #22c55e; } .fill.warn { background: #f59e0b; } .fill.bad { background: #ef4444; }
.bar-text { display: inline-block; margin-top: 4px; font-size: 0.74rem; color: var(--text-muted); }
.info-col { max-width: 360px; white-space: normal; }

.good { color: #16a34a; } .warn { color: #d97706; } .bad { color: #dc2626; } .muted { color: var(--text-muted); }
.good-t { color: #16a34a; font-weight: 700; } .bad-t { color: #dc2626; font-weight: 700; } .warn-t { color: #d97706; font-weight: 700; } .muted-t { color: var(--text-muted); }

.chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.good { background: rgba(34,197,94,0.12); color: #16a34a; }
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
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
</style>