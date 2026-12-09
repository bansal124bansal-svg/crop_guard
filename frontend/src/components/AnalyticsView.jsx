import { useMemo } from 'react'
import { Activity, AlertTriangle, BarChart3, CheckCircle2, Leaf, LogIn, RefreshCw } from 'lucide-react'

export function AnalyticsView({ history, stats, loading, user, t, onRefresh, onRequireLogin }) {
  const summary = useMemo(() => {
    const items = history || []
    const total = items.length
    const healthyCount = items.filter((s) => s.healthy).length
    const diseasedCount = total - healthyCount
    const healthyRate = total > 0 ? Math.round((healthyCount / total) * 100) : 0
    const distinctCrops = new Set(items.map((s) => s.crop).filter(Boolean)).size
    return { total, healthyCount, diseasedCount, healthyRate, distinctCrops }
  }, [history])

  const maxCases = useMemo(() => {
    if (!stats || stats.length === 0) return 1
    return Math.max(...stats.map((s) => s.cases || 0), 1)
  }, [stats])

  if (!user) {
    return (
      <div>
        <div className="page-header">
          <div>
            <h1 className="page-title">{t.analytics.title}</h1>
            <p className="page-subtitle">{t.auth.gateAnalyticsDesc}</p>
          </div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 52 }}>
          <h3 style={{ margin: '0 0 8px' }}>{t.auth.gateAnalyticsTitle}</h3>
          <p style={{ margin: '0 0 20px', color: 'var(--text-secondary)' }}>
            {t.auth.gateAnalyticsDesc}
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
          <h1 className="page-title">{t.analytics.title}</h1>
          <p className="page-subtitle">{t.analytics.subtitle}</p>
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

      <div className="kpi-grid">
        <div className="kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
            <span className="metric-label">{t.analytics.totalScans}</span>
            <Activity size={17} color="var(--brand-primary)" />
          </div>
          <div className="kpi-value mono">{summary.total}</div>
        </div>

        <div className="kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
            <span className="metric-label">{t.analytics.healthyRate}</span>
            <CheckCircle2 size={17} color="#10b981" />
          </div>
          <div className="kpi-value mono" style={{ color: '#065f46' }}>
            {summary.healthyRate}%
          </div>
        </div>

        <div className="kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
            <span className="metric-label">{t.analytics.activeIssues}</span>
            <AlertTriangle size={17} color="#d97706" />
          </div>
          <div className="kpi-value mono" style={{ color: '#b45309' }}>
            {summary.diseasedCount}
          </div>
        </div>

        <div className="kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
            <span className="metric-label">{t.analytics.cropsChecked}</span>
            <Leaf size={17} color="var(--brand-primary)" />
          </div>
          <div className="kpi-value mono">{summary.distinctCrops}</div>
        </div>
      </div>

      <div className="analytics-grid">
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <BarChart3 size={19} color="var(--brand-primary)" />
            <h3 style={{ margin: 0, fontSize: '1.1rem' }}>{t.analytics.topDiseasesTitle}</h3>
          </div>
          <p style={{ margin: '0 0 22px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            {t.analytics.topDiseasesSubtitle}
          </p>

          {!stats || stats.length === 0 ? (
            <div
              style={{
                padding: '32px 20px',
                textAlign: 'center',
                background: 'var(--bg-page)',
                borderRadius: 12,
                border: '1px dashed var(--border-strong)',
              }}
            >
              <h4 style={{ margin: '0 0 6px' }}>{t.analytics.noDiseaseStatsTitle}</h4>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                {t.analytics.noDiseaseStatsDesc}
              </p>
            </div>
          ) : (
            <div>
              {stats.map((row) => {
                const widthPct = Math.round(((row.cases || 0) / maxCases) * 100)
                return (
                  <div className="stat-bar-row" key={row.key || row.name}>
                    <div className="stat-bar-head">
                      <span>{row.name}</span>
                      <span className="mono" style={{ color: 'var(--brand-primary-hover)' }}>
                        {row.cases}{' '}
                        {row.cases === 1 ? t.analytics.caseSingle : t.analytics.casesSuffix}
                      </span>
                    </div>
                    <div className="stat-bar-track">
                      <div
                        className="stat-bar-fill"
                        style={{ width: `${Math.max(8, widthPct)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ margin: '0 0 18px', fontSize: '1.1rem' }}>
            {t.analytics.recentBreakdownTitle}
          </h3>

          <div style={{ display: 'grid', gap: 14 }}>
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: '#dcefe5',
                border: '1px solid #a5d4bc',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#14533c' }}>
                  {t.analytics.healthyLabel}
                </div>
                <div className="mono" style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f3f2d' }}>
                  {summary.healthyCount}
                </div>
              </div>
              <CheckCircle2 size={26} color="#158058" />
            </div>

            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: '#f5ecd4',
                border: '1px solid #e2ca8e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#7c4a12' }}>
                  {t.analytics.diseasedLabel}
                </div>
                <div className="mono" style={{ fontSize: '1.5rem', fontWeight: 800, color: '#5c360b' }}>
                  {summary.diseasedCount}
                </div>
              </div>
              <AlertTriangle size={26} color="#c97c18" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
