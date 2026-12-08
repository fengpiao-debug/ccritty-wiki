// 前后台共用已保存的网站设置，保存后立即更新；切回窗口时重新读取。
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { DEFAULT_SITE_SETTINGS } from '@artist-wiki/content-types'
import { contentApi } from '../../lib/api'
import { SiteMetadata } from '../../components/SiteMetadata'
import { readPublicCache, writePublicCache } from './publicCache'

const SiteSettingsContext = createContext(null)

export function SiteSettingsProvider({ children }) {
  const [state, setState] = useState(() => {
    const cached = readPublicCache('settings')
    return { settings: { ...DEFAULT_SITE_SETTINGS, ...cached }, ready: Boolean(cached), loading: !cached, error: '' }
  })
  const revision = useRef(0)
  const updateSettings = useCallback((saved) => {
    revision.current += 1
    writePublicCache('settings', saved)
    setState({ settings: { ...DEFAULT_SITE_SETTINGS, ...saved }, ready: true, loading: false, error: '' })
  }, [])
  const reload = useCallback(async () => {
    const current = ++revision.current
    setState((previous) => previous.ready ? previous : { ...previous, loading: true, error: '' })
    try {
      const result = await contentApi.getSiteSettings()
      if (!result?.settings || typeof result.settings !== 'object' || Array.isArray(result.settings)) {
        throw new Error('网站设置格式不正确')
      }
      if (current === revision.current) updateSettings(result.settings)
    } catch (err) {
      if (current === revision.current) setState((previous) => ({ ...previous, loading: false, error: err.message }))
    }
  }, [updateSettings])
  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => { revision.current += 1; window.removeEventListener('focus', reload) }
  }, [reload])
  return <SiteSettingsContext.Provider value={{ ...state, reload, updateSettings }}>
    {state.ready && <SiteMetadata settings={state.settings} />}
    {children}
  </SiteSettingsContext.Provider>
}

export function useSiteSettings() {
  const context = useContext(SiteSettingsContext)
  if (!context) throw new Error('网站设置需要 SiteSettingsProvider')
  return context
}
