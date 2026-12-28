import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLoad } from '../lib/hooks'
import { must, supabase } from '../lib/supabase'
import { dateLabel, divisionPhase, phaseLabel, phaseTone, type Phase } from '../lib/format'
import type { Division, Tournament } from '../lib/types'
import { Badge, Empty, ErrorBox, Spinner, TopBar } from '../components/ui'

type T = Tournament & { divisions: Division[] }
const FILTERS: [string, string][] = [['all', '전체'], ['open', '접수 중'], ['soon', '접수 예정'], ['now', '진행·마감'], ['done', '종료']]

export default function Tournaments() {
  const { orgs } = useAuth()
  const [f, setF] = useState('all')
  const [params] = useSearchParams()
  const [org, setOrg] = useState('')
  const code = params.get('org')?.toUpperCase()
  useEffect(() => { const o = orgs.find(x => x.code === code); if (o) setOrg(o.id) }, [code, orgs])
  const { data, loading, error } = useLoad(async () =>
    (await must(supabase.from('tournaments').select('*, divisions(*)').eq('published', true).order('created_at', { ascending: false }).limit(200))) as T[], [])

  const groups = useMemo(() => {
    const now = Date.now()
    const list = (data ?? [])
      .filter(t => !org || t.org_id === org)
      .map(t => {
        const ds = [...t.divisions].sort((a, b) => a.play_date.localeCompare(b.play_date) || a.sort - b.sort)
        const phases = ds.map(d => divisionPhase(d, now))
        const first = ds[0]?.play_date ?? t.created_at.slice(0, 10)
        return { t, ds, phases, first }
      })
      .filter(({ phases }) => f === 'all' || (f === 'now' ? phases.some(p => p === 'closed' || p === 'today') : f === 'done' ? phases.length > 0 && phases.every(p => p === 'done') : phases.includes(f as Phase)))
      .sort((a, b) => (f === 'done' ? b.first.localeCompare(a.first) : a.first.localeCompare(b.first)))
    const byMonth = new Map<string, typeof list>()
    for (const x of list) { const k = x.first.slice(0, 7); byMonth.set(k, [...(byMonth.get(k) ?? []), x]) }
    return [...byMonth.entries()]
  }, [data, f, org])

  return (
    <>
      <TopBar title="대회" />
      <div className="page">
        {orgs.length > 1 && (
          <div className="chips">
            <button className={'chip ' + (!org ? 'on' : '')} onClick={() => setOrg('')}>전체 단체</button>
            {orgs.map(o => <button key={o.id} className={'chip ' + (org === o.id ? 'on' : '')} onClick={() => setOrg(o.id)}>{o.code}</button>)}
          </div>
        )}
        <div className="chips">{FILTERS.map(([k, l]) => <button key={k} className={'chip ' + (f === k ? 'on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
        {loading ? <Spinner /> : error ? <ErrorBox msg={error} /> : !groups.length ? <Empty>대회가 없어요</Empty> : groups.map(([month, items]) => (
          <div key={month} className="stack">
            <h2 className="h2">{Number(month.slice(5))}월</h2>
            {items.map(({ t, ds, phases }) => (
              <Link key={t.id} to={`/t/${t.id}`} className="card tap">
                <div className="between"><b className="ellipsis">{t.tier ? `[${t.tier}] ` : ''}{t.name}</b>
                  {orgs.length > 1 && <span className="tiny">{orgs.find(o => o.id === t.org_id)?.code}</span>}</div>
                <div className="stack" style={{ gap: 6 }}>
                  {ds.map((d, i) => (
                    <div key={d.id} className="between small">
                      <span className="ellipsis">{d.name} · {dateLabel(d.play_date)}</span>
                      <Badge tone={phaseTone[phases[i]]}>{phaseLabel[phases[i]]}</Badge>
                    </div>
                  ))}
                  {!ds.length && <span className="small">부서 준비 중</span>}
                </div>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
