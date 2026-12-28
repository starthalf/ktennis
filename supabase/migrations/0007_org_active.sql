-- 0007: 단체 켜고 끄기. 꺼진 단체는 첫 화면에 '준비 중'으로만 보이고 들어갈 수 없다
alter table public.organizations add column if not exists active boolean not null default true;
update public.organizations set active = false where code in ('KATO', 'KTA');
