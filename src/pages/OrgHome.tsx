import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLoad, useTick } from '../lib/hooks'
import { must, rpc, supabase } from '../lib/supabase'
import { dateLabel, divisionPhase, remain, teamName, todayKst, won } from '../lib/format'
import type { Division, Tournament, Venue } from '../lib/types'
import { CopyButton, Empty, Sheet, Spinner, useAction } from '../components/ui'
import { LiveCard, loadBanners, useMine, type MyEntry } from '../components/home'
import { addDays } from './Home'
import { Icon, IconDot } from '../components/icons'

type Div = Division & { tournament: Tournament }

/** 단체 홈: 공지 띠 → (참가 중인 대회) → 상시 메뉴 → 접수 중 → 랭킹 */
export default function OrgHome() {
  const { code = '' } = useParams()
  const { orgs, uid, loading, adminOrgs } = useAuth()
  const org = orgs.find(o => o.code === code.toUpperCase())
  const now = useTick(30000)
  const today = todayKst()
  const [notice, setNotice] = useState(0)
  const [pay, setPay] = useState<MyEntry | null>(null)
  const [rules, setRules] = useState(false)
  const { busy, run } = useAction()

  const banners = useLoad(() => (org ? loadBanners(org.id) : Promise.resolve([])), [org?.id])
  const nb = (banners.data ?? []).length
  useEffect(() => { if (nb < 2) return; const t = setInterval(() => setNotice(n => n + 1), 5000); return () => clearInterval(t) }, [nb])
  const { mine, today: todayData, todayEntries, next } = useMine(org?.id)
  const divs = useLoad(async () => org ? ((await must(supabase.from('divisions').select('*, tournament:tournaments!inner(*)')
    .eq('tournament.org_id', org.id).gte('play_date', today).lte('play_date', addDays(today, 120)).order('entry_closes_at').limit(80))) as Div[]) : [], [org?.id])
  const open = useMemo(() => (divs.data ?? []).filter(d => d.tournament.published && ['open', 'soon'].includes(divisionPhase(d, now))), [divs.data, now])
  const ids = open.map(d => d.id)
  const counts = useLoad(async () => ids.length
    ? ((await must(supabase.from('entries').select('division_id').in('division_id', ids).in('status', ['payment_pending', 'confirmed']))) as { division_id: string }[])
      .reduce<Record<string, number>>((a, r) => ({ ...a, [r.division_id]: (a[r.division_id] ?? 0) + 1 }), {})
    : {}, [ids.join(',')])
  const venues = useLoad(async () => {
    const t = [...new Set(open.map(d => d.tournament_id))]
    return t.length ? (await must(supabase.from('venues').select('*').in('tournament_id', t))) as Venue[] : []
  }, [ids.join(',')])
  const ranking = useLoad(async () => {
    if (!org) return null
    const season = Number(today.slice(0, 4))
    const rows = (await must(supabase.from('points').select('division_name').eq('org_id', org.id).eq('season', season).limit(1000))) as { division_name: string }[]
    if (!rows.length) return null
    const tally = rows.reduce<Record<string, number>>((a, r) => ({ ...a, [r.division_name]: (a[r.division_name] ?? 0) + 1 }), {})
    const name = Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0]
    const top = await rpc<{ user_id: string; name: string; club: string | null; total: number; rank: number }[]>('ranking', { p_org: org.id, p_season: season, p_division_name: name })
    return { name, top: top.slice(0, 3) }
  }, [org?.id])

  if (loading) return <Spinner />
  if (!org || (!org.active && !adminOrgs.includes(org.id))) return <Navigate to="/" replace />
  const list = (mine.data ?? []).filter(e => e.division.play_date >= today)
  const invites = list.filter(e => e.status === 'partner_pending' && e.partner_id === uid)
  const waiting = list.filter(e => e.status === 'partner_pending' && e.captain_id === uid)
  const payments = list.filter(e => e.status === 'payment_pending')
  const hasMyZone = next.length > 0 || invites.length + waiting.length + payments.length > 0
  const b = (banners.data ?? [])[notice % Math.max(1, (banners.data ?? []).length)]
  const entryOf = (m: { entry_a: string | null; entry_b: string | null }) => todayEntries.find(e => e.id === m.entry_a || e.id === m.entry_b)

  return (
    <>
      <header className="topbar">
        <Link to="/" className="icon-btn" aria-label="처음으로">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </Link>
        <div className="grow"><h1 style={{ fontSize: 20, fontWeight: 900 }}>{org.code}</h1><div className="tiny" style={{ color: 'var(--sub)' }}>{org.name}</div></div>
        <Link to={uid ? '/me?tab=noti' : '/login'} className="icon-btn" aria-label={uid ? '알림' : '로그인'}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg></Link>
        <Link to="/" className="icon-btn" aria-label="홈"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg></Link>
      </header>
      <div className="page" style={{ gap: 24 }}>
        {b && (
          <Link to={b.link_url && !/^https?:/.test(b.link_url) ? b.link_url : `/o/${org.code}/notices`} className="notice-bar">
            <Icon name={b.kind === 'ad' ? 'gift' : 'megaphone'} size={17} style={{ color: 'var(--blue)' }} /><span className="k">{b.kind === 'ad' ? '광고' : '공지'}</span>
            <span className="t">{b.title}</span>
            {(banners.data ?? []).length > 1 && (
              <button className="tiny" aria-label="다음 공지" onClick={e => { e.preventDefault(); setNotice(n => n + 1) }}>{(notice % banners.data!.length) + 1}/{banners.data!.length}</button>
            )}
          </Link>
        )}

        {hasMyZone && (
          <>
            <section className="stack" aria-label="참가 중인 대회" style={{ gap: 10 }}>
              <h2 className="h2 row" style={{ gap: 6 }}><span className="live-dot" />참가 중인 대회</h2>
              {next.length > 0 && todayData.data && (
                <LiveCard m={next[0].m} ahead={next[0].ahead} then={next[1]} data={todayData.data} uid={uid} now={now} entry={entryOf(next[0].m)} />
              )}
              {todayEntries.length > 0 && !next.length && todayData.data && (
                <Link to={`/d/${todayEntries[0].division_id}?tab=draw`} className="todo"><IconDot name="check" tone="gray" /><b className="grow">오늘 남은 경기가 없어요</b><span className="small blue">대진표</span></Link>
              )}
              {invites.map(e => (
                <div key={e.id} className="todo">
                  <IconDot name="invite" />
                  <div className="grow"><b style={{ fontSize: 14 }}>{e.captain?.name} 님의 파트너 초대</b><div className="tiny" style={{ color: 'var(--sub)' }}>{e.tournament.name} · {e.division.name}</div></div>
                  <button className="btn sm" disabled={busy} onClick={() => run(() => rpc('respond_invite', { p_entry: e.id, p_accept: true }).then(mine.reload), '수락했어요')}>수락</button>
                </div>
              ))}
              {payments.map(e => (
                <button key={e.id} className="todo" style={{ textAlign: 'left' }} onClick={() => setPay(e)}>
                  <IconDot name="bank" />
                  <div className="grow"><b style={{ fontSize: 14 }}>입금 대기 · {e.deadline ? remain(e.deadline, now) + ' 남음' : ''}</b><div className="tiny" style={{ color: 'var(--sub)' }}>{e.tournament.name} {e.division.name} · {won(e.amount)}</div></div>
                  <span className="small blue" style={{ fontWeight: 700 }}>입금 정보</span>
                </button>
              ))}
              {waiting.map(e => (
                <Link key={e.id} to={`/o/${org.code}/me`} className="todo">
                  <IconDot name="hourglass" tone="gray" />
                  <div className="grow"><b style={{ fontSize: 14 }}>{e.partner ? `${e.partner.name} 님 수락 대기` : '파트너 초대 링크 보내기'}</b><div className="tiny" style={{ color: 'var(--sub)' }}>{e.tournament.name} · {e.division.name}</div></div>
                </Link>
              ))}
            </section>
            <div className="zone-gap" aria-hidden="true" />
          </>
        )}

        <nav className="quick q3" aria-label="바로가기">
          <Link to={`/o/${org.code}/notices`}><span><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1z" /><path d="M16 9a3 3 0 0 1 0 6" /></svg></span>공지사항</Link>
          <Link to={`/o/${org.code}/tournaments?f=done`}><span><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg></span>지난 결과</Link>
          <button onClick={() => setRules(true)}><span><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg></span>참가 안내</button>
        </nav>

        <section className="stack-lg" aria-label="접수 중인 대회">
          <div className="between"><h2 className="h2">🎾 접수 중인 대회</h2><Link to={`/o/${org.code}/tournaments`} className="small">전체</Link></div>
          {divs.loading ? <Spinner /> : !open.length ? <Empty emoji="🗓️">지금 접수 중인 대회가 없어요</Empty> : (
            <div className="hscroll">
              {open.map(d => {
                const ph = divisionPhase(d, now)
                const n = counts.data?.[d.id] ?? 0
                const left = Math.ceil((new Date(ph === 'soon' ? d.entry_opens_at : d.entry_closes_at).getTime() - now) / 864e5)
                const v = (venues.data ?? []).find(x => x.id === d.group_venue_id) ?? (venues.data ?? []).find(x => x.tournament_id === d.tournament_id)
                return (
                  <Link key={d.id} to={`/d/${d.id}`} className="t-card">
                    <div className={'top' + (ph === 'open' && left <= 2 ? ' hot' : '')}>
                      {d.tournament.tier ? <span className="tier">{d.tournament.tier}</span> : <span />}
                      <b style={{ fontSize: 13, color: ph === 'open' && left <= 2 ? 'var(--blue)' : 'var(--sub)' }}>{ph === 'soon' ? `${left}일 뒤 접수` : left <= 0 ? '오늘 마감' : `마감 D-${left}`}</b>
                    </div>
                    <div className="body">
                      <b style={{ fontSize: 16 }} className="ellipsis">{d.tournament.name} {d.name}</b>
                      <span className="small ellipsis row" style={{ gap: 4 }}><Icon name="calendar" size={14} />{dateLabel(d.play_date)}</span>
                      {v && <span className="small ellipsis row" style={{ gap: 4 }}><Icon name="pin" size={14} />{v.name}</span>}
                      <div className="bar4"><div style={{ width: Math.min(100, Math.round((n / d.capacity) * 100)) + '%' }} /></div>
                      <span className="tiny" style={{ color: 'var(--sub)' }}>{n}/{d.capacity}팀 접수</span>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </section>

        {ranking.data && (
          <section className="stack" aria-label="랭킹">
            <div className="between"><h2 className="h2">🏆 {ranking.data.name} 랭킹</h2><Link to={`/o/${org.code}/ranking`} className="small">{today.slice(0, 4)} 전체</Link></div>
            {ranking.data.top.map(r => (
              <div key={r.user_id} className="row" style={{ gap: 14, padding: '8px 0' }}>
                <b className="num" style={{ width: 24, fontSize: 20 }}>{['🥇', '🥈', '🥉'][r.rank - 1] ?? r.rank}</b>
                <div className="grow"><b>{r.name}</b><div className="tiny" style={{ color: 'var(--sub)' }}>{r.club}</div></div>
                <b className="num">{r.total.toLocaleString()}</b>
              </div>
            ))}
          </section>
        )}
      </div>

      <Sheet open={rules} onClose={() => setRules(false)}>
        <h2 className="h2">{org.code} 참가 안내</h2>
        <dl className="kv">
          <dt>🤝 신청</dt><dd>파트너를 이름으로 찾거나 초대 링크를 보내요. 파트너가 수락하면 자리가 잡혀요</dd>
          <dt>💳 입금</dt><dd>수락 후 {org.deposit_hours}시간 안에 {org.bank_name ? `${org.bank_name} ${org.account_number}(${org.account_holder})` : '단체 계좌'}로. 입금자명은 앱이 알려 주는 대로</dd>
          <dt>↩️ 취소</dt><dd>입금 전엔 바로. 입금 후엔 대회 {org.cancel_days}일 전까지, 수수료 {won(org.refund_fee)}을 빼고 환불</dd>
          <dt>⏳ 정원</dt><dd>정원이 차면 대기 순번을 받고, 자리가 나면 순서대로 알려 드려요</dd>
          <dt>📣 당일</dt><dd>코트 호출 알림이 오면 5분 안에 코트로 와 주세요</dd>
        </dl>
      </Sheet>
      <Sheet open={!!pay} onClose={() => setPay(null)}>
        {pay && (
          <>
            <h2 className="h2">입금 정보</h2>
            <span className="small">{pay.tournament.name} · {pay.division.name} · {teamName(pay)}</span>
            <dl className="kv">
              <dt>계좌</dt><dd>{org.bank_name} {org.account_number}<div className="tiny">{org.account_holder}</div></dd>
              <dt>금액</dt><dd className="num">{won(pay.amount)}</dd>
              <dt>입금자명</dt><dd className="blue">{pay.deposit_name}</dd>
              <dt>마감</dt><dd>{pay.deadline ? `${remain(pay.deadline, now)} 남음` : ''}</dd>
            </dl>
            <span className="tiny">입금자명을 이대로 적으면 바로 확정돼요</span>
            <div className="btn-row">
              <CopyButton text={org.account_number ?? ''} label="계좌 복사" />
              <CopyButton text={`${org.bank_name} ${org.account_number} ${pay.amount}원 입금자명 ${pay.deposit_name}`} label="전부 복사" />
            </div>
            <span className="small">{dateLabel(pay.division.play_date)} 경기</span>
          </>
        )}
      </Sheet>
    </>
  )
}
