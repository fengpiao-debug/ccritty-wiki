const maxAge = 24 * 60 * 60 * 1000

function storageKey(resource) {
  return `artist-wiki-public-v1:${resource}`
}

export function readPublicCache(resource) {
  try {
    const cached = JSON.parse(localStorage.getItem(storageKey(resource)))
    if (Number.isFinite(cached?.savedAt) && Date.now() - cached.savedAt < maxAge
      && cached.data && typeof cached.data === 'object' && !Array.isArray(cached.data)) {
      return cached.data
    }
  } catch {}
  return null
}

export function writePublicCache(resource, data) {
  try {
    localStorage.setItem(storageKey(resource), JSON.stringify({ savedAt: Date.now(), data }))
  } catch {}
}
