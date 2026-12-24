-- PB (Minggu Berjalan) memakai data beku + History PB menyimpan file Download Master.
-- Aman dijalankan ulang. Tidak menghapus data.
create table if not exists public.pb_snapshot (
  minggu date primary key,
  dibuat_at timestamptz not null default now(),
  data jsonb,          -- salinan isi halaman PB (stock, QPD, zona, jadwal)
  master text          -- file Excel Download Master (base64)
);
alter table public.pb_snapshot enable row level security;   -- akses hanya lewat fungsi di bawah

-- salin data halaman saat PB disimpan ke History (data minggu yang sudah berjalan tidak ditimpa)
create or replace function public.pb_snapshot_simpan(p_minggu date)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_minggu < public.pb_senin() then return; end if;
  if p_minggu = public.pb_senin() and exists (select 1 from pb_snapshot where minggu = p_minggu and data is not null) then return; end if;
  insert into pb_snapshot (minggu, data) values (p_minggu, public.data_core_c(true))
  on conflict (minggu) do update set data = excluded.data, dibuat_at = now();
end $$;
revoke all on function public.pb_snapshot_simpan(date) from public, anon, authenticated;

create or replace function public.history_simpan(p_minggu date default null)
returns integer language plpgsql security definer set search_path to 'public' set statement_timeout to '30s' as $$
declare m date; n int;
begin
  if not is_admin() then raise exception 'Hanya administrator.'; end if;
  m := coalesce(p_minggu, nullif(setting('pb_minggu') #>> '{}', '')::date);
  if m is null then raise exception 'Isi dulu Minggu PB (tanggal Senin).'; end if;
  m := public.pb_senin(m);
  n := public._history_copy(m);
  perform public.pb_snapshot_simpan(m);
  return n;
end $$;

create or replace function public.history_simpan_master(p_minggu date, p_file text)
returns void language plpgsql security definer set search_path to 'public' set statement_timeout to '30s' as $$
begin
  if not is_admin() then raise exception 'Hanya administrator.'; end if;
  insert into pb_snapshot (minggu, master) values (public.pb_senin(p_minggu), p_file)
  on conflict (minggu) do update set master = excluded.master;
end $$;

create or replace function public.get_history_master(p_minggu date)
returns text language plpgsql security definer set search_path to 'public' set statement_timeout to '30s' as $$
begin
  if not is_admin() then return null; end if;
  return (select master from pb_snapshot where minggu = p_minggu);
end $$;

-- halaman PB (Minggu Berjalan): data beku + angka PB dari History
create or replace function public.get_data_berjalan()
returns jsonb language plpgsql security definer set search_path to 'public' set statement_timeout to '30s' as $$
declare u record; mycabs text[]; adm boolean; m date := public.pb_senin(); s record; r jsonb; rws jsonb; usr jsonb;
begin
  select coalesce(nullif(btrim(nama), ''), username) as name, cab into u from users where id = auth.uid() and aktif;
  if not found then raise exception 'SESSION berakhir, silakan login kembali.'; end if;
  mycabs := string_to_array(upper(replace(u.cab, ' ', '')), ',');
  adm := 'ALL' = any(mycabs);
  select data, dibuat_at into s from pb_snapshot where minggu = m;
  if s.data is null then return jsonb_build_object('kosong', true, 'mode', 'run', 'minggu', m::text); end if;
  r := s.data;
  usr := jsonb_build_object('name', u.name, 'cabs', to_jsonb(mycabs), 'admin', adm) || my_profile_extra();

  with hw as (select upper(btrim(kode)) k, pb_norm(deskripsi) dn, sum(pb_final) v from pb_history where minggu = m group by 1, 2),
       hm as (select src_id::text id, sum(pb_final) v from pb_history where minggu = m and sumber = 'MANUAL' group by 1),
       x as (select t.o, t.e, r #>> array['d','tk', t.e->>1, '0'] kode, r #>> array['d','ds', t.e->>2] ds,
                    upper(btrim(r #>> array['d','cab', t.e->>14])) cab
               from jsonb_array_elements(r->'rows') with ordinality t(e, o)),
       ok as (select kode, can_bas_kode(kode) ya from (select distinct kode from x) q)
  select coalesce(jsonb_agg(jsonb_set(x.e, '{9}', to_jsonb(coalesce(case when coalesce(x.e->>11, '') <> '' then hm.v else hw.v end, 0))) order by x.o), '[]'::jsonb)
    into rws
    from x
    join ok on ok.kode = x.kode
    left join hw on hw.k = upper(btrim(x.kode)) and hw.dn = pb_norm(x.ds)
    left join hm on hm.id = x.e->>11
   where adm or (x.cab = any(mycabs) and ok.ya);

  if not adm then
    r := jsonb_set(r, '{cabs}', to_jsonb(mycabs));
    r := jsonb_set(r, '{stores}', (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(r->'stores')
                                    where upper(btrim(value->>1)) = any(mycabs) and can_bas_kode(key)));
  end if;
  return r || jsonb_build_object('rows', rws, 'user', usr, 'open', true, 'mode', 'run', 'minggu', m::text, 'snapAt', s.dibuat_at);
end $$;

-- simpan revisi PB minggu berjalan (menulis ke History, bukan ke PB minggu depan)
create or replace function public.simpan_berjalan(p jsonb)
returns integer language plpgsql security definer set search_path to 'public' set statement_timeout to '30s' as $$
declare e jsonb; h pb_history; nm text; n int := 0; v numeric; tdy date := (now() at time zone 'Asia/Jakarta')::date;
        m date := public.pb_senin(); vkode text; vds text; vid text; t record; vz text;
begin
  select coalesce(nullif(btrim(u.nama), ''), u.username) into nm from users u where u.id = auth.uid() and u.aktif;
  if nm is null then raise exception 'SESSION berakhir, silakan login kembali.'; end if;
  if not is_admin() and coalesce(setting('revisi_berjalan') #>> '{}', 'false') <> 'true' then
    raise exception 'Revisi PB minggu berjalan belum diaktifkan administrator.';
  end if;
  for e in select * from jsonb_array_elements(p) loop
    if e->>'v' is null then continue; end if;
    v := greatest(0, round((e->>'v')::numeric));
    vkode := upper(btrim(e->>'kode')); vds := e->>'ds'; vid := coalesce(e->>'id', '');
    select * into h from pb_history x where x.minggu = m
       and case when vid <> '' then x.src_id::text = vid
                else upper(btrim(x.kode)) = vkode and pb_norm(x.deskripsi) = pb_norm(vds) and coalesce(x.sumber, '') <> 'MANUAL' end
     limit 1;
    if found then
      if not can_cab(upper(btrim(h.cab))) or not can_bas_kode(h.kode) then raise exception 'Toko % bukan area Anda.', h.kode; end if;
      if h.tgl_kirim < tdy then raise exception 'Jadwal kirim % sudah lewat (toko %).', to_char(h.tgl_kirim, 'DD/MM'), h.kode; end if;
      update pb_history set pb_final = v, pb_pcs = v * coalesce(frac, 0), tgl = now(), username = nm where id = h.id;
      if vid = '' then
        update pb_history set pb_final = 0, pb_pcs = 0 where minggu = m and id <> h.id and upper(btrim(kode)) = vkode
           and pb_norm(deskripsi) = pb_norm(vds) and coalesce(sumber, '') <> 'MANUAL';
      end if;
    else
      if vid <> '' or v = 0 then continue; end if;
      select upper(btrim(cab)) cab, btrim(toko) toko, btrim(deskripsi) ds, frac into t from toko_per_item
       where upper(btrim(kode)) = vkode and pb_norm(deskripsi) = pb_norm(vds) limit 1;
      if not found then raise exception 'Item tidak ditemukan untuk toko %.', vkode; end if;
      if not can_cab(t.cab) or not can_bas_kode(vkode) then raise exception 'Toko % bukan area Anda.', vkode; end if;
      select btrim(zona) into vz from toko_zona where upper(btrim(kode)) = vkode limit 1;
      if public.pb_tgl_minggu(vz, m) < tdy then raise exception 'Jadwal kirim sudah lewat (toko %).', vkode; end if;
      insert into pb_history (minggu, tgl, username, cab, kode, toko, plu, deskripsi, frac, pb_final, pb_pcs, sumber, zona, bas, tgl_kirim)
      values (m, now(), nm, t.cab, vkode, t.toko,
              (select plu from item i where pb_norm(i.deskripsi) = pb_norm(t.ds) order by plu limit 1),
              t.ds, t.frac, v, v * coalesce(t.frac, 0), 'WEB', vz,
              (select bas from bas where upper(btrim(kode)) = vkode limit 1), public.pb_tgl_minggu(vz, m));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.history_simpan_master(date, text), public.get_history_master(date), public.get_data_berjalan(), public.simpan_berjalan(jsonb) from public, anon;
grant execute on function public.history_simpan_master(date, text), public.get_history_master(date), public.get_data_berjalan(), public.simpan_berjalan(jsonb) to authenticated;
