-- Yüksek detaylı tarama yeniden kurma kuyruğu.
--
-- Telefon, yüz+kafa taramasının karelerini depoya yükler (orders/<sipariş>/facescan-<ts>/hd-input/)
-- ve buraya bir iş bırakır. Bir Mac'te çalışan işçi (tools/scan-hd-worker, service role) işi alır,
-- modeli yüksek ayrıntıda yeniden kurar, sonucu aynı siparişe ek dosya olarak yükler ve kareleri siler.
--
-- Yalnız EKLER: mevcut tablo, politika ya da fonksiyon değişmez. Özellik bayrağı varsayılan KAPALI;
-- işçisi olmayan lab'larda hiçbir kare yüklenmez.

insert into public.platform_feature_flags (key, label, description, default_on, lab_toggleable)
values ('scan_hd', 'Yüksek detaylı tarama',
        'Yüz+kafa taramasının kareleri yüklenir ve bir Mac işçisinde yüksek ayrıntıda yeniden kurulur',
        false, false)
on conflict (key) do nothing;

create table if not exists public.scan_hd_jobs (
  id            uuid primary key default gen_random_uuid(),
  lab_id        uuid not null references public.labs(id) on delete cascade,
  work_order_id uuid not null references public.work_orders(id) on delete cascade,
  folder        text not null unique,
  -- uploading: kareler yükleniyor (iş yükleme BAŞLAMADAN açılır; yükleme yarıda kalırsa işçi
  -- bu satırdan klasörü bulup kareleri siler — sahipsiz hasta fotoğrafı kalmaz)
  status        text not null default 'uploading'
                check (status in ('uploading', 'queued', 'processing', 'done', 'failed')),
  shot_count    integer,
  input_bytes   bigint,
  detail        text,
  attempts      integer not null default 0,
  error         text,
  info          jsonb,
  worker        text,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);

create index if not exists scan_hd_jobs_status_idx on public.scan_hd_jobs (status, created_at);
create index if not exists scan_hd_jobs_order_idx  on public.scan_hd_jobs (work_order_id);

alter table public.scan_hd_jobs enable row level security;

-- Lab kendi işlerini GÖRÜR. Yazma yolu yok: ekleme enqueue_scan_hd_job ile, güncelleme işçiyle
-- (service role, RLS'i aşar).
drop policy if exists scan_hd_jobs_select_lab on public.scan_hd_jobs;
create policy scan_hd_jobs_select_lab on public.scan_hd_jobs
  for select to authenticated
  using (public.is_lab_user() and lab_id = public.get_my_lab_id());

revoke all on public.scan_hd_jobs from anon;
revoke insert, update, delete, truncate on public.scan_hd_jobs from authenticated;

-- Bu siparişin lab'ında yüksek detay açık mı? (kareleri yüklemeden önce sorulur)
create or replace function public.scan_hd_enabled(p_work_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when not public.can_access_work_order(p_work_order_id) then false
    else coalesce((select public.lab_feature_enabled(wo.lab_id, 'scan_hd')
                     from public.work_orders wo where wo.id = p_work_order_id), false)
  end;
$$;

-- Yükleme başlamadan işi açar (status = uploading). lab_id sipariş kaydından alınır (istemciden değil).
create or replace function public.enqueue_scan_hd_job(p_work_order_id uuid, p_folder text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_lab uuid;
  v_id  uuid;
begin
  if auth.uid() is null or not public.can_access_work_order(p_work_order_id) then
    raise exception 'SCAN_HD_FORBIDDEN';
  end if;
  select wo.lab_id into v_lab from public.work_orders wo where wo.id = p_work_order_id;
  if v_lab is null or not public.lab_feature_enabled(v_lab, 'scan_hd') then
    raise exception 'SCAN_HD_DISABLED';
  end if;
  if p_folder !~ ('^orders/' || p_work_order_id::text || '/facescan-[0-9]+$') then
    raise exception 'SCAN_HD_BAD_FOLDER';
  end if;
  insert into public.scan_hd_jobs (lab_id, work_order_id, folder, created_by)
  values (v_lab, p_work_order_id, p_folder, auth.uid())
  on conflict (folder) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

-- Kareler tamamen yüklendi → iş sıraya girer. Yalnız işi açan kişi, yalnız uploading durumundan.
create or replace function public.scan_hd_job_uploaded(p_job_id uuid, p_shot_count integer, p_input_bytes bigint)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.scan_hd_jobs
     set status = 'queued', shot_count = p_shot_count, input_bytes = p_input_bytes
   where id = p_job_id and created_by = auth.uid() and status = 'uploading';
  return found;
end;
$$;

revoke all on function public.scan_hd_enabled(uuid) from public, anon;
revoke all on function public.enqueue_scan_hd_job(uuid, text) from public, anon;
revoke all on function public.scan_hd_job_uploaded(uuid, integer, bigint) from public, anon;
grant execute on function public.scan_hd_enabled(uuid) to authenticated;
grant execute on function public.enqueue_scan_hd_job(uuid, text) to authenticated;
grant execute on function public.scan_hd_job_uploaded(uuid, integer, bigint) to authenticated;
