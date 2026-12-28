import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useOrg } from '../lib/org'
import { useLoad } from '../lib/hooks'
import { must, rpc, supabase } from '../lib/supabase'
import { Empty, ErrorBox, Spinner, TopBar } from '../components/ui'

interface Row { user_id: string; name: string; club: string | null; total: number; events: number; rank: number }

export default function Ranking() {
  const { uid, loading } = useAuth()
  const { org } = useOrg()
  const year = new Date().getFullYear()
  const [season, setSeason] = useState(year)
  const [div, setDiv] = useState<string>('')
  const [q, setQ] = useState('')
  const orgId = org?.id ?? ''
  const names = useLoad(async () => orgId
    ? [...new Set(((await must(supabase.from('points').select('division_name').eq('org_id', orgId).eq('season', season))) as { division_name: string }[]).map(x => x.division_name))]
    : [], [orgId, season])
  const rows = useLoad(async () => orgId ? rpc<Row[]>('ranking', { p_org: orgId, p_season: season, p_division_name: div || null }) : [], [orgId, season, div])
  const list = (rows.data ?? []).filter(r => !q.trim() || (r.name + (r.club ?? '')).includes(q.trim()))
  if (!loading && !org) return <Navigate to="/" replace />
  return (
    <>
      <TopBar back={org ? `/o/${org.code}` : '/'} title={`${org?.code ?? ''} 랭킹`} right={
        <select className="input" style={{ width: 110, height: 40 }} value={season} onChange={e => setSeason(Number(e.target.value))}>
          {[year, year - 1, year - 2].map(y => <option key={y} value={y}>{y}년</option>)}
        </select>} />
      <div className="page">
        <div className="chips">
          <button className={'chip ' + (!div ? 'on' : '')} onClick={() => setDiv('')}>전체</button>
          {(names.data ?? []).map(n => <button key={n} className={'chip ' + (div === n ? 'on' : '')} onClick={() => setDiv(n)}>{n}</button>)}
        </div>
        <input className="input" placeholder="이름으로 찾기" value={q} onChange={e => setQ(e.target.value)} />
        {rows.loading ? <Spinner /> : rows.error ? <ErrorBox msg={rows.error} /> : !list.length ? <Empty emoji="🏅">아직 포인트가 없어요</Empty> : (
          <div className="list">
            {list.slice(0, 200).map(r => (
              <div key={r.user_id} className="row" style={r.user_id === uid ? { background: 'var(--light)' } : undefined}>
                <b className="num" style={{ width: 32, fontSize: r.rank <= 3 ? 22 : undefined, color: r.rank <= 3 ? 'var(--blue)' : undefined }}>{['🥇', '🥈', '🥉'][r.rank - 1] ?? r.rank}</b>
                <div className="grow"><div style={{ fontWeight: 600 }}>{r.name}</div><div className="tiny">{r.club ?? ''} · {r.events}개 대회</div></div>
                <b className="num blue">{r.total}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
