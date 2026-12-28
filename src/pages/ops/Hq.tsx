import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { useTick } from '../../lib/hooks'
import { rpc, supabase } from '../../lib/supabase'
import { elapsed, teamName } from '../../lib/format'
import type { Match } from '../../lib/types'
import { Badge, Empty, ErrorBox, Field, Sheet, Spinner, useAction } from '../../components/ui'
import { Progress, courtLabel } from '../../components/draw'
import { MatchSheet, matchTitle, useOpsData, useOutbox } from '../../components/ops'

/** 본부 (가로 태블릿): 전체 코트 + 대기열 + 지연 알림 */
export default function Hq() {
  const { id = '' } = useParams()
  const { adminOrgs } = useAuth()
  const now = useTick(10000)
  const ops = useOpsData(id)
  const { send, pending } = useOutbox(ops.reload)
  const [venue, setVenue] = useState('')
  const [picked, setPicked] = useState<string | null>(null)   // 대기열에서 고른 경기
  const [openId, setOpenId] = useState<string | null>(null)
  const [notice, setNotice] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [divFilter, setDivFilter] = useState('')
  const { busy, run } = useAction()

  const b = ops.base.data
  if (ops.base.loading) return <Spinner />
  if (ops.base.error || !b) return <ErrorBox msg={ops.base.error ?? ''} />
  const vId = venue || b.venues[0]?.id || ''
  const courts = b.courts.filter(c => c.venue_id === vId)
  const cl = (cid: string | null) => courtLabel(b.courts, b.venues, cid)
  const divOf = (m: Match) => b.divisions.find(d => d.id === m.division_id)
  const isAdmin = adminOrgs.includes(b.tournament.org_id)
  const queue = ops.queue.filter(q => {
    const d = divOf(q.match); const v = q.match.stage === 'group' ? d?.group_venue_id : d?.bracket_venue_id
    return (!v || v === vId) && (!divFilter || q.match.division_id === divFilter)
  })
  const alerts = ops.matches.filter(m =>
    (m.status === 'called' && m.called_at && now - new Date(m.called_at).getTime() > 5 * 60000) ||
    (m.status === 'playing' && m.started_at && now - new Date(m.started_at).getTime() > 50 * 60000))
  const freeCourts = courts.filter(c => !ops.matches.some(m => m.court_id === c.id && m.status !== 'finished'))
  const open = ops.matches.find(m => m.id === openId) ?? null

  const assign = (court: string) => picked && run(async () => {
    await send('assign_court', { p_match: picked, p_court: court }); setPicked(null); ops.reload()
  }, '배정했어요')

  return (
    <>
      <header className="topbar" style={{ padding: '10px 16px' }}>
        <Link to={`/t/${id}`} className="icon-btn" aria-label="뒤로"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg></Link>
        <h1>{b.tournament.name} · 본부</h1>
        {pending > 0 && <Badge tone="red">미전송 {pending}</Badge>}
        {isAdmin && (
          <label className="check small"><input type="checkbox" checked={b.tournament.auto_assign}
            onChange={e => run(async () => { const r = await supabase.from('tournaments').update({ auto_assign: e.target.checked }).eq('id', id); if (r.error) throw r.error; ops.base.reload() })} />자동 배정</label>
        )}
        <button className="btn sm secondary" onClick={() => setNotice(true)}>공지</button>
        <Link className="btn sm ghost" to={`/ops/${id}`}>폰 화면</Link>
      </header>
      <div className="hq">
        <div className="stack-lg">
          {alerts.length > 0 && (
            <div className="panel" style={{ borderColor: 'var(--red)' }}>
              <b className="red">확인 필요 {alerts.length}</b>
              {alerts.map(m => (
                <button key={m.id} className="between small" style={{ textAlign: 'left' }} onClick={() => setOpenId(m.id)}>
                  <span>{cl(m.court_id)} · {teamName(ops.tm.get(m.entry_a ?? ''))} vs {teamName(ops.tm.get(m.entry_b ?? ''))}</span>
                  <b className="red">{m.status === 'called' ? `호출 ${elapsed(m.called_at, now)} 지남` : `경기 ${elapsed(m.started_at, now)}`}</b>
                </button>
              ))}
            </div>
          )}
          <div className="panel">
            <div className="between">
              <div className="chips">{b.venues.map(v => <button key={v.id} className={'chip ' + (v.id === vId ? 'on' : '')} onClick={() => setVenue(v.id)}>{v.name}</button>)}</div>
              <span className="small">빈 코트 {freeCourts.length}/{courts.length}</span>
            </div>
            {picked && <div className="card tint small">빈 코트를 누르면 배정돼요 <button className="blue" onClick={() => setPicked(null)}>취소</button></div>}
            <div className="court-grid">
              {courts.map(c => {
                const cur = ops.matches.find(m => m.court_id === c.id && m.status !== 'finished')
                const late = cur?.status === 'called' && cur.called_at && now - new Date(cur.called_at).getTime() > 5 * 60000
                return (
                  <button key={c.id} className={'court ' + (!cur ? 'free' : late ? 'late' : cur.status) + (picked && !cur ? ' selected' : '')}
                    onClick={() => (cur ? setOpenId(cur.id) : picked ? assign(c.id) : undefined)}>
                    <div className="between"><span className="label">{c.label}</span>
                      {cur?.status === 'playing' && <span className="small num">{elapsed(cur.started_at, now)}</span>}
                      {cur?.status === 'called' && <Badge tone={late ? 'red' : 'yellow'}>호출 {elapsed(cur.called_at, now)}</Badge>}
                      {cur?.status === 'waiting' && <Badge tone="dark">호출 전</Badge>}
                    </div>
                    {cur ? (
                      <>
                        <span className="tiny">{divOf(cur)?.name} · {matchTitle(cur, ops.matches)}</span>
                        <span className="small ellipsis" style={{ color: 'var(--ink)', fontWeight: 600 }}>{teamName(ops.tm.get(cur.entry_a ?? ''))}</span>
                        <span className="small ellipsis" style={{ color: 'var(--ink)', fontWeight: 600 }}>{teamName(ops.tm.get(cur.entry_b ?? ''))}</span>
                      </>
                    ) : <span className="small muted">{picked ? '여기에 배정' : '비어 있음'}</span>}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="panel">
            <b>부서별 진행</b>
            {b.divisions.filter(d => ops.matches.some(m => m.division_id === d.id)).map(d => (
              <div key={d.id} className="stack" style={{ gap: 4 }}><span className="small">{d.name}</span><Progress matches={ops.matches.filter(m => m.division_id === d.id)} /></div>
            ))}
          </div>
        </div>

        <div className="panel" style={{ position: 'sticky', top: 72, maxHeight: 'calc(100vh - 96px)', overflowY: 'auto' }}>
          <div className="between"><b>다음 경기 {queue.length}</b>
            <select className="input" style={{ width: 140, height: 36 }} value={divFilter} onChange={e => setDivFilter(e.target.value)}>
              <option value="">전체 부서</option>
              {b.divisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          {!queue.length && <Empty>대기 중인 경기가 없어요</Empty>}
          {queue.map(({ match: m, busy: isBusy }) => (
            <button key={m.id} className={'match ' + (picked === m.id ? 'mine' : '')} style={{ textAlign: 'left', opacity: isBusy ? 0.55 : 1 }}
              onClick={() => setPicked(picked === m.id ? null : m.id)}>
              <div className="meta"><span>{divOf(m)?.name} · {matchTitle(m, ops.matches)}</span><span className="grow" />{isBusy && <Badge tone="yellow">선수 경기 중</Badge>}</div>
              <div className="team"><span className="name">{teamName(ops.tm.get(m.entry_a!))}</span></div>
              <div className="team"><span className="name">{teamName(ops.tm.get(m.entry_b!))}</span></div>
            </button>
          ))}
        </div>
      </div>

      <MatchSheet m={open} div={open ? divOf(open) : undefined} tm={ops.tm} courtName={open ? cl(open.court_id) : null} now={now}
        onClose={() => setOpenId(null)} send={send} onDone={() => { setOpenId(null); ops.reload() }} />

      <Sheet open={notice} onClose={() => setNotice(false)}>
        <form className="stack-lg" onSubmit={e => { e.preventDefault(); run(async () => {
          await rpc('send_notice', { p_tournament: id, p_division: divFilter || null, p_title: title.trim(), p_body: body.trim() || null })
          setNotice(false); setTitle(''); setBody(''); ops.base.reload()
        }, '공지를 보냈어요') }}>
          <h2 className="h2">공지 보내기</h2>
          <p className="small">{divFilter ? `${b.divisions.find(d => d.id === divFilter)?.name} 참가자` : '대회 전체 참가자'}에게 알림이 가요</p>
          <Field label="제목"><input className="input" required value={title} onChange={e => setTitle(e.target.value)} placeholder="비로 1시간 늦게 시작해요" /></Field>
          <Field label="내용"><textarea className="input" value={body} onChange={e => setBody(e.target.value)} /></Field>
          <button className="btn" disabled={busy || !title.trim()}>보내기</button>
        </form>
      </Sheet>
    </>
  )
}
