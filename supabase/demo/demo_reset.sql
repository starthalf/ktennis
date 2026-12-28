-- 데모 데이터 지우기 (demo_seed.sql로 넣은 것만)
do $$
declare demo uuid[] := array(select id from auth.users where email like '%@demo.courtside.app');
begin
  delete from points where division_id in (select d.id from divisions d join tournaments t on t.id = d.tournament_id where t.description like '[데모]%');
  delete from bank_transactions where uploaded_by = any(demo);
  delete from tournaments where description like '[데모]%';
  delete from banners where created_by = any(demo);
  delete from notifications where user_id = any(demo);
  delete from entries where captain_id = any(demo) or partner_id = any(demo);
  delete from match_logs where user_id = any(demo);
  delete from notices where created_by = any(demo);
  delete from refunds where done_by = any(demo);
  update matches set updated_by = null where updated_by = any(demo);
  delete from auth.users where id = any(demo);
  raise notice '데모 데이터를 지웠어요';
end $$;
