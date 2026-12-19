-- Rekap Cabang untuk SEMUA pengguna:
--   1) get_status_bas(): status PB semua BAS di cabang pengguna (administrator: semua cabang), termasuk untuk akun BAS.
--   2) get_zona_cab():   total PB per zona kirim untuk SEMUA cabang (untuk chart PB per Zona).
-- Hanya membaca cache data_core_c(true) yang sudah ada; get_data / Input PB TIDAK diubah.
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang.

create or replace function public.get_status_bas() returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare g jsonb; cu text[]; adm boolean;
begin
  cu := public.my_cabs();
  if coalesce(array_length(cu, 1), 0) = 0 then raise exception 'SESSION berakhir, silakan login kembali.'; end if;
  adm := 'ALL' = any(cu);
  g := public.data_core_c(true);
  return coalesce((
    select jsonb_agg(jsonb_build_object('bas', bas, 'cab', cab, 'nt', nt, 'rk', rk, 'fn', fn, 'ok', ok) order by cab, bas)
    from (
      select cab, bas, count(distinct tki) nt, sum(rk) rk, sum(fn) fn, bool_or(flag) ok
      from (
        select coalesce(g->'d'->'cab'->>((t.r->>14)::int), '') cab,
               coalesce(g->'d'->'bas'->>((t.r->>0)::int), '') bas,
               (t.r->>1)::int tki,
               coalesce((t.r->>8)::numeric, 0) rk,
               coalesce((t.r->>9)::numeric, 0) fn,
               coalesce(t.r->>17, '0') in ('1', 'true') flag,
               coalesce(g->'d'->'jd'->>((t.r->>4)::int), '') jd,
               coalesce(nullif(t.r->>11, ''), '0') mid
        from jsonb_array_elements(g->'rows') as t(r)
      ) x
      where cab <> '' and bas <> '' and (adm or upper(cab) = any(cu))
        and (jd <> '' or fn > 0 or mid not in ('0', 'false'))
      group by cab, bas
    ) y), '[]'::jsonb);
end $fn$;

create or replace function public.get_zona_cab() returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare g jsonb;
begin
  if coalesce(array_length(public.my_cabs(), 1), 0) = 0 then raise exception 'SESSION berakhir, silakan login kembali.'; end if;
  g := public.data_core_c(true);
  return coalesce((
    select jsonb_agg(jsonb_build_object('cab', cab, 'jd', jd, 'zn', zn, 'pb', pb, 'tk', tk) order by cab, jd, zn)
    from (
      select cab, jd, zn, sum(fn) pb, count(distinct tki) tk
      from (
        select coalesce(g->'d'->'cab'->>((t.r->>14)::int), '') cab,
               coalesce(g->'d'->'jd'->>((t.r->>4)::int), '') jd,
               coalesce(g->'d'->'zn'->>((t.r->>3)::int), '-') zn,
               (t.r->>1)::int tki,
               coalesce((t.r->>9)::numeric, 0) fn
        from jsonb_array_elements(g->'rows') as t(r)
      ) x
      where cab <> '' and jd <> '' and fn > 0
      group by cab, jd, zn
    ) y), '[]'::jsonb);
end $fn$;

revoke all on function public.get_status_bas() from public, anon;
revoke all on function public.get_zona_cab() from public, anon;
grant execute on function public.get_status_bas() to authenticated;
grant execute on function public.get_zona_cab() to authenticated;
