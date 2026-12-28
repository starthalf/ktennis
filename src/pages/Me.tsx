import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useOrg } from '../lib/org'
import { useAuth } from '../lib/auth'
import { useLive, useLoad, useTick } from '../lib/hooks'
import { must, rpc, supabase } from '../lib/supabase'
import { TEAM_SELECT } from '../lib/data'
import { dateLabel, dateTime, remain, statusLabel, statusTone, teamName, won } from '../lib/format'
import { disablePush, enablePush, needsInstallForPush, pushState } from '../lib/push'
import type { Division, Notification, Refund, Team, Tournament } from '../lib/types'
import { Badge, CopyButton, Empty, Field, Seg, Sheet, Spinner, TopBar, shareLink, useAction, useToast } from '../components/ui'
import { Icon } from '../components/icons'

type MyEntry = Team & { division: Division; tournament: Tournament; refund: Refund | null }

export default function Me() {
  const { uid, profile, orgs, adminOrgs, grades } = useAuth()
  const toast = useToast()
  const now = useTick(30000)
  // /o/:code/me 이면 그 단체 것만, /me(첫 화면 알림 버튼)면 전부
  const scoped = !!useParams().code
  const { org } = useOrg()
  const scope = scoped ? org : null
  const [params] = useSearchParams()
  const [tab, setTab] = useState<'entries' | 'noti'>(params.get('tab') === 'noti' ? 'noti' : 'entries')
  const [cancel, setCancel] = useState<MyEntry | null>(null)
  const { busy, run } = useAction()

  const entries = useLoad(async () => (await must(supabase.from('entries')
    .select(TEAM_SELECT + ', division:divisions(*), tournament:tournaments(*), refund:refunds(*)')
    .or(`captain_id.eq.${uid},partner_id.eq.${uid}`).order('created_at', { ascending: false }).limit(50))) as unknown as MyEntry[], [uid])
  const notis = useLoad(async () => (await must(supabase.from('notifications').select('*').eq('user_id', uid!).order('created_at', { ascending: false }).limit(50))) as Notification[], [uid])
  const staffOf = useLoad(async () => (await must(supabase.from('staff').select('tournament:tournaments(id, name, org_id)').eq('user_id', uid!))) as unknown as { tournament: { id: string; name: string; org_id: string } }[], [uid])
  const myEntries = (entries.data ?? []).filter(e => !scope || e.org_id === scope.id)
  const myStaff = (staffOf.data ?? []).filter(s => s.tournament && (!scope || s.tournament.org_id === scope.id))
  const isAdmin = scope ? adminOrgs.includes(scope.id) : adminOrgs.length > 0
  useEffect(() => { if (params.get('tab') === 'noti') openNoti() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useLive('me', [{ table: 'notifications', filter: `user_id=eq.${uid}` }], () => { notis.reload(); entries.reload() })

  const [push, setPush] = useState<string>('off')
  useEffect(() => { pushState().then(setPush).catch(() => setPush('unsupported')) }, [])
  const unread = (notis.data ?? []).filter(n => !n.read_at).length

  const openNoti = async () => {
    setTab('noti')
    if (unread) { await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', uid!).is('read_at', null); notis.reload() }
  }
  const invite = (e: MyEntry) => run(async () => {
    const r = (await must(supabase.from('entry_invites').select('token').eq('entry_id', e.id).maybeSingle())) as { token: string } | null
    if (r) await shareLink(`${location.origin}/join/${r.token}`, `${e.tournament.name} ${e.division.name} 파트너 초대`, toast)
  })

  const profileCard = (
        <div className="card">
          <div className="between">
            <div><b style={{ fontSize: 20 }}>{profile?.name}</b><div className="small">{profile?.club || '클럽 없음'} · {profile?.gender === 'F' ? '여성' : '남성'}</div></div>
          </div>
          <div className="chips">{orgs.filter(o => o.active && (!scope || o.id === scope.id)).map(o => <span key={o.id} className="chip">{o.code} {grades[o.id] ?? '등급 없음'}</span>)}</div>
        </div>
  )
  return (
    <>
      <TopBar back={scoped && scope ? `/o/${scope.code}` : true} fallback="/" title={scope ? '내 대회' : 'MY'} right={<Link to="/onboarding" className="btn sm ghost">프로필</Link>} />
      <div className="page">
        {!scoped && profileCard}

        {push !== 'on' && push !== 'unsupported' && (
          <div className="card tint">
            <b>코트 호출을 알림으로 받으세요</b>
            {push === 'install' || needsInstallForPush() ? (
              <span className="small">아이폰은 사파리 아래 공유 버튼 → '홈 화면에 추가'로 앱을 설치한 뒤 거기서 알림을 켜 주세요.</span>
            ) : push === 'denied' ? (
              <span className="small">알림이 막혀 있어요. 브라우저 설정에서 이 사이트 알림을 허용해 주세요.</span>
            ) : (
              <button className="btn md" disabled={busy} onClick={() => run(async () => { await enablePush(uid!); setPush('on') }, '알림을 켰어요')}>알림 켜기</button>
            )}
          </div>
        )}

        {(isAdmin || myStaff.length > 0) && (
          <div className="list">
            {isAdmin && <Link to="/admin" className="between"><b>단체 관리</b><span className="small">대회 만들기 · 접수 · 대진</span></Link>}
            {myStaff.map(s => <Link key={s.tournament.id} to={`/ops/${s.tournament.id}`} className="between"><b>{s.tournament.name}</b><span className="small">현장 운영</span></Link>)}
          </div>
        )}

        <Seg value={tab} onChange={v => (v === 'noti' ? openNoti() : setTab(v))} options={[['entries', '내 신청'], ['noti', unread ? `알림 ${unread}` : '알림']]} />

        {tab === 'entries' ? (entries.loading ? <Spinner /> : !myEntries.length ? <Empty emoji="🙌">신청한 대회가 없어요</Empty> : (
          <div className="stack-lg">
            {myEntries.map(e => {
              const o = orgs.find(x => x.id === e.org_id)
              const captain = e.captain_id === uid
              const incoming = e.status === 'partner_pending' && !captain
              return (
                <div key={e.id} className="card">
                  <div className="between">
                    <Badge tone={statusTone[e.status]}>{incoming ? '초대 받음' : e.status === 'waitlisted' ? `대기 ${e.waitlist_no}번` : statusLabel[e.status]}</Badge>
                    <span className="tiny">{dateLabel(e.division.play_date)}</span>
                  </div>
                  <Link to={`/d/${e.division_id}`} className="row" style={{ gap: 6 }}><Icon name="trophy" size={17} style={{ color: 'var(--blue)' }} /><b>{e.tournament.name} · {e.division.name}</b></Link>
                  <span className="small row" style={{ gap: 6 }}><Icon name="users" size={15} />{e.partner_id ? teamName(e) : `${e.captain?.name} · 파트너 미정`}</span>

                  {e.status === 'partner_pending' && captain && (
                    <div className="stack">
                      <span className="small">{e.partner ? `${e.partner.name} 님의 수락을 기다리고 있어요` : '파트너가 링크로 수락하면 입금 안내가 나와요'}</span>
                      <div className="btn-row">
                        <button className="btn md secondary" disabled={busy} onClick={() => invite(e)}>초대 링크 보내기</button>
                        <button className="btn md ghost" disabled={busy} onClick={() => run(() => rpc('cancel_entry', { p_entry: e.id }).then(entries.reload), '취소했어요')}>신청 취소</button>
                      </div>
                    </div>
                  )}
                  {incoming && <Link className="btn md" to={`/invite/${e.id}`}>초대 확인</Link>}
                  {e.status === 'payment_pending' && (
                    <div className="stack">
                      <dl className="kv">
                        <dt><Icon name="bank" />계좌</dt><dd>{o?.bank_name} {o?.account_number}</dd>
                        <dt><Icon name="won" />금액</dt><dd>{won(e.amount)}</dd>
                        <dt><Icon name="invite" />입금자명</dt><dd className="blue">{e.deposit_name}</dd>
                        <dt><Icon name="clock" />마감</dt><dd className="red">{e.deadline && `${dateTime(e.deadline)} (${remain(e.deadline, now)} 남음)`}</dd>
                      </dl>
                      <div className="btn-row">
                        <CopyButton text={`${o?.bank_name} ${o?.account_number} ${e.amount}원 입금자명 ${e.deposit_name}`} label="전부 복사" />
                        <button className="btn sm ghost" disabled={busy} onClick={() => run(() => rpc('cancel_entry', { p_entry: e.id }).then(entries.reload), '취소했어요')}>신청 취소</button>
                      </div>
                    </div>
                  )}
                  {(e.status === 'confirmed' || e.status === 'waitlisted') && e.division.play_date >= new Date().toISOString().slice(0, 10) && (
                    <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => e.status === 'waitlisted'
                      ? run(() => rpc('cancel_entry', { p_entry: e.id }).then(entries.reload), '대기를 취소했어요')
                      : setCancel(e)}>{e.status === 'waitlisted' ? '대기 취소' : '참가 취소'}</button>
                  )}
                  {e.status === 'cancel_requested' && e.refund && <span className="small">{won(e.refund.amount)}을 {e.refund.bank_name} {e.refund.account_number}로 돌려드릴게요</span>}
                  {e.status === 'refunded' && e.refund && <span className="small">{won(e.refund.amount)} 환불 완료</span>}
                </div>
              )
            })}
          </div>
        )) : (notis.loading ? <Spinner /> : !(notis.data ?? []).length ? <Empty>알림이 없어요</Empty> : (
          <div className="list">
            {(notis.data ?? []).map(n => (
              <Link key={n.id} to={n.url || '/'} className="stack" style={{ gap: 2 }}>
                <div className="between"><b>{n.title}</b><span className="tiny">{dateTime(n.created_at)}</span></div>
                {n.body && <span className="small">{n.body}</span>}
              </Link>
            ))}
          </div>
        ))}

        {scoped && <><h2 className="h2" style={{ marginTop: 8 }}>내 정보</h2>{profileCard}</>}
        <div className="stack" style={{ marginTop: 16 }}>
          {push === 'on' && <button className="small" style={{ alignSelf: 'flex-start' }} onClick={() => run(async () => { await disablePush(); setPush('off') }, '알림을 껐어요')}>알림 끄기</button>}
          <button className="small" style={{ alignSelf: 'flex-start', color: 'var(--faint)' }} onClick={() => supabase.auth.signOut()}>로그아웃</button>
        </div>
      </div>
      <CancelSheet entry={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); entries.reload() }}
        fee={orgs.find(o => o.id === cancel?.org_id)?.refund_fee ?? 1000} />
    </>
  )
}

function CancelSheet({ entry, onClose, onDone, fee }: { entry: MyEntry | null; onClose: () => void; onDone: () => void; fee: number }) {
  const [bank, setBank] = useState('')
  const [acct, setAcct] = useState('')
  const [holder, setHolder] = useState('')
  const { busy, run } = useAction()
  return (
    <Sheet open={!!entry} onClose={onClose}>
      {entry && (
        <form className="stack-lg" onSubmit={ev => { ev.preventDefault(); run(async () => { await rpc('cancel_entry', { p_entry: entry.id, p_bank: bank, p_account: acct, p_holder: holder }); onDone() }, '취소를 접수했어요') }}>
          <h2 className="h2">참가를 취소할까요?</h2>
          <p className="sub">{entry.division.name} 참가비 {won(entry.amount)}에서 수수료 {won(fee)}을 빼고 {won(Math.max(0, entry.amount - fee))}을 돌려드려요. 파트너에게도 알려요.</p>
          <Field label="은행"><input className="input" required value={bank} onChange={e => setBank(e.target.value)} placeholder="국민은행" /></Field>
          <Field label="계좌번호"><input className="input" required inputMode="numeric" value={acct} onChange={e => setAcct(e.target.value)} /></Field>
          <Field label="예금주"><input className="input" required value={holder} onChange={e => setHolder(e.target.value)} /></Field>
          <div className="btn-row">
            <button type="button" className="btn ghost" onClick={onClose}>닫기</button>
            <button className="btn" style={{ background: 'var(--red)' }} disabled={busy}>취소하기</button>
          </div>
        </form>
      )}
    </Sheet>
  )
}
