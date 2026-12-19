-- =====================================================================================
-- STANDAR KOLOM CABANG (master_cabang)
-- Semua isi kolom "cab" disamakan menjadi nama CABANG di master:
--   SBY / G301 / SIDOARJO (G301)  -> SURABAYA
--   JBR / G004 / JEMBER (G004)    -> JEMBER
--   MLG / G025                    -> MALANG
--   JBG / G148 / G261 / JOMBANG 2 -> JOMBANG
--   GRS / G305                    -> GRESIK
-- Jalankan SEKALI di Supabase > SQL Editor, SEBELUM memasang versi web ini. Aman dijalankan ulang.
-- Cabang baru: tambahkan barisnya di tabel master_cabang (Table Editor atau insert di bawah).
-- =====================================================================================

-- 1. tabel master (sumber: master_cabang.xlsx)
create table if not exists public.master_cabang (
  kdcb   text primary key,      -- kode cabang, mis. G301
  detail text not null,         -- Branches Detail, mis. SIDOARJO (G301)
  cab    text not null,         -- kode singkat, mis. SBY
  cabang text not null          -- NAMA STANDAR, mis. SURABAYA
);
insert into public.master_cabang (kdcb, detail, cab, cabang) values
  ('G004', 'JEMBER (G004)',    'JBR', 'JEMBER'),
  ('G025', 'MALANG (G025)',    'MLG', 'MALANG'),
  ('G148', 'JOMBANG (G148)',   'JBG', 'JOMBANG'),
  ('G261', 'JOMBANG 2 (G261)', 'JBG', 'JOMBANG'),
  ('G301', 'SIDOARJO (G301)',  'SBY', 'SURABAYA'),
  ('G305', 'GRESIK (G305)',    'GRS', 'GRESIK')
on conflict (kdcb) do update set detail = excluded.detail, cab = excluded.cab, cabang = excluded.cabang;

alter table public.master_cabang enable row level security;
drop policy if exists master_cabang_baca on public.master_cabang;
create policy master_cabang_baca on public.master_cabang for select to anon, authenticated using (true);
grant select on public.master_cabang to anon, authenticated;

-- 2. fungsi penyeragam: kode singkat / kode G / Branches Detail / nama cabang -> nama cabang standar
create or replace function public.norm_cab(p text) returns text
language plpgsql stable security definer set search_path to 'public' as $fn$
declare v text := upper(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))); r text; k text;
begin
  if v = '' or v = 'ALL' then return v; end if;
  select m.cabang into r from public.master_cabang m
   where upper(m.kdcb) = v or upper(m.detail) = v or upper(m.cab) = v or upper(m.cabang) = v
      or upper(regexp_replace(m.detail, '\s*\([^)]*\)\s*$', '')) = v
   order by m.kdcb limit 1;
  if r is null then
    k := substring(v from '\((G[0-9]+)\)');
    if k is not null then select m.cabang into r from public.master_cabang m where upper(m.kdcb) = k; end if;
  end if;
  return coalesce(r, v);      -- tidak dikenal: dikembalikan apa adanya (huruf besar)
end $fn$;

-- daftar dipisah koma (kolom users.cab): tiap isi diseragamkan, dobel dibuang, ALL tetap ALL
create or replace function public.norm_cab_list(p text) returns text
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce(string_agg(c, ',' order by c), '')
    from (select distinct public.norm_cab(x) c from unnest(string_to_array(coalesce(p, ''), ',')) x where btrim(x) <> '') s
$fn$;

create or replace function public.trg_norm_cab() returns trigger language plpgsql as $fn$
begin if new.cab is not null then new.cab := public.norm_cab(new.cab); end if; return new; end $fn$;
create or replace function public.trg_norm_cab_users() returns trigger language plpgsql as $fn$
begin if new.cab is not null then new.cab := public.norm_cab_list(new.cab); end if; return new; end $fn$;

-- 3. seragamkan data yang sudah ada + pasang penjaga otomatis pada SEMUA tabel yang punya kolom "cab"
--    (jadi upload lewat jalur mana pun, termasuk fungsi lama, tetap masuk sebagai nama cabang standar)
do $do$
declare r record; n bigint;
begin
  for r in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'cab' and c.data_type in ('text', 'character varying')
       and c.table_name not in ('master_cabang', 'users')
  loop
    begin
      execute format('update public.%I set cab = public.norm_cab(cab) where cab is not null and cab <> public.norm_cab(cab)', r.table_name);
      get diagnostics n = row_count;
      execute format('drop trigger if exists aa_norm_cab on public.%I', r.table_name);
      execute format('create trigger aa_norm_cab before insert or update of cab on public.%I for each row execute function public.trg_norm_cab()', r.table_name);
      raise notice 'Tabel %: % baris diseragamkan, penjaga terpasang', r.table_name, n;
    exception when others then
      raise notice 'Tabel % DILEWATI: %', r.table_name, sqlerrm;
    end;
  end loop;

  -- akun pengguna (users.cab berisi daftar dipisah koma / ALL)
  begin
    update public.users set cab = public.norm_cab_list(cab) where cab is not null and cab <> public.norm_cab_list(cab);
    get diagnostics n = row_count;
    drop trigger if exists aa_norm_cab_users on public.users;
    create trigger aa_norm_cab_users before insert or update of cab on public.users for each row execute function public.trg_norm_cab_users();
    raise notice 'Tabel users: % akun diseragamkan', n;
  exception when others then
    raise notice 'Tabel users DILEWATI: %', sqlerrm;
  end;

  -- daftar cabang yang unggah CSV (dulu GRS, MLG) -> nama standar
  begin
    if exists (select 1 from public.settings where key = 'csv_cabs') then
      update public.settings set value = (select coalesce(jsonb_agg(distinct public.norm_cab(x)), '[]'::jsonb) from jsonb_array_elements_text(value) x)
       where key = 'csv_cabs' and jsonb_typeof(value) = 'array';
    else
      insert into public.settings (key, value) values ('csv_cabs', '["GRESIK","MALANG"]'::jsonb);   -- sama dengan bawaan lama GRS, MLG
    end if;
  exception when others then
    raise notice 'Setting csv_cabs DILEWATI: %', sqlerrm;
  end;
end $do$;

-- 4. pendaftaran akun: pilihan cabang = semua cabang di master (SURABAYA, JEMBER, MALANG, dst.)
create or replace function public.opsi_daftar() returns jsonb
language sql stable security definer set search_path to 'public' as $fn$
  select jsonb_build_object(
    'cabs', coalesce((select jsonb_agg(c order by c) from (select distinct cabang c from public.master_cabang) x), '[]'::jsonb),
    'bas',  coalesce((select jsonb_agg(jsonb_build_object('bas', b, 'cab', c) order by c, b)
                      from (select upper(btrim(s.bas)) b, coalesce(min(public.norm_cab(t.cab)), '') c
                              from public.bas s
                              left join (select distinct upper(btrim(kode)) kode, cab from public.toko_per_item) t on t.kode = upper(btrim(s.kode))
                             where nullif(btrim(s.bas), '') is not null
                             group by 1) y), '[]'::jsonb))
$fn$;

create or replace function public.daftar_akun(p_nik text, p_nama text, p_password text, p_jabatan text, p_cab text[], p_bas text[])
returns text language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_nik  text := lower(btrim(coalesce(p_nik, '')));
  v_nama text := upper(btrim(regexp_replace(coalesce(p_nama, ''), '\s+', ' ', 'g')));
  v_jab  text := upper(replace(btrim(coalesce(p_jabatan, '')), ' ', ''));
  v_pw   text := coalesce(p_password, '');
  v_cab  text; v_old record;
begin
  if v_nik !~ '^[a-z0-9]{3,20}$' then raise exception 'NIK harus 3-20 huruf/angka, tanpa spasi.'; end if;
  if length(v_nama) < 2 or length(v_nama) > 60 then raise exception 'Nama lengkap wajib diisi (2-60 huruf).'; end if;
  if length(v_pw) < 6 or length(v_pw) > 72 then raise exception 'Password minimal 6 karakter.'; end if;
  if v_jab not in ('BAS', 'TEAM8', 'BAM') then raise exception 'Pilih jabatan: BAS, Team 8, atau BAM.'; end if;

  select public.norm_cab(x) into v_cab from unnest(coalesce(p_cab, '{}'::text[])) x where btrim(x) <> '' limit 1;
  if v_cab is null or v_cab = '' then raise exception 'Pilih cabang Anda.'; end if;
  if v_cab = 'ALL' or not exists (select 1 from public.master_cabang m where m.cabang = v_cab) then
    raise exception 'Cabang tidak dikenal.'; end if;

  select id, status into v_old from public.users where username = v_nik;
  if found then
    if v_old.status <> 'DITOLAK' then
      raise exception 'NIK % sudah terdaftar. Bila lupa password, gunakan "Lupa password".', upper(v_nik);
    end if;
    update public.users set nama = v_nama, password = v_pw, jabatan = v_jab, cab = v_cab, area_bas = null,
                            status = 'MENUNGGU', minta_reset = null, wajib_ganti = false, dibuat = now()
     where id = v_old.id;
  else
    if (select count(*) from public.users where status = 'MENUNGGU') >= 100 then
      raise exception 'Antrian pendaftaran sedang penuh. Hubungi administrator.'; end if;
    insert into public.users (username, password, cab, nama, aktif, status, jabatan, area_bas)
    values (v_nik, v_pw, v_cab, v_nama, false, 'MENUNGGU', v_jab, null);
  end if;
  return 'OK';
end $fn$;

-- 5. Pengelola User > Edit: cabang divalidasi ke master_cabang (bukan ke toko_per_item)
create or replace function public.admin_simpan_user(p_id uuid, p_nama text, p_jabatan text, p_cab text[], p_bas text[])
returns boolean language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_nama text := btrim(regexp_replace(coalesce(p_nama, ''), '\s+', ' ', 'g'));
  v_jab  text := upper(replace(btrim(coalesce(p_jabatan, '')), ' ', ''));
  v_cab  text[]; v_bas text[];
begin
  if not public.is_admin() then raise exception 'Hanya administrator.'; end if;
  if not exists (select 1 from public.users where id = p_id) then raise exception 'User tidak ditemukan.'; end if;
  if length(v_nama) < 2 or length(v_nama) > 60 then raise exception 'Nama wajib diisi (2-60 huruf).'; end if;
  if v_jab not in ('ADMIN', 'BAS', 'TEAM8', 'BAM') then raise exception 'Jabatan tidak valid.'; end if;
  if p_id = auth.uid() and v_jab <> 'ADMIN' then raise exception 'Jabatan akun Anda sendiri tidak bisa diubah.'; end if;

  if v_jab = 'BAS' then
    select array_agg(distinct upper(btrim(x)) order by upper(btrim(x))) into v_bas from unnest(coalesce(p_bas, '{}'::text[])) x where btrim(x) <> '';
    if v_bas is null then raise exception 'Pilih minimal satu Area BAS.'; end if;
    if exists (select 1 from unnest(v_bas) a where not exists (select 1 from public.bas b where upper(btrim(b.bas)) = a)) then
      raise exception 'Area BAS tidak dikenal.'; end if;
    v_cab := '{}'::text[];
  elsif v_jab in ('TEAM8', 'BAM') then
    select array_agg(distinct public.norm_cab(x) order by public.norm_cab(x)) into v_cab from unnest(coalesce(p_cab, '{}'::text[])) x where btrim(x) <> '';
    if v_cab is null then raise exception 'Pilih minimal satu cabang.'; end if;
    if exists (select 1 from unnest(v_cab) c where c = 'ALL' or not exists (select 1 from public.master_cabang m where m.cabang = c)) then
      raise exception 'Cabang tidak dikenal.'; end if;
    v_bas := null;
  else
    v_cab := array['ALL']; v_bas := null;
  end if;

  update public.users set nama = v_nama, jabatan = v_jab, cab = array_to_string(v_cab, ','), area_bas = v_bas where id = p_id;
  return true;
end $fn$;

-- 6. PENGECEKAN (jalankan terpisah setelah selesai): fungsi lama yang masih menulis kode lama langsung di source-nya.
--    Hasil kosong = aman.
-- select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
--    and p.prosrc ~ '''(JBR|MLG|JBG|SBY|GRS)''' and p.proname not in ('norm_cab');
