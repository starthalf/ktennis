import { describe, expect, it } from 'vitest'
import { autoGroups, buildBracket, buildQueue, groupStandings, needsTiebreak, roundName, seedOrder, validScore, type MatchLite, type QueueMatch } from './domain'
import { parseBankSheet, toAmount, toKstIso } from './bank'

const m = (o: Partial<MatchLite>): MatchLite => ({
  id: Math.random().toString(36).slice(2), stage: 'group', group_id: 'g', round: 1, slot: 0, match_no: 1,
  entry_a: null, entry_b: null, status: 'finished', score_a: null, score_b: null, winner_entry: null,
  result_type: 'normal', is_bye: false, court_id: null, division_id: 'd', ...o,
})

describe('점수', () => {
  it('5:5 타이브레이크 (6:5로 끝남)', () => {
    expect(validScore(6, 5, 6, 5)).toBe(true)
    expect(validScore(6, 5, 6, 0)).toBe(true)
    expect(validScore(6, 5, 5, 6)).toBe(true)
    expect(validScore(6, 5, 7, 5)).toBe(false)
    expect(validScore(6, 5, 6, 6)).toBe(false)
    expect(validScore(6, 5, 5, 3)).toBe(false)
    expect(needsTiebreak(6, 5, 6, 5)).toBe(true)
    expect(needsTiebreak(6, 5, 6, 4)).toBe(false)
  })
  it('6:6 타이브레이크 (7:6, 7:5)', () => {
    expect(validScore(6, 6, 7, 6)).toBe(true)
    expect(validScore(6, 6, 7, 5)).toBe(true)
    expect(validScore(6, 6, 6, 5)).toBe(false)
    expect(validScore(6, 6, 6, 4)).toBe(true)
    expect(needsTiebreak(6, 6, 7, 6)).toBe(true)
  })
})

describe('조 순위', () => {
  it('승수 → 게임 득실', () => {
    const rows = groupStandings(['A', 'B', 'C'], [
      m({ entry_a: 'A', entry_b: 'B', score_a: 6, score_b: 2, winner_entry: 'A' }),
      m({ entry_a: 'B', entry_b: 'C', score_a: 6, score_b: 1, winner_entry: 'B' }),
      m({ entry_a: 'A', entry_b: 'C', score_a: 4, score_b: 6, winner_entry: 'C' }),
    ])
    // 셋 다 1승 1패 → 득실: A +2, B +1, C -3
    expect(rows.map(r => r.entryId)).toEqual(['A', 'B', 'C'])
    expect(rows[0]).toMatchObject({ wins: 1, losses: 1, gamesFor: 10, gamesAgainst: 8, rank: 1 })
  })
  it('두 팀이 승수가 같으면 승자승', () => {
    const rows = groupStandings(['A', 'B', 'C', 'D'], [
      m({ entry_a: 'A', entry_b: 'B', score_a: 5, score_b: 6, winner_entry: 'B' }),
      m({ entry_a: 'A', entry_b: 'C', score_a: 6, score_b: 0, winner_entry: 'A' }),
      m({ entry_a: 'A', entry_b: 'D', score_a: 6, score_b: 0, winner_entry: 'A' }),
      m({ entry_a: 'B', entry_b: 'C', score_a: 0, score_b: 6, winner_entry: 'C' }),
      m({ entry_a: 'B', entry_b: 'D', score_a: 6, score_b: 5, winner_entry: 'B' }),
      m({ entry_a: 'C', entry_b: 'D', score_a: 0, score_b: 6, winner_entry: 'D' }),
    ])
    // A 2승(득실 +11), B 2승(득실 -5) → 승자승으로 B가 1위
    expect(rows[0].entryId).toBe('B')
    expect(rows[1].entryId).toBe('A')
  })
  it('경기 전이면 시드 순', () => {
    expect(groupStandings(['X', 'Y'], []).map(r => r.entryId)).toEqual(['X', 'Y'])
  })
})

describe('조 자동 편성', () => {
  const teams = (n: number, club = (i: number) => 'c' + i) =>
    Array.from({ length: n }, (_, i) => ({ id: 't' + i, clubs: [club(i)], strength: n - i }))
  it('47팀 / 3팀 조 → 15조 (4팀 조 2개)', () => {
    const g = autoGroups(teams(47), 3)
    expect(g.length).toBe(15)
    expect(g.filter(x => x.length === 4).length).toBe(2)
    expect(new Set(g.flat()).size).toBe(47)
  })
  it('강한 팀이 서로 다른 조에', () => {
    const g = autoGroups(teams(9), 3)
    expect(g.map(x => x[0]).sort()).toEqual(['t0', 't1', 't2'])
  })
  it('같은 클럽은 다른 조로', () => {
    const g = autoGroups(teams(9, i => (i < 3 ? '파주목요' : 'c' + i)), 3)
    for (const grp of g) expect(grp.filter(id => ['t0', 't1', 't2'].includes(id)).length).toBeLessThanOrEqual(1)
    const g2 = autoGroups(teams(6, i => (i % 3 === 0 ? 'X' : 'c' + i)), 3)
    for (const grp of g2) expect(grp.filter(id => ['t0', 't3'].includes(id)).length).toBeLessThanOrEqual(1)
  })
  it('팀이 적으면 한 조', () => {
    expect(autoGroups(teams(2), 3)).toEqual([['t0', 't1']])
  })
})

describe('본선 대진', () => {
  it('표준 시드 자리', () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6])
  })
  it('조 1·2위, 부전승, 같은 조 반대쪽', () => {
    // 3개 조 × 2팀 = 6팀 → 8자리, 부전승 2
    const q = [1, 2, 3].flatMap(g => [
      { entryId: `g${g}r1`, groupNo: g, rank: 1, wins: 2, diff: 10 - g },
      { entryId: `g${g}r2`, groupNo: g, rank: 2, wins: 1, diff: 0 },
    ])
    const slots = buildBracket(q)
    expect(slots.length).toBe(8)
    expect(slots.filter(s => s === null).length).toBe(2)
    // 1·2시드는 부전승
    expect(slots[0]).toBe('g1r1'); expect(slots[1]).toBe(null)
    expect(slots[4]).toBe('g2r1'); expect(slots[5]).toBe(null)
    // 각 조 1·2위는 서로 다른 절반
    for (const g of [1, 2, 3]) {
      const a = slots.indexOf(`g${g}r1`), b = slots.indexOf(`g${g}r2`)
      expect(a < 4).not.toBe(b < 4)
    }
    // 첫 판에서 같은 조끼리 안 만남
    for (let i = 0; i < 8; i += 2) {
      const [x, y] = [slots[i], slots[i + 1]]
      if (x && y) expect(x.slice(0, 2)).not.toBe(y.slice(0, 2))
    }
  })
  it('16팀 꽉 찬 대진', () => {
    const q = Array.from({ length: 8 }, (_, g) => [1, 2].map(r => ({ entryId: `g${g}r${r}`, groupNo: g, rank: r, wins: 3 - r, diff: g }))).flat()
    const slots = buildBracket(q)
    expect(slots.length).toBe(16)
    expect(slots.every(Boolean)).toBe(true)
    expect(new Set(slots).size).toBe(16)
  })
  it('라운드 이름', () => {
    expect(roundName(3, 3)).toBe('결승'); expect(roundName(2, 3)).toBe('4강'); expect(roundName(1, 3)).toBe('8강'); expect(roundName(1, 6)).toBe('64강')
  })
})

describe('대기열', () => {
  const qm = (o: Partial<QueueMatch>): QueueMatch => ({ ...m({ status: 'waiting', ...o }), players: o.players ?? [] }) as QueueMatch
  it('코트에 있는 선수의 경기는 busy', () => {
    const list = buildQueue([
      qm({ id: '1', match_no: 1, status: 'playing', court_id: 'c1', entry_a: 'A', entry_b: 'B', players: ['a1', 'a2', 'b1', 'b2'] }),
      qm({ id: '2', match_no: 2, entry_a: 'A', entry_b: 'C', players: ['a1', 'a2', 'c1', 'c2'] }),
      qm({ id: '3', match_no: 3, entry_a: 'D', entry_b: 'E', players: ['d1', 'd2', 'e1', 'e2'] }),
      qm({ id: '4', match_no: 4, entry_a: 'F', entry_b: null, players: [] }),
    ])
    expect(list.map(x => [x.match.id, x.busy])).toEqual([['2', true], ['3', false]])
  })
})

describe('은행 엑셀', () => {
  it('금액·날짜 읽기', () => {
    expect(toAmount('70,000')).toBe(70000); expect(toAmount('')).toBe(0); expect(toAmount(70000)).toBe(70000)
    expect(toKstIso('2026.12.07 10:21:33')).toBe('2026-12-07T10:21:33+09:00')
    expect(toKstIso('2026-12-07', '09:05')).toBe('2026-12-07T09:05:00+09:00')
    expect(toKstIso('20261207')).toBe('2026-12-07T00:00:00+09:00')
    expect(toKstIso(46363.5)).toBe('2026-12-07T12:00:00+09:00')
    expect(toKstIso('합계')).toBe(null)
  })
  it('신한은행 형태', () => {
    const grid = [
      ['거래내역 조회'], [],
      ['거래일자', '거래시간', '적요', '출금(원)', '입금(원)', '내용', '잔액(원)', '거래점'],
      ['2026-12-07', '10:21:33', '타행IB', '', '70,000', '김선수48', '1,070,000', '신한'],
      ['2026-12-07', '11:00:00', '체크', '3,000', '', '편의점', '1,067,000', ''],
      ['2026-12-07', '11:30:00', '타행IB', '', '70,000', '박 선수 12', '1,137,000', ''],
      ['합계', '', '', '3,000', '140,000', '', '', ''],
    ]
    const p = parseBankSheet(grid)!
    expect(p.headerRow).toBe(2)
    expect(p.columns.amount).toBe(4)
    expect(p.columns.depositor).toBe(5)
    expect(p.rows).toEqual([
      { occurred_at: '2026-12-07T10:21:33+09:00', depositor: '김선수48', amount: 70000 },
      { occurred_at: '2026-12-07T11:30:00+09:00', depositor: '박 선수 12', amount: 70000 },
    ])
    expect(p.skipped).toBe(2)
  })
  it('국민은행 형태 (거래일시 한 칸, 보낸분)', () => {
    const grid = [
      ['거래일시', '적요', '보낸분/받는분', '송금메모', '출금액(원)', '입금액(원)', '잔액(원)'],
      ['2026.12.07 09:00:01', '전자금융', '이선수27', '', 0, 70000, 1000],
    ]
    const p = parseBankSheet(grid)!
    expect(p.rows[0]).toEqual({ occurred_at: '2026-12-07T09:00:01+09:00', depositor: '이선수27', amount: 70000 })
  })
  it('머리글을 못 찾으면 null', () => {
    expect(parseBankSheet([['a', 'b'], [1, 2]])).toBe(null)
  })
})
