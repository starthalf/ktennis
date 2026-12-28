// 데모 시드 검사: 빈 DB → setup → (내 계정) → demo_seed → 확인 → demo_reset → 다시 seed
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'
const db = new PGlite({ extensions: { pgcrypto } })
await db.exec(`create schema auth;
  create table auth.users (instance_id uuid, id uuid primary key, aud text, role text, email text, encrypted_password text, email_confirmed_at timestamptz,
    raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz,
    confirmation_token text, recovery_token text, email_change_token_new text, email_change text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin; create publication supabase_realtime;`)
for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
const q = async s => (await db.query(s)).rows
await db.exec(`insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'Me@Test.com');
  insert into profiles (id, name, gender) values ('11111111-1111-1111-1111-111111111111', '스티브', 'M');`)
const seed = readFileSync('supabase/demo/demo_seed.sql', 'utf8').replace("my_email text := '';", "my_email text := 'me@test.com';")
await db.exec(seed)
const show = async () => {
  console.log(await q(`select t.name, d.name dname, d.play_date, d.groups_published gp, d.bracket_published bp, d.finalized,
     (select count(*) from entries e where e.division_id = d.id and status='confirmed')::int conf,
     (select count(*) from entries e where e.division_id = d.id and status='payment_pending')::int pend,
     (select string_agg(status::text || ':' || c, ' ' order by status) from (select status, count(*) c from matches where division_id = d.id group by status) z) ms
     from divisions d join tournaments t on t.id = d.tournament_id order by t.created_at, d.sort`))
}
await show()
console.log('orgs', await q(`select code, active from organizations order by sort`))
console.log('points', await q(`select count(*)::int n, count(distinct user_id)::int users from points`))
console.log('me', await q(`select m.status, m.stage, m.match_no, c.label from matches m join entries e on e.id in (m.entry_a, m.entry_b) left join courts c on c.id = m.court_id
  where '11111111-1111-1111-1111-111111111111' in (e.captain_id, e.partner_id) order by m.match_no`))
console.log('my entries', await q(`select status, deadline > now() ok from entries where captain_id = '11111111-1111-1111-1111-111111111111'`))
console.log('banners', (await q(`select count(*)::int n from banners`))[0], 'notis', await q(`select user_id is not null u, count(*)::int from notifications group by 1`))
await db.exec(readFileSync('supabase/demo/demo_reset.sql', 'utf8'))
console.log('after reset', await q(`select (select count(*) from tournaments)::int t, (select count(*) from profiles)::int p, (select count(*) from auth.users)::int u, (select count(*) from points)::int pts`))
await db.exec(readFileSync('supabase/demo/demo_seed.sql', 'utf8'))
console.log('reseed without me ok', await q(`select count(*)::int t from tournaments`))
for (const r of await q(`select d.name, m.stage, m.round, m.match_no, m.status, c.label from matches m join divisions d on d.id=m.division_id left join courts c on c.id=m.court_id join tournaments t on t.id=m.tournament_id where t.name='2026 동운배' and m.status<>'finished' order by d.sort, m.match_no`)) console.log(Object.values(r).join(' '))
