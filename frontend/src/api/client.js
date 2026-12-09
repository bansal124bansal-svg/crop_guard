const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const VISITOR_KEY = 'cropguard_visitor_id'

export function getVisitorId() {
  try {
    let id = localStorage.getItem(VISITOR_KEY)
    if (!id) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `v-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      localStorage.setItem(VISITOR_KEY, id)
    }
    return id
  } catch {
    return 'anonymous'
  }
}

function buildUrl(path, params) {
  const query = new URLSearchParams()
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        query.set(key, String(value))
      }
    })
  }
  const qs = query.toString()
  return `${API_BASE}${path}${qs ? `?${qs}` : ''}`
}

async function request(path, { method = 'GET', params, headers = {}, body, token } = {}) {
  const finalHeaders = {
    'X-Visitor-Id': getVisitorId(),
    ...headers,
  }
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`
  }

  let res
  try {
    res = await fetch(buildUrl(path, params), {
      method,
      headers: finalHeaders,
      body,
    })
  } catch {
    throw new Error(
      'Unable to reach the CropGuard backend server. Make sure FastAPI is running on port 8000.'
    )
  }

  const contentType = res.headers.get('content-type') || ''
  const data = contentType.includes('application/json') ? await res.json() : await res.text()

  if (!res.ok) {
    let message = `Request failed (${res.status})`
    if (data && typeof data === 'object') {
      if (typeof data.detail === 'string') {
        message = data.detail
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        message = data.detail.map((err) => err.msg || String(err)).join(', ')
      }
    } else if (typeof data === 'string' && data.trim()) {
      message = data
    }
    const err = new Error(message)
    err.status = res.status
    throw err
  }

  return data
}

export const api = {
  getHealth() {
    return request('/health')
  },

  login(email, password, lang = 'en') {
    return request('/api/auth/login', {
      method: 'POST',
      params: { lang },
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  },

  register(name, email, password, lang = 'en') {
    return request('/api/auth/register', {
      method: 'POST',
      params: { lang },
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    })
  },

  getMe(token) {
    return request('/api/auth/me', { token })
  },

  getDiseases(lang = 'en') {
    return request('/api/diseases', { params: { lang } })
  },

  predictLeaf(file, lang = 'en', token = null) {
    const formData = new FormData()
    formData.append('file', file)
    return request('/api/predict', {
      method: 'POST',
      params: { lang },
      body: formData,
      token,
    })
  },

  chat(message, lang = 'en', scanContext = null, token = null) {
    return request('/api/chat', {
      method: 'POST',
      params: { lang },
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        scan_context: scanContext || null,
      }),
      token,
    })
  },

  chatDiagnose(file, message = '', lang = 'en', token = null) {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('message', message || '')
    return request('/api/chat/diagnose', {
      method: 'POST',
      params: { lang },
      body: formData,
      token,
    })
  },

  getHistory(lang = 'en', limit = 40, token = null) {
    return request('/api/history', {
      params: { lang, limit },
      token,
    })
  },

  getStats(lang = 'en', token = null) {
    return request('/api/stats', {
      params: { lang },
      token,
    })
  },

  trackVisit({ page, sessionMode = 'guest', lang = 'en', referrer = '' }, token = null) {
    return request('/api/track/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page,
        session_mode: sessionMode,
        lang,
        visitor_id: getVisitorId(),
        referrer,
      }),
      token,
    }).catch(() => null)
  },

  trackSearch({ eventType = 'library_search', query, metadata = {}, lang = 'en' }, token = null) {
    if (!query || !query.trim()) return Promise.resolve(null)
    return request('/api/track/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_type: eventType,
        query: query.trim(),
        metadata,
        lang,
        visitor_id: getVisitorId(),
      }),
      token,
    }).catch(() => null)
  },

  adminLogin(email, password) {
    return request('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  },

  getAdminOverview(token) {
    return request('/api/admin/overview', { token })
  },

  getAdminVisits(token, { search = '', page = '', sessionMode = '', limit = 150 } = {}) {
    return request('/api/admin/visits', {
      params: { search, page, session_mode: sessionMode, limit },
      token,
    })
  },

  getAdminSearches(token, { search = '', eventType = '', limit = 150 } = {}) {
    return request('/api/admin/searches', {
      params: { search, event_type: eventType, limit },
      token,
    })
  },

  getAdminUsers(token, { search = '', limit = 150 } = {}) {
    return request('/api/admin/users', {
      params: { search, limit },
      token,
    })
  },

  updateAdminUserStatus(token, userId, isActive) {
    return request(`/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: isActive }),
      token,
    })
  },

  getAdminScans(token, { search = '', statusFilter = 'ALL', limit = 150 } = {}) {
    return request('/api/admin/scans', {
      params: { search, status_filter: statusFilter, limit },
      token,
    })
  },

  deleteAdminScan(token, scanId) {
    return request(`/api/admin/scans/${scanId}`, {
      method: 'DELETE',
      token,
    })
  },

  async downloadAdminExport(token, dataset) {
    const res = await fetch(buildUrl('/api/admin/export', { dataset }), {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Visitor-Id': getVisitorId(),
      },
    })
    if (!res.ok) {
      throw new Error(`Export failed (${res.status})`)
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `cropguard-${dataset}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  },
}
