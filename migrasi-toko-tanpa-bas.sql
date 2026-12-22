-- TOKO BARU (belum punya BAS):
--  * Tidak tampil di Input PB login BAS.
--  * BAS bisa input semua toko baru cabangnya lewat PB Manual, sambil dengan BAS terisi otomatis (BAS-nya sendiri).
--  * Saat PB Manual disimpan, toko didaftarkan ke BAS tersebut, lalu muncul di BAS tersebut.
-- Administrator tetap melihat semua. Aman diulang.

-- 1. Input PB: buang pengecualian "toko tanpa BAS"
do $do$
declare d text; pola text :=
  $re$\s+or not exists \(select 1 from bas bx where upper\(btrim\(bx\.kode\)\) = upper\(btrim\([tp]\.kode\)\) and nullif\(btrim\(bx\.bas\), ''\) is not null\)$re$;
  n int;
begin
  select pg_get_functiondef('public.get_data_core(boolean)'::regprocedure) into d;
  select count(*) into n from regexp_matches(d, pola, 'g');
  if n = 0 then return; end if;
  if n <> 2 then raise exception 'get_data_core: pola ditemukan % kali, seharusnya 2', n; end if;
  execute regexp_replace(d, pola, '', 'g');
end $do$;

-- 2. Hak tulis: toko di area BAS sendiri, atau toko baru di cabang sendiri
create or replace function public.can_bas_kode(k text) returns boolean
language sql stable security definer set search_path to 'public' as $fn$
  select public.my_bas() is null
      or exists (select 1 from public.bas b
                 where upper(btrim(b.kode)) = upper(btrim(k)) and upper(btrim(b.bas)) = any(public.my_bas()))
      or (not exists (select 1 from public.bas x
                      where upper(btrim(x.kode)) = upper(btrim(k)) and nullif(btrim(x.bas), '') is not null)
          and (exists (select 1 from public.toko_per_item t
                       where upper(btrim(t.kode)) = upper(btrim(k)) and upper(btrim(t.cab)) = any(public.my_cabs()))
               or not exists (select 1 from public.toko_per_item t2 where upper(btrim(t2.kode)) = upper(btrim(k)))))
$fn$;

-- 3. Daftar PB Manual: toko yang belum terdaftar hanya tampil di BAS yang tertulis di barisnya
do $do$
declare d text;
  lama text := '(my_bas() is null or can_bas_kode(p.kode))';
  baru text := '(my_bas() is null or (can_bas_kode(p.kode) and (upper(btrim(p.bas)) = any(my_bas()) or exists (select 1 from bas r where upper(btrim(r.kode)) = upper(btrim(p.kode)) and upper(btrim(r.bas)) = any(my_bas())))))';
begin
  select pg_get_functiondef('public.get_manual()'::regprocedure) into d;
  if position(baru in d) > 0 then return; end if;
  if position(lama in d) = 0 then raise exception 'get_manual: pola tidak ditemukan'; end if;
  execute replace(d, lama, baru);
end $do$;

-- 4. PB Manual disimpan -> toko baru didaftarkan ke BAS tersebut
create or replace function public.trg_daftar_bas_manual() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare v_kode text := upper(btrim(new.kode)); v_bas text := upper(btrim(coalesce(new.bas, ''))); v_toko text; v_cab text;
begin
  if exists (select 1 from bas where upper(btrim(kode)) = v_kode and nullif(btrim(bas), '') is not null) then return null; end if;
  select btrim(toko), upper(btrim(cab)) into v_toko, v_cab from toko_per_item where upper(btrim(kode)) = v_kode order by id limit 1;
  if not found then return null; end if;
  if my_bas() is not null and v_bas <> all(my_bas()) then raise exception 'BAS % bukan area Anda.', v_bas; end if;
  if not exists (select 1 from bas b join toko_per_item t on upper(btrim(t.kode)) = upper(btrim(b.kode))
                 where upper(btrim(b.bas)) = v_bas and v_bas <> '' and upper(btrim(t.cab)) = v_cab) then
    if my_bas() is not null then raise exception 'Toko % toko baru: pilih BAS di cabang %.', v_kode, v_cab; end if;
    return null;
  end if;
  insert into bas(kode, toko, bas) values (v_kode, v_toko, v_bas)
    on conflict (kode) do update set bas = excluded.bas, toko = coalesce(bas.toko, excluded.toko);
  return null;
end $fn$;

drop trigger if exists zz_daftar_bas_manual on public.pb;
create trigger zz_daftar_bas_manual after insert or update of kode, bas on public.pb
  for each row when (new.sumber = 'MANUAL') execute function public.trg_daftar_bas_manual();

-- 5. Data tambahan untuk form PB Manual login BAS: toko baru di cabangnya + BAS sendiri
create or replace function public.get_data() returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare r jsonb; v_cabs text[]; x jsonb;
begin
  r := data_core_c(false);
  if my_bas() is null then return r; end if;
  v_cabs := my_cabs();   -- simpan di variabel: jangan dipanggil per baris (penyebab statement timeout)
  with
  t as materialized (
    select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, btrim(toko) toko, upper(btrim(cab)) cab
    from toko_per_item where upper(btrim(cab)) = any(v_cabs) and nullif(btrim(kode), '') is not null
    order by upper(btrim(kode)), id),
  b as materialized (select upper(btrim(kode)) kode, btrim(bas) bas from bas where nullif(btrim(bas), '') is not null),
  z as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, btrim(zona) zona from toko_zona
        where nullif(btrim(zona), '') is not null order by upper(btrim(kode))),
  baru as (select t.kode, t.toko, t.cab, coalesce(z.zona, '') zona
           from t left join b on b.kode = t.kode left join z on z.kode = t.kode where b.kode is null)
  select jsonb_build_object(
    'tokoBaru', (select coalesce(jsonb_object_agg(kode, jsonb_build_array(toko, cab, '', zona)), '{}'::jsonb) from baru),
    'basSemua', (select coalesce(jsonb_object_agg(c, to_jsonb(my_bas())), '{}'::jsonb) from unnest(v_cabs) c)) into x;   -- hanya BAS sendiri
  return r || x;
end $fn$;

-- buang cache Input PB supaya perubahan langsung berlaku
delete from public.cache_core where true;
