-- Pendaftaran akun: semua jabatan (BAS / Team 8 / BAM) cukup memilih SATU cabang.
-- Area BAS dan cabang tambahan ditentukan administrator di Setting > Pengelola User (Edit) sebelum menyetujui.
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang.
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

  select upper(btrim(x)) into v_cab from unnest(coalesce(p_cab, '{}'::text[])) x where btrim(x) <> '' limit 1;
  if v_cab is null then raise exception 'Pilih cabang Anda.'; end if;
  if v_cab = 'ALL' or not exists (select 1 from public.toko_per_item t where upper(btrim(t.cab)) = v_cab) then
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
