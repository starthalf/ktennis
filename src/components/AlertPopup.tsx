import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useTick } from '../lib/hooks'
import { rpc } from '../lib/supabase'
import { remain, won } from '../lib/format'
import { useMine } from './home'
import { useAction } from './ui'

const KEY = 'popup-seen'
const seenSet = () => { try { return new Set<string>(JSON.parse(sessionStorage.getItem(KEY) || '[]')) } catch { return new Set<string>() } }
const markSeen = (k: string) => { const s = seenSet(); s.add(k); try { sessionStorage.setItem(KEY, JSON.stringify([...s])) } catch { /* 저장 못 해도 됨 */ } }

/**
 * 앱을 열면 지금 챙길 알림(코트 호출 · 파트너 초대 · 입금 대기)을 차례로 띄운다.
 * 한 번 본 알림은 이번 접속 동안 다시 띄우지 않는다. 호출은 새로 올 때마다 뜬다.
 */
export default function AlertPopup() {
  const { uid, orgs } = useAuth()
  const now = useTick(30000)
  const nav = useNavigate()
  const { mine, next, today, todayEntries } = useMine()
  const [, force] = useState(0)
  const { busy, run } = useAction()

  const items = useMemo(() => {
    if (!uid) return []
    const seen = seenSet()
    const list = mine.data ?? []
    const out: { key: string; kind: 'call' | 'invite' | 'pay'; ref: string }[] = []
    for (const { m } of next) if (m.status === 'called') out.push({ key: `call:${m.id}:${m.called_at}`, kind: 'call', ref: m.id })
    for (const e of list) if (e.status === 'partner_pending' && e.partner_id === uid) out.push({ key: `inv:${e.id}`, kind: 'invite', ref: e.id })
    for (const e of list) if (e.status === 'payment_pending') out.push({ key: `pay:${e.id}`, kind: 'pay', ref: e.id })
    return out.filter(x => !seen.has(x.key))
  }, [uid, mine.data, next]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return null
  const it = items[0]
  const close = () => { markSeen(it.key); force(x => x + 1) }
  const go = (to: string) => { close(); nav(to) }
  const entry = (mine.data ?? []).find(e => e.id === it.ref)
  const org = orgs.find(o => o.id === (entry?.org_id ?? todayEntries[0]?.org_id))
  const counter = <span className="tiny" style={{ fontWeight: 700 }}>알림 1 / {items.length}</span>

  let body: JSX.Element | null = null
  if (it.kind === 'call') {
    const m = next.find(x => x.m.id === it.ref)?.m
    const t = today.data
    if (!m || !t) return null
    const mine2 = todayEntries.find(e => e.id === m.entry_a || e.id === m.entry_b)
    const oppId = mine2?.id === m.entry_a ? m.entry_b : m.entry_a
    const opp = oppId ? t.teams.get(oppId) : undefined
    const court = t.courts.find(c => c.id === m.court_id)
    const venue = t.venues.find(v => v.id === court?.venue_id)
    const left = m.called_at ? Math.max(0, 5 - Math.floor((now - new Date(m.called_at).getTime()) / 60000)) : 5
    body = (
      <>
        <div className="between"><span className="badge" style={{ background: org?.color ?? 'var(--blue)', color: '#fff' }}>📣 {org?.code} · 코트 호출</span>{counter}</div>
        <div className="stack" style={{ gap: 4 }}><span className="sub">지금 코트로 와 주세요</span><span className="big">{court?.label ?? '코트'}</span></div>
        <dl className="kv" style={{ gridTemplateColumns: '56px 1fr', fontSize: 14 }}>
          <dt>경기</dt><dd>{mine2?.tournament.name} {mine2?.division.name} · {m.stage === 'group' ? '예선' : '본선'} {m.match_no}번</dd>
          <dt>상대</dt><dd>{opp ? [opp.captain?.name, opp.partner?.name].filter(Boolean).join(' · ') : '미정'}</dd>
          {venue && <><dt>장소</dt><dd>{venue.name}</dd></>}
        </dl>
        <div className="card tint" style={{ padding: '12px 14px' }}><b className="blue">⏱️ {left}분 안에 도착해 주세요</b></div>
        <div className="btn-row"><button className="btn ghost" onClick={() => go(`/d/${m.division_id}?tab=draw`)}>대진 보기</button><button className="btn" onClick={close}>확인</button></div>
      </>
    )
  } else if (it.kind === 'invite' && entry) {
    body = (
      <>
        <div className="between"><span className="badge" style={{ background: org?.color ?? 'var(--blue)', color: '#fff' }}>🤝 {org?.code} · 파트너 초대</span>{counter}</div>
        <b style={{ fontSize: 22, letterSpacing: '-0.02em' }}>{entry.captain?.name} 님이<br />파트너로 초대했어요</b>
        <span className="sub">{entry.tournament.name} · {entry.division.name}</span>
        <div className="btn-row">
          <button className="btn ghost" disabled={busy} onClick={() => run(async () => { await rpc('respond_invite', { p_entry: entry.id, p_accept: false }); close(); mine.reload() }, '거절했어요')}>거절</button>
          <button className="btn" disabled={busy} onClick={() => run(async () => { await rpc('respond_invite', { p_entry: entry.id, p_accept: true }); close(); mine.reload() }, '수락했어요')}>수락</button>
        </div>
        <button className="small" style={{ color: 'var(--faint)' }} onClick={close}>나중에</button>
      </>
    )
  } else if (it.kind === 'pay' && entry) {
    body = (
      <>
        <div className="between"><span className="badge" style={{ background: org?.color ?? 'var(--blue)', color: '#fff' }}>💳 {org?.code} · 입금 대기</span>{counter}</div>
        <b style={{ fontSize: 22, letterSpacing: '-0.02em' }}>{entry.deadline ? `${remain(entry.deadline, now)} 안에` : ''}<br />입금해 주세요</b>
        <dl className="kv" style={{ gridTemplateColumns: '64px 1fr', fontSize: 14 }}>
          <dt>대회</dt><dd>{entry.tournament.name} {entry.division.name}</dd>
          <dt>계좌</dt><dd>{org?.bank_name} {org?.account_number}</dd>
          <dt>금액</dt><dd>{won(entry.amount)}</dd>
          <dt>입금자명</dt><dd className="blue">{entry.deposit_name}</dd>
        </dl>
        <div className="btn-row"><button className="btn ghost" onClick={() => go(`/o/${org?.code}`)}>자세히</button><button className="btn" onClick={close}>확인</button></div>
      </>
    )
  }
  if (!body) return null
  return (
    <div className="popup-bg" role="dialog" aria-modal="true" aria-label="알림">
      <div className="popup">{body}</div>
    </div>
  )
}
