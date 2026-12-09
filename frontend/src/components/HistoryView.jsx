import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  LogIn,
  RefreshCw,
  ScanSearch,
  Search,
} from 'lucide-react'
import { api } from '../api/client'
import { findGuideForScan, formatPercent, formatUnixTime } from '../utils/format'
import { GuideModal } from './GuideModal'

export function HistoryView({
  history,
  diseasesMap,
  loading,
  lang,
  token = null,
  user,
  t,
  onRefresh,
  onOpenScanner,
  onRequireLogin,
}) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [selectedGuide, setSelectedGuide] = useState(null)
  const lastLoggedQueryRef = useRef('')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (history || []).filter((item) => {
      if (statusFilter === 'HEALTHY' && !item.healthy) return false
      if (statusFilter === 'ISSUE' && item.healthy) return false
      if (!q) return true
      const text = [
        item.crop,
        item.disease,
        item.localized_crop,
        item.localized_disease,
        item.label,
      ]
        .join(' ')
        .toLowerCase()
      return text.includes(q)
    })
  }, [history, search, statusFilter])

  const openGuide = (scan) => {
    const found = findGuideForScan(scan, diseasesMap)
    if (found) {
      setSelectedGuide(found)
      api.trackSearch(
        {
          eventType: 'guide_view',
          query: `${found.crop || scan.crop} — ${found.disease || scan.disease}`,
          metadata: { scan_id: scan.id, label: scan.label },
          lang,
        },
        token
      )
    }
  }

  useEffect(() => {
    const q = search.trim()
    if (q.length < 2) return
    const sig = `${q}|${statusFilter}`
    if (lastLoggedQueryRef.current === sig) return
    const timer = setTimeout(() => {
      lastLoggedQueryRef.current = sig
      api.trackSearch(
        {
          eventType: 'history_search',
          query: q,
          metadata: { status: statusFilter, matches: filtered.length },
          lang,
        },
        token
      )
    }, 650)
    return () => clearTimeout(timer)
  }, [search, statusFilter, filtered.length, lang, token])

  if (!user) {
    return (
      <div>
        <div className="page-header">
          <div>
            <h1 className="page-title">{t.history.title}</h1>
            <p className="page-subtitle">{t.auth.gateHistoryDesc}</p>
          </div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 52 }}>
          <h3 style={{ margin: '0 0 8px' }}>{t.auth.gateHistoryTitle}</h3>
          <p style={{ margin: '0 0 20px', color: 'var(--text-secondary)' }}>
            {t.auth.gateHistoryDesc}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => onRequireLogin?.()}>
            <LogIn size={17} />
            <span>{t.auth.signInPrompt}</span>
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.history.title}</h1>
          <p className="page-subtitle">
            {user ? t.history.subtitleSignedIn : t.history.subtitleGuest}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={16} className={loading ? 'spinner' : ''} />
          <span>{t.history.refresh}</span>
        </button>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={17} className="input-icon" style={{ top: 12 }} />
          <input
            type="text"
            className="form-input"
            placeholder={t.history.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select-input"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">{t.history.allResults}</option>
          <option value="ISSUE">{t.history.onlyIssues}</option>
          <option value="HEALTHY">{t.history.onlyHealthy}</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 52 }}>
          <h3 style={{ margin: '0 0 6px' }}>{t.history.emptyTitle}</h3>
          <p style={{ margin: '0 0 18px', color: 'var(--text-secondary)' }}>
            {t.history.emptyDesc}
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenScanner}>
            <ScanSearch size={17} />
            <span>{t.history.goToScanner}</span>
          </button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>{t.history.colCrop}</th>
                <th>{t.history.colDiagnosis}</th>
                <th>{t.history.colStatus}</th>
                <th>{t.history.colConfidence}</th>
                <th>{t.history.colTime}</th>
                <th>{t.history.colAction}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const guide = findGuideForScan(item, diseasesMap)
                return (
                  <tr key={item.id}>
                    <td className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      #{item.id}
                    </td>
                    <td style={{ fontWeight: 700 }}>{item.localized_crop || item.crop}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {item.localized_disease || item.disease}
                      </div>
                      <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {item.label}
                      </div>
                    </td>
                    <td>
                      {item.healthy ? (
                        <span
                          className="severity-pill"
                          style={{
                            backgroundColor: '#dcefe5',
                            color: '#14533c',
                            borderColor: '#a5d4bc',
                            padding: '4px 10px',
                            fontSize: '0.78rem',
                          }}
                        >
                          <CheckCircle2 size={13} />
                          <span>{t.history.healthyStatus}</span>
                        </span>
                      ) : (
                        <span
                          className="severity-pill"
                          style={{
                            backgroundColor: '#f5ecd4',
                            color: '#7c4a12',
                            borderColor: '#e2ca8e',
                            padding: '4px 10px',
                            fontSize: '0.78rem',
                          }}
                        >
                          <AlertTriangle size={13} />
                          <span>{t.history.issueStatus}</span>
                        </span>
                      )}
                    </td>
                    <td style={{ minWidth: 130 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div
                          className="confidence-track"
                          style={{ marginTop: 0, flex: 1, height: 6 }}
                        >
                          <div
                            className="confidence-fill"
                            style={{ width: `${Math.min(100, (item.confidence || 0) * 100)}%` }}
                          />
                        </div>
                        <span className="mono" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                          {formatPercent(item.confidence)}
                        </span>
                      </div>
                    </td>
                    <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      {formatUnixTime(item.created_at, lang)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => openGuide(item)}
                        disabled={!guide}
                      >
                        <BookOpen size={14} />
                        <span>{t.history.viewGuide}</span>
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <GuideModal guide={selectedGuide} onClose={() => setSelectedGuide(null)} t={t} />
    </div>
  )
}
