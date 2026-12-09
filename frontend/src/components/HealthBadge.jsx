export function HealthBadge({ health, checking, t, compact = false }) {
  const isOnline = health?.status === 'ok'
  const dotClass = checking ? '' : isOnline ? 'online' : 'offline'
  const label = checking
    ? t.status.checking
    : isOnline
      ? t.status.online
      : t.status.offline

  if (compact) {
    return (
      <span
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}
        title={health?.model?.model || ''}
      >
        <span className={`status-dot ${dotClass}`} />
        <span>{label}</span>
      </span>
    )
  }

  const modelSource =
    health?.model?.source === 'local_onnx' ? t.status.modelLocal : t.status.modelHf

  return (
    <div className="status-pill" title={health?.model?.model || ''}>
      <span className={`status-dot ${dotClass}`} />
      <span>{label}</span>
      {isOnline && (
        <span style={{ opacity: 0.72 }}>
          · {modelSource}
        </span>
      )}
    </div>
  )
}
