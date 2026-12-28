import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLoad } from '../lib/hooks'
import { must, supabase } from '../lib/supabase'
import { dateTime } from '../lib/format'
import type { Banner, Notice } from '../lib/types'
import { Empty, ErrorBox, Spinner, TopBar } from '../components/ui'
import { Icon } from '../components/icons'

/** 단체 공지사항: 단체 공지(배너) + 그 단체 대회들의 공지 */
export default function Notices() {
  const { code = '' } = useParams()
  const { orgs } = useAuth()
  const org = orgs.find(o => o.code === code.toUpperCase())
  const data = useLoad(async () => {
    if (!org) return []
    const [b, n] = await Promise.all([
      must(supabase.from('banners').select('*').eq('org_id', org.id).eq('kind', 'notice').order('created_at', { ascending: false }).limit(50)),
      must(supabase.from('notices').select('*, tournament:tournaments!inner(id, name, org_id)').eq('tournament.org_id', org.id).order('created_at', { ascending: false }).limit(100)),
    ])
    const rows = [
      ...(b as (Banner & { created_at: string })[]).map(x => ({ id: x.id, title: x.title, body: x.body, at: x.created_at, from: org.code, to: x.link_url })),
      ...(n as (Notice & { tournament: { id: string; name: string } })[]).map(x => ({ id: x.id, title: x.title, body: x.body, at: x.created_at, from: x.tournament.name, to: `/t/${x.tournament.id}` })),
    ]
    return rows.sort((a, z) => z.at.localeCompare(a.at))
  }, [org?.id])
  return (
    <>
      <TopBar back title={`${org?.code ?? ''} 공지사항`} />
      <div className="page">
        {data.loading ? <Spinner /> : data.error ? <ErrorBox msg={data.error} /> : !(data.data ?? []).length ? <Empty emoji="📭">공지가 없어요</Empty> : (
          <div className="list">
            {(data.data ?? []).map(r => {
              const inner = (
                <>
                  <div className="between"><span className="tiny row" style={{ gap: 4, color: 'var(--blue)', fontWeight: 700 }}><Icon name="megaphone" size={14} />{r.from}</span><span className="tiny">{dateTime(r.at)}</span></div>
                  <b>{r.title}</b>
                  {r.body && <p className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{r.body}</p>}
                </>
              )
              return r.to && !/^https?:/.test(r.to)
                ? <Link key={r.id} to={r.to} className="stack" style={{ gap: 4 }}>{inner}</Link>
                : r.to ? <a key={r.id} href={r.to} target="_blank" rel="noreferrer" className="stack" style={{ gap: 4 }}>{inner}</a>
                : <div key={r.id} className="stack" style={{ gap: 4 }}>{inner}</div>
            })}
          </div>
        )}
      </div>
    </>
  )
}
