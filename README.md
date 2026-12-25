# PB SAY BREAD

Web PB (permintaan barang) SAY BREAD. Situs statis (tanpa build) dengan database Supabase.

## Isi
| File | Fungsi |
|---|---|
| `index.html` | Tampilan seluruh halaman |
| `migrasi-daftar-cabang.sql` | Pendaftaran: pilih 1 cabang (dropdown); area BAS & cabang tambahan ditentukan admin. Jalankan sekali di SQL Editor |
| `migrasi-master-cabang.sql` | **Standar kolom CABANG**: tabel `master_cabang` (KDCB, Branches Detail, CAB, CABANG), fungsi `norm_cab()`, penjaga otomatis di semua tabel berkolom `cab`, daftar pendaftaran. Jalankan sekali **sebelum** deploy |
| `pb-cabang.js` | Penyeragam cabang di browser (SBY / G301 / SIDOARJO (G301) -> SURABAYA) untuk upload CSV, Kelola Data, dan daftar pilihan |
| `pb-api.js` | Jembatan ke Supabase (`run('namaFungsi', ...)`) + pembuat file Excel di browser |
| `pb-admin-data.js` | Menu Unggah Data (administrator) |
| `pb-stokdcf.js` | Menu **Stock DCF** (administrator): sub halaman Stock & Data ED |
| `pb-titipan.js` | Menu **PB Titipan** (hanya administrator, di bawah PB Manual) + tab **Setting > PB Titipan** (daftar kode, item di form, saklar tonase / Download Master, riwayat): PB di luar toko reguler; ikut tonase zona, tidak mengurangi stok |
| `migrasi-pb-titipan.sql` | Tabel & fungsi PB Titipan (`pb_titipan`, `pb_titipan_item`, `pb_titipan_kode` berisi daftar kode P032/P036/PCSA/IGR MLG/SAMPLE, `titipan_tonase`). **Jalankan sekali di Supabase SQL Editor** |
| `pb-pemenuhan.js` | Menu **Pemenuhan Selisih** (hanya administrator, di bawah PB Titipan): penggantian item kurang / lebih (+/-) dari kiriman sebelumnya. FISIK = barang dikirim lagi (ikut tonase), NPB = hanya proses terima barang (tanpa tonase). Jenis ketiga **ITEM SAMPLE** (pengganti Free Sample, jalankan `migrasi-item-sample.sql` sekali): seperti FISIK, barang ada di mobil (ikut tonase) dan tidak mengurangi stock DCF. Masuk ke sheet PB Download Master dengan KETR otomatis |
| `migrasi-pemenuhan.sql` | Tabel `pb_pemenuhan` & fungsi `pemenuhan_tonase`. **Jalankan sekali di Supabase SQL Editor** |
| `pb-potakaki.js` | Menu **PO TAKAKI** (hanya administrator): PO per mobil, rekomendasi jumlah PO |
| `migrasi-po-takaki.sql` | Tabel & fungsi database halaman PO TAKAKI (jalankan sekali di Supabase SQL Editor) |
| `pb-theme.css` | Tema v5: sidebar/bottom-bar, Inter, dashboard, motion (dimuat setelah CSS di `index.html`) |
| `pb-shell.js` | Judul halaman, label grup menu, count-up angka, preferensi tampilan |
| `pb-setting.js` | Halaman **Setting** (Item, PO TAKAKI, Toko/Zona/Jadwal, Akses, Tampilan & Data, Sedang Online) |
| `pb-arsip.js` | Setting > **Bersihkan Arsip** (administrator): lihat isi arsip (baris, ukuran, umur data, sebaran per bulan) dan hapus arsip yang lebih lama dari N bulan |
| `migrasi-arsip.sql` | Fungsi `arsip_info()`, `arsip_bersihkan()`, `arsip_sumber()` untuk Bersihkan Arsip. **Jalankan sekali di Supabase SQL Editor** (aman diulang, tidak menghapus data) |
| `pb-jadwal.js` | Setting > **Jadwal & Zona**: papan jadwal minggu (geser, urutan mobil, hapus, libur, keterangan), pola tetap, zona & area |
| `migrasi-jadwal.sql` | **Jalankan sekali di Supabase SQL Editor** sebelum memakai Jadwal & Zona (tabel `jadwal_ovr`, `jadwal_libur`, view `v_jadwal`, dst.) |
| `migrasi-user.sql` | **Sistem User baru** (NIK, daftar akun, jabatan BAS / Team 8 / BAM, Pengelola User). Jalankan sekali di Supabase SQL Editor **sebelum** deploy versi ini |
| `migrasi-online.sql` | Tabel & fungsi "Sedang Online" (jalankan sekali di Supabase SQL Editor) |
| `fonts/` | Font Inter (variabel, latin) agar tidak bergantung CDN |
| `_headers` | Header keamanan & anti-cache untuk Cloudflare Pages |

Database: project Supabase **PB SAY BREAD**. Kunci yang ada di `pb-api.js` adalah kunci *publishable* (aman dibuka); akses data dijaga RLS dan fungsi database.

## Deploy ke Cloudflare Pages
1. Buat repo GitHub baru (boleh private), unggah seluruh isi folder ini ke root repo.
2. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pilih repo.
3. Pengaturan build:
   - Framework preset: **None**
   - Build command: *(kosongkan)*
   - Build output directory: `/`
4. **Save and Deploy**. Alamat: `https://<nama-project>.pages.dev`.
5. Setiap `git push` ke branch `main` otomatis memperbarui situs.

## Setelah deploy
- Supabase → **Authentication → URL Configuration**: isi *Site URL* dengan alamat Pages.
- Tanpa Git: Pages → **Upload assets** → seret folder ini.

## Catatan performa & keamanan
- **Input PB**: hanya ±400 baris pertama yang dibuka otomatis; klik nama toko untuk membuka, atau pakai filter / tombol "Buka semua". Membuka ribuan baris sekaligus membuat browser berat.
- `savePB` mengirim perubahan per 150 baris (batas waktu query Supabase ±8 detik).
- Skrip `supabase-js`, `pb-api.js`, `pb-admin-data.js` dimuat dengan `defer` sehingga halaman login tampil tanpa menunggu CDN.
- `_headers`: CSP masih mode *Report-Only*. Setelah Console (F12) bersih, ganti menjadi `Content-Security-Policy`.
- Database: indeks ekspresi `toko_per_item_norm_idx`, `pb_norm_web_idx`, `toko_zona_norm_idx`, `bas_norm_idx` mempercepat `simpan_pb`; EXECUTE fungsi RPC untuk `anon` sudah dicabut.

## Toko kirim mingguan (seperti zona T)
Toko yang dikirim tiap minggu tetapi zonanya berganti (mis. MINGGU 1 = YH/ZL, MINGGU 2 = Y) didaftarkan di tabel `settings`, key `toko_mingguan` (array kode toko, saat ini `TIMX`, `TQ16`, `T4BL`).
- Tanggal kirim PB toko ini = jadwal **zona toko saat ini** (`toko_zona`). **Ganti zona toko di TOKO PER ZONA setiap minggu**, sama seperti sebelumnya.
- PB minggu lalu otomatis diarsipkan (`arsip_pb_toko_item`) dan **ditambahkan ke STOCK** (tanda `+n` di kolom STOCK), persis seperti zona T.
- Tambah toko: `update settings set value = value || '"KODE"'::jsonb where key = 'toko_mingguan';`
- Logika ada di database: `pb_kirim_trg`, `arsip_pb_put`, `is_toko_mingguan`, `tgl_kirim_zona`, view `v_pb_zona_t`.

## Tambah item sendiri di PB Manual
**Jalankan `migrasi-item-tambahan.sql` sekali di Supabase SQL Editor**, lalu deploy file web.
- Item default form diatur administrator di **Setting > Item > Item PB Manual**.
- Semua user bisa menambah item lain (yang sudah terdaftar di tabel ITEM) lewat pilihan **+ Tambah item lain…** di form Tambah PB / Edit PB. Berlaku untuk input itu saja, tidak mengubah daftar default.

## Stock DCF
Menu paling belakang di navigasi, tampil untuk semua user login. **User biasa hanya melihat**; unggah data, kolom CORE, kolom AKTIF (Data Exp Date) dan edit Rekap PO hanya untuk administrator (dijaga RLS di database). Satuan = CTN. Tiga sub halaman (kiri ke kanan):
- **Data Exp Date**: unggah file Monitoring Stock Takaki (sheet `data ED`); tanggal dari sel B2 bisa diubah sebelum Simpan. Sisa hari simpan < 40 hari kuning tipis, < 30 hari merah tipis. Kolom AKTIF (dan urutan AKTIF di atas) hanya tampil untuk administrator.
- **Stock**: PLU, DESKRIPSI, STOCK, **QPD (Ctn)** (= sales per hari ÷ FRC), **DSI** (= STOCK ÷ QPD Ctn), lalu (dengan jarak) PB minggu berjalan, Est. STOCK Sabtu, PO ON GOING (tgl PO <= Sabtu - 3 hari), **Est. STOCK 15 Nov** (h-1 jadwal kirim minggu depan = Est. STOCK Sabtu + PO on going), **PB minggu depan** (Senin-Sabtu, mis. 16-21 Nov), PO on going berikutnya (mis. 12-18 Nov) dan **Est. STOCK 22 Nov** (= Est. STOCK 15 Nov - PB minggu depan, min. 0, + PO on going berikutnya). PB diambil otomatis dari `get_outbound` (`cur` dan `next`). Baris hijau = item core (centang kolom CORE). Urutan: core dulu, lalu sales tertinggi (`stokdcf_sales()`). QPD dari `stokdcf_qpd()` (lihat `migrasi-stokdcf-qpd.sql`).
- **Rekap PO** (PO on going per tanggal): urutan item sama dengan Stock; angka dan tanggal bisa diedit (klik tanggal di judul, pilih/ketik tanggal baru, Enter; kolom otomatis urut tanggal); bisa tempel dari Excel atau unggah CSV/xlsx.
- **Pengaturan Item** (sub halaman paling kanan, hanya administrator): semua pengaturan item di satu tempat — PLU Cust (kode Takaki di Data Exp Date, boleh lebih dari satu dipisah koma), deskripsi, AKTIF, CORE, DISC, tampil di PO TAKAKI (`potakaki_cfg` key `item_hidden`), tambah item baru dan hapus item. Kotak merah di atas menampilkan kode Data Exp Date yang belum terhubung ke item (stoknya tidak masuk Stock DCF) dengan tombol **Hubungkan** / **Item baru**. Item yang dihapus dicatat di `potakaki_cfg` key `stokdcf_item_hapus` agar tidak ditambahkan lagi otomatis dari master ITEM. Kolom CORE/DISC di tabel Stock dan tombol ×/tambah item di PO TAKAKI dipindah ke halaman ini.
- Tabel: `stokdcf_item`, `stokdcf_ed`, `stokdcf_po` (hanya admin, RLS `is_admin()`). Skema ada di `migrasi-stok-dcf.sql` (aman dijalankan ulang, tidak menghapus data).

## Stock-DC vs PB (Rekap Cabang)
Stok yang dipakai = **Est. STOCK h-1 jadwal kirim minggu depan** dari Stock DCF (mis. Est. STOCK 15 Nov), bukan lagi sheet STOCK-DC. Menu unggah/lihat **STOCK-DC** di Data dihapus. Pembagian JATAH per cabang dihitung ulang di browser (`allocJatah`, sama dengan fungsi database `alloc_jatah`). Item PB yang tidak ada di daftar Stock DCF dianggap stok 0 dan diberi peringatan. Sheet STOCK-DC VS PB di Download Master memakai stok yang sama.

## Simulasi Outbound & PO TAKAKI
- **Simulasi Outbound**: STOCK AKHIR minggu depan = **Est. STOCK 15 Nov** (Stock DCF), minggu berjalan = STOCK per tanggal Data Exp Date. Sheet SIMULASI di Download Master memakai angka yang sama. Tabel `stock_dc` di Supabase tidak dipakai lagi.
- **PO TAKAKI** (hanya administrator): lihat bagian di bawah.

## Log Aktivitas (hanya administrator)
- **Log Aktivitas**: jalankan `migrasi-log-aktivitas.sql` sekali di Supabase SQL Editor. Mencatat tambah/ubah/hapus (maks. 20 contoh baris per perubahan), disimpan 180 hari.

## PO TAKAKI (hanya administrator)
Menu di kanan Stock DCF, isi mengikuti Excel *EST. PO TAKAKI JATIM*. Satuan CTN; PALLET boleh desimal (koma/titik). **Jalankan `migrasi-po-takaki.sql` di Supabase dulu** (hanya menambah tabel `potakaki_po`, `potakaki_po_item`, `potakaki_cfg` dan fungsi `potakaki_info()`; RLS `is_admin()`).
- **Periode** = request pengiriman Senin-Sabtu setelah Est. STOCK terakhir di Stock DCF (mis. Est. STOCK 22 Nov -> request 23-28 Nov). Data PO disimpan per periode.
- **PO 1, PO 2, ...** = satu mobil per PO (maks. 12). Tiap PO punya pilihan kendaraan (TRONTON / JUMBO / BUILT-UP), tanggal kirim, dan ctn per pallet (default 77, biru = bisa diedit). CTN = PALLET x ctn/plt, dibulatkan. Tombol **+ Tambah PO (mobil)**; x di header PO untuk menghapus.
- **STOCK (jika tanpa forecast)** = Est. STOCK terakhir (Stock DCF); **STOCK (jika ada forecast)** = STOCK + TOTAL PO. **BUFFER %** = (STOCK - rata-rata PB/minggu) / rata-rata PB/minggu, minimal 0. **DSI** = STOCK / QPD (Ctn). **QPD (Ctn)** = sales per hari / FRC. **JML TOKO JUAL** = jumlah toko yang punya item (tabel `toko_per_item`). **AVERAGE OUTB (PB) PER WEEK** = rata-rata PB (CTN) per minggu dari `arsip_pb_item`, maks. 4 minggu terakhir yang tersedia.
- **Rekomendasi**: kebutuhan CTN = jumlah per item `max(0, target DSI x QPD - STOCK)`. Jumlah PO = kombinasi kendaraan paling sedikit yang muat (lalu yang paling pas). **Terapkan rekomendasi** mengisi pallet per item (kelipatan 1/2 pallet): *Kendaraan diisi penuh* meratakan DSI (water-filling) atau *Pas sampai target DSI*. Setelah itu pallet tetap bisa diedit; baris bawah tabel menampilkan sisa kapasitas tiap mobil (merah bila melebihi tonase).
- Target DSI (default 30 hari) dan tonase kendaraan (ctn) bisa diubah di halaman, tersimpan di `potakaki_cfg`.
- **Dua tab**: *Hitung PO* (perhitungan, rekomendasi, download JPG/Excel hitungan) dan *Kirim PO* (lembar PO untuk Takaki: PLU_DC, DESCRIPTION, FRC, EST. STOCK AKHIR DCF, QPD, PALLET/CTN/PCS tiap PO, DSI AWAL/AKHIR, Grand Total, AVERAGE STOCK DCF, nama kendaraan). Data Kirim PO diambil dari Hitung PO.  **PO Titipan**: tombol *+ PO Titipan* menambah baris berwarna ungu di atas Grand Total (nama + CTN per PO); ikut di JPG & Excel tetapi tidak dihitung ke total, DSI, muatan kendaraan, maupun Rekap PO. Tersimpan per periode di `potakaki_cfg` key `po_titipan|<periode>`. Tanggal PO otomatis hari ini dan bisa diubah (tidak disimpan); tanggal kirim tiap PO bisa diisi di header tabel Kirim PO. Tombol Download mengikuti tab yang aktif.
- **Teks REQUEST PENGIRIMAN** di bawah judul bisa diklik dan diubah sendiri (tersimpan per periode di `potakaki_cfg`, key `request_text|<tanggal periode>`; kosongkan lalu Enter = kembali otomatis). Ikut tampil di JPG & Excel.
- **Item core**: warna hijau dan urutan baris otomatis mengikuti Stock DCF (kolom CORE di Stock DCF); tidak diubah dari halaman ini.
- **Est. PB 1 minggu (halaman Stock DCF, admin)**: tombol *+ Est. PB 1 minggu* menambah kolom Est. PB (= rata-rata PB per minggu dari `potakaki_info`, sama dengan kolom AVERAGE di PO TAKAKI), PO on going bila ada, dan Est. STOCK minggu berikutnya (mis. PB 23-28 Nov, Est. STOCK 29 Nov). Bisa ditambah sampai 4 minggu, tombol *- 1 minggu* menghapus yang terakhir; jumlahnya tersimpan di `potakaki_cfg` key `stok_extra_weeks`. Di PO TAKAKI, STOCK "jika tanpa forecast" memakai Est. STOCK kolom terakhir tersebut.
- **Rekomendasi DSI**: item core ditargetkan DSI = Target DSI, item lainnya = Target DSI - 5 hari (konstanta `GAP` di `pb-potakaki.js`). Berlaku di rekomendasi, isi otomatis, dan hitungan "Item DSI < target".
- **Hapus / tambah item**: tombol × di kiri tiap baris menyembunyikan item dari tabel (total, rekomendasi, JPG & Excel ikut tanpa item itu); item yang dihapus bisa dikembalikan lewat pilihan *+ Tambah item…* di atas tabel. Tersimpan di `potakaki_cfg` key `item_hidden`.
- **CTN per pallet** satu isian di atas tabel, berlaku untuk semua PO (tidak ada lagi di header PO).
- **Baris Muatan kendaraan**: menampilkan nama kendaraan; bila muatan 100% hanya nama (mis. TRONTON), bila belum penuh ditambah `Sisa x / kapasitas (%)`. Header JPG/Excel tidak lagi memuat nama kendaraan dan ctn/plt (di Excel baris 3 ctn/plt disembunyikan, rumus tetap jalan).
- **Download** (satu tombol, pilihan JPG atau Excel .xlsx): JPG = gambar tabel seperti Excel; Excel = tabel yang sama dengan rumus (CTN = ROUND(pallet x ctn/plt), STOCK ada forecast, buffer, DSI) + kapasitas & sisa tiap mobil. Excel memakai pustaka ExcelJS dari cdn.jsdelivr.net (sama seperti download Master PB).

## Tampilan v5 & halaman Setting
- Navigasi: **sidebar** di komputer, **bottom-bar** di HP. Menu dikelompokkan: Operasional · Analisis · Stok & PO; **Setting** di bawah.
- **Setting** (tombol di bawah sidebar), dalam 3 kelompok:
  - *PB & Pengiriman*: **Jadwal & Zona**; **Aturan PB** (tab *Tonase & Jatah* = dulu Tonase Zona, tab *Revisi & Riwayat* = dulu Riwayat PB).
  - *Barang & PO*: **Item**; **PO TAKAKI**; **PB Titipan**.
  - *Sistem*: **Pengguna & Pengumuman** (pengumuman halaman login + Pengelola User; saklar Input PB ada di bar atas, ganti password & keluar di menu nama pengguna); **Tampilan & Data** (tab *Tampilan & Cache*, *Bersihkan Arsip*).
  - Nama menu lama yang disebut di bagian lain dokumen ini sekarang berada di tab tersebut. *Sedang Online* ada di sidebar.
- **Sedang Online** butuh `migrasi-online.sql`. Sebelum dijalankan, halaman menampilkan petunjuk dan tidak ada permintaan berulang ke database.
- Font Inter diambil dari folder `fonts/` (tanpa CDN), sesuai CSP `font-src 'self'`.

## Jadwal & Zona (satu pengaturan untuk semua halaman)
Setting > **Jadwal & Zona** (hanya administrator). **Jalankan `migrasi-jadwal.sql` dulu** (aman diulang; tidak menghapus data PB; memindahkan pengaturan geser/libur lama dari `settings.jadwal_atur` ke tabel baru).
- **Jadwal minggu**: papan Senin-Minggu. Seret kartu zona ke hari lain, ▲ ▼ ubah urutan mobil, ✎ ubah (tanggal, mobil, keterangan, jarak group, area kirim), ✕ hapus zona dari minggu itu (tampil merah, bisa dikembalikan ↺), tombol **Libur** per hari (zona di hari itu dihapus atau dipindah; tanggal libur tidak bisa jadi tujuan). Zona yang tidak kirim minggu itu bisa ditarik masuk (+ Tambah). Bisa merencanakan sampai 4 minggu ke depan. Tersimpan langsung.
- **Pola tetap**: tabel `jadwal` (zona, MINGGU 1 / MINGGU 2 / PRIORITAS, tanggal acuan, mobil, interval). Tambah, ubah, hapus. Berlaku untuk semua minggu.
- **Zona & area**: jarak group (DEKAT / MENENGAH / JAUH), nama, dan area kirim per zona (tabel `zona`).
- **Toko mingguan**: daftar toko kirim mingguan (seperti sebelumnya).
- Cara kerja: perubahan minggu disimpan di `jadwal_ovr` (kunci `zk` + tanggal asal; `tgl` kosong = dihapus) dan `jadwal_libur`. View `v_jadwal` (pola dasar `v_jadwal_base` + perubahan) dipakai semua fungsi database, jadi Input PB, PB Manual, Rekap Cabang, Simulasi Outbound, Jadwal Kirim, Stock, dan Download Master otomatis mengikuti. `jadwal_resync_kirim()` menyesuaikan `pb.tgl_kirim` zona T / toko mingguan yang sudah tersimpan agar tidak dianggap PB minggu lalu.
- **Minggu berjalan dibekukan** (arsip) dan tidak bisa diubah. Halaman lain memakai data baru dalam beberapa detik (snapshot dihitung ulang tiap 30 detik; tombol Muat ulang memaksanya).
- Simulasi Outbound > PB PER ZONA: tanpa kolom KET; baris **oranye** = zona dipindah; zona yang dihapus tidak ditampilkan (tidak ikut total), dan tanggal yang semua zonanya dihapus tampil sebagai satu baris merah **LIBUR**. Sama di JPG, Excel, dan Download Master.
- Setting > Jadwal & Zona > Jadwal minggu: tombol **Bagikan perubahan (JPG)** membuat gambar PLAN KIRIMAN (grid BEFORE/AFTER per hari & mobil, daftar zona sebelum/sesudah dengan qty PB dan keterangan, libur) untuk dikirim ke semua user. Catatan tambahan boleh diisi sebelum unduh.
- Sidebar: motif batik tipis; bawah sidebar = kartu **Kontrol admin** (saklar Input PB, Kelola Data, Download Master). **Data Update** dan **Muat ulang** ada di pojok kanan atas. **Filter jadwal kirim** (Otomatis · MINGGU 1/2, PRIORITAS) pindah ke Setting > Jadwal & Zona.

## Sidebar mengecil (v7)
Di desktop (layar > 860px) sidebar menyusut menjadi deretan ikon (68px) dan membesar otomatis saat kursor diarahkan ke sana
(atau saat menu difokus dengan tombol Tab). Sidebar yang membesar menimpa konten, jadi tabel tidak bergeser.
Di HP tetap bottom-bar. Perubahannya hanya di akhir `pb-theme.css` (blok "v7"); ubah lebar kecil lewat variabel `--sbc`.

Tombol **Kunci sidebar** (ikon pin, di dasar sidebar) membuat sidebar tetap terbuka dan mendorong konten. Pilihan ini diingat di browser perangkat itu (kunci `pin` di `pb_pref`).

## User, login NIK & Pengelola User (v25)
**Jalankan `migrasi-user.sql` di Supabase dulu** (aman diulang, tidak menghapus data PB), lalu deploy file web.
- **Login** memakai **NIK + password**. Akun lama (`admin`, `grs`, `jbg`, `jbr`, `mlg`, `sby`) tetap bisa masuk: NIK = username lama, password tidak berubah.
- **Daftar Akun** (di layar login): NIK, nama, jabatan, password. Akun berstatus *Menunggu* dan baru bisa masuk setelah **disetujui administrator**. NIK yang sama dengan NIK pada nama BAS (mis. `2004007098-RUDI ERWANTO`) otomatis dipilihkan dan ditandai ✓ di Pengelola User.
- **Jabatan & lingkup data**
  | Jabatan | Pilihan saat daftar | Data yang terlihat / bisa diubah |
  |---|---|---|
  | BAS | satu BAS (area) | hanya toko di area BAS-nya (Input PB, PB Manual); dijaga di database |
  | Team 8 | satu/lebih cabang | semua toko di cabang itu |
  | BAM | satu/lebih cabang | semua toko di cabang itu |
  | Administrator | - | semua cabang + menu Setting |
  Akun lama tanpa jabatan tetap bekerja per cabang seperti sebelumnya; atur jabatannya lewat Edit di Pengelola User.
- **Ganti password**: menu nama pengguna (kiri bawah / kanan atas); wajib mengisi password lama.
- **Lupa password**: di layar login user mengisi NIK, permintaannya muncul di Pengelola User (tanda *Minta reset password*). Administrator memberi **password sementara**; saat masuk, user wajib menggantinya.
- **Setting > Pengelola User** (hanya administrator; lencana oranye di tombol Setting = jumlah pendaftar menunggu): Setujui / Tolak pendaftaran, **Edit area** (BAS boleh lebih dari satu, Team 8/BAM per cabang, ubah jabatan), **Reset password** (otomatis atau ditentukan sendiri; password sementara tampil sekali), Nonaktifkan / Aktifkan, Hapus (hanya akun non-aktif).
- Keamanan: password baru **tidak disimpan** di tabel `users` (langsung ke Supabase Auth lalu kolomnya dikosongkan). Sisa password teks-biasa akun lama bisa dikosongkan dengan perintah opsional di akhir `migrasi-user.sql`. Akun admin yang lupa password dan satu-satunya admin direset lewat Supabase (Authentication) / SQL Editor.
- Dijaga di database untuk BAS: `get_data_core`, `data_core_c` (cache per area), `simpan_pb`, `man_check` (tambah/ubah PB manual), `del_manual`, `update_manual_group`, `get_manual`, `daftar_bas`. Halaman rekap tingkat cabang (Rekap Cabang, Jadwal Kirim, Info) tetap tingkat cabang.

## Kunci jatah PB per BAS
**Jalankan `migrasi-kunci-jatah.sql` di Supabase dulu**, deploy file web, lalu centang **Setting > Tonase Zona > Kunci input PB**.
- Akun jabatan **BAS** tidak bisa menambah PB melebihi jatahnya (per cabang + zona) di Input PB, tombol isi rekomendasi, dan PB Manual. Muncul peringatan, dan database ikut menolak. Mengurangi PB selalu boleh.
- Jatah kosong = tidak dibatasi; 0 = tidak boleh input. Administrator dan akun tanpa jabatan tidak dibatasi.
- PB Titipan dan Pemenuhan Selisih tidak dihitung dalam jatah BAS.
- **Kunci zona BAM & Team 8** (centang terpisah): akun BAM / Team 8 tidak bisa menambah PB bila total zona (semua cabang, termasuk PB Titipan & Pemenuhan FISIK/SAMPLE) melewati **Maksimal CTN per zona**.

## Bersihkan Arsip (Setting, hanya administrator)
**Jalankan `migrasi-arsip.sql` di Supabase dulu** (hanya menambah fungsi; tidak mengubah atau menghapus data). Tab **Setting > Bersihkan Arsip** berisi:
- **4 kartu ringkasan**: total arsip (baris, ukuran, % dari database), data tertua (umur dan tanggalnya), baris yang melewati batas, dan catatan pembersihan terakhir (tanggal, jumlah baris, siapa).
- **Batas simpan arsip**: 1-36 bulan (default **2**), lewat tombol - / + , isian angka, atau pilihan cepat 1 / 2 / 3 / 6 bulan. Tersimpan otomatis di `settings`, key `arsip_cfg`. Di bawahnya tampil tanggal batas ("Dihapus: arsip sebelum 20 Okt 2026"). Batas 1 bulan diberi peringatan karena rata-rata PB di PO TAKAKI memakai 4 minggu terakhir.
- **Sebaran umur data**: grafik batang jumlah baris arsip per bulan (biru = disimpan, kuning = bulan batas / sebagian dihapus, merah = dihapus).
- **Isi arsip**: tabel per arsip (baris, ukuran, data tertua & terbaru, baris melewati batas), checklist per arsip, lalu tombol **Bersihkan sekarang**. Ada dialog konfirmasi berisi rincian jumlah baris per arsip. Penghapusan berjalan per 5.000 baris dengan bar kemajuan agar tidak kena batas waktu query (±8 detik). Setelah selesai, cache PO TAKAKI dibersihkan dan ringkasan dimuat ulang.
- **Arsip yang dikenali**: `arsip_pb_item` (PB per item per minggu), `arsip_pb_toko_item` (PB zona T & toko mingguan), `pb_titipan` (item ikut terhapus lewat ON DELETE CASCADE), dan tabel lain berawalan `arsip_` (terdeteksi otomatis). Data aktif (PB, jadwal, item, stok, akun) tidak pernah disentuh.
- **Kolom tanggal** dicari otomatis (urutan: `tgl_kirim`, `minggu`, `tanggal`, `tgl`, `tgl_data`, `tgl_arsip`, `snap_date`, `tgl_snap`, `dibuat_at`, `created_at`). Bila salah atau tabel tampil "kolom tanggal tidak dikenali", tentukan sendiri: `insert into settings (key, value) values ('arsip_kolom', '{"nama_tabel":"nama_kolom"}') on conflict (key) do update set value = settings.value || excluded.value;`
- Keamanan: fungsi memeriksa `is_admin()`, hanya menerima tabel yang ada di daftar arsip (bukan nama tabel bebas), dan EXECUTE untuk `anon` dicabut. Data yang sudah dihapus tidak bisa dikembalikan; ukuran fisik di Supabase baru mengecil setelah autovacuum.

## Pengumuman di kartu login
Sapaan "Selamat pagi" di kartu login diganti kartu **Pengumuman** yang mengikuti saklar *Input PB* milik administrator
(hijau "Input PB sudah dibuka" / kuning "Input PB sedang ditutup"). Status diperbarui otomatis tiap 20 detik selama layar login terbuka.
Judul dan isi kartu (saat dibuka / ditutup) bisa diganti, dan administrator juga bisa menulis pesan tambahan (maks. 200 huruf, mis. "Input PB dibuka sampai Kamis 17.00") di **Setting > Pengguna & Pengumuman**; pesan tampil di bawah status. Disimpan di `settings`, key `pengumuman`.
**Jalankan `migrasi-pengumuman.sql` di Supabase dulu** (fungsi `info_login()`: status Input PB, pesan tambahan, judul & isi buatan admin; **jalankan ulang** bila sudah pernah dijalankan; aman diulang).
Sebelum SQL dijalankan, kartu otomatis memakai kalimat netral "Masuk untuk input & rekap PB".

