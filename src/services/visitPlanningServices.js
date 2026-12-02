import api from './api'

// ── Halaman "Visit Planning" (manager / admin) -- API Visit yang sama dengan aplikasi ──
export const visitPlanningServices = {
  plannableSales()                       { return api.get('/mobile/visits/plannable-sales') },
  customers(salesId, search = '')        { return api.get('/mobile/visits/plannable-customers', { params: { sales_id: salesId, search: search || undefined } }) },
  // params: { sales_id, from, to, status?, search? }
  list(params)                           { return api.get('/mobile/visits', { params }) },
  calendar(params)                       { return api.get('/mobile/visits/calendar', { params }) },
  formOptions(partnerId)                 { return api.get('/mobile/visits/form-options', { params: { partner_id: partnerId } }) },
  detail(id)                             { return api.get(`/mobile/visits/${id}`) },
  // payload: { sales_id, partner_id, planned_at, planned_end_at?, visit_type, branch_id?, contact_id?, agendas[] }
  create(payload)                        { return api.post('/mobile/visits', payload) },
  // payload sama seperti create, tanpa partner_id & sales_id (Visit Plan berstatus New saja)
  update(id, payload)                    { return api.put(`/mobile/visits/${id}`, payload) },
  cancel(id, remark, rescheduleDate=null){ return api.post(`/mobile/visits/${id}/cancel`, { remark, reschedule_date: rescheduleDate || undefined }) },
}