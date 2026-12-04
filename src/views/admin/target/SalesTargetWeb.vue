<script setup>
/**
 * Target Sales (web) -- sama dengan menu Target Sales manager di aplikasi.
 * API (sudah dipakai Android):
 *   GET    /odoo-sales-targets?view=month|quarter|year&year=&month=&quarter=&sort=
 *   GET    /odoo-sales-targets/sales/{id}?view=&year=&month=&quarter=     pencapaian satu sales
 *   GET    /odoo-sales-targets/sales/{id}/targets?year=                   target yang ada (untuk edit)
 *   GET    /odoo-sales-targets/{id}                                       isian form edit
 *   POST   /odoo-sales-targets                                            buat
 *   PUT    /odoo-sales-targets/{id}                                       ubah
 *   DELETE /odoo-sales-targets/{id}
 *   GET    /odoo-sales-targets/options/customers|brands|products?sales_id=
 *   GET    /odoo-sales-targets/options/split?sales_id=&year=&total=       pratinjau pembagian 12 bulan
 *   POST   /odoo-sales-targets/copy     { from_year, to_year, sales_ids? }
 *   POST   /odoo-sales-targets/adjust   { year, percent, sales_ids? }
 * Angka target & pencapaian = omzet invoice SEBELUM pajak.
 */
import { ref, computed, watch, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import api from '@/services/api'
import AppModal from '@/components/AppModal.vue'

const toast = useToast()
const now = new Date()
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

const view = ref('month')
const year = ref(now.getFullYear())
const month = ref(now.getMonth() + 1)
const quarter = ref(Math.ceil((now.getMonth() + 1) / 3))
const sort = ref('lowest_progress')
const search = ref('')
const teamKey = ref('')
const loading = ref(false)
const data = ref(null)
const years = computed(() => { const y = now.getFullYear(); return [y - 2, y - 1, y, y + 1] })
const periodParams = () => ({ view: view.value, year: year.value, month: view.value === 'month' ? month.value : undefined, quarter: view.value === 'quarter' ? quarter.value : undefined })

async function load() {
  loading.value = true
  try {
    const res = await api.get('/odoo-sales-targets', { params: { ...periodParams(), sort: sort.value } })
    data.value = res.data?.data ?? null
    if (selected.value) openSales(selected.value, true)
  } catch (e) {
    data.value = null
    toast.error(apiErr(e, 'Gagal memuat target sales'))
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch([view, year, month, quarter, sort], load)

// ── FILTER ──
const items = computed(() => data.value?.items ?? [])
const teams = computed(() => {
  const m = new Map()
  for (const s of items.value) {
    const k = s.manager_id ? String(s.manager_id) : 'none'
    if (!m.has(k)) m.set(k, { key: k, label: s.team_label || 'Tanpa atasan', count: 0 })
    m.get(k).count++
  }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label))
})
const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return items.value
    .filter(s => !teamKey.value || (s.manager_id ? String(s.manager_id) : 'none') === teamKey.value)
    .filter(s => !q || (s.fullname || '').toLowerCase().includes(q))
})
const team = computed(() => {
  const w = rows.value.filter(r => r.has_target)
  const t = w.reduce((a, r) => a + (r.target || 0), 0)
  const a = w.reduce((x, r) => x + (r.achieved || 0), 0)
  return { target: t, achieved: a, percent: t > 0 ? Math.round(a / t * 100) : null, salespeople: w.length,
    below: w.filter(r => r.status === 'below_target').length, achieved_count: w.filter(r => r.status === 'achieved').length,
    without: rows.value.filter(r => !r.has_target).length }
})

// ── DETAIL ──
const selected = ref(null)
const detail = ref(null)
const targetsOfYear = ref([])
const detailLoading = ref(false)
const openLines = ref(new Set())
async function openSales(sid, silent = false) {
  selected.value = sid
  if (!silent) { detail.value = null; targetsOfYear.value = [] }
  detailLoading.value = true
  try {
    const [d, t] = await Promise.all([
      api.get(`/odoo-sales-targets/sales/${sid}`, { params: periodParams() }),
      api.get(`/odoo-sales-targets/sales/${sid}/targets`, { params: { year: year.value } }),
    ])
    detail.value = d.data?.data ?? null
    targetsOfYear.value = t.data?.data ?? []
  } catch (e) {
    toast.error(apiErr(e, 'Gagal memuat detail target'))
  } finally {
    detailLoading.value = false
  }
}
const selectedRow = computed(() => items.value.find(r => r.sales_id === selected.value))
function toggleLines(pid) {
  const s = new Set(openLines.value)
  s.has(pid) ? s.delete(pid) : s.add(pid)
  openLines.value = s
}

// ── FORM ──
const showForm = ref(false)
const saving = ref(false)
const form = ref({})
const brandOpts = ref([])
const custSearch = ref('')
const custOpts = ref([])
const prodSearch = ref({}) // partner_id -> text
const prodOpts = ref({})   // partner_id -> list
const split = ref(null)
let custTimer = null

function blankForm() {
  return {
    id: null, sales_id: selected.value, sales_name: detail.value?.sales?.fullname ?? selectedRow.value?.fullname,
    period_type: 'yearly', year: year.value, month: month.value, total_target: null,
    split_mode: 'even', months: Array(12).fill(0), notes: '', customers: [],
  }
}
async function openCreate() {
  form.value = blankForm()
  await prepareForm()
}
async function openEdit(id) {
  try {
    const res = await api.get(`/odoo-sales-targets/${id}`)
    const t = res.data?.data
    form.value = {
      id: t.id, sales_id: t.sales.id_user, sales_name: t.sales.fullname, period_type: t.period_type, year: t.year, month: t.month ?? 1,
      total_target: t.total_target, split_mode: t.split_mode || 'even',
      months: t.period_type === 'yearly' ? Array.from({ length: 12 }, (_, i) => t.months[i]?.amount ?? 0) : Array(12).fill(0),
      notes: t.notes ?? '',
      customers: (t.customers ?? []).map(c => ({ partner_id: c.partner_id, name: c.name, amount: c.amount, lines: (c.lines ?? []).map(l => ({ ...l })) })),
    }
    await prepareForm()
  } catch (e) {
    toast.error(apiErr(e, 'Gagal membuka target'))
  }
}
async function prepareForm() {
  split.value = null
  custSearch.value = ''
  showForm.value = true
  loadCustomers()
  try {
    brandOpts.value = (await api.get('/odoo-sales-targets/options/brands', { params: { sales_id: form.value.sales_id } })).data?.data ?? []
  } catch { brandOpts.value = [] }
  if (form.value.period_type === 'yearly' && form.value.total_target) loadSplit()
}
async function loadCustomers() {
  try {
    custOpts.value = (await api.get('/odoo-sales-targets/options/customers', { params: { sales_id: form.value.sales_id, search: custSearch.value || undefined } })).data?.data ?? []
  } catch { custOpts.value = [] }
}
watch(custSearch, () => { clearTimeout(custTimer); custTimer = setTimeout(loadCustomers, 350) })
async function loadSplit() {
  const f = form.value
  if (f.period_type !== 'yearly' || !(Number(f.total_target) > 0)) { split.value = null; return }
  try {
    split.value = (await api.get('/odoo-sales-targets/options/split', { params: { sales_id: f.sales_id, year: f.year, total: f.total_target } })).data?.data ?? null
  } catch { split.value = null }
}
let splitTimer = null
watch(() => [form.value.total_target, form.value.period_type, form.value.year], () => {
  if (!showForm.value) return
  clearTimeout(splitTimer)
  splitTimer = setTimeout(loadSplit, 400)
})
const previewMonths = computed(() => {
  const f = form.value
  if (f.split_mode === 'custom') return f.months
  if (!split.value) return null
  return f.split_mode === 'last_year' ? split.value.last_year : split.value.even
})
function useAsCustom() {
  if (previewMonths.value) form.value.months = previewMonths.value.map(v => Math.round(v))
  form.value.split_mode = 'custom'
}
const customSum = computed(() => form.value.months?.reduce((a, v) => a + (Number(v) || 0), 0) ?? 0)

const inForm = pid => form.value.customers?.some(c => c.partner_id === pid)
function addCustomer(c) {
  if (!inForm(c.partner_id)) form.value.customers.push({ partner_id: c.partner_id, name: c.name, amount: null, lines: [] })
}
const allocated = computed(() => (form.value.customers ?? []).reduce((a, c) => a + (Number(c.amount) || 0), 0))
function addBrandLine(c, brandId) {
  const b = brandOpts.value.find(x => x.brand_id === Number(brandId))
  if (!b || c.lines.some(l => l.type === 'brand' && l.brand_id === b.brand_id)) return
  c.lines.push({ type: 'brand', brand_id: b.brand_id, name: b.short_name || b.name, amount: null })
}
async function searchProducts(c) {
  try {
    prodOpts.value = { ...prodOpts.value, [c.partner_id]: (await api.get('/odoo-sales-targets/options/products', { params: { sales_id: form.value.sales_id, search: prodSearch.value[c.partner_id] || undefined } })).data?.data ?? [] }
  } catch { prodOpts.value = { ...prodOpts.value, [c.partner_id]: [] } }
}
function addProductLine(c, pid) {
  const p = (prodOpts.value[c.partner_id] ?? []).find(x => x.product_id === Number(pid))
  if (!p || c.lines.some(l => l.type === 'product' && l.product_id === p.product_id)) return
  c.lines.push({ type: 'product', product_id: p.product_id, name: p.sku ? `[${p.sku}] ${p.name}` : p.name, amount: null })
}

async function save() {
  const f = form.value
  if (!(Number(f.total_target) > 0)) return toast.error('Isi total target.')
  if (f.split_mode === 'custom' && f.period_type === 'yearly' && Math.abs(customSum.value - Number(f.total_target)) > 1) {
    return toast.error('Jumlah target 12 bulan harus sama dengan total target.')
  }
  if (allocated.value > Number(f.total_target) + 1) return toast.error('Alokasi customer melebihi total target.')
  for (const c of f.customers) {
    if (!(Number(c.amount) > 0)) return toast.error(`Isi target untuk ${c.name}.`)
    if (c.lines.some(l => !(Number(l.amount) > 0))) return toast.error(`Isi nilai brand/product untuk ${c.name}.`)
  }
  const payload = {
    total_target: Number(f.total_target),
    split_mode: f.period_type === 'yearly' ? f.split_mode : undefined,
    months: f.period_type === 'yearly' && f.split_mode === 'custom' ? f.months.map(Number) : undefined,
    notes: f.notes || null,
    customers: f.customers.map(c => ({
      partner_id: c.partner_id, amount: Number(c.amount),
      lines: c.lines.map(l => ({ type: l.type, brand_id: l.brand_id ?? undefined, product_id: l.product_id ?? undefined, amount: Number(l.amount) })),
    })),
  }
  saving.value = true
  try {
    const res = f.id
      ? await api.put(`/odoo-sales-targets/${f.id}`, payload)
      : await api.post('/odoo-sales-targets', { ...payload, sales_id: f.sales_id, period_type: f.period_type, year: f.year, month: f.period_type === 'monthly' ? f.month : undefined })
    toast.success(res.data?.message || 'Target sales tersimpan.')
    showForm.value = false
    await load()
  } catch (e) {
    toast.error(apiErr(e, 'Gagal menyimpan target sales'))
  } finally {
    saving.value = false
  }
}

// ── HAPUS ──
const delTarget = ref(null)
async function doDelete() {
  try {
    const res = await api.delete(`/odoo-sales-targets/${delTarget.value.id}`)
    toast.success(res.data?.message || 'Target dihapus.')
    delTarget.value = null
    await load()
  } catch (e) {
    toast.error(apiErr(e, 'Gagal menghapus target'))
  }
}

// ── SALIN TAHUN & PENYESUAIAN % ──
const showCopy = ref(false)
const copyForm = ref({ from_year: now.getFullYear() - 1, to_year: now.getFullYear(), onlyShown: true })
async function doCopy() {
  try {
    const res = await api.post('/odoo-sales-targets/copy', {
      from_year: copyForm.value.from_year, to_year: copyForm.value.to_year,
      sales_ids: copyForm.value.onlyShown ? rows.value.map(r => r.sales_id) : undefined,
    })
    toast.success(res.data?.message || 'Target disalin.')
    showCopy.value = false
    await load()
  } catch (e) { toast.error(apiErr(e, 'Gagal menyalin target')) }
}
const showAdjust = ref(false)
const adjustForm = ref({ year: now.getFullYear(), percent: 5, onlyShown: true })
async function doAdjust() {
  try {
    const res = await api.post('/odoo-sales-targets/adjust', {
      year: adjustForm.value.year, percent: Number(adjustForm.value.percent),
      sales_ids: adjustForm.value.onlyShown ? rows.value.map(r => r.sales_id) : undefined,
    })
    toast.success(res.data?.message || 'Target disesuaikan.')
    showAdjust.value = false
    await load()
  } catch (e) { toast.error(apiErr(e, 'Gagal menyesuaikan target')) }
}

// ── FORMAT ──
const apiErr = (e, fb) => {
  const r = e?.response?.data
  const first = r?.errors && typeof r.errors === 'object' ? Object.values(r.errors).flat().find(x => typeof x === 'string') : null
  return first || r?.message || fb
}
const rp = v => 'Rp ' + Math.round(Number(v) || 0).toLocaleString('id-ID')
const rpShort = v => {
  const n = Number(v) || 0, a = Math.abs(n)
  if (a >= 1e9) return 'Rp ' + (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M'
  if (a >= 1e6) return 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt'
  return rp(n)
}
const pctClass = p => (p === null || p === undefined ? 'muted' : p >= 100 ? 'good' : p >= 70 ? 'warn' : 'bad')
const statusClass = s => ({ achieved: 'good', on_track: 'info', below_target: 'bad', no_target: 'muted' }[s] || 'muted')
</script>

<template>
  <div class="h-100 d-flex flex-column tgt-page">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="chart-line" /> Target Sales</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Target Sales</span>
        </div>
      </div>
      <div class="d-actions">
        <button class="btn-toolbar btn-outline-purple" @click="showCopy = true"><font-awesome-icon icon="copy" /> Salin dari tahun lalu</button>
        <button class="btn-toolbar btn-outline-purple" @click="adjustForm.year = year; showAdjust = true"><font-awesome-icon icon="chart-bar" /> Sesuaikan ±%</button>
      </div>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-left">
        <div class="seg">
          <button :class="{ active: view === 'month' }" @click="view = 'month'">Bulan</button>
          <button :class="{ active: view === 'quarter' }" @click="view = 'quarter'">Kuartal</button>
          <button :class="{ active: view === 'year' }" @click="view = 'year'">Tahun</button>
        </div>
        <select v-model.number="year" class="form-select-sm"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
        <select v-if="view === 'month'" v-model.number="month" class="form-select-sm"><option v-for="(m, i) in MONTHS" :key="i" :value="i + 1">{{ m }}</option></select>
        <select v-if="view === 'quarter'" v-model.number="quarter" class="form-select-sm"><option v-for="q in 4" :key="q" :value="q">Q{{ q }}</option></select>
        <div class="team-select">
          <font-awesome-icon icon="sitemap" class="team-icon" />
          <select v-model="teamKey" class="form-select-sm">
            <option value="">Semua tim</option>
            <option v-for="t in teams" :key="t.key" :value="t.key">{{ t.label }} ({{ t.count }})</option>
          </select>
        </div>
        <div class="search-box"><font-awesome-icon icon="magnifying-glass" /><input v-model="search" placeholder="Cari sales..." /></div>
      </div>
      <select v-model="sort" class="form-select-sm">
        <option value="lowest_progress">Urut: progress terendah</option>
        <option value="highest_progress">Urut: progress tertinggi</option>
        <option value="name">Urut: nama</option>
      </select>
    </div>

    <div v-if="loading && !data" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">Pencapaian tim · {{ data.label }} <span class="hint">(sebelum pajak)</span></div>
          <div class="kpi-value" :class="pctClass(team.percent)">{{ team.percent ?? '-' }}<small v-if="team.percent !== null">%</small></div>
          <div class="bar"><div class="fill" :class="pctClass(team.percent)" :style="{ width: Math.min(100, team.percent ?? 0) + '%' }"></div></div>
          <div class="kpi-sub">{{ rpShort(team.achieved) }} dari {{ rpShort(team.target) }}</div>
        </div>
        <div class="kpi"><div class="kpi-label">Sales dengan target</div><div class="kpi-value">{{ team.salespeople }}</div><div class="kpi-sub">{{ team.without }} belum punya target</div></div>
        <div class="kpi"><div class="kpi-label">Achieved</div><div class="kpi-value good">{{ team.achieved_count }}</div><div class="kpi-sub">sales</div></div>
        <div class="kpi"><div class="kpi-label">Below target</div><div class="kpi-value bad">{{ team.below }}</div><div class="kpi-sub">sales</div></div>
      </div>

      <div class="split">
        <!-- DAFTAR SALES -->
        <div class="list-card">
          <div v-if="!rows.length" class="td-center">Tidak ada sales.</div>
          <div v-for="r in rows" :key="r.sales_id" class="sales-item" :class="{ active: selected === r.sales_id }" @click="openSales(r.sales_id)">
            <div class="si-top">
              <div><div class="s-name">{{ r.fullname }}</div><div class="td-muted small">{{ r.team_label }}</div></div>
              <span v-if="r.has_target" class="chip" :class="statusClass(r.status)">{{ r.status_label }}</span>
              <span v-else class="chip muted">Belum ada target</span>
            </div>
            <template v-if="r.has_target">
              <div class="bar"><div class="fill" :class="pctClass(r.percent)" :style="{ width: Math.min(100, r.percent ?? 0) + '%' }"></div></div>
              <div class="si-meta"><span>{{ rpShort(r.achieved) }} / {{ rpShort(r.target) }}</span><span>{{ r.percent ?? 0 }}%</span></div>
            </template>
          </div>
        </div>

        <!-- DETAIL -->
        <div class="list-card detail-card">
          <div v-if="!selected" class="td-center"><font-awesome-icon icon="circle-info" size="2x" /><div class="mt-2">Pilih sales untuk melihat atau mengatur target.</div></div>
          <div v-else-if="detailLoading && !detail" class="td-center"><div class="spinner-custom"></div></div>
          <template v-else-if="detail">
            <div class="d-head">
              <div>
                <h5 class="d-title">{{ detail.sales?.fullname }}</h5>
                <div class="td-muted small">{{ detail.label }} · omzet invoice sebelum pajak</div>
              </div>
              <button class="btn-toolbar btn-purple" @click="openCreate"><font-awesome-icon icon="plus" /> Buat target</button>
            </div>

            <div class="sec-title">Target tahun {{ year }}</div>
            <div v-if="!targetsOfYear.length" class="td-muted small">Belum ada target di tahun {{ year }}.</div>
            <div v-else class="tgt-list">
              <div v-for="t in targetsOfYear" :key="t.id" class="tgt-row">
                <span class="chip info">{{ t.period_type === 'yearly' ? 'Tahunan' : 'Bulanan' }}</span>
                <span class="grow">{{ t.label }}</span>
                <b>{{ rp(t.total_target) }}</b>
                <button class="btn-link" @click="openEdit(t.id)"><font-awesome-icon icon="pen-to-square" /> Ubah</button>
                <button class="btn-link danger" @click="delTarget = t"><font-awesome-icon icon="trash" /></button>
              </div>
            </div>

            <div class="d-stats">
              <div><span>Target {{ detail.label }}</span><b>{{ rp(detail.target) }}</b></div>
              <div><span>Omzet</span><b class="good-t">{{ rp(detail.achieved) }}</b></div>
              <div><span>Pencapaian</span><b :class="pctClass(detail.percent) + '-t'">{{ detail.percent ?? '-' }}<template v-if="detail.percent !== null">%</template></b></div>
              <div v-if="detail.status_label"><span>Status</span><b><span class="chip" :class="statusClass(detail.status)">{{ detail.status_label }}</span></b></div>
              <div v-if="detail.unallocated > 0"><span>Belum dialokasikan</span><b class="warn-t">{{ rp(detail.unallocated) }}</b></div>
            </div>

            <div class="sec-title">Target per customer</div>
            <div v-if="!detail.customers?.length" class="td-muted small">Target belum dialokasikan ke customer.</div>
            <table v-else class="sub-table">
              <thead><tr><th>Customer</th><th class="num">Target</th><th class="num">Omzet</th><th class="bar-col">%</th></tr></thead>
              <tbody>
                <template v-for="c in detail.customers" :key="c.partner_id">
                  <tr :class="{ clickable: c.lines?.length }" @click="c.lines?.length && toggleLines(c.partner_id)">
                    <td><font-awesome-icon v-if="c.lines?.length" :icon="openLines.has(c.partner_id) ? 'chevron-down' : 'chevron-right'" class="caret" /> {{ c.name }}</td>
                    <td class="num">{{ rpShort(c.target) }}</td>
                    <td class="num good-t">{{ rpShort(c.achieved) }}</td>
                    <td class="bar-col"><div class="bar"><div class="fill" :class="pctClass(c.percent)" :style="{ width: Math.min(100, c.percent ?? 0) + '%' }"></div></div><span class="td-muted small">{{ c.percent ?? 0 }}%</span></td>
                  </tr>
                  <tr v-for="l in (openLines.has(c.partner_id) ? c.lines : [])" :key="c.partner_id + l.type + (l.brand_id || l.product_id)" class="line-row">
                    <td><span class="chip muted">{{ l.type === 'brand' ? 'Brand' : 'Produk' }}</span> {{ l.name }}</td>
                    <td class="num">{{ rpShort(l.target) }}</td><td class="num">{{ rpShort(l.achieved) }}</td><td class="num">{{ l.percent ?? 0 }}%</td>
                  </tr>
                </template>
                <tr v-for="c in detail.other_customers ?? []" :key="'o' + c.partner_id" class="muted-row">
                  <td>{{ c.name }} <span class="chip muted">di luar target</span></td><td class="num">-</td><td class="num">{{ rpShort(c.achieved) }}</td><td></td>
                </tr>
              </tbody>
            </table>
          </template>
        </div>
      </div>
    </template>

    <!-- ── FORM TARGET ── -->
    <AppModal :show="showForm" size="xl" :title="`${form.id ? 'Ubah' : 'Buat'} Target Sales · ${form.sales_name ?? ''}`" @close="showForm = false">
      <div class="form-grid">
        <div>
          <label class="form-label">Jenis target</label>
          <div class="seg">
            <button :disabled="!!form.id" :class="{ active: form.period_type === 'yearly' }" @click="form.period_type = 'yearly'">Tahunan</button>
            <button :disabled="!!form.id" :class="{ active: form.period_type === 'monthly' }" @click="form.period_type = 'monthly'">Bulanan</button>
          </div>
        </div>
        <div class="row2">
          <div>
            <label class="form-label">Tahun</label>
            <select v-model.number="form.year" :disabled="!!form.id" class="form-input"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
          </div>
          <div v-if="form.period_type === 'monthly'">
            <label class="form-label">Bulan</label>
            <select v-model.number="form.month" :disabled="!!form.id" class="form-input"><option v-for="(m, i) in MONTHS" :key="i" :value="i + 1">{{ m }}</option></select>
          </div>
        </div>
        <div>
          <label class="form-label">Total target (Rp, sebelum pajak) <span class="req">*</span></label>
          <input v-model.number="form.total_target" type="number" min="1" class="form-input" placeholder="mis. 500000000" />
          <div class="td-muted small">{{ rp(form.total_target) }}</div>
        </div>
        <div>
          <label class="form-label">Catatan</label>
          <input v-model="form.notes" class="form-input" maxlength="255" placeholder="opsional" />
        </div>

        <!-- Pembagian bulan (tahunan) -->
        <div v-if="form.period_type === 'yearly'" class="full box">
          <div class="box-head">
            <label class="form-label mb-0">Pembagian per bulan</label>
            <div class="seg sm">
              <button :class="{ active: form.split_mode === 'even' }" @click="form.split_mode = 'even'">Rata</button>
              <button :class="{ active: form.split_mode === 'last_year' }" @click="form.split_mode = 'last_year'">Pola tahun lalu</button>
              <button :class="{ active: form.split_mode === 'custom' }" @click="useAsCustom">Atur manual</button>
            </div>
          </div>
          <div v-if="split && form.split_mode === 'last_year'" class="td-muted small">Penjualan {{ form.year - 1 }}: {{ rp(split.last_year_sales) }}</div>
          <div class="months-grid">
            <div v-for="(m, i) in MONTHS" :key="i" class="m-cell">
              <span>{{ m }}</span>
              <input v-if="form.split_mode === 'custom'" v-model.number="form.months[i]" type="number" min="0" class="form-input num-input" />
              <b v-else>{{ previewMonths ? rpShort(previewMonths[i]) : '-' }}</b>
            </div>
          </div>
          <div v-if="form.split_mode === 'custom'" class="small" :class="Math.abs(customSum - (form.total_target || 0)) > 1 ? 'bad-t' : 'good-t'">
            Jumlah 12 bulan: {{ rp(customSum) }} / total {{ rp(form.total_target) }}
          </div>
        </div>

        <!-- Alokasi customer -->
        <div class="full box">
          <div class="box-head">
            <label class="form-label mb-0">Alokasi ke customer (opsional)</label>
            <span class="small" :class="allocated > (form.total_target || 0) + 1 ? 'bad-t' : 'td-muted'">Dialokasikan {{ rp(allocated) }} · sisa {{ rp(Math.max(0, (form.total_target || 0) - allocated)) }}</span>
          </div>
          <div v-for="(c, ci) in form.customers" :key="c.partner_id" class="cust-block">
            <div class="cust-row">
              <b class="grow">{{ c.name }}</b>
              <input v-model.number="c.amount" type="number" min="1" class="form-input amt-input" placeholder="Target Rp" />
              <button class="btn-link danger" @click="form.customers.splice(ci, 1)"><font-awesome-icon icon="xmark" /></button>
            </div>
            <div v-for="(l, li) in c.lines" :key="l.type + (l.brand_id || l.product_id)" class="line-edit">
              <span class="chip muted">{{ l.type === 'brand' ? 'Brand' : 'Produk' }}</span>
              <span class="grow">{{ l.name }}</span>
              <input v-model.number="l.amount" type="number" min="1" class="form-input amt-input" placeholder="Rp" />
              <button class="btn-link danger" @click="c.lines.splice(li, 1)"><font-awesome-icon icon="xmark" /></button>
            </div>
            <div class="line-add">
              <select class="form-select-sm" @change="addBrandLine(c, $event.target.value); $event.target.value = ''">
                <option value="">+ Rincian brand…</option>
                <option v-for="b in brandOpts" :key="b.brand_id" :value="b.brand_id">{{ b.short_name || b.name }}</option>
              </select>
              <input v-model="prodSearch[c.partner_id]" class="form-select-sm" placeholder="Cari produk…" @keyup.enter="searchProducts(c)" @focus="!prodOpts[c.partner_id] && searchProducts(c)" />
              <select v-if="prodOpts[c.partner_id]?.length" class="form-select-sm" @change="addProductLine(c, $event.target.value); $event.target.value = ''">
                <option value="">+ Rincian produk ({{ prodOpts[c.partner_id].length }})…</option>
                <option v-for="p in prodOpts[c.partner_id]" :key="p.product_id" :value="p.product_id">{{ p.sku ? '[' + p.sku + '] ' : '' }}{{ p.name }}</option>
              </select>
            </div>
          </div>
          <div class="picker">
            <div class="search-box grow"><font-awesome-icon icon="magnifying-glass" /><input v-model="custSearch" placeholder="Cari customer yang dipegang sales..." /></div>
            <div class="opt-list">
              <div v-if="!custOpts.length" class="td-muted small pad">Tidak ada customer.</div>
              <button v-for="c in custOpts" :key="c.partner_id" type="button" class="opt" :disabled="inForm(c.partner_id)" @click="addCustomer(c)">
                <span>{{ c.name }}</span><span class="td-muted small">{{ c.area || '' }}</span>
                <font-awesome-icon :icon="inForm(c.partner_id) ? 'check' : 'plus'" />
              </button>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showForm = false">Batal</button>
        <button class="btn-toolbar btn-purple" :disabled="saving" @click="save"><font-awesome-icon :icon="saving ? 'spinner' : 'floppy-disk'" :spin="saving" /> Simpan</button>
      </template>
    </AppModal>

    <!-- ── HAPUS ── -->
    <AppModal :show="!!delTarget" title="Hapus target" @close="delTarget = null">
      <p class="small-text">Hapus target <b>{{ delTarget?.label }}</b> ({{ rp(delTarget?.total_target) }})? Alokasi customer & rincian ikut terhapus.</p>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="delTarget = null">Batal</button>
        <button class="btn-toolbar btn-red" @click="doDelete"><font-awesome-icon icon="trash" /> Hapus</button>
      </template>
    </AppModal>

    <!-- ── SALIN TAHUN ── -->
    <AppModal :show="showCopy" title="Salin target dari tahun lain" @close="showCopy = false">
      <div class="form-grid">
        <div><label class="form-label">Dari tahun</label><select v-model.number="copyForm.from_year" class="form-input"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select></div>
        <div><label class="form-label">Ke tahun</label><select v-model.number="copyForm.to_year" class="form-input"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select></div>
        <div class="full"><label class="chk"><input v-model="copyForm.onlyShown" type="checkbox" /> Hanya {{ rows.length }} sales yang tampil (sesuai filter)</label></div>
      </div>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showCopy = false">Batal</button>
        <button class="btn-toolbar btn-purple" @click="doCopy"><font-awesome-icon icon="copy" /> Salin</button>
      </template>
    </AppModal>

    <!-- ── PENYESUAIAN % ── -->
    <AppModal :show="showAdjust" title="Sesuaikan target (naik / turun %)" @close="showAdjust = false">
      <div class="form-grid">
        <div><label class="form-label">Tahun</label><select v-model.number="adjustForm.year" class="form-input"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select></div>
        <div><label class="form-label">Persen (mis. 5 atau -5)</label><input v-model.number="adjustForm.percent" type="number" class="form-input" /></div>
        <div class="full"><label class="chk"><input v-model="adjustForm.onlyShown" type="checkbox" /> Hanya {{ rows.length }} sales yang tampil (sesuai filter)</label></div>
        <div class="full td-muted small">Total, pembagian bulan, alokasi customer, dan rincian brand/produk ikut berubah proporsional.</div>
      </div>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showAdjust = false">Batal</button>
        <button class="btn-toolbar btn-purple" @click="doAdjust"><font-awesome-icon icon="chart-bar" /> Terapkan</button>
      </template>
    </AppModal>
  </div>
</template>

<style scoped>
.tgt-page { --text-muted: #64748b; }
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
.team-select { position: relative; display: inline-flex; align-items: center; }
.team-select .team-icon { position: absolute; left: 10px; color: #6366f1; font-size: 0.8rem; pointer-events: none; }
.team-select select { padding-left: 30px; min-width: 210px; font-weight: 600; color: #4f46e5; background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.3); }
.search-box { display: flex; align-items: center; gap: 8px; min-width: 180px; padding: 6px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-muted); }
.search-box.grow { flex: 1; }
.search-box input { flex: 1; border: none; outline: none; background: transparent; color: var(--text-primary); font-size: 0.82rem; }
.seg { display: inline-flex; border: 1px solid var(--border-main); border-radius: 8px; overflow: hidden; }
.seg button { padding: 7px 14px; border: none; background: var(--bg-input); color: var(--text-muted); font-size: 0.8rem; font-weight: 700; cursor: pointer; }
.seg.sm button { padding: 4px 10px; font-size: 0.74rem; }
.seg button.active { background: #6366f1; color: #fff; }
.seg button:disabled { cursor: not-allowed; opacity: 0.7; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
.btn-purple { background: #6366f1; color: #fff; }
.btn-outline-purple { border-color: #6366f1; background: transparent; color: #4f46e5; }
.btn-red { background: #ef4444; color: #fff; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-link { border: none; background: none; color: #4f46e5; font-size: 0.8rem; font-weight: 600; cursor: pointer; padding: 0; }
.btn-link.danger { color: #ef4444; }
.d-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.hint { font-weight: 500; font-size: 0.68rem; }

.kpi-grid { display: grid; grid-template-columns: 1.4fr repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
@media (max-width: 1000px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }
.kpi { padding: 14px 16px; }
.kpi-label { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); }
.kpi-value { font-size: 1.6rem; font-weight: 800; color: var(--text-primary); margin: 4px 0; }
.kpi-value small { font-size: 0.9rem; }
.kpi-sub { font-size: 0.74rem; color: var(--text-muted); margin-top: 4px; }

.split { display: grid; grid-template-columns: 360px 1fr; gap: 12px; align-items: start; margin-bottom: 16px; }
@media (max-width: 1000px) { .split { grid-template-columns: 1fr; } }
.list-card { padding: 10px; }
.sales-item { padding: 10px 12px; border-radius: 8px; border: 1px solid transparent; cursor: pointer; }
.sales-item + .sales-item { margin-top: 4px; }
.sales-item:hover { background: var(--bg-nav-hover); }
.sales-item.active { border-color: #6366f1; background: rgba(99,102,241,0.06); }
.si-top { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; margin-bottom: 6px; }
.si-meta { display: flex; justify-content: space-between; margin-top: 4px; font-size: 0.74rem; color: var(--text-muted); }
.s-name { font-weight: 700; font-size: 0.85rem; color: var(--text-primary); }
.small { font-size: 0.72rem; }
.detail-card { padding: 16px 18px; }
.d-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
.d-title { margin: 0; font-size: 1rem; font-weight: 800; color: var(--text-primary); }
.d-stats { display: flex; gap: 10px 28px; flex-wrap: wrap; padding: 10px 12px; border-radius: 8px; background: var(--bg-input); margin: 12px 0 4px; }
.d-stats > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.d-stats b { font-size: 1rem; color: var(--text-primary); }
.sec-title { font-size: 0.8rem; font-weight: 800; color: var(--text-primary); margin: 12px 0 6px; }
.tgt-list { display: flex; flex-direction: column; gap: 4px; }
.tgt-row { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; font-size: 0.82rem; color: var(--text-primary); }
.grow { flex: 1; min-width: 0; }

.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.fill.good { background: #22c55e; } .fill.warn { background: #f59e0b; } .fill.bad { background: #ef4444; } .fill.muted { background: transparent; }
.bar-col { min-width: 120px; }
.good { color: #16a34a; } .warn { color: #d97706; } .bad { color: #dc2626; } .muted { color: var(--text-muted); }
.good-t { color: #16a34a; font-weight: 700; } .bad-t { color: #dc2626; font-weight: 700; } .warn-t { color: #d97706; font-weight: 700; } .muted-t { color: var(--text-muted); }
.chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.good { background: rgba(34,197,94,0.12); color: #16a34a; }
.chip.info { background: rgba(99,102,241,0.12); color: #4f46e5; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }
.caret { font-size: 0.65rem; color: #6366f1; margin-right: 4px; width: 10px; }
.clickable { cursor: pointer; }

.sub-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); color: var(--text-primary); }
.line-row td { background: var(--bg-input); font-size: 0.76rem; }
.muted-row td { color: var(--text-muted); }
.num { text-align: right !important; white-space: nowrap; }

.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.form-grid .full { grid-column: 1 / -1; }
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.form-label { display: block; font-size: 0.78rem; font-weight: 700; color: var(--text-primary); margin-bottom: 4px; }
.form-input { width: 100%; padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.num-input { text-align: right; padding: 4px 6px; }
.amt-input { width: 160px; text-align: right; }
.req { color: #ef4444; }
.box { border: 1px solid var(--border-main); border-radius: 10px; padding: 10px 12px; }
.box-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.months-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; margin: 6px 0; }
@media (max-width: 800px) { .months-grid { grid-template-columns: repeat(3, 1fr); } }
.m-cell { display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 6px; background: var(--bg-input); font-size: 0.72rem; color: var(--text-muted); }
.m-cell b { color: var(--text-primary); font-size: 0.8rem; }
.cust-block { border-bottom: 1px dashed var(--border-main); padding: 8px 0; }
.cust-row, .line-edit { display: flex; align-items: center; gap: 8px; font-size: 0.82rem; color: var(--text-primary); }
.line-edit { padding: 4px 0 0 16px; font-size: 0.78rem; }
.line-add { display: flex; gap: 6px; flex-wrap: wrap; padding: 6px 0 0 16px; }
.picker { margin-top: 8px; }
.opt-list { max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; margin-top: 6px; }
.opt { display: grid; grid-template-columns: 1fr auto 20px; gap: 8px; align-items: center; text-align: left; padding: 6px 8px; border: none; border-radius: 6px; background: transparent; color: var(--text-primary); font-size: 0.8rem; cursor: pointer; }
.opt:hover:not(:disabled) { background: var(--bg-nav-hover); }
.opt:disabled { opacity: 0.5; cursor: default; }
.opt svg { color: #6366f1; }
.pad { padding: 8px; }
.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-primary); cursor: pointer; }
.small-text { font-size: 0.85rem; color: var(--text-primary); }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
</style>