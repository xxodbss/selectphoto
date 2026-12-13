-- 모델이 고른 유사 컷 비교 기준(표정 / 구도): 취향 댓글이 없을 때 후보 순서를 정하는 데 쓴다 (완료 기준 4)
-- 앨범마다 하나 (1:1 촬영이라 한 사람만 고름). 한 번 답하면 다른 기기로 열어도 다시 묻지 않고, 작가도 볼 수 있다
alter table public.albums
  add column pick_basis text check (pick_basis in ('expression', 'composition'));
comment on column public.albums.pick_basis is
  '모델이 고른 유사 컷 비교 기준: expression(표정) / composition(구도), 아직 안 골랐으면 null';

-- 모델 화면(서버를 거쳐)이 공유 코드로 기준을 저장한다
-- 유사 컷 찾기를 켠 앨범에서 셀렉을 마치기 전에만
create function public.set_pick_basis(p_token text, p_basis text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_basis is null or p_basis not in ('expression', 'composition') then
    raise exception 'BAD_BASIS';
  end if;
  update public.albums
  set pick_basis = p_basis
  where share_token = p_token and similar_enabled and submitted_at is null;
  if not found then
    raise exception 'ALBUM_NOT_FOUND';
  end if;
end;
$$;

revoke execute on function public.set_pick_basis(text, text) from public;
grant execute on function public.set_pick_basis(text, text) to anon, authenticated;

-- 서버가 후보 순서를 정할 때 읽는다 (유사 컷 찾기를 켠 앨범만)
create function public.get_pick_basis(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pick_basis from public.albums
  where share_token = p_token and similar_enabled;
$$;

revoke execute on function public.get_pick_basis(text) from public;
grant execute on function public.get_pick_basis(text) to anon, authenticated;
