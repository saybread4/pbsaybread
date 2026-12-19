-- PB SAY BREAD: sistem User baru
--   * login memakai NIK + password
--   * Daftar Akun (menunggu persetujuan administrator), Lupa/Reset password, Ganti password
--   * jabatan: BAS (masuk sesuai Area BAS), TEAM8 (sesuai cabang), BAM (sesuai cabang), ADMIN (semua)
--   * Pengelola User untuk administrator (setujui pendaftaran, edit area/cabang, reset password, nonaktifkan, hapus)
--
-- Jalankan SEKALI di Supabase > SQL Editor (seluruh isi file, lalu Run). Aman dijalankan ulang.
-- Akun lama (admin, grs, jbg, jbr, mlg, sby) tetap bisa masuk: NIK = username lama, password tidak berubah.
-- Tidak ada data PB yang dihapus.
--
-- Pemisah "-- @@" di bawah hanya penanda antar perintah (komentar biasa).

-- ============================================================ 1. kolom & aturan tabel users
alter table public.users add column if not exists jabatan        text;          -- ADMIN | BAS | TEAM8 | BAM (kosong = akun lama, akses per cabang seperti sebelumnya)
alter table public.users add column if not exists area_bas       text[];        -- khusus BAS: daftar nama BAS (sesuai kolom bas.bas)
alter table public.users add column if not exists status         text not null default 'AKTIF';   -- AKTIF | MENUNGGU | DITOLAK | NONAKTIF
alter table public.users add column if not exists minta_reset    timestamptz;   -- diisi saat user menekan "Lupa password"
alter table public.users add column if not exists wajib_ganti    boolean not null default false;  -- true setelah password direset admin
alter table public.users add column if not exists pw_reset_hash  text;          -- pembanding agar "wajib ganti" baru selesai bila password benar-benar berubah
alter table public.users add column if not exists dibuat         timestamptz not null default now();
alter table public.users add column if not exists disetujui_oleh text;
alter table public.users add column if not exists disetujui_pada timestamptz;
comment on column public.users.username is 'NIK (huruf kecil). Dipakai sebagai nama login.';
comment on column public.users.password is 'Hanya untuk MENGISI password baru (dipindah ke Supabase Auth lalu dikosongkan otomatis oleh trigger). Tidak lagi menyimpan password.';

-- @@
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'users_jabatan_chk') then
    alter table public.users add constraint users_jabatan_chk check (jabatan is null or jabatan in ('ADMIN','BAS','TEAM8','BAM'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'users_status_chk') then
    alter table public.users add constraint users_status_chk check (status in ('AKTIF','MENUNGGU','DITOLAK','NONAKTIF'));
  end if;
end $$;

-- @@
create unique index if not exists users_nik_uidx on public.users (lower(btrim(username)));

-- ============================================================ 2. fungsi bantu
-- daftar BAS milik user yang sedang login; NULL bila user bukan BAS (tidak dibatasi per area)
create or replace function public.my_bas() returns text[]
language sql stable security definer set search_path to 'public' as $fn$
  select case when u.aktif and u.jabatan = 'BAS' then coalesce(u.area_bas, '{}'::text[]) end
  from public.users u where u.id = auth.uid()
$fn$;

-- @@
-- true bila user bukan BAS, atau toko (kode) termasuk area BAS user
create or replace function public.can_bas_kode(k text) returns boolean
language sql stable security definer set search_path to 'public' as $fn$
  select public.my_bas() is null
      or exists (select 1 from public.bas b
                 where upper(btrim(b.kode)) = upper(btrim(k)) and upper(btrim(b.bas)) = any(public.my_bas()))
$fn$;

-- @@
create or replace function public.my_profile_extra() returns jsonb
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce((select jsonb_build_object('nik', u.username, 'jabatan', u.jabatan,
                                             'bas', to_jsonb(coalesce(u.area_bas, '{}'::text[])), 'wajib', u.wajib_ganti)
                   from public.users u where u.id = auth.uid()), '{}'::jsonb)
$fn$;

-- ============================================================ 3. trigger sinkron ke Supabase Auth
-- BEFORE INSERT/UPDATE: menyamakan status/aktif, menghitung cabang BAS dari area, memindahkan password ke Auth lalu mengosongkannya.
create or replace function public.sync_user_auth() returns trigger
language plpgsql security definer set search_path to 'public', 'auth', 'extensions' as $fn$
declare em text; pw_baru boolean := false; v_cab text; cu text[];
begin
  if tg_op = 'DELETE' then
    delete from auth.users where id = old.id;
    return old;
  end if;

  new.username := lower(btrim(new.username));
  if new.username = '' then raise exception 'NIK wajib diisi.'; end if;
  new.jabatan := nullif(upper(replace(btrim(coalesce(new.jabatan, '')), ' ', '')), '');

  -- status <-> aktif tetap sejalan (akun lama yang diubah lewat kolom aktif ikut berubah statusnya)
  if tg_op = 'UPDATE' and new.aktif is distinct from old.aktif and new.status is not distinct from old.status then
    new.status := case when new.aktif then 'AKTIF' else 'NONAKTIF' end;
  elsif tg_op = 'INSERT' and not new.aktif and new.status = 'AKTIF' then
    new.status := 'NONAKTIF';
  end if;
  new.aktif := (new.status = 'AKTIF');

  -- jabatan, area, cabang
  cu := string_to_array(upper(replace(coalesce(new.cab, ''), ' ', '')), ',');
  if new.jabatan is null and 'ALL' = any(cu) then new.jabatan := 'ADMIN'; end if;
  if new.jabatan = 'ADMIN' then
    new.cab := 'ALL'; new.area_bas := null;
  elsif new.jabatan = 'BAS' then
    new.area_bas := coalesce((select array_agg(distinct upper(btrim(x)) order by upper(btrim(x)))
                              from unnest(coalesce(new.area_bas, '{}'::text[])) x where btrim(x) <> ''), '{}'::text[]);
    select coalesce(string_agg(c, ',' order by c), '') into v_cab
      from (select distinct upper(btrim(t.cab)) c
              from public.toko_per_item t
              join public.bas b on upper(btrim(b.kode)) = upper(btrim(t.kode))
             where upper(btrim(b.bas)) = any(new.area_bas) and nullif(btrim(t.cab), '') is not null) x;
    new.cab := v_cab;
  else
    new.area_bas := null;
    if 'ALL' = any(cu) then raise exception 'Hanya administrator yang boleh mengakses semua cabang.'; end if;
    new.cab := array_to_string(cu, ',');
  end if;

  em := new.username || '@pb.saybread.local';
  if tg_op = 'INSERT' then
    if coalesce(new.password, '') = '' then raise exception 'Password wajib diisi.'; end if;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
      phone_change, phone_change_token, reauthentication_token, banned_until)
    values ('00000000-0000-0000-0000-000000000000', new.id, 'authenticated', 'authenticated', em,
      crypt(new.password, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(),
      '', '', '', '', '', '', '', '', case when new.aktif then null else 'infinity'::timestamptz end);
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), new.id, jsonb_build_object('sub', new.id::text, 'email', em, 'email_verified', true),
      'email', new.id::text, now(), now(), now());
    new.password := '';
  else
    pw_baru := coalesce(new.password, '') <> '' and new.password is distinct from old.password;
    update auth.users set email = em,
      encrypted_password = case when pw_baru then crypt(new.password, gen_salt('bf')) else encrypted_password end,
      banned_until = case when new.aktif then null else 'infinity'::timestamptz end,
      updated_at = now()
    where id = new.id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', em), updated_at = now()
     where user_id = new.id and provider = 'email';
    if pw_baru or (old.aktif and not new.aktif) then
      delete from auth.sessions where user_id = new.id;      -- sesi lama berakhir (password direset / akun dinonaktifkan)
    end if;
    if pw_baru then new.password := ''; end if;
  end if;
  return new;
end $fn$;

-- @@
drop trigger if exists trg_sync_user_auth on public.users;
drop trigger if exists trg_sync_user_auth_biu on public.users;
drop trigger if exists trg_sync_user_auth_del on public.users;
create trigger trg_sync_user_auth_biu before insert or update on public.users for each row execute function public.sync_user_auth();
create trigger trg_sync_user_auth_del after delete on public.users for each row execute function public.sync_user_auth();

-- @@
-- data akun lama: status mengikuti kolom aktif; akun cabang 'ALL' menjadi jabatan ADMIN
update public.users set status = 'NONAKTIF' where aktif = false and status = 'AKTIF';
update public.users set jabatan = 'ADMIN' where jabatan is null and 'ALL' = any(string_to_array(upper(replace(cab, ' ', '')), ','));

-- ============================================================ 4. pembatasan data per Area BAS
-- Menambal fungsi yang sudah ada (tidak menulis ulang). Aman diulang: bagian yang sudah ditambal dilewati.
create or replace function pg_temp.patch_fn(p_proc text, p_old text, p_new text) returns void language plpgsql as $fn$
declare d text; n int;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_proc;
  if d is null then raise exception 'Fungsi % tidak ditemukan', p_proc; end if;
  if position(p_new in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if n <> 1 then raise exception 'Penambalan % gagal: pola ditemukan % kali (%)', p_proc, n, left(p_old, 70); end if;
  execute replace(d, p_old, p_new);
end $fn$;

-- @@
-- Input PB (get_data_core): BAS hanya melihat toko & PB manual di area-nya
select pg_temp.patch_fn('get_data_core',
  $a$mycabs text[]; adm boolean; hari numeric;$a$,
  $a$mycabs text[]; ub text[]; adm boolean; hari numeric;$a$);
select pg_temp.patch_fn('get_data_core',
  $a$adm := p_all or 'ALL' = any(mycabs);$a$,
  $a$adm := p_all or 'ALL' = any(mycabs); ub := case when adm then null else my_bas() end;$a$);
select pg_temp.patch_fn('get_data_core',
  $a$and (adm or upper(btrim(t.cab)) = any(mycabs))),$a$,
  $a$and (adm or upper(btrim(t.cab)) = any(mycabs)) and (ub is null or exists (select 1 from bas bb where upper(btrim(bb.kode)) = upper(btrim(t.kode)) and upper(btrim(bb.bas)) = any(ub)))),$a$);
select pg_temp.patch_fn('get_data_core',
  $a$from pb p where p.sumber = 'MANUAL' and (adm or upper(btrim(p.cab)) = any(mycabs))),$a$,
  $a$from pb p where p.sumber = 'MANUAL' and (adm or upper(btrim(p.cab)) = any(mycabs)) and (ub is null or exists (select 1 from bas bb where upper(btrim(bb.kode)) = upper(btrim(p.kode)) and upper(btrim(bb.bas)) = any(ub)))),$a$);
select pg_temp.patch_fn('get_data_core',
  $a$'admin', adm),$a$,
  $a$'admin', adm) || my_profile_extra(),$a$);

-- @@
-- cache Input PB: kunci cache memuat area BAS agar BAS satu cabang tidak saling melihat data
select pg_temp.patch_fn('data_core_c',
  $a$v_k := case when adm then 'ALL' else array_to_string(mycabs, ',') end;$a$,
  $a$v_k := case when adm then 'ALL' else array_to_string(mycabs, ',') || coalesce('#' || array_to_string(my_bas(), '~'), '') end;$a$);
select pg_temp.patch_fn('data_core_c',
  $a$v_user := jsonb_build_object('name', u.name, 'cabs', to_jsonb(mycabs), 'admin', adm);$a$,
  $a$v_user := jsonb_build_object('name', u.name, 'cabs', to_jsonb(mycabs), 'admin', adm) || my_profile_extra();$a$);

-- @@
-- simpan PB
select pg_temp.patch_fn('simpan_pb',
  $a$select id, cab into mrow from pb where id = mid and sumber = 'MANUAL';$a$,
  $a$select id, cab, kode into mrow from pb where id = mid and sumber = 'MANUAL';$a$);
select pg_temp.patch_fn('simpan_pb',
  $a$if not can_cab(mrow.cab) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;$a$,
  $a$if not can_cab(mrow.cab) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;
      if not can_bas_kode(mrow.kode) then raise exception 'Toko % bukan area BAS Anda.', mrow.kode; end if;$a$);
select pg_temp.patch_fn('simpan_pb',
  $a$if not can_cab(upper(btrim(m.cab))) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;$a$,
  $a$if not can_cab(upper(btrim(m.cab))) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;
      if not can_bas_kode(m.kode) then raise exception 'Toko % bukan area BAS Anda.', m.kode; end if;$a$);

-- @@
-- PB Manual: tambah / ubah / hapus / daftar
select pg_temp.patch_fn('man_check',
  $a$if c = '' or c = 'ALL' or not can_cab(c) then raise exception 'CAB tidak valid.'; end if;$a$,
  $a$if c = '' or c = 'ALL' or not can_cab(c) then raise exception 'CAB tidak valid.'; end if;
  if not can_bas_kode(k) then raise exception 'Toko % bukan area BAS Anda.', k; end if;$a$);
select pg_temp.patch_fn('del_manual',
  $a$select id, cab into m from pb where id = p_id::uuid and sumber = 'MANUAL';$a$,
  $a$select id, cab, kode into m from pb where id = p_id::uuid and sumber = 'MANUAL';$a$);
select pg_temp.patch_fn('del_manual',
  $a$if not can_cab(upper(btrim(m.cab))) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;$a$,
  $a$if not can_cab(upper(btrim(m.cab))) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;
  if not can_bas_kode(m.kode) then raise exception 'Toko % bukan area BAS Anda.', m.kode; end if;$a$);
select pg_temp.patch_fn('update_manual_group',
  $a$select id, cab, btrim(deskripsi) ds from pb where id = any(coalesce(ids, '{}'))$a$,
  $a$select id, cab, kode, btrim(deskripsi) ds from pb where id = any(coalesce(ids, '{}'))$a$);
select pg_temp.patch_fn('update_manual_group',
  $a$if not can_cab(upper(btrim(r.cab))) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;$a$,
  $a$if not can_cab(upper(btrim(r.cab))) then raise exception 'Tidak punya akses ke CAB tersebut.'; end if;
    if not can_bas_kode(r.kode) then raise exception 'Toko % bukan area BAS Anda.', r.kode; end if;$a$);
select pg_temp.patch_fn('get_manual',
  $a$from pb p where p.sumber = 'MANUAL'), '[]'::jsonb),$a$,
  $a$from pb p where p.sumber = 'MANUAL' and (my_bas() is null or can_bas_kode(p.kode))), '[]'::jsonb),$a$);

-- @@
-- Info > Toko Baru: BAS hanya boleh mendaftarkan toko tanpa BAS ke area-nya sendiri
select pg_temp.patch_fn('daftar_bas',
  $a$if v_kode = '' or v_bas = '' then continue; end if;$a$,
  $a$if v_kode = '' or v_bas = '' then continue; end if;
    if my_bas() is not null then
      if not (upper(v_bas) = any(my_bas())) then raise exception 'BAS % bukan area Anda.', v_bas; end if;
      if exists (select 1 from bas b0 where upper(btrim(b0.kode)) = v_kode and nullif(btrim(b0.bas), '') is not null and upper(btrim(b0.bas)) <> all(my_bas())) then
        raise exception 'Toko % sudah punya BAS lain.', v_kode; end if;
    end if;$a$);

-- ============================================================ 5. pendaftaran & permintaan reset (boleh dipanggil sebelum login)
-- pilihan untuk form Daftar Akun: daftar cabang dan daftar BAS (nama BAS memuat NIK-nya)
create or replace function public.opsi_daftar() returns jsonb
language sql stable security definer set search_path to 'public' as $fn$
  select jsonb_build_object(
    'cabs', coalesce((select jsonb_agg(c order by c) from (select distinct upper(btrim(cab)) c from public.toko_per_item where nullif(btrim(cab), '') is not null) x), '[]'::jsonb),
    'bas',  coalesce((select jsonb_agg(jsonb_build_object('bas', b, 'cab', c) order by c, b)
                      from (select upper(btrim(s.bas)) b, coalesce(min(upper(btrim(t.cab))), '') c
                              from public.bas s
                              left join (select distinct upper(btrim(kode)) kode, cab from public.toko_per_item) t on t.kode = upper(btrim(s.kode))
                             where nullif(btrim(s.bas), '') is not null
                             group by 1) y), '[]'::jsonb))
$fn$;

-- @@
create or replace function public.daftar_akun(p_nik text, p_nama text, p_password text, p_jabatan text, p_cab text[], p_bas text[])
returns text language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_nik  text := lower(btrim(coalesce(p_nik, '')));
  v_nama text := btrim(regexp_replace(coalesce(p_nama, ''), '\s+', ' ', 'g'));
  v_jab  text := upper(replace(btrim(coalesce(p_jabatan, '')), ' ', ''));
  v_pw   text := coalesce(p_password, '');
  v_cab  text[]; v_bas text[]; v_old record;
begin
  if v_nik !~ '^[a-z0-9]{3,20}$' then raise exception 'NIK harus 3-20 huruf/angka, tanpa spasi.'; end if;
  if length(v_nama) < 2 or length(v_nama) > 60 then raise exception 'Nama lengkap wajib diisi (2-60 huruf).'; end if;
  if length(v_pw) < 6 or length(v_pw) > 72 then raise exception 'Password minimal 6 karakter.'; end if;
  if v_jab not in ('BAS', 'TEAM8', 'BAM') then raise exception 'Pilih jabatan: BAS, Team 8, atau BAM.'; end if;

  if v_jab = 'BAS' then
    select array_agg(distinct upper(btrim(x)) order by upper(btrim(x))) into v_bas from unnest(coalesce(p_bas, '{}'::text[])) x where btrim(x) <> '';
    if v_bas is null then raise exception 'Pilih Area BAS Anda.'; end if;
    if exists (select 1 from unnest(v_bas) a where not exists (select 1 from public.bas b where upper(btrim(b.bas)) = a)) then
      raise exception 'Area BAS tidak dikenal.'; end if;
    v_cab := '{}'::text[];
  else
    select array_agg(distinct upper(btrim(x)) order by upper(btrim(x))) into v_cab from unnest(coalesce(p_cab, '{}'::text[])) x where btrim(x) <> '';
    if v_cab is null then raise exception 'Pilih cabang Anda.'; end if;
    if exists (select 1 from unnest(v_cab) c where c = 'ALL' or not exists (select 1 from public.toko_per_item t where upper(btrim(t.cab)) = c)) then
      raise exception 'Cabang tidak dikenal.'; end if;
    v_bas := null;
  end if;

  select id, status into v_old from public.users where username = v_nik;
  if found then
    if v_old.status <> 'DITOLAK' then
      raise exception 'NIK % sudah terdaftar. Bila lupa password, gunakan "Lupa password".', upper(v_nik);
    end if;
    update public.users set nama = v_nama, password = v_pw, jabatan = v_jab, cab = array_to_string(v_cab, ','), area_bas = v_bas,
                            status = 'MENUNGGU', minta_reset = null, wajib_ganti = false, dibuat = now()
     where id = v_old.id;
  else
    if (select count(*) from public.users where status = 'MENUNGGU') >= 100 then
      raise exception 'Antrian pendaftaran sedang penuh. Hubungi administrator.'; end if;
    insert into public.users (username, password, cab, nama, aktif, status, jabatan, area_bas)
    values (v_nik, v_pw, array_to_string(v_cab, ','), v_nama, false, 'MENUNGGU', v_jab, v_bas);
  end if;
  return 'OK';
end $fn$;

-- @@
-- "Lupa password": hanya menandai akun agar administrator melihat permintaannya (tidak mengubah password, tidak membocorkan apakah NIK ada)
create or replace function public.minta_reset(p_nik text) returns boolean
language plpgsql security definer set search_path to 'public' as $fn$
begin
  update public.users set minta_reset = now() where username = lower(btrim(coalesce(p_nik, ''))) and status = 'AKTIF';
  return true;
end $fn$;

-- ============================================================ 6. fungsi administrator (Pengelola User)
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
    select array_agg(distinct upper(btrim(x)) order by upper(btrim(x))) into v_cab from unnest(coalesce(p_cab, '{}'::text[])) x where btrim(x) <> '';
    if v_cab is null then raise exception 'Pilih minimal satu cabang.'; end if;
    if exists (select 1 from unnest(v_cab) c where c = 'ALL' or not exists (select 1 from public.toko_per_item t where upper(btrim(t.cab)) = c)) then
      raise exception 'Cabang tidak dikenal.'; end if;
    v_bas := null;
  else
    v_cab := array['ALL']; v_bas := null;
  end if;

  update public.users set nama = v_nama, jabatan = v_jab, cab = array_to_string(v_cab, ','), area_bas = v_bas where id = p_id;
  return true;
end $fn$;

-- @@
-- setujui pendaftaran (AKTIF), tolak (DITOLAK), nonaktifkan / aktifkan kembali
create or replace function public.admin_status_user(p_id uuid, p_status text)
returns boolean language plpgsql security definer set search_path to 'public' as $fn$
declare v_st text := upper(btrim(coalesce(p_status, ''))); u record;
begin
  if not public.is_admin() then raise exception 'Hanya administrator.'; end if;
  if v_st not in ('AKTIF', 'DITOLAK', 'NONAKTIF') then raise exception 'Status tidak valid.'; end if;
  select * into u from public.users where id = p_id;
  if not found then raise exception 'User tidak ditemukan.'; end if;
  if p_id = auth.uid() and v_st <> 'AKTIF' then raise exception 'Akun Anda sendiri tidak bisa dinonaktifkan.'; end if;
  if v_st = 'AKTIF' then
    if u.jabatan = 'BAS' and coalesce(array_length(u.area_bas, 1), 0) = 0 then raise exception 'Area BAS belum diisi. Edit area dulu.'; end if;
    if u.jabatan in ('TEAM8', 'BAM') and coalesce(u.cab, '') = '' then raise exception 'Cabang belum diisi. Edit cabang dulu.'; end if;
  end if;
  update public.users set status = v_st,
         disetujui_oleh = case when v_st = 'AKTIF' and u.status = 'MENUNGGU' then coalesce((select nama from public.users where id = auth.uid()), 'admin') else disetujui_oleh end,
         disetujui_pada = case when v_st = 'AKTIF' and u.status = 'MENUNGGU' then now() else disetujui_pada end
   where id = p_id;
  return true;
end $fn$;

-- @@
-- reset password: p_password kosong = dibuatkan password sementara 8 karakter. Hasilnya dikembalikan SEKALI untuk diberikan ke user.
create or replace function public.admin_reset_password(p_id uuid, p_password text default null)
returns text language plpgsql security definer set search_path to 'public', 'auth', 'extensions' as $fn$
declare
  v_pw text := nullif(btrim(coalesce(p_password, '')), '');
  v_alfa constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  i int;
begin
  if not public.is_admin() then raise exception 'Hanya administrator.'; end if;
  if not exists (select 1 from public.users where id = p_id) then raise exception 'User tidak ditemukan.'; end if;
  if p_id = auth.uid() then raise exception 'Untuk akun sendiri, pakai menu Ganti password.'; end if;
  if v_pw is null then
    v_pw := '';
    for i in 1..8 loop
      v_pw := v_pw || substr(v_alfa, 1 + (get_byte(gen_random_bytes(1), 0) % length(v_alfa)), 1);
    end loop;
  elsif length(v_pw) < 6 or length(v_pw) > 72 then
    raise exception 'Password minimal 6 karakter.';
  end if;
  update public.users set password = '' where id = p_id;                 -- buang sisa password lama (bila ada) agar perubahan pasti terbaca
  update public.users set password = v_pw, wajib_ganti = true, minta_reset = null where id = p_id;
  update public.users set pw_reset_hash = (select encrypted_password from auth.users where id = p_id) where id = p_id;
  return v_pw;
end $fn$;

-- @@
create or replace function public.admin_hapus_user(p_id uuid)
returns boolean language plpgsql security definer set search_path to 'public' as $fn$
declare u record;
begin
  if not public.is_admin() then raise exception 'Hanya administrator.'; end if;
  select * into u from public.users where id = p_id;
  if not found then raise exception 'User tidak ditemukan.'; end if;
  if p_id = auth.uid() then raise exception 'Akun Anda sendiri tidak bisa dihapus.'; end if;
  if u.jabatan = 'ADMIN' then raise exception 'Akun administrator tidak dihapus lewat web.'; end if;
  if u.status = 'AKTIF' then raise exception 'Nonaktifkan akun ini dulu sebelum menghapus.'; end if;
  delete from public.users where id = p_id;
  delete from public.user_presence where uid = p_id;
  return true;
end $fn$;

-- ============================================================ 7. untuk user yang sudah login
-- dipanggil setelah user mengganti password sendiri; "wajib ganti" baru dicabut bila password di Auth benar-benar berubah
create or replace function public.selesai_ganti_password() returns boolean
language plpgsql security definer set search_path to 'public', 'auth' as $fn$
declare n int;
begin
  update public.users u set wajib_ganti = false, pw_reset_hash = null
   where u.id = auth.uid()
     and (u.pw_reset_hash is null or u.pw_reset_hash is distinct from (select a.encrypted_password from auth.users a where a.id = u.id));
  get diagnostics n = row_count;
  return n > 0;
end $fn$;

-- ============================================================ 8. hak akses fungsi
revoke all on function public.my_bas() from public, anon;
revoke all on function public.can_bas_kode(text) from public, anon;
revoke all on function public.my_profile_extra() from public, anon;
grant execute on function public.my_bas() to authenticated;
grant execute on function public.can_bas_kode(text) to authenticated;
grant execute on function public.my_profile_extra() to authenticated;

revoke all on function public.opsi_daftar() from public;
revoke all on function public.daftar_akun(text, text, text, text, text[], text[]) from public;
revoke all on function public.minta_reset(text) from public;
grant execute on function public.opsi_daftar() to anon, authenticated;
grant execute on function public.daftar_akun(text, text, text, text, text[], text[]) to anon, authenticated;
grant execute on function public.minta_reset(text) to anon, authenticated;

revoke all on function public.admin_simpan_user(uuid, text, text, text[], text[]) from public, anon;
revoke all on function public.admin_status_user(uuid, text) from public, anon;
revoke all on function public.admin_reset_password(uuid, text) from public, anon;
revoke all on function public.admin_hapus_user(uuid) from public, anon;
revoke all on function public.selesai_ganti_password() from public, anon;
grant execute on function public.admin_simpan_user(uuid, text, text, text[], text[]) to authenticated;
grant execute on function public.admin_status_user(uuid, text) to authenticated;
grant execute on function public.admin_reset_password(uuid, text) to authenticated;
grant execute on function public.admin_hapus_user(uuid) to authenticated;
grant execute on function public.selesai_ganti_password() to authenticated;

-- ============================================================ 9. OPSIONAL (disarankan, jalankan terpisah bila sudah siap)
-- Akun lama menyimpan password sebagai teks biasa di kolom users.password. Password sebenarnya sudah ada (ter-enkripsi) di Supabase Auth,
-- jadi kolom ini boleh dikosongkan. Setelah itu password lama tidak bisa dibaca lagi di tabel; gunakan Reset password di Pengelola User.
--   update public.users set password = '' where password <> '';
