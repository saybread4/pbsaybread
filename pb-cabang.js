/* PB SAY BREAD - standar kolom CABANG.
   Semua isian cabang (kode singkat SBY/GRS/..., kode G301, "SIDOARJO (G301)", atau nama) diubah menjadi NAMA CABANG standar
   (SURABAYA, JEMBER, MALANG, JOMBANG, GRESIK). Sumber: tabel master_cabang (migrasi-master-cabang.sql);
   daftar di bawah hanya cadangan bila tabel belum bisa dibaca. Logikanya sama dengan fungsi database norm_cab(). */
(function () {
  const FALLBACK = [
    ['G004', 'JEMBER (G004)', 'JBR', 'JEMBER'],
    ['G025', 'MALANG (G025)', 'MLG', 'MALANG'],
    ['G148', 'JOMBANG (G148)', 'JBG', 'JOMBANG'],
    ['G261', 'JOMBANG 2 (G261)', 'JBG', 'JOMBANG'],
    ['G301', 'SIDOARJO (G301)', 'SBY', 'SURABAYA'],
    ['G305', 'GRESIK (G305)', 'GRS', 'GRESIK']
  ].map(a => ({ kdcb: a[0], detail: a[1], cab: a[2], cabang: a[3] }));
  let rows = FALLBACK, MAP = null;
  const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase();
  function build() {
    MAP = new Map();
    rows.forEach(r => [r.kdcb, r.detail, String(r.detail || '').replace(/\s*\([^)]*\)\s*$/, ''), r.cab, r.cabang].forEach(a => {
      a = clean(a); if (a && !MAP.has(a)) MAP.set(a, clean(r.cabang));
    }));
  }
  function norm(v) {
    const s = clean(v); if (!s || s === 'ALL') return s;
    if (!MAP) build();
    if (MAP.has(s)) return MAP.get(s);
    const m = s.match(/\((G\d+)\)/); if (m && MAP.has(m[1])) return MAP.get(m[1]);
    return s;   // tidak dikenal: apa adanya (pemanggil memeriksa dengan known())
  }
  const list = () => [...new Set(rows.map(r => clean(r.cabang)))].sort((a, b) => a.localeCompare(b, 'id'));
  const known = v => list().indexOf(norm(v)) > -1;
  const normList = v => [...new Set((Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map(norm).filter(Boolean))];

  // ambil master terbaru dari database (bila gagal, tetap pakai cadangan)
  let tries = 0;
  function refresh() {
    const sb = window.PBAPI && window.PBAPI.sb;
    if (!sb) { if (++tries < 10) setTimeout(refresh, 1000); return; }
    Promise.resolve(sb.from('master_cabang').select('kdcb,detail,cab,cabang')).then(r => {
      if (r && !r.error && r.data && r.data.length) { rows = r.data; MAP = null; }
    }).catch(() => {});
  }
  window.PBCAB = { norm, known, list, normList, rows: () => rows };
  setTimeout(refresh, 300);
})();
