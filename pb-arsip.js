/* PB SAY BREAD — Setting > Bersihkan Arsip (hanya administrator).
   Menampilkan isi arsip (berapa banyak, berapa lama, ukuran) dan menghapus arsip yang lebih lama dari N bulan.
   Butuh migrasi-arsip.sql (fungsi arsip_info + arsip_bersihkan). Batas simpan tersimpan di settings.arsip_cfg.
   Pemasangan: pb-setting.js memanggil PBARSIP.render(el, { head }) saat tab "Bersihkan Arsip" dibuka. */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const QA = (s, r) => Array.from((r || document).querySelectorAll(s));
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, c) => '<svg class="ic' + (c ? ' ' + c : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const sbc = () => window.PBAPI && window.PBAPI.sb;
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const say = (m, err) => { try { if (typeof toast === 'function') toast(m, !!err); } catch (e) { /* abaikan */ } };

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const pd = s => new Date(String(s).slice(0, 10) + 'T00:00:00Z');
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 });
  const fdate = s => { if (!s) return '-'; const d = pd(s); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  const fmon = b => MON[+String(b).slice(5, 7) - 1] + ' ' + String(b).slice(0, 4);
  const fbytes = b => { b = Number(b) || 0; return b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' MB'; };
  /* selisih kalender "4 bln 21 hr" dari tanggal s sampai t */
  function umur(s, t) {
    const a = pd(s), b = pd(t); if (b < a) return '0 hr';
    let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth(), d = b.getUTCDate() - a.getUTCDate();
    if (d < 0) { m--; d += new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 0)).getUTCDate(); }
    return (m > 0 ? m + ' bln' : '') + (m > 0 && d > 0 ? ' ' : '') + (d > 0 || m <= 0 ? d + ' hr' : '');
  }
  const clamp = v => Math.max(1, Math.min(36, Math.round(Number(v)) || 2));
  const isMiss = e => /arsip_info|arsip_bersihkan|Could not find the function|PGRST202|42883/i.test(((e && (e.code || '')) + ' ' + ((e && e.message) || e)));

  const RIWAYAT = ['pb_history', 'pb_snapshot', 'riwayat_po'];   // riwayat tidak dicentang otomatis
  const S = { bulan: 2, info: null, err: null, sel: {}, last: null, busy: false, req: 0, tSave: 0, tLoad: 0, head: '' };
  const live = () => !!Q('#arRoot');

  /* ---------------- data ---------------- */
  async function loadCfg() {
    try {
      const r = await sbc().from('settings').select('value').eq('key', 'arsip_cfg').maybeSingle();
      const v = !r.error && r.data && r.data.value;
      if (v && typeof v === 'object') { if (v.bulan > 0) S.bulan = clamp(v.bulan); S.last = v.terakhir || null; }
    } catch (e) { /* pakai bawaan 2 bulan */ }
  }
  async function saveCfg() {
    const r = await sbc().from('settings').upsert({ key: 'arsip_cfg', value: { bulan: S.bulan, terakhir: S.last } });
    if (r.error) throw new Error(/row-level security/i.test(r.error.message) ? 'Hanya administrator yang boleh mengubah pengaturan ini.' : r.error.message);
  }
  async function load() {
    const id = ++S.req;
    try {
      const r = await sbc().rpc('arsip_info', { p_bulan: S.bulan });
      if (id !== S.req) return;
      if (r.error) throw r.error;
      S.info = r.data; S.err = null;
      (S.info.tabel || []).forEach(t => { if (!(t.tabel in S.sel)) S.sel[t.tabel] = !RIWAYAT.includes(t.tabel); });
    } catch (e) {
      if (id !== S.req) return;
      S.err = isMiss(e) ? 'MIGRASI' : ((e && e.message) || String(e));
    }
    if (live()) draw();
  }

  /* ---------------- hitungan ---------------- */
  const tables = () => (S.info && S.info.tabel) || [];
  const canClean = t => !!t.kolom;
  const picked = () => tables().filter(t => canClean(t) && S.sel[t.tabel] && t.lewat > 0);
  function sums() {
    const T = tables(), o = { total: 0, bytes: 0, lewat: 0, oldest: null, newest: null };
    T.forEach(t => {
      o.total += Number(t.total) || 0; o.bytes += Number(t.bytes) || 0; o.lewat += Number(t.lewat) || 0;
      if (t.tertua && (!o.oldest || t.tertua < o.oldest)) o.oldest = t.tertua;
      if (t.terbaru && (!o.newest || t.terbaru > o.newest)) o.newest = t.terbaru;
    });
    return o;
  }

  /* ---------------- gambar ---------------- */
  function skeleton() {
    return '<div id="arRoot" class="ar"><div class="ar-tiles" id="arT"></div>'
      + '<div class="ar-two"><div class="sc ar-nh" id="arB"></div><div class="sc ar-nh" id="arH"></div></div>'
      + '<div class="sc ar-nh" id="arL"></div>'
      + '<div class="snote" id="arN" style="margin-top:14px"></div></div>';
  }
  function draw() {
    const root = Q('#arRoot'); if (!root) return;
    if (S.err === 'MIGRASI') { root.outerHTML = '<div id="arRoot" class="snote warn"><b>Fitur Bersihkan Arsip belum aktif di database.</b> Jalankan file <code>migrasi-arsip.sql</code> sekali di Supabase → SQL Editor, lalu klik <b>Muat ulang</b>.</div>'; return; }
    if (S.err) { root.outerHTML = '<div id="arRoot" class="snote">Gagal memuat arsip: ' + E(S.err) + '</div>'; return; }
    if (!S.info) return;
    if (!Q('#arT')) root.outerHTML = skeleton();
    drawTiles(); drawBatas(); drawHist(); drawList(); drawNote();
  }

  function tile(cls, lbl, val, sub) {
    return '<div class="ar-tile ' + cls + '"><small>' + E(lbl) + '</small><b>' + val + '</b><span>' + sub + '</span></div>';
  }
  function drawTiles() {
    const I = S.info, s = sums(), box = Q('#arT'); if (!box) return;
    const pct = s.total ? Math.round(s.lewat / s.total * 100) : 0;
    const dbp = I.db_bytes ? ' · ' + (s.bytes / I.db_bytes * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '% dari database' : '';
    const L = S.last;
    let lastV = 'Belum pernah', lastS = 'Belum ada catatan pembersihan';
    if (L && L.at) {
      const dt = new Date(L.at);
      lastV = fdate(dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }));
      lastS = dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).replace('.', ':') + ' · ' + n0(L.baris) + ' baris' + (L.oleh ? ' · ' + E(L.oleh) : '');
    }
    box.innerHTML =
      tile('', 'Total arsip', n0(s.total) + ' <em>baris</em>', n0(tables().length) + ' arsip · ' + fbytes(s.bytes) + dbp)
      + tile('', 'Data tertua', s.oldest ? E(umur(s.oldest, I.hari_ini)) : '-', s.oldest ? 'sejak ' + fdate(s.oldest) : 'Arsip masih kosong')
      + tile(s.lewat > 0 ? 'warn' : 'ok', 'Melewati batas', n0(s.lewat) + ' <em>baris</em>', s.lewat > 0 ? pct + '% dari arsip · sebelum ' + fdate(I.batas) : 'Tidak ada yang perlu dibersihkan')
      + tile('', 'Terakhir dibersihkan', lastV, lastS);
  }

  /* kartu batas simpan: kontrol dipasang sekali, hanya bagian teks yang diperbarui */
  function drawBatas() {
    const box = Q('#arB'); if (!box) return;
    if (!Q('#arN2', box)) {
      box.innerHTML = '<h4>Batas simpan arsip</h4><p>Arsip yang lebih lama dari batas ini dianggap kedaluwarsa dan ikut dibersihkan.</p>'
        + '<div class="ar-step"><button type="button" id="arMn" aria-label="Kurangi satu bulan">−</button>'
        + '<input class="in num" id="arN2" type="number" min="1" max="36" step="1" inputmode="numeric" aria-label="Batas simpan dalam bulan"><button type="button" id="arPl" aria-label="Tambah satu bulan">+</button><span class="ar-u">bulan</span></div>'
        + '<div class="opts" id="arPr" style="margin-top:12px">' + [1, 2, 3, 6].map(v => '<button type="button" data-v="' + v + '">' + v + ' bln</button>').join('') + '</div>'
        + '<div id="arBt"></div>';
      Q('#arMn', box).onclick = () => setBulan(S.bulan - 1);
      Q('#arPl', box).onclick = () => setBulan(S.bulan + 1);
      Q('#arN2', box).onchange = e => setBulan(e.target.value);
      Q('#arPr', box).onclick = e => { const b = e.target.closest('button'); if (b) setBulan(b.dataset.v); };
    }
    const inp = Q('#arN2', box); if (document.activeElement !== inp) inp.value = S.bulan;
    QA('#arPr button', box).forEach(b => b.classList.toggle('on', +b.dataset.v === S.bulan));
    ['#arMn', '#arPl', '#arN2'].forEach(i => { Q(i, box).disabled = S.busy; });
    Q('#arBt', box).innerHTML = '<div class="ar-cut">' + ic('trash') + '<span>Dihapus: arsip sebelum <b>' + E(fdate(S.info.batas)) + '</b></span></div>'
      + (S.bulan < 2 ? '<div class="snote warn" style="margin-top:10px">Rata-rata PB per minggu di PO TAKAKI memakai 4 minggu terakhir. Dengan batas 1 bulan hasilnya bisa berubah. Disarankan minimal <b>2 bulan</b>.</div>' : '');
  }

  function drawHist() {
    const box = Q('#arH'); if (!box) return;
    const m = {}; tables().forEach(t => (t.bulan || []).forEach(x => { m[x.b] = (m[x.b] || 0) + Number(x.n); }));
    let rows = Object.keys(m).sort().reverse().map(b => ({ b: b, n: m[b] }));
    if (rows.length > 13) { const rest = rows.slice(12).reduce((a, x) => a + x.n, 0); rows = rows.slice(0, 12).concat([{ b: '', n: rest, older: true }]); }
    const bm = String(S.info.batas).slice(0, 7), mx = rows.reduce((a, x) => Math.max(a, x.n), 0) || 1;
    box.innerHTML = '<h4>Sebaran umur data</h4><p>Jumlah baris arsip per bulan (semua arsip digabung).</p>'
      + (rows.length ? '<div class="ar-h">' + rows.map(x => {
        const cls = x.older ? 'old' : x.b < bm ? 'old' : x.b === bm ? 'mid' : '';
        return '<div class="ar-hr ' + cls + '"><span>' + (x.older ? 'Lebih lama' : E(fmon(x.b))) + '</span><div class="ar-hb"><i style="width:' + Math.max(2, Math.round(x.n / mx * 100)) + '%"></i></div><em>' + n0(x.n) + '</em></div>';
      }).join('') + '</div><div class="ar-lg"><span><i style="background:#6366f1"></i>Disimpan</span><span><i style="background:#f59e0b"></i>Sebagian dihapus</span><span><i style="background:#ef4444"></i>Dihapus</span></div>'
        : '<div class="empty" style="padding:22px 0"><div class="e">' + ic('inbox', 'o') + '</div>Arsip masih kosong.</div>');
  }

  function drawList() {
    const box = Q('#arL'), T = tables(); if (!box) return;
    const s = sums(), allOn = T.filter(canClean).every(t => S.sel[t.tabel]);
    box.innerHTML = '<h4>Isi arsip</h4><p>Centang arsip yang ingin dibersihkan. Hanya baris yang lebih lama dari batas simpan yang dihapus. <b>Riwayat PB dan Riwayat PO</b> tidak dicentang otomatis.</p>'
      + '<div class="tw"><table class="mt ar-tb" style="min-width:640px"><thead><tr><th class="ck" style="width:34px"><input type="checkbox" id="arAll" aria-label="Pilih semua"' + (allOn ? ' checked' : '') + (S.busy ? ' disabled' : '') + '></th>'
      + '<th>ARSIP</th><th class="r">BARIS</th><th class="r">UKURAN</th><th>DATA TERTUA</th><th>DATA TERBARU</th><th class="r">MELEWATI BATAS</th></tr></thead><tbody>'
      + (T.length ? T.map(t => {
        const ok = canClean(t), pct = t.total ? Math.round(t.lewat / t.total * 100) : 0;
        return '<tr class="' + (ok ? '' : 'ar-off') + '"><td class="ck"><input type="checkbox" data-t="' + E(t.tabel) + '" aria-label="Bersihkan ' + E(t.label) + '"' + (ok && S.sel[t.tabel] ? ' checked' : '') + (ok && !S.busy ? '' : ' disabled') + '></td>'
          + '<td><b>' + E(t.label) + '</b><small>' + E(t.tabel) + (ok ? ' · kolom ' + E(t.kolom) : '') + '</small></td>'
          + '<td class="r">' + n0(t.total) + '</td><td class="r">' + fbytes(t.bytes) + '</td>'
          + (ok ? '<td>' + (t.tertua ? E(fdate(t.tertua)) + '<small>' + E(umur(t.tertua, S.info.hari_ini)) + ' lalu</small>' : '<span class="note">-</span>') + '</td>'
            + '<td>' + (t.terbaru ? E(fdate(t.terbaru)) : '<span class="note">-</span>') + '</td>'
            + '<td class="r">' + (t.lewat > 0 ? '<b class="ar-red">' + n0(t.lewat) + '</b><div class="ar-m"><i style="width:' + Math.max(3, pct) + '%"></i></div>' : '<span class="ar-ok">' + ic('check') + 'Bersih</span>') + '</td>'
            : '<td colspan="3"><span class="note">Kolom tanggal tidak dikenali, tidak bisa dibersihkan otomatis.</span></td>') + '</tr>';
      }).join('') : '<tr><td colspan="7"><span class="note">Belum ada tabel arsip yang terdeteksi.</span></td></tr>')
      + '</tbody>' + (T.length ? '<tfoot><tr><td></td><td>Total</td><td class="r">' + n0(s.total) + '</td><td class="r">' + fbytes(s.bytes) + '</td><td></td><td></td><td class="r">' + n0(s.lewat) + '</td></tr></tfoot>' : '') + '</table></div>'
      + '<div class="ar-act" id="arAct"></div>';
    Q('#arAll', box).onchange = e => { T.filter(canClean).forEach(t => { S.sel[t.tabel] = e.target.checked; }); drawList(); };
    QA('[data-t]', box).forEach(c => { c.onchange = () => { S.sel[c.dataset.t] = c.checked; drawAct(); const a = Q('#arAll'); if (a) a.checked = T.filter(canClean).every(t => S.sel[t.tabel]); }; });
    drawAct();
  }

  function drawAct() {
    const box = Q('#arAct'); if (!box) return;
    const P = picked(), tot = P.reduce((a, t) => a + Number(t.lewat), 0);
    box.innerHTML = '<div class="ar-sumt">' + (tot > 0 ? 'Akan dihapus <b>' + n0(tot) + '</b> baris dari <b>' + P.length + '</b> arsip · sebelum ' + E(fdate(S.info.batas))
      : (sums().lewat > 0 ? 'Centang minimal satu arsip yang punya data melewati batas.' : 'Semua arsip masih dalam batas simpan.')) + '</div>'
      + '<button type="button" class="b ar-go" id="arGo"' + (tot > 0 && !S.busy ? '' : ' disabled') + '>' + ic('trash') + 'Bersihkan sekarang</button>';
    Q('#arGo', box).onclick = go;
  }
  function drawNote() {
    const n = Q('#arN'); if (!n) return;
    n.innerHTML = '<b>Yang dibersihkan hanya arsip (riwayat).</b> Input PB, PB Manual, jadwal, item, stok, dan akun tidak tersentuh. Setelah dihapus, data <b>tidak bisa dikembalikan</b>.'
      + '<br>Ukuran di Supabase baru mengecil setelah database merapikan ruangnya sendiri (otomatis, bisa beberapa jam). Tabel lain berawalan <code>arsip_</code> ikut terdeteksi otomatis.';
  }

  /* ---------------- aksi ---------------- */
  function setBulan(v) {
    const n = clamp(v); if (S.busy) return;
    if (n === S.bulan) { drawBatas(); return; }
    S.bulan = n; drawBatas();
    clearTimeout(S.tSave); S.tSave = setTimeout(async () => { try { await saveCfg(); say('Batas simpan ' + S.bulan + ' bulan disimpan'); } catch (e) { say('Gagal menyimpan: ' + e.message, true); } }, 600);
    clearTimeout(S.tLoad); S.tLoad = setTimeout(load, 350);
  }
  function go() {
    const P = picked(), tot = P.reduce((a, t) => a + Number(t.lewat), 0); if (!tot || S.busy) return;
    const ask = window.pbConfirm || ((m, f) => f());
    ask('Hapus arsip yang lebih lama dari ' + S.bulan + ' bulan (sebelum ' + fdate(S.info.batas) + ')?\n\n'
      + P.map(t => '• ' + t.label + ': ' + n0(t.lewat) + ' baris').join('\n')
      + '\n\nTotal ' + n0(tot) + ' baris. Tidak bisa dikembalikan.', run, 'Hapus ' + n0(tot) + ' baris');
  }
  function prog(label, done, total) {
    const b = Q('#arAct'); if (!b) return;
    const w = total ? Math.min(100, Math.round(done / total * 100)) : 0;
    b.innerHTML = '<div class="ar-prog"><div class="ar-pt"><span class="spin"></span>Membersihkan ' + E(label) + '…</div><div class="ar-bar"><i style="width:' + w + '%"></i></div><small>' + n0(done) + ' dari ' + n0(total) + ' baris</small></div>';
  }
  async function run() {
    const P = picked(), total = P.reduce((a, t) => a + Number(t.lewat), 0); if (!total) return;
    S.busy = true; drawBatas(); QA('#arL input').forEach(i => { i.disabled = true; });
    const per = {}; let done = 0, fail = null;
    try {
      for (const t of P) {
        prog(t.label, done, total);
        for (let i = 0; i < 500; i++) {   // kelompok 5.000 baris per panggilan, ulangi sampai habis
          const r = await sbc().rpc('arsip_bersihkan', { p_bulan: S.bulan, p_tabel: t.tabel, p_maks: 5000 });
          if (r.error) throw new Error(r.error.message);
          const o = r.data || {}, n = Number(o.terhapus) || 0;
          done += n; per[t.label] = (per[t.label] || 0) + n; prog(t.label, done, total);
          if (!n || !Number(o.sisa)) break;
        }
      }
    } catch (e) { fail = e; }
    S.busy = false;
    if (done > 0) {
      const d = gD();
      S.last = { at: new Date().toISOString(), bulan: S.bulan, baris: done, oleh: (d && d.user && d.user.name) || '', tabel: per };
      try { await saveCfg(); } catch (e) { /* catatan terakhir gagal disimpan: tidak menghalangi */ }
      try { if (window.PBPOTAKAKI && window.PBPOTAKAKI.invalidate) window.PBPOTAKAKI.invalidate(); } catch (e) { /* abaikan */ }
    }
    if (fail) say('Berhenti di tengah jalan: ' + fail.message + (done ? ' (' + n0(done) + ' baris sudah terhapus)' : ''), true);
    else say(n0(done) + ' baris arsip dihapus');
    await load();
  }

  /* ---------------- titik masuk dari pb-setting.js ---------------- */
  async function render(el, h) {
    const rl = '<button type="button" class="b s" id="arRl">' + ic('refresh') + 'Muat ulang</button>';
    S.head = h && h.head ? h.head('inbox', 'Bersihkan Arsip', 'Lihat isi arsip, lalu hapus data yang sudah lama', rl) : '';
    el.innerHTML = S.head + '<div id="arRoot" class="card empty"><span class="spin"></span><div>Memuat arsip…</div></div>';
    const b = Q('#arRl', el); if (b) b.onclick = () => { if (S.busy) return; const r = Q('#arRoot'); if (r && !Q('#arT')) r.outerHTML = '<div id="arRoot" class="card empty"><span class="spin"></span><div>Memuat arsip…</div></div>'; S.err = null; load(); };
    S.info = null; S.err = null;
    await loadCfg();
    if (!live()) return;
    await load();
  }
  window.PBARSIP = { render };
})();
