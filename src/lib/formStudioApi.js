import { api } from './api'

const data = (r) => r.data.data
const whole = (r) => r.data // { success, message, data } - for actions that show a message

export const formStudioApi = {
  status: () => api.get('/form-studio/status').then(data),
  authUrl: () => api.get('/form-studio/google/auth-url').then(data),
  disconnect: () => api.delete('/form-studio/google').then(whole),
  diagnose: () => api.post('/form-studio/google/diagnose').then(data),

  getSettings: () => api.get('/form-studio/settings').then(data),
  saveSettings: (payload) => api.put('/form-studio/settings', payload).then(whole),

  listForms: () => api.get('/form-studio/forms').then(data),
  analyze: (jdText) => api.post('/form-studio/forms/analyze', { jdText }).then(data),
  createForm: (jd) => api.post('/form-studio/forms', { jd }).then(whole),
  importForm: (formRef, markExistingAsSent) =>
    api.post('/form-studio/forms/import', { formRef, markExistingAsSent }).then(whole),
  getForm: (id) => api.get(`/form-studio/forms/${id}`).then(data),
  removeForm: (id) => api.delete(`/form-studio/forms/${id}`).then(whole),

  checkNow: (id) => api.post(`/form-studio/forms/${id}/check`).then(data),
  toggleAuto: (id) => api.post(`/form-studio/forms/${id}/toggle`).then(whole),
  testEmail: (id) => api.post(`/form-studio/forms/${id}/test-email`).then(whole),
  grantEditors: (id, access = 'editor', emails = '') =>
    api.post(`/form-studio/forms/${id}/grant-editors`, { access, emails }).then(whole),
  saveReminder: (id, payload) => api.put(`/form-studio/forms/${id}/reminder`, payload).then(whole),
  sendReminders: (id, mode) => api.post(`/form-studio/forms/${id}/reminders/send`, { mode }).then(data),
  jobStatus: (id, kind) => api.get(`/form-studio/forms/${id}/jobs/${kind}`).then(data),
}
