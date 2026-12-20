-- PB SAY BREAD: PB TITIPAN (hanya administrator yang mengisi)
--   PB untuk penerima di luar toko reguler (mis. Point Coffee, Indogrosir, ITEM SAMPLE).
--   - Dihitung ke TONASE per zona (Simulasi Outbound, PB per Zona, sheet PB PER ZONA di Download Master).
--   - TIDAK mengurangi stok (Stock DC / Simulasi Outbound / Stock DCF tidak berubah).
--   - Ikut di Download Master: sheet FIX PB, di baris paling bawah.
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang.

create table if not exists public.pb_titipan (
  id          uuid primary key default gen_random_uuid(),
  minggu      date not null,                 -- hari Senin minggu kirim
  kode        text,                          -- opsional (kode toko dari daftar toko)
  penerima    text not null,                 -- nama penerima (teks bebas / dari daftar)
  cabang      text not null,                 -- nama cabang standar: SURABAYA, JOMBANG, MALANG, ...
  zona        text not null,                 -- zona sesuai jadwal kirim
  ket         text,
  dibuat_oleh text,
  dibuat_at   timestamptz not null default now()
);

create table if not exists public.pb_titipan_item (
  id          uuid primary key default gen_random_uuid(),
  titipan_id  uuid not null references public.pb_titipan(id) on delete cascade,
  plu         text,
  deskripsi   text not null,
  qty         numeric not null check (qty > 0)   -- CTN
);

create index if not exists pb_titipan_minggu_idx on public.pb_titipan (minggu);
create index if not exists pb_titipan_item_tid_idx on public.pb_titipan_item (titipan_id);

alter table public.pb_titipan      enable row level security;
alter table public.pb_titipan_item enable row level security;

drop policy if exists pb_titipan_admin on public.pb_titipan;
drop policy if exists pb_titipan_item_admin on public.pb_titipan_item;
create policy pb_titipan_admin      on public.pb_titipan      for all to authenticated using (is_admin()) with check (is_admin());
create policy pb_titipan_item_admin on public.pb_titipan_item for all to authenticated using (is_admin()) with check (is_admin());

grant select, insert, update, delete on public.pb_titipan, public.pb_titipan_item to authenticated;

-- Daftar KODE titipan (hanya kode ini yang bisa dipilih di form).
--   cabang null = cabang bisa dipilih; zona null = zona bisa dipilih dari jadwal; zona berisi daftar = hanya zona itu (1 = tetap).
create table if not exists public.pb_titipan_kode (
  kode    text primary key,
  toko    text not null,
  cabang  text,
  zona    text[],
  urut    int not null default 0
);
alter table public.pb_titipan_kode enable row level security;
drop policy if exists pb_titipan_kode_admin on public.pb_titipan_kode;
create policy pb_titipan_kode_admin on public.pb_titipan_kode for all to authenticated using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.pb_titipan_kode to authenticated;

insert into public.pb_titipan_kode (kode, toko, cabang, zona, urut) values
  ('P032',    'Point Coffee Gedhe HMS Office Surabaya', 'SURABAYA', array['ZM'],      1),
  ('P036',    'Point Coffee Gedhe HMS Sukorejo',        'MALANG',   array['ZN'],      2),
  ('PCSA',    'POINT COFFE ITS SURABAYA',               'GRESIK',   array['I'],       3),
  ('IGR MLG', 'INDOGROSIR MALANG',                      'MALANG',   array['K','Y'],   4),
  ('SAMPLE',  'ITEM SAMPLE',                            null,       null,             5)
on conflict (kode) do update set toko = excluded.toko, cabang = excluded.cabang, zona = excluded.zona, urut = excluded.urut;

-- Tonase titipan per cabang + zona untuk satu minggu: boleh dibaca semua pengguna login
-- (hanya angka total CTN, tanpa nama penerima / item), supaya PB per Zona sama untuk semua orang.
create or replace function public.titipan_tonase(p_minggu date)
returns table (cabang text, zona text, ctn numeric)
language sql
security definer
stable
set search_path = public
as $$
  select t.cabang, t.zona, coalesce(sum(i.qty), 0)::numeric
    from public.pb_titipan t
    join public.pb_titipan_item i on i.titipan_id = t.id
   where t.minggu = p_minggu
     and coalesce((select (value ->> 'tonase') <> 'false' from public.settings where key = 'titipan_cfg'), true)   -- Setting > PB Titipan > Tonase zona
   group by t.cabang, t.zona;
$$;

revoke all on function public.titipan_tonase(date) from public;
grant execute on function public.titipan_tonase(date) to authenticated;
