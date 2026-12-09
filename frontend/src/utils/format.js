export function formatPercent(score) {
  const num = Number(score)
  if (!Number.isFinite(num)) return '0%'
  return `${Math.round(num * 1000) / 10}%`
}

export function formatUnixTime(unixSeconds, lang = 'en') {
  if (!unixSeconds) return '—'
  const date = new Date(unixSeconds * 1000)
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function getSeverityTone(severity, healthy) {
  if (healthy || severity === 'none') {
    return {
      bg: '#dcefe5',
      text: '#14533c',
      border: '#a5d4bc',
      dot: '#158058',
    }
  }
  switch (severity) {
    case 'urgent':
      return {
        bg: '#f5dedc',
        text: '#8c2219',
        border: '#e5b3ae',
        dot: '#c93a2b',
      }
    case 'high':
      return {
        bg: '#f6e4d5',
        text: '#8f3910',
        border: '#e5bea0',
        dot: '#d45a1e',
      }
    case 'moderate':
      return {
        bg: '#f5ecd4',
        text: '#7c4a12',
        border: '#e2ca8e',
        dot: '#c97c18',
      }
    case 'low':
    default:
      return {
        bg: '#dcebf2',
        text: '#164e63',
        border: '#add0e0',
        dot: '#0e7490',
      }
  }
}

/**
 * Resolve a disease guide entry from the /api/diseases dictionary
 * given a raw PlantVillage label (e.g. "Tomato___Late_blight") or display disease name.
 */
export function findGuideForScan(scan, diseasesMap) {
  if (!diseasesMap || !scan) return null
  const entries = Object.entries(diseasesMap)
  // Direct match by key
  if (diseasesMap[scan.disease]) {
    return { key: scan.disease, ...diseasesMap[scan.disease] }
  }
  // Match by localized or English disease + crop
  const targetCrop = (scan.localized_crop || scan.crop || '').toLowerCase()
  const targetDisease = (scan.localized_disease || scan.disease || '').toLowerCase()

  const exact = entries.find(([, info]) => {
    const infoCrop = (info.crop || '').toLowerCase()
    const infoDisease = (info.disease || '').toLowerCase()
    return infoCrop === targetCrop && infoDisease === targetDisease
  })
  if (exact) return { key: exact[0], ...exact[1] }

  const byDisease = entries.find(([, info]) => {
    return (info.disease || '').toLowerCase() === targetDisease
  })
  if (byDisease) return { key: byDisease[0], ...byDisease[1] }

  return null
}
