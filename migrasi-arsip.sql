-- PB SAY BREAD: BERSIHKAN ARSIP (Setting > Bersihkan Arsip, hanya administrator)
--   Menampilkan isi arsip (jumlah baris, ukuran, data tertua/terbaru, sebaran per bulan)
--   dan menghapus arsip yang lebih lama dari N bulan (N diatur di Setting, default 2).
--
-- Yang dianggap ARSIP (hanya tabel riwayat; data aktif tidak pernah disentuh):
--   arsip_pb_item        PB per item per minggu (rata-rata PB di PO TAKAKI & Stock DCF)
--   arsip_pb_toko_item   PB zona T & toko mingguan
--   pb_titipan           riwayat PB Titipan (item ikut terhapus lewat ON DELETE CASCADE)
--   arsip_*              tabel lain berawalan "arsip_" ikut terdeteksi otomatis
--
-- Kolom tanggal dicari otomatis (urutan): tgl_kirim, minggu, tanggal, tgl, tgl_data, tgl_arsip,
--   snap_date, tgl_snap, dibuat_at, created_at. Bila salah / tidak ditemukan, tentukan sendiri:
--     insert into settings (key, value) values ('arsip_kolom', '{"arsip_pb_item":"nama_kolom"}')
--     on conflict (key) do update set value = settings.value || excluded.value;
--
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang; tidak menghapus data apa pun.

-- 1) Daftar tabel arsip + kolom tanggalnya ------------------------------------------------------
create or replace function public.arsip_sumber()
returns table (tabel text, label text, kolom text, tipe text)
language sql
stable
security definer
set search_path = public
as $$
  with k(nama, lbl, urut) as (values
         ('arsip_pb_item',      'PB per item (mingguan)',     1),
         ('arsip_pb_toko_item', 'PB zona T & toko mingguan',  2),
         ('pb_titipan',         'PB Titipan',                 3)),
       ov as (select coalesce((select s.value from public.settings s where s.key = 'arsip_kolom'), '{}'::jsonb) as j),
       t as (
         select tb.table_name::text as nama
           from information_schema.tables tb
          where tb.table_schema = 'public'
            and tb.table_type = 'BASE TABLE'
            and (tb.table_name like 'arsip\_%' or tb.table_name in (select nama from k))
       )
  select t.nama,
         coalesce(k.lbl, initcap(replace(substr(t.nama, 7), '_', ' '))),
         c.column_name::text,
         c.data_type::text
    from t
    left join k on k.nama = t.nama
    left join lateral (
      select cc.column_name, cc.data_type
        from information_schema.columns cc
        cross join ov
       where cc.table_schema = 'public'
         and cc.table_name = t.nama
         and cc.data_type in ('date', 'timestamp without time zone', 'timestamp with time zone')
         and (cc.column_name = ov.j ->> t.nama
              or cc.column_name = any (array['tgl_kirim','minggu','tanggal','tgl','tgl_data','tgl_arsip','snap_date','tgl_snap','dibuat_at','created_at']))
       order by (cc.column_name = ov.j ->> t.nama) desc nulls last,
                coalesce(array_position(array['tgl_kirim','minggu','tanggal','tgl','tgl_data','tgl_arsip','snap_date','tgl_snap','dibuat_at','created_at'], cc.column_name::text), 99),
                cc.ordinal_position
       limit 1
    ) c on true
   order by coalesce(k.urut, 100), t.nama;
$$;

-- 2) Ringkasan: berapa banyak, berapa lama, berapa yang melewati batas ---------------------------
create or replace function public.arsip_info(p_bulan int default 2)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r       record;
  v_hari  date  := (now() at time zone 'Asia/Jakarta')::date;
  v_batas date;
  v_ex    text;
  v_out   jsonb := '[]'::jsonb;
  v_tot   bigint;
  v_lw    bigint;
  v_min   date;
  v_max   date;
  v_bln   jsonb;
  v_byte  bigint;
begin
  if not public.is_admin() then raise exception 'Hanya administrator yang boleh melihat arsip.'; end if;
  p_bulan := greatest(1, least(coalesce(p_bulan, 2), 36));
  v_batas := (v_hari - make_interval(months => p_bulan))::date;

  for r in select * from public.arsip_sumber() loop
    v_byte := pg_total_relation_size(format('public.%I', r.tabel)::regclass);
    v_lw := 0; v_min := null; v_max := null; v_bln := '[]'::jsonb;

    if r.kolom is null then
      execute format('select count(*) from public.%I', r.tabel) into v_tot;
    else
      v_ex := case r.tipe
                when 'date'                     then format('%I', r.kolom)
                when 'timestamp with time zone' then format('(%I at time zone ''Asia/Jakarta'')::date', r.kolom)
                else format('%I::date', r.kolom)
              end;
      execute format('select count(*), count(*) filter (where %1$s < $1), min(%1$s), max(%1$s) from public.%2$I', v_ex, r.tabel)
        into v_tot, v_lw, v_min, v_max using v_batas;
      execute format('select coalesce(jsonb_agg(jsonb_build_object(''b'', b, ''n'', n) order by b), ''[]''::jsonb) '
                     'from (select to_char(%1$s, ''YYYY-MM'') as b, count(*) as n from public.%2$I where %1$s is not null group by 1) x',
                     v_ex, r.tabel)
        into v_bln;
    end if;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'tabel', r.tabel, 'label', r.label, 'kolom', r.kolom,
      'total', v_tot, 'lewat', v_lw, 'tertua', v_min, 'terbaru', v_max,
      'bytes', v_byte, 'bulan', v_bln));
  end loop;

  return jsonb_build_object(
    'bulan', p_bulan, 'hari_ini', v_hari, 'batas', v_batas,
    'db_bytes', pg_database_size(current_database()), 'tabel', v_out);
end;
$$;

-- 3) Hapus arsip lama: satu tabel, satu kelompok (maks. p_maks baris) per panggilan ------------------
--    Dipanggil berulang oleh halaman Setting sampai "sisa" = 0, supaya tidak kena batas waktu query (±8 detik).
create or replace function public.arsip_bersihkan(p_bulan int, p_tabel text, p_maks int default 5000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r       record;
  v_batas date;
  v_ex    text;
  v_n     bigint;
  v_sisa  bigint;
  v_maks  int := greatest(100, least(coalesce(p_maks, 5000), 20000));
begin
  if not public.is_admin() then raise exception 'Hanya administrator yang boleh membersihkan arsip.'; end if;
  if p_bulan is null or p_bulan < 1 or p_bulan > 36 then raise exception 'Batas simpan harus antara 1 dan 36 bulan.'; end if;

  select * into r from public.arsip_sumber() s where s.tabel = p_tabel;   -- hanya tabel arsip yang dikenal
  if not found then raise exception 'Tabel % bukan arsip yang dikenal.', p_tabel; end if;
  if r.kolom is null then raise exception 'Tabel % tidak punya kolom tanggal yang dikenali, tidak dibersihkan.', p_tabel; end if;

  v_batas := (((now() at time zone 'Asia/Jakarta')::date) - make_interval(months => p_bulan))::date;
  v_ex := case r.tipe
            when 'date'                     then format('%I', r.kolom)
            when 'timestamp with time zone' then format('(%I at time zone ''Asia/Jakarta'')::date', r.kolom)
            else format('%I::date', r.kolom)
          end;

  execute format('delete from public.%2$I where ctid in (select ctid from public.%2$I where %1$s < $1 limit %3$s)', v_ex, r.tabel, v_maks)
    using v_batas;
  get diagnostics v_n = row_count;

  execute format('select count(*) from public.%2$I where %1$s < $1', v_ex, r.tabel) into v_sisa using v_batas;

  return jsonb_build_object('tabel', r.tabel, 'terhapus', v_n, 'sisa', v_sisa, 'batas', v_batas);
end;
$$;

-- Hanya pengguna login (fungsi sendiri memeriksa is_admin())
revoke all on function public.arsip_sumber()                    from public, anon;
revoke all on function public.arsip_info(int)                   from public, anon;
revoke all on function public.arsip_bersihkan(int, text, int)   from public, anon;
grant execute on function public.arsip_sumber()                  to authenticated;
grant execute on function public.arsip_info(int)                 to authenticated;
grant execute on function public.arsip_bersihkan(int, text, int) to authenticated;

-- Pengaturan (settings.arsip_cfg = {"bulan": 2, "terakhir": {...}}) dibuat otomatis oleh halaman Setting.
