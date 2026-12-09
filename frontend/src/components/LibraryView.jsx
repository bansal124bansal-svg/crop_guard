import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Leaf, Search } from 'lucide-react'
import { api } from '../api/client'
import { getSeverityTone } from '../utils/format'
import { GuideModal } from './GuideModal'

export function LibraryView({ diseasesMap, loading, lang = 'en', token = null, t }) {
  const [search, setSearch] = useState('')
  const [selectedCrop, setSelectedCrop] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL') // ALL | DISEASED | HEALTHY
  const [activeGuide, setActiveGuide] = useState(null)
  const lastLoggedQueryRef = useRef('')

  const entries = useMemo(() => {
    if (!diseasesMap) return []
    return Object.entries(diseasesMap).map(([key, info]) => ({ key, ...info }))
  }, [diseasesMap])

  const crops = useMemo(() => {
    const unique = Array.from(new Set(entries.map((item) => item.crop).filter(Boolean)))
    return unique.sort((a, b) => a.localeCompare(b))
  }, [entries])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return entries.filter((item) => {
      if (selectedCrop !== 'ALL' && item.crop !== selectedCrop) return false
      if (statusFilter === 'DISEASED' && item.healthy) return false
      if (statusFilter === 'HEALTHY' && !item.healthy) return false
      if (!q) return true
      const haystack = [
        item.key,
        item.crop,
        item.disease,
        item.cause,
        item.agent,
        ...(item.symptoms || []),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [entries, search, selectedCrop, statusFilter])

  const resetFilters = () => {
    setSearch('')
    setSelectedCrop('ALL')
    setStatusFilter('ALL')
  }

  useEffect(() => {
    const q = search.trim()
    if (q.length < 2) return
    const sig = `${q}|${selectedCrop}|${statusFilter}`
    if (lastLoggedQueryRef.current === sig) return
    const timer = setTimeout(() => {
      lastLoggedQueryRef.current = sig
      api.trackSearch(
        {
          eventType: 'library_search',
          query: q,
          metadata: { crop: selectedCrop, status: statusFilter, matches: filtered.length },
          lang,
        },
        token
      )
    }, 650)
    return () => clearTimeout(timer)
  }, [search, selectedCrop, statusFilter, filtered.length, lang, token])

  const openGuideItem = (item) => {
    setActiveGuide(item)
    api.trackSearch(
      {
        eventType: 'guide_view',
        query: `${item.crop} — ${item.disease}`,
        metadata: { key: item.key, healthy: Boolean(item.healthy) },
        lang,
      },
      token
    )
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.library.title}</h1>
          <p className="page-subtitle">{t.library.subtitle}</p>
        </div>
        <div
          className="status-pill"
          style={{ fontWeight: 700, color: 'var(--brand-primary-hover)' }}
        >
          <BookOpen size={15} />
          <span>
            {t.library.showingCount} {filtered.length} {t.library.ofCount} {entries.length}{' '}
            {t.library.entries}
          </span>
        </div>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={17} className="input-icon" style={{ top: 12 }} />
          <input
            type="text"
            className="form-input"
            placeholder={t.library.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select-input"
          value={selectedCrop}
          onChange={(e) => setSelectedCrop(e.target.value)}
          aria-label="Filter by crop"
        >
          <option value="ALL">{t.library.cropAll}</option>
          {crops.map((crop) => (
            <option key={crop} value={crop}>
              {crop}
            </option>
          ))}
        </select>

        <select
          className="select-input"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="ALL">{t.library.filterAll}</option>
          <option value="DISEASED">{t.library.filterDiseased}</option>
          <option value="HEALTHY">{t.library.filterHealthy}</option>
        </select>
      </div>

      {loading ? (
        <div className="card" style={{ textAlign: 'center', padding: 48 }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Loading...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 48 }}>
          <h3 style={{ margin: '0 0 6px' }}>{t.library.emptyTitle}</h3>
          <p style={{ margin: '0 0 18px', color: 'var(--text-secondary)' }}>
            {t.library.emptyDesc}
          </p>
          <button type="button" className="btn btn-secondary" onClick={resetFilters}>
            {t.library.resetFilters}
          </button>
        </div>
      ) : (
        <div className="library-grid">
          {filtered.map((item) => {
            const tone = getSeverityTone(item.severity, item.healthy)
            const sevLabel = t.severity[item.severity] || t.severity.moderate
            return (
              <button
                key={item.key}
                type="button"
                className="disease-card"
                onClick={() => openGuideItem(item)}
              >
                <div>
                  <div className="disease-card-top">
                    <span className="crop-badge" style={{ marginBottom: 0 }}>
                      <Leaf size={12} />
                      <span>{item.crop}</span>
                    </span>
                    <span
                      className="severity-pill"
                      style={{
                        backgroundColor: tone.bg,
                        color: tone.text,
                        borderColor: tone.border,
                        padding: '3px 9px',
                        fontSize: '0.74rem',
                      }}
                    >
                      <span className="severity-dot" style={{ backgroundColor: tone.dot }} />
                      {sevLabel}
                    </span>
                  </div>
                  <h3>{item.disease}</h3>
                  <p>{item.agent || item.cause}</p>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.78rem',
                    color: 'var(--text-muted)',
                    paddingTop: 10,
                    borderTop: '1px solid var(--border-color)',
                  }}
                >
                  <span>
                    {(item.symptoms || []).length} {t.scanner.tabs.symptoms}
                  </span>
                  <span style={{ color: 'var(--brand-primary)', fontWeight: 700 }}>
                    {t.history.viewGuide} →
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}

      <GuideModal guide={activeGuide} onClose={() => setActiveGuide(null)} t={t} />
    </div>
  )
}
