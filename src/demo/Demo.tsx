// 개발용 화면 확인 페이지 (npm run dev 에서만 /__demo 로 열림)
import { useState } from 'react'
import { BracketView, CourtsView, GroupsView, MatchCard, Progress } from '../components/draw'
import { MatchSheet } from '../components/ops'
import type { Court, Division, Group, GroupEntry, Match, Team, Venue } from '../lib/types'
import { teamMap } from '../lib/data'
import { Tabs } from '../components/ui'

const P = (id: string, name: string, club: string) => ({ id, name, gender: 'F' as const, club, birth_year: null, is_platform_admin: false })
const names = [['이경희', '파주목요'], ['이경미', '중산코오롱'], ['이은진', '아이비'], ['손범숙', '아이비'], ['김주리', '팀베이스라인'], ['노현', '온리테'],
  ['이공주', '인천어벤저스'], ['곽선영', 'HOXY'], ['구미정', '파주목요'], ['이효주', '미등록'], ['안경미', '부평화목'], ['정미리', '부천어머니']]
const teams: Team[] = Array.from({ length: 6 }, (_, i) => ({
  id: 't' + i, division_id: 'd', tournament_id: 'T', org_id: 'o', captain_id: 'u' + 2 * i, partner_id: 'u' + (2 * i + 1),
  status: 'confirmed', deposit_name: null, amount: 70000, deadline: null, waitlist_no: null, confirmed_at: null, created_at: '',
  captain: P('u' + 2 * i, names[2 * i][0], names[2 * i][1]), partner: P('u' + (2 * i + 1), names[2 * i + 1][0], names[2 * i + 1][1]),
}))
const base = { division_id: 'd', tournament_id: 'T', next_match_id: null, next_slot: null, tb_a: null, tb_b: null, called_at: null, started_at: null, finished_at: null, is_bye: false, result_type: 'normal' as const, court_id: null, winner_entry: null, score_a: null, score_b: null }
const M = (o: Partial<Match>): Match => ({ id: Math.random().toString(36), stage: 'group', group_id: 'g1', round: 1, slot: 0, match_no: 1, entry_a: null, entry_b: null, status: 'waiting', ...base, ...o })
const now = Date.now()
const matches: Match[] = [
  M({ match_no: 1, group_id: 'g1', entry_a: 't0', entry_b: 't1', status: 'finished', score_a: 6, score_b: 1, winner_entry: 't0', court_id: 'c1' }),
  M({ match_no: 2, group_id: 'g2', entry_a: 't3', entry_b: 't4', status: 'playing', started_at: new Date(now - 23 * 60000).toISOString(), court_id: 'c2' }),
  M({ match_no: 3, group_id: 'g1', entry_a: 't1', entry_b: 't2', status: 'called', called_at: new Date(now - 2 * 60000).toISOString(), court_id: 'c3' }),
  M({ match_no: 4, group_id: 'g2', entry_a: 't4', entry_b: 't5', status: 'finished', score_a: 5, score_b: 6, tb_b: 7, tb_a: 4, winner_entry: 't5', court_id: 'c1' }),
  M({ match_no: 5, group_id: 'g1', entry_a: 't0', entry_b: 't2' }),
  M({ match_no: 6, group_id: 'g2', entry_a: 't3', entry_b: 't5' }),
  M({ stage: 'bracket', group_id: null, round: 1, slot: 0, match_no: 7, entry_a: 't0', entry_b: null, is_bye: true, status: 'finished', winner_entry: 't0', result_type: 'walkover' }),
  M({ stage: 'bracket', group_id: null, round: 1, slot: 1, match_no: 8, entry_a: 't5', entry_b: 't2', status: 'finished', score_a: 6, score_b: 3, winner_entry: 't5' }),
  M({ stage: 'bracket', group_id: null, round: 1, slot: 2, match_no: 9, entry_a: 't3', entry_b: 't1', status: 'playing', court_id: 'c2', started_at: new Date(now - 9 * 60000).toISOString() }),
  M({ stage: 'bracket', group_id: null, round: 1, slot: 3, match_no: 10, entry_a: null, entry_b: 't4', is_bye: true, status: 'finished', winner_entry: 't4', result_type: 'walkover' }),
  M({ stage: 'bracket', group_id: null, round: 2, slot: 0, match_no: 11, entry_a: 't0', entry_b: 't5' }),
  M({ stage: 'bracket', group_id: null, round: 2, slot: 1, match_no: 12, entry_a: null, entry_b: 't4' }),
  M({ stage: 'bracket', group_id: null, round: 3, slot: 0, match_no: 13 }),
]
const groups: Group[] = [{ id: 'g1', division_id: 'd', no: 1 }, { id: 'g2', division_id: 'd', no: 2 }]
const ge: GroupEntry[] = ['t0', 't1', 't2'].map((e, i) => ({ group_id: 'g1', entry_id: e, seed: i })).concat(['t3', 't4', 't5'].map((e, i) => ({ group_id: 'g2', entry_id: e, seed: i })))
const venues: Venue[] = [{ id: 'v', tournament_id: 'T', name: '서남물재생센터', address: null, sort: 0 }]
const courts: Court[] = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, venue_id: 'v', label: `${i + 1}코트`, sort: i }))
const div = { games_to: 6, tiebreak_at: 5 } as Division

export default function Demo() {
  const tm = teamMap(teams)
  const [tab, setTab] = useState<'cards' | 'groups' | 'bracket' | 'courts' | 'sheet'>('cards')
  const cl = (id: string | null) => courts.find(c => c.id === id)?.label ?? null
  return (
    <div className="page" style={{ paddingTop: 0 }}>
      <Tabs value={tab} onChange={setTab} options={[['cards', '카드'], ['groups', '예선'], ['bracket', '본선'], ['courts', '코트'], ['sheet', '점수']]} />
      {tab === 'cards' && (
        <div className="stack-lg">
          <div className="card call"><div className="between"><b>지금 코트로 와 주세요</b><span>예선 3번</span></div>
            <div style={{ fontSize: 34, fontWeight: 800 }}>3코트</div><div>vs 이은진 · 손범숙</div><b>3분 안에 도착</b></div>
          <div className="card hero"><div className="between"><b>내 다음 경기</b><span className="small">예선 5번</span></div>
            <div style={{ fontSize: 34, fontWeight: 800 }}>앞에 2경기</div><div className="sub">vs 이은진 · 손범숙</div></div>
          <div className="card warn">
            <div className="between"><span className="badge red">입금 대기</span><b className="red small">11시간 42분 남음</b></div>
            <span className="small">2026 동운배 · 개나리부</span>
            <dl className="kv"><dt>계좌</dt><dd>신한은행 110-123-456789<div className="tiny">KATA</div></dd><dt>금액</dt><dd>70,000원</dd><dt>입금자명</dt><dd className="blue">이경희27</dd></dl>
            <div className="btn-row"><button className="btn sm secondary">계좌 복사</button><button className="btn sm secondary">전부 복사</button></div>
          </div>
          <Progress matches={matches} />
          {matches.slice(0, 4).map(m => <MatchCard key={m.id} m={m} teams={tm} courtName={cl(m.court_id)} uid="u0" />)}
        </div>
      )}
      {tab === 'groups' && <GroupsView groups={groups} groupEntries={ge} matches={matches.filter(m => m.stage === 'group')} teams={tm} uid="u0" advance={2} courtName={cl} />}
      {tab === 'bracket' && <BracketView matches={matches} teams={tm} uid="u0" courtName={cl} />}
      {tab === 'courts' && <CourtsView courts={courts} venues={venues} matches={matches} teams={tm} now={now} uid="u0" />}
      {tab === 'sheet' && <MatchSheet m={matches[1]} div={div} tm={tm} courtName="2코트" now={now} onClose={() => setTab('cards')} send={async () => 'sent'} onDone={() => {}} />}
    </div>
  )
}
