import { useSyncExternalStore } from 'react'
import { Sun } from './Artwork'

const modes = ['Light', 'Dark', 'System'] as const
type Mode = (typeof modes)[number]
const key = 'qa-portfolio-appearance'
const change = 'portfolio-appearance'
function snapshot(): Mode {
  const pref = document.documentElement.dataset.preference
  return pref === 'Dark' || pref === 'Light' ? pref : 'System'
}
function subscribe(update: () => void) {
  window.addEventListener(change, update)
  return () => window.removeEventListener(change, update)
}
function paint(pref: Mode) {
  const dark =
    pref === 'Dark' ||
    (pref === 'System' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.preference = pref
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#13181e' : '#fbfaf5')
  window.dispatchEvent(new Event(change))
}
function select(pref: Mode) {
  paint(pref)
  try {
    pref === 'System'
      ? localStorage.removeItem(key)
      : localStorage.setItem(key, pref)
  } catch {
    /* Local files can have storage disabled. */
  }
}
if (typeof window !== 'undefined') {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () =>
    paint(snapshot()),
  )
  window.addEventListener('storage', (e) => {
    if (e.key === key || e.key === null)
      paint(
        e.newValue === 'Dark' || e.newValue === 'Light' ? e.newValue : 'System',
      )
  })
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return
    try {
      const v = localStorage.getItem(key)
      paint(v === 'Dark' || v === 'Light' ? v : 'System')
    } catch {
      paint(snapshot())
    }
  })
}

export function Theme() {
  const active = useSyncExternalStore(
    subscribe,
    snapshot,
    () => 'System' as Mode,
  )
  return (
    <div className="appearance" role="group" aria-label="Color theme">
      {modes.map((m, i) => (
        <button
          type="button"
          key={m}
          title={m === 'System' ? 'Use device theme' : m + ' mode'}
          aria-label={m === 'System' ? 'Use device theme' : m + ' mode'}
          aria-pressed={active === m}
          onClick={() => select(m)}
        >
          {i === 0 ? (
            <Sun />
          ) : (
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {i === 1 ? (
                <path d="M20.8 14.5A9.4 9.4 0 0 1 9.5 3.2a9 9 0 1 0 11.3 11.3Z" />
              ) : (
                <>
                  <rect x="2" y="4" width="20" height="13.5" rx="2" />
                  <path d="M12 18v3m-4 0h8" />
                </>
              )}
            </svg>
          )}
        </button>
      ))}
    </div>
  )
}
