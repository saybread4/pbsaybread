-- Mempercepat "Simpan PB ke History" (sebelumnya ~31 detik, melewati batas 8 detik).
-- Tanggal kirim dihitung sekali per zona, bukan sekali per baris PB. Aman dijalankan ulang.
create or replace function public._history_copy(p_minggu date)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n int;
begin
  delete from pb_history where minggu = p_minggu;
  with src as materialized (
    select p.*, coalesce(nullif(btrim(p.zona), ''), z.zona) as zn, coalesce(nullif(btrim(p.bas), ''), b.bas) as bs
      from pb p
      left join lateral (select t.zona from toko_zona t where upper(btrim(t.kode)) = upper(btrim(p.kode)) limit 1) z on true
      left join lateral (select x.bas from bas x where upper(btrim(x.kode)) = upper(btrim(p.kode)) limit 1) b on true
     where coalesce(p.pb_final, 0) > 0
  ), jd as materialized (
    select d.zn, public.pb_tgl_minggu(d.zn, p_minggu) as tk from (select distinct zn from src) d
  )
  insert into pb_history (minggu, src_id, tgl, username, cab, kode, toko, plu, deskripsi, frac, pb_final, pb_pcs, sumber, zona, bas, keterangan, tgl_kirim)
  select p_minggu, s.id, s.tgl, s.username, upper(btrim(s.cab)), upper(btrim(s.kode)), s.toko, s.plu, btrim(s.deskripsi), s.frac, s.pb_final, s.pb_pcs, s.sumber,
         s.zn, s.bs, s.keterangan,
         coalesce(case when s.tgl_kirim is not null then p_minggu + (extract(isodow from s.tgl_kirim)::int - 1) end, j.tk)
    from src s left join jd j on j.zn is not distinct from s.zn;
  get diagnostics n = row_count;
  return n;
end $function$;
