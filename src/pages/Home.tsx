import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLoad } from '../lib/hooks'
import { must, supabase } from '../lib/supabase'
import { divisionPhase, todayKst } from '../lib/format'
import type { Division, Organization, Tournament } from '../lib/types'
import { Spinner } from '../components/ui'
import { BannerCarousel, CourtLines, loadBanners } from '../components/home'

type Div = Division & { tournament: Tournament }
export const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)

/** 앱 첫 화면: 배너 → 단체 고르기. 대회·랭킹은 단체 안에서만 본다 */
export default function Home() {
  const { orgs, uid, profile, loading } = useAuth()
  const today = todayKst()
  const banners = useLoad(() => loadBanners(null), [])
  const divs = useLoad(async () => (await must(supabase.from('divisions').select('*, tournament:tournaments!inner(*)')
    .gte('play_date', today).lte('play_date', addDays(today, 62)).limit(500))) as Div[], [today])

  const stats = useMemo(() => {
    const month = today.slice(0, 7)
    const by = new Map<string, { open: Set<string>; month: Set<string> }>()
    for (const d of divs.data ?? []) {
      if (!d.tournament.published) continue
      const s = by.get(d.tournament.org_id) ?? { open: new Set<string>(), month: new Set<string>() }
      if (divisionPhase(d) === 'open') s.open.add(d.tournament_id)
      if (d.play_date.slice(0, 7) === month) s.month.add(d.tournament_id)
      by.set(d.tournament.org_id, s)
    }
    return by
  }, [divs.data, today])

  if (loading) return <Spinner />
  return (
    <div className="page home" style={{ paddingTop: 0 }}>
      <header className="between" style={{ padding: '14px 0 0' }}>
        <h1 className="brand">코트사이드<i>.</i></h1>
        {uid ? (
          <Link to="/me?tab=noti" className="icon-btn" aria-label="알림과 내 정보">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
          </Link>
        ) : <Link to="/login" className="btn sm ghost">로그인</Link>}
      </header>

      <BannerCarousel banners={banners.data ?? []} />

      <section className="stack" aria-label="단체" style={{ gap: 12 }}>
        <div className="stack" style={{ gap: 2 }}>
          <h2 className="h2">{profile ? `${profile.name}님, 어느 대회에 나가세요?` : '어느 대회에 나가세요?'}</h2>
          <span className="small">단체를 고르면 그 단체 대회·랭킹만 모아 보여 드려요</span>
        </div>
        {orgs.map(o => <OrgCard key={o.id} o={o} open={stats.get(o.id)?.open.size ?? 0} month={stats.get(o.id)?.month.size ?? 0} />)}
      </section>
    </div>
  )
}

export function OrgCard({ o, open, month }: { o: Organization; open: number; month: number }) {
  const inner = (
    <>
      <CourtLines opacity={o.active ? 0.22 : 0.5} color={o.active ? '#fff' : '#C9D0D8'} style={{ right: -36, top: -10 }} />
      <div className="stack" style={{ gap: 2, position: 'relative' }}>
        <span className="nm">{o.code}</span>
        <span className="full">{o.name}</span>
      </div>
      <div className="row" style={{ position: 'relative', gap: 6 }}>
        {o.active ? <>
          <span className="pill w" style={{ color: o.color }}>접수 중 {open}</span>
          <span className="pill">이번 달 {month}</span>
          <span className="grow" />
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </> : <span className="pill">준비 중이에요</span>}
      </div>
    </>
  )
  return o.active
    ? <Link to={`/o/${o.code}`} className="org-card" style={{ background: o.color }}>{inner}</Link>
    : <div className="org-card off" aria-disabled="true">{inner}</div>
}
