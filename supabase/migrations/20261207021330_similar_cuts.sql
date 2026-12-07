-- 유사 컷 에이전트 (Project 2)

-- 작가가 앨범마다 켠다 (기본 꺼짐). 켠 앨범만 480px 썸네일을 외부 AI(OpenRouter Decider)에 보낸다
alter table public.albums
  add column similar_enabled boolean not null default false;

-- 에이전트가 찾은 결과: 5점을 준 사진(기준) 한 장에 한 줄
-- 같은 사진에 5점을 다시 줘도 AI를 다시 부르지 않고, 작가 화면에서 무엇을 찾았는지 볼 수 있게 저장한다
create table public.similar_results (
  photo_id uuid primary key references public.photos (id) on delete cascade,
  -- AI에 함께 보낸 앞뒤 사진 (2분 안, 앞뒤 3장씩). 앞뒤 사진이 바뀌면(업로드·삭제) 다시 묻는다
  checked_ids uuid[] not null,
  -- 같은 장면으로 판정된 후보, 보여줄 순서대로: [{"id": "...", "score": 0.92, "place": 1.0, "pose": 0.92}]
  candidates jsonb not null default '[]'::jsonb,
  model text not null,
  created_at timestamptz not null default now()
);

-- 작가는 자기 앨범 결과를 읽기만 한다 (쓰기는 아래 save_similar 함수로만)
alter table public.similar_results enable row level security;

create policy "작가는 자기 앨범의 유사 컷 결과만 읽기" on public.similar_results
  for select to authenticated
  using (exists (
    select 1 from public.photos p
    join public.albums a on a.id = p.album_id
    where p.id = photo_id and a.owner_id = (select auth.uid())
  ));

-- 결과 저장: 서버(/api/similar)가 AI 판단을 받은 뒤 부른다. 유사 컷 찾기를 켠 앨범의 사진에만
create function public.save_similar(
  p_token text,
  p_photo_id uuid,
  p_checked_ids uuid[],
  p_candidates jsonb,
  p_model text
)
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
  if not exists (select 1 from public.photos where id = p_photo_id and album_id = v_album_id) then
    raise exception 'PHOTO_NOT_FOUND';
  end if;
  -- 앞뒤 3장씩이라 최대 6장
  if jsonb_typeof(p_candidates) <> 'array'
     or jsonb_array_length(p_candidates) > 6
     or coalesce(array_length(p_checked_ids, 1), 0) > 6 then
    raise exception 'BAD_RESULT';
  end if;

  insert into public.similar_results (photo_id, checked_ids, candidates, model)
  values (p_photo_id, p_checked_ids, p_candidates, left(p_model, 100))
  on conflict (photo_id) do update
  set checked_ids = excluded.checked_ids,
      candidates = excluded.candidates,
      model = excluded.model,
      created_at = now();
end;
$$;

revoke execute on function public.save_similar(text, uuid, uuid[], jsonb, text) from public;
grant execute on function public.save_similar(text, uuid, uuid[], jsonb, text) to anon, authenticated;

-- 모델 화면·서버: 유사 컷 찾기 켜짐 여부, 사진마다 촬영 시간(2분 규칙)과 저장된 결과를 더 넘긴다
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
    'similar_enabled', a.similar_enabled,
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'filename', p.filename,
        'storage_path', p.storage_path,
        'thumb_path', p.thumb_path,
        'rating', p.rating,
        'rated_at', p.rated_at,
        'taken_at', p.taken_at,
        'comments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'x', c.x, 'y', c.y, 'body', c.body
          ) order by c.created_at)
          from public.comments c
          where c.photo_id = p.id
        ), '[]'::jsonb),
        'similar', (
          select jsonb_build_object('checked_ids', to_jsonb(s.checked_ids), 'candidates', s.candidates)
          from public.similar_results s
          where s.photo_id = p.id
        )
      ) order by p.sort_order)
      from public.photos p
      where p.album_id = a.id
    ), '[]'::jsonb)
  )
  from public.albums a
  where a.share_token = p_token;
$$;
