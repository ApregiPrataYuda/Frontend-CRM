import api from './api'

// ── Halaman "Approvals" (web) -- memakai API yang sama dengan aplikasi Android ──
// Hak akses (atasan hanya melihat bawahannya) ditentukan backend.
export const approvalCenterServices = {
  // Customer baru
  customerList(status = 'pending')      { return api.get('/mobile/customer-approvals', { params: { status } }) },
  customerDetail(id)                    { return api.get(`/mobile/customer-approvals/${id}`) },
  customerApprove(id, aliasName = null) { return api.post(`/mobile/customer-approvals/${id}/approve`, aliasName ? { alias_name: aliasName } : {}) },
  customerReject(id, reason)            { return api.post(`/mobile/customer-approvals/${id}/reject`, { reason }) },

  // Pin lokasi
  locationList(status = 'pending')      { return api.get('/mobile/location-approvals', { params: { status } }) },
  locationDetail(id)                    { return api.get(`/mobile/location-approvals/${id}`) },
  locationApprove(id)                   { return api.post(`/mobile/location-approvals/${id}/approve`) },
  locationReject(id, reason)            { return api.post(`/mobile/location-approvals/${id}/reject`, { reason }) },

  // Sales: diskon & credit limit   type: discount | credit_limit
  salesList(type, status = 'pending')   { return api.get('/mobile/sales/approvals', { params: { type, status } }) },
  salesDetail(id)                       { return api.get(`/mobile/sales/approvals/${id}`) },
  salesApprove(id, approvedLimit = null){ return api.post(`/mobile/sales/approvals/${id}/approve`, approvedLimit ? { approved_limit: approvedLimit } : {}) },
  salesReject(id, reason)               { return api.post(`/mobile/sales/approvals/${id}/reject`, { reason }) },

  // Expense   params: { status, search, sales_id, category_id, page, per_page }
  expenseList(params = {})              { return api.get('/mobile/expense-approvals', { params }) },
  expenseSalesOptions()                 { return api.get('/mobile/expense-approvals/options/sales') },
  expenseDetail(id)                     { return api.get(`/mobile/expense-approvals/${id}`) },
  expenseApprove(ids)                   { return api.post('/mobile/expense-approvals/approve', { ids }) },
  expenseReject(ids, reason)            { return api.post('/mobile/expense-approvals/reject', { ids, reason }) },
  expenseRetry(id)                      { return api.post(`/mobile/expense-approvals/${id}/retry`) },
}