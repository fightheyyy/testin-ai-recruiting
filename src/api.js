const API_BASE =
  typeof window !== 'undefined' && window.location.pathname.startsWith('/testinDemo')
    ? '/testinDemo'
    : '';

async function request(url, options = {}) {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: options.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

export const api = {
  bootstrap: () => request('/api/bootstrap'),
  resetDemo: () => request('/api/reset', { method: 'POST' }),
  saveConfig: (payload) => request('/api/config', { method: 'POST', body: JSON.stringify(payload) }),
  updateJd: (id, payload) => request(`/api/jds/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  ingestMockBatch: () => request('/api/ingest/mock-batch', { method: 'POST' }),
  ingestResumeFile: (formData) => request('/api/ingest/resume', { method: 'POST', body: formData }),
  ingestResumeText: (payload) => request('/api/ingest/resume', { method: 'POST', body: JSON.stringify(payload) }),
  advanceCandidate: (id, payload) =>
    request(`/api/candidates/${id}/advance`, { method: 'POST', body: JSON.stringify(payload) }),
  recoverCandidate: (id, targetJdId) =>
    request(`/api/candidates/${id}/recover`, {
      method: 'POST',
      body: JSON.stringify({ target_jd_id: targetJdId }),
    }),
  confirmArchiveBatch: (candidateIds) =>
    request('/api/candidates/confirm-archive-batch', {
      method: 'POST',
      body: JSON.stringify({ candidate_ids: candidateIds }),
    }),
  triggerEmailAction: (emailId, selectedValue) =>
    request(`/api/emails/${emailId}/candidate-action`, {
      method: 'POST',
      body: JSON.stringify({ selected_value: selectedValue }),
    }),
  sendWeComMessage: (sender, content) =>
    request('/api/wecom/send', { method: 'POST', body: JSON.stringify({ sender, content }) }),
  undoWeComUpdate: (msgId) => request(`/api/wecom/undo/${msgId}`, { method: 'POST' }),
  runOverdueCron: () => request('/api/cron/check-overdue', { method: 'POST' }),
  generateBriefing: () => request('/api/ai/briefing', { method: 'POST' }),
  askAiCopilot: (question) =>
    request('/api/ai/ask', { method: 'POST', body: JSON.stringify({ question }) }),
};
