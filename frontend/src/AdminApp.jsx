import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Globe,
  Leaf,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ScanSearch,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react'
import { api } from './api/client'
import { formatPercent, formatUnixTime } from './utils/format'

const ADMIN_TOKEN_KEY = 'cropguard_admin_token'

const EVENT_LABELS = {
  library_search: { label: 'Library Search', bg: '#e0f2fe', text: '#075985', border: '#7dd3fc' },
  history_search: { label: 'History Search', bg: '#fef3c7', text: '#92400e', border: '#fcd34d' },
  chat_query: { label: 'AI Chat Query', bg: '#ede9fe', text: '#5b21b6', border: '#c4b5fd' },
  guide_view: { label: 'Guide Viewed', bg: '#dcfce7', text: '#166534', border: '#86efac' },
}

function summarizeUserAgent(ua) {
  if (!ua) return 'Unknown'
  const browser = ua.includes('Edg/')
    ? 'Edge'
    : ua.includes('Chrome/') && !ua.includes('Chromium')
      ? 'Chrome'
      : ua.includes('Firefox/')
        ? 'Firefox'
        : ua.includes('Safari/') && !ua.includes('Chrome/')
          ? 'Safari'
          : ua.includes('curl')
            ? 'curl'
            : 'Browser'

  const os = ua.includes('Mac OS X')
    ? 'macOS'
    : ua.includes('Windows')
      ? 'Windows'
      : ua.includes('Android')
        ? 'Android'
        : ua.includes('iPhone') || ua.includes('iPad')
          ? 'iOS'
          : ua.includes('Linux')
            ? 'Linux'
            : 'Other'

  return `${browser} · ${os}`
}

function formatMetadata(meta) {
  if (!meta || typeof meta !== 'object') return '—'
  const parts = []
  if (meta.crop && meta.crop !== 'ALL') parts.push(`crop: ${meta.crop}`)
  if (meta.status && meta.status !== 'ALL') parts.push(`status: ${meta.status}`)
  if (meta.matches !== undefined) parts.push(`matches: ${meta.matches}`)
  if (meta.intent) parts.push(`intent: ${meta.intent}`)
  if (meta.scan_id) parts.push(`scan #${meta.scan_id}`)
  if (meta.key) parts.push(meta.key)
  return parts.length > 0 ? parts.join(' · ') : '—'
}

export default function AdminApp() {
  const [token, setToken] = useState(() => localStorage.getItem(ADMIN_TOKEN_KEY) || '')
  const [adminUser, setAdminUser] = useState(null)
  const [bootstrapping, setBootstrapping] = useState(() => Boolean(localStorage.getItem(ADMIN_TOKEN_KEY)))

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState('')

  const [activeTab, setActiveTab] = useState('overview')
  const [loading, setLoading] = useState(false)
  const [actionError, setActionError] = useState('')

  const [overview, setOverview] = useState(null)
  const [visitsData, setVisitsData] = useState({ visits: [], unique_visitors: [] })
  const [visitViewMode, setVisitViewMode] = useState('log') // 'log' | 'unique'
  const [visitSearch, setVisitSearch] = useState('')
  const [visitPageFilter, setVisitPageFilter] = useState('ALL')
  const [visitModeFilter, setVisitModeFilter] = useState('ALL')

  const [searchesData, setSearchesData] = useState({ items: [], top_queries: [] })
  const [searchQueryFilter, setSearchQueryFilter] = useState('')
  const [searchTypeFilter, setSearchTypeFilter] = useState('ALL')

  const [usersList, setUsersList] = useState([])
  const [userSearch, setUserSearch] = useState('')

  const [scansList, setScansList] = useState([])
  const [scanSearch, setScanSearch] = useState('')
  const [scanStatusFilter, setScanStatusFilter] = useState('ALL')

  useEffect(() => {
    if (!token) {
      setAdminUser(null)
      setBootstrapping(false)
      return
    }
    let cancelled = false
    setBootstrapping(true)
    api
      .getAdminOverview(token)
      .then((res) => {
        if (!cancelled) {
          setAdminUser(res.admin)
          setOverview(res)
        }
      })
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem(ADMIN_TOKEN_KEY)
          setToken('')
          setAdminUser(null)
        }
      })
      .finally(() => {
        if (!cancelled) setBootstrapping(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  const loadAllData = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setActionError('')
    try {
      const [ov, vis, srch, usr, scn] = await Promise.all([
        api.getAdminOverview(token),
        api.getAdminVisits(token, {
          search: visitSearch,
          page: visitPageFilter === 'ALL' ? '' : visitPageFilter,
          sessionMode: visitModeFilter === 'ALL' ? '' : visitModeFilter,
        }),
        api.getAdminSearches(token, {
          search: searchQueryFilter,
          eventType: searchTypeFilter === 'ALL' ? '' : searchTypeFilter,
        }),
        api.getAdminUsers(token, { search: userSearch }),
        api.getAdminScans(token, {
          search: scanSearch,
          statusFilter: scanStatusFilter,
        }),
      ])
      setOverview(ov)
      setAdminUser(ov.admin)
      setVisitsData(vis)
      setSearchesData(srch)
      setUsersList(usr.users || [])
      setScansList(scn.scans || [])
    } catch (err) {
      setActionError(err.message || 'Failed to load admin data.')
    } finally {
      setLoading(false)
    }
  }, [
    token,
    visitSearch,
    visitPageFilter,
    visitModeFilter,
    searchQueryFilter,
    searchTypeFilter,
    userSearch,
    scanSearch,
    scanStatusFilter,
  ])

  useEffect(() => {
    if (adminUser && token) {
      loadAllData()
    }
  }, [adminUser, token, loadAllData])

  const handleLogin = async (e) => {
    e.preventDefault()
    setLoginError('')
    if (!email.trim() || !password) {
      setLoginError('Enter your administrator email and password.')
      return
    }
    setLoginLoading(true)
    try {
      const res = await api.adminLogin(email.trim(), password)
      localStorage.setItem(ADMIN_TOKEN_KEY, res.token)
      setToken(res.token)
      setAdminUser(res.user)
      setPassword('')
    } catch (err) {
      setLoginError(err.message || 'Admin sign in failed.')
    } finally {
      setLoginLoading(false)
    }
  }

  const handleSignOut = () => {
    localStorage.removeItem(ADMIN_TOKEN_KEY)
    setToken('')
    setAdminUser(null)
    setOverview(null)
  }

  const handleToggleUserStatus = async (userRow) => {
    setActionError('')
    try {
      await api.updateAdminUserStatus(token, userRow.id, !userRow.is_active)
      await loadAllData()
    } catch (err) {
      setActionError(err.message || 'Could not update user status.')
    }
  }

  const handleDeleteScan = async (scanId) => {
    setActionError('')
    try {
      await api.deleteAdminScan(token, scanId)
      await loadAllData()
    } catch (err) {
      setActionError(err.message || 'Could not delete scan.')
    }
  }

  const handleExport = async (dataset) => {
    setActionError('')
    try {
      await api.downloadAdminExport(token, dataset)
    } catch (err) {
      setActionError(err.message || 'Could not export CSV.')
    }
  }

  if (bootstrapping) {
    return (
      <div className="admin-boot">
        <div className="brand-icon-box">
          <ShieldCheck size={22} />
        </div>
        <div style={{ fontWeight: 700 }}>CropGuard Admin</div>
      </div>
    )
  }

  if (!adminUser) {
    return (
      <div className="admin-login-shell">
        <div className="admin-login-card">
          <div className="admin-login-header">
            <div className="brand-mark">
              <div className="brand-icon-box">
                <ShieldCheck size={22} />
              </div>
              <div>
                <div className="brand-title">CropGuard Admin</div>
                <div className="brand-subtitle" style={{ color: 'var(--text-muted)' }}>
                  Site Traffic, Search Insights & Operations
                </div>
              </div>
            </div>
            <a href="/" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none' }}>
              <ArrowLeft size={15} />
              <span>Main Site</span>
            </a>
          </div>

          <h1 style={{ margin: '18px 0 6px', fontSize: '1.45rem', fontWeight: 800 }}>
            Administrator Sign In
          </h1>
          <p style={{ margin: '0 0 20px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            Sign in with an administrator account to inspect site visitors, search logs, users, and scans.
          </p>

          {loginError && (
            <div className="alert-banner error" role="alert">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} noValidate>
            <div className="form-field">
              <label className="form-label" htmlFor="admin-email">
                Admin Email
              </label>
              <div className="input-wrap">
                <Mail size={17} className="input-icon" />
                <input
                  id="admin-email"
                  type="email"
                  className="form-input"
                  placeholder="Enter admin email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="admin-password">
                Password
              </label>
              <div className="input-wrap">
                <Lock size={17} className="input-icon" />
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input has-right"
                  placeholder="Enter admin password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="input-action-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={loginLoading}
              style={{ marginTop: 4 }}
            >
              {loginLoading && <Loader2 size={17} className="spinner" />}
              <span>{loginLoading ? 'Signing in...' : 'Open Admin Dashboard'}</span>
            </button>
          </form>
        </div>
      </div>
    )
  }

  const summary = overview?.summary || {}
  const topSearches = overview?.top_searches || []
  const topDiseases = overview?.top_diseases || []
  const topPages = overview?.top_pages || []
  const dailyActivity = overview?.daily_activity || []

  const maxSearchCount = topSearches.length > 0 ? Math.max(...topSearches.map((s) => s.count), 1) : 1
  const maxDiseaseCount = topDiseases.length > 0 ? Math.max(...topDiseases.map((d) => d.cases), 1) : 1

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-mark">
            <div className="brand-icon-box small">
              <ShieldCheck size={18} />
            </div>
            <div>
              <div className="brand-title" style={{ fontSize: '1.02rem' }}>
                CropGuard Admin
              </div>
              <div className="brand-subtitle" style={{ color: 'var(--text-muted)' }}>
                Site Control & Analytics
              </div>
            </div>
          </div>

          <nav className="topbar-nav" aria-label="Admin Navigation">
            <button
              type="button"
              className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              <BarChart3 size={16} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'visitors' ? 'active' : ''}`}
              onClick={() => setActiveTab('visitors')}
            >
              <Globe size={16} />
              <span>Visitors ({summary.unique_visitors ?? 0})</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'searches' ? 'active' : ''}`}
              onClick={() => setActiveTab('searches')}
            >
              <Search size={16} />
              <span>Searches & Chat</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveTab('users')}
            >
              <Users size={16} />
              <span>Users ({summary.total_users ?? 0})</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'more' ? 'active' : ''}`}
              onClick={() => setActiveTab('more')}
            >
              <ScanSearch size={16} />
              <span>Scans & Export</span>
            </button>
          </nav>

          <div className="topbar-right">
            <a href="/" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
              <Leaf size={15} />
              <span>Main Site</span>
            </a>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadAllData}
              disabled={loading}
              title="Refresh data"
            >
              <RefreshCw size={15} className={loading ? 'spinner' : ''} />
            </button>
            <div className="user-chip">
              <div className="user-avatar">A</div>
              <div className="user-meta">
                <span className="user-name">{adminUser.name}</span>
                <span className="user-sub">{adminUser.email}</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleSignOut}
                title="Sign Out"
                aria-label="Sign Out"
                style={{ padding: '5px 8px' }}
              >
                <LogOut size={15} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="main-content">
        {actionError && (
          <div className="alert-banner error" role="alert" style={{ marginBottom: 18 }}>
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{actionError}</span>
          </div>
        )}

        {activeTab === 'overview' && (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">Admin Overview</h1>
                <p className="page-subtitle">
                  Live visibility into who visits CropGuard, what users search or ask, and platform scan volume.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleExport('visits')}
              >
                <Download size={16} />
                <span>Export Visits CSV</span>
              </button>
            </div>

            <div className="admin-kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">Total Site Visits</div>
                <div className="kpi-value mono">{summary.total_visits ?? 0}</div>
                <div className="kpi-sub">{summary.visits_24h ?? 0} visits in last 24h</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Unique Visitors</div>
                <div className="kpi-value mono" style={{ color: 'var(--brand-primary)' }}>
                  {summary.unique_visitors ?? 0}
                </div>
                <div className="kpi-sub">Distinct browsers / devices</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Searches & Chat</div>
                <div className="kpi-value mono">
                  {(summary.total_searches ?? 0) + (summary.total_chats ?? 0)}
                </div>
                <div className="kpi-sub">
                  {summary.total_searches ?? 0} searches · {summary.total_chats ?? 0} AI chats
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Total Leaf Scans</div>
                <div className="kpi-value mono">{summary.total_scans ?? 0}</div>
                <div className="kpi-sub">
                  {summary.diseased_scans ?? 0} issues · {summary.healthy_scans ?? 0} healthy
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Registered Users</div>
                <div className="kpi-value mono">{summary.total_users ?? 0}</div>
                <div className="kpi-sub">{summary.active_users ?? 0} active accounts</div>
              </div>
            </div>

            <div className="analytics-grid" style={{ marginBottom: 20 }}>
              <div className="card">
                <h3 className="card-title">Top Search Keywords</h3>
                <p className="card-subtitle">Most frequent terms searched in Library and History.</p>
                {topSearches.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    No search terms recorded yet.
                  </p>
                ) : (
                  <div className="bar-list">
                    {topSearches.map((item) => (
                      <div key={item.term} className="bar-row">
                        <div className="bar-row-head">
                          <span>{item.term}</span>
                          <span className="mono">{item.count}</span>
                        </div>
                        <div className="bar-track">
                          <div
                            className="bar-fill"
                            style={{ width: `${Math.max(8, (item.count / maxSearchCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card">
                <h3 className="card-title">Top Scanned Diseases</h3>
                <p className="card-subtitle">Most detected conditions across all users and guests.</p>
                {topDiseases.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    No scans recorded yet.
                  </p>
                ) : (
                  <div className="bar-list">
                    {topDiseases.map((item) => (
                      <div key={item.name} className="bar-row">
                        <div className="bar-row-head">
                          <span>{item.name}</span>
                          <span className="mono">{item.cases}</span>
                        </div>
                        <div className="bar-track">
                          <div
                            className="bar-fill"
                            style={{
                              width: `${Math.max(8, (item.cases / maxDiseaseCount) * 100)}%`,
                              background: 'linear-gradient(90deg, #d97706, #b45309)',
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="analytics-grid">
              <div className="card">
                <h3 className="card-title">Most Visited Sections</h3>
                <p className="card-subtitle">Breakdown of page & tab visits.</p>
                {topPages.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    No visits recorded yet.
                  </p>
                ) : (
                  <div className="admin-pill-list">
                    {topPages.map((p) => (
                      <div key={p.page} className="admin-stat-row">
                        <span style={{ fontWeight: 600, textTransform: 'capitalize' }}>{p.page}</span>
                        <span className="mono" style={{ fontWeight: 700 }}>
                          {p.visits}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card">
                <h3 className="card-title">14-Day Daily Activity</h3>
                <p className="card-subtitle">Daily visits, searches/chats, and scans.</p>
                {dailyActivity.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    No daily activity recorded yet.
                  </p>
                ) : (
                  <div className="table-wrap" style={{ boxShadow: 'none' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Visits</th>
                          <th>Searches & Chat</th>
                          <th>Scans</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyActivity.map((d) => (
                          <tr key={d.day}>
                            <td className="mono" style={{ fontSize: '0.84rem' }}>
                              {d.day}
                            </td>
                            <td className="mono">{d.visits}</td>
                            <td className="mono">{d.activities}</td>
                            <td className="mono">{d.scans}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'visitors' && (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">Site Visitors & Traffic</h1>
                <p className="page-subtitle">
                  See who visited the site (signed-in users and guests), their IP, browser, language, and pages viewed.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <div className="auth-tabs" style={{ marginBottom: 0 }}>
                  <button
                    type="button"
                    className={`auth-tab ${visitViewMode === 'log' ? 'active' : ''}`}
                    onClick={() => setVisitViewMode('log')}
                  >
                    Visit Log
                  </button>
                  <button
                    type="button"
                    className={`auth-tab ${visitViewMode === 'unique' ? 'active' : ''}`}
                    onClick={() => setVisitViewMode('unique')}
                  >
                    Unique Visitors
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleExport('visits')}
                >
                  <Download size={16} />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            <div className="toolbar">
              <div className="search-box">
                <Search size={17} className="input-icon" style={{ top: 12 }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Filter by IP, visitor ID, user name/email, page, browser..."
                  value={visitSearch}
                  onChange={(e) => setVisitSearch(e.target.value)}
                />
              </div>

              <select
                className="select-input"
                value={visitPageFilter}
                onChange={(e) => setVisitPageFilter(e.target.value)}
              >
                <option value="ALL">All Pages</option>
                <option value="auth">Login / Auth Page</option>
                <option value="scanner">Scanner</option>
                <option value="chat">Leaf Chat</option>
                <option value="library">Disease Library</option>
                <option value="history">Scan History</option>
                <option value="analytics">Analytics</option>
              </select>

              <select
                className="select-input"
                value={visitModeFilter}
                onChange={(e) => setVisitModeFilter(e.target.value)}
              >
                <option value="ALL">All Visitors</option>
                <option value="user">Signed-in Users</option>
                <option value="guest">Guest Mode</option>
                <option value="auth_page">Auth Screen</option>
              </select>
            </div>

            {visitViewMode === 'log' ? (
              visitsData.visits.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', padding: 48 }}>
                  <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                    No visits match the current filters.
                  </p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Visitor</th>
                        <th>Page</th>
                        <th>Mode</th>
                        <th>IP Address</th>
                        <th>Device / Browser</th>
                        <th>Lang</th>
                        <th>Visited At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visitsData.visits.map((v) => (
                        <tr key={v.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>
                              {v.user_name || 'Guest Visitor'}
                            </div>
                            <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              {v.user_email || v.visitor_id.slice(0, 14)}
                            </div>
                          </td>
                          <td style={{ fontWeight: 600, textTransform: 'capitalize' }}>{v.page}</td>
                          <td>
                            <span className="admin-badge">{v.session_mode}</span>
                          </td>
                          <td className="mono" style={{ fontSize: '0.82rem' }}>
                            {v.ip_address}
                          </td>
                          <td title={v.user_agent} style={{ fontSize: '0.84rem' }}>
                            {summarizeUserAgent(v.user_agent)}
                          </td>
                          <td className="mono" style={{ fontSize: '0.8rem' }}>
                            {v.lang?.toUpperCase()}
                          </td>
                          <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                            {formatUnixTime(v.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : visitsData.unique_visitors.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: 48 }}>
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                  No unique visitors match the current filters.
                </p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Visitor ID</th>
                      <th>Latest Identity</th>
                      <th>IP Address</th>
                      <th>Device / Browser</th>
                      <th>Total Visits</th>
                      <th>Last Seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visitsData.unique_visitors.map((uv) => (
                      <tr key={uv.visitor_id}>
                        <td className="mono" style={{ fontSize: '0.8rem' }}>
                          {uv.visitor_id.slice(0, 18)}
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{uv.user_name || 'Guest'}</div>
                          <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {uv.user_email || uv.session_mode}
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: '0.82rem' }}>
                          {uv.ip_address}
                        </td>
                        <td title={uv.user_agent} style={{ fontSize: '0.84rem' }}>
                          {summarizeUserAgent(uv.user_agent)}
                        </td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {uv.visit_count}
                        </td>
                        <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          {formatUnixTime(uv.last_seen)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'searches' && (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">User Searches & AI Chat Logs</h1>
                <p className="page-subtitle">
                  Inspect what visitors search in the Disease Library, Scan History, Guides viewed, and Leaf Chat questions.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleExport('searches')}
              >
                <Download size={16} />
                <span>Export CSV</span>
              </button>
            </div>

            {searchesData.top_queries?.length > 0 && (
              <div className="card" style={{ marginBottom: 16, padding: 16 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  Popular Queries (click to filter)
                </div>
                <div className="chip-row">
                  {searchesData.top_queries.map((q) => (
                    <button
                      key={`${q.event_type}-${q.term}`}
                      type="button"
                      className="chip-btn"
                      onClick={() => setSearchQueryFilter(q.term)}
                    >
                      <span>{q.term}</span>
                      <span className="mono" style={{ opacity: 0.7 }}>
                        ({q.count})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="toolbar">
              <div className="search-box">
                <Search size={17} className="input-icon" style={{ top: 12 }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Search queries, chat messages, user email, or IP..."
                  value={searchQueryFilter}
                  onChange={(e) => setSearchQueryFilter(e.target.value)}
                />
              </div>

              <select
                className="select-input"
                value={searchTypeFilter}
                onChange={(e) => setSearchTypeFilter(e.target.value)}
              >
                <option value="ALL">All Activity Types</option>
                <option value="library_search">Library Searches</option>
                <option value="history_search">History Searches</option>
                <option value="chat_query">AI Chat Queries</option>
                <option value="guide_view">Disease Guides Viewed</option>
              </select>
            </div>

            {searchesData.items.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: 48 }}>
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                  No search or chat activity recorded yet.
                </p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Search / Prompt</th>
                      <th>Details</th>
                      <th>Visitor</th>
                      <th>IP</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {searchesData.items.map((item) => {
                      const badge = EVENT_LABELS[item.event_type] || {
                        label: item.event_type,
                        bg: '#f1f5f9',
                        text: '#334155',
                        border: '#cbd5e1',
                      }
                      return (
                        <tr key={item.id}>
                          <td>
                            <span
                              className="severity-pill"
                              style={{
                                backgroundColor: badge.bg,
                                color: badge.text,
                                borderColor: badge.border,
                                padding: '3px 9px',
                                fontSize: '0.75rem',
                              }}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td style={{ fontWeight: 600, maxWidth: 320 }}>{item.query}</td>
                          <td className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            {formatMetadata(item.metadata)}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{item.user_name || 'Guest'}</div>
                            <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              {item.user_email || item.visitor_id.slice(0, 12)}
                            </div>
                          </td>
                          <td className="mono" style={{ fontSize: '0.8rem' }}>
                            {item.ip_address}
                          </td>
                          <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                            {formatUnixTime(item.created_at)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'users' && (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">Registered Users & Access</h1>
                <p className="page-subtitle">
                  View registered accounts, activity counts, and enable or disable user access.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleExport('users')}
              >
                <Download size={16} />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="toolbar">
              <div className="search-box">
                <Search size={17} className="input-icon" style={{ top: 12 }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Search users by name, email, or role..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>User</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Scans</th>
                    <th>Visits</th>
                    <th>Searches</th>
                    <th>Joined</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        #{u.id}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{u.name}</div>
                        <div className="mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {u.email}
                        </div>
                      </td>
                      <td>
                        <span className={`admin-badge ${u.role === 'admin' ? 'admin-role' : ''}`}>
                          {u.role}
                        </span>
                      </td>
                      <td>
                        {u.is_active ? (
                          <span style={{ color: '#166534', fontWeight: 700, fontSize: '0.82rem' }}>
                            Active
                          </span>
                        ) : (
                          <span style={{ color: '#991b1b', fontWeight: 700, fontSize: '0.82rem' }}>
                            Disabled
                          </span>
                        )}
                      </td>
                      <td className="mono">{u.scan_count}</td>
                      <td className="mono">{u.visit_count}</td>
                      <td className="mono">{u.activity_count}</td>
                      <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        {formatUnixTime(u.created_at)}
                      </td>
                      <td>
                        {u.id === adminUser.id ? (
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Current Admin</span>
                        ) : (
                          <button
                            type="button"
                            className={`btn btn-sm ${u.is_active ? 'btn-outline' : 'btn-primary'}`}
                            onClick={() => handleToggleUserStatus(u)}
                          >
                            {u.is_active ? <UserX size={14} /> : <UserCheck size={14} />}
                            <span>{u.is_active ? 'Disable' : 'Activate'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'more' && (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">All Scans & Export Tools</h1>
                <p className="page-subtitle">
                  Audit every diagnosis across registered users and guests, remove invalid scans, or download CSV reports.
                </p>
              </div>
            </div>

            <div className="card" style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <h3 className="card-title" style={{ marginBottom: 2 }}>
                    <Activity size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    CSV Data Exports
                  </h3>
                  <p className="card-subtitle" style={{ marginBottom: 0 }}>
                    Download sanitized CSV spreadsheets for offline reporting.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('visits')}>
                    <Download size={14} />
                    <span>Visits CSV</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('searches')}>
                    <Download size={14} />
                    <span>Searches & Chat CSV</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('scans')}>
                    <Download size={14} />
                    <span>Scans CSV</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport('users')}>
                    <Download size={14} />
                    <span>Users CSV</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="toolbar">
              <div className="search-box">
                <Search size={17} className="input-icon" style={{ top: 12 }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Filter scans by crop, disease, label, or user..."
                  value={scanSearch}
                  onChange={(e) => setScanSearch(e.target.value)}
                />
              </div>

              <select
                className="select-input"
                value={scanStatusFilter}
                onChange={(e) => setScanStatusFilter(e.target.value)}
              >
                <option value="ALL">All Scan Results</option>
                <option value="ISSUE">Issues Detected</option>
                <option value="HEALTHY">Healthy Leaves</option>
              </select>
            </div>

            {scansList.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: 48 }}>
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                  No scans match your filter.
                </p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>User / Guest</th>
                      <th>Crop</th>
                      <th>Diagnosis</th>
                      <th>Status</th>
                      <th>Confidence</th>
                      <th>Scanned At</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scansList.map((s) => (
                      <tr key={s.id}>
                        <td className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          #{s.id}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{s.user_name || 'Guest'}</div>
                          <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {s.user_email || 'Unauthenticated'}
                          </div>
                        </td>
                        <td style={{ fontWeight: 700 }}>{s.crop}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{s.disease}</div>
                          <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {s.label}
                          </div>
                        </td>
                        <td>
                          {s.healthy ? (
                            <span
                              className="severity-pill"
                              style={{
                                backgroundColor: '#dcfce7',
                                color: '#166534',
                                borderColor: '#86efac',
                                padding: '3px 9px',
                                fontSize: '0.75rem',
                              }}
                            >
                              <CheckCircle2 size={12} />
                              <span>Healthy</span>
                            </span>
                          ) : (
                            <span
                              className="severity-pill"
                              style={{
                                backgroundColor: '#fef3c7',
                                color: '#92400e',
                                borderColor: '#fcd34d',
                                padding: '3px 9px',
                                fontSize: '0.75rem',
                              }}
                            >
                              Issue
                            </span>
                          )}
                        </td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {formatPercent(s.confidence)}
                        </td>
                        <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          {formatUnixTime(s.created_at)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ color: '#991b1b', borderColor: '#fecaca' }}
                            onClick={() => handleDeleteScan(s.id)}
                          >
                            <Trash2 size={14} />
                            <span>Delete</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}
