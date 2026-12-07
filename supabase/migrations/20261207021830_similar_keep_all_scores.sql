-- 유사 컷 결과에 0.7 미만 사진의 점수도 남긴다
-- 같은 장면인데 빠진 사진(FUJI0437)이 몇 점이었는지 알 수 없어서. 문턱값은 꺼낼 때 적용하므로 바꿔도 AI를 다시 부르지 않는다
alter table public.similar_results rename column candidates to results;
comment on column public.similar_results.results is
  '확인한 앞뒤 사진 전부: [{"id": "...", "score": 0.92, "place": 1.0, "pose": 0.92}] (score = place × pose)';

-- 매개변수 이름이 바뀌어서 지우고 다시 만든다
drop function public.save_similar(text, uuid, uuid[], jsonb, text);

create function public.save_similar(
  p_token text,
  p_photo_id uuid,
  p_checked_ids uuid[],
  p_results jsonb,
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
  if jsonb_typeof(p_results) <> 'array'
     or jsonb_array_length(p_results) > 6
     or coalesce(array_length(p_checked_ids, 1), 0) > 6 then
    raise exception 'BAD_RESULT';
  end if;

  insert into public.similar_results (photo_id, checked_ids, results, model)
  values (p_photo_id, p_checked_ids, p_results, left(p_model, 100))
  on conflict (photo_id) do update
  set checked_ids = excluded.checked_ids,
      results = excluded.results,
      model = excluded.model,
      created_at = now();
end;
$$;

revoke execute on function public.save_similar(text, uuid, uuid[], jsonb, text) from public;
grant execute on function public.save_similar(text, uuid, uuid[], jsonb, text) to anon, authenticated;

-- get_album: 'similar'에 results를 넘긴다 (나머지는 20261207021330과 같음)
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
          select jsonb_build_object('checked_ids', to_jsonb(s.checked_ids), 'results', s.results)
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

-- 0.7 이상만 남겼던 오늘 시험 결과 2건은 지운다 (다음에 5점을 주면 점수를 모두 남기며 다시 묻는다)
delete from public.similar_results;
