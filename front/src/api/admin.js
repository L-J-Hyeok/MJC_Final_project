import { request } from './client';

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

export async function fetchAdminAnnouncements() {
  return request('/api/admin/announcements');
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

export async function fetchPublicAnnouncements() {
  return request('/api/announcements');
}

export async function fetchSnapshotTargets(category) {
  const res = await request(`/api/admin/price-targets?category=${encodeURIComponent(category)}`);
  return Array.isArray(res?.data) ? res.data : [];
}
