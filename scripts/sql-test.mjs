// SQL 시나리오 테스트: 실제 Postgres(PGlite)에 마이그레이션을 올리고
// 신청 → 입금 → 대기 → 취소·환불 → 조 편성 → 현장 운영 → 본선 → 포인트까지 돌려 본다.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const db = new PGlite({ extensions: { pgcrypto } })
process.on('unhandledRejection', e => { console.error('\n✗', e.message, e.query ? '\n  query: ' + e.query : '', e.where ? '\n  where: ' + e.where : ''); process.exit(1) })
let passed = 0
const ok = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); passed++; console.log('  ✓ ' + msg) }

// Supabase가 기본으로 주는 것들을 흉내 낸다
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin;
  create publication supabase_realtime;
`)
for (const f of readdirSync('supabase/migrations').sort()) {
  await db.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  console.log('migrated', f)
}
await db.exec(`
  grant usage on schema public, auth to anon, authenticated;
  grant all on all tables in schema public to anon, authenticated;
  grant all on all sequences in schema public to anon, authenticated;
  grant execute on all functions in schema public, auth to anon, authenticated;
`)

// ── 사람 만들기 ─────────────────────────────────────
const U = {}
const asUser = async (uid) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`)
}
const asAdminSql = async () => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`) }
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const fails = async (sql, params, includes) => {
  try { await db.query(sql, params) } catch (e) {
    if (includes && !String(e.message).includes(includes)) throw new Error(`expected error "${includes}" got "${e.message}"`)
    return e.message
  }
  throw new Error('expected failure: ' + sql)
}

const people = [
  ['admin', '관리자', 'M'], ['staff', '운영진', 'M'], ['m1', '김철수', 'M'],
  ...Array.from({ length: 16 }, (_, i) => [`p${i + 1}`, ['김','이','박','최','정','강','조','윤','장','임','한','오','서','신','권','황'][i] + '선수', 'F']),
]
await asAdminSql()
for (const [k] of people) { U[k] = randomUUID(); await q('insert into auth.users values ($1)', [U[k]]) }

console.log('\n1. 프로필과 권한')
await asUser(U.p1)
await fails(`select apply_entry('${randomUUID()}')`, [], '부서를 찾을 수 없어요')
for (const [k, name, g] of people) {
  await asUser(U[k])
  await q('insert into profiles (id, name, gender, club) values ($1,$2,$3,$4)', [U[k], name, g, k === 'p1' ? '파주목요' : '클럽' + k])
}
await asUser(U.p1)
await fails(`update profiles set is_platform_admin = true where id = '${U.p1}'`, [], '권한이 없어요')
const otherUpdate = await q(`update profiles set name = '해커' where id = '${U.p2}' returning id`)
ok(otherUpdate.length === 0, '남의 프로필은 못 바꿈')
await fails(`insert into profiles (id, name, gender) values ('${randomUUID()}', '가짜', 'F')`)
ok(true, '남의 id로 프로필 못 만듦')

await asAdminSql()
const kata = await one(`select id from organizations where code = 'KATA'`)
ok((await q(`select code from organizations order by sort`)).map(r => r.code).join() === 'KATA,KATO,KTA', '단체 KATA·KATO·KTA')
await q(`update organizations set bank_name = '신한은행', account_number = '110-123-456789', account_holder = 'KATA' where id = $1`, [kata.id])
await q('insert into org_admins values ($1, $2)', [kata.id, U.admin])

console.log('\n2. 대회 만들기와 공개')
await asUser(U.p1)
await fails(`insert into tournaments (org_id, name) values ('${kata.id}', '몰래 대회')`)
ok(true, '일반 회원은 대회를 못 만듦')
await asUser(U.admin)
const t = await one(`insert into tournaments (org_id, name, tier) values ($1, '2026 동운배', 'GA') returning *`, [kata.id])
const v1 = await one(`insert into venues (tournament_id, name) values ($1, '서남물재생센터') returning *`, [t.id])
const courts = []
for (let i = 1; i <= 3; i++) courts.push(await one(`insert into courts (venue_id, label, sort) values ($1, $2, $3) returning *`, [v1.id, i + '코트', i]))
const d = await one(`insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, group_venue_id, bracket_venue_id)
  values ($1, '개나리부', 'WD', 6, 70000, now() - interval '1 day', now() + interval '3 days', (now() + interval '20 days')::date, $2, $2) returning *`, [t.id, v1.id])
const token = (await one(`select staff_token($1) as tk`, [t.id])).tk
ok(token && token.length === 18, '운영진 초대 토큰 생성')
await asUser(U.p1)
ok((await q('select * from tournaments')).length === 0, '공개 전 대회는 안 보임')
ok((await q('select * from tournament_secrets')).length === 0, '토큰 테이블은 직접 못 읽음')
await fails(`select apply_entry('${d.id}', '${U.p2}')`, [], '공개되지 않은')
await asUser(U.admin)
await q('update tournaments set published = true where id = $1', [t.id])
await asUser(U.p1)
ok((await q('select * from tournaments')).length === 1, '공개 후 보임')
await asUser(null)
ok((await q('select * from divisions')).length === 1, '로그인 안 해도 부서가 보임')

console.log('\n3. 신청과 파트너')
await asUser(U.p1)
let e1 = await one(`select * from apply_entry($1, $2)`, [d.id, U.p2])
ok(e1.status === 'partner_pending', '파트너 지정 신청 → 파트너 대기')
await fails(`select apply_entry('${d.id}', '${U.p3}')`, [], '이미 이 부서에 신청')
await asUser(U.p3)
await fails(`select apply_entry('${d.id}', '${U.m1}')`, [], '여자 복식')
// 아직 수락 전인 사람은 다른 사람도 초대할 수 있다
let e2pre = await one(`select * from apply_entry($1, $2)`, [d.id, U.p2])
ok(e2pre.status === 'partner_pending', '수락 전인 사람은 다른 팀도 초대 가능')
await asUser(U.p2)
ok((await q(`select * from notifications where kind = 'invite'`)).length === 2, '초대 알림 2개')
e1 = await one(`select * from respond_invite($1)`, [e1.id])
ok(e1.status === 'payment_pending' && /^김선수\d{2}$/.test(e1.deposit_name), '수락 → 입금 대기, 입금자명 ' + e1.deposit_name)
ok(new Date(e1.deadline) > new Date(), '입금 마감이 잡힘')
await fails(`select respond_invite('${e2pre.id}')`, [], '이미 이 부서에 신청')
await asUser(U.p3)
await q(`select cancel_entry($1)`, [e2pre.id])
// 초대 링크
let e2 = await one(`select * from apply_entry($1)`, [d.id])
const inv = await one(`select token from entry_invites where entry_id = $1`, [e2.id])
ok(!!inv, '신청자는 초대 링크 토큰을 봄')
await asUser(U.p4)
ok((await q(`select * from entry_invites`)).length === 0, '다른 사람은 토큰을 못 봄')
ok((await one(`select * from invite_info($1)`, [inv.token])).captain_name === '박선수', '링크 정보로 초대한 사람 확인')
await fails(`select respond_invite(p_entry => '${e2.id}')`, [], '초대 링크로')
e2 = await one(`select * from respond_invite(p_token => $1)`, [inv.token])
ok(e2.status === 'payment_pending' && e2.partner_id === U.p4, '링크로 수락 → 입금 대기')
await fails(`insert into entries (division_id, tournament_id, org_id, captain_id, amount) values ('${d.id}','${t.id}','${kata.id}','${U.p4}',0)`)
ok(true, '신청 테이블에 직접 못 넣음')

const team = async (a, b) => {
  await asUser(U[a]); const e = await one(`select * from apply_entry($1, $2)`, [d.id, U[b]])
  await asUser(U[b]); return one(`select * from respond_invite($1)`, [e.id])
}
const e3 = await team('p5', 'p6'), e4 = await team('p7', 'p8'), e5 = await team('p9', 'p10'), e6 = await team('p11', 'p12')
ok([e3, e4, e5, e6].every(e => e.status === 'payment_pending'), '정원 6팀까지 입금 대기')
let e7 = await team('p13', 'p14'), e8 = await team('p15', 'p16')
ok(e7.status === 'waitlisted' && e7.waitlist_no === 1 && e8.waitlist_no === 2, '정원 초과 → 대기 1·2번')

console.log('\n4. 입금 대조')
await asUser(U.p1)
await fails(`select import_bank_transactions('${kata.id}', '[]'::jsonb)`, [], '권한이 없어요')
ok((await q('select * from bank_transactions')).length === 0, '회원은 입금 내역을 못 봄')
await asUser(U.admin)
const rows = [e1, e2, e3, e4, e5].map((e, i) => ({ occurred_at: `2026-12-0${i + 1}T10:00:00+09:00`, depositor: e.deposit_name.replace(/(\d+)$/, ' $1'), amount: 70000 }))
rows.push({ occurred_at: '2026-12-06T10:00:00+09:00', depositor: '한선수', amount: 70000 })   // e6: 숫자 빼먹음
rows.push({ occurred_at: '2026-12-06T11:00:00+09:00', depositor: '모르는사람', amount: 50000 })
rows.push({ occurred_at: '2026-12-06T12:00:00+09:00', depositor: '출금', amount: -3000 })
let res = await one(`select import_bank_transactions($1, $2::jsonb) as r`, [kata.id, JSON.stringify(rows)])
ok(res.r.matched === 5 && res.r.inserted === 7 && res.r.skipped === 1 && res.r.duplicates === 0, `입금 5건 자동 확정 (${JSON.stringify(res.r)})`)
res = await one(`select import_bank_transactions($1, $2::jsonb) as r`, [kata.id, JSON.stringify(rows)])
ok(res.r.inserted === 0 && res.r.matched === 0, '같은 파일 다시 올려도 중복 없음')
const sug = await one(`select * from bank_transactions where depositor = '한선수'`)
ok(sug.suggested_entry_id === e6.id && sug.entry_id === null, '이름만 맞는 입금은 후보로만')
await q(`select admin_confirm_entry($1, $2)`, [e6.id, sug.id])
await fails(`select admin_confirm_entry('${e7.id}', '${sug.id}')`, [], '이미 다른')
ok((await one(`select count(*)::int c from entries where division_id = $1 and status = 'confirmed'`, [d.id])).c === 6, '6팀 확정')
await asUser(U.p11)
ok((await q(`select * from notifications where kind = 'confirmed'`)).length === 1, '확정 알림')

console.log('\n5. 취소·환불·대기 승격·기한 만료')
await asUser(U.p5)
await fails(`select cancel_entry('${e3.id}')`, [], '환불 받을 계좌')
let c = await one(`select * from cancel_entry($1, '국민은행', '123-45', '박선수')`, [e3.id])
ok(c.status === 'cancel_requested', '확정 후 취소 → 환불 대기')
ok((await one(`select amount from refunds where entry_id = $1`, [e3.id])).amount === 69000, '수수료 1,000원 빼고 환불')
await asUser(U.p13)
e7 = await one(`select * from entries where id = $1`, [e7.id])
ok(e7.status === 'payment_pending' && e7.waitlist_no === null, '대기 1번 → 입금 대기로 올라감')
await asUser(U.admin)
await q(`select admin_mark_refunded($1)`, [e3.id])
ok((await one(`select status from entries where id = $1`, [e3.id])).status === 'refunded', '환불 완료 처리')
await asAdminSql()
await q(`update entries set deadline = now() + interval '90 minutes' where id = $1`, [e7.id])
ok((await one(`select housekeeping() as r`)).r.reminded === 1, '입금 마감 2시간 전 알림')
ok((await one(`select housekeeping() as r`)).r.reminded === 0, '마감 알림은 한 번만')
await q(`update entries set deadline = now() - interval '1 minute' where id = $1`, [e7.id])
ok((await one(`select expire_entries() as n`)).n === 1, '기한 지난 신청 1건 만료')
ok((await one(`select status from entries where id = $1`, [e7.id])).status === 'expired', '대기 1번 팀 만료')
e8 = await one(`select * from entries where id = $1`, [e8.id])
ok(e8.status === 'payment_pending', '대기 2번 → 입금 대기')
await asUser(U.admin)
res = await one(`select import_bank_transactions($1, $2::jsonb) as r`, [kata.id, JSON.stringify([{ occurred_at: '2026-12-07T09:00:00+09:00', depositor: e8.deposit_name, amount: 70000 }, { occurred_at: '2026-12-07T09:05:00+09:00', depositor: e7.deposit_name, amount: 70000 }])])
ok(res.r.matched === 1, '대기 2번 팀 입금 확정')
ok((await one(`select suggested_entry_id from bank_transactions where depositor = $1`, [e7.deposit_name])).suggested_entry_id === e7.id, '만료 뒤 들어온 입금은 후보로')
const confirmed = (await q(`select id from entries where division_id = $1 and status = 'confirmed' order by created_at`, [d.id])).map(r => r.id)
ok(confirmed.length === 6, '최종 확정 6팀')

console.log('\n6. 조 편성')
await asUser(U.p1)
await fails(`select save_groups('${d.id}', '[]'::jsonb)`, [], '권한이 없어요')
await asUser(U.admin)
await fails(`select save_groups($1, $2::jsonb)`, [d.id, JSON.stringify([confirmed.slice(0, 3), confirmed.slice(2, 5)])], '두 조에')
await fails(`select save_groups($1, $2::jsonb)`, [d.id, JSON.stringify([confirmed.slice(0, 3), confirmed.slice(3, 5)])], '6팀 중 5팀')
const G = [confirmed.slice(0, 3), confirmed.slice(3, 6)]
ok((await one(`select save_groups($1, $2::jsonb) as n`, [d.id, JSON.stringify(G)])).n === 6, '조 2개, 예선 6경기')
ok((await one(`select save_groups($1, $2::jsonb) as n`, [d.id, JSON.stringify(G)])).n === 6, '다시 저장해도 6경기 (덮어쓰기)')
const order = await q(`select m.match_no, g.no, m.round from matches m join groups g on g.id = m.group_id where m.division_id = $1 order by match_no`, [d.id])
ok(order[0].no === 1 && order[1].no === 2, '경기 번호가 조를 번갈아 매겨짐')
await asUser(U.p1)
ok((await q(`select * from matches`)).length === 0, '공개 전 예선 경기는 안 보임')
await asUser(U.admin)
await q(`select publish_groups($1, true)`, [d.id])
await asUser(U.p1)
ok((await q(`select * from matches`)).length === 6, '공개 후 보임')
ok((await q(`select * from notifications where kind = 'groups'`)).length === 1, '조 편성 알림')
await asUser(U.p5)
await fails(`select cancel_entry('${e8.id}', 'a','b','c')`, [], '내 신청만')

console.log('\n7. 현장 운영')
await asUser(U.staff)
await fails(`select call_match('${order[0].match_no}')`)
await fails(`select join_staff('wrong')`, [], '맞지 않아요')
ok((await one(`select join_staff($1) as t`, [token])).t === t.id, '운영진 링크로 합류')
await asUser(U.p1)
const gm = await q(`select * from matches where division_id = $1 order by match_no`, [d.id])
await fails(`select assign_court('${gm[0].id}', '${courts[0].id}')`, [], '운영진만')
await asUser(U.staff)
await fails(`select call_match('${gm[0].id}')`, [], '코트를 먼저')
await q(`select assign_court($1, $2)`, [gm[0].id, courts[0].id])
await fails(`select assign_court('${gm[1].id}', '${courts[0].id}')`, [], '이미 배정된')
let m = await one(`select * from call_match($1)`, [gm[0].id])
ok(m.status === 'called', '호출')
await asUser(U.p1)
ok((await q(`select * from notifications where kind = 'call'`)).length >= 0, '호출 알림 확인')
await asUser(U.staff)
const calledPlayers = (await one(`select count(*)::int c from notifications where kind = 'call'`)).c
await asAdminSql()
ok((await one(`select count(*)::int c from notifications where kind = 'call'`)).c === 4, '선수 4명에게 호출 알림')
await asUser(U.staff)
m = await one(`select * from start_match($1)`, [gm[0].id])
ok(m.status === 'playing' && m.started_at, '시작')
await fails(`select record_result('${gm[0].id}', 6, 6)`, [], '점수를 확인')
await fails(`select record_result('${gm[0].id}', 7, 5)`, [], '점수를 확인')
await fails(`select record_result('${gm[0].id}', 4, 3)`, [], '점수를 확인')
m = await one(`select * from record_result($1, 6, 5, 7, 4)`, [gm[0].id])
ok(m.status === 'finished' && m.winner_entry === m.entry_a, '6:5(타이브레이크) 결과 입력')
const next = await one(`select * from matches where court_id = $1 and status <> 'finished'`, [courts[0].id])
ok(next && next.id !== gm[0].id, '끝난 코트에 다음 경기 자동 배정 (#' + next?.match_no + ')')
await asAdminSql()
ok((await one(`select count(*)::int c from notifications where kind = 'soon'`)).c >= 4, '대기열 앞 경기 선수에게 "곧 경기예요" 알림')
const soonBefore = (await one(`select count(*)::int c from notifications where kind = 'soon'`)).c
await q(`select notify_soon($1)`, [t.id])
ok((await one(`select count(*)::int c from notifications where kind = 'soon'`)).c === soonBefore, '같은 경기에 두 번 보내지 않음')
await asUser(U.staff)
// 바쁜 선수 확인: 2코트에 a팀이 낀 경기를 호출해 두면, 같은 팀 경기는 자동 배정에서 빠진다
const pending = await q(`select * from matches where division_id = $1 and status = 'waiting' and court_id is null order by match_no`, [d.id])
await q(`select assign_court($1, $2)`, [pending[0].id, courts[1].id]); await q(`select call_match($1)`, [pending[0].id])
const shares = pending.find(p => p.id !== pending[0].id && [p.entry_a, p.entry_b].some(x => [pending[0].entry_a, pending[0].entry_b].includes(x)))
const apart = pending.find(p => p.id !== pending[0].id && p.group_id !== pending[0].group_id && ![p.entry_a, p.entry_b].includes(next.entry_a) && ![p.entry_a, p.entry_b].includes(next.entry_b))
ok((await one(`select players_busy($1) as b`, [shares.id])).b === true, '호출된 팀의 다른 경기는 바쁨으로 표시')
if (apart) ok((await one(`select players_busy($1) as b`, [apart.id])).b === false, '겹치지 않는 경기는 바로 배정 가능')
m = await one(`select * from record_result($1, 0, 0, null, null, 'walkover', 'b')`, [pending[0].id])
ok(m.winner_entry === m.entry_b && m.result_type === 'walkover', '기권승 처리')
await fails(`select record_result('${pending[0].id}', 6, 1)`, [], '이미 끝난')
m = await one(`select * from correct_result($1, 6, 2)`, [pending[0].id])
ok(m.winner_entry === m.entry_a && m.score_a === 6, '결과 정정')
// 나머지 예선 경기 모두 진행
for (let guard = 0; guard < 20; guard++) {
  const left = await q(`select * from matches where division_id = $1 and stage = 'group' and status <> 'finished' order by match_no`, [d.id])
  if (!left.length) break
  for (const x of left) {
    if (!x.court_id) {
      const free = await one(`select c.id from courts c where c.venue_id = $1 and not exists (select 1 from matches m where m.court_id = c.id and m.status <> 'finished') order by sort limit 1`, [v1.id])
      if (!free) continue
      await q(`select assign_court($1, $2)`, [x.id, free.id])
    }
    await q(`select record_result($1, 6, $2)`, [x.id, x.match_no % 5])
  }
}
ok((await one(`select count(*)::int c from matches where division_id = $1 and status = 'finished'`, [d.id])).c === 6, '예선 6경기 모두 끝남')
const nid = await one(`select send_notice($1, null, '우천 지연', '1시간 늦게 시작해요') as id`, [t.id])
await asAdminSql()
ok((await one(`select count(*)::int c from notifications where kind = 'notice'`)).c === 12, '공지 알림 12명')
await asUser(U.p1)
await fails(`select send_notice('${t.id}', null, 'x', 'y')`, [], '운영진만')

console.log('\n8. 본선')
await asUser(U.admin)
// 8자리에 6팀 + 부전승 2개: [A, -, B, C, D, E, -, F]
const [A, B, C2, D, E, F] = confirmed
await fails(`select save_bracket($1, $2::jsonb)`, [d.id, JSON.stringify([A, B, C2])], '2, 4, 8')
await fails(`select save_groups($1, $2::jsonb)`, [d.id, JSON.stringify(G)], '이미 시작된 예선')
ok((await one(`select save_bracket($1, $2::jsonb) as n`, [d.id, JSON.stringify([A, null, B, C2, D, E, null, F])])).n === 7, '8강 대진 7경기')
const br = async () => q(`select * from matches where division_id = $1 and stage = 'bracket' order by round, slot`, [d.id])
let bm = await br()
ok(bm[0].is_bye && bm[0].winner_entry === A && bm[3].is_bye && bm[3].winner_entry === F, '첫 라운드 부전승 2개')
ok(bm[4].entry_a === A && bm[5].entry_b === F && bm[4].entry_b === null, '부전승 팀이 4강에 올라감')
ok(bm[6].round === 3 && bm[6].next_match_id === null, '결승 1경기')
await asUser(U.p1)
ok((await q(`select * from matches where stage = 'bracket'`)).length === 0, '공개 전 본선은 안 보임')
await asUser(U.admin)
await q(`select publish_bracket($1, true)`, [d.id])
await asUser(U.p1)
ok((await q(`select * from matches where stage = 'bracket'`)).length === 7, '본선 공개 후 보임')
await asAdminSql()
ok((await one(`select count(*)::int c from notifications where kind = 'bracket'`)).c === 12, '본선 진출 6팀(12명)에게 알림')
await asUser(U.staff)
await q(`select assign_court($1, $2)`, [bm[1].id, courts[0].id])
await q(`select call_match($1)`, [bm[1].id])
let rs = await one(`select * from reset_match($1)`, [bm[1].id])
ok(rs.status === 'waiting' && rs.called_at === null && rs.court_id === courts[0].id, '호출 되돌리기 (코트는 유지)')
await q(`select record_result($1, 6, 2)`, [bm[1].id])                 // B 승
bm = await br()
ok(bm[4].entry_b === B, '8강 승자가 4강으로')
await q(`select correct_result($1, 3, 6)`, [bm[1].id])                 // 정정: C 승
bm = await br()
ok(bm[4].entry_b === C2, '정정하면 4강 자리도 바뀜')
if (!bm[2].court_id) await q(`select assign_court($1, $2)`, [bm[2].id, courts[1].id])
await q(`select record_result($1, 6, 4)`, [bm[2].id])                 // D 승
bm = await br()
if (!bm[4].court_id) await q(`select assign_court($1, (select c.id from courts c where c.venue_id = $2 and not exists (select 1 from matches m where m.court_id = c.id and m.status <> 'finished') limit 1))`, [bm[4].id, v1.id])
await q(`select start_match($1)`, [bm[4].id])
await fails(`select correct_result('${bm[1].id}', 6, 3)`, [], '다음 경기가 이미')
await q(`select record_result($1, 6, 3)`, [bm[4].id])                  // A 승
bm = await br()
if (!bm[5].court_id) await q(`select assign_court($1, (select c.id from courts c where c.venue_id = $2 and not exists (select 1 from matches m where m.court_id = c.id and m.status <> 'finished') limit 1))`, [bm[5].id, v1.id])
await q(`select record_result($1, 2, 6)`, [bm[5].id])                  // F 승
await asUser(U.admin)
await fails(`select finalize_division('${d.id}')`, [], '끝나지 않은')
await asUser(U.staff)
bm = await br()
ok(bm[6].entry_a === A && bm[6].entry_b === F, '결승: A vs F')
if (!bm[6].court_id) await q(`select assign_court($1, (select c.id from courts c where c.venue_id = $2 and not exists (select 1 from matches m where m.court_id = c.id and m.status <> 'finished') limit 1))`, [bm[6].id, v1.id])
await q(`select record_result($1, 6, 4)`, [bm[6].id])
await asUser(U.admin)
const n = (await one(`select finalize_division($1) as n`, [d.id])).n
ok(n === 12, '포인트 12명 (우승2·준우승2·4강4·8강4)')
const pts = await q(`select placement, sum(points)::int s, count(*)::int c from points group by placement order by s desc`)
ok(JSON.stringify(pts) === JSON.stringify([{ placement: '우승', s: 800, c: 2 }, { placement: '4강', s: 720, c: 4 }, { placement: '준우승', s: 560, c: 2 }, { placement: '8강', s: 320, c: 4 }]), '포인트 정책대로 ' + JSON.stringify(pts))
await asUser(null)
const rk = await q(`select * from ranking($1, extract(year from now() + interval '20 days')::int)`, [kata.id])
ok(rk.length === 12 && rk[0].total === 400 && Number(rk[0].rank) === 1, '랭킹 계산')

console.log('\n8-1. 관리자 기타')
await asUser(U.admin)
const ig = await one(`select id from bank_transactions where depositor = '모르는사람'`)
await q(`select admin_ignore_transaction($1, true)`, [ig.id])
ok((await one(`select ignored from bank_transactions where id = $1`, [ig.id])).ignored === true, '모르는 입금 무시 처리')
await asUser(U.p1)
await fails(`select admin_ignore_transaction('${ig.id}', false)`, [], '권한이 없어요')

console.log('\n8-2. 배너')
await asUser(U.admin)
await q(`insert into banners (org_id, label, title) values ($1, 'KATA 공지', '상반기 일정')`, [kata.id])
await q(`insert into banners (org_id, title, active) values ($1, '숨김 배너', false)`, [kata.id])
await fails(`insert into banners (org_id, title) values (null, '전체 배너')`)
ok(true, '단체 관리자는 첫 화면(전체) 배너를 못 만듦')
await asUser(null)
ok((await q(`select title from banners`)).map(r => r.title).join() === '상반기 일정', '공개 배너만 보임')
await asUser(U.p1)
await fails(`insert into banners (org_id, title) values ('${kata.id}', '몰래')`)
ok(true, '회원은 배너를 못 만듦')

console.log('\n9. 이중 부전승')
await asUser(U.admin)
const d2 = await one(`insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date)
  values ($1, '국화부', 'OD', 8, 0, now() - interval '1 day', now() + interval '3 days', (now() + interval '21 days')::date) returning *`, [t.id])
await asUser(U.m1)
const free1 = await one(`select * from apply_entry($1, $2)`, [d2.id, U.p1])
await asUser(U.p1)
const f1 = await one(`select * from respond_invite($1)`, [free1.id])
ok(f1.status === 'confirmed', '참가비 0원이면 바로 확정')
await asUser(U.admin)
await q(`select save_bracket($1, $2::jsonb)`, [d2.id, JSON.stringify([f1.id, null, null, null])])
const fin = await one(`select * from matches where division_id = $1 and round = 2`, [d2.id])
ok(fin.is_bye && fin.winner_entry === f1.id, '상대가 끝까지 없으면 결승도 부전승')

console.log('\n10. 혼복·등급 제한')
const d3 = await one(`insert into divisions (tournament_id, name, event, capacity, fee, allowed_grades, entry_opens_at, entry_closes_at, play_date)
  values ($1, '혼복 오픈', 'XD', 8, 10000, array['오픈'], now() - interval '1 day', now() + interval '3 days', (now() + interval '21 days')::date) returning *`, [t.id])
await asUser(U.m1)
await fails(`select apply_entry('${d3.id}', '${U.p1}')`, [], '등급(미입력)')
await q(`insert into profile_grades values ($1, $2, '오픈')`, [U.m1, kata.id])
await asUser(U.p1)
await q(`insert into profile_grades values ($1, $2, '오픈')`, [U.p1, kata.id])
await q(`insert into profile_grades values ($1, $2, '오픈')`, [U.p2, kata.id]).then(() => { throw new Error('should fail') }, () => {})
ok(true, '남의 등급은 못 넣음')
await asUser(U.m1)
await fails(`select apply_entry('${d3.id}', '${U.staff}')`, [], '등급')
const xd = await one(`select * from apply_entry($1, $2)`, [d3.id, U.p1])
ok(xd.status === 'partner_pending', '혼복 남녀 신청')
// 파트너 바꾸기·관리자 취소
await asUser(U.m1)
await fails(`select change_partner('${xd.id}', '${U.staff}')`, [], '등급')
await q(`insert into profile_grades values ($1, $2, '오픈')`, [U.staff, kata.id]).catch(() => {})
await asUser(U.staff); await q(`insert into profile_grades values ($1, $2, '오픈')`, [U.staff, kata.id])
await asUser(U.m1)
await fails(`select change_partner('${xd.id}', '${U.staff}')`, [], '혼합 복식은 남녀')
const xd2 = await one(`select * from change_partner($1, $2)`, [xd.id, U.p1])
ok(xd2.partner_id === U.p1, '파트너 다시 지정')
await asUser(U.p1)
await fails(`select change_partner('${xd.id}', '${U.p3}')`, [], '신청한 분만')
await asUser(U.admin)
await q(`select admin_cancel_entry($1)`, [xd.id])
ok((await one(`select status from entries where id = $1`, [xd.id])).status === 'cancelled', '관리자가 입금 전 신청 취소')
await asUser(U.m1)
const sp = await q(`select * from search_players('선수', $1)`, [kata.id])
ok(sp.length === 16 && sp.find(x => x.id === U.p1).grade === '오픈', '파트너 검색에 등급 표시')

console.log(`\n모두 통과: ${passed}개`)

