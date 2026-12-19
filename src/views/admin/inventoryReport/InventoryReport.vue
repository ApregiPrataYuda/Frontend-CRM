<script setup>
/**
 * Inventory Report -- Stock Count di customer (fitur Inventory app mobile): Outright & Konsinyasi.
 * Cakupan data sama dengan Visit Report.
 * Endpoint:
 *   GET /mobile/inventory-report?from=&to=
 *   GET /mobile/inventory-report/counts/{id}                       detail count
 *   GET /mobile/inventory-report/customers/{partner}?type=          riwayat customer (qty per SKU per count)
 * Tab: Per Sales · Kepatuhan Customer · Outright · Konsinyasi · Per SKU / Brand · Riwayat Count
 */
import { ref, computed, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import api from '@/services/api'

const toast = useToast()

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const now = new Date()
const from = ref(ymd(new Date(now.getFullYear(), now.getMonth(), 1)))
const to = ref(ymd(now))

const loading = ref(false)
const data = ref(null)
const tab = ref('sales') // sales | compliance | outright | consignment | sku | counts

const salesId = ref('')
const category = ref('')
const type = ref('') // '' | outright | consignment
const brand = ref('')
const search = ref('')
const onlyOverdue = ref(false)
const countStatus = ref('') // '' | pending | done | error

async function load() {
  loading.value = true
  try {
    const res = await api.get('/mobile/inventory-report', { params: { from: from.value, to: to.value } })
    data.value = res.data?.data ?? null
  } catch (e) {
    data.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat Inventory Report')
  } finally {
    loading.value = false
  }
}
onMounted(load)

// ── FILTER (di sisi web) ──
const q = computed(() => search.value.trim().toLowerCase())
const matchSales = r => !salesId.value || (r.sales_ids || []).includes(Number(salesId.value))
const matchCat = r => !category.value || r.category === category.value
const matchType = r => !type.value || r.type === type.value
const matchBrand = r => !brand.value || r.brand === brand.value
const matchText = (...vals) => !q.value || vals.some(v => String(v ?? '').toLowerCase().includes(q.value))

const targets = computed(() => (data.value?.targets ?? []).filter(t => matchSales(t) && matchCat(t) && matchType(t) && matchText(t.customer, t.sales, t.location, t.city)))
const counts = computed(() => (data.value?.counts ?? []).filter(c => matchSales(c) && matchCat(c) && matchType(c) && matchText(c.customer, c.code, c.counted_by, c.so_name, c.invoice_name)))
const lines = computed(() => (data.value?.lines ?? []).filter(l => matchSales(l) && matchCat(l) && matchType(l) && matchBrand(l) && matchText(l.customer, l.name, l.sku)))
const gaps = computed(() => (data.value?.outright_gaps ?? []).filter(g => matchSales(g) && matchCat(g) && matchBrand(g) && matchText(g.customer, g.name, g.sku)))

const outrightT = computed(() => targets.value.filter(t => t.type === 'outright'))
const consT = computed(() => targets.value.filter(t => t.type === 'consignment'))

// Status count: belum jadi dokumen (draft dengan selisih), selesai, gagal
const isPending = c => c.status === 'draft' && c.total_qty > 0
const isError = c => !!c.odoo_error && isPending(c)

const summary = computed(() => {
  const ts = targets.value
  const counted = ts.filter(t => t.counts_in_period > 0).length
  const cs = counts.value
  const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0)
  return {
    targets: ts.length,
    outright: outrightT.value.length,
    consignment: consT.value.length,
    customers: new Set(ts.map(t => t.customer_id)).size,
    counted,
    compliance: ts.length ? Math.round((counted / ts.length) * 1000) / 10 : null,
    overdue: ts.filter(t => t.overdue).length,
    never: ts.filter(t => !t.last_count).length,
    counts: cs.length,
    pending: cs.filter(isPending).length,
    errors: cs.filter(isError).length,
    reorder_qty: sum(cs.filter(c => c.type === 'outright'), c => c.total_qty),
    quote_value: sum(cs.filter(c => c.type === 'outright' && c.so_name), c => c.amount_total),
    quotes: cs.filter(c => c.type === 'outright' && c.so_name).length,
    sold_qty: sum(cs.filter(c => c.type === 'consignment'), c => c.total_qty),
    invoice_value: sum(cs.filter(c => c.type === 'consignment' && c.invoice_name), c => c.amount_total),
    invoices: cs.filter(c => c.type === 'consignment' && c.invoice_name).length,
    balance_qty: sum(consT.value, t => t.balance_qty),
    balance_value: sum(consT.value, t => t.balance_value),
  }
})

// ── PER SALES ──
const salesName = computed(() => {
  const m = {}
  for (const s of data.value?.sales ?? []) m[s.id] = s.name
  for (const t of data.value?.targets ?? []) {
    const names = (t.sales || '').split(', ')
    ;(t.sales_ids || []).forEach((id, i) => { m[id] ??= names[i] || `#${id}` })
  }
  return m
})
const bySales = computed(() => {
  const m = {}
  const row = sid => (m[sid] ??= { sales_id: sid, name: sid ? salesName.value[sid] || `#${sid}` : '(tanpa sales)', customers: new Set(), targets: 0, counted: 0, overdue: 0, never: 0, counts: 0, reorder: 0, quote_value: 0, sold: 0, invoice_value: 0, pending: 0 })
  for (const t of targets.value) {
    for (const sid of t.sales_ids?.length ? t.sales_ids : [0]) {
      const r = row(sid)
      r.customers.add(t.customer_id); r.targets++
      if (t.counts_in_period > 0) r.counted++
      if (t.overdue) r.overdue++
      if (!t.last_count) r.never++
    }
  }
  for (const c of counts.value) {
    const r = row(c.counted_by_id || 0)
    r.counts++
    if (c.type === 'outright') { r.reorder += c.total_qty; if (c.so_name) r.quote_value += c.amount_total || 0 }
    else { r.sold += c.total_qty; if (c.invoice_name) r.invoice_value += c.amount_total || 0 }
    if (isPending(c)) r.pending++
  }
  return Object.values(m)
    .filter(r => !salesId.value || r.sales_id === Number(salesId.value))
    .map(r => ({ ...r, customers: r.customers.size, compliance: r.targets ? Math.round((r.counted / r.targets) * 1000) / 10 : null }))
    .sort((a, b) => (a.compliance ?? 101) - (b.compliance ?? 101))
})

const complianceRows = computed(() => targets.value.filter(t => !onlyOverdue.value || t.overdue).slice().sort((a, b) => (b.days_since ?? 99999) - (a.days_since ?? 99999)))

// ── OUTRIGHT ──
const openGap = ref(null)
const gapsOf = cid => gaps.value.filter(g => g.customer_id === cid).sort((a, b) => b.reorder - a.reorder)
const outrightRows = computed(() => outrightT.value.slice().sort((a, b) => (b.last_qty ?? -1) - (a.last_qty ?? -1)))

// ── KONSINYASI ──
const consRows = computed(() => consT.value.slice().sort((a, b) => (b.balance_value ?? 0) - (a.balance_value ?? 0)))

// ── PER SKU / BRAND ──
const skuAgg = computed(() => {
  const m = {}
  for (const l of lines.value) {
    const r = (m[l.product_id] ??= { product_id: l.product_id, name: l.name, sku: l.sku, brand: l.brand, stores: new Set(), counts: 0, empty: 0, reorder: 0, reorder_value: 0, sold: 0, sold_value: 0 })
    r.stores.add(l.customer_id); r.counts++
    if (l.counted <= 0) r.empty++
    if (l.type === 'outright') { r.reorder += l.diff; r.reorder_value += l.value || 0 }
    else { r.sold += l.diff; r.sold_value += l.value || 0 }
  }
  return Object.values(m).map(r => ({ ...r, stores: r.stores.size, empty_rate: r.counts ? Math.round((r.empty / r.counts) * 1000) / 10 : 0 }))
    .sort((a, b) => (b.reorder + b.sold) - (a.reorder + a.sold))
})
const brandAgg = computed(() => {
  const m = {}
  for (const s of skuAgg.value) {
    const r = (m[s.brand] ??= { brand: s.brand, skus: 0, reorder: 0, reorder_value: 0, sold: 0, sold_value: 0, empty: 0 })
    r.skus++; r.reorder += s.reorder; r.reorder_value += s.reorder_value; r.sold += s.sold; r.sold_value += s.sold_value; r.empty += s.empty
  }
  return Object.values(m).sort((a, b) => (b.reorder_value + b.sold_value) - (a.reorder_value + a.sold_value))
})

// ── RIWAYAT COUNT ──
const countRows = computed(() => counts.value.filter(c =>
  !countStatus.value ? true
    : countStatus.value === 'pending' ? isPending(c)
      : countStatus.value === 'error' ? isError(c)
        : !isPending(c),
))

// ── MODAL: detail count / riwayat customer ──
const modal = ref(null) // { type: 'count'|'customer', loading, data }
async function openCount(id) {
  modal.value = { type: 'count', loading: true, data: null }
  try {
    const res = await api.get(`/mobile/inventory-report/counts/${id}`)
    modal.value = { type: 'count', loading: false, data: res.data?.data }
  } catch (e) {
    modal.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat detail count')
  }
}
async function openCustomer(id, t) {
  modal.value = { type: 'customer', loading: true, data: null }
  try {
    const res = await api.get(`/mobile/inventory-report/customers/${id}`, { params: { type: t } })
    modal.value = { type: 'customer', loading: false, data: res.data?.data }
  } catch (e) {
    modal.value = null
    toast.error(e?.response?.data?.message || 'Gagal memuat riwayat customer')
  }
}

// ── FORMAT ──
const fmtNum = v => (v === null || v === undefined ? '-' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 }))
const fmtRp = v => (v === null || v === undefined ? '-' : 'Rp ' + Math.round(v).toLocaleString('id-ID'))
const fmtRpShort = v => {
  if (!v) return 'Rp 0'
  if (v >= 1e9) return `Rp ${(v / 1e9).toFixed(1).replace('.', ',')} M`
  if (v >= 1e6) return `Rp ${(v / 1e6).toFixed(1).replace('.', ',')} jt`
  return fmtRp(v)
}
const fmtDate = d => (d ? new Date(String(d).replace(' ', 'T')).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const fmtDateTime = d => (d ? new Date(String(d).replace(' ', 'T')).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-')
const pctClass = v => (v === null || v === undefined ? 'muted' : v >= 80 ? 'good' : v >= 50 ? 'warn' : 'bad')
const typeLabel = t => (t === 'outright' ? 'Outright' : 'Konsinyasi')
const soState = s => ({ draft: 'Quotation', sent: 'Quotation terkirim', sale: 'SO terkonfirmasi', done: 'SO selesai', cancel: 'Dibatalkan' }[s] || null)
function statusChip(c) {
  if (c.odoo_error && c.status === 'draft' && (c.total_qty ?? c.last_qty) > 0) return ['bad', 'Gagal ke Odoo']
  if (c.type === 'outright') {
    if (c.status === 'quoted') return (c.so_state ?? c.last_so_state) === 'cancel' ? ['bad', 'Dibatalkan'] : ['good', soState(c.so_state ?? c.last_so_state) || 'Quotation dibuat']
    if (c.status === 'no_reorder') return ['muted', 'Tidak perlu reorder']
    if (c.status === 'draft') return ['warn', 'Belum dibuat Quotation']
  } else {
    if (c.status === 'invoiced') return ['good', 'Invoice terbit']
    if (c.status === 'no_sales') return ['muted', 'Tidak ada penjualan']
    if (c.status === 'draft') return ['warn', 'Belum dibuat Invoice']
  }
  return ['muted', c.status || '-']
}
const lastChip = t => (t.last_count ? statusChip({ type: t.type, status: t.last_status, so_state: t.last_so_state, odoo_error: t.last_error, total_qty: t.last_qty }) : ['bad', 'Belum pernah'])

// ── EXPORT CSV (dibuka di Excel) ──
function exportCsv() {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const out = []
  const add = arr => out.push(arr.map(esc).join(';'))
  const s = summary.value
  add([`Inventory Report (Stock Count customer) ${from.value} s/d ${to.value}`])
  add([])
  add(['RINGKASAN'])
  add(['Target count', 'Outright', 'Konsinyasi', 'Dihitung di periode', 'Kepatuhan %', 'Terlambat', 'Belum pernah', 'Count', 'Belum jadi dokumen', 'Gagal ke Odoo', 'Reorder outright (qty)', 'Nilai Quotation (Rp)', 'Terjual konsinyasi (qty)', 'Nilai Invoice (Rp)', 'Saldo titipan (qty)', 'Nilai titipan HPP (Rp)'])
  add([s.targets, s.outright, s.consignment, s.counted, s.compliance ?? '', s.overdue, s.never, s.counts, s.pending, s.errors, s.reorder_qty, Math.round(s.quote_value), s.sold_qty, Math.round(s.invoice_value), s.balance_qty, Math.round(s.balance_value)])
  add([])
  add(['PER SALES'])
  add(['Sales', 'Customer', 'Target', 'Dihitung', 'Kepatuhan %', 'Terlambat', 'Belum pernah', 'Count dilakukan', 'Reorder (qty)', 'Nilai Quotation (Rp)', 'Terjual (qty)', 'Nilai Invoice (Rp)', 'Belum jadi dokumen'])
  for (const r of bySales.value) add([r.name, r.customers, r.targets, r.counted, r.compliance ?? '', r.overdue, r.never, r.counts, r.reorder, Math.round(r.quote_value), r.sold, Math.round(r.invoice_value), r.pending])
  add([])
  add(['KEPATUHAN CUSTOMER'])
  add(['Customer', 'Jenis', 'Category', 'Sales', 'Interval (hari)', 'Count terakhir', 'Oleh', 'Hari sejak count', 'Jadwal berikutnya', 'Terlambat', 'Count di periode'])
  for (const t of complianceRows.value) add([t.customer, typeLabel(t.type), t.category ?? '', t.sales, t.interval, t.last_count ?? 'Belum pernah', t.last_count_by ?? '', t.days_since ?? '', t.next_due ?? '', t.overdue ? 'Ya' : 'Tidak', t.counts_in_period])
  add([])
  add(['OUTRIGHT'])
  add(['Customer', 'Sales', 'SKU dipantau', 'Count terakhir', 'SKU di bawah Max', 'SKU kosong', 'Reorder (qty)', 'Status', 'Quotation/SO', 'Nilai (Rp)', 'Count di periode', 'Reorder periode (qty)', 'Nilai Quotation periode (Rp)'])
  for (const t of outrightRows.value) add([t.customer, t.sales, t.skus, t.last_count ?? '', t.last_sku_diff, t.last_sku_empty, t.last_qty ?? '', lastChip(t)[1], t.last_doc ?? '', t.last_amount ?? '', t.counts_in_period, t.period_qty, Math.round(t.period_value)])
  add([])
  add(['OUTRIGHT - SKU DI BAWAH MAX (count terakhir)'])
  add(['Customer', 'Brand', 'SKU', 'Product', 'Max', 'Terhitung', 'Reorder', 'Tanggal count'])
  for (const g of gaps.value) add([g.customer, g.brand, g.sku ?? '', g.name, g.max, g.counted, g.reorder, g.last_count])
  add([])
  add(['KONSINYASI'])
  add(['Customer', 'Lokasi', 'Sales', 'SKU dititip', 'Saldo titipan (qty)', 'Nilai titipan HPP (Rp)', 'Interval (hari)', 'Count terakhir', 'Jadwal berikutnya', 'Terlambat', 'Status terakhir', 'Invoice terakhir', 'Terjual periode (qty)', 'Nilai Invoice periode (Rp)'])
  for (const t of consRows.value) add([t.customer, t.location ?? '', t.sales, t.skus, t.balance_qty ?? 0, Math.round(t.balance_value ?? 0), t.interval, t.last_count ?? 'Belum pernah', t.next_due ?? '', t.overdue ? 'Ya' : 'Tidak', lastChip(t)[1], t.last_doc ?? '', t.period_qty, Math.round(t.period_value)])
  add([])
  add(['PER SKU (count di periode)'])
  add(['Product', 'SKU', 'Brand', 'Toko', 'Kali dihitung', 'Kosong saat dihitung', 'Reorder outright (qty)', 'Nilai reorder (Rp)', 'Terjual konsinyasi (qty)', 'Nilai terjual (Rp)'])
  for (const r of skuAgg.value) add([r.name, r.sku ?? '', r.brand, r.stores, r.counts, r.empty, r.reorder, Math.round(r.reorder_value), r.sold, Math.round(r.sold_value)])
  add([])
  add(['RIWAYAT COUNT'])
  add(['Tanggal', 'Kode', 'Jenis', 'Customer', 'Dihitung oleh', 'SKU', 'Selisih (qty)', 'Status', 'Quotation/SO', 'Invoice', 'Nilai (Rp)', 'Error Odoo'])
  for (const c of counts.value) add([c.counted_at, c.code, typeLabel(c.type), c.customer, c.counted_by ?? '', c.sku_count, c.total_qty, statusChip(c)[1], c.so_name ?? '', c.invoice_name ?? '', c.amount_total ?? '', c.odoo_error ?? ''])

  const blob = new Blob(['\uFEFF' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `inventory-report-${from.value}_${to.value}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="h-100 d-flex flex-column inv-report">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="boxes-stacked" /> Inventory Report</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Inventory Report</span>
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
        <button class="btn-toolbar btn-primary" :disabled="loading" @click="load"><font-awesome-icon icon="rotate" /> Terapkan</button>
      </div>
      <div class="controls-left">
        <select v-model="type" class="form-select-sm">
          <option value="">Outright + Konsinyasi</option>
          <option value="outright">Outright</option>
          <option value="consignment">Konsinyasi</option>
        </select>
        <select v-model="salesId" class="form-select-sm">
          <option value="">Semua sales</option>
          <option v-for="s in data?.sales ?? []" :key="s.id" :value="String(s.id)">{{ s.name }}</option>
        </select>
        <select v-model="category" class="form-select-sm">
          <option value="">Semua category</option>
          <option v-for="c in data?.categories ?? []" :key="c" :value="c">{{ c }}</option>
        </select>
        <select v-model="brand" class="form-select-sm" title="Berlaku di tab Outright (SKU di bawah Max) dan Per SKU / Brand">
          <option value="">Semua brand</option>
          <option v-for="b in data?.brands ?? []" :key="b" :value="b">{{ b }}</option>
        </select>
        <input v-model="search" type="text" class="form-select-sm search-input" placeholder="Cari customer / SKU / dokumen" />
      </div>
    </div>

    <div v-if="loading" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <!-- ── KPI ── -->
      <div class="kpi-grid">
        <div class="kpi clickable" @click="tab = 'compliance'">
          <div class="kpi-label"><font-awesome-icon icon="store" /> Customer Dipantau</div>
          <div class="kpi-value">{{ summary.customers }}</div>
          <div class="kpi-sub">{{ summary.outright }} outright · {{ summary.consignment }} konsinyasi</div>
        </div>
        <div class="kpi clickable" @click="tab = 'sales'">
          <div class="kpi-label"><font-awesome-icon icon="calendar-check" /> Kepatuhan Count</div>
          <div class="kpi-value" :class="pctClass(summary.compliance)">{{ summary.compliance ?? '-' }}<small v-if="summary.compliance !== null">%</small></div>
          <div class="kpi-sub">{{ summary.counted }} dari {{ summary.targets }} target dihitung di periode</div>
        </div>
        <div class="kpi clickable" @click="tab = 'compliance'; onlyOverdue = true">
          <div class="kpi-label"><font-awesome-icon icon="hourglass-half" /> Terlambat Dihitung</div>
          <div class="kpi-value bad">{{ summary.overdue }}</div>
          <div class="kpi-sub">lewat jadwal interval · {{ summary.never }} belum pernah</div>
        </div>
        <div class="kpi clickable" @click="tab = 'counts'; countStatus = ''">
          <div class="kpi-label"><font-awesome-icon icon="clipboard-check" /> Count di Periode</div>
          <div class="kpi-value">{{ summary.counts }}</div>
          <div class="kpi-sub">
            <span class="clickable-txt" @click.stop="tab = 'counts'; countStatus = 'pending'">{{ summary.pending }} belum jadi dokumen</span>
            <template v-if="summary.errors"> · <span class="bad-t">{{ summary.errors }} gagal</span></template>
          </div>
        </div>
        <div class="kpi clickable" @click="tab = 'outright'">
          <div class="kpi-label"><font-awesome-icon icon="cart-shopping" /> Reorder Outright</div>
          <div class="kpi-value">{{ fmtRpShort(summary.quote_value) }}</div>
          <div class="kpi-sub">{{ fmtNum(summary.reorder_qty) }} qty · {{ summary.quotes }} Quotation</div>
        </div>
        <div class="kpi clickable" @click="tab = 'consignment'">
          <div class="kpi-label"><font-awesome-icon icon="file-invoice" /> Terjual Konsinyasi</div>
          <div class="kpi-value">{{ fmtRpShort(summary.invoice_value) }}</div>
          <div class="kpi-sub">{{ fmtNum(summary.sold_qty) }} qty · {{ summary.invoices }} Invoice</div>
        </div>
        <div class="kpi clickable" @click="tab = 'consignment'">
          <div class="kpi-label"><font-awesome-icon icon="warehouse" /> Saldo Titipan</div>
          <div class="kpi-value">{{ fmtRpShort(summary.balance_value) }}</div>
          <div class="kpi-sub">{{ fmtNum(summary.balance_qty) }} qty di toko · nilai HPP</div>
        </div>
      </div>

      <!-- ── TAB ── -->
      <div class="list-card flex-grow-1">
        <div class="tab-bar">
          <div class="tabs">
            <button :class="{ active: tab === 'sales' }" @click="tab = 'sales'"><font-awesome-icon icon="users" /> Per Sales</button>
            <button :class="{ active: tab === 'compliance' }" @click="tab = 'compliance'"><font-awesome-icon icon="calendar-check" /> Kepatuhan Customer <span v-if="summary.overdue" class="badge-n">{{ summary.overdue }}</span></button>
            <button v-if="type !== 'consignment'" :class="{ active: tab === 'outright' }" @click="tab = 'outright'"><font-awesome-icon icon="cart-shopping" /> Outright</button>
            <button v-if="type !== 'outright'" :class="{ active: tab === 'consignment' }" @click="tab = 'consignment'"><font-awesome-icon icon="warehouse" /> Konsinyasi</button>
            <button :class="{ active: tab === 'sku' }" @click="tab = 'sku'"><font-awesome-icon icon="tags" /> Per SKU / Brand</button>
            <button :class="{ active: tab === 'counts' }" @click="tab = 'counts'"><font-awesome-icon icon="clipboard-check" /> Riwayat Count <span v-if="summary.pending" class="badge-n">{{ summary.pending }}</span></button>
          </div>
          <span class="td-muted">{{ fmtDate(data.period.from) }} – {{ fmtDate(data.period.to) }}</span>
        </div>

        <!-- PER SALES -->
        <div v-if="tab === 'sales'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr>
              <th>Sales</th><th class="num">Customer</th><th class="num">Target</th><th class="bar-col">Kepatuhan count</th>
              <th class="num">Terlambat</th><th class="num">Belum pernah</th><th class="num">Count dilakukan</th>
              <th class="num">Reorder</th><th class="num">Nilai Quotation</th><th class="num">Terjual</th><th class="num">Nilai Invoice</th><th class="num">Belum dokumen</th>
            </tr></thead>
            <tbody>
              <tr v-for="r in bySales" :key="r.sales_id" class="clickable" @click="salesId = r.sales_id ? String(r.sales_id) : ''; tab = 'compliance'">
                <td class="s-name">{{ r.name }}</td>
                <td class="num">{{ r.customers }}</td>
                <td class="num">{{ r.targets }}</td>
                <td class="bar-col">
                  <template v-if="r.targets">
                    <div class="bar"><div class="fill" :class="pctClass(r.compliance)" :style="{ width: (r.compliance ?? 0) + '%' }"></div></div>
                    <span class="bar-text"><b :class="pctClass(r.compliance)">{{ r.compliance }}%</b> {{ r.counted }} / {{ r.targets }}</span>
                  </template>
                  <span v-else class="td-muted small">tidak memegang target</span>
                </td>
                <td class="num" :class="{ 'bad-t': r.overdue }">{{ r.overdue }}</td>
                <td class="num" :class="{ 'warn-t': r.never }">{{ r.never }}</td>
                <td class="num">{{ r.counts }}</td>
                <td class="num">{{ fmtNum(r.reorder) }}</td>
                <td class="num">{{ fmtRpShort(r.quote_value) }}</td>
                <td class="num">{{ fmtNum(r.sold) }}</td>
                <td class="num">{{ fmtRpShort(r.invoice_value) }}</td>
                <td class="num" :class="{ 'warn-t': r.pending }">{{ r.pending }}</td>
              </tr>
              <tr v-if="!bySales.length"><td colspan="12" class="td-center">Tidak ada data</td></tr>
            </tbody>
          </table>
          <div class="td-muted small note">Target = customer × jenis (outright yang punya daftar Max, konsinyasi yang punya lokasi titipan) milik customer yang di-assign ke sales. Kepatuhan = target yang dihitung minimal sekali di periode. "Count dilakukan", reorder & terjual dihitung dari sales yang melakukan count. Klik baris untuk melihat customernya.</div>
        </div>

        <!-- KEPATUHAN CUSTOMER -->
        <div v-else-if="tab === 'compliance'">
          <label class="chk-inline"><input v-model="onlyOverdue" type="checkbox" /> Hanya yang terlambat / belum pernah dihitung</label>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr>
                <th>Customer</th><th>Jenis</th><th>Sales</th><th class="num">Interval</th><th>Count terakhir</th><th class="num">Hari</th>
                <th>Jadwal berikutnya</th><th class="num">Count periode</th><th>Hasil terakhir</th>
              </tr></thead>
              <tbody>
                <tr v-for="t in complianceRows" :key="t.key" class="clickable" @click="openCustomer(t.customer_id, t.type)">
                  <td><b>{{ t.customer }}</b><div class="td-muted small">{{ [t.category, t.city].filter(Boolean).join(' · ') }}</div></td>
                  <td><span class="chip" :class="t.type === 'outright' ? 'info' : 'violet'">{{ typeLabel(t.type) }}</span></td>
                  <td>{{ t.sales || '-' }}</td>
                  <td class="num">{{ t.interval }} hari</td>
                  <td>
                    <template v-if="t.last_count">{{ fmtDate(t.last_count) }}<div class="td-muted small">{{ t.last_count_by }}</div></template>
                    <span v-else class="chip bad">Belum pernah</span>
                  </td>
                  <td class="num"><span :class="t.overdue ? 'bad-t' : ''">{{ t.days_since ?? '-' }}</span></td>
                  <td><span :class="t.overdue ? 'bad-t' : ''">{{ t.next_due ? fmtDate(t.next_due) : 'Segera' }}</span></td>
                  <td class="num">{{ t.counts_in_period }}</td>
                  <td><span class="chip" :class="lastChip(t)[0]">{{ lastChip(t)[1] }}</span></td>
                </tr>
                <tr v-if="!complianceRows.length"><td colspan="9" class="td-center">Tidak ada customer</td></tr>
              </tbody>
            </table>
          </div>
          <div class="td-muted small note">Terlambat = count terakhir (sampai akhir periode) lebih lama dari interval: outright 14 hari, konsinyasi sesuai jadwal lokasi (halaman Lokasi Stok). Klik baris untuk riwayat count customer.</div>
        </div>

        <!-- OUTRIGHT -->
        <div v-else-if="tab === 'outright'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr>
              <th>Customer</th><th>Sales</th><th class="num">SKU dipantau</th><th>Count terakhir</th><th class="num">Di bawah Max</th><th class="num">Kosong</th>
              <th class="num">Reorder</th><th>Quotation / SO</th><th class="num">Count periode</th><th class="num">Nilai Quotation periode</th>
            </tr></thead>
            <tbody>
              <template v-for="t in outrightRows" :key="t.key">
                <tr class="clickable" :class="{ 'row-open': openGap === t.customer_id }" @click="openGap = openGap === t.customer_id ? null : t.customer_id">
                  <td><font-awesome-icon :icon="openGap === t.customer_id ? 'chevron-down' : 'chevron-right'" class="caret" /><b>{{ t.customer }}</b><div class="td-muted small">{{ t.category }}</div></td>
                  <td>{{ t.sales || '-' }}</td>
                  <td class="num">{{ t.skus }}</td>
                  <td>{{ t.last_count ? fmtDate(t.last_count) : '-' }}<div v-if="t.overdue" class="bad-t small">{{ t.last_count ? 'terlambat' : 'belum pernah' }}</div></td>
                  <td class="num" :class="{ 'warn-t': t.last_sku_diff }">{{ t.last_count ? t.last_sku_diff : '-' }}</td>
                  <td class="num" :class="{ 'bad-t': t.last_sku_empty }">{{ t.last_count ? t.last_sku_empty : '-' }}</td>
                  <td class="num">{{ t.last_count ? fmtNum(t.last_qty) : '-' }}</td>
                  <td>
                    <span class="chip" :class="lastChip(t)[0]">{{ lastChip(t)[1] }}</span>
                    <div v-if="t.last_doc" class="td-muted small">{{ t.last_doc }} · {{ fmtRp(t.last_amount) }}</div>
                  </td>
                  <td class="num">{{ t.counts_in_period }}</td>
                  <td class="num">{{ fmtRpShort(t.period_value) }}</td>
                </tr>
                <tr v-if="openGap === t.customer_id" class="detail-row">
                  <td colspan="10">
                    <div class="detail-box">
                      <div class="detail-head">
                        <b>SKU di bawah Max pada count terakhir</b>
                        <button class="btn-link" @click="openCustomer(t.customer_id, 'outright')">Riwayat customer</button>
                        <button v-if="t.last_count_id" class="btn-link" @click="openCount(t.last_count_id)">Detail count</button>
                      </div>
                      <table class="sub-table">
                        <thead><tr><th>Product</th><th>Brand</th><th class="num">Max</th><th class="num">Terhitung</th><th class="num">Reorder</th></tr></thead>
                        <tbody>
                          <tr v-for="g in gapsOf(t.customer_id)" :key="g.product_id">
                            <td>{{ g.name }} <span class="td-muted small">{{ g.sku }}</span></td>
                            <td>{{ g.brand }}</td>
                            <td class="num">{{ fmtNum(g.max) }}</td>
                            <td class="num" :class="{ 'bad-t': g.counted <= 0 }">{{ fmtNum(g.counted) }}</td>
                            <td class="num"><b>{{ fmtNum(g.reorder) }}</b></td>
                          </tr>
                          <tr v-if="!gapsOf(t.customer_id).length"><td colspan="5" class="td-muted">{{ t.last_count ? 'Semua SKU di atas Max.' : 'Belum pernah dihitung.' }}</td></tr>
                        </tbody>
                      </table>
                    </div>
                  </td>
                </tr>
              </template>
              <tr v-if="!outrightRows.length"><td colspan="10" class="td-center">Tidak ada customer outright</td></tr>
            </tbody>
          </table>
          <div class="td-muted small note">Reorder = Max − terhitung (count terakhir). Nilai Quotation = total Quotation/SO Odoo yang terbentuk dari count di periode. Status SO diambil dari data Odoo yang sudah disinkron.</div>
        </div>

        <!-- KONSINYASI -->
        <div v-else-if="tab === 'consignment'" class="table-wrap">
          <table class="rpt-table">
            <thead><tr>
              <th>Customer</th><th>Sales</th><th class="num">SKU dititip</th><th class="num">Saldo titipan</th><th class="num">Nilai (HPP)</th>
              <th>Count terakhir</th><th>Jadwal berikutnya</th><th>Hasil terakhir</th><th class="num">Terjual periode</th><th class="num">Nilai Invoice periode</th>
            </tr></thead>
            <tbody>
              <tr v-for="t in consRows" :key="t.key" class="clickable" @click="openCustomer(t.customer_id, 'consignment')">
                <td><b>{{ t.customer }}</b><div class="td-muted small">{{ t.location }}</div></td>
                <td>{{ t.sales || '-' }}</td>
                <td class="num">{{ t.skus }}</td>
                <td class="num">{{ fmtNum(t.balance_qty) }}</td>
                <td class="num">{{ fmtRp(t.balance_value) }}</td>
                <td>
                  <template v-if="t.last_count">{{ fmtDate(t.last_count) }}<div class="td-muted small">{{ t.last_count_by }}</div></template>
                  <span v-else class="chip bad">Belum pernah</span>
                </td>
                <td><span :class="t.overdue ? 'bad-t' : ''">{{ t.next_due ? fmtDate(t.next_due) : 'Segera' }}</span><div class="td-muted small">tiap {{ t.interval }} hari</div></td>
                <td>
                  <span class="chip" :class="lastChip(t)[0]">{{ lastChip(t)[1] }}</span>
                  <div v-if="t.last_doc" class="td-muted small">{{ t.last_doc }} · {{ fmtRp(t.last_amount) }}</div>
                </td>
                <td class="num">{{ fmtNum(t.period_qty) }}</td>
                <td class="num">{{ fmtRpShort(t.period_value) }}</td>
              </tr>
              <tr v-if="!consRows.length"><td colspan="10" class="td-center">Tidak ada customer konsinyasi</td></tr>
            </tbody>
          </table>
          <div class="td-muted small note">Saldo titipan = stok saat ini di lokasi konsinyasi (termasuk sub-lokasi), nilai pakai HPP product. Terjual = saldo − terhitung pada count di periode; nilai = Invoice yang sudah terbit. Klik baris untuk riwayat count.</div>
        </div>

        <!-- PER SKU / BRAND -->
        <div v-else-if="tab === 'sku'">
          <div class="detail-title">Per brand (count di periode)</div>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Brand</th><th class="num">SKU</th><th class="num">Reorder outright</th><th class="num">Nilai reorder</th><th class="num">Terjual konsinyasi</th><th class="num">Nilai terjual</th><th class="num">Kosong saat dihitung</th></tr></thead>
              <tbody>
                <tr v-for="b in brandAgg" :key="b.brand" class="clickable" @click="brand = b.brand">
                  <td class="s-name">{{ b.brand }}</td>
                  <td class="num">{{ b.skus }}</td>
                  <td class="num">{{ fmtNum(b.reorder) }}</td>
                  <td class="num">{{ fmtRpShort(b.reorder_value) }}</td>
                  <td class="num">{{ fmtNum(b.sold) }}</td>
                  <td class="num">{{ fmtRpShort(b.sold_value) }}</td>
                  <td class="num" :class="{ 'bad-t': b.empty }">{{ b.empty }}</td>
                </tr>
                <tr v-if="!brandAgg.length"><td colspan="7" class="td-center">Belum ada count di periode ini</td></tr>
              </tbody>
            </table>
          </div>
          <div class="detail-title">Per SKU</div>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Product</th><th>Brand</th><th class="num">Toko</th><th class="num">Kali dihitung</th><th class="bar-col">Kosong saat dihitung</th><th class="num">Reorder</th><th class="num">Nilai reorder</th><th class="num">Terjual</th><th class="num">Nilai terjual</th></tr></thead>
              <tbody>
                <tr v-for="s in skuAgg.slice(0, 500)" :key="s.product_id">
                  <td>{{ s.name }} <span class="td-muted small">{{ s.sku }}</span></td>
                  <td>{{ s.brand }}</td>
                  <td class="num">{{ s.stores }}</td>
                  <td class="num">{{ s.counts }}</td>
                  <td class="bar-col">
                    <div class="bar"><div class="fill bad" :style="{ width: s.empty_rate + '%' }"></div></div>
                    <span class="bar-text">{{ s.empty }}× ({{ s.empty_rate }}%)</span>
                  </td>
                  <td class="num">{{ fmtNum(s.reorder) }}</td>
                  <td class="num">{{ fmtRp(s.reorder_value) }}</td>
                  <td class="num">{{ fmtNum(s.sold) }}</td>
                  <td class="num">{{ fmtRp(s.sold_value) }}</td>
                </tr>
                <tr v-if="!skuAgg.length"><td colspan="9" class="td-center">Belum ada count di periode ini</td></tr>
              </tbody>
            </table>
            <div v-if="skuAgg.length > 500" class="td-muted small note">Menampilkan 500 dari {{ skuAgg.length }} SKU — pakai filter atau Export Excel untuk semua.</div>
          </div>
          <div class="td-muted small note">Menunjukkan permintaan nyata dari toko: reorder (outright) & terjual (konsinyasi) dijumlah dari semua count di periode. Nilai muncul setelah Quotation / Invoice dibuat (harga dari Odoo).</div>
        </div>

        <!-- RIWAYAT COUNT -->
        <div v-else-if="tab === 'counts'">
          <div class="sku-head">
            <select v-model="countStatus" class="form-select-sm">
              <option value="">Semua status</option>
              <option value="pending">Belum jadi Quotation / Invoice</option>
              <option value="error">Gagal ke Odoo</option>
              <option value="done">Selesai / tidak perlu dokumen</option>
            </select>
          </div>
          <div class="table-wrap">
            <table class="rpt-table">
              <thead><tr><th>Tanggal</th><th>Kode</th><th>Jenis</th><th>Customer</th><th>Dihitung oleh</th><th class="num">SKU</th><th class="num">Selisih</th><th>Status</th><th>Dokumen</th><th class="num">Nilai</th></tr></thead>
              <tbody>
                <tr v-for="c in countRows" :key="c.count_id" class="clickable" @click="openCount(c.count_id)">
                  <td>{{ fmtDateTime(c.counted_at) }}</td>
                  <td><b>{{ c.code }}</b></td>
                  <td><span class="chip" :class="c.type === 'outright' ? 'info' : 'violet'">{{ typeLabel(c.type) }}</span></td>
                  <td>{{ c.customer }}</td>
                  <td>{{ c.counted_by || '-' }}</td>
                  <td class="num">{{ c.sku_count }}</td>
                  <td class="num">{{ fmtNum(c.total_qty) }}<div class="td-muted small">{{ c.type === 'outright' ? 'reorder' : 'terjual' }}</div></td>
                  <td>
                    <span class="chip" :class="statusChip(c)[0]" :title="c.odoo_error || ''">{{ statusChip(c)[1] }}</span>
                    <div v-if="c.over_counted" class="warn-t small">{{ c.over_counted }} SKU melebihi saldo</div>
                  </td>
                  <td class="small">{{ [c.so_name, c.invoice_name].filter(Boolean).join(' · ') || '-' }}</td>
                  <td class="num">{{ c.amount_total !== null ? fmtRp(c.amount_total) : '-' }}</td>
                </tr>
                <tr v-if="!countRows.length"><td colspan="10" class="td-center">Tidak ada count</td></tr>
              </tbody>
            </table>
          </div>
          <div class="td-muted small note">Count yang masih "Save as Draft" di app tidak ditampilkan. "Belum jadi Quotation / Invoice" = ada selisih tetapi dokumen Odoo belum dibuat dari app.</div>
        </div>
      </div>
    </template>

    <div v-else class="list-card td-center">Tidak ada data.</div>

    <!-- ── MODAL DETAIL ── -->
    <div v-if="modal" class="pr-overlay" @click.self="modal = null">
      <div class="pr-modal">
        <div class="pr-modal-head">
          <h5 v-if="modal.type === 'count'">Detail Stock Count</h5>
          <h5 v-else>Riwayat Count Customer</h5>
          <button class="btn-icon" @click="modal = null"><font-awesome-icon icon="xmark" /></button>
        </div>
        <div v-if="modal.loading" class="td-center"><div class="spinner-custom"></div></div>

        <!-- Detail count -->
        <div v-else-if="modal.type === 'count'" class="pr-modal-body">
          <div class="detail-stats">
            <div><span>Kode</span><b>{{ modal.data.code }}</b></div>
            <div><span>Jenis</span><b>{{ typeLabel(modal.data.type) }}</b></div>
            <div><span>Customer</span><b>{{ modal.data.customer }}</b></div>
            <div><span>Dihitung</span><b>{{ fmtDateTime(modal.data.counted_at) }}</b></div>
            <div><span>Oleh</span><b>{{ modal.data.counted_by || '-' }}</b></div>
            <div><span>Status</span><b><span class="chip" :class="statusChip(modal.data)[0]">{{ statusChip(modal.data)[1] }}</span></b></div>
            <div v-if="modal.data.so_name"><span>Quotation / SO</span><b>{{ modal.data.so_name }}</b></div>
            <div v-if="modal.data.invoice_name"><span>Invoice</span><b>{{ modal.data.invoice_name }}</b></div>
            <div v-if="modal.data.amount_total !== null"><span>Nilai</span><b>{{ fmtRp(modal.data.amount_total) }}</b></div>
            <div v-if="modal.data.customer_ref"><span>No. ref toko</span><b>{{ modal.data.customer_ref }}</b></div>
            <div class="detail-links"><button class="btn-link" @click="openCustomer(modal.data.customer_id, modal.data.type)">Riwayat customer ini</button></div>
          </div>
          <div v-if="modal.data.location" class="td-muted small">Lokasi: {{ modal.data.location }}</div>
          <div v-if="modal.data.note" class="td-muted small">Catatan: {{ modal.data.note }}</div>
          <div v-if="modal.data.odoo_error" class="err-box">Error Odoo: {{ modal.data.odoo_error }}</div>
          <template v-if="modal.data.photos?.length">
            <div class="detail-title">Foto ({{ modal.data.photos.length }})</div>
            <div class="photo-grid">
              <a v-for="p in modal.data.photos" :key="p.id" :href="p.image_url" target="_blank" rel="noopener" class="photo-item">
                <img :src="p.image_url" :alt="p.name" loading="lazy" />
                <span>{{ p.note || p.name }}</span>
              </a>
            </div>
          </template>
          <div v-else class="td-muted small" style="margin-top:6px">Tidak ada foto.</div>
          <div class="detail-title">Hasil hitung</div>
          <table class="sub-table">
            <thead><tr>
              <th>Product</th><th>Brand</th>
              <th class="num">{{ modal.data.type === 'outright' ? 'Max' : 'Saldo' }}</th><th class="num">Terhitung</th>
              <th class="num">{{ modal.data.type === 'outright' ? 'Reorder' : 'Terjual' }}</th><th class="num">Harga</th><th class="num">Subtotal</th>
            </tr></thead>
            <tbody>
              <tr v-for="l in modal.data.lines" :key="l.product_id">
                <td>{{ l.name }} <span class="td-muted small">{{ l.sku }}</span></td>
                <td>{{ l.brand || '-' }}</td>
                <td class="num">{{ fmtNum(l.reference) }}</td>
                <td class="num" :class="{ 'bad-t': l.counted <= 0, 'warn-t': modal.data.type === 'consignment' && l.counted > l.reference }">{{ fmtNum(l.counted) }}</td>
                <td class="num"><b>{{ fmtNum(l.diff) }}</b></td>
                <td class="num">{{ l.price !== null ? fmtRp(l.price) : '-' }}</td>
                <td class="num">{{ l.subtotal !== null ? fmtRp(l.subtotal) : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Riwayat customer -->
        <div v-else class="pr-modal-body">
          <div class="detail-stats">
            <div><span>Customer</span><b>{{ modal.data.customer.name }}</b></div>
            <div><span>Jenis</span><b>{{ typeLabel(modal.data.customer.type) }}</b></div>
            <div><span>Count</span><b>{{ modal.data.counts.length }} terakhir</b></div>
          </div>
          <div class="detail-title">Qty terhitung per SKU per count</div>
          <div class="table-wrap">
            <table class="sub-table">
              <thead>
                <tr>
                  <th>Product</th><th v-if="modal.data.customer.type === 'outright'" class="num">Max</th>
                  <th v-for="c in modal.data.counts" :key="c.count_id" class="num clickable-txt" @click="openCount(c.count_id)">{{ fmtDate(c.counted_at) }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in modal.data.products" :key="p.product_id">
                  <td>{{ p.name }} <span class="td-muted small">{{ p.sku }}</span></td>
                  <td v-if="modal.data.customer.type === 'outright'" class="num">{{ fmtNum(p.max) }}</td>
                  <td v-for="c in modal.data.counts" :key="c.count_id" class="num"
                      :class="!c.qty[p.product_id] ? 'td-muted' : c.qty[p.product_id].counted <= 0 ? 'bad-t' : c.qty[p.product_id].diff > 0 ? 'warn-t' : ''"
                      :title="c.qty[p.product_id] ? `${modal.data.customer.type === 'outright' ? 'Max' : 'Saldo'} ${c.qty[p.product_id].ref} · selisih ${c.qty[p.product_id].diff}` : ''">
                    {{ c.qty[p.product_id] ? fmtNum(c.qty[p.product_id].counted) : '-' }}
                  </td>
                </tr>
                <tr class="total-row">
                  <td :colspan="modal.data.customer.type === 'outright' ? 2 : 1">{{ modal.data.customer.type === 'outright' ? 'Reorder' : 'Terjual' }} · dokumen</td>
                  <td v-for="c in modal.data.counts" :key="c.count_id" class="num">
                    <b>{{ fmtNum(c.total_qty) }}</b>
                    <div class="td-muted small">{{ c.doc || '-' }}</div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="td-muted small note">Merah = kosong saat dihitung, kuning = ada selisih (perlu reorder / terjual). Klik tanggal untuk detail count.</div>
          <div v-if="!modal.data.counts.length" class="td-muted">Customer ini belum pernah dihitung.</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.inv-report { --text-muted: #64748b; }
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
.clickable-txt { cursor: pointer; text-decoration: underline dotted; }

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
.bar-col { min-width: 170px; }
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
.chip.violet { background: rgba(168,85,247,0.12); color: #9333ea; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }
.chk-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: #475569; cursor: pointer; margin-bottom: 8px; }
.caret { font-size: 0.65rem; color: #6366f1; margin-right: 6px; width: 10px; }
.row-open td { background: rgba(99,102,241,0.05); }
.detail-row > td { padding: 0 10px 12px; background: rgba(99,102,241,0.03); }
.detail-box { border: 1px solid var(--border-main); border-radius: 10px; padding: 12px 14px; background: var(--bg-card); }
.detail-head { display: flex; align-items: center; gap: 14px; font-size: 0.8rem; margin-bottom: 8px; color: var(--text-primary); }
.detail-title { font-size: 0.8rem; font-weight: 800; color: var(--text-primary); margin: 14px 0 8px; }
.sku-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.detail-stats { display: flex; flex-wrap: wrap; gap: 8px 22px; align-items: center; margin-bottom: 6px; }
.detail-stats > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.detail-stats b { font-size: 0.95rem; color: var(--text-primary); }
.detail-links { margin-left: auto; }
.photo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.photo-item { display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: var(--text-primary); font-size: 0.74rem; }
.photo-item img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 8px; border: 1px solid var(--border-main); background: var(--bg-input); }
.err-box { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(239,68,68,0.08); color: #b91c1c; font-size: 0.78rem; }
.sub-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); }
.total-row td { border-top: 1px solid var(--border-main); font-weight: 600; }
.btn-link { border: none; background: none; color: #4f46e5; font-size: 0.78rem; font-weight: 600; cursor: pointer; padding: 0; text-decoration: underline; }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }

.pr-overlay { position: fixed; inset: 0; background: rgba(15,23,42,0.55); z-index: 1050; display: flex; align-items: center; justify-content: center; padding: 16px; }
.pr-modal { background: var(--bg-card); border-radius: 12px; width: min(1100px, 100%); max-height: 92vh; display: flex; flex-direction: column; }
.pr-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--border-main); }
.pr-modal-head h5 { margin: 0; font-weight: 800; color: var(--text-primary); }
.pr-modal-body { padding: 12px 18px 18px; overflow-y: auto; }
</style>