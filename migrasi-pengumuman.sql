-- PB SAY BREAD: info yang boleh dibaca SEBELUM login untuk kartu "Pengumuman" di layar login
--   open = status Input PB (settings.web_open), teks = pesan administrator (settings.pengumuman, maks. 200 huruf)
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang. Tidak menyentuh tabel lain.
-- Hanya dua nilai itu yang dikembalikan (isi tabel settings lainnya tidak terbuka).
-- Menulis pengumuman tetap hanya bisa oleh administrator (RLS tabel settings, sama seperti saklar Input PB).

create or replace function public.info_login()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select jsonb_build_object(
    'open', coalesce((select value <> 'false'::jsonb from public.settings where key = 'web_open'), true),
    'teks', left(coalesce((select value #>> '{}' from public.settings where key = 'pengumuman'), ''), 200)
  );
$$;

revoke all on function public.info_login() from public;
grant execute on function public.info_login() to anon, authenticated;

-- fungsi lama (status saja), dipertahankan agar versi aplikasi lama tetap jalan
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
