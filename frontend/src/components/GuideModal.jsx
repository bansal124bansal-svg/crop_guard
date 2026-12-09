import { useEffect } from 'react'
import { X } from 'lucide-react'
import { DiseaseDetailContent } from './DiseaseDetailContent'

export function GuideModal({ guide, onClose, t }) {
  useEffect(() => {
    if (!guide) return
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [guide, onClose])

  if (!guide) return null

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={guide.disease}
    >
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label={t.library.closeGuide}
          >
            <X size={18} />
            <span>{t.library.closeGuide}</span>
          </button>
        </div>

        <DiseaseDetailContent info={guide} t={t} />
      </div>
    </div>
  )
}
