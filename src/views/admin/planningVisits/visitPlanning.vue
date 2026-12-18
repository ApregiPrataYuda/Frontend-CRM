<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useToast } from 'vue-toastification'
import AppModal from '@/components/AppModal.vue'
import { useVisitPlanningStore } from '@/stores/visitPlanningStore'
import api from '@/services/api'
import * as XLSX from 'xlsx'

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
// ════════════════════════════════════════════
// ── UPLOAD VISIT PLAN DARI EXCEL (bulk) ──
// File dibaca di browser (SheetJS), lalu dikirim ke POST /mobile/visits/import:
//   1) dry_run = true  -> cek tiap baris (preview)
//   2) dry_run = false -> simpan baris yang valid (baris error dilewati)
// Aturan sama dengan Buat Visit Plan satu per satu (customer harus dipegang sales, dll).
// ════════════════════════════════════════════
const VISIT_TYPES = ['Meeting', 'Presentation', 'Collection', 'Survey', 'Merchandising', 'Other']
const AGENDA_TYPES = ['New Visit', 'Inquiry', 'Quotation', 'Sales Order', 'Delivery', 'Invoice', 'Stock Count']
const TEMPLATE_AGENDAS = 3 // kolom agenda di template; boleh ditambah sendiri sampai 10 (Tipe Agenda 4, No. Referensi 4, ...)
const agendaHeaders = n => [`Tipe Agenda ${n}`, `No. Referensi ${n}`, `Catatan Agenda ${n}`]


const imp = ref({ open: false, step: 'pick', fileName: '', rows: [], result: null, loading: false, onlyErrors: false })
const impFile = ref(null)

function openImport() {
  if (!store.salesId) return toast.error('Pilih sales dulu')
  imp.value = { open: true, step: 'pick', fileName: '', rows: [], result: null, loading: false, onlyErrors: false }
}
function closeImport() {
  if (imp.value.loading) return
  imp.value.open = false
}

// ── TEMPLATE EXCEL (ExcelJS, dimuat saat tombol diklik) ──
// Header: merah = WAJIB, biru = opsional; baris 2 = keterangan (dilewati saat upload).
// Dropdown: Customer (milik sales terpilih, "NAMA [KODE]"), Tipe Visit, Tipe Agenda, Sales.
const TPL_ROWS = 500
const tplColumns = () => [
  { h: 'Customer *', req: true, w: 42, note: 'WAJIB · pilih dari daftar (atau ketik nama persis)' },
  { h: 'Tanggal *', req: true, w: 14, note: 'WAJIB · YYYY-MM-DD, tanggal ke depan', date: true },
  { h: 'Jam Mulai', w: 11, note: 'Opsional · HH:MM, kosong = 09:00', time: true },
  { h: 'Jam Selesai', w: 11, note: 'Opsional · HH:MM', time: true },
  { h: 'Tipe Visit', w: 15, note: 'Opsional · pilih, kosong = Meeting', list: 'visit' },
  { h: 'Alamat', w: 24, note: 'Opsional · kosong = otomatis Main address customer' },
  { h: 'Kontak', w: 20, note: 'Opsional · nama kontak customer' },
  ...Array.from({ length: TEMPLATE_AGENDAS }, (_, i) => [
    { h: `Tipe Agenda ${i + 1}`, w: 14, note: i ? 'Opsional · pilih' : 'Opsional · pilih, kosong = New Visit', list: 'agenda' },
    { h: `No. Referensi ${i + 1}`, w: 21, note: 'Wajib bila Tipe Agenda bukan New Visit' },
    { h: `Catatan Agenda ${i + 1}`, w: 30, note: 'Opsional · maks 300 karakter' },
  ]).flat(),
  { h: 'Sales', w: 22, note: `Opsional · kosong = ${selectedSales.value?.name || 'sales terpilih'}`, list: 'sales' },
]
const colLetter = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }

const tplLoading = ref(false)
async function downloadTemplate() {
  tplLoading.value = true
  try {
    const [{ default: ExcelJS }, res] = await Promise.all([
      import('exceljs'),
      api.get('/mobile/visits/import/template-data', { params: { sales_id: store.salesId } }),
    ])
    const d = res.data?.data ?? {}
    const lists = {
      customer: d.customers ?? [],
      visit: d.visit_types?.length ? d.visit_types : VISIT_TYPES,
      agenda: d.ref_types?.length ? d.ref_types : AGENDA_TYPES,
      sales: store.sales.map(x => x.name),
    }
    const cols = tplColumns()
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Visit Plan', { views: [{ state: 'frozen', ySplit: 2 }] })

    // Sheet daftar pilihan (disembunyikan) -- sumber dropdown
    const ref = wb.addWorksheet('Daftar')
    const listCol = { customer: 'A', visit: 'B', agenda: 'C', sales: 'D' }
    ;[['Customer', lists.customer], ['Tipe Visit', lists.visit], ['Tipe Agenda', lists.agenda], ['Sales', lists.sales]].forEach(([h, arr], i) => {
      ref.getCell(1, i + 1).value = h
      arr.forEach((v, j) => { ref.getCell(j + 2, i + 1).value = v })
    })
    const rangeOf = k => `Daftar!$${listCol[k]}$2:$${listCol[k]}$${Math.max(2, lists[k].length + 1)}`

    // Hari ini sebagai tanggal Excel (UTC tengah malam -> serial bulat)
    const t0 = new Date()
    const today = new Date(Date.UTC(t0.getFullYear(), t0.getMonth(), t0.getDate()))
    ws.columns = cols.map(c => ({ width: c.w }))
    cols.forEach((c, i) => {
      const h = ws.getCell(1, i + 1)
      h.value = c.h
      h.font = { bold: true, color: { argb: c.req ? 'FFB91C1C' : 'FF3730A3' } }
      h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.req ? 'FFFEE2E2' : 'FFE0E7FF' } }
      h.alignment = { vertical: 'middle' }
      const n = ws.getCell(2, i + 1)
      n.value = c.note
      n.font = { italic: true, size: 9, color: { argb: c.req ? 'FFB91C1C' : 'FF64748B' } }
      n.alignment = { wrapText: true, vertical: 'top' }

      const L = colLetter(i + 1)
      const range = `${L}3:${L}${TPL_ROWS + 2}`
      if (c.date) ws.getColumn(i + 1).numFmt = 'yyyy-mm-dd'
      if (c.time) ws.getColumn(i + 1).numFmt = 'hh:mm'
      ws.getCell(1, i + 1).numFmt = '@'
      ws.getCell(2, i + 1).numFmt = '@'
      const key = c.list || (i === 0 ? 'customer' : null)
      if (key && lists[key].length) {
        ws.dataValidations.add(range, {
          type: 'list', allowBlank: true, formulae: [rangeOf(key)],
          // Customer boleh diketik manual (nama persis) -> hanya peringatan
          showErrorMessage: true, errorStyle: key === 'customer' ? 'warning' : 'stop',
          errorTitle: c.h.replace(' *', ''), error: key === 'customer' ? 'Customer tidak ada di daftar sales ini. Lanjutkan?' : 'Pilih dari daftar.',
        })
      }
      if (c.date) {
        ws.dataValidations.add(range, {
          type: 'date', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [today],
          showErrorMessage: true, errorTitle: 'Tanggal', error: 'Isi tanggal ke depan (YYYY-MM-DD).',
        })
      }
    })
    ws.getRow(2).height = 30
    ref.state = 'hidden'

    // Petunjuk
    const help = wb.addWorksheet('Petunjuk')
    help.getColumn(1).width = 110
    ;[
      'PETUNJUK UPLOAD VISIT PLAN',
      '',
      'Satu baris = satu Visit Plan. Isi mulai baris 3 (baris 2 = keterangan, biarkan saja).',
      'Judul MERAH = WAJIB diisi. Judul BIRU = opsional.',
      '',
      `Customer *   : pilih dari dropdown (customer milik ${selectedSales.value?.name || 'sales terpilih'}). Bisa juga ketik nama persis.`,
      'Tanggal *    : YYYY-MM-DD, harus tanggal ke depan.',
      'Jam Mulai    : HH:MM, kosong = 09:00.   Jam Selesai: boleh kosong.',
      'Tipe Visit   : pilih dari dropdown (sama dengan pilihan di web), kosong = Meeting.',
      'Alamat       : kosong = otomatis Main address customer. Isi nama cabang hanya bila kunjungan ke cabang.',
      'Kontak       : kosong = tanpa kontak. Diisi = nama kontak customer (tidak ketemu = disimpan tanpa kontak).',
      'Agenda       : boleh lebih dari satu (Tipe Agenda 1, 2, 3). Agenda yang kosong dilewati.',
      '               Tipe Agenda kosong = New Visit. Selain New Visit, No. Referensi WAJIB dan harus ada di dokumen customer.',
      'Sales        : kosong = sales yang dipilih di halaman. Isi hanya bila satu file untuk beberapa sales',
      '               (dropdown Customer hanya berisi customer sales yang dipilih saat download).',
      '',
      'Visit ke customer yang sama di tanggal yang sama tidak bisa dobel. Maksimal 500 baris per file.',
      '',
      'CONTOH',
      'Customer: PT ANGGREK [CUST-JKP-000022] · Tanggal: 2026-12-19 · Jam Mulai: 09:00 · Tipe Visit: Meeting',
      'Tipe Agenda 1: Inquiry · No. Referensi 1: MGP/IQ/2026/00120 · Catatan Agenda 1: Follow up inquiry',
    ].forEach((t, i) => {
      const c = help.getCell(i + 1, 1)
      c.value = t
      if (i === 0 || t === 'CONTOH') c.font = { bold: true }
    })

    const buf = await wb.xlsx.writeBuffer()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    a.download = `template-visit-plan-${(selectedSales.value?.name || 'sales').replace(/\s+/g, '-').toLowerCase()}.xlsx`
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (e) {
    console.error('[VisitPlanning] template', e)
    toast.error(apiErr(e, 'Gagal membuat template'))
  } finally {
    tplLoading.value = false
  }
}

// Kolom dikenali dari judulnya (urutan bebas)
const headerKey = h => {
  const s = String(h || '').toLowerCase().trim()
  if (!s) return null
  // Kolom agenda berulang: "Tipe Agenda 2", "No. Referensi 2", "Catatan Agenda 2" -> ag:2:field
  const m = s.match(/(\d+)\s*$/)
  const n = m ? Number(m[1]) : 1
  if (s.includes('tipe agenda') || s.includes('jenis agenda')) return `ag:${n}:ref_type`
  if (s.includes('referensi') || s.includes('no. ref') || s.includes('no ref') || s.includes('nomor dokumen')) return `ag:${n}:ref_number`
  if (s.includes('catatan agenda') || (m && s.includes('agenda'))) return `ag:${n}:description`
  if (s.includes('alamat') || s.includes('cabang')) return 'address'
  if (s.includes('kontak') || s.includes('contact')) return 'contact'
  if (s.startsWith('sales')) return 'sales'
  if (s.includes('kode')) return 'customer_code'
  if (s.includes('customer') || s.includes('toko')) return 'customer'
  if (s.startsWith('tanggal') || s.startsWith('tgl') || s.startsWith('date')) return 'date'
  if (s.includes('mulai') || s.startsWith('start')) return 'start'
  if (s.includes('selesai') || s.startsWith('end')) return 'end'
  if (s.includes('tipe') || s.includes('type') || s.includes('jenis')) return 'visit_type'
  if (s.includes('agenda') || s.includes('deskripsi') || s.includes('catatan') || s.includes('keterangan')) return 'description'
  return null
}
const pad2 = n => String(n).padStart(2, '0')
// Sel Excel: angka (serial tanggal/jam) atau teks
function cellDate(v) {
  if (typeof v === 'number') {
    // serial Excel: jumlah hari sejak 30-12-1899
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000)
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
  }
  return String(v ?? '').trim()
}
function cellTime(v) {
  if (typeof v === 'number') {
    const frac = v - Math.floor(v)
    const mins = Math.round(frac * 24 * 60)
    return `${pad2(Math.floor(mins / 60) % 24)}:${pad2(mins % 60)}`
  }
  return String(v ?? '').trim()
}

async function onImportFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
    const sheetName = wb.SheetNames.find(n => n.toLowerCase().includes('visit')) || wb.SheetNames[0]
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' })
    if (!aoa.length) return toast.error('File kosong.')
    const keys = aoa[0].map(headerKey)
    if (!keys.includes('date') || (!keys.includes('customer') && !keys.includes('customer_code'))) {
      return toast.error('Judul kolom tidak dikenali. Pakai template (Download Template).')
    }
    const rows = []
    aoa.slice(1).forEach((line, i) => {
      const filled = line.map(c => String(c ?? '').trim()).filter(Boolean)
      if (!filled.length) return // baris kosong
      if (filled.every(c => /^(wajib|opsional)/i.test(c))) return // baris keterangan template
      const r = { row: i + 2 }
      const ag = {}
      keys.forEach((k, j) => {
        if (!k) return
        const v = line[j]
        if (k.startsWith('ag:')) {
          const [, n, f] = k.split(':')
          ;(ag[n] ||= {})[f] = String(v ?? '').trim()
          return
        }
        r[k] = k === 'date' ? cellDate(v) : (k === 'start' || k === 'end') ? cellTime(v) : String(v ?? '').trim()
      })
      // Agenda berurutan (1, 2, 3 ...), yang kosong semua dilewati
      r.agendas = Object.keys(ag).map(Number).sort((a, b) => a - b).map(n => ag[n])
        .filter(a => a.ref_type || a.ref_number || a.description)
      rows.push(r)
    })
    if (!rows.length) return toast.error('Tidak ada baris data di file.')
    if (rows.length > 500) return toast.error(`Maksimal 500 baris per upload (file berisi ${rows.length}). Pecah jadi beberapa file.`)
    imp.value.fileName = file.name
    imp.value.rows = rows
    await runImport(true)
  } catch (err) {
    console.error('[VisitPlanning] import', err)
    toast.error('File tidak bisa dibaca. Pastikan format .xlsx / .xls / .csv.')
  }
}

async function runImport(dry) {
  imp.value.loading = true
  try {
    const res = await api.post('/mobile/visits/import', { dry_run: dry, default_sales_id: store.salesId, rows: imp.value.rows })
    imp.value.result = res.data?.data
    imp.value.step = dry ? 'preview' : 'done'
    imp.value.onlyErrors = false
    if (!dry) {
      toast.success(res.data?.message || 'Visit Plan tersimpan.')
      reload()
    }
  } catch (e) {
    toast.error(apiErr(e, 'Gagal memproses file'))
  } finally {
    imp.value.loading = false
  }
}

const impRows = computed(() => (imp.value.result?.rows ?? []).filter(r => !imp.value.onlyErrors || !r.ok))

// Baris error -> Excel (kolom Keterangan), diperbaiki lalu di-upload ulang
function downloadErrors() {
  const src = new Map(imp.value.rows.map(r => [r.row, r]))
  const bad = (imp.value.result?.rows ?? []).filter(r => !r.ok)
  if (!bad.length) return
  const maxAg = Math.max(TEMPLATE_AGENDAS, ...bad.map(r => src.get(r.row)?.agendas?.length || 0))
  const head = ['Customer', 'Kode Customer', 'Tanggal', 'Jam Mulai', 'Jam Selesai', 'Tipe Visit', 'Alamat', 'Kontak',
    ...Array.from({ length: maxAg }, (_, i) => agendaHeaders(i + 1)).flat(), 'Sales', 'Keterangan (boleh dibiarkan)']
  const ws = XLSX.utils.aoa_to_sheet([
    head,
    ...bad.map(r => {
      const o = src.get(r.row) || {}
      const ags = o.agendas?.length ? o.agendas : (o.description ? [{ description: o.description }] : [])
      const agCells = Array.from({ length: maxAg }, (_, i) => [ags[i]?.ref_type || '', ags[i]?.ref_number || '', ags[i]?.description || '']).flat()
      return [o.customer || '', o.customer_code || '', o.date || '', o.start || '', o.end || '', o.visit_type || '',
        o.address || '', o.contact || '', ...agCells, o.sales || '', `Baris ${r.row}: ${r.errors.join('; ')}`]
    }),
  ])
  ws['!cols'] = [{ wch: 40 }, { wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 11 }, { wch: 13 }, { wch: 22 }, { wch: 20 },
    ...Array.from({ length: maxAg }, () => [{ wch: 13 }, { wch: 20 }, { wch: 30 }]).flat(), { wch: 22 }, { wch: 70 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Visit Plan')
  XLSX.writeFile(wb, 'visit-plan-error.xlsx')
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
      <div class="head-actions">
        <button class="btn-toolbar btn-outline-purple" :disabled="!store.salesId" @click="openImport">
          <font-awesome-icon icon="file-excel" /> Upload Excel
        </button>
        <button class="btn-toolbar btn-purple" :disabled="!store.salesId" @click="openForm">
          <font-awesome-icon icon="plus" /> Buat Visit Plan
        </button>
      </div>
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
    <!-- ── MODAL UPLOAD EXCEL ── -->
    <AppModal :show="imp.open" title="Upload Visit Plan dari Excel" icon="file-excel" size="xl" :persistent="imp.loading" @close="closeImport">
      <div class="imp-steps">
        <span :class="{ on: imp.step === 'pick' }">1. Pilih file</span>
        <font-awesome-icon icon="chevron-right" />
        <span :class="{ on: imp.step === 'preview' }">2. Cek</span>
        <font-awesome-icon icon="chevron-right" />
        <span :class="{ on: imp.step === 'done' }">3. Tersimpan</span>
      </div>

      <!-- 1. Pilih file -->
      <div v-if="imp.step === 'pick'" class="imp-pick">
        <p class="imp-text">
          Download template untuk <b>{{ selectedSales?.name }}</b>: dropdown Customer berisi customer milik sales ini,
          Tipe Visit & Tipe Agenda sesuai pilihan di web. Judul <b class="req-t">merah = wajib</b>, biru = opsional.
          Alamat kosong = otomatis Main address customer.
        </p>
        <div class="imp-actions">
          <button class="btn-toolbar btn-outline-purple" :disabled="tplLoading" @click="downloadTemplate">
            <font-awesome-icon :icon="tplLoading ? 'spinner' : 'download'" :spin="tplLoading" /> Download Template
          </button>
          <button class="btn-toolbar btn-purple" :disabled="imp.loading" @click="impFile?.click()">
            <font-awesome-icon :icon="imp.loading ? 'spinner' : 'upload'" :spin="imp.loading" /> {{ imp.loading ? 'Memeriksa...' : 'Pilih File Excel' }}
          </button>
          <input ref="impFile" type="file" accept=".xlsx,.xls,.csv" hidden @change="onImportFile" />
        </div>
        <div class="td-muted small">Maksimal 500 baris per file. Format .xlsx, .xls atau .csv.</div>
      </div>

      <!-- 2 & 3. Hasil cek / simpan -->
      <div v-else-if="imp.result">
        <div class="imp-summary">
          <span class="chip-n">{{ imp.fileName }}</span>
          <span class="chip-n">{{ imp.result.total }} baris</span>
          <span v-if="imp.step === 'preview'" class="chip-n ok"><font-awesome-icon icon="circle-check" /> {{ imp.result.valid }} siap disimpan</span>
          <span v-else class="chip-n ok"><font-awesome-icon icon="circle-check" /> {{ imp.result.saved }} tersimpan</span>
          <span v-if="imp.result.total - (imp.step === 'preview' ? imp.result.valid : imp.result.saved)" class="chip-n bad">
            <font-awesome-icon icon="circle-xmark" /> {{ imp.result.total - (imp.step === 'preview' ? imp.result.valid : imp.result.saved) }} error (dilewati)
          </span>
          <label class="imp-only"><input v-model="imp.onlyErrors" type="checkbox" /> Hanya baris error</label>
          <button v-if="imp.result.rows.some(r => !r.ok)" class="btn-link" @click="downloadErrors"><font-awesome-icon icon="download" /> Download baris error</button>
        </div>
        <div class="imp-table-wrap">
          <table class="imp-table">
            <thead><tr><th>Baris</th><th>Status</th><th>Sales</th><th>Customer</th><th>Jadwal</th><th>Tipe</th><th>Alamat / Kontak</th><th>Agenda</th><th>Keterangan</th></tr></thead>
            <tbody>
              <tr v-for="r in impRows" :key="r.row" :class="{ 'row-err': !r.ok }">
                <td>{{ r.row }}</td>
                <td>
                  <span v-if="!r.ok" class="st bad">Error</span>
                  <span v-else-if="r.visit_id" class="st ok">Tersimpan</span>
                  <span v-else class="st ok">OK</span>
                </td>
                <td>{{ r.sales || '-' }}</td>
                <td>{{ r.customer || '-' }}<div v-if="r.customer_code" class="td-muted small">{{ r.customer_code }}</div></td>
                <td class="nowrap">{{ r.planned_at || '-' }}<template v-if="r.end_at"> – {{ r.end_at }}</template></td>
                <td>{{ r.visit_type || '-' }}</td>
                <td class="small">{{ r.address || '-' }}<div v-if="r.contact" class="td-muted">{{ r.contact }}</div></td>
                <td class="small">
                  <div v-for="(a, i) in r.agendas || []" :key="i" class="imp-ag">
                    <b>{{ a.type }}</b><template v-if="a.ref_number"> · {{ a.ref_number }}
                      <font-awesome-icon v-if="a.linked" icon="circle-check" class="ok-i" title="Tertaut ke dokumen" /></template>
                    <template v-if="a.description"> — {{ a.description }}</template>
                  </div>
                  <span v-if="!(r.agendas || []).length">-</span>
                </td>
                <td class="small">
                  <div v-for="(m, i) in r.errors" :key="'e' + i" class="err-t">{{ m }}</div>
                  <div v-for="(m, i) in r.warnings" :key="'w' + i" class="warn-t">{{ m }}</div>
                </td>
              </tr>
              <tr v-if="!impRows.length"><td colspan="9" class="td-muted" style="text-align:center">Tidak ada baris</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <template #footer>
        <template v-if="imp.step === 'preview'">
          <button class="btn-toolbar btn-outline-purple" :disabled="imp.loading" @click="imp.step = 'pick'">Pilih file lain</button>
          <button class="btn-toolbar btn-purple" :disabled="imp.loading || !imp.result?.valid" @click="runImport(false)">
            <font-awesome-icon :icon="imp.loading ? 'spinner' : 'upload'" :spin="imp.loading" />
            Simpan {{ imp.result?.valid ?? 0 }} Visit Plan
          </button>
        </template>
        <template v-else-if="imp.step === 'done'">
          <button class="btn-toolbar btn-outline-purple" @click="imp.step = 'pick'">Upload file lain</button>
          <button class="btn-toolbar btn-purple" @click="closeImport">Selesai</button>
        </template>
        <button v-else class="btn-toolbar btn-outline-purple" :disabled="imp.loading" @click="closeImport">Tutup</button>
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
/* ── Upload Excel ── */
.head-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.imp-steps { display: flex; align-items: center; gap: 10px; font-size: 0.78rem; color: var(--text-muted); margin-bottom: 14px; }
.imp-steps svg { font-size: 0.6rem; opacity: 0.6; }
.imp-steps .on { color: #6366f1; font-weight: 700; }
.imp-pick { display: flex; flex-direction: column; gap: 12px; }
.imp-text { margin: 0; font-size: 0.85rem; color: var(--text-primary); line-height: 1.5; }
.imp-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.imp-summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.chip-n { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 99px; font-size: 0.75rem; font-weight: 700; background: var(--bg-input); color: var(--text-muted); }
.chip-n.ok { background: rgba(34,197,94,0.12); color: #16a34a; }
.chip-n.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.imp-only { display: inline-flex; align-items: center; gap: 5px; font-size: 0.8rem; color: var(--text-muted); margin-left: auto; cursor: pointer; }
.imp-table-wrap { max-height: 55vh; overflow: auto; border: 1px solid var(--border-main); border-radius: 8px; }
.imp-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
.imp-table th { position: sticky; top: 0; background: var(--bg-input); text-align: left; padding: 7px 9px; font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); white-space: nowrap; }
.imp-table td { padding: 7px 9px; border-top: 1px solid var(--border-main); vertical-align: top; color: var(--text-primary); }
.imp-table tr.row-err td { background: rgba(239,68,68,0.04); }
.imp-table .nowrap { white-space: nowrap; }
.imp-table .small { font-size: 0.74rem; }
.st { padding: 1px 8px; border-radius: 99px; font-size: 0.7rem; font-weight: 700; white-space: nowrap; }
.st.ok { background: rgba(34,197,94,0.12); color: #16a34a; }
.st.bad { background: rgba(239,68,68,0.12); color: #dc2626; }
.err-t { color: #dc2626; }
.req-t { color: #dc2626; }
.imp-ag + .imp-ag { margin-top: 3px; }
.ok-i { color: #16a34a; font-size: 0.7rem; }
.warn-t { color: #b45309; }
</style>