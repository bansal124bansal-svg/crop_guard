export function LanguageToggle({ lang, onChange }) {
  return (
    <div className="lang-toggle" role="group" aria-label="Language">
      <button
        type="button"
        className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
        onClick={() => onChange('en')}
      >
        EN
      </button>
      <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', opacity: 0.55 }}>/</span>
      <button
        type="button"
        className={`lang-btn ${lang === 'hi' ? 'active' : ''}`}
        onClick={() => onChange('hi')}
      >
        हिंदी
      </button>
    </div>
  )
}
