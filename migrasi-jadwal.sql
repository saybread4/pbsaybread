-- PB SAY BREAD: satu pengaturan jadwal & zona (Setting > Jadwal & Zona)
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang. Tidak menghapus data PB.
--
-- Isi:
--   * tabel jadwal_ovr  : perubahan jadwal per minggu (geser / ubah urutan mobil / hapus zona / keterangan)
--   * tabel jadwal_libur: tanggal libur
--   * v_jadwal_base     : pola dasar tabel jadwal (isi lama v_jadwal, tidak diubah)
--   * v_jadwal          : pola dasar + perubahan di atas, dipakai SEMUA halaman (Input PB, Rekap, Outbound, Stock, dst.)
--   * jadwal_core / outbound_core: ikut membaca perubahan (jadwal, libur, keterangan, zona dihapus)
--   * fungsi admin: jadwal_edit_get, jadwal_edit_apply, jadwal_pola_get, jadwal_pola_save
-- Pengaturan lama di settings.jadwal_atur (geser & libur yang dulu hanya tampil di halaman Jadwal Kirim)
-- dipindahkan otomatis ke tabel baru.

begin;

-- ============ 1. tabel ============
create table if not exists public.jadwal_ovr (
  id         bigint generated always as identity primary key,
  zk         text    not null,                 -- kode zona ternormalisasi (pb_norm)
  zona       text    not null,                 -- label zona
  asal       date    not null,                 -- tanggal kirim menurut pola dasar
  tgl        date,                             -- tanggal kirim baru; NULL = zona dihapus dari jadwal pada tanggal asal
  mobil      integer not null default 0,       -- urutan / nomor mobil pada tanggal baru (0 = otomatis)
  ket        text    not null default '',
  updated_at timestamptz not null default now(),
  unique (zk, asal)
);
create table if not exists public.jadwal_libur (
  tanggal date primary key,
  ket     text not null default ''
);
alter table public.jadwal_ovr   enable row level security;
alter table public.jadwal_libur enable row level security;
drop policy if exists jadwal_ovr_baca   on public.jadwal_ovr;
drop policy if exists jadwal_ovr_tulis  on public.jadwal_ovr;
drop policy if exists jadwal_libur_baca  on public.jadwal_libur;
drop policy if exists jadwal_libur_tulis on public.jadwal_libur;
create policy jadwal_ovr_baca    on public.jadwal_ovr    for select using (true);
create policy jadwal_ovr_tulis   on public.jadwal_ovr    for all using (is_admin()) with check (is_admin());
create policy jadwal_libur_baca  on public.jadwal_libur for select using (true);
create policy jadwal_libur_tulis on public.jadwal_libur for all using (is_admin()) with check (is_admin());
drop trigger if exists trg_bump_ver on public.jadwal_ovr;
drop trigger if exists trg_bump_ver on public.jadwal_libur;
create trigger trg_bump_ver after insert or update or delete on public.jadwal_ovr    for each statement execute function bump_ver();
create trigger trg_bump_ver after insert or update or delete on public.jadwal_libur for each statement execute function bump_ver();

-- ============ 2. v_jadwal_base = isi lama v_jadwal (pola dasar) ============
do $do$
begin
  if to_regclass('public.v_jadwal_base') is null then
    execute $v$
create view public.v_jadwal_base as
 WITH cx AS (
         SELECT a.cm AS cur_mon,
            a.cm + 7 AS next_mon,
            a.cm + 13 AS next_end
           FROM ( SELECT (now() AT TIME ZONE 'Asia/Jakarta'::text)::date - (EXTRACT(isodow FROM (now() AT TIME ZONE 'Asia/Jakarta'::text)::date)::integer - 1) AS cm) a
        ), j AS (
         SELECT jadwal.id,
            jadwal.zona,
            pb_norm(jadwal.zona) AS zk,
            upper(btrim(jadwal.minggu)) AS mg,
            jadwal.tanggal,
            COALESCE(jadwal.mobil, 0) AS mobil,
            COALESCE(jadwal.interval_hari, 0) <= 0 AS auto,
                CASE
                    WHEN COALESCE(jadwal.interval_hari, 0) > 0 THEN jadwal.interval_hari
                    WHEN upper(jadwal.minggu) ~~ '%PRIORITAS%'::text THEN 7
                    WHEN upper(jadwal.minggu) ~~ '%MINGGU%'::text THEN 14
                    ELSE 0
                END AS step0
           FROM jadwal
        ), cnt AS (
         SELECT j.zk,
            j.mg,
            count(*) AS n
           FROM j
          WHERE j.auto AND j.step0 > 0
          GROUP BY j.zk, j.mg
        ), j2 AS (
         SELECT j.id,
            j.zona,
            j.zk,
            j.mg,
            j.tanggal,
            j.mobil,
            j.auto,
            j.step0,
                CASE
                    WHEN j.auto AND j.step0 > 0 AND COALESCE(cnt.n, 1::bigint) > 1 THEN j.step0 * cnt.n
                    ELSE j.step0::bigint
                END::integer AS step
           FROM j
             LEFT JOIN cnt USING (zk, mg)
        ), j3 AS (
         SELECT j2.id,
            j2.zona,
            j2.zk,
            j2.mg,
            j2.tanggal,
            j2.mobil,
            j2.auto,
            j2.step0,
            j2.step,
            cx.cur_mon,
            cx.next_mon,
            cx.next_end,
                CASE
                    WHEN j2.step > 0 THEN j2.tanggal + ceil((cx.next_mon - j2.tanggal)::numeric / j2.step::numeric)::integer * j2.step
                    ELSE NULL::date
                END AS nx
           FROM j2
             CROSS JOIN cx
        ), j4 AS (
         SELECT j3.id,
            j3.zona,
            j3.zk,
            j3.mg,
            j3.tanggal,
            j3.mobil,
            j3.auto,
            j3.step0,
            j3.step,
            j3.cur_mon,
            j3.next_mon,
            j3.next_end,
            j3.nx,
                CASE
                    WHEN j3.step > 0 AND j3.nx <= (j3.next_mon + 55) THEN j3.nx
                    ELSE j3.tanggal
                END AS d_eff,
            j3.step <= 0 OR j3.nx IS NOT NULL AND j3.nx <= j3.next_end AS inweek
           FROM j3
        )
 SELECT id,
    zona,
    zk,
    mg,
    tanggal,
    mobil,
    step,
    auto,
    nx,
    d_eff,
    inweek,
        CASE
            WHEN COALESCE(setting('week_mode'::text) #>> '{}'::text[], 'AUTO'::text) = 'MANUAL'::text THEN jsonb_array_length(COALESCE(setting('week_sel'::text), '[]'::jsonb)) = 0 OR jsonb_exists(setting('week_sel'::text), mg)
            ELSE inweek
        END AS act
   FROM j4
$v$;
  end if;
end
$do$;

-- ============ 3. v_jadwal = pola dasar + perubahan (dipakai semua fungsi lama, nama & kolom tetap) ============
create or replace view public.v_jadwal as
select b.id, b.zona, b.zk, b.mg, b.tanggal,
       coalesce(e.mobil, b.mobil)::integer as mobil,
       b.step, b.auto, b.nx,
       coalesce(e.d_eff, b.d_eff) as d_eff,
       coalesce(e.inweek, b.inweek) as inweek,
       case when coalesce(setting('week_mode'::text) #>> '{}'::text[], 'AUTO'::text) = 'MANUAL'::text
            then jsonb_array_length(coalesce(setting('week_sel'::text), '[]'::jsonb)) = 0 or jsonb_exists(setting('week_sel'::text), b.mg)
            else coalesce(e.inweek, b.inweek) end as act
from public.v_jadwal_base b
cross join lateral (select ((now() at time zone 'Asia/Jakarta')::date - (extract(isodow from (now() at time zone 'Asia/Jakarta')::date)::int - 1)) + 7 as next_mon) cx
left join lateral (
  select c.eff as d_eff, c.mob as mobil, (b.step <= 0 or c.eff <= cx.next_mon + 6) as inweek
  from (
    select case when o.id is null then k.asal when o.tgl is null then null else o.tgl end as eff,
           case when o.id is not null and o.mobil > 0 then o.mobil else b.mobil end as mob
    from (select case when b.step > 0 then b.nx + g * b.step else b.tanggal end as asal
          from generate_series(0, case when b.step > 0 then 3 else 0 end) g) k
    left join public.jadwal_ovr o on o.zk = b.zk and o.asal = k.asal
  ) c
  where c.eff is not null and c.eff >= cx.next_mon
    and exists (select 1 from (select case when b.step > 0 then b.nx + g2 * b.step else b.tanggal end as asal
                               from generate_series(0, case when b.step > 0 then 3 else 0 end) g2) k2
                join public.jadwal_ovr o2 on o2.zk = b.zk and o2.asal = k2.asal)
  order by c.eff
  limit 1
) e on true;

-- ============ 4. fungsi dalam ============
-- kemunculan jadwal (sesudah perubahan) pada rentang tanggal; baris d IS NULL = zona dihapus dari jadwal pada tanggal asal
create or replace function public.jadwal_occ(p_from date, p_to date)
returns table(id bigint, zk text, zona text, mg text, st integer, m integer, asal date, d date, ket text, ov boolean)
language sql stable security definer set search_path = public as $$
  with o0 as (
    select b.id, b.zk, b.zona, b.mg, b.mobil m, b.step st,
           (case when b.step > 0 then b.tanggal + g * b.step else b.tanggal end) a
    from v_jadwal_base b, lateral generate_series(
      case when b.step > 0 then ceil((p_from - 35 - b.tanggal)::numeric / b.step)::int else 0 end,
      case when b.step > 0 then floor((p_to + 56 - b.tanggal)::numeric / b.step)::int else 0 end) g)
  select o0.id, o0.zk, o0.zona, o0.mg, o0.st,
         case when x.id is not null and x.mobil > 0 then x.mobil else o0.m end,
         o0.a, case when x.id is null then o0.a else x.tgl end, coalesce(x.ket, ''), x.id is not null
  from o0 left join jadwal_ovr x on x.zk = o0.zk and x.asal = o0.a
  where o0.st <= 0
     or (case when x.id is null then o0.a else x.tgl end) between p_from and p_to
     or (x.id is not null and x.tgl is null and o0.a between p_from and p_to)
$$;

-- urutan mobil dalam satu hari: yang punya nomor mobil menempati nomornya, sisanya mengisi slot kosong pertama
create or replace function public.jadwal_slot_order(p_zks text[], p_ms int[])
returns text[] language plpgsql immutable set search_path = public as $$
declare slots text[] := '{}'; n int := coalesce(array_length(p_zks, 1), 0); i int; k int;
begin
  for i in 1..n loop
    if p_ms[i] > 0 then
      while coalesce(array_length(slots, 1), 0) < p_ms[i] loop slots := array_append(slots, ''); end loop;
      if slots[p_ms[i]] = '' then slots[p_ms[i]] := p_zks[i]; end if;
    end if;
  end loop;
  for i in 1..n loop
    if p_ms[i] > 0 and slots[p_ms[i]] = p_zks[i] then continue; end if;
    k := 1;
    while k <= coalesce(array_length(slots, 1), 0) and slots[k] <> '' loop k := k + 1; end loop;
    if k > coalesce(array_length(slots, 1), 0) then slots := array_append(slots, p_zks[i]); else slots[k] := p_zks[i]; end if;
  end loop;
  return slots;
end $$;

-- ============ 5. jadwal_core: membaca perubahan, libur, zona dihapus ============
create or replace function public.jadwal_core(p_adm boolean, p_cabs text[])
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_tdy date := (now() at time zone 'Asia/Jakarta')::date; v_cur date; v_nm date; v_ne date;
  v_manual boolean; v_sel jsonb; v_opts jsonb; v_al jsonb; v_sellist jsonb; v_wall boolean; v_weeks jsonb; v_noj text;
  v_csvc jsonb; v_excl jsonb; v_ents jsonb; v_zch jsonb; v_pbd jsonb; v_days jsonb := '[]'::jsonb;
  v_ovr jsonb; v_hapus jsonb; v_libur jsonb;
  r record; slots text[]; v_res jsonb;
begin
  v_cur := v_tdy - (extract(isodow from v_tdy)::int - 1); v_nm := v_cur + 7; v_ne := v_cur + 13;
  v_noj := coalesce(setting('noj') #>> '{}', '(TANPA JADWAL)');
  v_manual := coalesce(setting('week_mode') #>> '{}', 'AUTO') = 'MANUAL';
  v_sel := coalesce(setting('week_sel'), '[]'::jsonb);
  v_csvc := coalesce(setting('csv_cabs'), '["GRS","MLG"]'::jsonb); v_excl := coalesce(setting('excl_items'), '[]'::jsonb);
  select jsonb_agg(mg order by fid) into v_opts from (select mg, min(id) fid from v_jadwal group by mg) x;
  v_opts := coalesce(v_opts, '[]'::jsonb) || to_jsonb(v_noj);
  select coalesce(jsonb_agg(mg order by fid), '[]'::jsonb) into v_al from (select mg, min(id) fid from v_jadwal where inweek group by mg) x;
  select coalesce(jsonb_agg(e order by nn), '[]'::jsonb) into v_sellist from jsonb_array_elements_text(v_sel) with ordinality as t(e, nn) where jsonb_exists(v_opts, e);
  v_wall := v_manual and (jsonb_array_length(v_sellist) = 0 or jsonb_array_length(v_sellist) = jsonb_array_length(v_opts));
  v_weeks := case when not v_manual then v_al when v_wall then '[]'::jsonb else v_sellist end;

  -- entri jadwal: kemunculan tiap baris pola (sudah ditambah perubahan) di minggu berjalan + minggu depan; satu zona satu tanggal per minggu
  with o as (select * from jadwal_occ(v_cur, v_ne) where d is not null),
  dd as (select distinct on (zk, d) * from o order by zk, d, id),
  dm as (select dd.*, (d - (extract(isodow from d)::int - 1)) mon from dd),
  pk as (select distinct on (zk, mon) * from dm order by zk, mon, st desc, d)
  select coalesce(jsonb_agg(jsonb_build_object('zk', zk, 'd', d::text, 'm', m, 'st', st, 'mon', mon::text, 'id', id,
           'asal', asal::text, 'ket', ket,
           'act', case when v_manual then (jsonb_array_length(v_sellist) = 0 or jsonb_exists(v_sellist, mg))
                       else (st <= 0 or d between v_nm and v_ne) end) order by id, d), '[]'::jsonb)
  into v_ents from pk;

  select coalesce(jsonb_object_agg(zk || '|' || mon, d), '{}'::jsonb) into v_zch
    from jsonb_to_recordset(v_ents) as e(zk text, d text, mon text);
  select coalesce(jsonb_object_agg(zk, coalesce(df, f)), '{}'::jsonb) into v_pbd from (
    select zk, min(d) f, min(d) filter (where mon::date > v_cur) df
    from jsonb_to_recordset(v_ents) as e(zk text, d text, mon text, act boolean) where act group by zk) x;

  -- kolom per hari: urutan = nomor mobil
  for r in select d, array_agg(zk order by id) zks, array_agg(m order by id) ms
           from jsonb_to_recordset(v_ents) as e(zk text, d text, m int, id bigint) group by d order by d loop
    slots := jadwal_slot_order(r.zks, r.ms);
    v_days := v_days || jsonb_build_array(jsonb_build_object('d', r.d, 'k', to_jsonb(coalesce(slots, '{}'::text[]))));
  end loop;

  -- perubahan: tanggal asal & keterangan per (tanggal|zona), zona yang dihapus, tanggal libur
  select coalesce(jsonb_object_agg(e.d || '|' || e.zk, jsonb_build_object('from', e.asal, 'ket', coalesce(e.ket, ''))), '{}'::jsonb) into v_ovr
    from jsonb_to_recordset(v_ents) as e(zk text, d text, asal text, ket text) where e.asal <> e.d or coalesce(e.ket, '') <> '';
  select coalesce(jsonb_agg(jsonb_build_object('zk', x.zk, 'z', x.zona, 'asal', x.asal::text, 'ket', x.ket) order by x.asal, x.zona), '[]'::jsonb) into v_hapus
    from jadwal_occ(v_cur, v_ne) x where x.d is null and x.asal between v_cur and v_ne;
  select coalesce(jsonb_object_agg(l.tanggal::text, l.ket), '{}'::jsonb) into v_libur
    from jadwal_libur l where l.tanggal between v_cur - 7 and v_ne + 7;

  -- toko per zona: PB input web + PB CSV (cabang CSV yang belum input lewat web) + PB manual
  with
  zon as (select upper(btrim(kode)) kode, nullif(btrim(zona), '') zona, nullif(btrim(toko), '') toko from toko_zona),
  bs as (select upper(btrim(kode)) kode, coalesce(btrim(bas), '') bas from bas),
  tp as (select id, upper(btrim(kode)) kode, upper(btrim(cab)) cab, btrim(toko) toko, pb_norm(deskripsi) dn from toko_per_item
         where nullif(btrim(kode), '') is not null and nullif(btrim(deskripsi), '') is not null and (p_adm or upper(btrim(cab)) = any(p_cabs))),
  tp1 as (select distinct on (kode) kode, cab, toko from tp order by kode, id),
  tpk as (select distinct on (kode, dn) kode, dn from tp order by kode, dn, id),
  pin as (select upper(btrim(kode)) kode, pb_norm(deskripsi) dn, max(pb_final) v from pb where sumber in ('WEB', 'AUTO') group by 1, 2),
  b0 as (select t1.kode, t1.cab, t1.toko t, coalesce(sum(pin.v), 0) pb from tp1 t1
         left join tpk k on k.kode = t1.kode left join pin on pin.kode = k.kode and pin.dn = k.dn group by t1.kode, t1.cab, t1.toko),
  sysc as (select distinct cab from b0 where pb > 0),
  cv as (select p.id, upper(btrim(p.cab)) cab, upper(btrim(p.kode)) kode, p.pb_final fn from pb p
         where p.sumber = 'CSV' and jsonb_exists(v_csvc, upper(btrim(p.cab))) and upper(btrim(p.cab)) not in (select cab from sysc)
           and (p_adm or upper(btrim(p.cab)) = any(p_cabs))
           and not (jsonb_exists(v_excl, pb_norm(p.deskripsi)) or (coalesce(p.plu, '') <> '' and jsonb_exists(v_excl, btrim(p.plu))))),
  cv1 as (select kode, (array_agg(cab order by id))[1] cab, sum(fn) pb from cv group by kode),
  mn as (select p.id, p.tgl, upper(btrim(p.cab)) cab, upper(btrim(p.kode)) kode, btrim(p.toko) toko, nullif(btrim(p.zona), '') mz, p.pb_final q
         from pb p where p.sumber = 'MANUAL' and p.pb_final > 0 and (p_adm or upper(btrim(p.cab)) = any(p_cabs))),
  mn1 as (select kode, (array_agg(cab order by tgl, id))[1] cab, (array_agg(toko order by tgl, id))[1] toko, sum(q) pb,
                 (array_agg(mz order by tgl desc, id desc) filter (where mz is not null))[1] mz from mn group by kode),
  ks as (select kode from b0 union select kode from cv1 union select kode from mn1),
  st as (
    select ks.kode,
      case when b0.kode is not null then b0.t when cv1.kode is not null then coalesce(z.toko, ks.kode) else mn1.toko end t,
      case when mn1.mz is not null then pb_norm(mn1.mz) else pb_norm(z.zona) end zk,
      coalesce(b0.pb, 0) + coalesce(cv1.pb, 0) + coalesce(mn1.pb, 0) pb,
      case when b0.kode is not null or cv1.kode is not null then 1 else 0 end act,
      case when b0.kode is not null then b0.cab when cv1.kode is not null then cv1.cab else mn1.cab end cab
    from ks left join b0 on b0.kode = ks.kode left join cv1 on cv1.kode = ks.kode left join mn1 on mn1.kode = ks.kode left join zon z on z.kode = ks.kode),
  jl as (select zk, (array_agg(zona order by id))[1] z from v_jadwal group by zk),
  tl as (select pb_norm(zona) zk, min(zona) z from zon where zona is not null group by 1
         union all select pb_norm(mz), min(mz) from mn where mz is not null group by 1),
  tl1 as (select zk, min(z) z from tl group by zk),
  lab as (select s.zk, coalesce(jl.z, tl1.z, s.zk) z from (select distinct zk from st where zk <> '') s left join jl on jl.zk = s.zk left join tl1 on tl1.zk = s.zk),
  zs as (select st.zk, jsonb_agg(jsonb_build_array(st.kode, coalesce(st.t, ''), coalesce(bs.bas, ''), st.pb, coalesce(st.cab, '')) order by st.kode collate "C") arr
         from st left join bs on bs.kode = st.kode where st.zk <> '' group by st.zk),
  zt as (select st.zk, jsonb_build_array(lab.z, sum(st.act), sum(st.pb)) v from st join lab on lab.zk = st.zk where st.zk <> '' group by st.zk, lab.z),
  ag1 as (select zk, coalesce(cab, '') cab, jsonb_build_object('n', sum(act), 'np', count(*) filter (where pb > 0), 'pb', sum(pb)) v from st where zk <> '' group by zk, coalesce(cab, '')),
  ag as (select zk, jsonb_object_agg(cab, v) o from ag1 group by zk)
  select jsonb_build_object(
    'updated', to_char(now() at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI'), 'sel', v_weeks,
    'zst', (select coalesce(jsonb_object_agg(zk, arr), '{}'::jsonb) from zs),
    'ztot', (select coalesce(jsonb_object_agg(zk, v), '{}'::jsonb) from zt),
    'zpbd', v_pbd, 'days', v_days,
    'agg', (select coalesce(jsonb_object_agg(zk, o), '{}'::jsonb) from ag),
    'zlab', (select coalesce(jsonb_object_agg(zk, z), '{}'::jsonb) from jl),
    'zch', v_zch, 'ovr', v_ovr, 'hapus', v_hapus, 'libur', v_libur) into v_res;
  return v_res;
end $function$;

-- ============ 6. outbound_core: kolom KET, zona dipindah, zona dihapus ============
create or replace function public.outbound_core(p_p jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_tdy date := (now() at time zone 'Asia/Jakarta')::date; v_nm date; v_j jsonb; v_sd text; v_res jsonb;
  v_names jsonb := coalesce(setting('cab_names'), '{}'::jsonb);
begin
  v_nm := (v_tdy - (extract(isodow from v_tdy)::int - 1)) + 7;
  v_j := jadwal_core(true, '{}'::text[]);
  v_sd := coalesce(setting('stockdc_upd') #>> '{}', setting('data_upd') #>> '{}', to_char(v_tdy, 'YYYY-MM-DD'));
  with
  r as (select x->>'cab' cab, x->>'kode' kode, x->>'ds' ds, coalesce(x->>'plu', '') plu, (x->>'fn')::numeric fn, x->>'jd' jd,
               coalesce(x->>'zn', '') zn, coalesce((x->>'ord')::numeric, 0) ord, pb_norm(x->>'ds') k, pb_norm(x->>'zn') zk
        from jsonb_array_elements(p_p->'rows') x
        where coalesce(x->>'why', '') = '' and coalesce((x->>'fn')::numeric, 0) > 0 and coalesce(x->>'jd', '') <> ''),
  dts as (select jd, (row_number() over (order by jd) - 1)::int idx from (select distinct jd from r) q),
  it as (select k, (array_agg(ds order by ord))[1] ds, coalesce((array_agg(plu order by ord) filter (where plu <> ''))[1], '') plu,
                min(ord) fo, sum(fn) t from r group by k),
  sd as (select it.k, coalesce((select s.stok_akh from stock_dc s where it.plu <> '' and btrim(s.plu) = it.plu limit 1),
                               (select s.stok_akh from stock_dc s where pb_norm(s.description) = it.k limit 1), 0) st from it),
  vv as (select it.k, dts.idx, coalesce(sum(r.fn), 0) v from it cross join dts left join r on r.k = it.k and r.jd = dts.jd group by it.k, dts.idx),
  sl as (select dy->>'d' d, kk.zk, kk.idx::int idx
         from jsonb_array_elements(v_j->'days') dy, jsonb_array_elements_text(dy->'k') with ordinality as kk(zk, idx)),
  zr as (select jd, zk, min(zn) zn, sum(fn) pb, count(distinct kode) np from r group by jd, zk),
  zz as (select zr.jd, zr.zk, zr.zn, zr.pb, zr.np, coalesce(sl.idx, 999) idx,
                coalesce((v_j->'ztot'->zr.zk->>1)::numeric, zr.np) n,
                -- CABANG = cabang dengan jumlah toko terbanyak di zona tsb (seri: urut nama)
                (select coalesce(v_names->>q.cab, q.cab) from (
                   select t->>4 cab, count(*) c
                   from jsonb_array_elements(coalesce(v_j->'zst'->zr.zk, '[]'::jsonb)) t where coalesce(t->>4, '') <> ''
                   group by t->>4 order by count(*) desc, coalesce(v_names->>(t->>4), t->>4) limit 1) q) nama,
                (select z.tipe_kiriman from zona z where pb_norm(z.zona) = zr.zk limit 1) jarak,
                (select z.area from zona z where pb_norm(z.zona) = zr.zk limit 1) area,
                coalesce(v_j->'ovr'->(zr.jd || '|' || zr.zk)->>'ket', '') ket,
                coalesce(v_j->'ovr'->(zr.jd || '|' || zr.zk)->>'from', '') frm
         from zr left join sl on sl.d = zr.jd and sl.zk = zr.zk),
  -- zona yang dihapus dari jadwal minggu depan (tetap ditampilkan merah, tidak ikut total)
  dz as (select h->>'asal' jd, h->>'zk' zk, coalesce(nullif(h->>'z', ''), h->>'zk') zn,
                coalesce((v_j->'ztot'->(h->>'zk')->>1)::numeric, 0) n,
                coalesce((v_j->'ztot'->(h->>'zk')->>2)::numeric, 0) pb,
                (select count(*) from jsonb_array_elements(coalesce(v_j->'zst'->(h->>'zk'), '[]'::jsonb)) t where (t->>3)::numeric > 0) np,
                (select coalesce(v_names->>q.cab, q.cab) from (
                   select t->>4 cab, count(*) c
                   from jsonb_array_elements(coalesce(v_j->'zst'->(h->>'zk'), '[]'::jsonb)) t where coalesce(t->>4, '') <> ''
                   group by t->>4 order by count(*) desc, coalesce(v_names->>(t->>4), t->>4) limit 1) q) nama,
                (select z.tipe_kiriman from zona z where pb_norm(z.zona) = (h->>'zk') limit 1) jarak,
                (select z.area from zona z where pb_norm(z.zona) = (h->>'zk') limit 1) area,
                case when coalesce(h->>'ket', '') = '' then 'ZONA DI HAPUS' else (h->>'ket') || ' ( ZONA DI HAPUS )' end ket
         from jsonb_array_elements(coalesce(v_j->'hapus', '[]'::jsonb)) h
         where (h->>'asal')::date between v_nm and v_nm + 6),
  al as (
    select jd, idx, zn, jsonb_build_object('nama', coalesce(nama, ''), 'jd', jd, 'zn', zn, 'n', n, 'pb', pb, 'np', np,
             'avg', case when np > 0 then pb / np else 0 end, 'jarak', coalesce(jarak, ''), 'area', coalesce(area, ''),
             'ket', ket, 'mv', (frm <> '' and frm <> jd), 'from', frm) o
    from zz
    union all
    select jd, 998, zn, jsonb_build_object('nama', coalesce(nama, ''), 'jd', jd, 'zn', zn, 'n', n, 'pb', pb, 'np', np,
             'avg', case when np > 0 then pb / np else 0 end, 'jarak', coalesce(jarak, ''), 'area', coalesce(area, ''),
             'ket', ket, 'del', true)
    from dz)
  select jsonb_build_object(
    'title', week_title(v_nm), 'stockDate', v_sd, 'bad', jsonb_array_length(coalesce(p_p->'bad', '[]'::jsonb)),
    'updated', to_char(now() at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI'),
    'dates', (select coalesce(jsonb_agg(jd order by jd), '[]'::jsonb) from dts),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('plu', it.plu, 'ds', it.ds, 'stock', sd.st,
                'pb', (select jsonb_agg(vv.v order by vv.idx) from vv where vv.k = it.k), 'tot', it.t) order by it.t desc, it.fo), '[]'::jsonb)
              from it join sd on sd.k = it.k),
    'zones', (select coalesce(jsonb_agg(o order by jd, idx, zn), '[]'::jsonb) from al))
  into v_res;
  return v_res;
end $function$;

-- ============ 7. sinkron tanggal kirim PB yang disimpan (toko mingguan & zona T) ============
-- Tanpa ini, memindahkan zona T / zona toko mingguan ke hari lain di minggu yang sama membuat PB-nya
-- dianggap "PB minggu lalu" (ikut menambah STOCK). Hanya baris dalam minggu tujuan yang sama yang disesuaikan.
create or replace function public.jadwal_resync_kirim()
returns integer language plpgsql security definer set search_path = public as $$
declare n1 int := 0; n2 int := 0; v_t date;
begin
  perform set_config('app.zt_kirim', '', true);
  with t as (select upper(btrim(z.kode)) kode, tgl_kirim_zona(z.zona) tgt
             from toko_zona z where is_toko_mingguan(z.kode) and nullif(btrim(z.zona), '') is not null)
  update pb p set tgl_kirim = t.tgt from t
  where upper(btrim(p.kode)) = t.kode and p.sumber is distinct from 'MANUAL' and t.tgt is not null
    and p.tgl_kirim is not null and p.tgl_kirim <> t.tgt
    and p.tgl_kirim between t.tgt - (extract(isodow from t.tgt)::int - 1) and t.tgt - (extract(isodow from t.tgt)::int - 1) + 6;
  get diagnostics n1 = row_count;
  v_t := zt_target();
  if v_t is not null then
    update pb p set tgl_kirim = v_t
    where not is_toko_mingguan(p.kode) and p.tgl_kirim is not null and p.tgl_kirim <> v_t
      and p.tgl_kirim between v_t - (extract(isodow from v_t)::int - 1) and v_t - (extract(isodow from v_t)::int - 1) + 6
      and upper(btrim(coalesce(nullif(btrim(p.zona), ''),
            (select t.zona from toko_zona t where upper(btrim(t.kode)) = upper(btrim(p.kode)) limit 1), ''))) = 'T';
    get diagnostics n2 = row_count;
  end if;
  return n1 + n2;
end $$;

-- ============ 8. fungsi untuk halaman Setting (hanya administrator) ============
-- papan jadwal satu minggu (mulai minggu depan; minggu berjalan & lewat sudah dibekukan)
create or replace function public.jadwal_edit_get(p_mon date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tdy date := (now() at time zone 'Asia/Jakarta')::date; v_cur date; v_nm date; v_mon date;
  v_core jsonb; v_names jsonb := coalesce(setting('cab_names'), '{}'::jsonb); v_zi jsonb;
  v_days jsonb := '[]'::jsonb; v_items jsonb; v_hapus jsonb; v_bebas jsonb; v_tanpa jsonb; v_libur jsonb;
  i int; v_d date; zks text[]; ms int[]; slots text[];
begin
  if not is_admin() then raise exception 'Hanya administrator.'; end if;
  v_cur := v_tdy - (extract(isodow from v_tdy)::int - 1); v_nm := v_cur + 7;
  v_mon := coalesce(p_mon, v_nm); v_mon := v_mon - (extract(isodow from v_mon)::int - 1);
  if v_mon < v_nm then v_mon := v_nm; end if;
  v_core := jadwal_core(true, '{}'::text[]);

  -- info per zona: jumlah toko, toko yang sudah PB, total PB, cabang dengan toko terbanyak
  select coalesce(jsonb_object_agg(x.zk, jsonb_build_object('z', x.z, 'n', x.n, 'np', x.np, 'pb', x.pb, 'cab', coalesce(x.cab, ''))), '{}'::jsonb) into v_zi
  from (select t.key zk, t.value->>0 z, coalesce((t.value->>1)::numeric, 0) n, coalesce((t.value->>2)::numeric, 0) pb,
          (select count(*) from jsonb_array_elements(coalesce(v_core->'zst'->t.key, '[]'::jsonb)) s where (s->>3)::numeric > 0) np,
          (select coalesce(v_names->>q.cab, q.cab) from (
             select s->>4 cab, count(*) c from jsonb_array_elements(coalesce(v_core->'zst'->t.key, '[]'::jsonb)) s
             where coalesce(s->>4, '') <> '' group by s->>4 order by count(*) desc, coalesce(v_names->>(s->>4), s->>4) limit 1) q) cab
        from jsonb_each(v_core->'ztot') t) x;

  for i in 0..6 loop
    v_d := v_mon + i;
    select coalesce(array_agg(p.zk order by p.id), '{}'), coalesce(array_agg(p.m order by p.id), '{}') into zks, ms
      from (select distinct on (o.zk) o.* from jadwal_occ(v_mon, v_mon + 6) o where o.d is not null and o.d between v_mon and v_mon + 6
            order by o.zk, o.st desc, o.d) p where p.d = v_d;
    slots := case when coalesce(array_length(zks, 1), 0) > 0 then jadwal_slot_order(zks, ms) else '{}' end;
    select coalesce(jsonb_agg(jsonb_build_object(
             'zk', s.zk, 'z', coalesce(v_zi->s.zk->>'z', p.zona), 'pos', s.idx, 'asal', p.asal::text, 'mv', p.asal <> p.d, 'ov', p.ov, 'ket', p.ket,
             'n', coalesce((v_zi->s.zk->>'n')::numeric, 0), 'np', coalesce((v_zi->s.zk->>'np')::numeric, 0), 'pb', coalesce((v_zi->s.zk->>'pb')::numeric, 0),
             'cab', coalesce(v_zi->s.zk->>'cab', ''), 'jarak', coalesce(zn.tipe_kiriman, ''), 'area', coalesce(zn.area, ''), 'nama', coalesce(zn.nama_zona, ''),
             'mg', p.mg) order by s.idx), '[]'::jsonb)
      into v_items
      from unnest(slots) with ordinality s(zk, idx)
      join (select distinct on (o.zk) o.* from jadwal_occ(v_mon, v_mon + 6) o where o.d is not null and o.d between v_mon and v_mon + 6
            order by o.zk, o.st desc, o.d) p on p.zk = s.zk and p.d = v_d
      left join zona zn on pb_norm(zn.zona) = s.zk
      where s.zk <> '';
    v_days := v_days || jsonb_build_array(jsonb_build_object('d', v_d::text,
              'libur', (select l.ket from jadwal_libur l where l.tanggal = v_d), 'isLibur', exists (select 1 from jadwal_libur l where l.tanggal = v_d),
              'items', v_items));
  end loop;

  -- zona yang dihapus dari minggu ini
  select coalesce(jsonb_agg(jsonb_build_object('zk', o.zk, 'z', coalesce(v_zi->o.zk->>'z', o.zona), 'asal', o.asal::text, 'ket', o.ket,
           'n', coalesce((v_zi->o.zk->>'n')::numeric, 0), 'pb', coalesce((v_zi->o.zk->>'pb')::numeric, 0),
           'cab', coalesce(v_zi->o.zk->>'cab', ''), 'jarak', coalesce(zn.tipe_kiriman, ''), 'area', coalesce(zn.area, '')) order by o.asal, o.zona), '[]'::jsonb)
    into v_hapus
    from jadwal_occ(v_mon, v_mon + 6) o left join zona zn on pb_norm(zn.zona) = o.zk
    where o.d is null and o.asal between v_mon and v_mon + 6;

  -- zona yang punya pola tetapi tidak kirim minggu ini (bisa ditarik ke minggu ini)
  select coalesce(jsonb_agg(jsonb_build_object('zk', q.zk, 'z', coalesce(v_zi->q.zk->>'z', q.z), 'mg', q.mg, 'asal', q.na::text,
           'n', coalesce((v_zi->q.zk->>'n')::numeric, 0), 'pb', coalesce((v_zi->q.zk->>'pb')::numeric, 0)) order by q.z), '[]'::jsonb)
    into v_bebas
    from (select b.zk, min(b.zona) z, min(b.mg) mg,
                 min(case when b.step > 0 then b.tanggal + ceil((v_mon + 7 - b.tanggal)::numeric / b.step)::int * b.step else b.tanggal end) na
          from v_jadwal_base b group by b.zk) q
    where not exists (select 1 from jadwal_occ(v_mon, v_mon + 6) o where o.zk = q.zk and o.d between v_mon and v_mon + 6)
      and not exists (select 1 from jadwal_occ(v_mon, v_mon + 6) o where o.zk = q.zk and o.d is null and o.asal between v_mon and v_mon + 6);

  -- zona punya toko tetapi tidak punya pola sama sekali
  select coalesce(jsonb_agg(jsonb_build_object('zk', t.key, 'z', t.value->>0, 'n', coalesce((t.value->>1)::numeric, 0), 'pb', coalesce((t.value->>2)::numeric, 0)) order by t.value->>0), '[]'::jsonb)
    into v_tanpa
    from jsonb_each(v_core->'ztot') t
    where (coalesce((t.value->>1)::numeric, 0) > 0 or coalesce((t.value->>2)::numeric, 0) > 0)
      and not exists (select 1 from v_jadwal_base b where b.zk = t.key);

  return jsonb_build_object('today', v_tdy::text, 'nm', v_nm::text, 'mon', v_mon::text, 'days', v_days,
                            'hapus', v_hapus, 'bebas', v_bebas, 'tanpa', v_tanpa, 'updated', v_core->>'updated');
end $$;

-- simpan perubahan: [{op:'set',zk,zona,asal,tgl|null,mobil,ket} | {op:'reset',zk,asal} | {op:'libur',tgl,ket,on} | {op:'zona',zona,nama,area,tipe}]
create or replace function public.jadwal_edit_apply(p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_tdy date := (now() at time zone 'Asia/Jakarta')::date; v_cur date; v_nm date;
  o jsonb; v_op text; v_zk text; v_zn text; v_asal date; v_tgl date; v_mob int; v_ket text; v_n int := 0; v_old date; v_ex boolean;
begin
  if not is_admin() then raise exception 'Hanya administrator.'; end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 then return jsonb_build_object('ok', true, 'n', 0); end if;
  perform pg_advisory_xact_lock(hashtext('jadwal_edit'));
  v_cur := v_tdy - (extract(isodow from v_tdy)::int - 1); v_nm := v_cur + 7;
  for o in select * from jsonb_array_elements(p_ops) loop
    v_op := o->>'op';
    if v_op = 'set' then
      v_zk := pb_norm(o->>'zk'); v_zn := left(btrim(coalesce(nullif(o->>'zona', ''), o->>'zk')), 20);
      v_asal := (o->>'asal')::date; v_tgl := nullif(o->>'tgl', '')::date;
      v_mob := greatest(0, coalesce(nullif(o->>'mobil', '')::int, 0)); v_ket := left(btrim(coalesce(o->>'ket', '')), 80);
      if v_zk = '' then raise exception 'Kode zona kosong.'; end if;
      if v_asal < v_nm then raise exception 'Minggu berjalan sudah dibekukan, jadwalnya tidak bisa diubah (zona %, tanggal %).', v_zn, v_asal; end if;
      if not exists (select 1 from v_jadwal_base b where b.zk = v_zk and
            ((b.step > 0 and (v_asal - b.tanggal) % b.step = 0) or (b.step <= 0 and b.tanggal = v_asal))) then
        raise exception 'Jadwal dasar zona % pada tanggal % tidak ditemukan (pola sudah berubah). Muat ulang halaman.', v_zn, v_asal; end if;
      if v_tgl is not null then
        if v_tgl < v_nm then raise exception 'Tanggal tujuan % sudah lewat atau masuk minggu berjalan (dibekukan).', v_tgl; end if;
        select x.tgl into v_old from jadwal_ovr x where x.zk = v_zk and x.asal = v_asal;
        if v_tgl is distinct from v_asal and v_tgl is distinct from v_old and exists (select 1 from jadwal_libur l where l.tanggal = v_tgl) then
          raise exception 'Tanggal % libur. Pilih hari lain.', v_tgl; end if;
      end if;
      if v_tgl is not distinct from v_asal and v_mob = 0 and v_ket = '' then
        delete from jadwal_ovr x where x.zk = v_zk and x.asal = v_asal;
      else
        insert into jadwal_ovr (zk, zona, asal, tgl, mobil, ket) values (v_zk, v_zn, v_asal, v_tgl, v_mob, v_ket)
        on conflict (zk, asal) do update set zona = excluded.zona, tgl = excluded.tgl, mobil = excluded.mobil, ket = excluded.ket, updated_at = now();
      end if;
    elsif v_op = 'reset' then
      v_zk := pb_norm(o->>'zk'); v_asal := (o->>'asal')::date;
      if v_asal < v_nm then raise exception 'Minggu berjalan sudah dibekukan.'; end if;
      delete from jadwal_ovr x where x.zk = v_zk and x.asal = v_asal;
    elsif v_op = 'libur' then
      v_tgl := (o->>'tgl')::date; v_ket := left(btrim(coalesce(o->>'ket', '')), 60);
      if v_tgl < v_nm then raise exception 'Hanya tanggal minggu depan dan seterusnya yang bisa diatur libur.'; end if;
      if coalesce((o->>'on')::boolean, true) then
        insert into jadwal_libur (tanggal, ket) values (v_tgl, v_ket) on conflict (tanggal) do update set ket = excluded.ket;
      else
        delete from jadwal_libur where tanggal = v_tgl;
        delete from jadwal_ovr x where x.asal = v_tgl and x.tgl is null and upper(x.ket) like 'LIBUR%';   -- zona yang dihapus karena libur kembali
      end if;
    elsif v_op = 'zona' then
      v_zn := left(upper(btrim(coalesce(o->>'zona', ''))), 20);
      if v_zn = '' then raise exception 'Kode zona kosong.'; end if;
      v_ket := upper(btrim(coalesce(o->>'tipe', '')));
      if v_ket not in ('', 'DEKAT', 'MENENGAH', 'JAUH') then raise exception 'Jarak group harus DEKAT, MENENGAH atau JAUH.'; end if;
      select exists (select 1 from zona z where pb_norm(z.zona) = pb_norm(v_zn)) into v_ex;
      if v_ex then
        update zona z set nama_zona = left(btrim(coalesce(o->>'nama', '')), 60), area = left(btrim(coalesce(o->>'area', '')), 120), tipe_kiriman = nullif(v_ket, '')
          where pb_norm(z.zona) = pb_norm(v_zn);
      else
        insert into zona (zona, nama_zona, area, tipe_kiriman) values (v_zn, left(btrim(coalesce(o->>'nama', '')), 60), left(btrim(coalesce(o->>'area', '')), 120), nullif(v_ket, ''));
      end if;
    else
      raise exception 'Operasi tidak dikenal: %', coalesce(v_op, '(kosong)');
    end if;
    v_n := v_n + 1;
  end loop;
  perform jadwal_resync_kirim();
  begin perform snap_jadwal_core(); exception when others then null; end;   -- arsip jadwal mengikuti perubahan
  return jsonb_build_object('ok', true, 'n', v_n);
end $$;

-- pola dasar (tabel jadwal)
create or replace function public.jadwal_pola_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Hanya administrator.'; end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'z', j.zona, 'mg', upper(btrim(j.minggu)), 'tgl', j.tanggal::text, 'mobil', coalesce(j.mobil, 0),
                      'iv', j.interval_hari, 'step', b.step, 'nx', b.nx::text) order by upper(btrim(j.minggu)), j.tanggal, j.mobil, j.id)
                      from jadwal j join v_jadwal_base b on b.id = j.id), '[]'::jsonb),
    'zona', coalesce((select jsonb_agg(jsonb_build_object('z', z.zona, 'nama', coalesce(z.nama_zona, ''), 'area', coalesce(z.area, ''), 'tipe', coalesce(z.tipe_kiriman, '')) order by z.zona) from zona z), '[]'::jsonb));
end $$;

-- [{op:'upsert',id?,zona,minggu,tanggal,mobil,interval_hari?} | {op:'delete',id}]
create or replace function public.jadwal_pola_save(p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o jsonb; v_op text; v_id bigint; v_z text; v_mg text; v_t date; v_m int; v_iv int; v_n int := 0;
begin
  if not is_admin() then raise exception 'Hanya administrator.'; end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 then return jsonb_build_object('ok', true, 'n', 0); end if;
  perform pg_advisory_xact_lock(hashtext('jadwal_edit'));
  for o in select * from jsonb_array_elements(p_ops) loop
    v_op := o->>'op';
    if v_op = 'upsert' then
      v_id := nullif(o->>'id', '')::bigint; v_z := left(upper(btrim(coalesce(o->>'zona', ''))), 20); v_mg := left(upper(btrim(coalesce(o->>'minggu', ''))), 30);
      v_t := (o->>'tanggal')::date; v_m := greatest(0, coalesce(nullif(o->>'mobil', '')::int, 0)); v_iv := nullif(o->>'interval_hari', '')::int;
      if v_z = '' then raise exception 'Zona wajib diisi.'; end if;
      if v_mg = '' then raise exception 'Kelompok (MINGGU 1 / MINGGU 2 / PRIORITAS) wajib diisi.'; end if;
      if v_t is null then raise exception 'Tanggal acuan wajib diisi.'; end if;
      if v_iv is not null and v_iv < 0 then raise exception 'Interval tidak boleh negatif.'; end if;
      if v_id is null then
        insert into jadwal (zona, minggu, tanggal, mobil, interval_hari) values (v_z, v_mg, v_t, v_m, v_iv);
      else
        update jadwal set zona = v_z, minggu = v_mg, tanggal = v_t, mobil = v_m, interval_hari = v_iv where id = v_id;
        if not found then raise exception 'Baris pola tidak ditemukan, muat ulang halaman.'; end if;
      end if;
    elsif v_op = 'delete' then
      delete from jadwal where id = (o->>'id')::bigint;
    else
      raise exception 'Operasi tidak dikenal: %', coalesce(v_op, '(kosong)');
    end if;
    v_n := v_n + 1;
  end loop;
  delete from jadwal_ovr x where not exists (select 1 from v_jadwal_base b where b.zk = x.zk);   -- zona yang polanya dihapus
  perform jadwal_resync_kirim();
  begin perform snap_jadwal_core(); exception when others then null; end;
  return jsonb_build_object('ok', true, 'n', v_n);
end $$;

revoke all on function public.jadwal_occ(date, date) from public, anon, authenticated;
revoke all on function public.jadwal_slot_order(text[], int[]) from public, anon, authenticated;
revoke all on function public.jadwal_resync_kirim() from public, anon, authenticated;
revoke all on function public.jadwal_edit_get(date) from public, anon;
revoke all on function public.jadwal_edit_apply(jsonb) from public, anon;
revoke all on function public.jadwal_pola_get() from public, anon;
revoke all on function public.jadwal_pola_save(jsonb) from public, anon;
grant execute on function public.jadwal_edit_get(date) to authenticated;
grant execute on function public.jadwal_edit_apply(jsonb) to authenticated;
grant execute on function public.jadwal_pola_get() to authenticated;
grant execute on function public.jadwal_pola_save(jsonb) to authenticated;

-- ============ 9. pindahkan pengaturan lama (settings.jadwal_atur) ke tabel baru ============
do $do$
declare v_tdy date := (now() at time zone 'Asia/Jakarta')::date; v_nm date; a jsonb; g jsonb; l jsonb;
begin
  v_nm := (v_tdy - (extract(isodow from v_tdy)::int - 1)) + 7;
  select value into a from settings where key = 'jadwal_atur';
  if a is null or jsonb_typeof(a) <> 'object' then return; end if;
  for g in select * from jsonb_array_elements(case when jsonb_typeof(a->'geser') = 'array' then a->'geser' else '[]'::jsonb end) loop
    continue when coalesce(g->>'from', '') !~ '^\d{4}-\d\d-\d\d$' or coalesce(g->>'to', '') !~ '^\d{4}-\d\d-\d\d$';
    continue when (g->>'from')::date < v_nm or (g->>'to')::date < v_nm;
    continue when not exists (select 1 from v_jadwal_base b where b.zk = pb_norm(g->>'k') and
                 ((b.step > 0 and ((g->>'from')::date - b.tanggal) % b.step = 0) or (b.step <= 0 and b.tanggal = (g->>'from')::date)));
    insert into jadwal_ovr (zk, zona, asal, tgl, mobil, ket)
    values (pb_norm(g->>'k'), left(coalesce(nullif(g->>'z', ''), g->>'k'), 20), (g->>'from')::date, (g->>'to')::date,
            greatest(0, coalesce(nullif(g->>'car', '')::int, 0)), left(coalesce(g->>'ket', ''), 80))
    on conflict (zk, asal) do nothing;
  end loop;
  for l in select * from jsonb_array_elements(case when jsonb_typeof(a->'libur') = 'array' then a->'libur' else '[]'::jsonb end) loop
    continue when coalesce(l->>'d', '') !~ '^\d{4}-\d\d-\d\d$';
    insert into jadwal_libur (tanggal, ket) values ((l->>'d')::date, left(coalesce(l->>'ket', ''), 60)) on conflict (tanggal) do nothing;
  end loop;
  update settings set value = '{"geser":[],"libur":[]}'::jsonb where key = 'jadwal_atur';   -- sudah dipindahkan; mencegah dipasang dua kali
end
$do$;

commit;
