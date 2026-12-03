// Meeting / web links on calendar items.
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi
const MEETING_HOSTS = /(skype\.com|join\.skype|zoom\.us|zoom\.com|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com|whereby\.com|gotomeeting|gotomeet\.me|bluejeans\.com|meet\.jit\.si|discord\.gg|discord\.com|slack\.com\/huddle|facetime\.apple\.com)/i

/** First meeting-style URL in the given texts (Skype, Zoom, Teams, Meet...), else the first URL found in the first text
 *  (usually the Location field), else null. */
export function findMeetingUrl(...texts: (string | null | undefined)[]): string | null {
  const urls: string[] = []
  for (const t of texts) if (t) for (const m of t.matchAll(URL_RE)) urls.push(m[0].replace(/[.,;]+$/, ''))
  return urls.find(u => MEETING_HOSTS.test(u)) ?? (texts[0] && urls.find(u => texts[0]!.includes(u))) ?? null
}

/** Copy text to the clipboard (works in the installed app and falls back for older browsers). */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok
  } catch { return false }
}

export const normaliseUrl = (s: string) => { const t = s.trim(); return !t ? '' : /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : 'https://' + t }
