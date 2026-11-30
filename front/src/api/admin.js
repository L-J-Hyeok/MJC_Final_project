import { request as apiRequest } from './client';

async function request(path, options) {
  try { return await apiRequest(path, options); }
  catch (error) {
    if (path.startsWith('/api/admin/') && (error.status === 401 || error.code === 'ADMIN_REQUIRED') && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('admin-access-lost', { detail: error.status }));
    }
    throw error;
  }
}

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value));
    }
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : '';
}

export async function fetchAdminSession() {
  return request('/api/admin/session');
}

export async function fetchAdminCandidates(filters = {}) {
  return request(`/api/admin/candidates${buildQuery(filters)}`);
}

export async function fetchAdminCandidateDetail(candidateId) {
  return request(`/api/admin/candidates/${encodeURIComponent(candidateId)}`);
}

export async function submitCandidateReview(candidateId, { action, reason }) {
  return request(`/api/admin/candidates/${encodeURIComponent(candidateId)}/review`, {
    method: 'POST',
    body: { action, reason },
  });
}

export async function registerAdminCandidate(candidateId, options = {}) {
  return request(`/api/admin/candidates/${encodeURIComponent(candidateId)}/register`, {
    method: 'POST',
    body: options,
  });
}

export async function fetchAdminOverview() {
  return request('/api/admin/overview');
}

export async function fetchAdminUsers(filters = {}) {
  return request(`/api/admin/users${buildQuery(filters)}`);
}

export async function deleteAdminUser(userId) {
  return request(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminAnnouncements(signal) {
  return request('/api/admin/announcements', { signal });
}

export async function createAdminAnnouncement(payload) {
  return request('/api/admin/announcements', {
    method: 'POST',
    body: payload,
  });
}

export async function toggleAdminAnnouncement(announcementId, active) {
  return request(`/api/admin/announcements/${encodeURIComponent(announcementId)}`, {
    method: 'PATCH',
    body: { active },
  });
}

export function updateAdminAnnouncement(id, body) {
  return request(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: 'PUT', body });
}

function editorialPath(channel, id) {
  return '/editorial/' + encodeURIComponent(channel) + (id ? '/' + encodeURIComponent(id) : '');
}

export const fetchEditorial = (channel, id, signal) => request('/api' + editorialPath(channel, id), { signal });
export const fetchNewsPhotos = signal => request('/api/editorial/news-photos', { signal });
export const fetchAdminEditorial = (channel, signal) => request('/api/admin' + editorialPath(channel), { signal });
export const saveAdminEditorial = (channel, body, id) => request('/api/admin' + editorialPath(channel, id), {
  method: id ? 'PUT' : 'POST', body,
});
export const deleteAdminEditorial = (channel, id) => request('/api/admin' + editorialPath(channel, id), { method: 'DELETE' });

export async function deleteAdminAnnouncement(announcementId) {
  return request(`/api/admin/announcements/${encodeURIComponent(announcementId)}`, {
    method: 'DELETE',
  });
}

export async function recordAdminPriceSnapshot(payload) {
  return request('/api/admin/price-snapshot', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchPublicAnnouncements(signal) {
  return request('/api/announcements', { signal });
}

export async function fetchSnapshotTargets(category) {
  const res = await request(`/api/admin/price-targets?category=${encodeURIComponent(category)}`);
  return Array.isArray(res?.data) ? res.data : [];
}
export const fetchMenu = () => request('/api/navigation-settings')
export const saveMenu = visible => request('/api/admin/navigation-settings', { method: 'PUT', body: { visible } })
export const fetchActivity = days => request('/api/admin/activity?days=' + days)
export const menuOptions = [
  { to: '/recommend', label: 'AI 제품 추천' },
  { to: '/compare', label: '제품 스펙 비교' },
  { to: '/upgrade', label: '업그레이드' },
  { to: '/pc', label: '조립 PC · PC-FIT', badge: '준비 중' }
]
