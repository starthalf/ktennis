import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useOrg } from '../lib/org'
import { useLoad } from '../lib/hooks'
import { must, rpc, supabase } from '../lib/supabase'
import { dateLabel, won } from '../lib/format'
import { ErrorBox, Spinner, TopBar, useAction } from '../components/ui'

interface Info { entry_id: string; division_id: string; division_name: string; tournament_name: string; captain_name: string; status: string; has_partner: boolean; play_date?: string; fee?: number }

/** /join/:token (링크 초대) 와 /invite/:entryId (지정 초대) */
export default function Invite() {
  const { token, entryId } = useParams()
  const { uid, profile, loading } = useAuth()
  const nav = useNavigate()
  const { path: orgPath } = useOrg()
  const { busy, run } = useAction()
  const here = location.pathname

  const info = useLoad(async (): Promise<Info | null> => {
    if (token) {
      const r = (await rpc<Info[]>('invite_info', { p_token: token }))[0]
      if (!r) return null
      const d = (await must(supabase.from('divisions').select('play_date, fee').eq('id', r.division_id).maybeSingle())) as { play_date: string; fee: number } | null
      return { ...r, ...d }
    }
    const e = (await must(supabase.from('entries').select('id, status, partner_id, division:divisions(id, name, play_date, fee), tournament:tournaments(name), captain:profiles!entries_captain_id_fkey(name)').eq('id', entryId!).maybeSingle())) as unknown as
      { id: string; status: string; partner_id: string | null; division: { id: string; name: string; play_date: string; fee: number }; tournament: { name: string }; captain: { name: string } } | null
    if (!e) return null
    return { entry_id: e.id, division_id: e.division.id, division_name: e.division.name, tournament_name: e.tournament.name, captain_name: e.captain.name, status: e.status, has_partner: !!e.partner_id, play_date: e.division.play_date, fee: e.division.fee }
  }, [token, entryId])

  if (loading || info.loading) return <Spinner />
  const i = info.data
  if (info.error || !i) return <><TopBar back="/" /><ErrorBox msg={info.error ?? '초대를 찾을 수 없어요'} /></>
  const done = i.status !== 'partner_pending' || (token && i.has_partner)
  const respond = (accept: boolean) => run(async () => {
    await rpc('respond_invite', token ? { p_token: token, p_accept: accept } : { p_entry: i.entry_id, p_accept: accept })
    nav(accept ? orgPath() : orgPath('/me'), { replace: true })
  }, accept ? '수락했어요. 입금 안내를 확인해 주세요' : '거절했어요')

  return (
    <>
      <TopBar back="/" title="파트너 초대" />
      <div className="page" style={{ paddingTop: 24 }}>
        <div className="stack">
          <h1 className="title">{i.captain_name} 님이<br />파트너로 초대했어요</h1>
          <p className="sub">{i.tournament_name} · {i.division_name}</p>
          {i.play_date && <p className="sub">{dateLabel(i.play_date)}{i.fee != null ? ` · 팀당 ${won(i.fee)}` : ''}</p>}
        </div>
        {done ? (
          <div className="card tint"><b>이미 처리된 초대예요</b><Link className="small blue" to={`/d/${i.division_id}`}>부서 보기</Link></div>
        ) : !uid ? (
          <Link className="btn" to={`/login?next=${encodeURIComponent(here)}`}>로그인하고 수락</Link>
        ) : !profile ? (
          <Link className="btn" to={`/onboarding?next=${encodeURIComponent(here)}`}>프로필 만들고 수락</Link>
        ) : (
          <div className="btn-row">
            <button className="btn ghost" disabled={busy} onClick={() => respond(false)}>거절</button>
            <button className="btn" disabled={busy} onClick={() => respond(true)}>수락</button>
          </div>
        )}
      </div>
    </>
  )
}
