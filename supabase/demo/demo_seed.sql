-- ════════════════════════════════════════════════════════════════
-- 코트사이드 데모 데이터 (KATA)
--   · 오늘 진행 중:  2026 동운배  — 개나리부(본선 4강 진행 중) · 오픈부(예선 진행 중)
--   · 접수 중:       철원여명배   — 신청 몇 팀, 입금 대기 섞임
--   · 접수 예정:     신년배
--   · 끝난 대회:     가을 KATA 오픈 — 마감까지 해서 랭킹에 포인트가 들어감
--   · 배너: 첫 화면 2개, KATA 홈 2개
--
-- 내 계정도 넣으려면 아래 my_email에 내 로그인 이메일을 적으세요 (앱에서 프로필까지 만든 계정).
--   → 동운배 오픈부에 내 팀이 들어가 코트 호출이 걸려 있고, 철원여명배 입금 대기가 하나 생깁니다.
-- 다시 넣으려면 demo_reset.sql을 먼저 실행하세요. '오늘' 대회라서 날짜가 지나면 다시 넣어 주세요.
-- ════════════════════════════════════════════════════════════════

-- 누구로 실행하는지 바꾸는 도우미 (이 접속에서만 있다가 사라짐)
create or replace function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p::text, ''), true),
         set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, true);
$$;

-- 팀 신청 → 파트너 수락 (→ 확정까지)
create or replace function pg_temp.team(p_div uuid, p_cap uuid, p_par uuid, p_admin uuid, p_confirm boolean) returns uuid
language plpgsql as $$
declare e entries;
begin
  perform pg_temp.act(p_cap);  select * into e from public.apply_entry(p_div, p_par);
  perform pg_temp.act(p_par);  select * into e from public.respond_invite(e.id);
  if p_confirm and e.status = 'payment_pending' then
    perform pg_temp.act(p_admin); perform public.admin_confirm_entry(e.id);
  end if;
  return e.id;
end $$;

-- 빈 코트 하나
create or replace function pg_temp.free_court(p_venue uuid) returns uuid language sql as $$
  select c.id from courts c where c.venue_id = p_venue
     and not exists (select 1 from matches m where m.court_id = c.id and m.status <> 'finished')
   order by c.sort limit 1;
$$;

-- 경기 하나 끝내기: 시드(신청 순서)가 높은 팀이 이기게 해서 결과를 예측 가능하게
create or replace function pg_temp.play(p_match uuid, p_venue uuid, p_rank jsonb) returns void
language plpgsql as $$
declare m matches; c uuid; ra int; rb int; lose int;
begin
  select * into m from matches where id = p_match;
  if m.status = 'finished' or m.is_bye then return; end if;
  if m.court_id is null then
    c := pg_temp.free_court(p_venue);
    if c is null then raise exception '빈 코트가 없어요'; end if;
    perform public.assign_court(m.id, c);
  end if;
  ra := coalesce((p_rank ->> m.entry_a::text)::int, 99);
  rb := coalesce((p_rank ->> m.entry_b::text)::int, 99);
  lose := (abs(hashtext(m.id::text)) % 5);            -- 0~4게임
  if ra <= rb then perform public.record_result(m.id, 6, lose);
  else perform public.record_result(m.id, lose, 6); end if;
end $$;

do $$
declare
  my_email text := '';          -- ← 내 로그인 이메일 (비워 두면 데모 선수만)

  kata uuid; adm uuid; stf uuid; me uuid; me_gender text;
  w uuid[] := '{}'; m uuid[] := '{}';
  wn text[] := array['김지연','이수진','박하늘','최유리','정민지','강서연','조은비','윤다현','장미래','임소희','한예린','오세영',
                     '서지우','신나래','권보라','황지민','송하은','안채원','류가영','홍수아','문지혜','배은영','백소라','남궁연'];
  mn text[] := array['김민준','이도윤','박서준','최시우','정하준','강지호','조은우','윤준서','장현우','임도현','한건우','오우진',
                     '서지훈','신선우','권민재','황유준','송태윤','안재원','류승현','홍정우','문성민','배동현','백승우','남태호'];
  clubs text[] := array['파주목요','일산스매시','김포새벽','고양토요','마포러브','양천에이스','부천일요','강서발리'];
  u uuid; i int; k int;
  t1 uuid; t2 uuid; t3 uuid; t4 uuid; v1 uuid; v2 uuid; v3 uuid;
  d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; d6 uuid;
  e uuid[]; rank jsonb; g jsonb; slots jsonb; x record; today date := (now() at time zone 'Asia/Seoul')::date;
  my_entry uuid; my_match uuid; n int; mid uuid; tok text;
begin
  select id into kata from organizations where code = 'KATA';
  if exists (select 1 from tournaments where description like '[데모]%') then
    raise exception '데모 데이터가 이미 있어요. demo_reset.sql을 먼저 실행하세요';
  end if;
  if my_email <> '' then
    select p.id, p.gender into me, me_gender from auth.users au join profiles p on p.id = au.id where lower(au.email) = lower(my_email);
    if me is null then raise notice '% 계정의 프로필을 못 찾아서 데모 선수만 넣어요', my_email; end if;
  end if;

  -- ── 사람 ────────────────────────────────────────────
  for i in 1..50 loop
    u := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated',
            format('demo%s@demo.courtside.app', lpad(i::text, 2, '0')), '', now(),
            '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
    if i = 49 then insert into profiles (id, name, gender, club) values (u, '데모관리자', 'M', 'KATA'); adm := u;
    elsif i = 50 then insert into profiles (id, name, gender, club) values (u, '데모운영진', 'M', 'KATA'); stf := u;
    elsif i <= 24 then insert into profiles (id, name, gender, club, birth_year) values (u, wn[i], 'F', clubs[1 + (i - 1) % 8], 1965 + i); w := w || u;
    else insert into profiles (id, name, gender, club, birth_year) values (u, mn[i - 24], 'M', clubs[1 + (i - 25) % 8], 1960 + i - 24); m := m || u;
    end if;
  end loop;
  insert into org_admins (org_id, user_id) values (kata, adm) on conflict do nothing;
  insert into profile_grades (user_id, org_id, grade)
    select p, kata, case when j % 3 = 0 then '국화' else '개나리' end from unnest(w) with ordinality as a(p, j) on conflict do nothing;
  insert into profile_grades (user_id, org_id, grade)
    select p, kata, case when j % 2 = 0 then '오픈' else '신인' end from unnest(m) with ordinality as a(p, j) on conflict do nothing;
  update organizations set bank_name = coalesce(bank_name, '신한은행'), account_number = coalesce(account_number, '110-000-000000'),
         account_holder = coalesce(account_holder, 'KATA(데모)') where id = kata;

  perform pg_temp.act(adm);

  -- ── 배너 ────────────────────────────────────────────
  insert into banners (org_id, kind, label, title, body, sort, created_by) values
    (null, 'notice', '공지', '2027 시즌 대회 일정이 나왔어요', '단체를 눌러 들어가면 대회 일정에서 확인할 수 있어요.', 0, adm),
    (null, 'ad', '광고', '겨울 실내 코트 할인 — 평일 오전 30%', '데모 광고입니다.', 1, adm),
    (kata, 'notice', 'KATA 공지', '동운배 오늘 1시간 늦게 시작합니다', '우천으로 코트 정리 후 시작해요. 코트 호출 알림을 켜 두세요.', 0, adm),
    (kata, 'notice', 'KATA 공지', '2027 등급 심사 신청 안내', '1월 31일까지 MY에서 등급을 확인해 주세요.', 1, adm);

  -- ════ ① 끝난 대회: 가을 KATA 오픈 (3주 전) → 마감까지 → 랭킹 ════
  insert into tournaments (org_id, name, tier, description, published, created_by)
    values (kata, '가을 KATA 오픈', 'A', '[데모] 끝난 대회 (포인트 반영)', true, adm) returning id into t3;
  insert into venues (tournament_id, name, address) values (t3, '고양종합운동장 테니스장', '경기 고양시 일산서구') returning id into v3;
  insert into courts (venue_id, label, sort) select v3, s || '코트', s from generate_series(1, 6) s;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, group_venue_id, bracket_venue_id, sort)
    values (t3, '개나리부', 'WD', 8, 60000, now() - interval '1 day', now() + interval '1 day', today, v3, v3, 1) returning id into d5;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, group_venue_id, bracket_venue_id, sort)
    values (t3, '오픈부', 'OD', 8, 60000, now() - interval '1 day', now() + interval '1 day', today, v3, v3, 2) returning id into d6;
  for x in select * from (values (d5, w), (d6, m)) as v(div, ppl) loop
    e := '{}';
    for i in 0..7 loop e := e || pg_temp.team(x.div, x.ppl[1 + i * 2], x.ppl[2 + i * 2], adm, true); end loop;
    rank := (select jsonb_object_agg(id, r) from unnest(e) with ordinality as a(id, r));
    -- 8강 바로: 시드 순서 [1,8,4,5,2,7,3,6], 강한 팀이 이기되 4강 하나는 이변
    slots := jsonb_build_array(e[1], e[8], e[4], e[5], e[2], e[7], e[3], e[6]);
    perform public.save_bracket(x.div, slots);
    perform public.publish_bracket(x.div, true);
    rank := rank || jsonb_build_object(e[4]::text, 0);   -- 4번 시드가 돌풍
    for k in 1..3 loop
      for mid in select mt.id from matches mt where mt.division_id = x.div and mt.stage = 'bracket' and mt.round = k order by mt.slot loop
        perform pg_temp.play(mid, v3, rank);
      end loop;
    end loop;
    perform public.finalize_division(x.div);
  end loop;
  update divisions set play_date = today - 21, entry_opens_at = now() - interval '50 days', entry_closes_at = now() - interval '25 days',
         finalized = true where tournament_id = t3;
  update matches set started_at = now() - interval '21 days', finished_at = now() - interval '21 days' where tournament_id = t3;

  -- ════ ② 오늘 진행 중: 2026 동운배 ════
  insert into tournaments (org_id, name, tier, description, prize, published, created_by)
    values (kata, '2026 동운배', 'GA', '[데모] 오늘 진행 중인 대회', '우승 상품권 20만원 · 준우승 10만원', true, adm) returning id into t1;
  insert into venues (tournament_id, name, address) values (t1, '서남물재생센터 테니스장', '서울 강서구 양천로') returning id into v1;
  insert into courts (venue_id, label, sort) select v1, s || '코트', s from generate_series(1, 6) s;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, start_time, group_venue_id, bracket_venue_id, sort)
    values (t1, '개나리부', 'WD', 12, 70000, now() - interval '1 day', now() + interval '1 day', today, '08:00', v1, v1, 1) returning id into d1;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, start_time, group_venue_id, bracket_venue_id, sort)
    values (t1, '오픈부', 'OD', 12, 70000, now() - interval '1 day', now() + interval '1 day', today, '10:00', v1, v1, 2) returning id into d2;
  tok := public.staff_token(t1);                       -- 운영진 합류
  perform pg_temp.act(stf); perform public.join_staff(tok); perform pg_temp.act(adm);

  -- 개나리부: 12팀 → 4조 예선 끝 → 8강 끝 → 4강 하나는 경기 중, 하나는 호출
  e := '{}';
  for i in 0..11 loop e := e || pg_temp.team(d1, w[1 + i * 2], w[2 + i * 2], adm, true); end loop;
  rank := (select jsonb_object_agg(id, r) from unnest(e) with ordinality as a(id, r));
  g := jsonb_build_array(jsonb_build_array(e[1], e[8], e[9]), jsonb_build_array(e[2], e[7], e[10]),
                         jsonb_build_array(e[3], e[6], e[11]), jsonb_build_array(e[4], e[5], e[12]));
  perform public.save_groups(d1, g);
  perform public.publish_groups(d1, true);
  for x in select id from matches where division_id = d1 and stage = 'group' order by match_no loop
    perform pg_temp.play(x.id, v1, rank);
  end loop;
  -- 조 1위 e1~e4, 2위 e8,e7,e6,e5 → 같은 조 1·2위는 반대쪽
  perform public.save_bracket(d1, jsonb_build_array(e[1], e[7], e[4], e[6], e[2], e[8], e[3], e[5]));
  perform public.publish_bracket(d1, true);
  for x in select id from matches where division_id = d1 and stage = 'bracket' and round = 1 order by slot loop
    perform pg_temp.play(x.id, v1, rank);
  end loop;
  for x in select id, court_id, row_number() over (order by slot) rn from matches where division_id = d1 and stage = 'bracket' and round = 2 loop
    if x.court_id is null then perform public.assign_court(x.id, pg_temp.free_court(v1)); end if;
    if x.rn = 1 then perform public.start_match(x.id); else perform public.call_match(x.id); end if;
  end loop;
  update matches set started_at = now() - interval '25 minutes' where division_id = d1 and status = 'playing';

  -- 오픈부: 12팀(내 팀 포함) → 4조 예선 진행 중
  e := '{}';
  if me is not null then
    e := e || pg_temp.team(d2, me, m[24], adm, true);
    my_entry := e[1];
    for i in 0..10 loop e := e || pg_temp.team(d2, m[1 + i * 2], m[2 + i * 2], adm, true); end loop;
  else
    for i in 0..11 loop e := e || pg_temp.team(d2, m[1 + i * 2], m[2 + i * 2], adm, true); end loop;
  end if;
  rank := (select jsonb_object_agg(id, r) from unnest(e) with ordinality as a(id, r));
  g := jsonb_build_array(jsonb_build_array(e[1], e[8], e[9]), jsonb_build_array(e[2], e[7], e[10]),
                         jsonb_build_array(e[3], e[6], e[11]), jsonb_build_array(e[4], e[5], e[12]));
  perform public.save_groups(d2, g);
  perform public.publish_groups(d2, true);
  -- 앞 경기 6개 끝 (내 팀 경기는 첫 경기만)
  n := 0;
  for x in select id, entry_a, entry_b from matches where division_id = d2 and stage = 'group' order by match_no loop
    exit when n >= 6;
    if my_entry is not null and my_entry in (x.entry_a, x.entry_b)
       and exists (select 1 from matches where division_id = d2 and status = 'finished' and my_entry in (entry_a, entry_b)) then
      continue;
    end if;
    perform pg_temp.play(x.id, v1, rank);
    n := n + 1;
  end loop;
  -- 내 다음 경기는 코트 호출
  if my_entry is not null then
    select id into my_match from matches where division_id = d2 and status = 'waiting' and my_entry in (entry_a, entry_b) order by match_no limit 1;
    if my_match is not null then
      begin
        if (select court_id from matches where id = my_match) is null then
          update matches set court_id = null where court_id = (select court_id from matches where status = 'waiting' and court_id is not null and division_id = d2 and id <> my_match limit 1)
            and status = 'waiting' and id <> my_match and division_id = d2;
          perform public.assign_court(my_match, pg_temp.free_court(v1));
        end if;
        perform public.call_match(my_match);
      exception when others then raise notice '내 경기 호출은 건너뜀: %', sqlerrm;
      end;
    end if;
  end if;
  -- 빈 코트에 다음 경기들 올리기 (선수가 겹치지 않는 것만)
  for x in select id from matches where division_id = d2 and status = 'waiting' and court_id is null and id is distinct from my_match order by match_no loop
    exit when (select count(*) from matches where tournament_id = t1 and court_id is not null and status <> 'finished') >= 6;
    begin
      if not public.players_busy(x.id) and pg_temp.free_court(v1) is not null then perform public.assign_court(x.id, pg_temp.free_court(v1)); end if;
    exception when others then null;
    end;
  end loop;
  -- 코트에 올라간 나머지: 하나는 경기 중, 하나는 호출, 나머지는 대기
  n := 0;
  for x in select id from matches where tournament_id = t1 and status = 'waiting' and court_id is not null and id is distinct from my_match order by match_no loop
    begin
      if n = 0 or n = 2 then perform public.start_match(x.id); elsif n = 1 then perform public.call_match(x.id); end if;
    exception when others then null;
    end;
    n := n + 1;
  end loop;
  update matches set started_at = now() - interval '12 minutes' where tournament_id = t1 and status = 'playing' and started_at > now() - interval '1 minute';
  update matches set called_at = now() - interval '1 minute' where tournament_id = t1 and status = 'called';
  update divisions set entry_opens_at = now() - interval '30 days', entry_closes_at = now() - interval '3 days' where tournament_id = t1;
  perform public.send_notice(t1, null, '1시간 늦게 시작합니다', '비로 코트를 정리하고 있어요. 9시부터 순서대로 호출할게요.');

  -- ════ ③ 접수 중: 철원여명배 (12일 뒤) ════
  insert into tournaments (org_id, name, tier, description, prize, published, created_by)
    values (kata, '철원여명배', 'A', '[데모] 접수 중인 대회', '우승 15만원', true, adm) returning id into t2;
  insert into venues (tournament_id, name, address) values (t2, '철원군민테니스장', '강원 철원군 갈말읍') returning id into v2;
  insert into courts (venue_id, label, sort) select v2, s || '코트', s from generate_series(1, 8) s;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, start_time, group_venue_id, bracket_venue_id, sort)
    values (t2, '개나리부', 'WD', 16, 70000, now() - interval '5 days', now() + interval '3 days', today + 12, '08:30', v2, v2, 1) returning id into d3;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, start_time, group_venue_id, bracket_venue_id, sort)
    values (t2, '오픈부', 'OD', 16, 70000, now() - interval '5 days', now() + interval '1 day', today + 12, '10:00', v2, v2, 2) returning id into d4;
  for i in 0..8 loop perform pg_temp.team(d3, w[1 + i * 2], w[2 + i * 2], adm, i < 6); end loop;
  for i in 0..3 loop perform pg_temp.team(d4, m[3 + i * 2], m[4 + i * 2], adm, i < 2); end loop;
  if me is not null then
    perform pg_temp.team(d4, me, m[23], adm, false);
    update entries set deadline = now() + interval '11 hours' where division_id = d4 and captain_id = me;
  end if;

  -- ════ ④ 접수 예정: 신년배 ════
  insert into tournaments (org_id, name, tier, description, published, created_by)
    values (kata, '2027 신년배', 'B', '[데모] 곧 접수 시작', true, adm) returning id into t4;
  insert into venues (tournament_id, name) values (t4, '목동테니스장') returning id into v2;
  insert into divisions (tournament_id, name, event, capacity, fee, entry_opens_at, entry_closes_at, play_date, group_venue_id, sort)
    values (t4, '국화부', 'WD', 24, 60000, now() + interval '2 days', now() + interval '12 days', today + 26, v2, 1);

  -- 데모 선수들한테 간 알림은 지움 (내 알림은 남김)
  perform pg_temp.act(null);
  delete from notifications where user_id in (select id from auth.users where email like '%@demo.courtside.app');
  raise notice '데모 데이터를 넣었어요';
end $$;

select pg_temp.act(null);
