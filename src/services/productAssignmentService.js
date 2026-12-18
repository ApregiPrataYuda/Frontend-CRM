import api from './api'

// ── Menu Product Assignment (Admin / Manager / admin / Supervisor) ──
// Backend: App\Http\Controllers\Api\Mobile\Product\ProductAssignmentController
export const productAssignmentServices = {

  // Daftar sales yang boleh di-assign + jumlah product yang dipegang
  async getSales(search = '') {
    const response = await api.get('/product-assignments/sales', {
      params: search ? { search } : {},
    })
    return response
  },

  // Daftar product (dipakai juga untuk link prev/next pagination)
  async getByUrl(url) {
    const response = await api.get(url)
    return response
  },

  // payload: { sales_ids: [..], product_ids: [..] }  (maks 50 sales, 500 product)
  async assign(payload) {
    const response = await api.post('/product-assignments/assign', payload)
    return response
  },

  async unassign(payload) {
    const response = await api.post('/product-assignments/unassign', payload)
    return response
  },

  // ── Assign per BRAND ──
  // Backend: App\Http\Controllers\Api\Mobile\Product\BrandAssignmentController
  // Daftar brand + jumlah product + sales pemegang (mode 'brand' = penuh, 'partial' = sebagian)
  async getBrands(params = {}) {
    const response = await api.get('/product-assignments/brands', { params })
    return response
  },

  // payload: { brand_ids: [..], sales_ids: [..] }  (maks 100 + 100)
  // Assign brand = sales memegang SEMUA product brand itu, termasuk product baru nanti.
  async assignBrands(payload) {
    const response = await api.post('/product-assignments/brands/assign', payload)
    return response
  },

  // Lepas brand = semua product brand itu dilepas dari sales tsb.
  async unassignBrands(payload) {
    const response = await api.post('/product-assignments/brands/unassign', payload)
    return response
  },

  // ── Sync product dari Odoo (Administrator / Manager / admin / Supervisor) ──
  async syncProducts() {
    const response = await api.post('/products/sync')
    return response
  },

  // ── Sync Product Catalog saja (Odoo Documents) -- tombol "Sync Catalog" ──
  async syncCatalog() {
    const response = await api.post('/products/sync-catalog')
    return response
  },

  async getSyncStatus() {
    const response = await api.get('/products/sync-status')
    return response
  },

  // ── Sync Product Population saja (product.population + foto/file) -- tombol "Sync Population" ──
  // Backend: App\Http\Controllers\Api\Mobile\ProductPopulation\ProductPopulationController
  // full = true -> tarik ulang semua & hapus yang sudah tidak ada di Odoo
  async syncPopulation(full = false) {
    const response = await api.post('/mobile/product-populations/sync', { full })
    return response
  },

  async getPopulationSyncStatus() {
    const response = await api.get('/mobile/product-populations/sync/status')
    return response
  },

  // ── Sync Expense (kategori + status expense + expense buatan Odoo) -- tombol "Sync Expense" ──
  // Backend: App\Http\Controllers\Api\Mobile\Expense\ExpenseApprovalController
  // full = true -> tarik semua expense & bereskan yang dihapus di Odoo
  async syncExpenses(full = false) {
    const response = await api.post('/mobile/expense-approvals/sync', { full })
    return response
  },

  async getExpenseSyncStatus() {
    const response = await api.get('/mobile/expense-approvals/sync/status')
    return response
  },
}