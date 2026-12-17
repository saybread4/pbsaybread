-- PB SAY BREAD: daftar pengguna yang sedang online (Setting > Sedang Online)
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang. Tidak menyentuh tabel lain.

create table if not exists public.user_presence (
  uid       uuid primary key,
  nama      text,
  peran     text,
  cabang    text,
  page      text,
  last_seen timestamptz not null default now()
);
alter table public.user_presence enable row level security;   -- tanpa policy: tabel hanya bisa diakses lewat dua fungsi di bawah

create or replace function public.presence_ping(p_nama text, p_peran text, p_cabang text, p_page text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.user_presence (uid, nama, peran, cabang, page, last_seen)
  values (auth.uid(), left(coalesce(p_nama,''),60), left(coalesce(p_peran,''),20), left(coalesce(p_cabang,''),120), left(coalesce(p_page,''),30), now())
  on conflict (uid) do update
    set nama = excluded.nama, peran = excluded.peran, cabang = excluded.cabang, page = excluded.page, last_seen = now();
  delete from public.user_presence where last_seen < now() - interval '2 days';   -- bersih-bersih ringan
end $$;

create or replace function public.presence_list()
returns table (nama text, peran text, cabang text, page text, last_seen timestamptz)
language sql security definer set search_path = public stable as $$
  select nama, peran, cabang, page, last_seen
  from public.user_presence
  where public.is_admin() and last_seen > now() - interval '3 minutes'
  order by last_seen desc;
$$;

revoke all on function public.presence_ping(text,text,text,text) from public, anon;
revoke all on function public.presence_list() from public, anon;
grant execute on function public.presence_ping(text,text,text,text) to authenticated;
grant execute on function public.presence_list() to authenticated;
