import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLive, useLoad, useTick } from '../lib/hooks'
import { loadDraw, loadTeams, loadTournament, teamMap } from '../lib/data'
import { useEnterOrg, useOrg } from '../lib/org'
import { must, supabase } from '../lib/supabase'
import { dateLabel, dateTime, divisionPhase, eventLabel, isMine, phaseLabel, phaseTone, teamClub, teamName, won } from '../lib/format'
import type { Division } from '../lib/types'
import { Badge, Empty, ErrorBox, Seg, Spinner, Tabs, TopBar } from '../components/ui'
import { BracketView, CourtsView, GroupsView, Progress, courtLabel } from '../components/draw'
import { Icon } from '../components/icons'

type Tab = 'info' | 'teams' | 'draw' | 'courts'

export default function DivisionPage() {
  const { id = '' } = useParams()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') as Tab) || 'info'
  const setTab = (t: Tab) => setSp({ tab: t }, { replace: true })
  const { uid, profile, grades, orgs } = useAuth()
  const now = useTick(15000)

  const base = useLoad(async () => {
    const d = (await must(supabase.from('divisions').select('*').eq('id', id).maybeSingle())) as Division | null
    if (!d) throw new Error('부서를 찾을 수 없어요')
    return { d, bundle: await loadTournament(d.tournament_id) }
  }, [id])
  const teams = useLoad(() => loadTeams({ division: id }), [id])
  const draw = useLoad(() => loadDraw([id]), [id])
  useLive('div-' + id, [{ table: 'matches', filter: `division_id=eq.${id}` }], () => draw.reload())
  useLive('div-e-' + id, [{ table: 'entries', filter: `division_id=eq.${id}` }], () => teams.reload())

  const tm = useMemo(() => teamMap(teams.data ?? []), [teams.data])
  const [stage, setStage] = useState<'group' | 'bracket' | null>(null)
  useEnterOrg(base.data?.bundle.tournament.org_id)
  const { path } = useOrg()

  if (base.loading) return <Spinner />
  if (base.error || !base.data) return <><TopBar back /><ErrorBox msg={base.error ?? ''} /></>
  const { d, bundle } = base.data
  const t = bundle.tournament
  const org = orgs.find(o => o.id === t.org_id)
  const ph = divisionPhase(d, now)
  const all = teams.data ?? []
  const confirmed = all.filter(e => e.status === 'confirmed')
  const pending = all.filter(e => e.status === 'payment_pending')
  const waitlist = all.filter(e => e.status === 'waitlisted').sort((a, b) => (a.waitlist_no ?? 0) - (b.waitlist_no ?? 0))
  const myEntry = all.find(e => isMine(e, uid) && !['expired', 'cancelled', 'refunded'].includes(e.status) && !(e.status === 'partner_pending' && e.partner_id === uid))
  const venue = (vid: string | null) => bundle.venues.find(v => v.id === vid)
  const cl = (cid: string | null) => courtLabel(bundle.courts, bundle.venues, cid)
  const matches = draw.data?.matches ?? []
  const hasBracket = matches.some(m => m.stage === 'bracket')
  const curStage = stage ?? (hasBracket ? 'bracket' : 'group')
  const genderOk = !profile || d.event === 'OD' || d.event === 'XD' || (d.event === 'WD' ? profile.gender === 'F' : profile.gender === 'M')
  const gradeOk = !d.allowed_grades?.length || (grades[t.org_id] && d.allowed_grades.includes(grades[t.org_id]))
  const notices = bundle.notices.filter(n => !n.division_id || n.division_id === d.id)

  return (
    <>
      <TopBar back fallback={`/t/${t.id}`} title={`${t.name} · ${d.name}`} />
      <div className="page" style={{ paddingTop: 0 }}>
        <Tabs value={tab} onChange={setTab} options={[['info', '정보'], ['teams', '참가팀'], ['draw', '대진'], ['courts', '코트']]} />

        {tab === 'info' && (
          <>
            {notices.slice(0, 2).map(n => (
              <div key={n.id} className="card tint">
                <div className="between"><b className="card-h">📣 {n.title}</b><span className="tiny">{dateTime(n.created_at)}</span></div>
                {n.body && <p className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{n.body}</p>}
              </div>
            ))}
            <div className="stack">
              <div className="row"><Badge tone={phaseTone[ph]}>{phaseLabel[ph]}</Badge>{t.tier && <Badge>{t.tier}</Badge>}</div>
              <h1 className="title">{d.name}</h1>
              <p className="sub">{eventLabel[d.event]}{d.allowed_grades?.length ? ` · ${d.allowed_grades.join('·')}` : ''}</p>
            </div>
            <dl className="kv">
              <dt><Icon name="calendar" />일시</dt><dd>{dateLabel(d.play_date)}{d.start_time ? ' ' + d.start_time.slice(0, 5) : ''}</dd>
              <dt><Icon name="pin" />장소</dt><dd>{venue(d.group_venue_id)?.name ?? bundle.venues[0]?.name ?? '추후 공지'}
                {d.bracket_venue_id && d.bracket_venue_id !== d.group_venue_id && <div className="small">본선 {venue(d.bracket_venue_id)?.name}</div>}</dd>
              <dt><Icon name="won" />참가비</dt><dd>팀당 {won(d.fee)}</dd>
              <dt><Icon name="users" />접수</dt><dd className="num">{confirmed.length + pending.length}/{d.capacity}팀{waitlist.length ? ` · 대기 ${waitlist.length}` : ''}
                <div className="small">{dateTime(d.entry_opens_at)} ~ {dateTime(d.entry_closes_at)}</div></dd>
              <dt><Icon name="ball" />경기</dt><dd>{d.games_to}게임 · {d.tiebreak_at}:{d.tiebreak_at} 타이브레이크<div className="small">예선 {d.group_size}팀 조 · 조 {d.advance_per_group}위까지 본선</div></dd>
              {d.eligibility_note && <><dt><Icon name="rules" />자격</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{d.eligibility_note}</dd></>}
            </dl>
            {t.prize && <div className="card"><b className="card-h">🏆 상금</b><p className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{t.prize}</p></div>}
            <div className="card">
              <b className="card-h">⭐ 랭킹 포인트</b>
              <div className="chips">{Object.entries(t.points).map(([k, v]) => <span key={k} className="chip">{k} <b className="blue">{v}</b></span>)}</div>
            </div>
            <div className="card">
              <b className="card-h"><Icon name="rules" />취소·환불</b>
              <p className="small">대회 {org?.cancel_days ?? 7}일 전까지 취소할 수 있어요. 입금 후 취소하면 {won(org?.refund_fee ?? 1000)}을 빼고 돌려드려요.
                입금 마감은 신청 후 {org?.deposit_hours ?? 12}시간이에요.</p>
            </div>
            <Link className="small blue" to={`/t/${t.id}`}>대회 전체 보기</Link>

            <div className="sticky-bottom">
              {myEntry ? (
                <Link className="btn secondary" to={path('/me')}>내 신청 · {myEntry.status === 'waitlisted' ? `대기 ${myEntry.waitlist_no}번` : { partner_pending: '파트너 대기', payment_pending: '입금 대기', confirmed: '확정', cancel_requested: '환불 대기' }[myEntry.status as string] ?? ''}</Link>
              ) : ph === 'open' ? (
                !uid ? <Link className="btn" to={`/login?next=/apply/${d.id}`}>로그인하고 신청</Link>
                : !genderOk ? <button className="btn" disabled>{eventLabel[d.event]} 부서예요</button>
                : !gradeOk ? <button className="btn" disabled>등급이 맞지 않아요 ({grades[t.org_id] ?? '등급 미입력'})</button>
                : <Link className="btn" to={`/apply/${d.id}`}>{confirmed.length + pending.length >= d.capacity ? '대기 신청' : '신청하기'}</Link>
              ) : ph === 'soon' ? <button className="btn" disabled>{dateTime(d.entry_opens_at)} 접수 시작</button> : null}
            </div>
          </>
        )}

        {tab === 'teams' && (
          teams.loading ? <Spinner /> : (
            <div className="stack-lg">
              <div className="small">확정 {confirmed.length}팀 · 입금 대기 {pending.length}팀 · 대기 {waitlist.length}팀</div>
              {!all.length && <Empty>아직 신청한 팀이 없어요</Empty>}
              {confirmed.length > 0 && <TeamList title="확정" teams={confirmed} uid={uid} />}
              {pending.length > 0 && <TeamList title="입금 대기" teams={pending} uid={uid} />}
              {waitlist.length > 0 && <TeamList title="대기" teams={waitlist} uid={uid} numbered />}
            </div>
          )
        )}

        {tab === 'draw' && (
          draw.loading ? <Spinner /> : (
            <div className="stack-lg">
              {hasBracket && matches.some(m => m.stage === 'group') && (
                <Seg value={curStage} onChange={setStage} options={[['group', '예선'], ['bracket', '본선']]} />
              )}
              {curStage === 'group'
                ? <GroupsView groups={draw.data!.groups} groupEntries={draw.data!.groupEntries} matches={matches.filter(m => m.stage === 'group')} teams={tm} uid={uid} advance={d.advance_per_group} courtName={cl} />
                : <BracketView matches={matches} teams={tm} uid={uid} courtName={cl} title={`${t.name} ${d.name} 본선`} />}
            </div>
          )
        )}

        {tab === 'courts' && (
          <div className="stack-lg">
            <Progress matches={matches} />
            <CourtsView courts={bundle.courts} venues={bundle.venues} matches={matches} teams={tm} now={now} uid={uid} />
            <p className="tiny">이 부서 경기만 보여요. 코트 배정과 호출은 알림으로도 보내 드려요.</p>
          </div>
        )}
      </div>
    </>
  )
}

function TeamList({ title, teams, uid, numbered }: { title: string; teams: import('../lib/types').Team[]; uid?: string; numbered?: boolean }) {
  return (
    <div className="stack">
      <b>{title} {teams.length}</b>
      <div className="list">
        {teams.map((e, i) => (
          <div key={e.id} className="row" style={isMine(e, uid) ? { background: 'var(--light)' } : undefined}>
            <span className="small num" style={{ width: 28 }}>{numbered ? e.waitlist_no : i + 1}</span>
            <div className="grow"><div style={{ fontWeight: 600 }}>{teamName(e)}</div><div className="tiny ellipsis">{teamClub(e)}</div></div>
          </div>
        ))}
      </div>
    </div>
  )
}
