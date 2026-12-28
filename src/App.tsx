import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { useOrg } from './lib/org'
import { configured } from './lib/supabase'
import { Spinner, TabBar } from './components/ui'
import Home from './pages/Home'
import Tournaments from './pages/Tournaments'
import TournamentPage from './pages/TournamentPage'
import DivisionPage from './pages/DivisionPage'
import Login from './pages/Login'
import Onboarding from './pages/Onboarding'
import Apply from './pages/Apply'
import Invite from './pages/Invite'
import Ranking from './pages/Ranking'
import Me from './pages/Me'
import OrgHome from './pages/OrgHome'
import Notices from './pages/Notices'
import AlertPopup from './components/AlertPopup'

// 운영·관리 화면은 필요할 때만 불러온다
const StaffJoin = lazy(() => import('./pages/ops/StaffJoin'))
const Ops = lazy(() => import('./pages/ops/Ops'))
const Hq = lazy(() => import('./pages/ops/Hq'))
const AdminHome = lazy(() => import('./pages/admin/AdminHome'))
const TournamentEdit = lazy(() => import('./pages/admin/TournamentEdit'))
const DivisionAdmin = lazy(() => import('./pages/admin/DivisionAdmin'))
const Demo = import.meta.env.DEV ? lazy(() => import('./demo/Demo')) : null

/** 로그인과 프로필이 있어야 들어갈 수 있는 화면 */
function Gate({ children }: { children: ReactNode }) {
  const { session, profile, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <Spinner />
  if (!session) return <Navigate to={'/login?next=' + encodeURIComponent(loc.pathname + loc.search)} replace />
  if (!profile) return <Navigate to={'/onboarding?next=' + encodeURIComponent(loc.pathname + loc.search)} replace />
  return <>{children}</>
}

export default function App() {
  const loc = useLocation()
  const wide = /^\/(hq|admin)/.test(loc.pathname)
  const { code } = useOrg()
  // 하단 탭은 단체 안에서만. 첫 화면과 단체 밖 MY에는 없다
  const noTabs = !code || /^\/(login|onboarding|ops|hq|admin|staff|apply|invite|join|me)/.test(loc.pathname) || loc.pathname === '/'
  const noPopup = /^\/(login|onboarding|ops|hq|admin|staff|__demo)/.test(loc.pathname)
  if (!configured) {
    return <div className="page"><h1 className="title">설정이 필요해요</h1><p className="sub">.env 파일에 VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY를 넣어 주세요.</p></div>
  }
  return (
    <div className={'app ' + (wide ? 'wide' : '')}>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/o/:code" element={<OrgHome />} />
          <Route path="/o/:code/notices" element={<Notices />} />
          <Route path="/o/:code/tournaments" element={<Tournaments />} />
          <Route path="/o/:code/ranking" element={<Ranking />} />
          <Route path="/o/:code/me" element={<Gate><Me /></Gate>} />
          <Route path="/tournaments" element={<Navigate to="/" replace />} />
          <Route path="/t/:id" element={<TournamentPage />} />
          <Route path="/d/:id" element={<DivisionPage />} />
          <Route path="/ranking" element={<Navigate to="/" replace />} />
          <Route path="/login" element={<Login />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/me" element={<Gate><Me /></Gate>} />
          <Route path="/apply/:divisionId" element={<Gate><Apply /></Gate>} />
          <Route path="/invite/:entryId" element={<Invite />} />
          <Route path="/join/:token" element={<Invite />} />
          <Route path="/staff/:token" element={<Gate><StaffJoin /></Gate>} />
          <Route path="/ops/:id" element={<Gate><Ops /></Gate>} />
          <Route path="/hq/:id" element={<Gate><Hq /></Gate>} />
          <Route path="/admin" element={<Gate><AdminHome /></Gate>} />
          <Route path="/admin/t/:id" element={<Gate><TournamentEdit /></Gate>} />
          <Route path="/admin/d/:id" element={<Gate><DivisionAdmin /></Gate>} />
          {Demo && <Route path="/__demo" element={<Demo />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {!noTabs && <TabBar />}
      {!noPopup && <AlertPopup />}
    </div>
  )
}
