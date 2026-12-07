-- 에이전트가 후보 순서를 정할 때 읽는 댓글: 취향 댓글과 아직 종류를 모르는 댓글만 (최근 것 먼저)
-- 보정 요청·그 외 댓글은 여기서 빠지므로 추천 순서를 바꿀 수 없다 (완료 기준 5)
-- 유사 컷 찾기를 켠 앨범만 (댓글 글이 외부 AI로 가므로)
create function public.get_agent_comments(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'body', c.body, 'kind', c.kind
  ) order by c.created_at desc), '[]'::jsonb)
  from public.albums a
  join public.photos p on p.album_id = a.id
  join public.comments c on c.photo_id = p.id
  where a.share_token = p_token
    and a.similar_enabled
    and (c.kind is null or c.kind = 'taste');
$$;

revoke execute on function public.get_agent_comments(text) from public;
grant execute on function public.get_agent_comments(text) to anon, authenticated;
