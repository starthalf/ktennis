-- 0004: 기본 단체
-- 입금 계좌는 관리자 화면 → 단체 설정에서 넣습니다.
insert into public.organizations (code, name, grades, sort) values
  ('KATA', '한국아마추어테니스협회', array['신인','개나리','국화','오픈','베테랑','챌린저','마스터스'], 1),
  ('KATO', '한국테니스발전협의회', array['신인','개나리','국화','오픈','베테랑'], 2),
  ('KTA', '대한테니스협회', array['신인','개나리','국화','오픈','베테랑'], 3)
on conflict (code) do nothing;
