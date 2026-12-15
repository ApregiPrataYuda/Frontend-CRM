<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useToast } from 'vue-toastification'
import AppModal from '@/components/AppModal.vue'
import { useApprovalCenterStore, TABS } from '@/stores/approvalCenterStore'

const toast = useToast()
const store = useApprovalCenterStore()

const statusOptions = computed(() => store.tab === 'expense'
  ? [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }]
  : [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'Semua' }])

onMounted(async () => {
  store.fetchBadges()
  await load()
  store.loadExpenseSales()
})

async function load(page = 1) {
  const r = await store.fetchList(page)
  if (!r.ok) toast.error(r.message)
}

function switchTab(key) {
  if (store.tab === key) return
  store.tab = key
  if (key === 'expense' && store.status === 'all') store.status = 'pending'
  store.clearDetail()
  load(1)
}

function setStatus(v) { store.status = v; store.clearDetail(); load(1) }

async function select(item) {
  const r = await store.openDetail(item.id)
  if (!r.ok) toast.error(r.message)
}

let searchTimer = null
function searchExpense() { clearTimeout(searchTimer); searchTimer = setTimeout(() => load(1), 400) }

// ── hak memutuskan per jenis ──
const canDecide = computed(() => {
  const d = store.detail
  if (!d) return false
  if (store.tab === 'customer') return d.status === 'pending'
  if (store.tab === 'location') return d.status === 'pending' && d.can_decide !== false
  if (store.tab === 'expense')  return !!d.permissions?.can_review
  return !!d.can_decide
})
const canReject = computed(() => store.tab === 'expense' ? !!store.detail?.permissions?.can_reject : canDecide.value)

// ── APPROVE ──
const aliasName = ref('')
const approvedLimit = ref(null)
const showApprove = ref(false)
// Customer baru: TOP (default = permintaan sales) & pricelist (default = sesuai category)
const termId = ref(null)
const categoryId = ref(null)
// Pricelist selalu mengikuti category (supaya senada): dari decision.categories[].pricelist_id
const selectedCategory = computed(() => (store.detail?.decision?.categories || []).find(c => c.id === categoryId.value) || null)
const pricelistId = computed(() => selectedCategory.value?.pricelist_id ?? null)
const needCategory = computed(() => store.tab === 'customer' && !!store.detail?.decision?.editable && !categoryId.value)
// Isi pilihan TOP & category setiap detail customer baru dibuka (tampil langsung di detail + jendela Approve).
watch(() => store.detail, d => {
  termId.value = d?.decision?.payment_term_id ?? null
  categoryId.value = d?.decision?.category_id ?? null
})

function openApprove() {
  aliasName.value = store.detail?.customer?.alias_name || ''
  approvedLimit.value = store.detail?.summary?.requested_limit ?? null
  if (store.tab === 'customer' || store.tab === 'credit_limit') showApprove.value = true
  else doApprove()
}

async function doApprove() {
  if (needCategory.value) {
    return toast.error('Pilih category customer dulu')
  }
  if (store.tab === 'credit_limit' && (!approvedLimit.value || Number(approvedLimit.value) <= 0)) {
    return toast.error('Isi limit yang disetujui')
  }
  const r = await store.approve(store.selectedId, {
    aliasName: aliasName.value?.trim() || null,
    approvedLimit: store.tab === 'credit_limit' ? Number(approvedLimit.value) : null,
    paymentTermId: store.tab === 'customer' ? (termId.value || null) : null,
    categoryId: store.tab === 'customer' ? (categoryId.value || null) : null,
    pricelistId: store.tab === 'customer' ? (pricelistId.value || null) : null,
  })
  showApprove.value = false
  r.ok ? toast.success(r.message) : toast.error(r.message)
}

// ── REJECT (satuan & massal expense) ──
const showReject = ref(false)
const rejectReason = ref('')
const rejectIds = ref([])

function openReject(ids = null) {
  rejectIds.value = ids ?? [store.selectedId]
  rejectReason.value = ''
  showReject.value = true
}

async function doReject() {
  const reason = rejectReason.value.trim()
  if (reason.length < 3) return toast.error('Alasan penolakan wajib diisi (min. 3 karakter)')
  const target = store.tab === 'expense' ? rejectIds.value : rejectIds.value[0]
  const r = await store.reject(target, reason)
  showReject.value = false
  r.ok ? toast.success(r.message) : toast.error(r.message)
}

// ── EXPENSE MASSAL ──
const reviewable = computed(() => store.items.filter(i => i.can_review))
const allChecked = computed(() => reviewable.value.length > 0 && reviewable.value.every(i => store.checked.includes(i.id)))
function toggleAll() { store.checked = allChecked.value ? [] : reviewable.value.map(i => i.id) }
async function bulkApprove() {
  const r = await store.approve([...store.checked])
  r.ok ? toast.success(r.message) : toast.error(r.message)
}

async function retry() {
  const r = await store.retryExpense(store.selectedId)
  r.ok ? toast.success(r.message) : toast.error(r.message)
}

// ── tampilan ──
const statusClass = s => ({ pending: 'st-pending', approved: 'st-approved', rejected: 'st-rejected', cancelled: 'st-rejected' }[s] || 'st-pending')
const statusText = s => ({ pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' }[s] || s)

function itemTitle(i) {
  if (store.tab === 'expense') return `${i.code} · ${i.category?.name ?? ''}`
  return i.customer_name ?? i.customer?.name ?? '-'
}
function itemSub(i) {
  switch (store.tab) {
    case 'customer':     return `${i.sales ?? '-'} · dikonfirmasi ${store.formatDateTime(i.confirmed_at)}`
    case 'location':     return `${i.sales ?? '-'} · pindah ${i.distance_m ?? 0} m · ${store.formatDateTime(i.requested_at)}`
    case 'discount':     return `${i.requester?.name ?? '-'} · diskon ${i.summary?.max_discount ?? '-'}% (batas ${i.summary?.limit ?? '-'}%)`
    case 'credit_limit': return `${i.requester?.name ?? '-'} · usulan ${store.rupiah(i.summary?.requested_limit)}`
    case 'expense':      return `${i.sales?.name ?? '-'} · ${store.formatDate(i.expense_date)} · ${i.destination ?? '-'}`
  }
  return ''
}

// const osmUrl = (lat, lng) => {
//   if (lat == null || lng == null) return null
//   const d = 0.004
//   return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d},${lat - d},${lng + d},${lat + d}&layer=mapnik&marker=${lat},${lng}`
// }
// Peta Google Maps (embed tanpa API key), zoom 17 + pin di koordinat
const osmUrl = (lat, lng) => {
  if (lat == null || lng == null) return null
  return `https://maps.google.com/maps?q=${lat},${lng}&z=17&hl=id&output=embed`
}
const gmaps = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`

// foto: buka besar
const preview = ref(null)
function onImgError(e) { e.target.classList.add('img-broken') }
</script>

<template>
  <div class="h-100 d-flex flex-column approvals-page">

    <!-- ── BREADCRUMB ── -->
    <div class="breadcrumb-card mb-2">
      <div class="breadcrumb-left">
        <h4 class="breadcrumb-title"><font-awesome-icon icon="check-double" /> Approvals</h4>
        <div class="breadcrumb-path">
          <span class="breadcrumb-item"><font-awesome-icon icon="house" /> Dashboard</span>
          <font-awesome-icon icon="chevron-right" class="breadcrumb-separator" />
          <span class="breadcrumb-item active">Approvals</span>
        </div>
      </div>
      <button class="btn-toolbar btn-outline-purple" :disabled="store.loading" @click="store.fetchBadges(); load(store.expense.page)">
        <font-awesome-icon icon="rotate" :spin="store.loading" /> Muat ulang
      </button>
    </div>

    <!-- ── TAB JENIS ── -->
    <div class="tabs-card mb-2">
      <button v-for="t in TABS" :key="t.key" class="type-tab" :class="{ active: store.tab === t.key }" @click="switchTab(t.key)">
        <font-awesome-icon :icon="t.icon" /> {{ t.label }}
        <span v-if="store.badges[t.key]" class="badge-count">{{ store.badges[t.key] }}</span>
      </button>
    </div>

    <!-- ── FILTER ── -->
    <div class="controls-card">
      <div class="controls-row">
        <div class="view-tabs">
          <button v-for="o in statusOptions" :key="o.value" class="view-tab" :class="{ active: store.status === o.value }" @click="setStatus(o.value)">
            {{ o.label }}
            <span v-if="store.counts[o.value] !== undefined && o.value !== 'all'" class="mini-count">{{ store.counts[o.value] }}</span>
          </button>
        </div>

        <div v-if="store.tab === 'expense'" class="controls-right">
          <select v-model="store.expense.sales_id" class="form-select-sm" @change="load(1)">
            <option :value="null">Semua sales</option>
            <option v-for="s in store.expense.salesOptions" :key="s.id" :value="s.id">{{ s.name ?? s.fullname }}</option>
          </select>
          <div class="search-wrap">
            <input v-model="store.expense.search" class="search-input" placeholder="Cari kode / kategori / customer..." @input="searchExpense" />
            <button class="search-btn"><font-awesome-icon icon="magnifying-glass" /></button>
          </div>
        </div>
      </div>

      <!-- aksi massal expense -->
      <div v-if="store.tab === 'expense' && store.status === 'pending'" class="bulk-row">
        <span class="td-muted">Total pending: <strong>{{ store.rupiah(store.expense.total_pending) }}</strong></span>
        <template v-if="store.checked.length">
          <span class="td-muted">{{ store.checked.length }} dipilih</span>
          <button class="btn-toolbar btn-success" :disabled="store.acting" @click="bulkApprove"><font-awesome-icon icon="check" /> Approve terpilih</button>
          <button class="btn-toolbar btn-danger" :disabled="store.acting" @click="openReject([...store.checked])"><font-awesome-icon icon="xmark" /> Reject terpilih</button>
        </template>
      </div>
    </div>

    <!-- ── DAFTAR + DETAIL ── -->
    <div class="split flex-grow-1 mb-3">

      <!-- daftar -->
      <div class="list-card">
        <div v-if="store.tab === 'expense' && store.status === 'pending' && reviewable.length" class="list-head">
          <label class="check-all"><input type="checkbox" class="row-check" :checked="allChecked" @change="toggleAll" /> Pilih semua</label>
        </div>
        <div v-if="store.loading" class="td-center"><div class="spinner-custom"></div></div>
        <div v-else-if="!store.items.length" class="td-center">
          <font-awesome-icon icon="inbox" size="2x" /><div class="mt-2">Tidak ada pengajuan.</div>
        </div>
        <div v-for="i in store.items" v-else :key="i.id" class="list-item" :class="{ selected: store.selectedId === i.id }" @click="select(i)">
          <input v-if="store.tab === 'expense' && i.can_review" v-model="store.checked" type="checkbox" class="row-check" :value="i.id" @click.stop />
          <div class="li-body">
            <div class="li-top">
              <span class="li-title">{{ itemTitle(i) }}</span>
              <span class="status-chip" :class="statusClass(i.status)">{{ statusText(i.status) }}</span>
            </div>
            <div class="td-muted">{{ itemSub(i) }}</div>
            <div v-if="store.tab === 'expense'" class="li-amount">{{ store.rupiah(i.amount) }}</div>
          </div>
        </div>

        <div v-if="store.tab === 'expense' && store.expense.last_page > 1" class="pager">
          <button class="btn-link" :disabled="store.expense.page <= 1" @click="load(store.expense.page - 1)">‹ Sebelumnya</button>
          <span class="td-muted">{{ store.expense.page }} / {{ store.expense.last_page }}</span>
          <button class="btn-link" :disabled="store.expense.page >= store.expense.last_page" @click="load(store.expense.page + 1)">Berikutnya ›</button>
        </div>
      </div>

      <!-- detail -->
      <div class="detail-card">
        <div v-if="store.detailLoading" class="td-center"><div class="spinner-custom"></div></div>
        <div v-else-if="!store.detail" class="td-center empty-detail">
          <font-awesome-icon icon="circle-info" size="2x" /><div class="mt-2">Pilih pengajuan untuk melihat detail.</div>
        </div>

        <template v-else>
          <div class="detail-scroll">
            <div class="d-head">
              <div>
                <div class="d-title">{{ store.tab === 'expense' ? store.detail.code : (store.detail.customer_name ?? store.detail.customer?.name) }}</div>
                <div class="td-muted">{{ TABS.find(t => t.key === store.tab)?.label }}</div>
              </div>
              <span class="status-chip" :class="statusClass(store.detail.status)">{{ statusText(store.detail.status) }}</span>
            </div>

            <!-- ── CUSTOMER BARU ── -->
            <template v-if="store.tab === 'customer'">
              <dl class="kv">
                <dt>Sales</dt><dd>{{ store.detail.sales ?? '-' }}</dd>
                <dt>Nama</dt><dd>{{ store.detail.customer?.name }}</dd>
                <dt>Alias</dt><dd>{{ store.detail.customer?.alias_name || '-' }}</dd>
                <dt>Category</dt><dd>{{ store.detail.customer?.category || '-' }}</dd>
                <dt>Customer Code</dt><dd>{{ store.detail.customer?.customer_code || '-' }}</dd>
                <dt>Alamat</dt><dd>{{ store.detail.customer?.address || '-' }}</dd>
                <dt>NPWP</dt><dd>{{ store.detail.customer?.npwp || '-' }}</dd>
                <!-- <dt>Telepon</dt><dd>{{ store.detail.customer?.phone || '-' }}</dd> -->
                <dt>Telepon</dt>
                <dd>
                  <template v-if="store.detail.customer?.phones?.length">
                    <div v-for="p in store.detail.customer.phones" :key="p.value">
                      {{ p.value }}<span v-if="p.label" class="td-muted"> · {{ p.label }}</span>
                    </div>
                  </template>
                  <template v-else>-</template>
                </dd>
                <dt>Email</dt><dd>{{ store.detail.customer?.email || '-' }}</dd>
              </dl>
              <div class="sec-title">Konfirmasi customer</div>
              <dl class="kv">
                <dt>Nama pengisi</dt><dd>{{ store.detail.confirmation?.name || '-' }}</dd>
                <dt>Data benar</dt><dd>{{ store.detail.confirmation?.data_correct === false ? 'Tidak — perlu koreksi' : 'Ya' }}</dd>
                <dt v-if="store.detail.confirmation?.correction_note">Koreksi</dt><dd v-if="store.detail.confirmation?.correction_note">{{ store.detail.confirmation.correction_note }}</dd>
                <dt>Termin diminta</dt><dd>{{ store.detail.confirmation?.payment_term || '-' }}</dd>
                <dt>Waktu</dt><dd>{{ store.formatDateTime(store.detail.confirmation?.confirmed_at) }}</dd>
              </dl>
              <!-- Pilihan manager sebelum approve (juga ada di jendela Approve; nilainya sama) -->
              <template v-if="store.detail.decision?.editable">
                <div class="sec-title">Category, TOP & pricelist yang akan dipasang</div>
                <dl class="kv">
                  <dt>Category <span style="color:#dc2626">*</span></dt>
                  <dd>
                    <select v-model="categoryId" class="form-select-sm" style="min-width: 240px">
                      <option :value="null" disabled>— Pilih category —</option>
                      <option v-for="c in store.detail.decision.categories" :key="c.id" :value="c.id">{{ c.name }}</option>
                    </select>
                    <div class="tiny-note">Isian sales: {{ store.detail.decision.requested_category || '-' }}</div>
                  </dd>
                  <dt>Pricelist</dt>
                  <dd>
                    <strong>{{ selectedCategory?.pricelist_name || '— pilih category dulu —' }}</strong>
                    <div class="tiny-note">Otomatis mengikuti category.</div>
                  </dd>
                  <dt>Termin (TOP)</dt>
                  <dd>
                    <select v-model="termId" class="form-select-sm" style="min-width: 240px">
                      <option :value="null">— Tidak diubah (COD) —</option>
                      <option v-for="t in store.detail.decision.payment_terms" :key="t.id" :value="t.id">{{ t.name }}</option>
                    </select>
                    <div class="tiny-note">Diminta sales: {{ store.detail.decision.requested_payment_term || '-' }}</div>
                  </dd>
                </dl>
              </template>
              <!-- Keputusan manager (setelah approve): TOP & pricelist yang dipasang ke Odoo -->
              <template v-if="store.detail.decision && !store.detail.decision.editable">
                <div class="sec-title">Keputusan approval</div>
                <dl class="kv">
                  <dt>Category</dt><dd>{{ store.detail.decision.category || '-' }}</dd>
                  <dt>TOP</dt><dd>{{ store.detail.decision.payment_term?.name || '-' }}</dd>
                  <dt>Pricelist</dt><dd>{{ store.detail.decision.pricelist?.name || '-' }}</dd>
                </dl>
              </template>
              <div class="sec-title">Foto & dokumen</div>
              <div class="photo-grid">
                <figure v-for="p in store.detail.photos" :key="p.kind" class="photo" @click="preview = p">
                  <img :src="p.url" :alt="p.label" @error="onImgError" />
                  <figcaption>{{ p.label }}</figcaption>
                </figure>
                <div v-if="!store.detail.photos?.length" class="td-muted">Tidak ada foto.</div>
              </div>
              <div class="tiny-note">Link foto berlaku 30 menit. Bila gambar tidak muncul, klik pengajuan lagi untuk memuat ulang.</div>
            </template>

            <!-- ── PIN LOKASI ── -->
            <template v-else-if="store.tab === 'location'">
              <dl class="kv">
                <dt>Sales</dt><dd>{{ store.detail.sales ?? '-' }}</dd>
                <dt>Alamat</dt><dd>{{ store.detail.customer_address || '-' }}</dd>
                <dt>Jarak pindah</dt><dd><strong>{{ store.detail.distance_m ?? 0 }} m</strong></dd>
                <dt>Diajukan</dt><dd>{{ store.formatDateTime(store.detail.requested_at) }}</dd>
              </dl>
              <div class="map-row">
                <div class="map-box">
                  <div class="map-label old">Lokasi lama</div>
                  <iframe v-if="osmUrl(store.detail.old?.latitude, store.detail.old?.longitude)" :src="osmUrl(store.detail.old.latitude, store.detail.old.longitude)" loading="lazy"></iframe>
                  <div v-else class="td-center">Belum ada pin</div>
                  <a v-if="store.detail.old?.latitude" :href="gmaps(store.detail.old.latitude, store.detail.old.longitude)" target="_blank" rel="noopener" class="btn-link">Buka di Google Maps</a>
                </div>
                <div class="map-box">
                  <div class="map-label new">Lokasi baru</div>
                  <iframe v-if="osmUrl(store.detail.new?.latitude, store.detail.new?.longitude)" :src="osmUrl(store.detail.new.latitude, store.detail.new.longitude)" loading="lazy"></iframe>
                  <a v-if="store.detail.new?.latitude" :href="gmaps(store.detail.new.latitude, store.detail.new.longitude)" target="_blank" rel="noopener" class="btn-link">Buka di Google Maps</a>
                </div>
              </div>
            </template>

            <!-- ── DISKON ── -->
            <template v-else-if="store.tab === 'discount'">
              <dl class="kv">
                <dt>Diajukan oleh</dt><dd>{{ store.detail.requester?.name ?? '-' }}</dd>
                <dt>Transaksi</dt><dd>{{ store.detail.transaction?.code ?? '-' }} <span class="td-muted">{{ store.detail.transaction?.type }}</span></dd>
                <dt>Diskon tertinggi</dt><dd><strong>{{ store.detail.summary?.max_discount }}%</strong> <span class="td-muted">(batas {{ store.detail.summary?.limit }}%)</span></dd>
                <dt>Total sebelum pajak</dt><dd>{{ store.rupiah(store.detail.summary?.untaxed_total) }}</dd>
                <dt>Alasan sales</dt><dd>{{ store.detail.note || '-' }}</dd>
              </dl>
              <table v-if="store.detail.lines?.length" class="data-table mt-2">
                <thead><tr><th>Product</th><th style="text-align:right">Qty</th><th style="text-align:right">Harga</th><th style="text-align:right">Diskon</th></tr></thead>
                <tbody>
                  <tr v-for="(l, n) in store.detail.lines" :key="n">
                    <td>{{ l.name ?? l.product_name ?? l.product?.name }}</td>
                    <td style="text-align:right">{{ l.qty_text ?? l.qty }}</td>
                    <td style="text-align:right">{{ store.rupiah(l.price ?? l.price_unit) }}</td>
                    <td style="text-align:right" :class="{ 'over-limit': Number(l.discount) > Number(store.detail.summary?.limit) }">{{ l.discount }}%</td>
                  </tr>
                </tbody>
              </table>
            </template>

            <!-- ── CREDIT LIMIT ── -->
            <template v-else-if="store.tab === 'credit_limit'">
              <dl class="kv">
                <dt>Diajukan oleh</dt><dd>{{ store.detail.requester?.name ?? '-' }}</dd>
                <dt>Sumber</dt><dd>{{ store.detail.summary?.source === 'customer' ? 'Market Coverage (detail customer)' : `Transaksi ${store.detail.transaction?.code ?? ''}` }}</dd>
                <dt>Limit sekarang</dt><dd>{{ store.rupiah(store.detail.summary?.current_limit) }}</dd>
                <dt>Usulan limit</dt><dd><strong>{{ store.rupiah(store.detail.summary?.requested_limit) }}</strong></dd>
                <dt v-if="store.detail.summary?.approved_limit">Disetujui</dt><dd v-if="store.detail.summary?.approved_limit">{{ store.rupiah(store.detail.summary.approved_limit) }}</dd>
                <dt>Outstanding</dt><dd>{{ store.rupiah(store.detail.summary?.outstanding) }}</dd>
                <dt>Overdue</dt><dd :class="{ 'over-limit': Number(store.detail.summary?.overdue) > 0 }">{{ store.rupiah(store.detail.summary?.overdue) }} <span class="td-muted">({{ store.detail.summary?.overdue_count ?? 0 }} invoice)</span></dd>
                <dt v-if="store.detail.summary?.order_total">Nilai order</dt><dd v-if="store.detail.summary?.order_total">{{ store.rupiah(store.detail.summary.order_total) }}</dd>
                <dt>Alasan</dt><dd>{{ store.detail.note || '-' }}</dd>
              </dl>
              <div v-if="store.detail.files?.length" class="sec-title">Lampiran</div>
              <div class="file-list">
                <a v-for="f in store.detail.files" :key="f.id" :href="f.url" target="_blank" rel="noopener" class="file-chip"><font-awesome-icon icon="paperclip" /> {{ f.name }}</a>
              </div>
            </template>

            <!-- ── EXPENSE ── -->
            <template v-else-if="store.tab === 'expense'">
              <dl class="kv">
                <dt>Sales</dt><dd>{{ store.detail.sales?.name }}</dd>
                <dt>Tanggal</dt><dd>{{ store.formatDate(store.detail.expense_date) }}</dd>
                <dt>Kategori</dt><dd>{{ store.detail.category?.name }}</dd>
                <dt>Nominal</dt><dd><strong>{{ store.rupiah(store.detail.amount) }}</strong></dd>
                <dt>Tujuan</dt><dd>{{ store.detail.customer?.name || store.detail.location_name || '-' }}</dd>
                <dt>Keterangan</dt><dd>{{ store.detail.description || '-' }}</dd>
                <dt v-if="store.detail.resubmission">Pengajuan ulang</dt>
                <dd v-if="store.detail.resubmission">ke-{{ store.detail.resubmission.count }} · alasan tolak sebelumnya: {{ store.detail.resubmission.previous_reason }}</dd>
                <dt v-if="store.detail.review">Keputusan</dt>
                <dd v-if="store.detail.review">{{ store.detail.review.by }} · {{ store.formatDateTime(store.detail.review.at) }}<span v-if="store.detail.review.reason"> · {{ store.detail.review.reason }}</span></dd>
                <dt v-if="store.detail.odoo?.status">Odoo</dt>
                <dd v-if="store.detail.odoo?.status">{{ store.detail.odoo.status.label ?? store.detail.odoo.sync_status }} <span v-if="store.detail.odoo.error" class="over-limit">· {{ store.detail.odoo.error }}</span></dd>
              </dl>
              <div class="sec-title">Bukti</div>
              <div class="photo-grid">
                <template v-for="f in store.detail.files" :key="f.id">
                  <figure v-if="f.is_image" class="photo" @click="preview = { url: f.url, label: f.name }">
                    <img :src="f.url" :alt="f.name" @error="onImgError" /><figcaption>{{ f.name }}</figcaption>
                  </figure>
                  <a v-else :href="f.url" target="_blank" rel="noopener" class="file-chip"><font-awesome-icon icon="file" /> {{ f.name }}</a>
                </template>
              </div>
              <button v-if="store.detail.permissions?.can_retry" class="btn-toolbar btn-outline-purple mt-2" @click="retry">
                <font-awesome-icon icon="rotate" /> Kirim ulang ke Odoo
              </button>
            </template>

            <!-- keputusan sebelumnya (non-expense) -->
            <div v-if="store.tab !== 'expense' && (store.detail.decision || store.detail.decided_by)" class="decision-box">
              <strong>Keputusan:</strong>
              {{ store.detail.decision?.by ?? store.detail.decided_by }} ·
              {{ store.formatDateTime(store.detail.decision?.at ?? store.detail.decided_at) }}
              <div v-if="store.detail.decision?.reason ?? store.detail.reject_reason">Alasan: {{ store.detail.decision?.reason ?? store.detail.reject_reason }}</div>
            </div>
          </div>

          <!-- aksi -->
          <div v-if="canDecide || canReject" class="action-bar">
            <button v-if="canReject" class="btn-toolbar btn-danger" :disabled="store.acting" @click="openReject()">
              <font-awesome-icon icon="xmark" /> Reject
            </button>
            <button v-if="canDecide" class="btn-toolbar btn-success" :disabled="store.acting" @click="openApprove">
              <font-awesome-icon v-if="store.acting" icon="spinner" spin /><font-awesome-icon v-else icon="check" /> Approve
            </button>
          </div>
        </template>
      </div>
    </div>

    <!-- ── MODAL APPROVE (customer: alias; credit limit: nominal) ── -->
    <AppModal :show="showApprove" :title="store.tab === 'credit_limit' ? 'Setujui credit limit' : 'Setujui customer baru'" icon="check" size="sm" @close="showApprove = false">
      <template v-if="store.tab === 'credit_limit'">
        <label class="form-label">Limit disetujui (Rp)</label>
        <input v-model.number="approvedLimit" type="number" min="1" class="form-input" />
        <div class="tiny-note">Usulan sales {{ store.rupiah(store.detail?.summary?.requested_limit) }}. Boleh diturunkan.</div>
      </template>
      <template v-else>
        <label class="form-label">Alias / nama panggilan toko (opsional)</label>
        <input v-model="aliasName" type="text" maxlength="128" class="form-input" />
        <template v-if="store.detail?.decision?.editable">
          <label class="form-label" style="margin-top: 12px">Category <span style="color:#dc2626">*</span></label>
          <select v-model="categoryId" class="form-input">
            <option :value="null" disabled>— Pilih category —</option>
            <option v-for="c in store.detail.decision.categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
          <div class="tiny-note">Pricelist: <strong>{{ selectedCategory?.pricelist_name || '-' }}</strong> (mengikuti category)</div>
          <label class="form-label" style="margin-top: 12px">Termin pembayaran (TOP)</label>
          <select v-model="termId" class="form-input">
            <option :value="null">— Tidak diubah (COD) —</option>
            <option v-for="t in store.detail.decision.payment_terms" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
          <div class="tiny-note">Diminta sales: {{ store.detail.decision.requested_payment_term || '-' }}</div>
        </template>
      </template>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showApprove = false">Batal</button>
        <button class="btn-toolbar btn-success" :disabled="store.acting || needCategory" @click="doApprove"><font-awesome-icon icon="check" /> Approve</button>
      </template>
    </AppModal>

    <!-- ── MODAL REJECT ── -->
    <AppModal :show="showReject" :title="rejectIds.length > 1 ? `Tolak ${rejectIds.length} pengajuan` : 'Tolak pengajuan'" icon="xmark" size="sm" @close="showReject = false">
      <label class="form-label">Alasan penolakan <span class="over-limit">*</span></label>
      <textarea v-model="rejectReason" rows="4" maxlength="1000" class="form-input" placeholder="Tulis alasan, akan dikirim ke sales"></textarea>
      <template #footer>
        <button class="btn-toolbar btn-outline-purple" @click="showReject = false">Batal</button>
        <button class="btn-toolbar btn-danger" :disabled="store.acting" @click="doReject"><font-awesome-icon icon="xmark" /> Reject</button>
      </template>
    </AppModal>

    <!-- ── PREVIEW FOTO ── -->
    <AppModal :show="!!preview" :title="preview?.label ?? ''" icon="image" size="lg" @close="preview = null">
      <img v-if="preview" :src="preview.url" class="preview-img" :alt="preview.label" />
    </AppModal>
  </div>
</template>

<style scoped>
.approvals-page { --text-muted: #64748b; }
.breadcrumb-card, .controls-card, .tabs-card, .list-card, .detail-card { background: var(--bg-card); border-radius: 10px; box-shadow: 0 1px 3px var(--shadow-color); }
.breadcrumb-card { padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.breadcrumb-left { display: flex; flex-direction: column; gap: 6px; }
.breadcrumb-title { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-primary); }
.breadcrumb-title svg { color: #6366f1; }
.breadcrumb-path { display: flex; align-items: center; gap: 8px; }
.breadcrumb-item { display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--text-muted); }
.breadcrumb-item.active { color: #6366f1; font-weight: 700; }
.breadcrumb-separator { font-size: 0.7rem; color: var(--text-muted); opacity: 0.6; }

.tabs-card { padding: 8px; display: flex; gap: 6px; flex-wrap: wrap; }
.type-tab { display: inline-flex; align-items: center; gap: 8px; padding: 9px 16px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--text-muted); font-size: 0.85rem; font-weight: 700; cursor: pointer; }
.type-tab:hover { background: var(--bg-nav-hover); }
.type-tab.active { background: #6366f1; color: #fff; }
.badge-count { min-width: 20px; padding: 1px 7px; border-radius: 99px; background: #ef4444; color: #fff; font-size: 0.72rem; text-align: center; }

.controls-card { padding: 12px 16px; margin-bottom: 12px; }
.controls-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.controls-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.view-tabs { display: inline-flex; border: 1px solid var(--border-main); border-radius: 8px; overflow: hidden; background: var(--bg-input); }
.view-tab { padding: 7px 14px; border: none; background: transparent; color: var(--text-muted); font-size: 0.82rem; font-weight: 600; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
.view-tab + .view-tab { border-left: 1px solid var(--border-main); }
.view-tab.active { background: #6366f1; color: #fff; }
.mini-count { font-size: 0.7rem; opacity: 0.8; }
.form-select-sm { padding: 7px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.83rem; }
.search-wrap { display: flex; border: 1px solid var(--border-main); border-radius: 8px; overflow: hidden; background: var(--bg-input); }
.search-input { padding: 7px 12px; border: none; background: transparent; color: var(--text-primary); font-size: 0.84rem; outline: none; width: 240px; }
.search-btn { padding: 7px 12px; background: #6366f1; color: #fff; border: none; }
.bulk-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 10px; }

.btn-toolbar { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: none; border-radius: 8px; font-size: 0.83rem; font-weight: 600; cursor: pointer; }
.btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-success { background: #16a34a; color: #fff; }
.btn-danger { background: #ef4444; color: #fff; }
.btn-outline-purple { background: transparent; color: #6366f1; border: 1px solid #6366f1; }
.btn-link { padding: 0; border: none; background: none; color: #6366f1; font-size: 0.8rem; font-weight: 600; cursor: pointer; text-decoration: underline; }
.btn-link:disabled { opacity: 0.4; cursor: not-allowed; }

.split { display: grid; grid-template-columns: minmax(300px, 2fr) 3fr; gap: 12px; min-height: 0; }
.list-card { overflow-y: auto; padding: 6px; }
.list-head { padding: 6px 10px; border-bottom: 1px solid var(--border-main); }
.check-all { display: inline-flex; gap: 8px; align-items: center; font-size: 0.8rem; color: var(--text-muted); cursor: pointer; }
.list-item { display: flex; gap: 10px; align-items: flex-start; padding: 12px; border-radius: 8px; cursor: pointer; border: 1px solid transparent; }
.list-item + .list-item { margin-top: 4px; }
.list-item:hover { background: var(--bg-nav-hover); }
.list-item.selected { border-color: #6366f1; background: rgba(99,102,241,0.06); }
.li-body { flex: 1; min-width: 0; }
.li-top { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.li-title { font-weight: 700; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.li-amount { margin-top: 4px; font-weight: 700; color: var(--text-primary); }
.row-check { width: 16px; height: 16px; accent-color: #6366f1; cursor: pointer; margin-top: 3px; }
.pager { display: flex; justify-content: space-between; align-items: center; padding: 10px; }

.status-chip { padding: 2px 10px; border-radius: 99px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
.st-pending { background: rgba(245,158,11,0.15); color: #b45309; }
.st-approved { background: rgba(22,163,74,0.15); color: #15803d; }
.st-rejected { background: rgba(239,68,68,0.15); color: #b91c1c; }

.detail-card { display: flex; flex-direction: column; min-height: 0; }
.detail-scroll { flex: 1; overflow-y: auto; padding: 18px; }
.d-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.d-title { font-size: 1.05rem; font-weight: 800; color: var(--text-primary); }
.sec-title { margin: 16px 0 8px; font-size: 0.75rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.07em; }
.kv { display: grid; grid-template-columns: 160px 1fr; gap: 6px 14px; margin: 0; font-size: 0.86rem; }
.kv dt { color: var(--text-muted); font-weight: 600; }
.kv dd { margin: 0; color: var(--text-primary); word-break: break-word; }
.photo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
.photo { margin: 0; border: 1px solid var(--border-main); border-radius: 8px; overflow: hidden; cursor: zoom-in; background: var(--bg-input); }
.photo img { width: 100%; height: 110px; object-fit: cover; display: block; }
.photo img.img-broken { opacity: 0.2; }
.photo figcaption { padding: 6px 8px; font-size: 0.75rem; color: var(--text-muted); }
.preview-img { max-width: 100%; max-height: 75vh; display: block; margin: auto; }
.file-list { display: flex; flex-wrap: wrap; gap: 8px; }
.file-chip { display: inline-flex; gap: 6px; align-items: center; padding: 5px 10px; border: 1px solid var(--border-main); border-radius: 8px; font-size: 0.8rem; color: #6366f1; text-decoration: none; }
.map-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
.map-box { border: 1px solid var(--border-main); border-radius: 8px; padding: 8px; }
.map-box iframe { width: 100%; height: 220px; border: 0; border-radius: 6px; }
.map-label { font-size: 0.78rem; font-weight: 700; margin-bottom: 6px; }
.map-label.old { color: #64748b; }
.map-label.new { color: #16a34a; }
.decision-box { margin-top: 16px; padding: 10px 12px; border-radius: 8px; background: var(--bg-input); font-size: 0.84rem; color: var(--text-primary); }
.action-bar { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--border-main); }
.data-table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
.data-table th { padding: 8px 10px; text-align: left; font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase; border-bottom: 2px solid var(--border-main); }
.data-table td { padding: 8px 10px; border-bottom: 1px solid var(--border-main); color: var(--text-primary); }
.over-limit { color: #ef4444; font-weight: 700; }
.form-label { display: block; margin-bottom: 6px; font-size: 0.82rem; font-weight: 600; color: var(--text-primary); }
.form-input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--border-main); border-radius: 8px; background: var(--bg-input); color: var(--text-primary); font-size: 0.85rem; outline: none; }
.td-center { text-align: center; padding: 40px; color: var(--text-muted); }
.td-muted { color: var(--text-muted); font-size: 0.8rem; }
.tiny-note { font-size: 0.72rem; color: var(--text-muted); margin-top: 6px; }
.spinner-custom { width: 32px; height: 32px; margin: auto; border: 3px solid var(--border-main); border-top-color: #6366f1; border-radius: 50%; animation: spin 0.7s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 992px) { .split { grid-template-columns: 1fr; } .map-row { grid-template-columns: 1fr; } .search-input { width: 100%; } }
</style>