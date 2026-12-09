import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Bot,
  Camera,
  CheckCircle2,
  History,
  ImagePlus,
  Leaf,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { findGuideForScan, formatPercent, formatUnixTime, getSeverityTone } from '../utils/format'
import { GuideModal } from './GuideModal'

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']

function renderInlineBold(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>
    }
    return <span key={idx}>{part}</span>
  })
}

function FormattedMessageText({ text }) {
  const paragraphs = String(text || '').split(/\n\n+/)
  return (
    <div className="chat-text-body">
      {paragraphs.map((para, pIdx) => {
        const lines = para.split('\n').filter((line) => line.trim() !== '')
        const isBulletBlock = lines.length > 0 && lines.every((l) => l.trim().startsWith('• '))
        if (isBulletBlock) {
          return (
            <ul key={pIdx} className="chat-bullet-list">
              {lines.map((line, lIdx) => (
                <li key={lIdx}>{renderInlineBold(line.trim().slice(2))}</li>
              ))}
            </ul>
          )
        }
        return (
          <p key={pIdx}>
            {lines.map((line, lIdx) => (
              <span key={lIdx}>
                {renderInlineBold(line)}
                {lIdx < lines.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}

function ChatDiagnosisCard({ diagnosis, t, onOpenGuide }) {
  if (!diagnosis?.top?.info) return null
  const top = diagnosis.top
  const info = top.info
  const tone = getSeverityTone(info.severity, info.healthy)
  const severityLabel = top.severity_label || t.severity[info.severity] || t.severity.moderate

  return (
    <div className="chat-diagnosis-card">
      <div className="chat-diagnosis-head">
        <div>
          <div className="crop-badge" style={{ marginBottom: 4 }}>
            <Leaf size={12} />
            <span>{info.crop}</span>
            {diagnosis.scan_id ? (
              <span className="mono" style={{ opacity: 0.75 }}>
                • #{diagnosis.scan_id}
              </span>
            ) : null}
          </div>
          <div className="chat-diagnosis-title">{info.disease}</div>
        </div>
        <span
          className="severity-pill"
          style={{
            backgroundColor: tone.bg,
            color: tone.text,
            borderColor: tone.border,
            fontSize: '0.76rem',
            padding: '4px 10px',
          }}
        >
          <span className="severity-dot" style={{ backgroundColor: tone.dot }} />
          {severityLabel}
        </span>
      </div>

      {typeof top.score === 'number' && (
        <div className="chat-diagnosis-conf">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              {t.scanner.confidence}
            </span>
            <span className="mono" style={{ fontWeight: 700 }}>
              {formatPercent(top.score)}
            </span>
          </div>
          <div className="confidence-track" style={{ marginTop: 5, height: 6 }}>
            <div
              className="confidence-fill"
              style={{ width: `${Math.min(100, Math.max(4, top.score * 100))}%` }}
            />
          </div>
        </div>
      )}

      {diagnosis.low_confidence && (
        <div
          className="alert-banner warning"
          style={{ marginTop: 10, marginBottom: 0, padding: '8px 10px', fontSize: '0.8rem' }}
        >
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t.scanner.lowConfidenceTitle}</span>
        </div>
      )}

      {diagnosis.ranked && diagnosis.ranked.length > 1 && (
        <div className="chat-candidates-row">
          {diagnosis.ranked.map((cand, idx) => (
            <button
              key={(cand.label || cand.info?.disease || idx) + idx}
              type="button"
              className="chat-candidate-pill"
              onClick={() => onOpenGuide(cand.info)}
              title={t.chat.viewFullGuide}
            >
              <span className="mono" style={{ opacity: 0.7 }}>
                #{idx + 1}
              </span>
              <span>{cand.info?.disease || cand.label}</span>
              <span className="mono">{formatPercent(cand.score)}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => onOpenGuide(info)}
        >
          <BookOpen size={14} />
          <span>{t.chat.viewFullGuide}</span>
        </button>
      </div>
    </div>
  )
}

export function ChatView({
  lang,
  token,
  t,
  activeLeaf,
  onSetActiveLeaf,
  history,
  diseasesMap,
  onScanComplete,
  onRequireLogin,
}) {
  const fileInputRef = useRef(null)
  const cameraInputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const messagesEndRef = useRef(null)
  const ownObjectUrlsRef = useRef([])
  const lastInjectedRef = useRef(null)

  const [messages, setMessages] = useState([])
  const [inputText, setInputText] = useState('')
  const [pendingFile, setPendingFile] = useState(null)
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState('')
  const [cameraActive, setCameraActive] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [suggestedQuestions, setSuggestedQuestions] = useState([])
  const [guideModalInfo, setGuideModalInfo] = useState(null)

  const trackUrl = (url) => {
    if (url) ownObjectUrlsRef.current.push(url)
    return url
  }

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
      }
      ownObjectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u))
      ownObjectUrlsRef.current = []
    }
  }, [])

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
    }
  }, [cameraActive])

  // Sync external leaf selection (e.g. from ScannerView's "Chat About This Leaf")
  useEffect(() => {
    if (!activeLeaf?.result || !activeLeaf.contextId) return
    if (lastInjectedRef.current === activeLeaf.contextId) return
    lastInjectedRef.current = activeLeaf.contextId

    const topInfo = activeLeaf.result.top?.info
    const introText =
      activeLeaf.source === 'history' ? t.chat.loadedFromHistory : t.chat.loadedFromScanner
    const cropDisease = topInfo ? `**${topInfo.crop} — ${topInfo.disease}**` : ''

    setMessages((prev) => [
      ...prev,
      {
        id: `ctx-${activeLeaf.contextId}`,
        role: 'assistant',
        text: cropDisease ? `${introText}\n\n${cropDisease}` : introText,
        diagnosis: activeLeaf.result,
      },
    ])

    const isHealthy = Boolean(topInfo?.healthy)
    setSuggestedQuestions(
      isHealthy
        ? lang === 'hi'
          ? [
              'स्वस्थ पत्ते की देखभाल कैसे करें?',
              'रोग से बचाव की सावधानियां क्या हैं?',
              'अन्य संभावित अनुमान क्या हैं?',
            ]
          : [
              'How do I keep this plant healthy?',
              'What precautions prevent future disease?',
              'What were the other model matches?',
            ]
        : lang === 'hi'
          ? [
              'इसका उपचार कैसे करें?',
              'इसके मुख्य लक्षण क्या हैं?',
              'फैलने से रोकने की सावधानियां बताएं',
              'यह रोग किस कारण होता है?',
            ]
          : [
              'How do I treat this?',
              'What are the main symptoms?',
              'What precautions prevent spread?',
              'What caused this disease?',
            ]
    )
  }, [activeLeaf, lang, t])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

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

  const attachFile = (file) => {
    if (!file) return
    if (file.size === 0) {
      setError(t.chat.invalidFileType)
      return
    }
    const validMime = ALLOWED_TYPES.includes(file.type)
    const validExt = /\.(png|jpe?g|webp)$/i.test(file.name)
    if (!validMime && !validExt) {
      setError(t.chat.invalidFileType)
      return
    }
    stopCameraStream()
    setPendingFile(file)
    setPendingPreviewUrl(trackUrl(URL.createObjectURL(file)))
    setError('')
  }

  const clearAttachment = () => {
    setPendingFile(null)
    setPendingPreviewUrl('')
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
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
        setError(t.chat.cameraDenied)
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
        const captured = new File([blob], `leaf-chat-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        })
        attachFile(captured)
      },
      'image/jpeg',
      0.92
    )
  }

  const handleResetChat = () => {
    stopCameraStream()
    clearAttachment()
    setMessages([])
    setInputText('')
    setError('')
    setSuggestedQuestions([])
    lastInjectedRef.current = null
    onSetActiveLeaf?.(null)
  }

  const handleLoadHistoryScan = (scan) => {
    const guide = findGuideForScan(scan, diseasesMap)
    if (!guide) return
    const severityLabel = t.severity[guide.severity] || t.severity.moderate
    const syntheticResult = {
      lang,
      scan_id: scan.id,
      low_confidence: typeof scan.confidence === 'number' ? scan.confidence < 0.55 : false,
      top: {
        label: scan.label,
        score: scan.confidence,
        severity_label: severityLabel,
        info: guide,
      },
      ranked: [
        {
          label: scan.label,
          score: scan.confidence,
          severity_label: severityLabel,
          info: guide,
        },
      ],
    }
    onSetActiveLeaf?.({
      contextId: `history-${scan.id}-${Date.now()}`,
      source: 'history',
      result: syntheticResult,
      previewUrl: '',
      fileName: `${guide.crop} (#${scan.id})`,
    })
  }

  const sendMessage = async (overrideText) => {
    const textToSend = (overrideText !== undefined ? overrideText : inputText).trim()
    const fileToSend = overrideText !== undefined ? null : pendingFile
    const previewToSend = overrideText !== undefined ? '' : pendingPreviewUrl

    if (!fileToSend && !textToSend) return
    if (sending) return
    if (!token) {
      onRequireLogin?.()
      return
    }

    setError('')
    setSending(true)

    const userMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: 'user',
        text: textToSend,
        imageUrl: previewToSend || '',
        fileName: fileToSend?.name || '',
      },
    ])

    if (overrideText === undefined) {
      setInputText('')
      clearAttachment()
    }

    try {
      if (fileToSend) {
        const res = await api.chatDiagnose(fileToSend, textToSend, lang, token)
        const contextId = `chat-${res.scan_id || Date.now()}`
        lastInjectedRef.current = contextId
        onSetActiveLeaf?.({
          contextId,
          source: 'chat',
          result: res,
          previewUrl: previewToSend,
          fileName: fileToSend.name,
        })
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            diagnosis: res,
          },
        ])
        setSuggestedQuestions(res.suggested_questions || [])
        onScanComplete?.()
      } else {
        const res = await api.chat(textToSend, lang, activeLeaf?.result || null, token)
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            matchedGuides: res.matched_guides || [],
          },
        ])
        setSuggestedQuestions(res.suggested_questions || [])
      }
    } catch (err) {
      if (err.status === 401) {
        onRequireLogin?.()
      }
      setError(err.message || 'Chat request failed.')
    } finally {
      setSending(false)
    }
  }

  const activeInfo = activeLeaf?.result?.top?.info || null
  const activeScore = activeLeaf?.result?.top?.score
  const activeTone = activeInfo ? getSeverityTone(activeInfo.severity, activeInfo.healthy) : null
  const activeSeverityLabel = activeInfo
    ? activeLeaf?.result?.top?.severity_label || t.severity[activeInfo.severity] || t.severity.moderate
    : ''

  const displayedSuggestions =
    suggestedQuestions.length > 0 ? suggestedQuestions : t.chat.starterPrompts

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.chat.title}</h1>
          <p className="page-subtitle">{t.chat.subtitle}</p>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={handleResetChat}
          disabled={sending}
        >
          <RotateCcw size={15} />
          <span>{t.chat.clearChat}</span>
        </button>
      </div>

      <div className="chat-layout">
        {/* Left Context Sidebar */}
        <aside className="chat-sidebar">
          <div className="card">
            <div className="chat-sidebar-head">
              <h3>{t.chat.contextTitle}</h3>
              {activeInfo && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '4px 8px', fontSize: '0.78rem' }}
                  onClick={() => onSetActiveLeaf?.(null)}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {activeInfo ? (
              <div>
                {activeLeaf.previewUrl && (
                  <div className="chat-context-thumb">
                    <img src={activeLeaf.previewUrl} alt={activeInfo.disease} />
                  </div>
                )}
                <div className="crop-badge" style={{ marginBottom: 6 }}>
                  <Leaf size={12} />
                  <span>{activeInfo.crop}</span>
                  {activeLeaf.result?.scan_id ? (
                    <span className="mono" style={{ opacity: 0.75 }}>
                      • #{activeLeaf.result.scan_id}
                    </span>
                  ) : null}
                </div>
                <div style={{ fontWeight: 800, fontSize: '1.05rem', marginBottom: 8 }}>
                  {activeInfo.disease}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  <span
                    className="severity-pill"
                    style={{
                      backgroundColor: activeTone.bg,
                      color: activeTone.text,
                      borderColor: activeTone.border,
                      fontSize: '0.76rem',
                      padding: '4px 10px',
                    }}
                  >
                    <span className="severity-dot" style={{ backgroundColor: activeTone.dot }} />
                    {activeSeverityLabel}
                  </span>
                  {typeof activeScore === 'number' && (
                    <span className="mono" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                      {formatPercent(activeScore)}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-full"
                  style={{ height: 38 }}
                  onClick={() => setGuideModalInfo(activeInfo)}
                >
                  <BookOpen size={15} />
                  <span>{t.chat.viewFullGuide}</span>
                </button>
              </div>
            ) : (
              <div className="chat-context-empty">
                <div className="chat-context-empty-icon">
                  <MessageSquareText size={22} />
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.94rem', marginBottom: 4 }}>
                  {t.chat.noLeafTitle}
                </div>
                <p style={{ margin: '0 0 14px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {t.chat.noLeafDesc}
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus size={15} />
                    <span>{t.chat.uploadPhoto}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={startCamera}
                  >
                    <Camera size={15} />
                    <span>{t.chat.useCamera}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="chat-sidebar-head">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <History size={15} color="var(--brand-primary)" />
                <span>{t.chat.recentScansTitle}</span>
              </h3>
            </div>

            {!history || history.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                {t.chat.recentScansEmpty}
              </p>
            ) : (
              <div className="chat-recent-list">
                {history.slice(0, 6).map((scan) => {
                  const isActive = activeLeaf?.result?.scan_id === scan.id
                  return (
                    <button
                      key={scan.id}
                      type="button"
                      className={`chat-recent-item ${isActive ? 'active' : ''}`}
                      onClick={() => handleLoadHistoryScan(scan)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="chat-recent-title">
                          {scan.localized_disease || scan.disease}
                        </div>
                        <div className="chat-recent-meta">
                          {scan.localized_crop || scan.crop} • {formatUnixTime(scan.created_at, lang)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                        {scan.healthy ? (
                          <CheckCircle2 size={14} color="#10b981" />
                        ) : (
                          <AlertTriangle size={14} color="#d97706" />
                        )}
                        <span className="mono" style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                          {formatPercent(scan.confidence)}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Main Chat Area */}
        <section
          className={`card chat-panel ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            attachFile(e.dataTransfer.files?.[0])
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => attachFile(e.target.files?.[0])}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => attachFile(e.target.files?.[0])}
          />

          <div className="chat-messages">
            {messages.length === 0 ? (
              <div className="chat-welcome">
                <div className="chat-welcome-icon">
                  <Sparkles size={26} />
                </div>
                <h3>{t.chat.welcomeTitle}</h3>
                <p>{t.chat.welcomeDesc}</p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`chat-message-row ${msg.role === 'user' ? 'is-user' : 'is-assistant'}`}
                >
                  <div className={`chat-avatar ${msg.role === 'user' ? 'user' : 'assistant'}`}>
                    {msg.role === 'user' ? <User size={16} /> : <Bot size={16} />}
                  </div>

                  <div className={`chat-bubble ${msg.role === 'user' ? 'user' : 'assistant'}`}>
                    <div className="chat-bubble-author">
                      {msg.role === 'user' ? t.chat.youLabel : t.chat.assistantLabel}
                    </div>

                    {msg.imageUrl && (
                      <div className="chat-msg-image-wrap">
                        <img src={msg.imageUrl} alt={msg.fileName || 'Leaf'} className="chat-msg-image" />
                      </div>
                    )}

                    {msg.text && <FormattedMessageText text={msg.text} />}

                    {msg.diagnosis && (
                      <ChatDiagnosisCard
                        diagnosis={msg.diagnosis}
                        t={t}
                        onOpenGuide={(info) => setGuideModalInfo(info)}
                      />
                    )}

                    {msg.matchedGuides && msg.matchedGuides.length > 0 && (
                      <div className="chat-candidates-row" style={{ marginTop: 10 }}>
                        {msg.matchedGuides.map((g, idx) => (
                          <button
                            key={g.key || idx}
                            type="button"
                            className="chat-candidate-pill"
                            onClick={() => setGuideModalInfo(g.info)}
                          >
                            <BookOpen size={13} />
                            <span>
                              {g.info?.crop} — {g.info?.disease}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {sending && (
              <div className="chat-message-row is-assistant">
                <div className="chat-avatar assistant">
                  <Bot size={16} />
                </div>
                <div className="chat-bubble assistant">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                    <Loader2 size={16} className="spinner" />
                    <span>{pendingFile ? t.chat.analyzingPhoto : t.chat.sending}</span>
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {cameraActive && (
            <div className="chat-camera-drawer">
              <div className="preview-box" style={{ maxHeight: 240 }}>
                <video ref={videoRef} autoPlay playsInline muted className="camera-video" />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={captureFromCamera}
                >
                  <Camera size={16} />
                  <span>{t.chat.capturePhoto}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={stopCameraStream}
                >
                  <X size={15} />
                  <span>{t.chat.cancelCamera}</span>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="alert-banner error" style={{ margin: '0 0 10px' }}>
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <div className="chat-suggestions">
            {displayedSuggestions.map((promptText) => (
              <button
                key={promptText}
                type="button"
                className="chat-suggestion-chip"
                onClick={() => sendMessage(promptText)}
                disabled={sending}
              >
                {promptText}
              </button>
            ))}
          </div>

          {pendingPreviewUrl && (
            <div className="chat-attachment-bar">
              <img src={pendingPreviewUrl} alt="Pending leaf" className="chat-attachment-thumb" />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {t.chat.attachedLeaf}
                </div>
                <div
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pendingFile?.name}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={clearAttachment}
                aria-label={t.chat.removeAttachment}
                title={t.chat.removeAttachment}
              >
                <X size={16} />
              </button>
            </div>
          )}

          <form
            className="chat-composer"
            onSubmit={(e) => {
              e.preventDefault()
              sendMessage()
            }}
          >
            <button
              type="button"
              className="btn btn-secondary chat-tool-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending}
              title={t.chat.attachLeaf}
              aria-label={t.chat.attachLeaf}
            >
              <ImagePlus size={18} />
            </button>
            <button
              type="button"
              className="btn btn-secondary chat-tool-btn"
              onClick={startCamera}
              disabled={sending}
              title={t.chat.useCamera}
              aria-label={t.chat.useCamera}
            >
              <Camera size={18} />
            </button>
            <textarea
              rows={1}
              className="chat-input"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  sendMessage()
                }
              }}
              placeholder={
                pendingFile ? t.chat.inputWithPhotoPlaceholder : t.chat.inputPlaceholder
              }
              disabled={sending}
            />
            <button
              type="submit"
              className="btn btn-primary chat-send-btn"
              disabled={sending || (!inputText.trim() && !pendingFile)}
            >
              {sending ? <Loader2 size={17} className="spinner" /> : <Send size={17} />}
              <span>{t.chat.send}</span>
            </button>
          </form>
        </section>
      </div>

      <GuideModal guide={guideModalInfo} onClose={() => setGuideModalInfo(null)} t={t} />
    </div>
  )
}
