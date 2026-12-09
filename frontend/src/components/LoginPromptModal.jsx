import { useEffect, useState } from 'react'
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail, ShieldAlert, User, X } from 'lucide-react'
import { api } from '../api/client'

export function LoginPromptModal({ open, onClose, lang, t, onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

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
      onClose()
    } catch (err) {
      setError(err.message || 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.auth.gateModalTitle}
    >
      <div
        className="modal-panel"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--brand-primary)', fontWeight: 700, fontSize: '0.88rem' }}>
            <ShieldAlert size={18} />
            <span>{t.auth.guestLabel}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label={t.library.closeGuide}
          >
            <X size={18} />
          </button>
        </div>

        <h2 style={{ margin: '0 0 6px', fontSize: '1.3rem', fontWeight: 800 }}>
          {t.auth.gateModalTitle}
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {t.auth.gateModalDesc}
        </p>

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

        {error && (
          <div className="alert-banner error" role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          {mode === 'register' && (
            <div className="form-field">
              <label className="form-label" htmlFor="modal-auth-name">
                {t.auth.nameLabel}
              </label>
              <div className="input-wrap">
                <User size={17} className="input-icon" />
                <input
                  id="modal-auth-name"
                  type="text"
                  className="form-input"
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
            <label className="form-label" htmlFor="modal-auth-email">
              {t.auth.emailLabel}
            </label>
            <div className="input-wrap">
              <Mail size={17} className="input-icon" />
              <input
                id="modal-auth-email"
                type="email"
                className="form-input"
                placeholder={t.auth.emailPlaceholder}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="modal-auth-password">
              {t.auth.passwordLabel}
            </label>
            <div className="input-wrap">
              <Lock size={17} className="input-icon" />
              <input
                id="modal-auth-password"
                type={showPassword ? 'text' : 'password'}
                className="form-input has-right"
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
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-full"
            disabled={loading}
            style={{ marginTop: 4 }}
          >
            {loading && <Loader2 size={17} className="spinner" />}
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
      </div>
    </div>
  )
}
