import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useOrg } from '../lib/org'
import { useLoad } from '../lib/hooks'
import { must, rpc, supabase } from '../lib/supabase'
import { dateLabel, eventLabel, won } from '../lib/format'
import type { Division, Entry, Tournament } from '../lib/types'
import { Badge, Empty, ErrorBox, Seg, Sheet, Spinner, TopBar, shareLink, useAction, useToast } from '../components/ui'

interface Player { id: string; name: string; gender: 'M' | 'F'; club: string | null; grade: string | null }

export default function Apply() {
  const { divisionId = '' } = useParams()
  const { uid, profile } = useAuth()
  const nav = useNavigate()
  const { path: orgPath } = useOrg()
  const toast = useToast()
  const [mode, setMode] = useState<'search' | 'link'>('search')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Player[] | null>(null)
  const [pick, setPick] = useState<Player | null>(null)
  const { busy, run } = useAction()

  const base = useLoad(async () => {
    const d = (await must(supabase.from('divisions').select('*, tournament:tournaments(*)').eq('id', divisionId).maybeSingle())) as (Division & { tournament: Tournament }) | null
    if (!d) throw new Error('부서를 찾을 수 없어요')
    // 예전에 같이 나간 파트너
    const past = (await must(supabase.from('entries').select('captain_id, partner_id, captain:profiles!entries_captain_id_fkey(id,name,gender,club), partner:profiles!entries_partner_id_fkey(id,name,gender,club)')
      .or(`captain_id.eq.${uid},partner_id.eq.${uid}`).not('partner_id', 'is', null).order('created_at', { ascending: false }).limit(20))) as unknown as { captain: Player; partner: Player }[]
    const seen = new Map<string, Player>()
    for (const e of past) { const o = e.captain.id === uid ? e.partner : e.captain; if (o && !seen.has(o.id)) seen.set(o.id, { ...o, grade: null }) }
    return { d, recent: [...seen.values()].slice(0, 5) }
  }, [divisionId, uid])

  if (base.loading) return <Spinner />
  if (base.error || !base.data) return <><TopBar back /><ErrorBox msg={base.error ?? ''} /></>
  const { d, recent } = base.data
  const wantGender = d.event === 'WD' ? 'F' : d.event === 'MD' ? 'M' : d.event === 'XD' ? (profile?.gender === 'F' ? 'M' : 'F') : null

  const search = () => run(async () => {
    const r = await rpc<Player[]>('search_players', { p_q: q.trim(), p_org: d.tournament.org_id })
    setResults(r)
  })

  const submit = (partner: string | null) => run(async () => {
    const e = await rpc<Entry>('apply_entry', { p_division: d.id, p_partner: partner })
    if (!partner) {
      const inv = (await must(supabase.from('entry_invites').select('token').eq('entry_id', e.id).maybeSingle())) as { token: string } | null
      if (inv) await shareLink(`${location.origin}/join/${inv.token}`, `${d.tournament.name} ${d.name} 파트너 초대`, toast)
    }
    nav(orgPath('/me'), { replace: true })
  }, partner ? '초대를 보냈어요' : '신청했어요. 파트너에게 링크를 보내 주세요')

  const list = (results ?? []).filter(p => !wantGender || p.gender === wantGender)
  const card = (p: Player) => (
    <button key={p.id} className="between" style={{ textAlign: 'left' }} onClick={() => setPick(p)}>
      <div className="grow">
        <div style={{ fontWeight: 600 }}>{p.name} <span className="tiny">{p.gender === 'F' ? '여' : '남'}</span></div>
        <div className="small">{p.club || '클럽 없음'}</div>
      </div>
      {p.grade && <Badge>{p.grade}</Badge>}
    </button>
  )

  return (
    <>
      <TopBar back fallback={`/d/${divisionId}`} title="신청" />
      <div className="page">
        <div className="card tint">
          <b>{d.tournament.name} · {d.name}</b>
          <span className="small">{dateLabel(d.play_date)} · {eventLabel[d.event]} · 팀당 {won(d.fee)}</span>
        </div>
        <h2 className="h2">파트너</h2>
        <Seg value={mode} onChange={setMode} options={[['search', '이름으로 찾기'], ['link', '링크로 초대']]} />
        {mode === 'search' ? (
          <>
            <form className="row" onSubmit={e => { e.preventDefault(); if (q.trim().length >= 2) search() }}>
              <input className="input grow" placeholder="파트너 이름 (2자 이상)" value={q} onChange={e => setQ(e.target.value)} />
              <button className="btn md" disabled={busy || q.trim().length < 2}>찾기</button>
            </form>
            {results === null ? (
              recent.length > 0 && <div className="stack"><span className="small">같이 나갔던 파트너</span><div className="list">{recent.map(card)}</div></div>
            ) : list.length ? <div className="list">{list.map(card)}</div> : <Empty>찾는 분이 없어요. 링크로 초대해 보세요</Empty>}
          </>
        ) : (
          <div className="stack-lg">
            <p className="sub">링크를 받은 파트너가 수락하면 입금 안내가 나와요. 파트너가 아직 가입하지 않았어도 돼요.</p>
            <button className="btn" disabled={busy} onClick={() => submit(null)}>신청하고 링크 보내기</button>
          </div>
        )}
      </div>
      <Sheet open={!!pick} onClose={() => setPick(null)}>
        {pick && (
          <>
            <h2 className="h2">{pick.name} 님에게 초대를 보낼까요?</h2>
            <p className="sub">{pick.club || '클럽 없음'}{pick.grade ? ` · ${pick.grade}` : ''}. 수락하면 입금 안내가 나와요.</p>
            <div className="btn-row">
              <button className="btn ghost" onClick={() => setPick(null)}>취소</button>
              <button className="btn" disabled={busy} onClick={() => submit(pick.id)}>초대 보내기</button>
            </div>
          </>
        )}
      </Sheet>
    </>
  )
}
