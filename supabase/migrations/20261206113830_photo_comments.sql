-- 사진 위치 댓글 (Project 2): 모델이 사진의 한 지점을 눌러 남기는 댓글
-- 위치는 사진 안의 비율(0~1)이라 화면 크기·확대와 상관없이 같은 곳을 가리킨다
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos (id) on delete cascade,
  x real not null check (x between 0 and 1),
  y real not null check (y between 0 and 1),
  body text not null check (char_length(body) between 1 and 500),
  -- 취향 / 보정 요청 / 그 외: 에이전트 단계에서 AI가 채운다
  kind text check (kind in ('taste', 'retouch', 'other')),
  created_at timestamptz not null default now()
);

create index comments_photo_idx on public.comments (photo_id, created_at);

-- 작가는 자기 앨범 사진의 댓글을 읽기만 한다 (지우기는 사진·앨범을 지울 때 함께 지워짐)
alter table public.comments enable row level security;

create policy "작가는 자기 앨범의 댓글만 읽기" on public.comments
  for select to authenticated
  using (exists (
    select 1 from public.photos p
    join public.albums a on a.id = p.album_id
    where p.id = photo_id and a.owner_id = (select auth.uid())
  ));

-- 모델 화면: 사진마다 댓글도 함께 넘긴다 (종류는 넘기지 않음)
create or replace function public.get_album(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', a.title,
    'five_star_limit', a.five_star_limit,
    'submitted_at', a.submitted_at,
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'filename', p.filename,
        'storage_path', p.storage_path,
        'thumb_path', p.thumb_path,
        'rating', p.rating,
        'rated_at', p.rated_at,
        'comments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'x', c.x, 'y', c.y, 'body', c.body
          ) order by c.created_at)
          from public.comments c
          where c.photo_id = p.id
        ), '[]'::jsonb)
      ) order by p.sort_order)
      from public.photos p
      where p.album_id = a.id
    ), '[]'::jsonb)
  )
  from public.albums a
  where a.share_token = p_token;
$$;

-- 댓글 남기기: 공유 코드가 맞는 앨범의 사진에만, 셀렉을 마치기 전까지
create function public.add_comment(p_token text, p_photo_id uuid, p_x real, p_y real, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_album public.albums%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_comment public.comments%rowtype;
begin
  select * into v_album from public.albums where share_token = p_token;
  if not found then
    raise exception 'ALBUM_NOT_FOUND';
  end if;
  if v_album.submitted_at is not null then
    raise exception 'ALREADY_SUBMITTED';
  end if;
  if not exists (select 1 from public.photos where id = p_photo_id and album_id = v_album.id) then
    raise exception 'PHOTO_NOT_FOUND';
  end if;
  if char_length(v_body) = 0 then
    raise exception 'EMPTY_COMMENT';
  end if;
  -- 장난 방지: 사진 한 장에 20개까지
  if (select count(*) from public.comments where photo_id = p_photo_id) >= 20 then
    raise exception 'TOO_MANY_COMMENTS';
  end if;

  insert into public.comments (photo_id, x, y, body)
  values (p_photo_id, p_x, p_y, left(v_body, 500))
  returning * into v_comment;

  return jsonb_build_object(
    'id', v_comment.id, 'x', v_comment.x, 'y', v_comment.y, 'body', v_comment.body
  );
end;
$$;

-- 댓글 지우기: 같은 앨범의 댓글만, 셀렉을 마치기 전까지
create function public.delete_comment(p_token text, p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_album public.albums%rowtype;
begin
  select * into v_album from public.albums where share_token = p_token;
  if not found then
    raise exception 'ALBUM_NOT_FOUND';
  end if;
  if v_album.submitted_at is not null then
    raise exception 'ALREADY_SUBMITTED';
  end if;

  delete from public.comments c
  using public.photos p
  where c.id = p_comment_id and p.id = c.photo_id and p.album_id = v_album.id;
end;
$$;

revoke execute on function public.add_comment(text, uuid, real, real, text) from public;
revoke execute on function public.delete_comment(text, uuid) from public;
grant execute on function public.add_comment(text, uuid, real, real, text) to anon, authenticated;
grant execute on function public.delete_comment(text, uuid) to anon, authenticated;
