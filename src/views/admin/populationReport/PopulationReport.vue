<script setup>
/**
 * Population Report (rak customer) -- admin / manager. Cakupan data sama dengan Visit Report.
 * Endpoint:
 *   GET /mobile/population-report?from=&to=&stale_days=&low_percent=
 *   GET /mobile/population-report/counts/{id}   detail count + foto
 *   GET /mobile/population-report/racks/{id}    riwayat rak + foto tiap count
 * Tab: Ringkasan · Kepatuhan Count · Ketersediaan · Peluang Order · Coverage Brand · Riwayat Count & Foto
 */
import { ref, computed, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import api from '@/services/api'

const toast = useToast()

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const now = new Date()
const from = ref(ymd(new Date(now.getFullYear(), now.getMonth(), 1)))
const to = ref(ymd(now))
const staleDays = ref(14)
const lowPercent = ref(30)

const loading = ref(false)
const data = ref(null)
const tab = ref('summary') // summary | compliance | availability | opportunity | coverage | counts

const salesId = ref('')
const category = ref('')
const brand = ref('')
const search = ref('')
const onlyStale = ref(false)
const skuStatus = ref('problem') // problem | empty | low | all

async function load() {
  loading.value = true
  try {
    const res = await api.get('/mobile/population-report', {
      params: { from: from.value, to: to.value, stale_days: staleDays.value, low_percent: lowPercent.value },
    })
    data.value = res.data?.data ?? null
  } catch (e) {
    data.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat Population Report')
  } finally {
    loading.value = false
  }
}
onMounted(load)

// ── FILTER (di sisi web) ──
const q = computed(() => search.value.trim().toLowerCase())
const matchSales = r => !salesId.value || (r.sales_ids || []).includes(Number(salesId.value))
const matchCat = r => !category.value || r.category === category.value
const matchText = (...vals) => !q.value || vals.some(v => String(v ?? '').toLowerCase().includes(q.value))
const matchBrand = r => !brand.value || (r.brand || '(tanpa brand)') === brand.value

const racks = computed(() => (data.value?.racks ?? []).filter(r => matchSales(r) && matchCat(r) && matchText(r.customer, r.code, r.branch, r.sales)))
const skus = computed(() => (data.value?.skus ?? []).filter(s => matchSales(s) && matchCat(s) && matchBrand(s) && matchText(s.customer, s.code, s.name, s.sku)))
const installed = computed(() => (data.value?.installed ?? []).filter(s => matchSales(s) && matchCat(s) && matchBrand(s)))
const opps = computed(() => (data.value?.opportunities ?? []).filter(o => matchSales(o) && matchCat(o) && matchText(o.customer, o.sales)))
const counts = computed(() => (data.value?.counts ?? []).filter(c => matchSales(c) && matchCat(c) && matchText(c.customer, c.code, c.counted_by)))
const bySales = computed(() => (data.value?.by_sales ?? []).filter(s => !salesId.value || s.sales_id === Number(salesId.value)))

// Ringkasan dihitung ulang dari rak yang tersaring
const summary = computed(() => {
  const rs = racks.value
  const counted = rs.filter(r => r.counts_in_period > 0).length
  const fills = rs.map(r => r.fill).filter(v => v !== null && v !== undefined)
  return {
    racks: rs.length,
    customers: new Set(rs.map(r => r.customer_id)).size,
    counted,
    compliance: rs.length ? Math.round((counted / rs.length) * 1000) / 10 : null,
    stale: rs.filter(r => r.stale).length,
    never: rs.filter(r => !r.last_count).length,
    fill: fills.length ? Math.round((fills.reduce((a, b) => a + b, 0) / fills.length) * 10) / 10 : null,
    sku_empty: rs.reduce((a, r) => a + r.sku_empty, 0),
    sku_low: rs.reduce((a, r) => a + r.sku_low, 0),
    gap_value: rs.reduce((a, r) => a + (r.gap_value || 0), 0),
    counts: counts.value.length,
    photos: counts.value.reduce((a, c) => a + c.photos, 0),
    skus: installed.value.length,
  }
})

const staleRacks = computed(() => racks.value.filter(r => !onlyStale.value || r.stale).slice().sort((a, b) => (b.days_since ?? 99999) - (a.days_since ?? 99999)))

const skuRows = computed(() => skus.value.filter(s =>
  skuStatus.value === 'all' ? true
    : skuStatus.value === 'problem' ? ['empty', 'low'].includes(s.status)
      : s.status === skuStatus.value,
).slice().sort((a, b) => (a.fill ?? 0) - (b.fill ?? 0)))

const brandAvail = computed(() => {
  const m = {}
  for (const s of skus.value) {
    const b = s.brand || '(tanpa brand)'
    m[b] ??= { brand: b, skus: 0, max: 0, counted: 0, empty: 0, low: 0, gap_value: 0 }
    m[b].skus++; m[b].max += s.max; m[b].counted += Math.min(s.counted, s.max)
    if (s.status === 'empty') m[b].empty++
    if (s.status === 'low') m[b].low++
    m[b].gap_value += s.gap_value || 0
  }
  return Object.values(m).map(b => ({ ...b, fill: b.max ? Math.round((b.counted / b.max) * 1000) / 10 : null })).sort((a, b) => (a.fill ?? 0) - (b.fill ?? 0))
})

const coverage = computed(() => {
  const m = {}
  for (const s of installed.value) {
    m[s.brand] ??= { brand: s.brand, stores: new Set(), racks: new Set(), skus: new Set(), max: 0 }
    m[s.brand].stores.add(s.customer_id); m[s.brand].racks.add(s.rack_id); m[s.brand].skus.add(s.product_id); m[s.brand].max += s.max
  }
  const totalStores = new Set(installed.value.map(s => s.customer_id)).size || 1
  return Object.values(m).map(b => ({
    brand: b.brand, stores: b.stores.size, racks: b.racks.size, skus: b.skus.size, max: b.max,
    reach: Math.round((b.stores.size / totalStores) * 1000) / 10,
  })).sort((a, b) => b.stores - a.stores)
})
const topSkus = computed(() => {
  const m = {}
  for (const s of installed.value) {
    m[s.product_id] ??= { product_id: s.product_id, name: s.name, sku: s.sku, brand: s.brand, stores: new Set(), max: 0 }
    m[s.product_id].stores.add(s.customer_id); m[s.product_id].max += s.max
  }
  return Object.values(m).map(p => ({ ...p, stores: p.stores.size })).sort((a, b) => b.stores - a.stores).slice(0, 50)
})

const openOpp = ref(null)
const oppSkus = cid => skus.value.filter(s => s.customer_id === cid && s.gap > 0).sort((a, b) => (b.gap_value || 0) - (a.gap_value || 0))

// ── DETAIL COUNT / RAK (modal) ──
const modal = ref(null) // { type: 'count'|'rack', loading, data }
const lightbox = ref(null)
async function openCount(id) {
  modal.value = { type: 'count', loading: true, data: null }
  try {
    const res = await api.get(`/mobile/population-report/counts/${id}`)
    modal.value = { type: 'count', loading: false, data: res.data?.data }
  } catch (e) {
    modal.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat detail count')
  }
}
async function openRack(id) {
  modal.value = { type: 'rack', loading: true, data: null }
  try {
    const res = await api.get(`/mobile/population-report/racks/${id}`)
    modal.value = { type: 'rack', loading: false, data: res.data?.data }
  } catch (e) {
    modal.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat riwayat rak')
  }
}

// ── FORMAT ──
const fmtNum = v => (v === null || v === undefined ? '-' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }))
const fmtRp = v => (v === null || v === undefined ? '-' : 'Rp ' + Math.round(v).toLocaleString('id-ID'))
const fmtRpShort = v => {
  if (!v) return 'Rp 0'
  if (v >= 1e9) return `Rp ${(v / 1e9).toFixed(1).replace('.', ',')} M`
  if (v >= 1e6) return `Rp ${(v / 1e6).toFixed(1).replace('.', ',')} jt`
  return fmtRp(v)
}
const fmtDate = d => (d ? new Date(d.replace(' ', 'T')).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const fmtDateTime = d => (d ? new Date(d.replace(' ', 'T')).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-')
const pctClass = v => (v === null || v === undefined ? 'muted' : v >= 80 ? 'good' : v >= 50 ? 'warn' : 'bad')
const statusChip = st => ({ empty: ['bad', 'Kosong'], low: ['warn', 'Menipis'], ok: ['good', 'Aman'], no_max: ['muted', 'Tanpa Max'] }[st] || ['muted', st])

// ── EXPORT CSV (dibuka di Excel) ──
function exportCsv() {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = []
  const add = arr => lines.push(arr.map(esc).join(';'))
  const s = summary.value
  add([`Population Report ${from.value} s/d ${to.value}`])
  add([`Terlambat dihitung > ${staleDays.value} hari; stok menipis < ${lowPercent.value}% Max`])
  add([])
  add(['RINGKASAN'])
  add(['Rak aktif', 'Customer', 'Rak dihitung', 'Kepatuhan %', 'Terlambat', 'Belum pernah', 'Fill rate %', 'SKU kosong', 'SKU menipis', 'Peluang order (Rp)', 'Count', 'Foto'])
  add([s.racks, s.customers, s.counted, s.compliance ?? '', s.stale, s.never, s.fill ?? '', s.sku_empty, s.sku_low, Math.round(s.gap_value), s.counts, s.photos])
  add([])
  add(['KEPATUHAN PER SALES'])
  add(['Sales', 'Customer', 'Rak', 'Dihitung', 'Kepatuhan %', 'Terlambat', 'Belum pernah', 'Count dilakukan', 'Fill rate %', 'SKU kosong', 'Peluang (Rp)'])
  for (const r of bySales.value) add([r.name, r.customers, r.racks, r.counted, r.compliance ?? '', r.stale, r.never, r.counts, r.fill ?? '', r.sku_empty, Math.round(r.gap_value)])
  add([])
  add(['RAK'])
  add(['Kode', 'Customer', 'Cabang', 'Category', 'Sales', 'Count terakhir', 'Hari sejak count', 'Terlambat', 'Count di periode', 'Fill rate %', 'SKU kosong', 'SKU menipis', 'Peluang (Rp)', 'Foto count terakhir'])
  for (const r of racks.value) add([r.code, r.customer, r.branch ?? '', r.category ?? '', r.sales, r.last_count ?? 'Belum pernah', r.days_since ?? '', r.stale ? 'Ya' : 'Tidak', r.counts_in_period, r.fill ?? '', r.sku_empty, r.sku_low, Math.round(r.gap_value), r.last_photos])
  add([])
  add(['KETERSEDIAAN SKU (count terakhir)'])
  add(['Rak', 'Customer', 'Brand', 'SKU', 'Product', 'Max (pcs)', 'Terhitung (pcs)', 'Fill %', 'Status', 'Kurang (pcs)', 'Harga/pcs', 'Nilai kurang (Rp)', 'Tanggal count'])
  for (const x of skus.value) add([x.code, x.customer, x.brand ?? '', x.sku ?? '', x.name, x.max, x.counted, x.fill ?? '', statusChip(x.status)[1], x.gap, x.price ?? '', x.gap_value ?? '', x.last_count ?? ''])
  add([])
  add(['PELUANG ORDER PER CUSTOMER'])
  add(['Customer', 'Category', 'Sales', 'Rak', 'Count terakhir', 'SKU kurang', 'Kurang (pcs)', 'Nilai peluang (Rp)', 'SO setelah count', 'Nilai SO setelah count (Rp)'])
  for (const o of opps.value) add([o.customer, o.category ?? '', o.sales, o.racks, o.last_count ?? '', o.sku_gap, o.gap_qty, Math.round(o.gap_value), o.orders_after, Math.round(o.orders_after_value)])
  add([])
  add(['COVERAGE BRAND'])
  add(['Brand', 'Toko', 'Jangkauan %', 'Rak', 'SKU', 'Total Max (pcs)'])
  for (const b of coverage.value) add([b.brand, b.stores, b.reach, b.racks, b.skus, b.max])
  add([])
  add(['RIWAYAT COUNT'])
  add(['Tanggal', 'Rak', 'Customer', 'Dihitung oleh', 'SKU', 'Total qty (pcs)', 'Foto'])
  for (const c of counts.value) add([c.confirmed_at, c.code, c.customer, c.counted_by, c.sku_count, c.total_qty, c.photos])

  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `population-report-${from.value}_${to.value}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="h-100 d-flex flex-column pop-report">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="chart-line" /> Population Report</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Population Report</span>
        </div>
      </div>
      <button class="btn-toolbar btn-outline-purple" :disabled="!data || loading" @click="exportCsv">
        <font-awesome-icon icon="file-excel" /> Export Excel
      </button>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-left">
        <label class="lbl">Periode</label>
        <input v-model="from" type="date" class="form-select-sm" />
        <span class="td-muted">s/d</span>
        <input v-model="to" type="date" class="form-select-sm" />
        <label class="lbl" title="Rak dianggap terlambat dihitung bila count terakhir lebih lama dari ini">Terlambat &gt;</label>
        <input v-model.number="staleDays" type="number" min="1" max="365" class="form-select-sm num-input" /> <span class="td-muted">hari</span>
        <label class="lbl" title="SKU dianggap menipis bila qty terhitung di bawah persen Max ini">Menipis &lt;</label>
        <input v-model.number="lowPercent" type="number" min="1" max="100" class="form-select-sm num-input" /> <span class="td-muted">% Max</span>
        <button class="btn-toolbar btn-primary" :disabled="loading" @click="load"><font-awesome-icon icon="rotate" /> Terapkan</button>
      </div>
      <div class="controls-left">
        <select v-model="salesId" class="form-select-sm">
          <option value="">Semua sales</option>
          <option v-for="s in data?.sales ?? []" :key="s.id" :value="String(s.id)">{{ s.name }}</option>
        </select>
        <select v-model="category" class="form-select-sm">
          <option value="">Semua category</option>
          <option v-for="c in data?.categories ?? []" :key="c" :value="c">{{ c }}</option>
        </select>
        <select v-model="brand" class="form-select-sm">
          <option value="">Semua brand</option>
          <option v-for="b in data?.brands ?? []" :key="b" :value="b">{{ b }}</option>
        </select>
        <input v-model="search" type="text" class="form-select-sm search-input" placeholder="Cari customer / rak / SKU" />
      </div>
    </div>

    <div v-if="loading" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <!-- ── KPI ── -->
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label"><font-awesome-icon icon="table-cells" /> Rak Aktif</div>
          <div class="kpi-value">{{ summary.racks }}</div>
          <div class="kpi-sub">{{ summary.customers }} customer · {{ summary.skus }} SKU terpasang</div>
        </div>
        <div class="kpi clickable" @click="tab = 'compliance'">
          <div class="kpi-label"><font-awesome-icon icon="calendar-check" /> Kepatuhan Count</div>
          <div class="kpi-value" :class="pctClass(summary.compliance)">{{ summary.compliance ?? '-' }}<small v-if="summary.compliance !== null">%</small></div>
          <div class="kpi-sub">{{ summary.counted }} dari {{ summary.racks }} rak dihitung di periode</div>
        </div>
        <div class="kpi clickable" @click="tab = 'compliance'; onlyStale = true">
          <div class="kpi-label"><font-awesome-icon icon="hourglass-half" /> Terlambat Dihitung</div>
          <div class="kpi-value bad">{{ summary.stale }}</div>
          <div class="kpi-sub">&gt; {{ data.settings.stale_days }} hari · {{ summary.never }} belum pernah</div>
        </div>
        <div class="kpi clickable" @click="tab = 'availability'">
          <div class="kpi-label"><font-awesome-icon icon="boxes-stacked" /> Fill Rate Rak</div>
          <div class="kpi-value" :class="pctClass(summary.fill)">{{ summary.fill ?? '-' }}<small v-if="summary.fill !== null">%</small></div>
          <div class="kpi-sub">qty terhitung ÷ Max (count terakhir)</div>
        </div>
        <div class="kpi clickable" @click="tab = 'availability'; skuStatus = 'problem'">
          <div class="kpi-label"><font-awesome-icon icon="exclamation-triangle" /> SKU Kosong / Menipis</div>
          <div class="kpi-value warn">{{ summary.sku_empty }}<small> / {{ summary.sku_low }}</small></div>
          <div class="kpi-sub">menipis = &lt; {{ data.settings.low_percent }}% Max</div>
        </div>
        <div class="kpi clickable" @click="tab = 'opportunity'">
          <div class="kpi-label"><font-awesome-icon icon="sack-dollar" /> Peluang Order</div>
          <div class="kpi-value">{{ fmtRpShort(summary.gap_value) }}</div>
          <div class="kpi-sub">isi rak sampai Max · harga pricelist customer</div>
        </div>
        <div class="kpi clickable" @click="tab = 'counts'">
          <div class="kpi-label"><font-awesome-icon icon="camera" /> Count & Foto</div>
          <div class="kpi-value">{{ summary.counts }}</div>
          <div class="kpi-sub">{{ summary.photos }} foto di periode</div>
        </div>
      </div>

      <!-- ── TAB ── -->
      <div class="list-card flex-grow-1">
        <div class="tab-bar">
          <div class="tabs">
            <button :class="{ active: tab === 'summary' }" @click="tab = 'summary'"><font-awesome-icon icon="users" /> Per Sales</button>
            <button :class="{ active: tab === 'compliance' }" @click="tab = 'compliance'"><font-awesome-icon icon="calendar-check" /> Kepatuhan Rak <span v-if="summary.stale" class="badge-n">{{ summary.stale }}</span></button>
            <button :class="{ active: tab === 'availability' }" @click="tab = 'availability'"><font-awesome-icon icon="boxes-stacked" /> Ketersediaan</button>
            <button :class="{ active: tab === 'opportunity' }" @click="tab = 'opportunity'"><font-awesome-icon icon="sack-dollar" /> Peluang Order</button>
            <button :class="{ active: tab === 'coverage' }" @click="tab = 'coverage'"><font-awesome-icon icon="tags" /> Coverage Brand</button>
            <button :class="{ active: tab === 'counts' }" @click="tab = 'counts'"><font-awesome-icon icon="camera" /> Riwayat Count & Foto</button>
          </div>
          <span class="td-muted">{{ fmtDate(data.period.from) }} – {{ fmtDate(data.period.to) }}</span>
        </div>

        <!-- PER SALES -->
        <div v-if="tab === 'summary'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr>
              <th>Sales</th><th class="num">Customer</th><th class="num">Rak</th><th class="bar-col">Kepatuhan count</th>
              <th class="num">Terlambat</th><th class="num">Belum pernah</th><th class="num">Count dilakukan</th>
              <th class="num">Fill rate</th><th class="num">SKU kosong</th><th class="num">Peluang order</th>
            </tr></thead>
            <tbody>
              <tr v-for="r in bySales" :key="r.sales_id" class="clickable" @click="salesId = r.sales_id ? String(r.sales_id) : ''; tab = 'compliance'">
                <td class="s-name">{{ r.name }}</td>
                <td class="num">{{ r.customers }}</td>
                <td class="num">{{ r.racks }}</td>
                <td class="bar-col">
                  <div class="bar"><div class="fill" :class="pctClass(r.compliance)" :style="{ width: (r.compliance ?? 0) + '%' }"></div></div>
                  <span class="bar-text"><b :class="pctClass(r.compliance)">{{ r.compliance ?? '-' }}%</b> {{ r.counted }} / {{ r.racks }} rak</span>
                </td>
                <td class="num" :class="{ 'bad-t': r.stale }">{{ r.stale }}</td>
                <td class="num" :class="{ 'warn-t': r.never }">{{ r.never }}</td>
                <td class="num">{{ r.counts }}</td>
                <td class="num" :class="pctClass(r.fill)">{{ r.fill !== null ? r.fill + '%' : '-' }}</td>
                <td class="num">{{ r.sku_empty }}</td>
                <td class="num">{{ fmtRpShort(r.gap_value) }}</td>
              </tr>
              <tr v-if="!bySales.length"><td colspan="10" class="td-center">Tidak ada data</td></tr>
            </tbody>
          </table>
          <div class="td-muted small note">Kepatuhan = rak yang dihitung minimal sekali di periode ÷ rak milik customer yang di-assign ke sales. Klik baris untuk melihat raknya.</div>
        </div>

        <!-- KEPATUHAN PER RAK -->
        <div v-else-if="tab === 'compliance'">
          <label class="chk-inline"><input v-model="onlyStale" type="checkbox" /> Hanya yang terlambat / belum pernah dihitung</label>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr>
                <th>Rak</th><th>Customer</th><th>Sales</th><th>Count terakhir</th><th class="num">Hari</th>
                <th class="num">Count periode</th><th class="num">Fill rate</th><th class="num">Kosong / Menipis</th><th class="num">Foto</th>
              </tr></thead>
              <tbody>
                <tr v-for="r in staleRacks" :key="r.rack_id" class="clickable" @click="openRack(r.rack_id)">
                  <td><b>{{ r.code }}</b><div class="td-muted small">{{ r.spec }}</div></td>
                  <td>{{ r.customer }}<div class="td-muted small">{{ [r.branch, r.category, r.city].filter(Boolean).join(' · ') }}</div></td>
                  <td>{{ r.sales || '-' }}</td>
                  <td>
                    <template v-if="r.last_count">{{ fmtDate(r.last_count) }}<div class="td-muted small">{{ r.last_count_by }}</div></template>
                    <span v-else class="chip bad">Belum pernah</span>
                  </td>
                  <td class="num"><span :class="r.stale ? 'bad-t' : ''">{{ r.days_since ?? '-' }}</span></td>
                  <td class="num">{{ r.counts_in_period }}</td>
                  <td class="num" :class="pctClass(r.fill)">{{ r.fill !== null ? r.fill + '%' : '-' }}</td>
                  <td class="num"><span class="bad-t">{{ r.sku_empty }}</span> / <span class="warn-t">{{ r.sku_low }}</span></td>
                  <td class="num">{{ r.last_photos }}</td>
                </tr>
                <tr v-if="!staleRacks.length"><td colspan="9" class="td-center">Tidak ada rak</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- KETERSEDIAAN -->
        <div v-else-if="tab === 'availability'">
          <div class="detail-title">Per brand (count terakhir)</div>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Brand</th><th class="num">SKU di rak</th><th class="bar-col">Fill rate</th><th class="num">Kosong</th><th class="num">Menipis</th><th class="num">Nilai kurang</th></tr></thead>
              <tbody>
                <tr v-for="b in brandAvail" :key="b.brand" class="clickable" @click="brand = b.brand">
                  <td class="s-name">{{ b.brand }}</td>
                  <td class="num">{{ b.skus }}</td>
                  <td class="bar-col">
                    <div class="bar"><div class="fill" :class="pctClass(b.fill)" :style="{ width: Math.min(b.fill ?? 0, 100) + '%' }"></div></div>
                    <span class="bar-text"><b :class="pctClass(b.fill)">{{ b.fill ?? '-' }}%</b> {{ fmtNum(b.counted) }} / {{ fmtNum(b.max) }} pcs</span>
                  </td>
                  <td class="num bad-t">{{ b.empty }}</td>
                  <td class="num warn-t">{{ b.low }}</td>
                  <td class="num">{{ fmtRpShort(b.gap_value) }}</td>
                </tr>
                <tr v-if="!brandAvail.length"><td colspan="6" class="td-center">Belum ada data count</td></tr>
              </tbody>
            </table>
          </div>

          <div class="detail-title sku-head">
            SKU per rak
            <select v-model="skuStatus" class="form-select-sm">
              <option value="problem">Kosong + menipis</option>
              <option value="empty">Kosong saja</option>
              <option value="low">Menipis saja</option>
              <option value="all">Semua</option>
            </select>
          </div>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Rak</th><th>Customer</th><th>Product</th><th class="num">Max</th><th class="num">Terhitung</th><th class="num">Fill</th><th>Status</th><th class="num">Kurang</th><th class="num">Nilai kurang</th><th>Count</th></tr></thead>
              <tbody>
                <tr v-for="s in skuRows.slice(0, 500)" :key="s.rack_id + '-' + s.product_id" class="clickable" @click="openRack(s.rack_id)">
                  <td><b>{{ s.code }}</b></td>
                  <td>{{ s.customer }}</td>
                  <td>{{ s.name }}<div class="td-muted small">{{ [s.brand, s.sku].filter(Boolean).join(' · ') }}</div></td>
                  <td class="num">{{ fmtNum(s.max) }}</td>
                  <td class="num">{{ fmtNum(s.counted) }}</td>
                  <td class="num" :class="pctClass(s.fill)">{{ s.fill !== null ? s.fill + '%' : '-' }}</td>
                  <td><span class="chip" :class="statusChip(s.status)[0]">{{ statusChip(s.status)[1] }}</span></td>
                  <td class="num">{{ fmtNum(s.gap) }}</td>
                  <td class="num">{{ s.gap_value !== null ? fmtRp(s.gap_value) : '-' }}</td>
                  <td class="td-muted small">{{ fmtDate(s.last_count) }}</td>
                </tr>
                <tr v-if="!skuRows.length"><td colspan="10" class="td-center">Tidak ada SKU</td></tr>
              </tbody>
            </table>
            <div v-if="skuRows.length > 500" class="td-muted small note">Menampilkan 500 dari {{ skuRows.length }} baris — pakai filter atau Export Excel untuk semua.</div>
          </div>
        </div>

        <!-- PELUANG ORDER -->
        <div v-else-if="tab === 'opportunity'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr><th>Customer</th><th>Sales</th><th class="num">Rak</th><th>Count terakhir</th><th class="num">SKU kurang</th><th class="num">Kurang (pcs)</th><th class="num">Nilai peluang</th><th>SO setelah count</th></tr></thead>
            <tbody>
              <template v-for="o in opps" :key="o.customer_id">
                <tr class="clickable" :class="{ 'row-open': openOpp === o.customer_id }" @click="openOpp = openOpp === o.customer_id ? null : o.customer_id">
                  <td><font-awesome-icon :icon="openOpp === o.customer_id ? 'chevron-down' : 'chevron-right'" class="caret" /><b>{{ o.customer }}</b><div class="td-muted small">{{ o.category }}</div></td>
                  <td>{{ o.sales || '-' }}</td>
                  <td class="num">{{ o.racks }}</td>
                  <td>{{ fmtDate(o.last_count) }}</td>
                  <td class="num">{{ o.sku_gap }}</td>
                  <td class="num">{{ fmtNum(o.gap_qty) }}</td>
                  <td class="num"><b>{{ fmtRp(o.gap_value) }}</b></td>
                  <td>
                    <span v-if="o.orders_after" class="chip good">{{ o.orders_after }} SO · {{ fmtRpShort(o.orders_after_value) }}</span>
                    <span v-else class="chip bad">Belum ada SO</span>
                  </td>
                </tr>
                <tr v-if="openOpp === o.customer_id" class="detail-row">
                  <td colspan="8">
                    <div class="detail-box">
                      <table class="sub-table">
                        <thead><tr><th>Rak</th><th>Product</th><th class="num">Max</th><th class="num">Terhitung</th><th class="num">Kurang</th><th class="num">Harga/pcs</th><th class="num">Nilai</th></tr></thead>
                        <tbody>
                          <tr v-for="s in oppSkus(o.customer_id)" :key="s.rack_id + '-' + s.product_id">
                            <td>{{ s.code }}</td>
                            <td>{{ s.name }} <span class="td-muted small">{{ s.sku }}</span></td>
                            <td class="num">{{ fmtNum(s.max) }}</td>
                            <td class="num">{{ fmtNum(s.counted) }}</td>
                            <td class="num">{{ fmtNum(s.gap) }}</td>
                            <td class="num">{{ s.price !== null ? fmtRp(s.price) : '-' }}</td>
                            <td class="num">{{ s.gap_value !== null ? fmtRp(s.gap_value) : '-' }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </td>
                </tr>
              </template>
              <tr v-if="!opps.length"><td colspan="8" class="td-center">Tidak ada peluang order (semua rak penuh atau belum ada count)</td></tr>
            </tbody>
          </table>
          <div class="td-muted small note">Peluang = (Max − terhitung) × harga pricelist customer saat ini, dari count terakhir tiap rak. "SO setelah count" = Sales Order terkonfirmasi setelah tanggal count terakhir customer itu.</div>
        </div>

        <!-- COVERAGE BRAND -->
        <div v-else-if="tab === 'coverage'">
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Brand</th><th class="num">Toko</th><th class="bar-col">Jangkauan toko</th><th class="num">Rak</th><th class="num">SKU</th><th class="num">Total Max (pcs)</th></tr></thead>
              <tbody>
                <tr v-for="b in coverage" :key="b.brand">
                  <td class="s-name">{{ b.brand }}</td>
                  <td class="num">{{ b.stores }}</td>
                  <td class="bar-col">
                    <div class="bar"><div class="fill good" :style="{ width: b.reach + '%' }"></div></div>
                    <span class="bar-text">{{ b.reach }}% toko yang punya rak</span>
                  </td>
                  <td class="num">{{ b.racks }}</td>
                  <td class="num">{{ b.skus }}</td>
                  <td class="num">{{ fmtNum(b.max) }}</td>
                </tr>
                <tr v-if="!coverage.length"><td colspan="6" class="td-center">Tidak ada data</td></tr>
              </tbody>
            </table>
          </div>
          <div class="detail-title">SKU paling banyak dipajang (top 50)</div>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Product</th><th>Brand</th><th class="num">Toko</th><th class="num">Total Max (pcs)</th></tr></thead>
              <tbody>
                <tr v-for="p in topSkus" :key="p.product_id">
                  <td>{{ p.name }} <span class="td-muted small">{{ p.sku }}</span></td>
                  <td>{{ p.brand }}</td>
                  <td class="num">{{ p.stores }}</td>
                  <td class="num">{{ fmtNum(p.max) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- RIWAYAT COUNT & FOTO -->
        <div v-else-if="tab === 'counts'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr><th>Tanggal</th><th>Rak</th><th>Customer</th><th>Dihitung oleh</th><th class="num">SKU</th><th class="num">Total qty</th><th class="num">Foto</th><th></th></tr></thead>
            <tbody>
              <tr v-for="c in counts" :key="c.count_id" class="clickable" @click="openCount(c.count_id)">
                <td>{{ fmtDateTime(c.confirmed_at) }}</td>
                <td><b>{{ c.code }}</b></td>
                <td>{{ c.customer }}</td>
                <td>{{ c.counted_by || '-' }}</td>
                <td class="num">{{ c.sku_count }}</td>
                <td class="num">{{ fmtNum(c.total_qty) }} pcs</td>
                <td class="num"><span class="chip" :class="c.photos ? 'info' : 'bad'"><font-awesome-icon icon="camera" /> {{ c.photos }}</span></td>
                <td><button class="btn-link" @click.stop="openCount(c.count_id)">Lihat</button> · <button class="btn-link" @click.stop="openRack(c.rack_id)">Riwayat rak</button></td>
              </tr>
              <tr v-if="!counts.length"><td colspan="8" class="td-center">Belum ada count di periode ini</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <div v-else class="list-card td-center">Tidak ada data.</div>

    <!-- ── MODAL DETAIL ── -->
    <div v-if="modal" class="pr-overlay" @click.self="modal = null">
      <div class="pr-modal">
        <div class="pr-modal-head">
          <h5 v-if="modal.type === 'count'">Detail Count</h5>
          <h5 v-else>Riwayat Rak</h5>
          <button class="btn-icon" @click="modal = null"><font-awesome-icon icon="xmark" /></button>
        </div>
        <div v-if="modal.loading" class="td-center"><div class="spinner-custom"></div></div>

        <!-- Detail count -->
        <div v-else-if="modal.type === 'count'" class="pr-modal-body">
          <div class="detail-stats">
            <div><span>Rak</span><b>{{ modal.data.rack.code }}</b></div>
            <div><span>Customer</span><b>{{ modal.data.rack.customer }}</b></div>
            <div><span>Dihitung</span><b>{{ fmtDateTime(modal.data.confirmed_at) }}</b></div>
            <div><span>Oleh</span><b>{{ modal.data.counted_by || '-' }}</b></div>
            <div><span>Total</span><b>{{ fmtNum(modal.data.total_qty) }} pcs</b></div>
            <div class="detail-links"><button class="btn-link" @click="openRack(modal.data.rack.id)">Riwayat rak ini</button></div>
          </div>
          <div class="detail-title">Foto ({{ modal.data.photos.length }})</div>
          <div class="gallery">
            <div v-for="p in modal.data.photos" :key="p.id" class="g-item" @click="lightbox = p.image_url">
              <img :src="p.image_url" :alt="p.name" loading="lazy" />
              <span>{{ p.name }}<template v-if="p.note"> · {{ p.note }}</template></span>
            </div>
            <div v-if="!modal.data.photos.length" class="td-muted">Tidak ada foto.</div>
          </div>
          <div class="detail-title">Hasil hitung</div>
          <table class="sub-table">
            <thead><tr><th>Product</th><th>Brand</th><th class="num">Max</th><th class="num">Terhitung</th><th class="num">Fill</th></tr></thead>
            <tbody>
              <tr v-for="l in modal.data.lines" :key="l.product_id">
                <td>{{ l.name }} <span class="td-muted small">{{ l.sku }}</span></td>
                <td>{{ l.brand }}</td>
                <td class="num">{{ fmtNum(l.max) }}</td>
                <td class="num">{{ fmtNum(l.counted) }}</td>
                <td class="num" :class="pctClass(l.fill)">{{ l.fill !== null ? l.fill + '%' : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Riwayat rak -->
        <div v-else class="pr-modal-body">
          <div class="detail-stats">
            <div><span>Rak</span><b>{{ modal.data.rack.code }}</b></div>
            <div><span>Customer</span><b>{{ modal.data.rack.customer }}</b></div>
            <div><span>Spesifikasi</span><b>{{ modal.data.rack.spec || '-' }}</b></div>
            <div><span>Brand</span><b>{{ modal.data.rack.brands || '-' }}</b></div>
          </div>
          <template v-if="modal.data.display_photos?.length">
            <div class="detail-title">Foto display rak saat ini</div>
            <div class="gallery">
              <div v-for="p in modal.data.display_photos" :key="p.id" class="g-item" @click="lightbox = p.image_url">
                <img :src="p.thumb_url || p.image_url" :alt="p.name" loading="lazy" />
                <span>{{ p.name }}</span>
              </div>
            </div>
          </template>
          <div class="detail-title">Qty per SKU per count (pcs)</div>
          <div class="table-wrap">
            <table class="sub-table">
              <thead><tr>
                <th>Product</th><th class="num">Max</th>
                <th v-for="c in modal.data.counts" :key="c.count_id" class="num">{{ fmtDate(c.confirmed_at) }}</th>
              </tr></thead>
              <tbody>
                <tr v-for="p in modal.data.products" :key="p.product_id">
                  <td>{{ p.name }} <span class="td-muted small">{{ p.sku }}</span></td>
                  <td class="num">{{ fmtNum(p.max) }}</td>
                  <td v-for="c in modal.data.counts" :key="c.count_id" class="num"
                      :class="c.qty[p.product_id] === undefined ? 'td-muted' : c.qty[p.product_id] <= 0 ? 'bad-t' : ''">
                    {{ c.qty[p.product_id] ?? '-' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="detail-title">Foto tiap count</div>
          <div v-for="c in modal.data.counts" :key="'p' + c.count_id" class="count-block">
            <div class="count-head">
              <b>{{ fmtDateTime(c.confirmed_at) }}</b> · {{ c.counted_by || '-' }} · {{ fmtNum(c.total_qty) }} pcs
              <button class="btn-link" @click="openCount(c.count_id)">Detail</button>
            </div>
            <div class="gallery">
              <div v-for="p in c.photos" :key="p.id" class="g-item small-item" @click="lightbox = p.image_url">
                <img :src="p.image_url" :alt="p.name" loading="lazy" />
              </div>
              <div v-if="!c.photos.length" class="td-muted small">Tidak ada foto.</div>
            </div>
          </div>
          <div v-if="!modal.data.counts.length" class="td-muted">Rak ini belum pernah dihitung.</div>
        </div>
      </div>
    </div>

    <!-- ── LIGHTBOX ── -->
    <div v-if="lightbox" class="pr-overlay lightbox" @click="lightbox = null">
      <img :src="lightbox" alt="Foto" />
    </div>
  </div>
</template>

<style scoped>
.pop-report { --text-muted: #64748b; }
.breadcrumb-card, .controls-card, .list-card, .kpi { background: var(--bg-card); border-radius: 10px; box-shadow: 0 1px 3px var(--shadow-color); }
.breadcrumb-card { padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.breadcrumb-left { display: flex; flex-direction: column; gap: 6px; }
.breadcrumb-title { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-primary); }
.breadcrumb-title svg { color: #6366f1; }
.breadcrumb-path { display: flex; align-items: center; gap: 8px; }
.breadcrumb-item { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-muted); }
.breadcrumb-item.active { color: #6366f1; font-weight: 700; }
.breadcrumb-separator { font-size: 0.7rem; color: var(--text-muted); opacity: 0.6; }

.controls-card { padding: 12px 16px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 10px; }
.controls-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.lbl { font-size: 0.78rem; font-weight: 700; color: var(--text-muted); margin-left: 4px; }
.form-select-sm { padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.num-input { width: 74px; }
.search-input { min-width: 240px; }
.btn-icon { width: 34px; height: 34px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-card); color: var(--text-primary); cursor: pointer; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; }
.btn-outline-purple { border: 1px solid #6366f1; background: transparent; color: #4f46e5; }
.btn-primary { border: 1px solid #6366f1; background: #6366f1; color: #fff; }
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
.note { padding: 8px 4px 0; }
.bar-col { min-width: 180px; }
.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.bar-text { display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 0.74rem; color: var(--text-muted); }
.good, .fill.good { color: #16a34a; } .fill.good { background: #22c55e; }
.warn, .fill.warn { color: #d97706; } .fill.warn { background: #f59e0b; }
.bad, .fill.bad { color: #dc2626; } .fill.bad { background: #ef4444; }
.fill.muted { background: transparent; }
.muted { color: var(--text-muted); }
.bad-t { color: #dc2626; font-weight: 700; }
.warn-t { color: #d97706; font-weight: 700; }
.chip { display: inline-flex; align-items: center; gap: 4px; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.good { background: rgba(34,197,94,0.12); color: #16a34a; }
.chip.info { background: rgba(99,102,241,0.12); color: #4f46e5; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }
.chk-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: #475569; cursor: pointer; margin-bottom: 8px; }
.caret { font-size: 0.65rem; color: #6366f1; margin-right: 6px; width: 10px; }
.row-open td { background: rgba(99,102,241,0.05); }
.detail-row > td { padding: 0 10px 12px; background: rgba(99,102,241,0.03); }
.detail-box { border: 1px solid var(--border-main); border-radius: 10px; padding: 12px 14px; background: var(--bg-card); }
.detail-title { font-size: 0.8rem; font-weight: 800; color: var(--text-primary); margin: 14px 0 8px; }
.sku-head { display: flex; align-items: center; gap: 10px; }
.detail-stats { display: flex; flex-wrap: wrap; gap: 8px 22px; align-items: center; margin-bottom: 6px; }
.detail-stats > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.detail-stats b { font-size: 0.95rem; color: var(--text-primary); }
.detail-links { margin-left: auto; }
.sub-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); }
.btn-link { border: none; background: none; color: #4f46e5; font-size: 0.78rem; font-weight: 600; cursor: pointer; padding: 0; text-decoration: underline; }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }

/* Modal & galeri foto */
.pr-overlay { position: fixed; inset: 0; background: rgba(15,23,42,0.55); z-index: 1050; display: flex; align-items: center; justify-content: center; padding: 16px; }
.pr-modal { background: var(--bg-card); border-radius: 12px; width: min(1100px, 100%); max-height: 92vh; display: flex; flex-direction: column; }
.pr-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--border-main); }
.pr-modal-head h5 { margin: 0; font-weight: 800; color: var(--text-primary); }
.pr-modal-body { padding: 12px 18px 18px; overflow-y: auto; }
.gallery { display: flex; flex-wrap: wrap; gap: 10px; }
.g-item { width: 160px; cursor: zoom-in; display: flex; flex-direction: column; gap: 4px; font-size: 0.72rem; color: var(--text-muted); }
.g-item img { width: 160px; height: 120px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border-main); background: var(--bg-input); }
.g-item.small-item, .g-item.small-item img { width: 110px; }
.g-item.small-item img { height: 82px; }
.count-block { border: 1px solid var(--border-main); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; }
.count-head { display: flex; align-items: center; gap: 8px; font-size: 0.8rem; color: var(--text-primary); margin-bottom: 8px; flex-wrap: wrap; }
.count-head .btn-link { margin-left: auto; }
.lightbox { z-index: 1060; cursor: zoom-out; }
.lightbox img { max-width: 95vw; max-height: 92vh; border-radius: 8px; box-shadow: 0 10px 40px rgba(0,0,0,0.4); }
</style>