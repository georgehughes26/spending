import { useEffect } from 'react'

// The faces of the Greyhounds page's look (GREYHOUNDS_UI_HANDOVER.md), which the Horses, Bet Tracker and Health
// pages share: loaded when the first of them opens. The rest of the app keeps its own.
const FONTS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;600&display=swap'

export function useGhFonts() {
  useEffect(() => {
    if (document.getElementById('gh-fonts')) return
    const link = document.createElement('link')
    link.id = 'gh-fonts'
    link.rel = 'stylesheet'
    link.href = FONTS
    document.head.appendChild(link)
  }, [])
}
