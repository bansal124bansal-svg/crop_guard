import { useCallback, useEffect, useRef, useState } from 'react'
import { Leaf, LogIn, LogOut } from 'lucide-react'
import { api } from './api/client'
import { AuthPage } from './components/AuthPage'
import { AnalyticsView } from './components/AnalyticsView'
import { ChatView } from './components/ChatView'
import { HealthBadge } from './components/HealthBadge'
import { HistoryView } from './components/HistoryView'
import { LanguageToggle } from './components/LanguageToggle'
import { LibraryView } from './components/LibraryView'
import { LoginPromptModal } from './components/LoginPromptModal'
import { ScannerView } from './components/ScannerView'
import { TRANSLATIONS } from './i18n/translations'

const TOKEN_KEY = 'cropguard_token'
const LANG_KEY = 'cropguard_lang'

export default function App() {
  const [lang, setLang] = useState(() => localStorage.getItem(LANG_KEY) || 'en')
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '')
  const [user, setUser] = useState(null)
  const [guestMode, setGuestMode] = useState(false)
  const [authBootstrapping, setAuthBootstrapping] = useState(() => Boolean(localStorage.getItem(TOKEN_KEY)))

  const [activeTab, setActiveTab] = useState('scanner')
  const [activeLeaf, setActiveLeaf] = useState(null)
  const [health, setHealth] = useState(null)
  const [checkingHealth, setCheckingHealth] = useState(true)

  const [diseasesMap, setDiseasesMap] = useState({})
  const [diseasesLoading, setDiseasesLoading] = useState(false)

  const [history, setHistory] = useState([])
  const [stats, setStats] = useState([])
  const [dataLoading, setDataLoading] = useState(false)
  const [loginPromptOpen, setLoginPromptOpen] = useState(false)
  const lastTrackedVisitRef = useRef('')

  const t = TRANSLATIONS[lang] || TRANSLATIONS.en

  const handleLangChange = (nextLang) => {
    setLang(nextLang)
    localStorage.setItem(LANG_KEY, nextLang)
  }

  const refreshHealth = useCallback(async () => {
    setCheckingHealth(true)
    try {
      const res = await api.getHealth()
      setHealth(res)
    } catch {
      setHealth(null)
    } finally {
      setCheckingHealth(false)
    }
  }, [])

  // Check API health on mount
  useEffect(() => {
    refreshHealth()
  }, [refreshHealth])

  // Verify persisted token via /api/auth/me
  useEffect(() => {
    if (!token) {
      setUser(null)
      setAuthBootstrapping(false)
      return
    }
    let cancelled = false
    setAuthBootstrapping(true)
    api
      .getMe(token)
      .then((res) => {
        if (!cancelled) {
          setUser(res.user)
          setGuestMode(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_KEY)
          setToken('')
          setUser(null)
        }
      })
      .finally(() => {
        if (!cancelled) setAuthBootstrapping(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  const loadCatalog = useCallback(async () => {
    setDiseasesLoading(true)
    try {
      const res = await api.getDiseases(lang)
      setDiseasesMap(res.diseases || {})
    } catch {
      // Keep previous catalog if offline
    } finally {
      setDiseasesLoading(false)
    }
  }, [lang])

  const loadUserRecords = useCallback(async () => {
    if (!user || !token) return
    setDataLoading(true)
    try {
      const [histRes, statsRes] = await Promise.all([
        api.getHistory(lang, 60, token),
        api.getStats(lang, token),
      ])
      setHistory(histRes.items || [])
      setStats(statsRes.stats || [])
    } catch {
      // Non-fatal if backend is temporarily unreachable
    } finally {
      setDataLoading(false)
    }
  }, [lang, token, user])

  useEffect(() => {
    if (user || guestMode) {
      loadCatalog()
      loadUserRecords()
    }
  }, [user, guestMode, loadCatalog, loadUserRecords])

  // Record site and tab visits for analytics
  useEffect(() => {
    if (authBootstrapping) return
    const page = !user && !guestMode ? 'auth' : activeTab
    const sessionMode = user ? 'user' : guestMode ? 'guest' : 'auth_page'
    const key = `${page}:${sessionMode}:${user?.id || 0}`
    if (lastTrackedVisitRef.current === key) return
    lastTrackedVisitRef.current = key
    api.trackVisit(
      {
        page,
        sessionMode,
        lang,
        referrer: typeof document !== 'undefined' ? document.referrer || '' : '',
      },
      token || null
    )
  }, [authBootstrapping, user, guestMode, activeTab, lang, token])

  const handleAuthenticated = (newToken, newUser) => {
    const wasOnAuthPage = !user && !guestMode
    localStorage.setItem(TOKEN_KEY, newToken)
    setToken(newToken)
    setUser(newUser)
    setGuestMode(false)
    setLoginPromptOpen(false)
    if (wasOnAuthPage) {
      setActiveTab('scanner')
    }
  }

  const handleSignOut = () => {
    localStorage.removeItem(TOKEN_KEY)
    setToken('')
    setUser(null)
    setGuestMode(false)
    setHistory([])
    setStats([])
    handleSetActiveLeaf(null)
  }

  const handleScanComplete = () => {
    loadUserRecords()
    refreshHealth()
  }

  const handleSetActiveLeaf = useCallback((nextLeaf) => {
    setActiveLeaf((prev) => {
      if (prev?.ownedUrl) {
        URL.revokeObjectURL(prev.ownedUrl)
      }
      return nextLeaf
    })
  }, [])

  const handleChatAboutLeaf = useCallback(
    (result, file) => {
      const ownedUrl = file ? URL.createObjectURL(file) : ''
      handleSetActiveLeaf({
        contextId: `scanner-${result?.scan_id || Date.now()}-${Date.now()}`,
        source: 'scanner',
        result,
        previewUrl: ownedUrl,
        ownedUrl,
        fileName: file?.name || '',
      })
      setActiveTab('chat')
    },
    [handleSetActiveLeaf]
  )

  if (authBootstrapping) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column',
          gap: 12,
          color: 'var(--text-secondary)',
        }}
      >
        <div className="brand-icon-box">
          <Leaf size={22} />
        </div>
        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{t.brandName}</div>
      </div>
    )
  }

  if (!user && !guestMode) {
    return (
      <AuthPage
        lang={lang}
        onLangChange={handleLangChange}
        health={health}
        checkingHealth={checkingHealth}
        t={t}
        onAuthenticated={handleAuthenticated}
        onGuest={() => setGuestMode(true)}
      />
    )
  }

  const userInitial = (user?.name || 'G').trim().charAt(0).toUpperCase()

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-mark">
            <div className="brand-icon-box small">
              <Leaf size={16} strokeWidth={2.2} />
            </div>
            <div className="brand-title">{t.brandName}</div>
          </div>

          <nav className="topbar-nav" aria-label="Primary">
            <button
              type="button"
              className={`nav-item ${activeTab === 'scanner' ? 'active' : ''}`}
              onClick={() => setActiveTab('scanner')}
            >
              {t.nav.scanner}
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
            >
              {t.nav.chat}
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'library' ? 'active' : ''}`}
              onClick={() => setActiveTab('library')}
            >
              {t.nav.library}
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              {t.nav.history}
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveTab('analytics')}
            >
              {t.nav.analytics}
            </button>
          </nav>

          <div className="topbar-right">
            <div className="topbar-meta-group">
              <HealthBadge health={health} checking={checkingHealth} t={t} compact />
              <span className="topbar-sep">·</span>
              <LanguageToggle lang={lang} onChange={handleLangChange} />
            </div>

            {user ? (
              <div className="user-chip">
                <div className="user-avatar">{userInitial}</div>
                <div className="user-meta">
                  <span className="user-name">{user.name}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleSignOut}
                  title={t.auth.signOut}
                  aria-label={t.auth.signOut}
                  style={{ padding: '4px 6px' }}
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-pill btn-sm"
                onClick={() => setLoginPromptOpen(true)}
              >
                <LogIn size={14} />
                <span>{t.auth.signInPrompt}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main-content">
        {activeTab === 'scanner' && (
          <ScannerView
            lang={lang}
            token={token || null}
            t={t}
            onScanComplete={handleScanComplete}
            onChatAboutLeaf={handleChatAboutLeaf}
            onRequireLogin={() => setLoginPromptOpen(true)}
          />
        )}

        <div style={{ display: activeTab === 'chat' ? 'block' : 'none' }}>
          <ChatView
            lang={lang}
            token={token || null}
            t={t}
            activeLeaf={activeLeaf}
            onSetActiveLeaf={handleSetActiveLeaf}
            history={history}
            diseasesMap={diseasesMap}
            onScanComplete={handleScanComplete}
            onRequireLogin={() => setLoginPromptOpen(true)}
          />
        </div>

        {activeTab === 'library' && (
          <LibraryView
            diseasesMap={diseasesMap}
            loading={diseasesLoading}
            lang={lang}
            token={token || null}
            t={t}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            history={history}
            diseasesMap={diseasesMap}
            loading={dataLoading}
            lang={lang}
            token={token || null}
            user={user}
            t={t}
            onRefresh={loadUserRecords}
            onOpenScanner={() => setActiveTab('scanner')}
            onRequireLogin={() => setLoginPromptOpen(true)}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            history={history}
            stats={stats}
            loading={dataLoading}
            user={user}
            t={t}
            onRefresh={loadUserRecords}
            onRequireLogin={() => setLoginPromptOpen(true)}
          />
        )}
      </main>

      <LoginPromptModal
        open={loginPromptOpen}
        onClose={() => setLoginPromptOpen(false)}
        lang={lang}
        t={t}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  )
}
