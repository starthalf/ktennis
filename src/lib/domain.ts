// 대회 규칙 계산: 점수 검증, 조 순위, 조 자동 편성, 본선 시드, 다음 경기 대기열
// 서버(SQL)와 같은 규칙을 화면에서도 쓰기 위해 한곳에 모았습니다.

export type Side = 'a' | 'b'

/** 6게임 기준: tiebreakAt=5면 5:5 타이브레이크 → 6:5, tiebreakAt=6이면 7:5·7:6까지 */
export function validScore(gamesTo: number, tiebreakAt: number, a: number, b: number): boolean {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a === b) return false
  const hi = Math.max(a, b), lo = Math.min(a, b)
  if (tiebreakAt === gamesTo - 1) return hi === gamesTo && lo <= gamesTo - 1
  return (hi === gamesTo && lo <= gamesTo - 2) || (hi === gamesTo + 1 && (lo === gamesTo - 1 || lo === gamesTo))
}

/** 타이브레이크 점수를 적어야 하는 점수인지 */
export function needsTiebreak(_gamesTo: number, tiebreakAt: number, a: number, b: number): boolean {
  return Math.min(a, b) === tiebreakAt && Math.max(a, b) === tiebreakAt + 1
}

export interface MatchLite {
  id: string
  stage: 'group' | 'bracket'
  group_id: string | null
  round: number
  slot: number
  match_no: number
  entry_a: string | null
  entry_b: string | null
  status: 'waiting' | 'called' | 'playing' | 'finished'
  score_a: number | null
  score_b: number | null
  winner_entry: string | null
  result_type: string | null
  is_bye: boolean
  court_id: string | null
  division_id: string
}

export interface StandingRow {
  entryId: string
  rank: number
  played: number
  wins: number
  losses: number
  gamesFor: number
  gamesAgainst: number
}

/** 조 순위: 승수 → (두 팀만 같으면) 승자승 → 게임 득실 → 딴 게임 → 시드 */
export function groupStandings(entryIds: string[], matches: MatchLite[]): StandingRow[] {
  const rows = new Map<string, StandingRow>()
  entryIds.forEach(id => rows.set(id, { entryId: id, rank: 0, played: 0, wins: 0, losses: 0, gamesFor: 0, gamesAgainst: 0 }))
  const done = matches.filter(m => m.status === 'finished' && m.entry_a && m.entry_b)
  for (const m of done) {
    const a = rows.get(m.entry_a!), b = rows.get(m.entry_b!)
    if (!a || !b) continue
    a.played++; b.played++
    const sa = m.score_a ?? 0, sb = m.score_b ?? 0
    a.gamesFor += sa; a.gamesAgainst += sb; b.gamesFor += sb; b.gamesAgainst += sa
    if (m.winner_entry === m.entry_a) { a.wins++; b.losses++ } else if (m.winner_entry === m.entry_b) { b.wins++; a.losses++ }
  }
  const seed = (id: string) => entryIds.indexOf(id)
  const h2h = (x: string, y: string) => {
    const m = done.find(m => (m.entry_a === x && m.entry_b === y) || (m.entry_a === y && m.entry_b === x))
    return m?.winner_entry === x ? -1 : m?.winner_entry === y ? 1 : 0
  }
  const list = [...rows.values()]
  const base = (p: StandingRow, q: StandingRow) =>
    q.wins - p.wins ||
    (q.gamesFor - q.gamesAgainst) - (p.gamesFor - p.gamesAgainst) ||
    q.gamesFor - p.gamesFor ||
    seed(p.entryId) - seed(q.entryId)
  list.sort((p, q) => {
    if (p.wins !== q.wins) return q.wins - p.wins
    const tied = list.filter(r => r.wins === p.wins)
    if (tied.length === 2) { const h = h2h(p.entryId, q.entryId); if (h) return h }
    return base(p, q)
  })
  list.forEach((r, i) => (r.rank = i + 1))
  return list
}

export interface DrawTeam { id: string; clubs: string[]; strength: number }

/** 조 자동 편성: 조 수 = 팀 수 / 조 크기 (나머지는 한 팀씩 더해 4팀 조), 강한 팀부터 지그재그, 같은 클럽은 다른 조로 */
export function autoGroups(teams: DrawTeam[], groupSize: number): string[][] {
  const n = teams.length
  if (n === 0) return []
  const g = Math.max(1, Math.floor(n / groupSize))
  const sizes = Array.from({ length: g }, (_, i) => groupSize + (i < n - g * groupSize ? 1 : 0))
  if (g === 1) sizes[0] = n
  const sorted = [...teams].sort((a, b) => b.strength - a.strength)
  const groups: DrawTeam[][] = sizes.map(() => [])
  // 지그재그 순서(0,1,2,2,1,0,0,1,2…)로 넣되 자리가 찬 조는 건너뜀
  const snake: number[] = []
  for (let r = 0; snake.length < n * 2 + g; r++) for (let k = 0; k < g; k++) snake.push(r % 2 === 0 ? k : g - 1 - k)
  let p = 0
  for (const t of sorted) {
    while (groups[snake[p]].length >= sizes[snake[p]]) p++
    groups[snake[p]].push(t)
    p++
  }
  // 같은 클럽이 한 조에 있으면, 같은 줄(시드 순서)의 다른 조 팀과 바꿔 본다
  const clash = (grp: DrawTeam[], t: DrawTeam) => grp.some(o => o !== t && o.clubs.some(c => c && t.clubs.includes(c)))
  for (let pass = 0; pass < 3; pass++) {
    for (let a = 0; a < g; a++) {
      for (let k = 0; k < groups[a].length; k++) {
        const t = groups[a][k]
        if (!clash(groups[a], t)) continue
        outer: for (let b = 0; b < g; b++) {
          if (b === a) continue
          const order = [k, ...groups[b].keys()].filter((v, idx, arr) => arr.indexOf(v) === idx && v < groups[b].length)
          for (const j of order) {
            const u = groups[b][j]
            groups[a][k] = u; groups[b][j] = t
            if (!clash(groups[a], u) && !clash(groups[b], t)) break outer
            groups[a][k] = t; groups[b][j] = u
          }
        }
      }
    }
  }
  return groups.map(grp => grp.sort((x, y) => y.strength - x.strength).map(t => t.id))
}

/** 표준 시드 자리: 8강이면 [1,8,4,5,2,7,3,6] */
export function seedOrder(size: number): number[] {
  let order = [1]
  while (order.length < size) {
    const n = order.length * 2
    order = order.flatMap(s => [s, n + 1 - s])
  }
  return order
}

export interface Qualifier { entryId: string; groupNo: number; rank: number; wins: number; diff: number }

/**
 * 본선 대진: 조 1위는 시드 자리에, 부전승은 상위 시드 상대로,
 * 조 2위는 자기 조 1위와 반대쪽 절반에 넣어 결승 전에는 다시 만나지 않게.
 */
export function buildBracket(qualifiers: Qualifier[]): (string | null)[] {
  const n = qualifiers.length
  if (n < 2) return [...qualifiers.map(q => q.entryId as string | null), ...(n === 1 ? [null] : [])]
  let size = 2
  while (size < n) size *= 2
  const order = seedOrder(size)                 // order[slot] = seed
  const slotOfSeed = new Map(order.map((s, i) => [s, i]))
  const slots: (string | null)[] = Array(size).fill(null)
  const tiers = [...new Set(qualifiers.map(q => q.rank))].sort((a, b) => a - b)
  const byStrength = (a: Qualifier, b: Qualifier) => b.wins - a.wins || b.diff - a.diff || a.groupNo - b.groupNo
  const top = qualifiers.filter(q => q.rank === tiers[0]).sort(byStrength)
  top.forEach((q, i) => (slots[slotOfSeed.get(i + 1)!] = q.entryId))
  // 남은 자리: 시드 번호 top+1 … n (그 뒤 시드 번호는 부전승)
  const open = new Set<number>()
  for (let s = top.length + 1; s <= n; s++) open.add(slotOfSeed.get(s)!)
  const half = (slot: number) => (slot < size / 2 ? 0 : 1)
  const quarter = (slot: number) => Math.floor(slot / Math.max(1, size / 4))
  const winnerSlot = new Map<number, number>()
  top.forEach(q => winnerSlot.set(q.groupNo, slots.indexOf(q.entryId)))
  const rest = qualifiers.filter(q => q.rank !== tiers[0]).sort((a, b) => a.rank - b.rank || byStrength(a, b))
  for (const q of rest) {
    const ws = winnerSlot.get(q.groupNo)
    const candidates = [...open].sort((x, y) => {
      const score = (s: number) => {
        let v = 0
        if (ws !== undefined && half(s) !== half(ws)) v += 100      // 자기 조 1위와 반대쪽
        if (ws !== undefined && quarter(s) !== quarter(ws)) v += 10
        const opp = slots[s ^ 1]
        if (opp && qualifiers.find(o => o.entryId === opp)?.groupNo === q.groupNo) v -= 1000  // 첫 판 같은 조 금지
        return v
      }
      return score(y) - score(x) || order[x] - order[y]
    })
    const pick = candidates[0]
    slots[pick] = q.entryId
    open.delete(pick)
  }
  return slots
}

export interface QueueMatch extends MatchLite { players: string[] }

/** 본부 대기열: 상대가 정해졌고 코트가 없는 경기를 번호순으로, 선수가 다른 코트에 있으면 busy */
export function buildQueue<T extends QueueMatch>(matches: T[]): { match: T; busy: boolean }[] {
  const onCourt = new Set(matches.filter(m => m.status === 'called' || m.status === 'playing' || (m.court_id && m.status === 'waiting')).flatMap(m => m.players))
  return matches
    .filter(m => m.status === 'waiting' && !m.court_id && m.entry_a && m.entry_b)
    .sort((a, b) => (a.stage === b.stage ? 0 : a.stage === 'group' ? -1 : 1) || a.match_no - b.match_no)
    .map(m => ({ match: m, busy: m.players.some(p => onCourt.has(p)) }))
}

/** 본선 라운드 이름: 결승, 준결승(4강), 8강 … */
export function roundName(round: number, rounds: number): string {
  const left = rounds - round
  if (left === 0) return '결승'
  if (left === 1) return '4강'
  return `${2 ** (left + 1)}강`
}
