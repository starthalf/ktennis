import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLoad } from '../lib/hooks'
import { loadTournament } from '../lib/data'
import { useEnterOrg } from '../lib/org'
import { must, supabase } from '../lib/supabase'
import { dateLabel, dateTime, divisionPhase, eventLabel, phaseLabel, phaseTone, won } from '../lib/format'
import { Badge, ErrorBox, Spinner, TopBar } from '../components/ui'

export default function TournamentPage() {
  const { id = '' } = useParams()
  const { uid, adminOrgs } = useAuth()
  const { data, loading, error } = useLoad(() => loadTournament(id), [id])
  useEnterOrg(data?.tournament?.org_id)
  const counts = useLoad(async () => {
    const rows = (await must(supabase.from('entries').select('division_id, status').eq('tournament_id', id).in('status', ['payment_pending', 'confirmed']))) as { division_id: string }[]
    return rows.reduce<Record<string, number>>((a, r) => ({ ...a, [r.division_id]: (a[r.division_id] ?? 0) + 1 }), {})
  }, [id])
  const staff = useLoad(async () => uid ? ((await must(supabase.from('staff').select('role').eq('tournament_id', id).eq('user_id', uid))) as unknown[]).length > 0 : false, [id, uid])

  if (loading) return <Spinner />
  if (error || !data) return <><TopBar back /><ErrorBox msg={error ?? '대회를 찾을 수 없어요'} /></>
  const { tournament: t, divisions, venues, notices } = data
  const isAdmin = adminOrgs.includes(t.org_id)
  return (
    <>
      <TopBar back title={t.name} />
      <div className="page">
        {t.poster_url && <img className="poster" src={t.poster_url} alt="" />}
        <div className="stack">
          {t.tier && <Badge tone="blue">{t.tier}</Badge>}
          <h1 className="title">{t.name}</h1>
          {t.description && <p className="sub" style={{ whiteSpace: 'pre-wrap' }}>{t.description}</p>}
        </div>

        {(staff.data || isAdmin) && (
          <div className="btn-row">
            <Link className="btn md dark" to={`/ops/${t.id}`}>현장 운영</Link>
            <Link className="btn md secondary" to={`/hq/${t.id}`}>본부</Link>
            {isAdmin && <Link className="btn md ghost" to={`/admin/t/${t.id}`}>관리</Link>}
          </div>
        )}

        {notices.slice(0, 3).map(n => (
          <div key={n.id} className="card tint">
            <div className="between"><b>{n.title}</b><span className="tiny">{dateTime(n.created_at)}</span></div>
            {n.body && <p className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{n.body}</p>}
          </div>
        ))}

        <h2 className="h2">부서</h2>
        <div className="list">
          {divisions.map(d => {
            const ph = divisionPhase(d)
            const n = counts.data?.[d.id] ?? 0
            return (
              <Link key={d.id} to={`/d/${d.id}`} className="stack" style={{ gap: 4 }}>
                <div className="between"><b>{d.name}</b><Badge tone={phaseTone[ph]}>{phaseLabel[ph]}</Badge></div>
                <div className="small">{dateLabel(d.play_date)} · {eventLabel[d.event]} · {won(d.fee)}</div>
                <div className="small num">접수 {n}/{d.capacity}팀 · {ph === 'soon' ? `${dateTime(d.entry_opens_at)} 시작` : `${dateTime(d.entry_closes_at)} 마감`}</div>
              </Link>
            )
          })}
        </div>

        {venues.length > 0 && (
          <>
            <h2 className="h2">경기장</h2>
            <div className="list">
              {venues.map(v => (
                <a key={v.id} className="between" target="_blank" rel="noreferrer" href={`https://map.naver.com/p/search/${encodeURIComponent(v.address || v.name)}`}>
                  <div className="grow"><b>{v.name}</b>{v.address && <div className="small">{v.address}</div>}</div>
                  <span className="small blue">길찾기</span>
                </a>
              ))}
            </div>
          </>
        )}
        {t.prize && <><h2 className="h2">상금</h2><p className="sub" style={{ whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{t.prize}</p></>}
      </div>
    </>
  )
}
