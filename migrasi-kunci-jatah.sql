-- KUNCI JATAH PB PER BAS (Setting > Tonase Zona > "Kunci input PB sesuai jatah").
-- Saat aktif, akun jabatan BAS tidak bisa menyimpan PB melebihi jatahnya (per cabang + zona).
-- Berlaku untuk Input PB, "isi rekomendasi", PB Manual (tambah / ubah). Administrator, Team 8 dan BAM tidak dibatasi.
-- PB Titipan dan Pemenuhan Selisih tidak dihitung dalam jatah BAS.
--
-- KUNCI ZONA UNTUK BAM & TEAM 8 ("Kunci zona untuk BAM & Team 8"): total satu zona (semua cabang, semua BAS,
-- termasuk PB Titipan dan Pemenuhan FISIK / SAMPLE) tidak boleh melewati "Maksimal CTN per zona".
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang.
-- Selama kunci tidak dicentang di Setting, tidak ada perubahan perilaku.

create or replace function public.jatah_norm(v text) returns text language sql immutable as $fn$
  select upper(btrim(regexp_replace(coalesce(v, ''), '^\d+\s*-\s*', '')))
$fn$;

create or replace function public.jatah_aktif() returns boolean
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce((select value->>'kunci' from settings where key = 'zona_cfg'), 'false') = 'true'
$fn$;

-- batas yang berlaku untuk akun yang login: 'BAS' (jatah), 'ZONA' (BAM / Team 8), atau NULL (tidak dibatasi)
create or replace function public.jatah_peran() returns text
language sql stable security definer set search_path to 'public' as $fn$
  select case
    when u.jabatan = 'BAS' and jatah_aktif() then 'BAS'
    when u.jabatan in ('BAM', 'TEAM8') and coalesce((select value->>'kunciZona' from settings where key = 'zona_cfg'), 'false') = 'true' then 'ZONA'
  end from users u where u.id = auth.uid() and u.aktif
$fn$;

create or replace function public.zona_max() returns numeric
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce((select nullif((value->>'max')::numeric, 0) from settings where key = 'zona_cfg'), 300)
$fn$;

-- PB (ctn) per cabang + zona dari semua akun, dihitung sama seperti halaman Input PB. p_zn NULL = semua zona
create or replace function public.zona_baris(p_zn text default null) returns table(cab text, zn text, qty numeric)
language sql stable security definer set search_path to 'public' as $fn$
  with
  tz as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, jatah_norm(zona) zn from toko_zona order by upper(btrim(kode))),
  baris as (
    select upper(btrim(p.kode)) kode, pb_norm(p.deskripsi) dn, p.sumber, p.pb_final, p.cab, p.zona, p.tgl
      from pb p where p.sumber in ('WEB', 'AUTO', 'MANUAL')),
  web as (select kode, dn, max(pb_final) v from baris where sumber <> 'MANUAL' group by 1, 2),
  man as (
    select kode, dn, sum(pb_final) v, min(cab) cab,
           (array_agg(nullif(btrim(zona), '') order by tgl desc) filter (where nullif(btrim(zona), '') is not null))[1] mz
      from baris where sumber = 'MANUAL' group by 1, 2),
  gab as (
    select coalesce(w.kode, m.kode) kode, coalesce(w.dn, m.dn) dn, w.v wv, m.v mv, m.cab mcab, m.mz
      from web w full join man m on m.kode = w.kode and m.dn = w.dn),
  z as (
    select g.*, coalesce(jatah_norm(g.mz), tz.zn) zn0, g.mz is not null punya_mz, tz.zn tzn
      from gab g left join tz on tz.kode = g.kode),
  pilih as (
    select z.*, case when punya_mz then zn0 else tzn end zn from z
     where p_zn is null or case when punya_mz then zn0 else tzn end = p_zn)
  select jatah_norm(coalesce(t.cab, p.mcab)), p.zn, coalesce(case when t.cab is not null then p.wv end, 0) + coalesce(p.mv, 0)
    from pilih p
    left join lateral (select t.cab from toko_per_item t   -- PB web: hanya item yang masih ada di TOKO PER ITEM
                        where p.wv is not null and upper(btrim(t.kode)) = p.kode and pb_norm(t.deskripsi) = p.dn limit 1) t on true
$fn$;

-- total yang naik mobil per zona: PB + PB Titipan + Pemenuhan (FISIK / SAMPLE) minggu depan
create or replace function public.zona_total(p_zn text default null) returns table(zn text, ctn numeric)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare v_mon date := date_trunc('week', now() at time zone 'Asia/Jakarta')::date + 7; q text;
begin
  q := 'select b.zn z, b.qty q from zona_baris($1) b';
  if to_regprocedure('public.titipan_tonase(date)') is not null then
    q := q || ' union all select jatah_norm(x.zona), x.ctn from titipan_tonase($2) x'; end if;
  if to_regprocedure('public.pemenuhan_tonase(date)') is not null then
    q := q || ' union all select jatah_norm(y.zona), y.ctn from pemenuhan_tonase($2) y'; end if;
  return query execute 'select u.z, sum(u.q)::numeric from (' || q || ') u where u.z <> '''' and ($1 is null or u.z = $1) group by u.z'
    using p_zn, v_mon;
end $fn$;

-- kunci jatah yang berlaku ("CAB|ZONA" / "CAB1+CAB2|ZONA"), aturannya sama dengan halaman Setting:
-- harus mencakup semua cabang yang punya toko di zona itu (satu mobil); bila lebih dari satu, pilih yang paling sempit
create or replace function public.jatah_kunci(p_cab text, p_zn text) returns text
language sql stable security definer set search_path to 'public' as $fn$
  with butuh as (
    select array_agg(distinct c) a from (
      select jatah_norm(p_cab) c
      union
      select jatah_norm(t.cab) from toko_per_item t join toko_zona z on upper(btrim(z.kode)) = upper(btrim(t.kode))
       where jatah_norm(z.zona) = p_zn and jatah_norm(t.cab) <> '') x)
  select k from settings s, jsonb_object_keys(s.value) k, butuh
   where s.key = 'zona_jatah' and split_part(k, '|', 2) = p_zn and butuh.a <@ string_to_array(split_part(k, '|', 1), '+')
   order by cardinality(string_to_array(split_part(k, '|', 1), '+')), k limit 1
$fn$;

-- batas CTN satu BAS pada kunci tsb; NULL = jatah tidak diisi (tidak dibatasi)
create or replace function public.jatah_batas(p_key text, p_bas text) returns numeric
language sql stable security definer set search_path to 'public' as $fn$
  select (e.value #>> '{}')::numeric from settings s, jsonb_each(s.value -> p_key) e
   where s.key = 'zona_jatah' and jatah_norm(e.key) = p_bas limit 1
$fn$;

-- PB (ctn) milik satu BAS per toko + item, dihitung sama seperti halaman Input PB
create or replace function public.jatah_baris(p_bas text) returns table(cab text, zn text, qty numeric)
language sql stable security definer set search_path to 'public' as $fn$
  with
  milik as (select upper(btrim(kode)) kode from bas where jatah_norm(bas) = p_bas),
  baris as (
    select upper(btrim(p.kode)) kode, pb_norm(p.deskripsi) dn, p.sumber, p.pb_final, p.cab, p.zona, p.tgl
      from pb p
     where p.sumber in ('WEB', 'AUTO', 'MANUAL')
       and (upper(btrim(p.kode)) in (select kode from milik)
            or (p.sumber = 'MANUAL' and jatah_norm(p.bas) = p_bas
                and not exists (select 1 from bas b where upper(btrim(b.kode)) = upper(btrim(p.kode)) and nullif(btrim(b.bas), '') is not null)))),
  web as (select kode, dn, max(pb_final) v from baris where sumber <> 'MANUAL' group by 1, 2),
  web_ok as (   -- hanya item yang masih ada di TOKO PER ITEM
    select w.kode, w.dn, w.v, t.cab from web w
    join lateral (select t.cab from toko_per_item t where upper(btrim(t.kode)) = w.kode and pb_norm(t.deskripsi) = w.dn limit 1) t on true),
  man as (
    select kode, dn, sum(pb_final) v, min(cab) cab,
           (array_agg(nullif(btrim(zona), '') order by tgl desc) filter (where nullif(btrim(zona), '') is not null))[1] mz
      from baris where sumber = 'MANUAL' group by 1, 2)
  select jatah_norm(coalesce(w.cab, m.cab)),
         jatah_norm(coalesce(m.mz, (select z.zona from toko_zona z where upper(btrim(z.kode)) = coalesce(w.kode, m.kode) limit 1))),
         coalesce(w.v, 0) + coalesce(m.v, 0)
    from web_ok w full join man m on m.kode = w.kode and m.dn = w.dn
$fn$;

create or replace function public.jatah_pakai(p_key text, p_bas text) returns numeric
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce(sum(qty), 0) from jatah_baris(p_bas)
   where zn = split_part(p_key, '|', 2) and cab = any(string_to_array(split_part(p_key, '|', 1), '+'))
$fn$;

-- "kunci#BAS" (login BAS) atau "Z#ZONA" (login BAM / Team 8) tempat satu baris pb dihitung; NULL bila tidak dibatasi
create or replace function public.jatah_pos(r public.pb) returns text
language plpgsql stable security definer set search_path to 'public' as $fn$
declare v_kode text := upper(btrim(r.kode)); v_bas text; v_zn text; v_key text; v_cache jsonb; v_ck text;
begin
  if r.sumber not in ('WEB', 'AUTO', 'MANUAL') then return null; end if;
  select jatah_norm(b.bas) into v_bas from bas b where upper(btrim(b.kode)) = v_kode and nullif(btrim(b.bas), '') is not null limit 1;
  v_bas := coalesce(v_bas, jatah_norm(r.bas));
  if r.sumber = 'MANUAL' then v_zn := nullif(btrim(r.zona), '');
  else
    select nullif(btrim(p.zona), '') into v_zn from pb p
     where p.sumber = 'MANUAL' and upper(btrim(p.kode)) = v_kode and pb_norm(p.deskripsi) = pb_norm(r.deskripsi)
       and nullif(btrim(p.zona), '') is not null order by p.tgl desc limit 1;
  end if;
  if v_zn is null then select z.zona into v_zn from toko_zona z where upper(btrim(z.kode)) = v_kode limit 1; end if;
  v_zn := jatah_norm(v_zn);
  if jatah_peran() = 'ZONA' then return case when v_zn <> '' then 'Z#' || v_zn end; end if;
  -- diingat selama transaksi ini: simpan 150 baris sekaligus tidak menghitung ulang tiap baris
  v_cache := coalesce(nullif(current_setting('pb.jatah_kunci', true), ''), '{}')::jsonb;
  v_ck := jatah_norm(r.cab) || '|' || v_zn;
  if v_cache ? v_ck then v_key := v_cache ->> v_ck;
  else
    v_key := jatah_kunci(r.cab, v_zn);
    perform set_config('pb.jatah_kunci', (v_cache || jsonb_build_object(v_ck, v_key))::text, true);
  end if;
  if v_key is null or v_bas = '' then return null; end if;
  return v_key || '#' || v_bas;
end $fn$;

-- 1) catat selisih tiap baris yang berubah dalam transaksi ini
create or replace function public.trg_jatah_catat() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare d jsonb; k text;
begin
  if jatah_peran() is null then return null; end if;
  d := coalesce(nullif(current_setting('pb.jatah_delta', true), ''), '{}')::jsonb;
  if tg_op <> 'INSERT' then
    k := jatah_pos(old);
    if k is not null then d := jsonb_set(d, array[k], to_jsonb(coalesce((d->>k)::numeric, 0) - coalesce(old.pb_final, 0))); end if;
  end if;
  if tg_op <> 'DELETE' then
    k := jatah_pos(new);
    if k is not null then d := jsonb_set(d, array[k], to_jsonb(coalesce((d->>k)::numeric, 0) + coalesce(new.pb_final, 0))); end if;
  end if;
  perform set_config('pb.jatah_delta', d::text, true);
  return null;
end $fn$;

-- 2) di akhir transaksi: tolak bila PB BAS BERTAMBAH dan melewati jatah (mengurangi PB selalu boleh)
create or replace function public.trg_jatah_cek() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare d jsonb; r record; v_key text; v_bas text; v_batas numeric; v_pakai numeric;
begin
  d := coalesce(nullif(current_setting('pb.jatah_delta', true), ''), '{}')::jsonb;
  if d = '{}'::jsonb then return null; end if;
  perform set_config('pb.jatah_delta', '{}', true);
  for r in select key, value from jsonb_each_text(d) order by key loop
    if r.value::numeric <= 0 then continue; end if;
    v_key := split_part(r.key, '#', 1); v_bas := substr(r.key, length(v_key) + 2);
    if v_key = 'Z' then   -- batas total zona (v_bas berisi kode zona)
      perform pg_advisory_xact_lock(hashtext('jatah:' || r.key));
      select t.ctn into v_pakai from zona_total(v_bas) t;
      if v_pakai > zona_max() then
        raise exception 'JATAH: Zona % melebihi batas. Maksimal % ctn, jadi % ctn (lebih % ctn). Kurangi jumlah PB.',
          v_bas, zona_max()::bigint, v_pakai::bigint, (v_pakai - zona_max())::bigint;
      end if;
      continue;
    end if;
    v_batas := jatah_batas(v_key, v_bas);
    if v_batas is null then continue; end if;
    perform pg_advisory_xact_lock(hashtext('jatah:' || r.key));   -- dua login BAS tidak bisa lolos bersamaan
    v_pakai := jatah_pakai(v_key, v_bas);
    if v_pakai > v_batas then
      raise exception 'JATAH: PB melebihi jatah. BAS % zona %: jatah % ctn, jadi % ctn (lebih % ctn). Kurangi jumlah PB.',
        v_bas, split_part(v_key, '|', 2), v_batas::bigint, v_pakai::bigint, (v_pakai - v_batas)::bigint;
    end if;
  end loop;
  return null;
end $fn$;

drop trigger if exists zz_jatah_catat on public.pb;
create trigger zz_jatah_catat after insert or update or delete on public.pb
  for each row execute function public.trg_jatah_catat();
drop trigger if exists zz_jatah_cek on public.pb;
create constraint trigger zz_jatah_cek after insert or update on public.pb
  deferrable initially deferred for each row execute function public.trg_jatah_cek();

-- dipakai halaman Input PB: jatah & pemakaian BAS yang sedang login
create or replace function public.jatah_bas_saya() returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare v_list jsonb := '[]'; v_bas text; r record; v_peran text; v_cabs text[];
begin
  if auth.uid() is null then raise exception 'SESSION berakhir, silakan login kembali.'; end if;
  v_peran := jatah_peran();
  if v_peran is null then return jsonb_build_object('versi', 2, 'aktif', false, 'list', v_list); end if;
  if v_peran = 'ZONA' then
    select array_agg(jatah_norm(c)) into v_cabs from unnest(my_cabs()) c;
    with milik as (select b.zn, sum(b.qty) q from zona_baris(null) b where b.cab = any(v_cabs) group by b.zn),
    punya as (   -- zona yang punya toko di cabang pengguna
      select distinct jatah_norm(z.zona) zn from toko_zona z join toko_per_item t on upper(btrim(t.kode)) = upper(btrim(z.kode))
       where jatah_norm(t.cab) = any(v_cabs)
      union select zn from milik)
    select coalesce(jsonb_agg(jsonb_build_object('tipe', 'zona', 'zn', p.zn, 'batas', zona_max(),
             'pakai', coalesce(t.ctn, 0), 'milik', coalesce(m.q, 0)) order by p.zn), '[]'::jsonb) into v_list
      from punya p left join zona_total(null) t on t.zn = p.zn left join milik m on m.zn = p.zn
     where p.zn <> '';
    return jsonb_build_object('versi', 2, 'aktif', true, 'list', v_list);
  end if;
  for v_bas in select distinct jatah_norm(x) from unnest(my_bas()) x loop
    for r in
      with pos as (
        select distinct jatah_norm(t.cab) cab, jatah_norm(z.zona) zn
          from bas b join toko_per_item t on upper(btrim(t.kode)) = upper(btrim(b.kode))
          join toko_zona z on upper(btrim(z.kode)) = upper(btrim(b.kode))
         where jatah_norm(b.bas) = v_bas
        union
        select q.cab, q.zn from jatah_baris(v_bas) q)
      select distinct jatah_kunci(pos.cab, pos.zn) k from pos where pos.zn <> ''
    loop
      if r.k is null or jatah_batas(r.k, v_bas) is null then continue; end if;
      v_list := v_list || jsonb_build_object('cabs', to_jsonb(string_to_array(split_part(r.k, '|', 1), '+')),
        'zn', split_part(r.k, '|', 2), 'bas', v_bas, 'batas', jatah_batas(r.k, v_bas), 'pakai', jatah_pakai(r.k, v_bas));
    end loop;
  end loop;
  return jsonb_build_object('versi', 2, 'aktif', true, 'list', v_list);
end $fn$;

revoke all on function public.jatah_peran(), public.zona_max(), public.zona_baris(text), public.zona_total(text), public.jatah_aktif(), public.jatah_kunci(text, text), public.jatah_batas(text, text), public.jatah_baris(text),
  public.jatah_pakai(text, text), public.jatah_pos(public.pb), public.trg_jatah_catat(), public.trg_jatah_cek(), public.jatah_bas_saya()
  from public, anon, authenticated;
grant execute on function public.jatah_bas_saya() to authenticated;
