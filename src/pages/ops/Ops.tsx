import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTick } from '../../lib/hooks'
import { elapsed, teamName } from '../../lib/format'
import type { Match } from '../../lib/types'
import { Badge, Empty, ErrorBox, Sheet, Spinner, TopBar, useAction } from '../../components/ui'
import { courtLabel } from '../../components/draw'
import { MatchSheet, matchTitle, useOpsData, useOutbox } from '../../components/ops'

/** 현장 운영진 (폰): 코트를 돌며 호출·시작·점수 */
export default function Ops() {
  const { id = '' } = useParams()
  const now = useTick(10000)
  const ops = useOpsData(id)
  const { pending, send } = useOutbox(ops.reload)
  const [venue, setVenue] = useState<string>('')
  const [mineOnly, setMineOnly] = useState(false)
  const [myCourts, setMyCourts] = useState<string[]>(() => JSON.parse(localStorage.getItem('my-courts-' + id) || '[]'))
  const [openId, setOpenId] = useState<string | null>(null)
  const [pickCourt, setPickCourt] = useState<string | null>(null)
  const [recent, setRecent] = useState(false)
  const { busy, run } = useAction()

  const b = ops.base.data
  const venues = b?.venues ?? []
  const vId = venue || venues[0]?.id || ''
  const courts = (b?.courts ?? []).filter(c => c.venue_id === vId && (!mineOnly || myCourts.includes(c.id)))
  const open = ops.matches.find(m => m.id === openId) ?? null
  const cl = (cid: string | null) => courtLabel(b?.courts ?? [], venues, cid)
  const divOf = (m: Match) => b?.divisions.find(d => d.id === m.division_id)
  const venueQueue = useMemo(() => ops.queue.filter(q => {
    const d = divOf(q.match)
    const v = q.match.stage === 'group' ? d?.group_venue_id : d?.bracket_venue_id
    return !v || v === vId
  }), [ops.queue, vId, b]) // eslint-disable-line
  const toggleMine = (cid: string) => {
    const next = myCourts.includes(cid) ? myCourts.filter(x => x !== cid) : [...myCourts, cid]
    setMyCourts(next); localStorage.setItem('my-courts-' + id, JSON.stringify(next))
  }

  if (ops.base.loading) return <Spinner />
  if (ops.base.error || !b) return <><TopBar back /><ErrorBox msg={ops.base.error ?? ''} /></>
  const done = ops.matches.filter(m => m.status === 'finished' && !m.is_bye).sort((x, y) => (y.finished_at ?? '').localeCompare(x.finished_at ?? '')).slice(0, 20)

  return (
    <div className="ops">
      <TopBar back={`/t/${id}`} title={b.tournament.name} right={<Link className="btn sm secondary" to={`/hq/${id}`}>본부</Link>} />
      <div className="page">
        {pending > 0 && <div className="card warn"><b className="red">보내지 못한 입력 {pending}건</b><span className="small">연결되면 자동으로 보내요</span></div>}
        {venues.length > 1 && <div className="chips">{venues.map(v => <button key={v.id} className={'chip ' + (v.id === vId ? 'on' : '')} onClick={() => setVenue(v.id)}>{v.name}</button>)}</div>}
        <div className="chips">
          <button className={'chip ' + (!mineOnly ? 'on' : '')} onClick={() => setMineOnly(false)}>전체 코트</button>
          <button className={'chip ' + (mineOnly ? 'on' : '')} onClick={() => setMineOnly(true)}>내 코트 {myCourts.length || ''}</button>
          <button className="chip" onClick={() => setRecent(true)}>끝난 경기</button>
        </div>
        {!courts.length && <Empty>{mineOnly ? '코트 카드를 길게 눌러 내 코트로 정해 주세요' : '코트가 없어요'}</Empty>}
        <div className="stack">
          {courts.map(c => {
            const cur = ops.matches.find(m => m.court_id === c.id && m.status !== 'finished')
            const late = cur?.status === 'called' && cur.called_at && now - new Date(cur.called_at).getTime() > 5 * 60000
            return (
              <button key={c.id} className={'court ' + (!cur ? 'free' : late ? 'late' : cur.status)}
                onContextMenu={e => { e.preventDefault(); toggleMine(c.id) }}
                onClick={() => cur ? setOpenId(cur.id) : setPickCourt(c.id)}>
                <div className="between">
                  <span className="label" style={{ fontSize: 20 }}>{c.label} {myCourts.includes(c.id) && <span className="tiny">★</span>}</span>
                  {!cur ? <Badge>비어 있음</Badge>
                    : cur.status === 'playing' ? <Badge tone="blue">경기 중 {elapsed(cur.started_at, now)}</Badge>
                    : cur.status === 'called' ? <Badge tone={late ? 'red' : 'yellow'}>호출 {elapsed(cur.called_at, now)}</Badge>
                    : <Badge tone="dark">호출 전</Badge>}
                </div>
                {cur ? (
                  <>
                    <span className="small">{divOf(cur)?.name} · {matchTitle(cur, ops.matches)}</span>
                    <b>{teamName(ops.tm.get(cur.entry_a ?? ''))}</b>
                    <b>{teamName(ops.tm.get(cur.entry_b ?? ''))}</b>
                  </>
                ) : <span className="small">{venueQueue.length ? `눌러서 다음 경기 넣기 (대기 ${venueQueue.length})` : '대기 경기 없음'}</span>}
              </button>
            )
          })}
        </div>
        <p className="tiny center">코트를 길게 누르면 내 코트로 표시돼요</p>
      </div>

      <MatchSheet m={open} div={open ? divOf(open) : undefined} tm={ops.tm} courtName={open ? cl(open.court_id) : null} now={now}
        onClose={() => setOpenId(null)} send={send} onDone={() => { setOpenId(null); ops.reload() }} />

      <Sheet open={!!pickCourt} onClose={() => setPickCourt(null)}>
        <h2 className="h2">{cl(pickCourt)}에 넣을 경기</h2>
        {!venueQueue.length ? <Empty>대기 중인 경기가 없어요</Empty> : (
          <div className="list">
            {venueQueue.slice(0, 12).map(({ match: m, busy: isBusy }) => (
              <button key={m.id} className="stack" style={{ textAlign: 'left', gap: 2, opacity: isBusy ? 0.5 : 1 }} disabled={busy}
                onClick={() => run(async () => { await send('assign_court', { p_match: m.id, p_court: pickCourt }); setPickCourt(null); setOpenId(m.id); ops.reload() })}>
                <div className="between"><span className="small">{divOf(m)?.name} · {matchTitle(m, ops.matches)}</span>{isBusy && <Badge tone="yellow">다른 코트에 선수 있음</Badge>}</div>
                <b>{teamName(ops.tm.get(m.entry_a!))}</b>
                <b>{teamName(ops.tm.get(m.entry_b!))}</b>
              </button>
            ))}
          </div>
        )}
      </Sheet>

      <Sheet open={recent} onClose={() => setRecent(false)}>
        <h2 className="h2">끝난 경기</h2>
        <div className="list">
          {done.map(m => (
            <button key={m.id} className="between" style={{ textAlign: 'left' }} onClick={() => { setRecent(false); setOpenId(m.id) }}>
              <div className="grow"><span className="small">{divOf(m)?.name} · {matchTitle(m, ops.matches)} · {cl(m.court_id)}</span>
                <div className="ellipsis">{teamName(ops.tm.get(m.entry_a ?? ''))} vs {teamName(ops.tm.get(m.entry_b ?? ''))}</div></div>
              <b className="num">{m.result_type === 'normal' ? `${m.score_a}:${m.score_b}` : m.result_type === 'walkover' ? '기권' : '중단'}</b>
            </button>
          ))}
          {!done.length && <Empty>아직 없어요</Empty>}
        </div>
      </Sheet>
    </div>
  )
}
