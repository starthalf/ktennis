import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLoad } from '../lib/hooks'
import { must, supabase } from '../lib/supabase'
import { divisionPhase, todayKst } from '../lib/format'
import type { Division, Match, Organization, Tournament } from '../lib/types'
import { Empty, Spinner } from '../components/ui'
import { BannerCarousel, CourtLines, loadBanners } from '../components/home'

type Div = Division & { tournament: Tournament }
const days = ['일', '월', '화', '수', '목', '금', '토']
export const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)

/** 앱 첫 화면: 배너 → 단체 3개 → 진행 중 → 이번 주 대회 */
export default function Home() {
  const { orgs, uid, loading } = useAuth()
  const today = todayKst()
  const [day, setDay] = useState(today)

  const banners = useLoad(() => loadBanners(null), [])
  const divs = useLoad(async () => (await must(supabase.from('divisions').select('*, tournament:tournaments!inner(*)')
    .gte('play_date', addDays(today, -1)).lte('play_date', addDays(today, 62)).order('play_date').limit(500))) as Div[], [today])

  const all = useMemo(() => (divs.data ?? []).filter(d => d.tournament.published), [divs.data])
  const live = useMemo(() => all.filter(d => d.play_date === today), [all, today])
  const liveIds = live.map(d => d.id)
  const progress = useLoad(async () => liveIds.length
    ? (await must(supabase.from('matches').select('division_id, status, is_bye').in('division_id', liveIds))) as Pick<Match, 'division_id' | 'status' | 'is_bye'>[]
    : [], [liveIds.join(',')])

  const stats = useMemo(() => {
    const month = today.slice(0, 7)
    const by = new Map<string, { open: Set<string>; month: Set<string> }>()
    for (const d of all) {
      const s = by.get(d.tournament.org_id) ?? { open: new Set<string>(), month: new Set<string>() }
      if (divisionPhase(d) === 'open') s.open.add(d.tournament_id)
      if (d.play_date.slice(0, 7) === month) s.month.add(d.tournament_id)
      by.set(d.tournament.org_id, s)
    }
    return by
  }, [all, today])

  // 진행 중: 대회별로 묶어 경기 진행률
  const liveTournaments = useMemo(() => {
    const m = new Map<string, { t: Tournament; divs: Div[] }>()
    for (const d of live) m.set(d.tournament_id, { t: d.tournament, divs: [...(m.get(d.tournament_id)?.divs ?? []), d] })
    return [...m.values()].map(x => {
      const ms = (progress.data ?? []).filter(p => x.divs.some(d => d.id === p.division_id) && !p.is_bye)
      return { ...x, done: ms.filter(p => p.status === 'finished').length, total: ms.length }
    })
  }, [live, progress.data])

  // 이번 주: 오늘부터 7일
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const onDay = useMemo(() => {
    const m = new Map<string, { t: Tournament; divs: Div[] }>()
    for (const d of all.filter(x => x.play_date === day)) m.set(d.tournament_id, { t: d.tournament, divs: [...(m.get(d.tournament_id)?.divs ?? []), d] })
    return [...m.values()]
  }, [all, day])

  const org = (id: string) => orgs.find(o => o.id === id)
  if (loading) return <Spinner />
  return (
    <div className="page" style={{ paddingTop: 0 }}>
      <header className="between" style={{ padding: '14px 0 0' }}>
        <h1 className="brand">코트사이드<i>.</i></h1>
        <div className="row" style={{ gap: 0 }}>
          <Link to="/tournaments" className="icon-btn" aria-label="대회 찾기"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg></Link>
          <Link to={uid ? '/me?tab=noti' : '/login'} className="icon-btn" aria-label={uid ? '알림' : '로그인'}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
          </Link>
        </div>
      </header>

      <BannerCarousel banners={banners.data ?? []} />

      <section className="stack" aria-label="단체" style={{ gap: 10 }}>
        {orgs.map(o => <OrgCard key={o.id} o={o} open={stats.get(o.id)?.open.size ?? 0} month={stats.get(o.id)?.month.size ?? 0} />)}
      </section>

      {liveTournaments.map(({ t, divs: ds, done, total }) => (
        <Link key={t.id} to={`/d/${ds[0].id}?tab=courts`} className="live-strip">
          <div className="row">
            <span className="live-dot">진행 중</span>
            <span className="tiny ellipsis" style={{ color: 'var(--sub)' }}>{org(t.org_id)?.code} · {ds.map(d => d.name).join(' · ')}</span>
            <span className="grow" />
            <b className="small blue">코트 현황</b>
          </div>
          <b style={{ fontSize: 17, letterSpacing: '-0.02em' }}>{t.tier ? `[${t.tier}] ` : ''}{t.name}</b>
          {total > 0 && (
            <div className="row" style={{ gap: 10 }}>
              <div className="progress grow"><div style={{ width: Math.round((done / total) * 100) + '%' }} /></div>
              <span className="small num">{done}/{total} 경기</span>
            </div>
          )}
        </Link>
      ))}

      <section className="stack-lg" aria-label="이번 주 대회">
        <div className="between"><h2 className="h2">이번 주 대회</h2><Link to="/tournaments" className="small">전체 일정</Link></div>
        <div className="day-chips">
          {week.map((d, i) => (
            <button key={d} className={d === day ? 'on' : ''} onClick={() => setDay(d)}>
              <small>{i === 0 ? '오늘' : days[new Date(d + 'T00:00:00Z').getUTCDay()]}</small><b>{Number(d.slice(8))}</b>
            </button>
          ))}
        </div>
        {divs.loading ? <Spinner /> : !onDay.length ? <Empty>이날은 대회가 없어요</Empty> : (
          <div className="stack" style={{ gap: 0 }}>
            {onDay.map(({ t, divs: ds }) => {
              const o = org(t.org_id)
              return (
                <Link key={t.id} to={`/t/${t.id}`} className="row" style={{ gap: 12, padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                  <span className="org-tag" style={{ background: o?.color ?? 'var(--court)' }}>{o?.code}</span>
                  <div className="grow"><b style={{ fontSize: 15 }}>{t.tier ? `[${t.tier}] ` : ''}{t.name}</b><div className="tiny" style={{ color: 'var(--sub)' }}>{ds.map(d => d.name).join(' · ')}</div></div>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--faint)" strokeWidth="2.4" strokeLinecap="round"><path d="m9 6 6 6-6 6" /></svg>
                </Link>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

export function OrgCard({ o, open, month }: { o: Organization; open: number; month: number }) {
  return (
    <Link to={`/o/${o.code}`} className="org-card" style={{ background: o.color }}>
      <CourtLines opacity={0.22} style={{ right: -36, top: -10 }} />
      <div className="stack" style={{ gap: 2, position: 'relative' }}>
        <span className="nm">{o.code}</span>
        <span className="full">{o.name}</span>
      </div>
      <div className="row" style={{ position: 'relative', gap: 6 }}>
        <span className="pill w" style={{ color: o.color }}>접수 중 {open}</span>
        <span className="pill">이번 달 {month}</span>
        <span className="grow" />
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </div>
    </Link>
  )
}
