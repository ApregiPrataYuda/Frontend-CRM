<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useToast } from 'vue-toastification'
import AppModal from '@/components/AppModal.vue'
import { useVisitPlanningStore } from '@/stores/visitPlanningStore'
import api from '@/services/api'

const toast = useToast()
const store = useVisitPlanningStore()

onMounted(async () => {
  document.addEventListener('click', onDocClick)
  const r = await store.fetchSales()
  if (!r.ok) toast.error(r.message)
  reload()
})
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

async function reload() {
  const r = await store.fetchVisits()
  if (!r.ok) toast.error(r.message)
}

const selectedSales = computed(() => store.sales.find(s => s.id === store.salesId))

// ── TIM (atasan) ── key: id atasan, 'none' = tanpa atasan, 'me' = saya
const teamKey = s => (s.is_me ? 'me' : s.manager?.id ? String(s.manager.id) : 'none')
const teams = computed(() => {
  const m = new Map()
  for (const s of store.sales) {
    const k = teamKey(s)
    if (!m.has(k)) {
      m.set(k, {
        key: k,
        name: k === 'me' ? 'Saya' : k === 'none' ? 'Tanpa atasan' : s.manager.name,
        role: k === 'me' || k === 'none' ? '' : (s.manager.role || ''),
        count: 0,
      })
    }
    m.get(k).count++
  }
  const order = k => (k === 'me' ? 0 : k === 'none' ? 2 : 1)
  return [...m.values()].sort((a, b) => order(a.key) - order(b.key) || a.name.localeCompare(b.name))
})
const teamTitle = t => (t.role ? `${t.role} · ${t.name}` : t.name)

// Ganti tim -> kalau sales terpilih bukan anggota tim itu, pilih sales pertama di tim tsb.
function onTeamChange() {
  if (!store.teamKey) return
  const cur = selectedSales.value
  if (cur && teamKey(cur) === store.teamKey) return
  const first = store.sales.find(s => teamKey(s) === store.teamKey)
  if (first) {
    store.salesId = first.id
    reload()
  }
}

// ── DROPDOWN SALES (bisa dicari, dikelompokkan per tim) ──
const pickerOpen = ref(false)
const pickerSearch = ref('')
const pickerRef = ref(null)
const searchRef = ref(null)

const pickerGroups = computed(() => {
  const q = pickerSearch.value.trim().toLowerCase()
  return teams.value
    .filter(t => !store.teamKey || t.key === store.teamKey)
    .map(t => ({
      ...t,
      items: store.sales.filter(s => teamKey(s) === t.key && (!q || s.name.toLowerCase().includes(q))),
    }))
    .filter(t => t.items.length)
})

async function togglePicker() {
  pickerOpen.value = !pickerOpen.value
  if (pickerOpen.value) {
    pickerSearch.value = ''
    await nextTick()
    searchRef.value?.focus()
  }
}
function pickSales(s) {
  pickerOpen.value = false
  if (s.id === store.salesId) return
  store.salesId = s.id
  reload()
}
function onDocClick(e) {
  if (pickerOpen.value && pickerRef.value && !pickerRef.value.contains(e.target)) pickerOpen.value = false
}

// ── CARI + RINGKASAN + PAGINATION (di sisi web) ──
const search = ref('')
const onlyOverdue = ref(false)
const page = ref(1)
const perPage = ref(10)

const sortKey = v => v.planned_at || v.start_at || ''
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return store.visits
    .filter(v => !onlyOverdue.value || v.is_overdue)
    .filter(v => !q || [v.customer?.name, v.title, v.city].some(x => (x || '').toLowerCase().includes(q)))
    .slice()
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
})
const summary = computed(() => {
  const c = { total: store.visits.length, planned: 0, done: 0, cancelled: 0, skipped: 0, overdue: 0 }
  for (const v of store.visits) {
    if (v.status === 'planned') c.planned++
    if (v.status === 'completed') c.done++
    if (v.status === 'cancelled') c.cancelled++
    if (v.status === 'skipped') c.skipped++
    if (v.is_overdue) c.overdue++
  }
  return c
})
const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / perPage.value)))
const paged = computed(() => filtered.value.slice((page.value - 1) * perPage.value, page.value * perPage.value))
const rangeText = computed(() => {
  if (!filtered.value.length) return '0 visit'
  const a = (page.value - 1) * perPage.value + 1
  const b = Math.min(page.value * perPage.value, filtered.value.length)
  return `${a}–${b} dari ${filtered.value.length} visit`
})
// Nomor halaman ringkas: 1 … 4 5 6 … 12
const pageList = computed(() => {
  const n = totalPages.value, cur = page.value
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)
  const out = [1]
  const from = Math.max(2, cur - 1), to = Math.min(n - 1, cur + 1)
  if (from > 2) out.push('…')
  for (let i = from; i <= to; i++) out.push(i)
  if (to < n - 1) out.push('…')
  out.push(n)
  return out
})
function goPage(p) {
  if (typeof p !== 'number') return
  page.value = Math.min(Math.max(1, p), totalPages.value)
}
// Data / filter berubah -> kembali ke halaman 1
watch(() => [store.visits, search.value, onlyOverdue.value, perPage.value], () => { page.value = 1 })

function thisWeek() {
  const t = new Date()
  const f = new Date(t); f.setDate(t.getDate() - ((t.getDay() + 6) % 7)) // Senin
  const e = new Date(f); e.setDate(f.getDate() + 6)                     // Minggu
  store.from = store.ymd(f); store.to = store.ymd(e); reload()
}

// ── KONTAK: info telepon + tambah kontak baru ──
const contactLabel = c => [c.name, c.function, c.phone].filter(Boolean).join(' · ')
const selectedContact = computed(() => (options.value?.contacts ?? []).find(c => c.id === form.value?.contact_id) || null)
const newContact = ref({ open: false, saving: false, name: '', function: '', phone: '', email: '' })
function openNewContact() {
  newContact.value = { open: true, saving: false, name: '', function: '', phone: '', email: '' }
}
async function saveNewContact() {
  const n = newContact.value
  if (!n.name.trim()) return toast.error('Nama kontak wajib diisi.')
  if (!form.value?.partner?.id) return toast.error('Pilih customer dulu.')
  n.saving = true
  try {
    const res = await api.post('/mobile/visits/contacts', {
      partner_id: form.value.partner.id,
      sales_id: store.salesId,
      name: n.name.trim(),
      function: n.function.trim() || undefined,
      phone: n.phone.trim() || undefined,
      email: n.email.trim() || undefined,
    })
    const c = res.data?.data
    if (c?.id) {
      if (!options.value) options.value = { contacts: [] }
      options.value.contacts = [...(options.value.contacts ?? []).filter(x => x.id !== c.id), c]
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      form.value.contact_id = c.id
    }
    n.open = false
    toast.success(res.data?.message || 'Kontak berhasil ditambahkan.')
  } catch (e) {
    toast.error(apiErr(e, 'Gagal menambah kontak'))
  } finally {
    n.saving = false
  }
}

// Daftar (halaman aktif) dikelompokkan per tanggal
const groups = computed(() => {
  const g = {}
  for (const v of paged.value) {
    const k = (v.planned_at || v.start_at || '').slice(0, 10)
    ;(g[k] ||= []).push(v)
  }
  return Object.entries(g).sort(([a], [b]) => a.localeCompare(b))
})
const dayLabel = d => new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
const statusClass = s => ({ planned: 'st-planned', in_progress: 'st-progress', completed: 'st-done', cancelled: 'st-cancel', skipped: 'st-skip' }[s] || 'st-planned')
// Skip visit (VS-14): waktu skip & tanggal jadwal ulang
const fmtDateTime = iso => iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
const rescheduledVisit = v => v.skip?.rescheduled_to_id ? store.visits.find(x => x.id === v.skip.rescheduled_to_id) : null

function shiftWeek(n) {
  const f = new Date(store.from); f.setDate(f.getDate() + 7 * n)
  const t = new Date(store.to); t.setDate(t.getDate() + 7 * n)
  store.from = store.ymd(f); store.to = store.ymd(t); reload()
}

// ── FORM CREATE PLAN ──
const showForm = ref(false)
const editId = ref(null) // null = buat baru, angka = ubah visit tsb
const form = ref({})
const custSearch = ref('')
const custOpts = ref([])
const options = ref(null)
let custTimer = null

function openForm() {
  if (!store.salesId) return toast.error('Pilih sales dulu')
  const d = new Date(Date.now() + 86400000)
  form.value = {
    partner: null, date: store.ymd(d), start: '09:00', end: '10:00', visit_type: 'meeting', branch_id: null, contact_id: null,
    agendas: [{ ref_type: 'new_visit', ref_number: '', description: '' }],
  }
  editId.value = null
  newContact.value.open = false
  custSearch.value = ''; custOpts.value = []; options.value = null
  showForm.value = true
  loadCustomers()
}

// ── UBAH PLAN (status New) ──
// Dipanggil langsung lewat api (tidak bergantung versi store).
const apiErr = (e, fb) => {
  const r = e?.response?.data
  const first = r?.errors && typeof r.errors === 'object' ? Object.values(r.errors).flat().find(x => typeof x === 'string') : null
  return first || r?.message || e?.message || fb
}
async function loadDetail(id) {
  try {
    return (await api.get(`/mobile/visits/${id}`)).data?.data ?? null
  } catch (e) {
    toast.error(apiErr(e, 'Gagal memuat visit'))
    return null
  }
}
async function updatePlan(id, payload) {
  store.saving = true
  try {
    const res = await api.put(`/mobile/visits/${id}`, payload)
    await store.fetchVisits()
    return { ok: true, message: res.data?.message || 'Visit diperbarui', conflicts: res.data?.data?.conflicts ?? [] }
  } catch (e) {
    return { ok: false, message: apiErr(e, 'Gagal mengubah Visit Plan') }
  } finally {
    store.saving = false
  }
}
const hhmm = iso => {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const editing = ref(false)
async function openEdit(v) {
  editing.value = true
  try {
    const d = await loadDetail(v.id)
    if (!d) return
    if (d.actions && d.actions.edit_plan === false) {
      return toast.error('Visit ini tidak bisa diubah (bukan status New / bukan bawahan Anda).')
    }

    const agendas = (d.agendas ?? []).filter(a => a.status !== 'cancelled').map(a => ({
      ref_type: a.ref_type || 'new_visit',
      ref_id: a.ref_id ?? undefined,
      ref_number: a.ref_number || '',
      description: a.description || '',
    }))
    form.value = {
      partner: { id: d.customer?.id, name: d.customer?.name, customer_code: d.customer_code || '', city: d.city || '' },
      date: store.ymd(d.planned_at),
      start: hhmm(d.planned_at),
      end: d.check_out ? '' : hhmm(d.end_at),
      visit_type: d.visit_type || 'meeting',
      branch_id: d.address?.branch_id ?? null,
      contact_id: d.contact?.id ?? null,
      agendas: agendas.length ? agendas : [{ ref_type: 'new_visit', ref_number: '', description: '' }],
    }
    options.value = await store.formOptions(d.customer?.id)
    editId.value = v.id
    newContact.value.open = false
    showForm.value = true
  } catch (e) {
    console.error('[VisitPlanning] openEdit', e)
    toast.error('Gagal membuka form ubah: ' + (e?.message || e))
  } finally {
    editing.value = false
  }
}

function loadCustomers() {
  clearTimeout(custTimer)
  custTimer = setTimeout(async () => { custOpts.value = await store.searchCustomers(custSearch.value) }, 350)
}

async function chooseCustomer(c) {
  form.value.partner = c
  form.value.branch_id = null
  form.value.contact_id = null
  options.value = await store.formOptions(c.id)
}

// ── NOMOR DOKUMEN UNTUK AGENDA (ambil dari CRM, sama dengan Android) ──
const docs = ref({}) // key "partnerId|refType" -> { loading, items }
const docKey = t => `${form.value?.partner?.id ?? 0}|${t}`
const docsFor = t => docs.value[docKey(t)] ?? { loading: false, items: [] }
const stateLabel = st => ({
  draft: 'Draft', sent: 'Terkirim', sale: 'SO', done: 'Selesai', cancel: 'Batal', assigned: 'Siap', confirmed: 'Menunggu',
  waiting: 'Menunggu', paid: 'Lunas', not_paid: 'Belum bayar', partial: 'Sebagian', in_payment: 'Proses bayar',
}[st] || st || '')
const docLabel = d => [d.number, d.date ? new Date(d.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : null, stateLabel(d.state)].filter(Boolean).join(' · ')

async function loadDocs(type) {
  if (!type || type === 'new_visit' || !form.value?.partner?.id) return
  const k = docKey(type)
  if (docs.value[k]?.items?.length || docs.value[k]?.loading) return
  docs.value = { ...docs.value, [k]: { loading: true, items: [] } }
  try {
    const res = await api.get('/mobile/visits/documents', {
      params: { partner_id: form.value.partner.id, ref_type: type, sales_id: store.salesId },
    })
    docs.value = { ...docs.value, [k]: { loading: false, items: res.data?.data ?? [] } }
  } catch (e) {
    docs.value = { ...docs.value, [k]: { loading: false, items: [] } }
  }
}
function onRefTypeChange(a) {
  a.ref_number = ''
  a.ref_id = undefined
  a.manual = false
  loadDocs(a.ref_type)
}
function pickDoc(a, number) {
  if (number === '__manual') {
    a.manual = true
    a.ref_number = ''
    a.ref_id = undefined
    return
  }
  const d = docsFor(a.ref_type).items.find(x => x.number === number)
  a.ref_number = number
  a.ref_id = d ? d.id : undefined
}
// Customer berganti -> cache nomor lama tidak dipakai; muat ulang untuk agenda yang sudah ada
watch(() => form.value?.partner?.id, () => {
  for (const a of form.value?.agendas ?? []) loadDocs(a.ref_type)
})

function addAgenda() { if (form.value.agendas.length < 10) form.value.agendas.push({ ref_type: 'new_visit', ref_number: '', description: '' }) }
function removeAgenda(i) { form.value.agendas.splice(i, 1) }

async function save() {
  const f = form.value
  if (!f.partner) return toast.error('Pilih customer')
  if (!f.date || !f.start) return toast.error('Isi tanggal & jam')
  if (f.end && f.end <= f.start) return toast.error('Jam selesai harus setelah jam mulai')
  for (const a of f.agendas) if (a.ref_type !== 'new_visit' && !a.ref_number) return toast.error('Ref Number wajib untuk agenda selain New Visit')

  const payload = {
    planned_at: `${f.date} ${f.start}:00`,
    planned_end_at: f.end ? `${f.date} ${f.end}:00` : undefined,
    visit_type: f.visit_type,
    branch_id: f.branch_id || undefined,
    contact_id: f.contact_id || undefined,
    agendas: f.agendas.map(a => ({
      ref_type: a.ref_type,
      ref_number: a.ref_type === 'new_visit' ? undefined : a.ref_number,
      description: a.description || undefined,
      ref_id: a.ref_type === 'new_visit' ? undefined : a.ref_id,
      contact_ids: f.contact_id ? [f.contact_id] : undefined,
    })),
  }
  const r = editId.value
    ? await updatePlan(editId.value, payload)
    : await store.create({ ...payload, partner_id: f.partner.id })
  if (!r.ok) return toast.error(r.message)
  showForm.value = false
  editId.value = null
  r.conflicts?.length ? toast.warning(r.message) : toast.success(`${r.message} Notifikasi dikirim ke ${selectedSales.value?.name ?? 'sales'}.`)
}

// ── CANCEL ──
const showCancel = ref(false)
const cancelTarget = ref(null)
const cancelRemark = ref('')
const rescheduleDate = ref('')
function openCancel(v) { cancelTarget.value = v; cancelRemark.value = ''; rescheduleDate.value = ''; showCancel.value = true }
async function doCancel() {
  if (!cancelRemark.value.trim()) return toast.error('Alasan pembatalan wajib diisi')
  const r = await store.cancel(cancelTarget.value.id, cancelRemark.value.trim(), rescheduleDate.value || null)
  showCancel.value = false
  r.ok ? toast.success(r.message) : toast.error(r.message)
}
</script>

<template>
  <div class="h-100 d-flex flex-column visit-planning">
    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="calendar" /> Visit Planning</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Visit Planning</span>
        </div>
      </div>
      <button class="btn-toolbar btn-purple" :disabled="!store.salesId" @click="openForm">
        <font-awesome-icon icon="plus" /> Buat Visit Plan
      </button>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-row">
        <div class="controls-left">
          <!-- Tim / atasan: judul sesuai jabatan di database (ms_role) -->
          <div class="team-select">
            <font-awesome-icon icon="sitemap" class="team-icon" />
            <select v-model="store.teamKey" class="form-select-sm" @change="onTeamChange">
              <option value="">Semua tim</option>
              <option v-for="t in teams" :key="t.key" :value="t.key">{{ teamTitle(t) }} ({{ t.count }})</option>
            </select>
          </div>

          <!-- Pilih sales -->
          <div ref="pickerRef" class="picker">
            <button type="button" class="picker-btn" :disabled="!store.sales.length" @click.stop="togglePicker">
              <font-awesome-icon icon="user" class="picker-icon" />
              <span class="picker-text">
                <span class="picker-name">{{ selectedSales?.name ?? 'Tidak ada sales' }}</span>
                <span v-if="selectedSales" class="picker-sub">
                  {{ selectedSales.is_me ? 'Saya' : selectedSales.team_label || selectedSales.label }}
                </span>
              </span>
              <font-awesome-icon icon="chevron-down" class="picker-caret" :class="{ open: pickerOpen }" />
            </button>

            <div v-if="pickerOpen" class="picker-panel">
              <div class="picker-search">
                <font-awesome-icon icon="magnifying-glass" />
                <input ref="searchRef" v-model="pickerSearch" placeholder="Cari nama sales..." />
              </div>
              <div class="picker-list">
                <div v-if="!pickerGroups.length" class="picker-empty">Sales tidak ditemukan</div>
                <div v-for="g in pickerGroups" :key="g.key" class="picker-group">
                  <div class="picker-group-head">
                    <span v-if="g.role" class="role-badge">{{ g.role }}</span>
                    <span class="group-name">{{ g.name }}</span>
                    <span class="group-count">{{ g.items.length }}</span>
                  </div>
                  <button
                    v-for="s in g.items" :key="s.id" type="button"
                    class="picker-item" :class="{ active: s.id === store.salesId }"
                    @click="pickSales(s)"
                  >
                    <span class="avatar">{{ (s.name || '?').charAt(0) }}</span>
                    <span class="item-text">
                      <span class="item-name">{{ s.name }}</span>
                      <span v-if="s.role" class="item-role">{{ s.role }}</span>
                    </span>
                    <font-awesome-icon v-if="s.id === store.salesId" icon="check" class="item-check" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <button class="btn-icon" title="Minggu sebelumnya" @click="shiftWeek(-1)"><font-awesome-icon icon="chevron-left" /></button>
          <input v-model="store.from" type="date" class="form-select-sm" @change="reload" />
          <span class="td-muted">s/d</span>
          <input v-model="store.to" type="date" class="form-select-sm" @change="reload" />
          <button class="btn-icon" title="Minggu berikutnya" @click="shiftWeek(1)"><font-awesome-icon icon="chevron-right" /></button>
          <select v-model="store.status" class="form-select-sm" @change="reload">
            <option value="">Semua status</option>
            <option value="planned">New</option>
            <option value="in_progress">Checked-in</option>
            <option value="completed">Done</option>
            <option value="cancelled">Cancelled</option>
            <option value="skipped">Skipped</option>
          </select>
        </div>
        <span class="td-muted">{{ store.visits.length }} visit</span>
      </div>

      <!-- Baris 2: ringkasan + cari -->
      <div class="sub-bar">
        <div class="sum-chips">
          <button type="button" class="sum-chip" :class="{ on: !store.status && !onlyOverdue }"
                  @click="store.status = ''; onlyOverdue = false; reload()">Semua <b>{{ summary.total }}</b></button>
          <button type="button" class="sum-chip st-planned" :class="{ on: store.status === 'planned' && !onlyOverdue }"
                  @click="store.status = 'planned'; onlyOverdue = false; reload()">New <b>{{ summary.planned }}</b></button>
          <button type="button" class="sum-chip st-overdue" :class="{ on: onlyOverdue }"
                  @click="onlyOverdue = !onlyOverdue">Terlewat <b>{{ summary.overdue }}</b></button>
          <button type="button" class="sum-chip st-done" :class="{ on: store.status === 'completed' }"
                  @click="store.status = 'completed'; onlyOverdue = false; reload()">Done <b>{{ summary.done }}</b></button>
          <button type="button" class="sum-chip st-skip" :class="{ on: store.status === 'skipped' }"
                  @click="store.status = 'skipped'; onlyOverdue = false; reload()">Skipped <b>{{ summary.skipped }}</b></button>
          <button type="button" class="btn-link this-week" @click="thisWeek">Minggu ini</button>
        </div>
        <div class="search-box">
          <font-awesome-icon icon="magnifying-glass" />
          <input v-model="search" placeholder="Cari customer / judul / kota..." />
          <button v-if="search" type="button" class="clear-btn" @click="search = ''"><font-awesome-icon icon="xmark" /></button>
        </div>
      </div>
    </div>

    <!-- ── DAFTAR PER TANGGAL ── -->
    <div class="list-card flex-grow-1 overflow-auto mb-3">
      <div v-if="store.loading" class="td-center"><div class="spinner-custom"></div></div>
      <div v-else-if="!store.sales.length" class="td-center">Tidak ada sales bawahan yang bisa direncanakan.</div>
      <div v-else-if="!store.visits.length" class="td-center">
        <font-awesome-icon icon="inbox" size="2x" /><div class="mt-2">Belum ada visit di periode ini.</div>
      </div>
      <div v-else-if="!filtered.length" class="td-center">
        <font-awesome-icon icon="magnifying-glass" size="2x" /><div class="mt-2">Tidak ada visit yang cocok dengan pencarian / filter.</div>
      </div>

      <template v-else>
        <div v-for="[day, items] in groups" :key="day" class="day-group">
          <div class="day-title">{{ dayLabel(day) }} <span class="td-muted">· {{ items.length }} visit</span></div>
          <div v-for="v in items" :key="v.id" class="visit-row" :class="{ overdue: v.is_overdue }">
            <div class="time">{{ store.fmtTime(v.start_at) }}<span v-if="v.end_at" class="td-muted"> – {{ store.fmtTime(v.end_at) }}</span></div>
            <div class="info">
              <div class="v-title">{{ v.customer?.name }} <span v-if="v.customer?.is_lead" class="lead-chip">Lead</span></div>
              <div class="td-muted">{{ v.title || '-' }}<span v-if="v.city"> · {{ v.city }}</span><span v-if="v.agenda_count"> · {{ v.agenda_count }} agenda</span></div>
              <div v-if="v.is_overdue" class="overdue-text">Terlewat, belum dikunjungi</div>
              <!-- Info skip visit: alasan, catatan, waktu, jadwal ulang, foto toko -->
              <div v-if="v.status === 'skipped' && v.skip" class="skip-box">
                <div>
                  <font-awesome-icon icon="circle-info" /> <b>Di-skip · {{ v.skip.reason_label }}</b>
                  <span v-if="v.skip.skipped_at" class="td-muted"> · {{ fmtDateTime(v.skip.skipped_at) }}</span>
                </div>
                <div v-if="v.skip.note" class="skip-note">"{{ v.skip.note }}"</div>
                <div v-if="v.skip.rescheduled_to_id" class="td-muted">
                  Dijadwal ulang<span v-if="rescheduledVisit(v)"> ke {{ fmtDateTime(rescheduledVisit(v).planned_at || rescheduledVisit(v).start_at) }}</span>
                </div>
                <div v-if="v.skip.photos?.length" class="skip-photos">
                  <a v-for="(u, i) in v.skip.photos" :key="i" :href="u" target="_blank" rel="noopener" title="Buka foto">
                    <img :src="u" alt="Foto toko" loading="lazy" />
                  </a>
                </div>
              </div>
            </div>
            <span class="status-chip" :class="statusClass(v.status)">{{ v.status_label }}</span>
            <span v-if="v.status === 'planned'" class="row-actions">
              <button class="btn-link" :disabled="editing" @click="openEdit(v)"><font-awesome-icon icon="pen-to-square" /> Ubah</button>
              <button class="btn-link danger" @click="openCancel(v)">Batalkan</button>
            </span>
            <span v-else></span>
          </div>
        </div>

        <!-- ── PAGINATION ── -->
        <div class="pager">
          <span class="td-muted">Menampilkan {{ rangeText }}</span>
          <div class="pager-right">
            <select v-model.number="perPage" class="form-select-sm per-page">
              <option :value="10">10 / halaman</option>
              <option :value="20">20 / halaman</option>
              <option :value="50">50 / halaman</option>
            </select>
            <button class="pg-btn" :disabled="page === 1" @click="goPage(page - 1)"><font-awesome-icon icon="chevron-left" /></button>
            <button v-for="(p, i) in pageList" :key="i" class="pg-btn" :class="{ active: p === page, dots: p === '…' }"
                    :disabled="p === '…'" @click="goPage(p)">{{ p }}</button>
            <button class="pg-btn" :disabled="page === totalPages" @click="goPage(page + 1)"><font-awesome-icon icon="chevron-right" /></button>
          </div>
        </div>
      </template>
    </div>

    <!-- ── MODAL BUAT PLAN ── -->
    <AppModal :show="showForm" :title="`${editId ? 'Ubah' : 'Buat'} Visit Plan · ${selectedSales?.name ?? ''}${selectedSales?.manager ? ' (' + (selectedSales.team_label || selectedSales.label) + ')' : ''}`" icon="calendar" size="lg" @close="showForm = false; editId = null">
      <div class="form-grid">
        <div class="full">
          <label class="form-label">Customer <span class="req">*</span></label>
          <div v-if="form.partner" class="chosen">
            <span class="sales-chip current">{{ form.partner.name }}</span>
            <span class="td-muted">{{ form.partner.customer_code }} · {{ form.partner.city }}</span>
            <button v-if="!editId" class="btn-link" @click="form.partner = null; options = null">Ganti</button>
            <span v-else class="td-muted">(customer tidak bisa diganti, batalkan lalu buat baru)</span>
          </div>
          <template v-else>
            <input v-model="custSearch" class="form-input" placeholder="Cari customer milik sales ini..." @input="loadCustomers" />
            <div class="drop-scroll">
              <div v-if="!custOpts.length" class="td-muted" style="padding:8px">Tidak ada customer. Pastikan customer sudah di-assign ke sales.</div>
              <button v-for="c in custOpts" :key="c.id" class="drop-item" @click="chooseCustomer(c)">
                {{ c.name }} <span class="td-muted">· {{ c.customer_code || '-' }} · {{ c.city || '' }}</span>
              </button>
            </div>
          </template>
        </div>

        <div><label class="form-label">Tanggal <span class="req">*</span></label><input v-model="form.date" type="date" class="form-input" /></div>
        <div class="two">
          <div><label class="form-label">Mulai <span class="req">*</span></label><input v-model="form.start" type="time" class="form-input" /></div>
          <div><label class="form-label">Selesai</label><input v-model="form.end" type="time" class="form-input" /></div>
        </div>

        <div>
          <label class="form-label">Jenis kunjungan</label>
          <select v-model="form.visit_type" class="form-input">
            <option v-for="t in (options?.types ?? [{ key: 'meeting', label: 'Meeting' }])" :key="t.key" :value="t.key">{{ t.label }}</option>
          </select>
        </div>
        <div>
          <label class="form-label">Alamat kunjungan</label>
          <select v-model="form.branch_id" class="form-input" :disabled="!options">
            <option v-for="a in (options?.addresses ?? [])" :key="a.id ?? 'main'" :value="a.id">{{ a.name }} — {{ a.address }}</option>
          </select>
        </div>
        <div class="full">
          <div class="contact-head">
            <label class="form-label mb-0">Kontak</label>
            <button v-if="options && !newContact.open" type="button" class="btn-link" @click="openNewContact">
              <font-awesome-icon icon="plus" /> Kontak baru
            </button>
          </div>
          <select v-model="form.contact_id" class="form-input" :disabled="!options">
            <option :value="null">— tanpa kontak —</option>
            <option v-for="c in (options?.contacts ?? [])" :key="c.id" :value="c.id">{{ contactLabel(c) }}</option>
          </select>

          <!-- Info kontak terpilih: telepon & email -->
          <div v-if="selectedContact" class="contact-info">
            <span><font-awesome-icon icon="user" /> {{ selectedContact.name }}<template v-if="selectedContact.function"> · {{ selectedContact.function }}</template></span>
            <a v-if="selectedContact.phone" :href="`tel:${selectedContact.phone}`"><font-awesome-icon icon="phone" /> {{ selectedContact.phone }}</a>
            <span v-if="selectedContact.office_phone"><font-awesome-icon icon="phone" /> {{ selectedContact.office_phone }} (kantor)</span>
            <span v-if="selectedContact.email"><font-awesome-icon icon="envelope" /> {{ selectedContact.email }}</span>
            <span v-if="!selectedContact.phone && !selectedContact.office_phone" class="td-muted">Belum ada nomor telepon</span>
          </div>

          <!-- Form kontak baru (dibuat di Odoo, langsung terpilih) -->
          <div v-if="newContact.open" class="new-contact">
            <div class="new-contact-title">Kontak baru · {{ form.partner?.name }}</div>
            <div class="nc-grid">
              <div>
                <label class="form-label">Nama <span class="req">*</span></label>
                <input v-model="newContact.name" class="form-input" placeholder="mis. Ibu Mareola" maxlength="128" />
              </div>
              <div>
                <label class="form-label">Jabatan</label>
                <input v-model="newContact.function" class="form-input" placeholder="mis. Owner / Purchasing" maxlength="128" />
              </div>
              <div>
                <label class="form-label">No. HP / Telepon</label>
                <input v-model="newContact.phone" class="form-input" placeholder="08xxxxxxxxxx" inputmode="tel" maxlength="32" />
              </div>
              <div>
                <label class="form-label">Email</label>
                <input v-model="newContact.email" class="form-input" placeholder="opsional" type="email" maxlength="128" />
              </div>
            </div>
            <div class="nc-actions">
              <button type="button" class="btn-toolbar btn-outline-purple" :disabled="newContact.saving" @click="newContact.open = false">Batal</button>
              <button type="button" class="btn-toolbar btn-purple" :disabled="newContact.saving" @click="saveNewContact">
                <font-awesome-icon :icon="newContact.saving ? 'spinner' : 'floppy-disk'" :spin="newContact.saving" />
                {{ newContact.saving ? 'Menyimpan ke Odoo...' : 'Simpan kontak' }}
              </button>
            </div>
          </div>
        </div>

        <div class="full">
          <div class="agenda-head">
            <label class="form-label">Agenda</label>
            <button class="btn-link" :disabled="form.agendas?.length >= 10" @click="addAgenda">+ Tambah agenda</button>
          </div>
          <div v-for="(a, i) in form.agendas" :key="i" class="agenda-row">
            <select v-model="a.ref_type" class="form-input" @change="onRefTypeChange(a)">
              <option v-for="t in (options?.ref_types ?? [{ key: 'new_visit', label: 'New Visit' }])" :key="t.key" :value="t.key">{{ t.label }}</option>
            </select>
            <template v-if="a.ref_type !== 'new_visit'">
              <!-- Nomor dokumen customer (Inquiry / Quotation / SO / Delivery / Invoice / Stock Count) -->
              <select v-if="docsFor(a.ref_type).items.length && !a.manual" class="form-input" :value="a.ref_number" @change="pickDoc(a, $event.target.value)">
                <option value="">— pilih nomor ({{ docsFor(a.ref_type).items.length }}) —</option>
                <option v-if="a.ref_number && !docsFor(a.ref_type).items.some(d => d.number === a.ref_number)" :value="a.ref_number">{{ a.ref_number }}</option>
                <option v-for="d in docsFor(a.ref_type).items" :key="d.id" :value="d.number">{{ docLabel(d) }}</option>
                <option value="__manual">✎ Ketik manual…</option>
              </select>
              <input v-else v-model="a.ref_number" class="form-input"
                     :placeholder="docsFor(a.ref_type).loading ? 'Memuat nomor...' : (docsFor(a.ref_type).items.length ? 'Ketik nomor' : 'Belum ada dokumen, ketik manual')"
                     @input="a.ref_id = undefined" />
            </template>
            <input v-model="a.description" class="form-input" :maxlength="options?.description_max ?? 300" placeholder="Tujuan / catatan untuk sales" />
            <button v-if="form.agendas.length > 1" class="btn-link danger" @click="removeAgenda(i)">Hapus</button>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showForm = false; editId = null">Batal</button>
        <button class="btn-toolbar btn-purple" :disabled="store.saving" @click="save">
          <font-awesome-icon v-if="store.saving" icon="spinner" spin /><font-awesome-icon v-else icon="floppy-disk" /> Simpan
        </button>
      </template>
    </AppModal>

    <!-- ── MODAL BATAL ── -->
    <AppModal :show="showCancel" title="Batalkan Visit Plan" icon="ban" size="sm" @close="showCancel = false">
      <p class="td-muted">{{ cancelTarget?.customer?.name }} · {{ store.fmtDateTime(cancelTarget?.planned_at) }}</p>
      <label class="form-label">Alasan <span class="req">*</span></label>
      <textarea v-model="cancelRemark" rows="3" maxlength="300" class="form-input"></textarea>
      <label class="form-label mt-2">Jadwalkan ulang (opsional)</label>
      <input v-model="rescheduleDate" type="date" class="form-input" />
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showCancel = false">Tutup</button>
        <button class="btn-toolbar btn-danger" :disabled="store.saving" @click="doCancel"><font-awesome-icon icon="ban" /> Batalkan</button>
      </template>
    </AppModal>
  </div>
</template>

<style scoped>
.visit-planning { --text-muted: #64748b; }
.breadcrumb-card, .controls-card, .list-card { background: var(--bg-card); border-radius: 10px; box-shadow: 0 1px 3px var(--shadow-color); }
.breadcrumb-card { padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.breadcrumb-left { display: flex; flex-direction: column; gap: 6px; }
.breadcrumb-title { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-primary); }
.breadcrumb-title svg { color: #6366f1; }
.breadcrumb-path { display: flex; align-items: center; gap: 8px; }
.breadcrumb-item { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-muted); }
.breadcrumb-item.active { color: #6366f1; font-weight: 700; }
.breadcrumb-separator { font-size: 0.7rem; color: var(--text-muted); opacity: 0.6; }
.controls-card { padding: 12px 16px; margin-bottom: 12px; }
.controls-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.controls-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.form-select-sm { padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.team-select { position: relative; display: inline-flex; align-items: center; }
.team-select .team-icon { position: absolute; left: 10px; color: #6366f1; font-size: 0.8rem; pointer-events: none; }
.team-select select { padding-left: 30px; min-width: 210px; max-width: 300px; font-weight: 600; color: #4f46e5; background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.3); }

.picker { position: relative; }
.picker-btn { display: flex; align-items: center; gap: 10px; min-width: 250px; max-width: 320px; padding: 5px 12px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); cursor: pointer; text-align: left; }
.picker-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.picker-icon { color: #6366f1; }
.picker-text { display: flex; flex-direction: column; flex: 1; min-width: 0; line-height: 1.2; }
.picker-name { font-size: 0.85rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.picker-sub { font-size: 0.7rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.picker-caret { font-size: 0.75rem; color: var(--text-muted); transition: transform 0.15s; }
.picker-caret.open { transform: rotate(180deg); }
.picker-panel { position: absolute; z-index: 50; top: calc(100% + 6px); left: 0; width: 340px; background: var(--bg-card); border: 1px solid var(--border-main); border-radius: 10px; box-shadow: 0 10px 30px rgba(15,23,42,0.15); overflow: hidden; }
.picker-search { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border-main); color: var(--text-muted); }
.picker-search input { flex: 1; border: none; outline: none; background: transparent; color: var(--text-primary); font-size: 0.84rem; }
.picker-list { max-height: 360px; overflow-y: auto; padding: 4px 0; }
.picker-empty { padding: 16px; text-align: center; color: var(--text-muted); font-size: 0.82rem; }
.picker-group + .picker-group { border-top: 1px solid var(--border-main); }
.picker-group-head { position: sticky; top: 0; display: flex; align-items: center; gap: 6px; padding: 8px 12px 4px; background: var(--bg-card); font-size: 0.75rem; }
.role-badge { padding: 1px 8px; border-radius: 99px; background: rgba(99,102,241,0.12); color: #4f46e5; font-weight: 700; font-size: 0.68rem; white-space: nowrap; }
.group-name { font-weight: 700; color: var(--text-primary); flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.group-count { color: var(--text-muted); font-size: 0.7rem; }
.picker-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 12px 7px 18px; border: none; background: none; color: var(--text-primary); cursor: pointer; text-align: left; }
.picker-item:hover { background: var(--bg-nav-hover); }
.picker-item.active { background: rgba(99,102,241,0.08); }
.avatar { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 50%; background: rgba(99,102,241,0.15); color: #4f46e5; font-weight: 700; font-size: 0.75rem; flex-shrink: 0; }
.item-text { display: flex; flex-direction: column; flex: 1; min-width: 0; line-height: 1.2; }
.item-name { font-size: 0.83rem; font-weight: 600; }
.item-role { font-size: 0.68rem; color: var(--text-muted); }
.item-check { color: #6366f1; font-size: 0.8rem; }
.btn-icon { padding: 6px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); cursor: pointer; }
.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: none; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-purple { background: #6366f1; color: #fff; }
.btn-danger { background: #ef4444; color: #fff; }
.btn-outline-purple { background: transparent; color: #6366f1; border: 1px solid #6366f1; }
.btn-link { padding: 0; border: none; background: none; color: #6366f1; font-size: 0.8rem; font-weight: 600; cursor: pointer; text-decoration: underline; white-space: nowrap; }
.btn-link.danger { color: #ef4444; }
.row-actions { display: inline-flex; gap: 14px; align-items: center; }

.contact-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.contact-info { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 6px; padding: 7px 10px; border-radius: 8px; background: rgba(99,102,241,0.06); font-size: 0.78rem; color: var(--text-primary); }
.contact-info a { color: #4f46e5; text-decoration: none; font-weight: 600; }
.contact-info svg { margin-right: 4px; color: #6366f1; }
.new-contact { margin-top: 10px; padding: 12px; border: 1px dashed #6366f1; border-radius: 10px; background: rgba(99,102,241,0.04); }
.new-contact-title { font-size: 0.8rem; font-weight: 700; color: #4f46e5; margin-bottom: 8px; }
.nc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; }
.nc-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.req { color: #ef4444; }
@media (max-width: 600px) { .nc-grid { grid-template-columns: 1fr; } }

.sub-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--border-main); }
.sum-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.sum-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 99px; border: 1px solid var(--border-main); background: var(--bg-input); color: var(--text-secondary, #475569); font-size: 0.76rem; font-weight: 600; cursor: pointer; }
.sum-chip b { font-weight: 800; }
.sum-chip.on { border-color: #6366f1; background: rgba(99,102,241,0.1); color: #4f46e5; }
.sum-chip.st-overdue b { color: #e11d48; }
.sum-chip.st-done b { color: #16a34a; }
.sum-chip.st-planned b { color: #4f46e5; }
.this-week { margin-left: 4px; font-size: 0.78rem; }
.search-box { display: flex; align-items: center; gap: 8px; min-width: 240px; padding: 5px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-muted); }
.search-box input { flex: 1; border: none; outline: none; background: transparent; color: var(--text-primary); font-size: 0.82rem; }
.clear-btn { border: none; background: none; color: var(--text-muted); cursor: pointer; padding: 0 2px; }

.pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 4px 4px; margin-top: 6px; border-top: 1px solid var(--border-main); font-size: 0.8rem; }
.pager-right { display: flex; align-items: center; gap: 4px; }
.per-page { margin-right: 6px; }
.pg-btn { min-width: 30px; height: 30px; padding: 0 8px; border: 1px solid var(--border-main); border-radius: 6px; background: var(--bg-card); color: var(--text-primary); font-size: 0.8rem; cursor: pointer; }
.pg-btn:hover:not(:disabled) { border-color: #6366f1; color: #4f46e5; }
.pg-btn.active { background: #6366f1; border-color: #6366f1; color: #fff; font-weight: 700; }
.pg-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.pg-btn.dots { border: none; background: none; opacity: 1; }
.btn-link:disabled { opacity: 0.4; }
.list-card { padding: 8px 16px; }
.day-group + .day-group { margin-top: 10px; }
.day-title { padding: 10px 0 6px; font-weight: 800; font-size: 0.85rem; color: var(--text-primary); border-bottom: 1px solid var(--border-main); }
.visit-row { display: grid; grid-template-columns: 120px 1fr auto auto; gap: 14px; align-items: center; padding: 12px 6px; border-bottom: 1px solid var(--border-main); }
.visit-row:hover { background: var(--bg-nav-hover); }
.visit-row.overdue { background: rgba(239,68,68,0.04); }
.time { font-weight: 700; color: var(--text-primary); font-size: 0.86rem; }
.v-title { font-weight: 700; color: var(--text-primary); }
.lead-chip { margin-left: 6px; padding: 1px 8px; border-radius: 99px; font-size: 0.68rem; background: rgba(245,158,11,0.15); color: #b45309; }
.overdue-text { font-size: 0.75rem; color: #ef4444; font-weight: 600; margin-top: 2px; }
.status-chip { padding: 2px 10px; border-radius: 99px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
.st-planned { background: rgba(99,102,241,0.12); color: #4f46e5; }
.st-progress { background: rgba(245,158,11,0.15); color: #b45309; }
.st-done { background: rgba(22,163,74,0.15); color: #15803d; }
.st-cancel { background: rgba(100,116,139,0.15); color: #475569; }
.st-skip { background: rgba(234,88,12,0.13); color: #c2410c; }
.sum-chip.st-skip b { color: #ea580c; }
.skip-box { margin-top: 6px; padding: 6px 10px; border-left: 3px solid #ea580c; background: rgba(234,88,12,0.06); border-radius: 6px; font-size: 12.5px; }
.skip-note { font-style: italic; margin-top: 2px; }
.skip-photos { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
.skip-photos img { width: 56px; height: 56px; object-fit: cover; border-radius: 6px; border: 1px solid rgba(0,0,0,0.1); }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
.form-grid .full { grid-column: 1 / -1; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.form-label { display: block; margin-bottom: 6px; font-size: 0.82rem; font-weight: 600; color: var(--text-primary); }
.req { color: #ef4444; }
.form-input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.85rem; outline: none; }
.chosen { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sales-chip { display: inline-block; padding: 3px 10px; border-radius: 6px; font-size: 0.8rem; font-weight: 600; }
.sales-chip.current { background: rgba(99,102,241,0.08); color: #4f46e5; border: 1px solid rgba(99,102,241,0.25); }
.drop-scroll { max-height: 200px; overflow-y: auto; margin-top: 6px; border: 1px solid var(--border-main); border-radius: 8px; }
.drop-item { width: 100%; text-align: left; padding: 7px 10px; border: none; background: none; color: var(--text-primary); font-size: 0.83rem; cursor: pointer; }
.drop-item:hover { background: var(--bg-nav-hover); }
.agenda-head { display: flex; justify-content: space-between; align-items: center; }
.agenda-row { display: grid; grid-template-columns: 160px 1fr 1.4fr auto; gap: 8px; align-items: center; margin-bottom: 8px; }
.td-center { text-align: center; padding: 40px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
.spinner-custom { width: 32px; height: 32px; margin: auto; border: 3px solid var(--border-main); border-top-color: #6366f1; border-radius: 50%; animation: spin 0.7s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 900px) { .form-grid, .agenda-row, .visit-row { grid-template-columns: 1fr; } }
</style>