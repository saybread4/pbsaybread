-- PB SAY BREAD: status Input PB yang boleh dibaca SEBELUM login (untuk kartu "Pengumuman" di layar login)
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang. Tidak menyentuh tabel lain.
-- Hanya mengembalikan true/false (tidak membuka isi tabel settings).

create or replace function public.status_web()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce((select value <> 'false'::jsonb from public.settings where key = 'web_open'), true);
$$;

revoke all on function public.status_web() from public;
grant execute on function public.status_web() to anon, authenticated;
