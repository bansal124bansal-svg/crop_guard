import { useState } from 'react'
import { AlertCircle, CheckCircle2, Clock, Info, Leaf, ShieldCheck } from 'lucide-react'
import { formatPercent, getSeverityTone } from '../utils/format'

export function DiseaseDetailContent({
  info,
  severityLabel,
  score,
  scanId,
  t,
}) {
  const [activeTab, setActiveTab] = useState('symptoms')

  if (!info) return null

  const tone = getSeverityTone(info.severity, info.healthy)
  const resolvedSeverity =
    severityLabel || t.severity[info.severity] || t.severity.moderate

  const tw = info.treatment_window || null

  const listItems =
    activeTab === 'symptoms'
      ? info.symptoms || []
      : activeTab === 'precautions'
        ? info.precautions || []
        : info.treatment || []

  return (
    <div>
      <div className="result-header">
        <div>
          <div className="crop-badge">
            <Leaf size={13} />
            <span>{info.crop}</span>
            {scanId ? (
              <span className="mono" style={{ opacity: 0.75 }}>
                • {t.scanner.scanSaved}
                {scanId}
              </span>
            ) : null}
          </div>
          <h3 className="result-title">{info.disease}</h3>
        </div>

        <span
          className="severity-pill"
          style={{
            backgroundColor: tone.bg,
            color: tone.text,
            borderColor: tone.border,
          }}
        >
          <span className="severity-dot" style={{ backgroundColor: tone.dot }} />
          {resolvedSeverity}
        </span>
      </div>

      {typeof score === 'number' && (
        <div className="metrics-row">
          <div className="metric-box">
            <div className="metric-label">{t.scanner.confidence}</div>
            <div className="metric-value mono">{formatPercent(score)}</div>
            <div className="confidence-track">
              <div
                className="confidence-fill"
                style={{ width: `${Math.min(100, Math.max(4, score * 100))}%` }}
              />
            </div>
          </div>
          <div className="metric-box">
            <div className="metric-label">{t.scanner.severity}</div>
            <div
              className="metric-value"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: tone.text,
                fontSize: '1rem',
                marginTop: 6,
              }}
            >
              {info.healthy ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
              <span>{info.healthy ? t.scanner.resultBadgeHealthy : resolvedSeverity}</span>
            </div>
          </div>
        </div>
      )}

      {tw && (
        <div
          className="treatment-window-banner"
          style={{
            backgroundColor: tone.bg,
            borderColor: tone.border,
            color: tone.text,
          }}
        >
          <div className="treatment-window-head">
            <span className="treatment-window-title">
              <Clock size={16} />
              <span>
                {info.healthy
                  ? tw.days_label
                  : `${t.scanner.treatWithinLabel}: ${tw.days_label}`}
              </span>
            </span>
            {!info.healthy && (
              <span className="treatment-window-tag">{t.scanner.spreadAlertTitle}</span>
            )}
          </div>
          <p className="treatment-window-desc">{tw.warning}</p>
          {tw.spread_note && (
            <p className="treatment-window-spread">{tw.spread_note}</p>
          )}
        </div>
      )}

      {info.agent && (
        <div className="summary-callout">
          <h4>
            <ShieldCheck size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            {t.scanner.agentSummary}
          </h4>
          <p>{info.agent}</p>
        </div>
      )}

      {info.cause && (
        <div
          style={{
            display: 'flex',
            gap: 10,
            padding: '10px 13px',
            borderRadius: 10,
            background: 'var(--bg-input)',
            border: '1px solid var(--border-color)',
            fontSize: '0.88rem',
            color: 'var(--text-secondary)',
          }}
        >
          <Info size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--brand-primary)' }} />
          <div>
            <strong style={{ color: 'var(--text-primary)' }}>{t.scanner.rootCause}: </strong>
            {info.cause}
          </div>
        </div>
      )}

      <div className="guide-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'symptoms'}
          className={`guide-tab ${activeTab === 'symptoms' ? 'active' : ''}`}
          onClick={() => setActiveTab('symptoms')}
        >
          {t.scanner.tabs.symptoms} ({(info.symptoms || []).length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'precautions'}
          className={`guide-tab ${activeTab === 'precautions' ? 'active' : ''}`}
          onClick={() => setActiveTab('precautions')}
        >
          {t.scanner.tabs.precautions} ({(info.precautions || []).length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'treatment'}
          className={`guide-tab ${activeTab === 'treatment' ? 'active' : ''}`}
          onClick={() => setActiveTab('treatment')}
        >
          {t.scanner.tabs.treatment} ({(info.treatment || []).length})
        </button>
      </div>

      <ul className="guide-list">
        {listItems.map((entry, idx) => (
          <li key={idx}>
            <span className="guide-bullet">{idx + 1}</span>
            <span>{entry}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
