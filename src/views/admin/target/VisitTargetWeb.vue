<script setup>
/**
 * Target Visit (web) -- sama dengan menu Target Visit manager di aplikasi.
 * API (sudah dipakai Android):
 *   GET  /visit-targets?period=YYYY-MM&sort=            ringkasan tim + per sales
 *   GET  /visit-targets/sales/{salesId}?period=         detail satu sales (boleh belum ada target)
 *   GET  /visit-targets/options/customers?sales_id=&search=&status=
 *   POST /visit-targets                                  { sales_id, period, recurring, notes, effective_to?, customers:[{partner_id,target}] }
 *   PUT  /visit-targets/{id}                             { scope: forward|this_month, notes, effective_to?, customers }
 *   POST /visit-targets/{id}/stop                        { include_this_month }
 */
import { ref, computed, watch, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import api from '@/services/api'
import AppModal from '@/components/AppModal.vue'

const toast = useToast()

const thisMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const period = ref(thisMonth())
const sort = ref('lowest_progress')
const search = ref('')
const teamKey = ref('')
const loading = ref(false)
const data = ref(null)

async function load() {
  loading.value = true
  try {
    const res = await api.get('/visit-targets', { params: { period: period.value, sort: sort.value } })
    data.value = res.data?.data ?? null
    if (selected.value) openSales(selected.value, true)
  } catch (e) {
    data.value = null
    toast.error(apiErr(e, 'Gagal memuat target visit'))
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(sort, load)

function shiftMonth(n) {
  const [y, m] = period.value.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  period.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  load()
}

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
  const w = rows.value.filter(r => r.target_id)
  const t = w.reduce((a, r) => a + (r.total_target || 0), 0)
  const a = w.reduce((x, r) => x + (r.achieved || 0), 0)
  return {
    target: t, achieved: a, percent: t > 0 ? Math.min(100, Math.round(a / t * 100)) : null,
    salespeople: w.length, below: w.filter(r => r.status === 'below_target').length,
    achieved_count: w.filter(r => r.status === 'achieved').length,
    without: rows.value.filter(r => !r.target_id).length,
  }
})

// ── DETAIL SALES ──
const selected = ref(null) // sales_id
const detail = ref(null)
const detailLoading = ref(false)
async function openSales(sid, silent = false) {
  selected.value = sid
  if (!silent) detail.value = null
  detailLoading.value = true
  try {
    const res = await api.get(`/visit-targets/sales/${sid}`, { params: { period: period.value } })
    detail.value = res.data?.data ?? null
  } catch (e) {
    toast.error(apiErr(e, 'Gagal memuat detail target'))
  } finally {
    detailLoading.value = false
  }
}

// ── FORM BUAT / UBAH ──
const showForm = ref(false)
const form = ref({})
const saving = ref(false)
const custSearch = ref('')
const custStatus = ref('all')
const custOpts = ref([])
const custLoading = ref(false)
let custTimer = null

function openForm() {
  const d = detail.value
  const editing = !!d?.target_id
  form.value = {
    editing,
    target_id: d?.target_id ?? null,
    sales_id: selected.value,
    sales_name: d?.sales?.fullname,
    recurring: editing ? !!d?.recurring : true,
    scope: 'forward',
    notes: d?.notes ?? '',
    effective_to: d?.plan?.effective_to ?? '',
    customers: (d?.customers ?? []).map(c => ({ partner_id: c.partner_id, name: c.name, status: c.status, area: c.area, target: c.target })),
  }
  custSearch.value = ''
  custOpts.value = []
  showForm.value = true
  loadCustomers()
}
async function loadCustomers() {
  custLoading.value = true
  try {
    const res = await api.get('/visit-targets/options/customers', {
      params: { sales_id: form.value.sales_id, search: custSearch.value || undefined, status: custStatus.value },
    })
    custOpts.value = res.data?.data ?? []
  } catch (e) {
    custOpts.value = []
  } finally {
    custLoading.value = false
  }
}
watch([custSearch, custStatus], () => {
  clearTimeout(custTimer)
  custTimer = setTimeout(loadCustomers, 350)
})
const inForm = pid => form.value.customers?.some(c => c.partner_id === pid)
function addCustomer(c) {
  if (inForm(c.partner_id)) return
  form.value.customers.push({ partner_id: c.partner_id, name: c.name, status: c.status, area: c.area, target: 4 })
}
function addAllShown() {
  for (const c of custOpts.value) addCustomer(c)
}
const formTotal = computed(() => (form.value.customers ?? []).reduce((a, c) => a + (Number(c.target) || 0), 0))
const formLeads = computed(() => (form.value.customers ?? []).filter(c => c.status === 'lead').reduce((a, c) => a + (Number(c.target) || 0), 0))

async function save() {
  const f = form.value
  if (!f.customers.length) return toast.error('Tambahkan minimal satu customer.')
  if (f.customers.some(c => !(Number(c.target) >= 1))) return toast.error('Target tiap customer minimal 1 visit.')
  const payload = {
    notes: f.notes || null,
    effective_to: f.recurring && f.effective_to ? f.effective_to : undefined,
    customers: f.customers.map(c => ({ partner_id: c.partner_id, target: Number(c.target) })),
  }
  saving.value = true
  try {
    const res = f.editing
      ? await api.put(`/visit-targets/${f.target_id}`, { ...payload, scope: f.scope })
      : await api.post('/visit-targets', { ...payload, sales_id: f.sales_id, period: period.value, recurring: f.recurring })
    toast.success(res.data?.message || 'Target visit tersimpan.')
    showForm.value = false
    await load()
  } catch (e) {
    toast.error(apiErr(e, 'Gagal menyimpan target visit'))
  } finally {
    saving.value = false
  }
}

// ── HENTIKAN TARGET TETAP ──
const showStop = ref(false)
const stopThisMonth = ref(false)
async function doStop() {
  try {
    const res = await api.post(`/visit-targets/${detail.value.target_id}/stop`, { include_this_month: stopThisMonth.value })
    toast.success(res.data?.message || 'Target dihentikan.')
    showStop.value = false
    await load()
  } catch (e) {
    toast.error(apiErr(e, 'Gagal menghentikan target'))
  }
}

// ── FORMAT ──
const apiErr = (e, fb) => {
  const r = e?.response?.data
  const first = r?.errors && typeof r.errors === 'object' ? Object.values(r.errors).flat().find(x => typeof x === 'string') : null
  return first || r?.message || fb
}
const pctClass = p => (p === null || p === undefined ? 'muted' : p >= 100 ? 'good' : p >= 70 ? 'warn' : 'bad')
const statusClass = s => ({ achieved: 'good', on_track: 'info', below_target: 'bad', no_target: 'muted' }[s] || 'muted')
const fmtDate = d => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-')
</script>

<template>
  <div class="h-100 d-flex flex-column tgt-page">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="bullseye" /> Target Visit</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Target Visit</span>
        </div>
      </div>
      <span v-if="data?.locked" class="chip muted big">Periode terkunci (sudah lewat)</span>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-left">
        <button class="btn-icon" @click="shiftMonth(-1)"><font-awesome-icon icon="chevron-left" /></button>
        <input v-model="period" type="month" class="form-select-sm month-input" @change="load" />
        <button class="btn-icon" @click="shiftMonth(1)"><font-awesome-icon icon="chevron-right" /></button>
        <div class="team-select">
          <font-awesome-icon icon="sitemap" class="team-icon" />
          <select v-model="teamKey" class="form-select-sm">
            <option value="">Semua tim</option>
            <option v-for="t in teams" :key="t.key" :value="t.key">{{ t.label }} ({{ t.count }})</option>
          </select>
        </div>
        <div class="search-box">
          <font-awesome-icon icon="magnifying-glass" />
          <input v-model="search" placeholder="Cari sales..." />
        </div>
      </div>
      <select v-model="sort" class="form-select-sm">
        <option value="lowest_progress">Urut: progress terendah</option>
        <option value="highest_progress">Urut: progress tertinggi</option>
        <option value="name">Urut: nama</option>
      </select>
    </div>

    <div v-if="loading && !data" class="list-card td-center"><div class="spinner-custom"></div></div>

    <template v-else-if="data">
      <!-- ── RINGKASAN TIM ── -->
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">Pencapaian tim · {{ data.period_label }}</div>
          <div class="kpi-value" :class="pctClass(team.percent)">{{ team.percent ?? '-' }}<small v-if="team.percent !== null">%</small></div>
          <div class="bar"><div class="fill" :class="pctClass(team.percent)" :style="{ width: (team.percent ?? 0) + '%' }"></div></div>
          <div class="kpi-sub">{{ team.achieved }} / {{ team.target }} visit</div>
        </div>
        <div class="kpi"><div class="kpi-label">Sales dengan target</div><div class="kpi-value">{{ team.salespeople }}</div><div class="kpi-sub">{{ team.without }} belum punya target</div></div>
        <div class="kpi"><div class="kpi-label">Achieved</div><div class="kpi-value good">{{ team.achieved_count }}</div><div class="kpi-sub">sales</div></div>
        <div class="kpi"><div class="kpi-label">Below target</div><div class="kpi-value bad">{{ team.below }}</div><div class="kpi-sub">sales</div></div>
      </div>

      <div class="split">
        <!-- ── DAFTAR SALES ── -->
        <div class="list-card">
          <div v-if="!rows.length" class="td-center">Tidak ada sales.</div>
          <div v-for="r in rows" :key="r.sales_id" class="sales-item" :class="{ active: selected === r.sales_id }" @click="openSales(r.sales_id)">
            <div class="si-top">
              <div>
                <div class="s-name">{{ r.fullname }}</div>
                <div class="td-muted small">{{ r.team_label }}</div>
              </div>
              <span v-if="r.target_id" class="chip" :class="statusClass(r.status)">{{ r.status_label }}</span>
              <span v-else class="chip muted">Belum ada target</span>
            </div>
            <template v-if="r.target_id">
              <div class="bar"><div class="fill" :class="pctClass(r.percent)" :style="{ width: (r.percent ?? 0) + '%' }"></div></div>
              <div class="si-meta">
                <span>{{ r.achieved }} / {{ r.total_target }} visit · {{ r.percent ?? 0 }}%</span>
                <span>
                  <span v-if="r.recurring" class="chip info">Tetap</span>
                  <span v-if="r.has_warning" class="chip warn">{{ r.removed_count }} customer lepas</span>
                </span>
              </div>
            </template>
          </div>
        </div>

        <!-- ── DETAIL ── -->
        <div class="list-card detail-card">
          <div v-if="!selected" class="td-center"><font-awesome-icon icon="circle-info" size="2x" /><div class="mt-2">Pilih sales untuk melihat atau mengatur target.</div></div>
          <div v-else-if="detailLoading && !detail" class="td-center"><div class="spinner-custom"></div></div>
          <template v-else-if="detail">
            <div class="d-head">
              <div>
                <h5 class="d-title">{{ detail.sales?.fullname }}</h5>
                <div class="td-muted small">{{ detail.period_label }}
                  <template v-if="detail.recurring"> · target tetap sejak {{ detail.plan?.effective_from }}<template v-if="detail.plan?.effective_to"> s.d. {{ detail.plan.effective_to }}</template></template>
                  <template v-if="detail.overridden"> · diubah khusus bulan ini</template>
                </div>
              </div>
              <div class="d-actions">
                <button v-if="detail.target_id && detail.recurring && detail.can_edit" class="btn-toolbar btn-outline-red" @click="stopThisMonth = false; showStop = true">
                  <font-awesome-icon icon="ban" /> Hentikan
                </button>
                <button v-if="detail.can_edit" class="btn-toolbar btn-purple" @click="openForm">
                  <font-awesome-icon :icon="detail.target_id ? 'pen-to-square' : 'plus'" /> {{ detail.target_id ? 'Ubah target' : 'Buat target' }}
                </button>
              </div>
            </div>

            <div v-if="detail.target_id" class="d-stats">
              <div><span>Achieved</span><b :class="pctClass(detail.percent) + '-t'">{{ detail.achieved }} / {{ detail.total_target }}</b></div>
              <div><span>Customer</span><b>{{ detail.customers_achieved }} / {{ detail.customers_target }}</b></div>
              <div><span>Leads</span><b>{{ detail.leads_achieved }} / {{ detail.leads_target }}</b></div>
              <div><span>Status</span><b><span class="chip" :class="statusClass(detail.status)">{{ detail.status_label }}</span></b></div>
            </div>
            <div v-if="detail.notes" class="note">{{ detail.notes }}</div>

            <div v-if="!detail.target_id" class="td-center small-pad">Sales ini belum punya target visit bulan {{ detail.period_label }}.</div>
            <template v-else>
              <div class="sec-title">Target per customer</div>
              <table class="sub-table">
                <thead><tr><th>Customer</th><th>Area</th><th class="num">Target</th><th class="num">Visit</th><th class="num">Sisa</th><th class="bar-col">Progress</th><th>Terakhir</th></tr></thead>
                <tbody>
                  <tr v-for="c in detail.customers" :key="c.partner_id">
                    <td>{{ c.name }} <span v-if="c.status === 'lead'" class="chip info">Lead</span></td>
                    <td class="td-muted">{{ c.area || '-' }}</td>
                    <td class="num">{{ c.target }}</td>
                    <td class="num good-t">{{ c.achieved }}</td>
                    <td class="num" :class="{ 'bad-t': c.remaining }">{{ c.remaining }}</td>
                    <td class="bar-col"><div class="bar"><div class="fill" :class="pctClass(c.percent)" :style="{ width: (c.percent ?? 0) + '%' }"></div></div></td>
                    <td>{{ fmtDate(c.last_visit) }}</td>
                  </tr>
                </tbody>
              </table>
              <template v-if="detail.removed_customers?.length">
                <div class="sec-title warn-t">Customer sudah tidak dipegang sales ini</div>
                <div class="td-muted small">{{ detail.removed_customers.map(c => c.name).join(', ') }} — keluarkan dari target lewat "Ubah target".</div>
              </template>
              <template v-if="detail.extra_visits?.length">
                <div class="sec-title">Visit di luar target <span class="td-muted small">(tidak menambah persen)</span></div>
                <table class="sub-table">
                  <thead><tr><th>Customer</th><th>Area</th><th class="num">Visit</th><th>Terakhir</th></tr></thead>
                  <tbody>
                    <tr v-for="c in detail.extra_visits" :key="c.partner_id"><td>{{ c.name }}</td><td class="td-muted">{{ c.area || '-' }}</td><td class="num">{{ c.achieved }}</td><td>{{ fmtDate(c.last_visit) }}</td></tr>
                  </tbody>
                </table>
              </template>
            </template>
          </template>
        </div>
      </div>
    </template>

    <!-- ── MODAL FORM ── -->
    <AppModal :show="showForm" :title="`${form.editing ? 'Ubah' : 'Buat'} Target Visit · ${form.sales_name ?? ''} · ${data?.period_label ?? ''}`" size="lg" @close="showForm = false">
      <div class="form-grid">
        <div v-if="!form.editing" class="full">
          <label class="chk"><input v-model="form.recurring" type="checkbox" /> Target tetap (berulang tiap bulan mulai {{ data?.period_label }})</label>
        </div>
        <div v-else class="full">
          <label class="form-label">Berlaku untuk</label>
          <div class="radio-row">
            <label class="chk"><input v-model="form.scope" type="radio" value="forward" /> Bulan ini dan seterusnya</label>
            <label class="chk"><input v-model="form.scope" type="radio" value="this_month" /> Hanya bulan ini</label>
          </div>
        </div>
        <div v-if="form.recurring">
          <label class="form-label">Berakhir (opsional)</label>
          <input v-model="form.effective_to" type="month" class="form-input" />
        </div>
        <div :class="form.recurring ? '' : 'full'">
          <label class="form-label">Catatan</label>
          <input v-model="form.notes" class="form-input" maxlength="255" placeholder="opsional" />
        </div>

        <div class="full">
          <div class="pick-head">
            <label class="form-label mb-0">Customer target · total <b>{{ formTotal }}</b> visit<template v-if="formLeads"> ({{ formLeads }} leads)</template></label>
          </div>
          <table v-if="form.customers?.length" class="sub-table">
            <thead><tr><th>Customer</th><th>Area</th><th class="num" style="width:110px">Target visit</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(c, i) in form.customers" :key="c.partner_id">
                <td>{{ c.name }} <span v-if="c.status === 'lead'" class="chip info">Lead</span></td>
                <td class="td-muted">{{ c.area || '-' }}</td>
                <td class="num"><input v-model.number="c.target" type="number" min="1" max="100" class="form-input num-input" /></td>
                <td class="num"><button class="btn-link danger" @click="form.customers.splice(i, 1)"><font-awesome-icon icon="xmark" /></button></td>
              </tr>
            </tbody>
          </table>
          <div v-else class="td-muted small">Belum ada customer. Pilih dari daftar di bawah.</div>
        </div>

        <div class="full picker">
          <div class="pick-tools">
            <div class="search-box grow">
              <font-awesome-icon icon="magnifying-glass" />
              <input v-model="custSearch" placeholder="Cari customer yang dipegang sales..." />
            </div>
            <select v-model="custStatus" class="form-select-sm">
              <option value="all">Semua</option>
              <option value="customer">Customer</option>
              <option value="lead">Lead</option>
            </select>
            <button class="btn-link" :disabled="!custOpts.length" @click="addAllShown">+ Tambah semua yang tampil</button>
          </div>
          <div class="opt-list">
            <div v-if="custLoading" class="td-muted small pad">Memuat...</div>
            <div v-else-if="!custOpts.length" class="td-muted small pad">Tidak ada customer.</div>
            <button v-for="c in custOpts" :key="c.partner_id" type="button" class="opt" :disabled="inForm(c.partner_id)" @click="addCustomer(c)">
              <span>{{ c.name }} <span v-if="c.status === 'lead'" class="chip info">Lead</span></span>
              <span class="td-muted small">{{ c.area || '' }}</span>
              <font-awesome-icon :icon="inForm(c.partner_id) ? 'check' : 'plus'" />
            </button>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showForm = false">Batal</button>
        <button class="btn-toolbar btn-purple" :disabled="saving" @click="save">
          <font-awesome-icon :icon="saving ? 'spinner' : 'floppy-disk'" :spin="saving" /> Simpan
        </button>
      </template>
    </AppModal>

    <!-- ── MODAL HENTIKAN ── -->
    <AppModal :show="showStop" title="Hentikan target tetap" @close="showStop = false">
      <p class="small-text">Target berulang untuk <b>{{ detail?.sales?.fullname }}</b> tidak akan dibuat lagi untuk bulan berikutnya.</p>
      <label class="chk"><input v-model="stopThisMonth" type="checkbox" /> Hapus juga target bulan {{ detail?.period_label }}</label>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showStop = false">Batal</button>
        <button class="btn-toolbar btn-red" @click="doStop"><font-awesome-icon icon="ban" /> Hentikan</button>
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
.month-input { width: 160px; }
.team-select { position: relative; display: inline-flex; align-items: center; }
.team-select .team-icon { position: absolute; left: 10px; color: #6366f1; font-size: 0.8rem; pointer-events: none; }
.team-select select { padding-left: 30px; min-width: 210px; font-weight: 600; color: #4f46e5; background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.3); }
.search-box { display: flex; align-items: center; gap: 8px; min-width: 200px; padding: 6px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-muted); }
.search-box.grow { flex: 1; }
.search-box input { flex: 1; border: none; outline: none; background: transparent; color: var(--text-primary); font-size: 0.82rem; }
.btn-icon { width: 34px; height: 34px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-card); color: var(--text-primary); cursor: pointer; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
.btn-purple { background: #6366f1; color: #fff; }
.btn-outline-purple { border-color: #6366f1; background: transparent; color: #4f46e5; }
.btn-outline-red { border-color: #ef4444; background: transparent; color: #dc2626; }
.btn-red { background: #ef4444; color: #fff; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-link { border: none; background: none; color: #4f46e5; font-size: 0.8rem; font-weight: 600; cursor: pointer; padding: 0; }
.btn-link.danger { color: #ef4444; }
.btn-link:disabled { color: var(--text-muted); cursor: default; }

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
.d-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.d-title { margin: 0; font-size: 1rem; font-weight: 800; color: var(--text-primary); }
.d-actions { display: flex; gap: 8px; }
.d-stats { display: flex; gap: 10px 28px; flex-wrap: wrap; padding: 10px 12px; border-radius: 8px; background: var(--bg-input); margin-bottom: 8px; }
.d-stats > div { display: flex; flex-direction: column; font-size: 0.72rem; color: var(--text-muted); }
.d-stats b { font-size: 1rem; color: var(--text-primary); }
.note { font-size: 0.8rem; color: var(--text-muted); font-style: italic; margin-bottom: 6px; }
.sec-title { font-size: 0.8rem; font-weight: 800; color: var(--text-primary); margin: 12px 0 6px; }

.bar { height: 7px; border-radius: 99px; background: var(--border-main); overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.fill.good { background: #22c55e; } .fill.warn { background: #f59e0b; } .fill.bad { background: #ef4444; } .fill.muted { background: transparent; }
.bar-col { min-width: 120px; }
.good { color: #16a34a; } .warn { color: #d97706; } .bad { color: #dc2626; } .muted { color: var(--text-muted); }
.good-t { color: #16a34a; font-weight: 700; } .bad-t { color: #dc2626; font-weight: 700; } .warn-t { color: #d97706; font-weight: 700; } .muted-t { color: var(--text-muted); }
.chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
.chip.big { font-size: 0.76rem; padding: 4px 12px; }
.chip.good { background: rgba(34,197,94,0.12); color: #16a34a; }
.chip.info { background: rgba(99,102,241,0.12); color: #4f46e5; }
.chip.warn { background: rgba(245,158,11,0.14); color: #b45309; }
.chip.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.chip.muted { background: var(--bg-input); color: var(--text-muted); }

.sub-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
.sub-table th { text-align: left; padding: 6px 8px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border-main); white-space: nowrap; }
.sub-table td { padding: 7px 8px; border-bottom: 1px dashed var(--border-main); color: var(--text-primary); }
.num { text-align: right !important; white-space: nowrap; }

.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.form-grid .full { grid-column: 1 / -1; }
.form-label { display: block; font-size: 0.78rem; font-weight: 700; color: var(--text-primary); margin-bottom: 4px; }
.form-input { width: 100%; padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.num-input { width: 90px; text-align: right; }
.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-primary); cursor: pointer; margin-right: 16px; }
.radio-row { display: flex; flex-wrap: wrap; gap: 6px; }
.pick-head { margin-bottom: 6px; }
.picker { border: 1px dashed var(--border-main); border-radius: 10px; padding: 10px; }
.pick-tools { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.opt-list { max-height: 220px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
.opt { display: grid; grid-template-columns: 1fr auto 20px; gap: 8px; align-items: center; text-align: left; padding: 6px 8px; border: none; border-radius: 6px; background: transparent; color: var(--text-primary); font-size: 0.8rem; cursor: pointer; }
.opt:hover:not(:disabled) { background: var(--bg-nav-hover); }
.opt:disabled { opacity: 0.5; cursor: default; }
.opt svg { color: #6366f1; }
.pad { padding: 8px; }
.small-text { font-size: 0.85rem; color: var(--text-primary); }
.small-pad { padding: 24px; }
.td-center { text-align: center; padding: 40px 10px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
</style>