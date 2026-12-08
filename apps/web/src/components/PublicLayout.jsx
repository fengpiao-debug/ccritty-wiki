// 文件作用：公开 Wiki 的统一页面布局，负责主导航、内容出口和全局播放器。
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { Image, Library, CalendarDays, Newspaper, PlaySquare, UserRound, MessageSquare } from 'lucide-react'
import { useContent } from '../features/public/useContent'
import { useSiteSettings } from '../features/public/useSiteSettings'
import { PublicFooter } from './PublicFooter'
import { BrandMark } from './BrandMark'

const navItems = [
  ['/', '主卷', UserRound],
  ['/news', '动态', Newspaper],
  ['/events', '活动', CalendarDays],
  ['/gallery', '影卷', Image],
  ['/music', '作品', Library],
  ['/videos', '视频', PlaySquare],
  ['/guestbook', '留言', MessageSquare],
]

function PublicLoading() {
  return <div className="public-loading" role="status" aria-busy="true">
    <span className="loading-line" aria-hidden="true" />
    <span className="loading-line" aria-hidden="true" />
    <p>正在加载档案…</p>
  </div>
}

export function PublicLayout() {
  const { pathname, hash } = useLocation()
  const navigationType = useNavigationType()
  const [isScrolled, setIsScrolled] = useState(() => window.scrollY > 0)
  useEffect(() => {
    const updateScrolled = () => setIsScrolled(window.scrollY > 0)
    updateScrolled()
    window.addEventListener('scroll', updateScrolled, { passive: true })
    return () => window.removeEventListener('scroll', updateScrolled)
  }, [])
  const previousPath = useRef(pathname)
  useLayoutEffect(() => {
    const pageChanged = previousPath.current !== pathname
    previousPath.current = pathname
    // 目标栏目渲染后回顶；筛选、锚点和浏览器历史继续保留各自的滚动行为。
    if (pageChanged && navigationType !== 'POP' && !hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
  }, [pathname, hash, navigationType])
  const scrollCurrentPageToTop = (event, targetPath) => {
    if (pathname === targetPath && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
  }
  const { content, loading, error, hasContent, reload } = useContent()
  const siteSettings = useSiteSettings()
  const { settings } = siteSettings
  const artistName = content.profile?.artistName || '歌手 Wiki'
  const pending = loading || siteSettings.loading
  const loadError = (!hasContent && error) || (!siteSettings.ready && siteSettings.error)
  const showBrand = siteSettings.ready && !loading && !loadError

  return (
    <div className="public-app">
      <header className={`public-header${isScrolled ? ' is-scrolled' : ''}`}>
        {showBrand ? <NavLink to="/" className="brand-lockup" onClick={(event) => scrollCurrentPageToTop(event, '/')}>
          <BrandMark src={settings.headerLogoUrl} text={settings.headerMarkText} />
          <span>
            <strong>{settings.headerName || artistName}</strong>
            {settings.headerSubtitle && <small>{settings.headerSubtitle}</small>}
          </span>
        </NavLink> : <span className="brand-loading" aria-label="网站信息加载中" />}
        <nav className="public-nav" aria-label="主导航">
          {navItems.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} aria-label={label} className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`} onClick={(event) => scrollCurrentPageToTop(event, to)}>
              <Icon size={16} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="public-main">
        {pending ? <PublicLoading /> : loadError ? <div className="public-loading" role="alert">
          <p>档案暂时无法加载，请重试。</p>
          <button type="button" onClick={() => { reload(); siteSettings.reload() }}>重新加载</button>
        </div> : <Suspense fallback={<PublicLoading />}><Outlet context={siteSettings} /></Suspense>}
      </main>
      {siteSettings.ready && <PublicFooter settings={siteSettings.settings} />}
    </div>
  )
}
