import { useMemo, useState } from 'react'
import { elapsed, isMine, teamClub, teamName } from '../lib/format'
import { groupStandings, roundName, type MatchLite } from '../lib/domain'
import { BracketFull, BracketTree } from './bracket'
import type { Court, Group, GroupEntry, Match, Team, Venue } from '../lib/types'
import { Badge, Empty } from './ui'

export const courtLabel = (courts: Court[], venues: Venue[], id: string | null) => {
  if (!id) return null
  const c = courts.find(x => x.id === id)
  if (!c) return null
  const v = venues.find(x => x.id === c.venue_id)
  return venues.length > 1 && v ? `${v.name} ${c.label}` : c.label
}

const statusBadge = (m: Match, now: number) => {
  if (m.is_bye) return <Badge>부전승</Badge>
  if (m.status === 'finished') return <Badge tone="green">{m.result_type === 'walkover' ? '기권' : m.result_type === 'retired' ? '중단' : '종료'}</Badge>
  if (m.status === 'playing') return <Badge tone="blue">경기 중 {elapsed(m.started_at, now)}</Badge>
  if (m.status === 'called') return <Badge tone="yellow">호출</Badge>
  return null
}

export function MatchCard({ m, teams, courtName, uid, now = Date.now(), label, onClick }: {
  m: Match; teams: Map<string, Team>; courtName?: string | null; uid?: string; now?: number; label?: string; onClick?: () => void
}) {
  const a = m.entry_a ? teams.get(m.entry_a) : undefined
  const b = m.entry_b ? teams.get(m.entry_b) : undefined
  const done = m.status === 'finished'
  const row = (t: Team | undefined, id: string | null, sc: number | null, tb: number | null) => {
    const cls = done && !m.is_bye ? (m.winner_entry === id ? 'win' : 'lose') : ''
    return (
      <div className={'team ' + cls}>
        <div className="name">
          {t ? teamName(t) : <span className="muted">{m.is_bye && done ? '부전승' : '미정'}</span>}
          {t && <div className="club ellipsis">{teamClub(t)}</div>}
        </div>
        {done && !m.is_bye && m.result_type === 'normal' && (
          <div className="sc num">{sc}{tb != null && <sup className="tiny"> {tb}</sup>}</div>
        )}
        {done && m.result_type !== 'normal' && !m.is_bye && m.winner_entry === id && <Badge tone="green">승</Badge>}
      </div>
    )
  }
  const mine = isMine(a, uid) || isMine(b, uid)
  return (
    <div className={'match ' + (mine ? 'mine' : '')} onClick={onClick} role={onClick ? 'button' : undefined}>
      <div className="meta">
        <span>{label ?? `${m.match_no}번`}</span>
        {courtName && <><span>·</span><span>{courtName}</span></>}
        <span className="grow" />
        {statusBadge(m, now)}
      </div>
      {row(a, m.entry_a, m.score_a, m.tb_a)}
      {row(b, m.entry_b, m.score_b, m.tb_b)}
    </div>
  )
}

export function GroupsView({ groups, groupEntries, matches, teams, uid, advance, courtName }: {
  groups: Group[]; groupEntries: GroupEntry[]; matches: Match[]; teams: Map<string, Team>; uid?: string; advance: number
  courtName: (id: string | null) => string | null
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const ordered = useMemo(() => {
    // 내 조를 맨 위로
    const mineFirst = [...groups].sort((x, y) => {
      const has = (g: Group) => groupEntries.some(ge => ge.group_id === g.id && isMine(teams.get(ge.entry_id), uid))
      return Number(has(y)) - Number(has(x)) || x.no - y.no
    })
    if (!q.trim()) return mineFirst
    return mineFirst.filter(g => groupEntries.some(ge => ge.group_id === g.id && (teamName(teams.get(ge.entry_id)) + teamClub(teams.get(ge.entry_id))).includes(q.trim())))
  }, [groups, groupEntries, teams, uid, q])
  if (!groups.length) return <Empty>조 편성이 아직 나오지 않았어요</Empty>
  return (
    <div className="stack-lg">
      <input className="input" placeholder="이름이나 클럽으로 찾기" value={q} onChange={e => setQ(e.target.value)} />
      {ordered.map(g => {
        const ids = groupEntries.filter(x => x.group_id === g.id).sort((a, b) => a.seed - b.seed).map(x => x.entry_id)
        const gm = matches.filter(m => m.group_id === g.id)
        const rows = groupStandings(ids, gm as MatchLite[])
        const doneN = gm.filter(m => m.status === 'finished').length
        const isOpen = open === g.id || ids.some(id => isMine(teams.get(id), uid))
        return (
          <div key={g.id} className="card">
            <div className="between">
              <h3 className="h2">{g.no}조</h3>
              <span className="small">{doneN}/{gm.length} 경기</span>
            </div>
            <table className="standings num">
              <thead><tr><th>순위</th><th>팀</th><th>승패</th><th>게임</th></tr></thead>
              <tbody>
                {rows.map(r => {
                  const t = teams.get(r.entryId)
                  return (
                    <tr key={r.entryId} className={(isMine(t, uid) ? 'mine ' : '') + (doneN === gm.length && gm.length > 0 && r.rank <= advance ? 'adv' : '')}>
                      <td>{r.rank}</td>
                      <td><div style={{ fontWeight: 600 }}>{teamName(t)}</div><div className="tiny ellipsis">{teamClub(t)}</div></td>
                      <td>{r.wins}/{r.losses}</td>
                      <td>{r.gamesFor}/{r.gamesAgainst}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {isOpen ? (
              <div className="stack">{gm.map(m => <MatchCard key={m.id} m={m} teams={teams} uid={uid} courtName={courtName(m.court_id)} />)}</div>
            ) : (
              <button className="small blue" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(g.id)}>경기 보기</button>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function BracketView({ matches, teams, uid, courtName, title }: {
  matches: Match[]; teams: Map<string, Team>; uid?: string; courtName: (id: string | null) => string | null; title?: string
}) {
  const br = matches.filter(m => m.stage === 'bracket')
  const rounds = Math.max(0, ...br.map(m => m.round))
  const myRound = br.filter(m => m.status !== 'finished' && (isMine(teams.get(m.entry_a ?? ''), uid) || isMine(teams.get(m.entry_b ?? ''), uid))).map(m => m.round)[0]
  const firstOpen = br.filter(m => m.status !== 'finished' && !m.is_bye).map(m => m.round).sort((a, b) => a - b)[0]
  const [round, setRound] = useState<number>(myRound ?? firstOpen ?? rounds)
  const [q, setQ] = useState('')
  const [full, setFull] = useState(false)
  if (!br.length) return <Empty>본선 대진이 아직 나오지 않았어요</Empty>
  const list = br.filter(m => m.round === round).sort((a, b) => a.slot - b.slot)
    .filter(m => !q.trim() || [m.entry_a, m.entry_b].some(id => id && (teamName(teams.get(id)) + teamClub(teams.get(id))).includes(q.trim())))
  return (
    <div className="stack-lg">
      <button className="bracket-peek" onClick={() => setFull(true)} aria-label="대진표 전체 보기">
        <div className="peek-tree"><BracketTree matches={br} teams={teams} uid={uid} /></div>
        <span className="peek-cta"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>대진표 전체 보기</span>
      </button>
      {full && <BracketFull title={title ?? '본선 대진표'} matches={br} teams={teams} uid={uid} onClose={() => setFull(false)} />}
      <div className="chips">
        {Array.from({ length: rounds }, (_, i) => i + 1).map(r => (
          <button key={r} className={'chip ' + (r === round ? 'on' : '')} onClick={() => setRound(r)}>{roundName(r, rounds)}</button>
        ))}
      </div>
      <input className="input" placeholder="이름이나 클럽으로 찾기" value={q} onChange={e => setQ(e.target.value)} />
      <div className="stack">
        {list.map(m => <MatchCard key={m.id} m={m} teams={teams} uid={uid} courtName={courtName(m.court_id)} label={`${roundName(m.round, rounds)} ${m.slot + 1}경기`} />)}
        {!list.length && <Empty>찾는 팀이 없어요</Empty>}
      </div>
    </div>
  )
}

export function Progress({ matches }: { matches: Match[] }) {
  const real = matches.filter(m => !m.is_bye)
  const done = real.filter(m => m.status === 'finished').length
  if (!real.length) return null
  const pct = Math.round((done / real.length) * 100)
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="between small"><span>전체 {done}/{real.length} 경기</span><b className="blue num">{pct}%</b></div>
      <div className="progress"><div style={{ width: pct + '%' }} /></div>
    </div>
  )
}

export function CourtsView({ courts, venues, matches, teams, now, uid }: {
  courts: Court[]; venues: Venue[]; matches: Match[]; teams: Map<string, Team>; now: number; uid?: string
}) {
  const [venue, setVenue] = useState(venues[0]?.id ?? '')
  const list = courts.filter(c => !venue || c.venue_id === venue)
  if (!courts.length) return <Empty>코트 정보가 없어요</Empty>
  return (
    <div className="stack-lg">
      {venues.length > 1 && (
        <div className="chips">
          {venues.map(v => <button key={v.id} className={'chip ' + (v.id === venue ? 'on' : '')} onClick={() => setVenue(v.id)}>{v.name}</button>)}
        </div>
      )}
      <div className="court-grid">
        {list.map(c => {
          const cur = matches.find(m => m.court_id === c.id && m.status !== 'finished')
          const a = cur?.entry_a ? teams.get(cur.entry_a) : undefined
          const b = cur?.entry_b ? teams.get(cur.entry_b) : undefined
          const mine = isMine(a, uid) || isMine(b, uid)
          return (
            <div key={c.id} className={'court ' + (!cur ? 'free' : cur.status === 'playing' ? 'playing' : cur.status === 'called' ? 'called' : '')} style={mine ? { outline: '2px solid var(--court)' } : undefined}>
              <div className="between"><span className="label">{c.label}</span>
                {cur?.status === 'playing' && <span className="small num">{elapsed(cur.started_at, now)}</span>}
                {cur?.status === 'called' && <Badge tone="yellow">호출</Badge>}
              </div>
              {cur ? (
                <>
                  <div className="small ellipsis" style={{ color: 'var(--ink)', fontWeight: 600 }}>{teamName(a)}</div>
                  <div className="tiny">vs</div>
                  <div className="small ellipsis" style={{ color: 'var(--ink)', fontWeight: 600 }}>{teamName(b)}</div>
                </>
              ) : <div className="small muted">비어 있음</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
