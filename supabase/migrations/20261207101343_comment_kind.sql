-- 댓글 종류(취향 / 보정 요청 / 그 외)를 서버가 AI에 물은 뒤 저장한다
-- 댓글 글도 외부 AI로 가므로 유사 컷 찾기를 켠 앨범(모델 동의)만
-- 공유 코드를 가진 사람만 부를 수 있고, 자기 앨범의 댓글만 바꿀 수 있다
-- 셀렉을 마친 뒤에도 저장한다 (마치기 직전에 남긴 댓글의 답이 늦게 올 수 있어서)
create function public.set_comment_kind(p_token text, p_comment_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_album_id uuid;
begin
  select id into v_album_id from public.albums
  where share_token = p_token and similar_enabled;
  if not found then
    raise exception 'ALBUM_NOT_FOUND';
  end if;
  if p_kind is null or p_kind not in ('taste', 'retouch', 'other') then
    raise exception 'BAD_KIND';
  end if;

  update public.comments c
  set kind = p_kind
  from public.photos p
  where c.id = p_comment_id and p.id = c.photo_id and p.album_id = v_album_id;
end;
$$;

revoke execute on function public.set_comment_kind(text, uuid, text) from public;
grant execute on function public.set_comment_kind(text, uuid, text) to anon, authenticated;
