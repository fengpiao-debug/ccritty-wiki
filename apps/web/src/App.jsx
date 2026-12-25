// 文件作用：apps/web/src/App.jsx，负责项目公共配置或辅助逻辑。
import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { PublicLayout } from './components/PublicLayout'
import { HomePage } from './features/public/HomePage'
import { SiteSettingsProvider } from './features/public/useSiteSettings'

const TimelinePage = lazy(() => import('./features/public/TimelinePage'))
const EventDetailPage = lazy(() => import('./features/public/EventDetailPage'))
const ActivitiesPage = lazy(() => import('./features/public/ActivitiesPage'))
const GalleryPage = lazy(() => import('./features/public/GalleryPage').then(({ GalleryPage }) => ({ default: GalleryPage })))
const MusicPage = lazy(() => import('./features/public/MusicPage').then(({ MusicPage }) => ({ default: MusicPage })))
const VideoPage = lazy(() => import('./features/public/VideoPage').then(({ VideoPage }) => ({ default: VideoPage })))
const GuestbookPage = lazy(() => import('./features/public/GuestbookPage').then(({ GuestbookPage }) => ({ default: GuestbookPage })))
const AboutPage = lazy(() => import('./features/public/AboutPage').then(({ AboutPage }) => ({ default: AboutPage })))
const AdminLayout = lazy(() => import('./components/AdminLayout').then(({ AdminLayout }) => ({ default: AdminLayout })))
const AdminDashboard = lazy(() => import('./features/admin/AdminDashboard').then(({ AdminDashboard }) => ({ default: AdminDashboard })))

export function LegacyEventsRedirect() {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  if (params.has('tag')) {
    params.set('eventTag', params.get('tag'))
    params.delete('tag')
  }
  params.set('view', 'events')
  return <Navigate to={{ pathname: '/news', search: params.toString(), hash }} replace />
}

export function App() {
  return (
    <SiteSettingsProvider><Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/news" element={<TimelinePage />} />
        <Route path="/news/events/:id" element={<EventDetailPage />} />
        <Route path="/activities" element={<ActivitiesPage />} />
        <Route path="/events" element={<LegacyEventsRedirect />} />
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="/music" element={<MusicPage />} />
        <Route path="/videos" element={<VideoPage />} />
        <Route path="/guestbook" element={<GuestbookPage />} />
        <Route path="/about" element={<AboutPage />} />
      </Route>
      <Route path="/admin/*" element={
        <Suspense fallback={<div className="public-loading" role="status">正在加载管理控制台…</div>}>
          <AdminLayout>
            <Suspense fallback={<p role="status">正在加载管理页面…</p>}>
              <AdminDashboard />
            </Suspense>
          </AdminLayout>
        </Suspense>
      } />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes></SiteSettingsProvider>
  )
}
