// 은행 거래내역 엑셀/CSV → 입금 목록
// 은행마다 칸 이름이 달라서, 머리글 줄을 찾아 '입금액·입금자(적요)·거래일시' 칸을 맞춘다.

export interface BankRow { occurred_at: string; depositor: string; amount: number }
export interface ParsedSheet {
  rows: BankRow[]
  headerRow: number
  columns: { date: number; time: number; depositor: number; amount: number }
  skipped: number
}

const DATE_KEYS = ['거래일시', '거래일자', '거래일', '일시', '날짜', '거래 일시', '거래날짜']
const TIME_KEYS = ['거래시간', '시간', '거래 시간']
// 앞쪽이 우선. '적요'는 은행에 따라 거래 종류(타행IB, 전자금융)라서 맨 뒤
const NAME_KEYS = ['입금자명', '입금자', '보낸분', '보내는분', '받는분/보낸분', '의뢰인', '기재내용', '통장표시', '내용', '거래내용', '메모', '적요']
const AMOUNT_KEYS = ['입금액', '입금금액', '맡기신금액', '입금(원)', '입금', '찾으신금액|맡기신금액']

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, '').trim()

function findCol(header: string[], keys: string[], exclude: number[] = [], reject?: RegExp): number {
  const usable = (h: string, idx: number) => h && !exclude.includes(idx) && !(reject && reject.test(h))
  for (const k of keys) {
    let i = header.findIndex((h, idx) => usable(h, idx) && h === clean(k))
    if (i < 0) i = header.findIndex((h, idx) => usable(h, idx) && h.includes(clean(k)))
    if (i >= 0) return i
  }
  return -1
}

export function toAmount(v: unknown): number {
  if (typeof v === 'number') return Math.round(v)
  const s = String(v ?? '').replace(/[,원\s]/g, '')
  if (!s || s === '-') return 0
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n) : 0
}

const pad = (n: number) => String(n).padStart(2, '0')

/** '2026.12.07 10:21:33', '2026-12-07', '20261207', 엑셀 날짜 숫자 → '2026-12-07T10:21:33+09:00' */
export function toKstIso(dateV: unknown, timeV?: unknown): string | null {
  let y: number, mo: number, d: number, h = 0, mi = 0, s = 0
  if (typeof dateV === 'number' && dateV > 20000 && dateV < 80000) {
    // 엑셀 날짜 숫자 (1900 기준)
    const ms = Math.round((dateV - 25569) * 86400 * 1000)
    const dt = new Date(ms)
    y = dt.getUTCFullYear(); mo = dt.getUTCMonth() + 1; d = dt.getUTCDate()
    h = dt.getUTCHours(); mi = dt.getUTCMinutes(); s = dt.getUTCSeconds()
  } else if (dateV instanceof Date) {
    y = dateV.getFullYear(); mo = dateV.getMonth() + 1; d = dateV.getDate()
    h = dateV.getHours(); mi = dateV.getMinutes(); s = dateV.getSeconds()
  } else {
    const str = String(dateV ?? '').trim()
    let m = str.match(/(\d{4})[.\-/년\s]*(\d{1,2})[.\-/월\s]*(\d{1,2})일?(?:\D+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
    if (!m) {
      m = str.match(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?$/)
      if (!m) return null
    }
    y = +m[1]; mo = +m[2]; d = +m[3]
    if (m[4]) { h = +m[4]; mi = +m[5]; s = m[6] ? +m[6] : 0 }
  }
  if (timeV !== undefined && timeV !== null && String(timeV).trim()) {
    if (typeof timeV === 'number' && timeV < 1) {
      const sec = Math.round(timeV * 86400); h = Math.floor(sec / 3600); mi = Math.floor((sec % 3600) / 60); s = sec % 60
    } else {
      const t = String(timeV).match(/(\d{1,2}):?(\d{2}):?(\d{2})?/)
      if (t) { h = +t[1]; mi = +t[2]; s = t[3] ? +t[3] : 0 }
    }
  }
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}+09:00`
}

/** 시트의 2차원 배열을 받아 입금만 뽑는다 */
export function parseBankSheet(grid: unknown[][], override?: Partial<ParsedSheet['columns']>): ParsedSheet | null {
  let headerRow = -1, cols = { date: -1, time: -1, depositor: -1, amount: -1 }
  for (let r = 0; r < Math.min(grid.length, 30); r++) {
    const header = (grid[r] ?? []).map(clean)
    const amount = findCol(header, AMOUNT_KEYS, [], /입금자|일자|일시|건수/)
    const date = findCol(header, DATE_KEYS)
    if (amount >= 0 && date >= 0) {
      const time = findCol(header, TIME_KEYS, [date])
      const depositor = findCol(header, NAME_KEYS, [date, amount, time])
      headerRow = r
      cols = { date, time, depositor, amount }
      break
    }
  }
  if (override) { cols = { ...cols, ...override }; if (headerRow < 0) headerRow = 0 }
  if (headerRow < 0 || cols.amount < 0 || cols.date < 0 || cols.depositor < 0) return null
  const rows: BankRow[] = []
  let skipped = 0
  for (let r = headerRow + 1; r < grid.length; r++) {
    const line = grid[r] ?? []
    const amount = toAmount(line[cols.amount])
    const depositor = String(line[cols.depositor] ?? '').trim()
    const when = toKstIso(line[cols.date], cols.time >= 0 ? line[cols.time] : undefined)
    if (amount <= 0 || !depositor || !when) { skipped++; continue }
    rows.push({ occurred_at: when, depositor, amount })
  }
  return { rows, headerRow, columns: cols, skipped }
}
