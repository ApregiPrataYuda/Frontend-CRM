import { defineStore } from 'pinia'
import { approvalCenterServices as svc } from '@/services/approvalCenterServices'

const errMsg = (e, fallback = 'Terjadi kesalahan') => {
  const r = e?.response?.data
  if (r?.errors && typeof r.errors === 'object') {
    const first = Object.values(r.errors).flat().find(v => typeof v === 'string')
    if (first) return first
  }
  return r?.message || e?.message || fallback
}

export const TABS = [
  { key: 'customer',     label: 'Customer baru', icon: 'user-check' },
  { key: 'location',     label: 'Pin lokasi',    icon: 'map-pin' },
  { key: 'discount',     label: 'Diskon',        icon: 'file-lines' },
  { key: 'credit_limit', label: 'Credit limit',  icon: 'shield-halved' },
  { key: 'expense',      label: 'Expense',       icon: 'paperclip' },
]

export const useApprovalCenterStore = defineStore('approvalCenter', {
  state: () => ({
    tab: 'customer',
    status: 'pending',
    badges: { customer: 0, location: 0, discount: 0, credit_limit: 0, expense: 0 },
    counts: { pending: 0, approved: 0, rejected: 0 },
    items: [],
    loading: false,
    selectedId: null,
    detail: null,
    detailLoading: false,
    acting: false,
    // expense
    expense: { search: '', sales_id: null, page: 1, last_page: 1, total: 0, total_pending: 0, salesOptions: [] },
    checked: [],
  }),

  actions: {
    // Badge semua tab (jumlah pending) -- dipanggil saat halaman dibuka & setelah keputusan.
    async fetchBadges() {
      const [c, l, s, e] = await Promise.allSettled([
        svc.customerList('pending'), svc.locationList('pending'), svc.salesList(null, 'pending'), svc.expenseList({ status: 'pending', per_page: 5 }),
      ])
      const d = r => (r.status === 'fulfilled' ? r.value.data?.data : null)
      this.badges.customer     = d(c)?.counts?.pending ?? 0
      this.badges.location     = d(l)?.counts?.pending ?? 0
      this.badges.discount     = d(s)?.counts?.discount ?? 0
      this.badges.credit_limit = d(s)?.counts?.credit_limit ?? 0
      this.badges.expense      = d(e)?.counts?.pending ?? 0
    },

    async fetchList(page = 1) {
      this.loading = true
      this.items = []
      this.checked = []
      try {
        let res
        if (this.tab === 'customer')      res = await svc.customerList(this.status)
        else if (this.tab === 'location') res = await svc.locationList(this.status)
        else if (this.tab === 'expense') {
          const st = this.status === 'all' ? 'pending' : this.status
          res = await svc.expenseList({ status: st, search: this.expense.search || undefined,
            sales_id: this.expense.sales_id || undefined, page, per_page: 20 })
        } else res = await svc.salesList(this.tab, this.status)

        const data = res.data?.data ?? {}
        if (this.tab === 'expense') {
          this.items = data.list?.data ?? []
          this.counts = data.counts ?? this.counts
          this.expense.page = data.list?.current_page ?? 1
          this.expense.last_page = data.list?.last_page ?? 1
          this.expense.total = data.list?.total ?? 0
          this.expense.total_pending = data.total_pending ?? 0
        } else {
          this.items = data.items ?? []
          this.counts = data.counts ?? {}
        }
        if (this.selectedId && !this.items.find(i => i.id === this.selectedId)) this.clearDetail()
        return { ok: true }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal memuat daftar') }
      } finally {
        this.loading = false
      }
    },

    async openDetail(id) {
      this.selectedId = id
      this.detail = null
      this.detailLoading = true
      try {
        const map = { customer: svc.customerDetail, location: svc.locationDetail, expense: svc.expenseDetail }
        const fn = map[this.tab] ?? svc.salesDetail
        const res = await fn(id)
        this.detail = res.data?.data ?? null
        return { ok: true }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal memuat detail') }
      } finally {
        this.detailLoading = false
      }
    },

    clearDetail() { this.selectedId = null; this.detail = null },

    // opts: { aliasName, approvedLimit, paymentTermId, categoryId, pricelistId }
    async approve(id, opts = {}) {
      this.acting = true
      try {
        let res
        if (this.tab === 'customer')      res = await svc.customerApprove(id, { aliasName: opts.aliasName, paymentTermId: opts.paymentTermId, categoryId: opts.categoryId, pricelistId: opts.pricelistId })
        else if (this.tab === 'location') res = await svc.locationApprove(id)
        else if (this.tab === 'expense')  res = await svc.expenseApprove(Array.isArray(id) ? id : [id])
        else                              res = await svc.salesApprove(id, opts.approvedLimit)
        await this.afterDecision()
        return { ok: true, message: res.data?.message || 'Disetujui' }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal menyetujui') }
      } finally {
        this.acting = false
      }
    },

    async reject(id, reason) {
      this.acting = true
      try {
        let res
        if (this.tab === 'customer')      res = await svc.customerReject(id, reason)
        else if (this.tab === 'location') res = await svc.locationReject(id, reason)
        else if (this.tab === 'expense')  res = await svc.expenseReject(Array.isArray(id) ? id : [id], reason)
        else                              res = await svc.salesReject(id, reason)
        await this.afterDecision()
        return { ok: true, message: res.data?.message || 'Ditolak' }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal menolak') }
      } finally {
        this.acting = false
      }
    },

    async retryExpense(id) {
      try {
        const res = await svc.expenseRetry(id)
        await this.openDetail(id)
        return { ok: true, message: res.data?.message || 'Dikirim ulang ke Odoo' }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal kirim ulang') }
      }
    },

    async afterDecision() {
      const id = this.selectedId
      await Promise.all([this.fetchList(this.tab === 'expense' ? this.expense.page : 1), this.fetchBadges()])
      if (id && this.items.find(i => i.id === id)) await this.openDetail(id)
      else this.clearDetail()
    },

    async loadExpenseSales() {
      try {
        const res = await svc.expenseSalesOptions()
        this.expense.salesOptions = res.data?.data ?? []
      } catch { this.expense.salesOptions = [] }
    },

    // ── format ──
    rupiah(v) {
      if (v === null || v === undefined || v === '') return '-'
      return 'Rp ' + Number(v).toLocaleString('id-ID', { maximumFractionDigits: 0 })
    },
    formatDateTime(v) {
      if (!v) return '-'
      const d = new Date(String(v).replace(' ', 'T'))
      return isNaN(d) ? v : d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    },
    formatDate(v) {
      if (!v) return '-'
      const d = new Date(String(v).replace(' ', 'T'))
      return isNaN(d) ? v : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
    },
  },
})