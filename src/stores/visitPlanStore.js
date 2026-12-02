import { defineStore } from 'pinia'
import { visitPlanningServices as svc } from '@/services/visitPlanningServices'

const errMsg = (e, fb = 'Terjadi kesalahan') => {
  const r = e?.response?.data
  if (r?.errors && typeof r.errors === 'object') {
    const first = Object.values(r.errors).flat().find(v => typeof v === 'string')
    if (first) return first
  }
  return r?.message || e?.message || fb
}
const ymd = d => {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

export const useVisitPlanningStore = defineStore('visitPlanning', {
  state: () => ({
    sales: [],
    salesId: null,
    teamKey: '', // filter tim: '' = semua, id atasan, 'none' = tanpa atasan
    from: ymd(new Date()),
    to: ymd(new Date(Date.now() + 6 * 86400000)),
    status: '',
    visits: [],
    loading: false,
    saving: false,
  }),

  actions: {
    async fetchSales() {
      try {
        const res = await svc.plannableSales()
        this.sales = res.data?.data ?? []
        if (!this.salesId) this.salesId = (this.sales.find(s => !s.is_me) ?? this.sales[0])?.id ?? null
        return { ok: true }
      } catch (e) {
        this.sales = []
        return { ok: false, message: errMsg(e, 'Gagal memuat daftar sales') }
      }
    },

    async fetchVisits() {
      if (!this.salesId) return { ok: true }
      this.loading = true
      try {
        const res = await svc.list({ sales_id: this.salesId, from: this.from, to: this.to, status: this.status || undefined })
        this.visits = res.data?.data ?? []
        return { ok: true }
      } catch (e) {
        this.visits = []
        return { ok: false, message: errMsg(e, 'Gagal memuat visit') }
      } finally { this.loading = false }
    },

    async searchCustomers(search) {
      try { return (await svc.customers(this.salesId, search)).data?.data ?? [] } catch { return [] }
    },

    async formOptions(partnerId) {
      try { return (await svc.formOptions(partnerId)).data?.data ?? null } catch { return null }
    },

    async create(payload) {
      this.saving = true
      try {
        const res = await svc.create({ ...payload, sales_id: this.salesId })
        await this.fetchVisits()
        const conflicts = res.data?.data?.conflicts ?? []
        return { ok: true, message: res.data?.message || 'Visit Plan tersimpan', conflicts }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal menyimpan Visit Plan') }
      } finally { this.saving = false }
    },

    async detail(id) {
      try { return { ok: true, data: (await svc.detail(id)).data?.data ?? null } } catch (e) { return { ok: false, message: errMsg(e, 'Gagal memuat visit') } }
    },

    async update(id, payload) {
      this.saving = true
      try {
        const res = await svc.update(id, payload)
        await this.fetchVisits()
        const conflicts = res.data?.data?.conflicts ?? []
        return { ok: true, message: res.data?.message || 'Visit diperbarui', conflicts }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal mengubah Visit Plan') }
      } finally { this.saving = false }
    },

    async cancel(id, remark, rescheduleDate) {
      this.saving = true
      try {
        const res = await svc.cancel(id, remark, rescheduleDate)
        await this.fetchVisits()
        return { ok: true, message: res.data?.message || 'Visit dibatalkan' }
      } catch (e) {
        return { ok: false, message: errMsg(e, 'Gagal membatalkan') }
      } finally { this.saving = false }
    },

    fmtDateTime(v) {
      if (!v) return '-'
      const d = new Date(v)
      return isNaN(d) ? v : d.toLocaleString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    },
    fmtTime(v) {
      if (!v) return ''
      const d = new Date(v)
      return isNaN(d) ? '' : d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    },
    ymd,
  },
})