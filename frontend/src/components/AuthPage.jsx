import { useState } from 'react'
import { AlertCircle, Eye, EyeOff, Leaf, Loader2 } from 'lucide-react'
import { api } from '../api/client'
import { LanguageToggle } from './LanguageToggle'

export function AuthPage({ lang, onLangChange, t, onAuthenticated, onGuest }) {
  const [mode, setMode] = useState('login') // 'login' | 'register'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const switchMode = (nextMode) => {
    setMode(nextMode)
    setError('')
  }

  const validate = () => {
    if (mode === 'register' && name.trim().length < 2) {
      return t.auth.validationName
    }
    const cleanEmail = email.trim()
    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      return t.auth.validationEmail
    }
    if (mode === 'register' && password.length < 8) {
      return t.auth.validationPassword
    }
    if (mode === 'login' && password.length < 1) {
      return t.auth.validationPassword
    }
    return ''
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const validationError = validate()
    if (validationError) {
      setError(validationError)
      return
    }

    setError('')
    setLoading(true)
    try {
      const result =
        mode === 'login'
          ? await api.login(email.trim(), password, lang)
          : await api.register(name.trim(), email.trim(), password, lang)
      onAuthenticated(result.token, result.user)
    } catch (err) {
      setError(err.message || 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-hero">
        <div className="auth-hero-top">
          <div className="brand-mark">
            <div className="brand-icon-box">
              <Leaf size={18} strokeWidth={2.2} />
            </div>
            <div className="brand-title">{t.brandName}</div>
          </div>

          <LanguageToggle lang={lang} onChange={onLangChange} />
        </div>

        <div className="auth-hero-visual" aria-hidden="true">
          <svg
            viewBox="0 0 240 240"
            className="auth-radar-svg"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <radialGradient id="leafGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#2b6e66" stopOpacity="0.12" />
                <stop offset="100%" stopColor="#2b6e66" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx="120" cy="120" r="96" fill="url(#leafGlow)" stroke="#cfdcd7" strokeWidth="1.5" />
            <path
              d="M 103 25.5 A 96 96 0 0 1 154 30.2"
              stroke="#2b6e66"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d="M 155 85 C 122 83 90 107 85 155 C 133 150 157 118 155 85 Z"
              fill="#3d8a7e"
            />
            <line
              x1="82"
              y1="158"
              x2="138"
              y2="102"
              stroke="#e6f1ef"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle
              cx="128"
              cy="115"
              r="14"
              stroke="#d97706"
              strokeWidth="2"
              strokeDasharray="3.5 3.5"
            />
          </svg>
        </div>

        <div className="auth-hero-copy">
          <h1 className="auth-hero-title">{t.auth.heroTitle}</h1>
          <p className="auth-hero-subtitle">{t.auth.heroSubtitle}</p>

          <div className="hero-chip-row">
            <span className="hero-chip">{t.auth.feature1Title}</span>
            <span className="hero-chip">{t.auth.feature2Title}</span>
            <span className="hero-chip">{t.auth.feature3Title}</span>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchMode('login')}
            >
              {t.auth.signInTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchMode('register')}
            >
              {t.auth.registerTab}
            </button>
          </div>

          <h2>{mode === 'login' ? t.auth.signInTitle : t.auth.registerTitle}</h2>
          <p className="auth-card-subtitle">
            {mode === 'login' ? t.auth.signInSubtitle : t.auth.registerSubtitle}
          </p>

          {error && (
            <div className="alert-banner error" role="alert">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            {mode === 'register' && (
              <div className="form-field">
                <label className="form-label" htmlFor="auth-name">
                  {t.auth.nameLabel}
                </label>
                <div className="input-wrap">
                  <input
                    id="auth-name"
                    type="text"
                    className="form-input no-icon"
                    placeholder={t.auth.namePlaceholder}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    required
                  />
                </div>
              </div>
            )}

            <div className="form-field">
              <label className="form-label" htmlFor="auth-email">
                {t.auth.emailLabel}
              </label>
              <div className="input-wrap">
                <input
                  id="auth-email"
                  type="email"
                  className="form-input no-icon"
                  placeholder={t.auth.emailPlaceholder}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="auth-password">
                {t.auth.passwordLabel}
              </label>
              <div className="input-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input no-icon has-right"
                  placeholder={t.auth.passwordPlaceholder}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
                <button
                  type="button"
                  className="input-action-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={loading}
              style={{ marginTop: 6 }}
            >
              {loading && <Loader2 size={16} className="spinner" />}
              <span>
                {loading
                  ? mode === 'login'
                    ? t.auth.signingIn
                    : t.auth.registering
                  : mode === 'login'
                    ? t.auth.signInButton
                    : t.auth.registerButton}
              </span>
            </button>
          </form>

          <div className="guest-link-wrap">
            <button type="button" className="guest-link-btn" onClick={onGuest}>
              {t.auth.continueGuest}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
