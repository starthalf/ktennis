-- 0005: 포스터 저장소 + 예약 작업
-- Supabase에서만 동작하는 부분이라, 없으면 건너뜁니다.

-- 포스터 이미지 (공개 읽기, 단체 관리자만 올리기)
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('posters', 'posters', true) on conflict (id) do nothing;
    execute $p$create policy "posters read" on storage.objects for select using (bucket_id = 'posters')$p$;
    execute $p$create policy "posters write" on storage.objects for insert to authenticated
      with check (bucket_id = 'posters' and exists (select 1 from public.tournaments t
        where t.id::text = (storage.foldername(name))[1] and public.is_org_admin(t.org_id)))$p$;
    execute $p$create policy "posters update" on storage.objects for update to authenticated
      using (bucket_id = 'posters' and exists (select 1 from public.tournaments t
        where t.id::text = (storage.foldername(name))[1] and public.is_org_admin(t.org_id)))$p$;
  end if;
end $$;

-- 입금 기한 정리: 10분마다 (pg_cron 확장이 켜져 있을 때)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('courtside-expire', '*/10 * * * *', 'select public.expire_entries()');
  end if;
end $$;
