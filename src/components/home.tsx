import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLive, useLoad } from '../lib/hooks'
import { must, rpc, supabase } from '../lib/supabase'
import { TEAM_SELECT, loadDraw, playersOf, teamMap } from '../lib/data'
import { buildQueue, type QueueMatch } from '../lib/domain'
import { todayKst } from '../lib/format'
import type { Banner, Court, Division, Match, Team, Tournament, Venue } from '../lib/types'
import { Icon } from './icons'

/** 코트 라인 그림 (카드 뒤 장식) */
export function CourtLines({ color = '#fff', opacity = 0.25, style }: { color?: string; opacity?: number; style?: React.CSSProperties }) {
  return (
    <svg className="court-lines" width="200" height="150" viewBox="0 0 200 150" fill="none" stroke={color} strokeOpacity={opacity} strokeWidth="2" aria-hidden="true"
      style={{ right: -30, top: -6, transform: 'rotate(-12deg)', ...style }}>
      <rect x="10" y="10" width="180" height="130" /><line x1="10" y1="75" x2="190" y2="75" /><line x1="100" y1="38" x2="100" y2="112" />
      <line x1="10" y1="38" x2="190" y2="38" /><line x1="10" y1="112" x2="190" y2="112" />
    </svg>
  )
}

/** 배너: 5초마다 넘어가고, 옆으로 밀어도 넘어감 */
export function BannerCarousel({ banners }: { banners: Banner[] }) {
  const [i, setI] = useState(0)
  const startX = useRef<number | null>(null)
  useEffect(() => {
    if (banners.length < 2) return
    const t = setInterval(() => setI(x => (x + 1) % banners.length), 5000)
    return () => clearInterval(t)
  }, [banners.length])
  if (!banners.length) return null
  const b = banners[Math.min(i, banners.length - 1)]
  const inner = (
    <>
      {b.image_url ? <img className="bg" src={b.image_url} alt="" /> : <CourtLines color="#2468CC" opacity={0.18} />}
      {b.label && <span className="label">{b.label}</span>}
      <span className="ttl">{b.title}</span>
      {b.body && <span className="small" style={{ position: 'relative' }}>{b.body}</span>}
    </>
  )
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => (startX.current = e.touches[0].clientX),
    onTouchEnd: (e: React.TouchEvent) => {
      if (startX.current === null) return
      const dx = e.changedTouches[0].clientX - startX.current
      if (Math.abs(dx) > 40) setI(x => (x + (dx < 0 ? 1 : -1) + banners.length) % banners.length)
      startX.current = null
    },
  }
  return (
    <section className="stack" aria-label="배너" style={{ gap: 10 }}>
      {b.link_url
        ? <a className="banner" href={b.link_url} target={/^https?:/.test(b.link_url) ? '_blank' : undefined} rel="noreferrer" {...swipe}>{inner}</a>
        : <div className="banner" {...swipe}>{inner}</div>}
      {banners.length > 1 && (
        <div className="dots" aria-label={`배너 ${banners.length}개 중 ${i + 1}번째`}>
          {banners.map((x, k) => <span key={x.id} className={k === i ? 'on' : ''} />)}
        </div>
      )}
    </section>
  )
}

export const loadBanners = async (orgId: string | null) => {
  let q = supabase.from('banners').select('*').eq('active', true).order('sort').order('created_at', { ascending: false })
  q = orgId ? q.eq('org_id', orgId) : q.is('org_id', null)
  return (await must(q)) as Banner[]
}

export type MyEntry = Team & { division: Division; tournament: Tournament }

/** 내 신청 전부 + 오늘 경기 정보 (홈·팝업에서 같이 씀) */
export function useMine(orgId?: string) {
  const { uid } = useAuth()
  const mine = useLoad(async () => {
    if (!uid) return [] as MyEntry[]
    rpc('housekeeping').catch(() => {})
    let q = supabase.from('entries').select(TEAM_SELECT + ', division:divisions(*), tournament:tournaments(*)')
      .or(`captain_id.eq.${uid},partner_id.eq.${uid}`)
    if (orgId) q = q.eq('org_id', orgId)
    return (await must(q.order('created_at', { ascending: false }))) as unknown as MyEntry[]
  }, [uid, orgId])

  const todayEntries = (mine.data ?? []).filter(e => e.status === 'confirmed' && e.division.play_date === todayKst())
  const key = todayEntries.map(e => e.division_id).join(',')
  const today = useLoad(async () => {
    if (!todayEntries.length) return null
    const divIds = [...new Set(todayEntries.map(e => e.division_id))]
    const tIds = [...new Set(todayEntries.map(e => e.tournament_id))]
    const [draw, teams, venues] = await Promise.all([
      loadDraw(divIds),
      must(supabase.from('entries').select(TEAM_SELECT).in('tournament_id', tIds).eq('status', 'confirmed')) as Promise<Team[]>,
      must(supabase.from('venues').select('*').in('tournament_id', tIds)) as Promise<Venue[]>,
    ])
    const courts = venues.length ? (await must(supabase.from('courts').select('*').in('venue_id', venues.map(v => v.id)))) as Court[] : []
    return { ...draw, teams: teamMap(teams), venues, courts }
  }, [key])

  useLive('mine-' + (orgId ?? 'all'), [{ table: 'entries' }, { table: 'notifications', filter: uid ? `user_id=eq.${uid}` : undefined }], () => mine.reload(), !!uid)
  useLive('mine-m-' + (orgId ?? 'all'), todayEntries.map(e => ({ table: 'matches', filter: `division_id=eq.${e.division_id}` })), () => today.reload(), todayEntries.length > 0)

  const myIds = useMemo(() => new Set(todayEntries.map(e => e.id)), [key]) // eslint-disable-line
  const next = useMemo(() => {
    const t = today.data
    if (!t) return []
    const queue = buildQueue(t.matches.map(m => ({ ...m, players: playersOf(t.teams, [m.entry_a, m.entry_b]) }) as Match & QueueMatch))
    const rank = (m: Match) => (m.status === 'called' ? 0 : m.status === 'playing' ? 1 : m.court_id ? 2 : 3)
    return t.matches
      .filter(m => m.status !== 'finished' && (myIds.has(m.entry_a ?? '') || myIds.has(m.entry_b ?? '')))
      .sort((a, b) => rank(a) - rank(b) || a.match_no - b.match_no)
      .map(m => ({ m, ahead: queue.findIndex(q => q.match.id === m.id) }))
  }, [today.data, myIds])

  return { mine, today, todayEntries, next }
}

/** 오늘 내 다음 경기 카드 */
export function LiveCard({ m, ahead, data, uid, now, entry, then }: {
  m: Match; ahead: number; uid?: string; now: number; entry?: MyEntry
  data: { teams: Map<string, Team>; courts: Court[]; venues: Venue[] }
  then?: { m: Match; ahead: number }
}) {
  const a = m.entry_a ? data.teams.get(m.entry_a) : undefined
  const b = m.entry_b ? data.teams.get(m.entry_b) : undefined
  const meA = !!a && (a.captain_id === uid || a.partner_id === uid)
  const opp = meA ? b : a
  const court = data.courts.find(c => c.id === m.court_id)
  const venue = data.venues.find(v => v.id === court?.venue_id)
  const where = court ? `${data.venues.length > 1 && venue ? venue.name + ' ' : ''}${court.label}` : null
  const called = m.status === 'called'
  const left = called && m.called_at ? Math.max(0, 5 - Math.floor((now - new Date(m.called_at).getTime()) / 60000)) : null
  const head = called ? '지금 코트로 와 주세요' : m.status === 'playing' ? '경기 중' : '내 다음 경기'
  const big = called ? `${where} · ${left}분 안에` : m.status === 'playing' ? (where ?? '경기 중') : where ? `${where} 배정` : ahead >= 0 ? `앞에 ${ahead}경기` : '대기 중'
  const oppName = opp ? [opp.captain?.name, opp.partner?.name].filter(Boolean).join(' · ') : '상대 미정'
  return (
    <Link to={`/d/${m.division_id}?tab=draw`} className={'live-card' + (called ? ' call' : '')}>
      <CourtLines style={{ right: -40, top: 'auto', bottom: -40 }} opacity={0.2} />
      <div className="row" style={{ position: 'relative' }}>
        <span className="tag">LIVE</span>
        <span className="muted2">{entry ? `${entry.tournament.name} · ${entry.division.name}` : ''} · 오늘</span>
      </div>
      <div className="stack" style={{ gap: 2, position: 'relative' }}>
        <span className="muted2">{head}</span>
        <span className="big row" style={{ gap: 8 }}><Icon name={called ? 'zap' : 'court'} size={26} stroke={2.4} />{big}</span>
        <span style={{ fontSize: 14, color: 'rgba(255,255,255,.85)' }}>{m.stage === 'group' ? '예선' : '본선'} {m.match_no}번 · vs {oppName}</span>
      </div>
      <div className="foot" style={{ position: 'relative' }}>
        <span className="muted2 grow row" style={{ gap: 5 }}><Icon name="clock" size={14} />{then ? `다음 경기 · ${then.m.stage === 'group' ? '예선' : '본선'} ${then.m.match_no}번${then.ahead >= 0 ? ` · 앞에 ${then.ahead}경기` : ''}` : '오늘 남은 경기 없음'}</span>
        <b style={{ fontSize: 13 }}>대진표 →</b>
      </div>
    </Link>
  )
}
