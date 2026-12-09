import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Camera,
  Clock,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Upload,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { formatPercent, getSeverityTone } from '../utils/format'

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const LOW_CONFIDENCE_THRESHOLD = 0.55

function getRiskMeta(severity, healthy, t) {
  if (healthy || severity === 'none') {
    return {
      label: t.severity.none,
      color: '#10b981',
      pct: 12,
    }
  }
  switch (severity) {
    case 'urgent':
      return { label: t.severity.urgent, color: '#dc2626', pct: 92 }
    case 'high':
      return { label: t.severity.high, color: '#ea580c', pct: 74 }
    case 'moderate':
      return { label: t.severity.moderate, color: '#d97706', pct: 52 }
    case 'low':
    default:
      return { label: t.severity.low, color: '#0284c7', pct: 28 }
  }
}

export function ScannerView({ lang, token, t, onScanComplete, onChatAboutLeaf, onRequireLogin }) {
  const inputRef = useRef(null)
  const cameraInputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const [selectedFile, setSelectedFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [dragging, setDragging] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [activeCandidateIdx, setActiveCandidateIdx] = useState(0)
  const [guideTab, setGuideTab] = useState('treatment')

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setCameraActive(false)
  }

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
      }
    }
  }, [])

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
    }
  }, [cameraActive])

  const handleFile = (file) => {
    if (!file) return
    if (file.size === 0) {
      setError(t.scanner.invalidFileType)
      return
    }
    const validMime = ALLOWED_TYPES.includes(file.type)
    const validExt = /\.(png|jpe?g|webp)$/i.test(file.name)
    if (!validMime && !validExt) {
      setError(t.scanner.invalidFileType)
      return
    }
    stopCameraStream()
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setSelectedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setError('')
    setResult(null)
    setActiveCandidateIdx(0)
    setGuideTab('treatment')
  }

  const startCamera = async () => {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraInputRef.current?.click()
      return
    }
    try {
      stopCameraStream()
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      streamRef.current = stream
      setCameraActive(true)
    } catch (err) {
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setError(t.scanner.cameraDenied)
      } else {
        cameraInputRef.current?.click()
      }
    }
  }

  const captureFromCamera = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    canvas.toBlob(
      (blob) => {
        if (!blob) return
        const captured = new File([blob], `leaf-capture-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        })
        handleFile(captured)
      },
      'image/jpeg',
      0.92
    )
  }

  const clearSelection = () => {
    stopCameraStream()
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setSelectedFile(null)
    setPreviewUrl('')
    setResult(null)
    setError('')
    setActiveCandidateIdx(0)
    if (inputRef.current) inputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  const handleAnalyze = async () => {
    if (!token) {
      setResult(null)
      onRequireLogin?.()
      return
    }
    if (!selectedFile || selectedFile.size === 0) {
      setError(t.scanner.invalidFileType)
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const data = await api.predictLeaf(selectedFile, lang, token)
      setResult(data)
      setActiveCandidateIdx(0)
      setGuideTab('treatment')
      onScanComplete?.()
    } catch (err) {
      setResult(null)
      if (err.status === 401) {
        onRequireLogin?.()
      }
      setError(err.message || 'Prediction failed.')
    } finally {
      setLoading(false)
    }
  }

  const activeCandidate = result?.ranked?.[activeCandidateIdx] || result?.top || null
  const info = activeCandidate?.info || null
  const score = activeCandidate?.score
  const topScore = result?.top?.score
  const isLowConfidence =
    Boolean(result?.low_confidence) ||
    (typeof topScore === 'number' && topScore < LOW_CONFIDENCE_THRESHOLD)

  const radius = 28
  const circumference = 2 * Math.PI * radius
  const confidencePct = typeof score === 'number' ? Math.min(100, Math.max(0, score * 100)) : 0
  const dashOffset = circumference - (confidencePct / 100) * circumference
  const ringColor = isLowConfidence ? '#d97706' : info?.healthy ? '#10b981' : '#2b6e66'

  const tone = info ? getSeverityTone(info.severity, info.healthy) : null
  const resolvedSeverity = info
    ? activeCandidate?.severity_label || t.severity[info.severity] || t.severity.moderate
    : ''

  const riskMeta = info
    ? getRiskMeta(info.severity, info.healthy, t)
    : { label: '—', color: '#768a7d', pct: 0 }

  const tw = info?.treatment_window || null
  const guideItems =
    guideTab === 'symptoms'
      ? info?.symptoms || []
      : guideTab === 'precautions'
        ? info?.precautions || []
        : info?.treatment || []

  const badgeText = cameraActive
    ? t.scanner.useCamera
    : activeCandidate
      ? `${info?.healthy ? t.scanner.healthyBadge : t.scanner.lesionDetectedBadge}${
          result?.scan_id ? ` · SCAN #${result.scan_id}` : ''
        }`
      : previewUrl
        ? t.scanner.loadedBadge
        : t.scanner.readyBadge

  return (
    <div className="bento-scanner">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {!token && (
        <div className="alert-banner info" style={{ marginBottom: 0 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t.auth.gateBanner}</span>
        </div>
      )}

      {error && (
        <div className="alert-banner error" style={{ marginBottom: 0 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Top Bento Row: Viewport | Confidence | Closest Match */}
      <div className="bento-top-row">
        <section
          className={`viewport-card ${activeCandidate ? 'has-result' : ''} ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            handleFile(e.dataTransfer.files?.[0])
          }}
        >
          {cameraActive ? (
            <video ref={videoRef} autoPlay playsInline muted className="viewport-media" />
          ) : previewUrl ? (
            <img src={previewUrl} alt="Leaf sample" className="viewport-media contain" />
          ) : null}

          {(cameraActive || previewUrl) && <div className="viewport-scrim" />}

          {previewUrl && activeCandidate && !cameraActive && (
            <div className="viewport-reticle" aria-hidden="true">
              <div className="viewport-reticle-ring" />
            </div>
          )}

          <div className="viewport-top">
            <span className="viewport-badge">{badgeText}</span>

            {(previewUrl || cameraActive) && (
              <button
                type="button"
                className="btn btn-outline btn-pill btn-sm"
                onClick={cameraActive ? stopCameraStream : clearSelection}
                disabled={loading}
                aria-label={t.scanner.clearFile}
                title={t.scanner.clearFile}
                style={{ padding: '5px 8px' }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {!cameraActive && !previewUrl && (
            <div
              className="viewport-center-empty"
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click()
              }}
            >
              <div className="viewport-empty-ring">
                <Upload size={22} />
              </div>
              <h3>{t.scanner.dropTitle}</h3>
              <p>{t.scanner.dropHint}</p>
            </div>
          )}

          <div className="viewport-bottom">
            {cameraActive ? (
              <div className="viewport-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-pill"
                  onClick={captureFromCamera}
                >
                  <Camera size={15} />
                  <span>{t.scanner.capturePhoto}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-pill"
                  onClick={stopCameraStream}
                >
                  <span>{t.scanner.cancelCamera}</span>
                </button>
              </div>
            ) : !previewUrl ? (
              <div className="viewport-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-pill"
                  onClick={() => inputRef.current?.click()}
                >
                  <ImageIcon size={15} />
                  <span>{t.scanner.chooseFile}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-pill"
                  onClick={startCamera}
                >
                  <Camera size={15} />
                  <span>{t.scanner.useCamera}</span>
                </button>
              </div>
            ) : (
              <div className="viewport-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-pill"
                  onClick={handleAnalyze}
                  disabled={loading || !selectedFile}
                >
                  {loading && <Loader2 size={15} className="spinner" />}
                  <span>{loading ? t.scanner.analyzing : t.scanner.analyzeButton}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-pill"
                  onClick={() => inputRef.current?.click()}
                  disabled={loading}
                >
                  <span>{t.scanner.retakePhoto}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-pill"
                  onClick={startCamera}
                  disabled={loading}
                  aria-label={t.scanner.useCamera}
                  title={t.scanner.useCamera}
                  style={{ padding: '10px 12px' }}
                >
                  <Camera size={15} />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Confidence Card */}
        <section className="bento-card">
          <div>
            <div className="micro-label">{t.scanner.confidence}</div>
            {activeCandidate ? (
              <div className="confidence-row">
                <div className="confidence-ring-wrap">
                  <svg width="68" height="68" viewBox="0 0 68 68">
                    <circle
                      cx="34"
                      cy="34"
                      r={radius}
                      fill="none"
                      stroke="#d0dcd5"
                      strokeWidth="5.5"
                    />
                    <circle
                      cx="34"
                      cy="34"
                      r={radius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 34 34)"
                    />
                  </svg>
                  <span className="confidence-ring-text">{formatPercent(score)}</span>
                </div>
                <div className={`confidence-note ${isLowConfidence ? 'warn' : ''}`}>
                  {isLowConfidence ? t.scanner.lowConfidenceDesc : t.scanner.highConfidenceDesc}
                </div>
              </div>
            ) : (
              <div className="confidence-row">
                <div className="confidence-ring-wrap">
                  <svg width="68" height="68" viewBox="0 0 68 68">
                    <circle
                      cx="34"
                      cy="34"
                      r={radius}
                      fill="none"
                      stroke="#d0dcd5"
                      strokeWidth="5.5"
                    />
                  </svg>
                  <span className="confidence-ring-text" style={{ color: 'var(--text-muted)' }}>
                    —
                  </span>
                </div>
                <div className="confidence-note">{t.scanner.readyDesc}</div>
              </div>
            )}
          </div>

          {activeCandidate && onChatAboutLeaf && (
            <button
              type="button"
              className="btn btn-secondary btn-pill btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => onChatAboutLeaf(result, selectedFile)}
            >
              <MessageSquareText size={14} />
              <span>{t.scanner.askInChat}</span>
            </button>
          )}
        </section>

        {/* Closest Match Card */}
        <section className="bento-card">
          <div>
            <div className="bento-card-head">
              <div className="micro-label">
                {info?.crop
                  ? `${t.scanner.closestMatch} · ${info.crop}`
                  : t.scanner.closestMatch}
              </div>
              {info && tone && (
                <span
                  className="severity-pill"
                  style={{
                    backgroundColor: tone.bg,
                    color: tone.text,
                    borderColor: tone.border,
                    padding: '3px 9px',
                    fontSize: '0.72rem',
                  }}
                >
                  <span className="severity-dot" style={{ backgroundColor: tone.dot }} />
                  {resolvedSeverity}
                </span>
              )}
            </div>

            {info ? (
              <>
                <h2 className="match-title">{info.disease}</h2>
                {info.agent && <p className="match-desc">{info.agent}</p>}
                {info.cause && (
                  <p className="match-desc" style={{ marginTop: 8, color: 'var(--text-muted)' }}>
                    <strong style={{ color: 'var(--text-secondary)' }}>
                      {t.scanner.rootCause}:{' '}
                    </strong>
                    {info.cause}
                  </p>
                )}
              </>
            ) : (
              <>
                <h2 className="match-title" style={{ color: 'var(--text-muted)' }}>
                  {t.scanner.readyTitle}
                </h2>
                <p className="match-desc">{t.scanner.tip1}</p>
              </>
            )}
          </div>

          {result?.ranked && result.ranked.length > 1 && (
            <div className="candidate-pills-row">
              {result.ranked.map((cand, idx) => (
                <button
                  key={cand.label + idx}
                  type="button"
                  className={`candidate-mini-pill ${idx === activeCandidateIdx ? 'active' : ''}`}
                  onClick={() => setActiveCandidateIdx(idx)}
                >
                  <span className="mono">#{idx + 1}</span>
                  <span>{cand.info?.disease || cand.label}</span>
                  <span className="mono">{formatPercent(cand.score)}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Bento Row: Treatment Plan | Spread & Treatment Window */}
      <div className="bento-bottom-row">
        <section className="bento-card">
          <div className="treatment-head">
            <div className="micro-label">
              {guideTab === 'symptoms'
                ? t.scanner.tabs.symptoms
                : guideTab === 'precautions'
                  ? t.scanner.tabs.precautions
                  : t.scanner.tabs.treatment}
            </div>

            {info && (
              <div className="subtle-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={guideTab === 'treatment'}
                  className={`subtle-tab ${guideTab === 'treatment' ? 'active' : ''}`}
                  onClick={() => setGuideTab('treatment')}
                >
                  {t.scanner.tabs.treatment} ({(info.treatment || []).length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={guideTab === 'symptoms'}
                  className={`subtle-tab ${guideTab === 'symptoms' ? 'active' : ''}`}
                  onClick={() => setGuideTab('symptoms')}
                >
                  {t.scanner.tabs.symptoms} ({(info.symptoms || []).length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={guideTab === 'precautions'}
                  className={`subtle-tab ${guideTab === 'precautions' ? 'active' : ''}`}
                  onClick={() => setGuideTab('precautions')}
                >
                  {t.scanner.tabs.precautions} ({(info.precautions || []).length})
                </button>
              </div>
            )}
          </div>

          {info && guideItems.length > 0 ? (
            <div className="treatment-steps-grid">
              {guideItems.slice(0, 6).map((step, idx) => (
                <div key={idx} className="treatment-step-card">
                  <div className="treatment-step-num">
                    {String(idx + 1).padStart(2, '0')}
                  </div>
                  <p className="treatment-step-text">{step}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="treatment-steps-grid">
              {[t.scanner.tip1, t.scanner.tip2, t.scanner.tip3].map((tip, idx) => (
                <div key={idx} className="treatment-step-card">
                  <div className="treatment-step-num">
                    {String(idx + 1).padStart(2, '0')}
                  </div>
                  <p className="treatment-step-text" style={{ color: 'var(--text-secondary)' }}>
                    {tip}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bento-card">
          <div>
            <div className="bento-card-head">
              <div className="micro-label">{t.scanner.spreadRisk}</div>
              {tw && tone && (
                <span
                  className="treat-window-pill"
                  style={{
                    backgroundColor: tone.bg,
                    color: tone.text,
                    borderColor: tone.border,
                  }}
                >
                  <Clock size={13} />
                  <span>
                    {info?.healthy
                      ? tw.days_label
                      : `${t.scanner.treatWithinLabel}: ${tw.days_label}`}
                  </span>
                </span>
              )}
            </div>

            <div className="spread-risk-value" style={{ color: riskMeta.color }}>
              {riskMeta.label}
            </div>
            <div className="spread-track">
              <div
                className="spread-fill"
                style={{
                  width: `${riskMeta.pct}%`,
                  backgroundColor: riskMeta.color,
                }}
              />
            </div>

            {tw ? (
              <div
                className="spread-warning-box"
                style={
                  tone
                    ? {
                        borderColor: tone.border,
                        backgroundColor: tone.bg,
                      }
                    : undefined
                }
              >
                <p className="spread-warning-text" style={tone ? { color: tone.text } : undefined}>
                  {tw.warning}
                </p>
                {tw.spread_note && <p className="spread-subnote">{tw.spread_note}</p>}
              </div>
            ) : (
              <p className="spread-note">{t.scanner.analyzingHint}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
