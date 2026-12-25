/* PB SAY BREAD — Setting > Jadwal & Zona (satu pengaturan untuk semua halaman).
   Tab: Jadwal minggu (geser / urutan mobil / hapus / libur / keterangan) · Pola tetap · Zona & area · Toko mingguan.
   Data disimpan di database (tabel jadwal_ovr, jadwal_libur, jadwal, zona; lihat migrasi-jadwal.sql), sehingga
   Input PB, Rekap, Simulasi Outbound, Jadwal Kirim, Stock, dst. langsung mengikuti. Minggu berjalan sudah dibekukan. */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const QA = (s, r) => Array.from((r || document).querySelectorAll(s));
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sbc = () => window.PBAPI && window.PBAPI.sb;
  const say = (m, err) => { try { if (typeof toast === 'function') toast(m, !!err); } catch (e) { /* abaikan */ } };
  const DN = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const pd = s => { const p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const add = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
  const fm = s => { const d = pd(s); return d.getDate() + ' ' + MN[d.getMonth()]; };
  const fl = s => { const d = pd(s); return DN[(d.getDay() + 6) % 7] + ', ' + d.getDate() + ' ' + MN[d.getMonth()] + ' ' + d.getFullYear(); };
  const dn = s => DN[(pd(s).getDay() + 6) % 7];
  const f0 = n => Math.round(+n || 0).toLocaleString('id-ID');
  const S = { tab: 'minggu', mon: null, data: null, pola: null, busy: false, drag: null, err: null, newZona: '', tmr: 0, ctx: null };

  /* ---------- gaya ---------- */
  function css() {
    if (Q('#jbCss')) return;
    const s = document.createElement('style'); s.id = 'jbCss';
    s.textContent = [
      '.jb-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}.jb-tabs button{border:1px solid var(--bd,#d8dcef);background:#fff;border-radius:99px;padding:6px 14px;font-weight:700;font-size:13px;cursor:pointer;color:var(--br,#3730a3)}',
      '.jb-tabs button.on{background:var(--br,#3730a3);color:#fff;border-color:var(--br,#3730a3)}',
      '.jb-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}.jb-bar b{font-size:15px}.jb-bar .sp{flex:1}',
      '.jb-sum{display:flex;gap:6px;flex-wrap:wrap}.jb-sum span{background:#eef0ff;color:#3730a3;border-radius:99px;padding:3px 10px;font-size:12px;font-weight:700}',
      '.jb-note{font-size:12px;color:#475569;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;padding:7px 10px;margin-bottom:10px;line-height:1.45}',
      '.jb-warn{background:#fff8db;border-color:#f0b400;color:#78350f}',
      '.jb-grid{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(188px,1fr);gap:8px;overflow-x:auto;padding-bottom:8px;align-items:start}',
      '.jb-col{background:#f6f7fd;border:1px solid #e2e5f5;border-radius:11px;min-height:150px;display:flex;flex-direction:column}',
      '.jb-col.lib{background:#fef2f2;border-color:#fca5a5}.jb-col.dro{outline:2px dashed #6366f1;background:#eef0ff}',
      '.jb-ch{padding:7px 8px 5px;border-bottom:1px solid #e2e5f5;display:flex;align-items:center;gap:4px}.jb-ch b{font-size:13px;line-height:1.15}.jb-ch small{display:block;font-weight:600;color:#64748b;font-size:11px}',
      '.jb-ch .sp{flex:1}.jb-ch button{border:1px solid #cfd4ee;background:#fff;border-radius:7px;font-size:11px;font-weight:700;padding:3px 7px;cursor:pointer;color:#3730a3}',
      '.jb-lbadge{display:inline-block;background:#dc2626;color:#fff;border-radius:5px;font-size:10px;padding:1px 5px;margin-top:2px}',
      '.jb-col.lw{opacity:.6}.jb-card.lw{cursor:default}.jb-lw{font-size:10px;font-weight:800;color:#64748b}',
      '.jb-slot{border:1px dashed #cbd0ea;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:11px;color:#94a3b8;min-height:40px;box-sizing:border-box}',
      '.jb-body{padding:6px;display:flex;flex-direction:column;gap:6px;flex:1;min-height:60px}',
      '.jb-card{background:#fff;border:1px solid #d8dcef;border-radius:9px;padding:6px 7px;cursor:grab;font-size:12px;line-height:1.35}',
      '.jb-card.mv{background:#ffedd5;border-color:#fdba74}.jb-card.dl{background:#fee2e2;border-color:#f87171;cursor:default}.jb-card.dg{opacity:.45}',
      '.jb-ct{display:flex;align-items:center;gap:5px}.jb-pos{background:#3730a3;color:#fff;border-radius:6px;min-width:18px;text-align:center;font-size:11px;font-weight:800;padding:1px 3px}',
      '.jb-z{font-size:15px;font-weight:800}.jb-card .sp{flex:1}',
      '.jb-ib{border:0;background:#eef0ff;color:#3730a3;border-radius:6px;width:22px;height:22px;font-size:11px;cursor:pointer;padding:0;font-weight:800}.jb-ib.d{background:#fee2e2;color:#b91c1c}',
      '.jb-m{color:#475569}.jb-k{color:#b91c1c;font-weight:700}.jb-mvt{color:#b45309;font-weight:700;font-size:11px}',
      '.jb-chip{display:inline-block;border-radius:5px;padding:0 6px;font-size:10px;font-weight:800;margin-right:4px}.jb-chip.DEKAT{background:#ccfbf1;color:#115e59}.jb-chip.MENENGAH{background:#fef9c3;color:#854d0e}.jb-chip.JAUH{background:#e0e7ff;color:#3730a3}',
      '.jb-free{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.jb-free span{background:#fff;border:1px solid #d8dcef;border-radius:99px;padding:3px 4px 3px 10px;font-size:12px;font-weight:700;display:inline-flex;align-items:center;gap:6px}',
      '.jb-free button{border:0;background:#3730a3;color:#fff;border-radius:99px;font-size:11px;font-weight:700;padding:2px 9px;cursor:pointer}',
      '.jb-tw{overflow:auto;max-height:68vh;border:1px solid #e2e5f5;border-radius:10px}.jb-t{border-collapse:collapse;width:100%;font-size:12.5px}.jb-t th{position:sticky;top:0;background:#3730a3;color:#fff;padding:6px 8px;text-align:left;white-space:nowrap}',
      '.jb-t td{padding:4px 6px;border-top:1px solid #eceffa;vertical-align:middle}.jb-t input,.jb-t select{width:100%;min-width:70px;border:1px solid #cfd4ee;border-radius:7px;padding:4px 6px;font:inherit;background:#fff}',
      '.jb-t tr.ch td{background:#fffbeb}.jb-t .act{white-space:nowrap}.jb-t .act button{margin-right:4px}',
      '.jb-ov{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:9999;padding:12px}',
      '.jb-md{background:#fff;border-radius:14px;padding:16px;width:min(94vw,420px);max-height:90vh;overflow:auto;box-shadow:0 14px 40px rgba(0,0,0,.3)}',
      '.jb-md h3{margin:0 0 4px;color:#3730a3;font-size:16px}.jb-md .s{font-size:12px;color:#64748b;margin-bottom:8px}',
      '.jb-md label{display:block;font-weight:700;font-size:12px;margin:9px 0 3px;color:#3730a3}.jb-md input,.jb-md select{width:100%;box-sizing:border-box;border:1px solid #cfd4ee;border-radius:8px;padding:7px 9px;font:inherit}',
      '.jb-md .bt{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap}.jb-md .lr{display:flex;align-items:center;gap:8px;margin:5px 0}.jb-md .lr b{min-width:42px}',
      '.jb-md .hint{font-size:11px;color:#64748b;margin-top:3px}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ---------- akses database ---------- */
  async function rpc(fn, args) {
    const s = sbc(); if (!s) throw new Error('Koneksi belum siap');
    const r = await s.rpc(fn, args || {});
    if (r.error) {
      const miss = r.error.code === 'PGRST202' || r.error.code === '42883' || /could not find the function|does not exist/i.test(r.error.message || '');
      const e = new Error(miss ? 'MIGRASI' : (r.error.message || 'Terjadi kesalahan')); e.miss = miss; throw e;
    }
    return r.data;
  }
  let rfT = 0;
  function refreshApp() {   // halaman lain (Input PB, Rekap, Outbound, Jadwal Kirim ...) memuat ulang data jadwal terbaru
    clearTimeout(rfT);
    rfT = setTimeout(() => {
      try { if (typeof JDW !== 'undefined') JDW = null; } catch (e) { /* abaikan */ }
      try { const s = sbc(); if (s) s.rpc('request_snapshot').then(() => { }, () => { }); } catch (e) { /* abaikan */ }
      try { if (typeof loadData === 'function') loadData(true, true); } catch (e) { /* abaikan */ }
    }, 1800);
  }
  async function send(ops, msg) {
    if (!ops || !ops.length) { await loadWeek(); paint(); return; }
    if (S.busy) return; S.busy = true; paint();
    try { await rpc('jadwal_edit_apply', { p_ops: ops }); say(msg || 'Jadwal disimpan'); refreshApp(); }
    catch (e) { say(e.miss ? 'Jalankan migrasi-jadwal.sql dulu' : e.message, true); }
    S.busy = false;
    try { await loadWeek(); } catch (e) { S.err = e; }
    paint();
  }
  async function loadWeek() {
    S.err = null;
    try { S.data = await rpc('jadwal_edit_get', { p_mon: S.mon || null }); S.mon = S.data.mon; }
    catch (e) { S.err = e; S.data = null; }
  }
  async function loadPola() {
    try { S.pola = await rpc('jadwal_pola_get'); S.err = null; } catch (e) { S.err = e; S.pola = null; }
  }

  /* ---------- tata letak papan ---------- */
  const layoutOf = () => { const L = {}; S.data.days.forEach(d => { L[d.d] = d.items.map(i => Object.assign({}, i)); }); return L; };
  function relocate(fromD, zk, toD, idx) {
    const L = layoutOf(), src = L[fromD], k = src.findIndex(i => i.zk === zk); if (k < 0) return null;
    const it = src.splice(k, 1)[0], dst = L[toD];
    idx = Math.max(0, Math.min(idx, dst.length)); dst.splice(idx, 0, it);
    return { L, it, dates: fromD === toD ? [fromD] : [fromD, toD] };
  }
  const opsFor = (L, dates) => { const o = []; dates.forEach(d => L[d].forEach((i, n) => o.push({ op: 'set', zk: i.zk, zona: i.z, asal: i.asal, tgl: d, mobil: n + 1, ket: i.ket || '' }))); return o; };
  const dayOf = d => S.data.days.find(x => x.d === d);
  const lewat = d => !!(S.data && d < S.data.today);   // tanggal yang sudah lewat tidak bisa diubah
  const awal = () => S.data.cur || S.data.nm;          // minggu paling awal yang bisa dibuka
  function moveTo(fromD, zk, toD, idx, msg) {
    const td = dayOf(toD);
    if (lewat(fromD) || lewat(toD)) { say('Tanggal yang sudah lewat tidak bisa diubah.', true); paint(); return; }
    if (td && td.isLibur && toD !== fromD) { say('Tanggal ' + fm(toD) + ' libur. Pilih hari lain.', true); return; }
    const r = relocate(fromD, zk, toD, idx); if (!r) return;
    const cur = dayOf(fromD).items.findIndex(i => i.zk === zk);
    if (fromD === toD && cur === idx) { paint(); return; }
    send(opsFor(r.L, r.dates), msg || ('Zona ' + r.it.z + ' dipindah ke ' + fl(toD)));
  }

  /* ---------- tab: jadwal minggu ---------- */
  function weekLabel() {
    const n = Math.round((pd(S.mon) - pd(S.data.nm)) / 604800000);
    return (n < 0 ? 'Minggu berjalan' : n === 0 ? 'Minggu depan' : n + ' minggu lagi (rencana)') + ' · ' + fm(S.mon) + ' – ' + fl(add(S.mon, 5)).split(', ')[1];
  }
  function card(it, d, di) {
    const mvt = it.mv ? '<div class="jb-mvt">dipindah dari ' + E(dn(it.asal)) + ' ' + E(fm(it.asal)) + '</div>' : '';
    const info = [it.cab ? E(it.cab) : '', f0(it.n) + ' toko', it.pb ? f0(it.pb) + ' PB' : ''].filter(Boolean).join(' · ');
    const kunci = lewat(d);
    return '<div class="jb-card' + (it.mv ? ' mv' : '') + (kunci ? ' lw' : '') + '" draggable="' + !kunci + '" data-d="' + d + '" data-zk="' + E(it.zk) + '">'
      + '<div class="jb-ct"><span class="jb-pos" title="Nomor mobil">' + it.pos + '</span><span class="jb-z">' + E(it.z) + '</span><span class="sp"></span>'
      + (kunci ? '' : '<button class="jb-ib" data-a="up" title="Naik">▲</button><button class="jb-ib" data-a="dn" title="Turun">▼</button><button class="jb-ib" data-a="ed" title="Ubah">✎</button><button class="jb-ib d" data-a="del" title="Hapus dari minggu ini">✕</button>') + '</div>'
      + '<div class="jb-m">' + info + '</div>'
      + (it.jarak || it.area ? '<div class="jb-m">' + (it.jarak ? '<span class="jb-chip ' + E(it.jarak) + '">' + E(it.jarak) + '</span>' : '') + E(it.area) + '</div>' : '')
      + mvt + (it.ket ? '<div class="jb-k">' + E(it.ket) + '</div>' : '') + '</div>';
  }
  function delCard(h) {
    return '<div class="jb-card dl" data-zk="' + E(h.zk) + '" data-asal="' + E(h.asal) + '"><div class="jb-ct"><span class="jb-z">' + E(h.z) + '</span><span class="sp"></span>'
      + (lewat(h.asal) ? '' : '<button class="jb-ib" data-a="back" title="Kembalikan ke jadwal">↺</button>') + '</div>'
      + '<div class="jb-m">' + f0(h.n) + ' toko' + (h.pb ? ' · ' + f0(h.pb) + ' PB' : '') + '</div>'
      + '<div class="jb-k">' + E(h.ket ? h.ket + ' ' : '') + '( ZONA DI HAPUS )</div></div>';
  }
  function paneMinggu(el) {
    const D = S.data;
    if (!D) { el.innerHTML = errBox(); return; }
    let nz = 0, nt = 0, np = 0;
    D.days.forEach(d => d.items.forEach(i => { nz++; nt += i.n; np += i.pb; }));
    const showSun = D.days[6].items.length || D.days[6].isLibur || D.hapus.some(h => h.asal === D.days[6].d);
    const cols = D.days.slice(0, showSun ? 7 : 6).map(d => {
      const hs = D.hapus.filter(h => h.asal === d.d);
      /* nomor mobil yang kosong tetap diberi tempat agar mobil yang sama sejajar antar hari */
      let kartu = '', no = 1;
      d.items.forEach(i => { for (; no < i.pos; no++) kartu += '<div class="jb-slot" data-no="' + no + '">Mobil ' + no + ' kosong</div>'; kartu += card(i, d.d); no = i.pos + 1; });
      return '<div class="jb-col' + (d.isLibur ? ' lib' : '') + (lewat(d.d) ? ' lw' : '') + '" data-d="' + d.d + '"><div class="jb-ch"><div><b>' + dn(d.d).toUpperCase() + '</b><small>' + fm(d.d) + '</small>'
        + (d.isLibur ? '<span class="jb-lbadge">LIBUR' + (d.libur ? ' · ' + E(d.libur) : '') + '</span>' : '') + '</div><span class="sp"></span>'
        + (lewat(d.d) ? '<span class="jb-lw">Sudah lewat</span>' : '<button data-a="lib" title="Tandai / batalkan libur">' + (d.isLibur ? 'Libur ✓' : 'Libur') + '</button>') + '</div>'
        + '<div class="jb-body" data-d="' + d.d + '">' + kartu + hs.map(delCard).join('')
        + (!d.items.length && !hs.length ? '<div class="jb-m" style="text-align:center;padding:14px 0;color:#94a3b8">Kosong</div>' : '') + '</div></div>';
    }).join('');
    const free = D.bebas.length ? '<div class="jb-note" style="margin-top:8px"><b>Zona tidak kirim minggu ini</b> (' + D.bebas.length + '). Klik <b>+ Tambah</b> untuk menariknya ke minggu ini.'
      + '<div class="jb-free">' + D.bebas.map(b => '<span>' + E(b.z) + '<small style="color:#64748b;font-weight:600">' + (b.mg ? E(b.mg) : '') + (b.asal ? ' · biasanya ' + E(fm(b.asal)) : '') + '</small><button data-a="free" data-zk="' + E(b.zk) + '">+ Tambah</button></span>').join('') + '</div></div>' : '';
    const tanpa = D.tanpa.length ? '<div class="jb-note jb-warn"><b>Zona punya toko tetapi belum punya pola jadwal:</b> '
      + D.tanpa.map(t => '<a href="#" data-a="mkpola" data-z="' + E(t.z) + '" style="font-weight:800">' + E(t.z) + '</a> (' + f0(t.n) + ' toko)').join(' · ') + '. Klik nama zona untuk membuat polanya.</div>' : '';
    el.innerHTML = '<div class="jb-bar"><button class="b s" data-a="prev"' + (S.mon <= awal() ? ' disabled' : '') + '>◀</button><b>' + E(weekLabel()) + '</b><button class="b s" data-a="next"' + (S.mon >= add(D.nm, 28) ? ' disabled' : '') + '>▶</button>'
      + '<span class="sp"></span><div class="jb-sum"><span>' + nz + ' zona</span><span>' + f0(nt) + ' toko</span><span>' + f0(np) + ' PB</span></div><button class="b p" data-a="share" title="Buat gambar JPG perubahan jadwal untuk dibagikan">Bagikan perubahan (JPG)</button><button class="b s" data-a="rl">Muat ulang</button></div>'
      + '<div class="jb-note">Seret kartu zona ke hari lain (atau pakai ▲ ▼ ✎ di kartu). Perubahan <b>langsung tersimpan</b> dan dipakai semua halaman: Input PB, PB Manual, Rekap Cabang, Simulasi Outbound, Jadwal Kirim, Stock, dan Download Master. '
      + 'Warna <span style="background:#ffedd5;padding:0 5px;border-radius:4px">oranye</span> = zona dipindah, <span style="background:#fee2e2;padding:0 5px;border-radius:4px">merah</span> = zona dihapus. Tanggal yang sudah lewat tidak bisa diubah.</div>'
      + tanpa + '<div class="jb-grid">' + cols + '</div>' + free;
  }

  /* ---------- modal ---------- */
  function modal(html, wire) {
    const ov = document.createElement('div'); ov.className = 'jb-ov'; ov.innerHTML = '<div class="jb-md">' + html + '</div>';
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    QA('[data-x]', ov).forEach(b => b.onclick = close);
    wire(ov, close); return ov;
  }
  const dayOpts = (sel, skipLib) => S.data.days.map(d => '<option value="' + d.d + '"' + (d.d === sel ? ' selected' : '') + ((d.isLibur && skipLib && d.d !== sel) || lewat(d.d) ? ' disabled' : '') + '>' + dn(d.d) + ' · ' + fm(d.d) + (d.isLibur ? ' · LIBUR' : '') + '</option>').join('');
  function openEdit(d, zk) {
    const day = dayOf(d), it = day.items.find(i => i.zk === zk); if (!it) return;
    modal('<h3>Ubah zona ' + E(it.z) + '</h3><div class="s">' + E(it.cab) + ' · ' + f0(it.n) + ' toko · jadwal asal ' + E(fl(it.asal)) + '</div>'
      + '<label>Tanggal kirim</label><select id="jbD">' + dayOpts(d, true) + '</select>'
      + '<label>Urutan / nomor mobil</label><select id="jbP"></select>'
      + '<label>Keterangan (tampil di Simulasi Outbound)</label><input id="jbK" maxlength="80" value="' + E(it.ket) + '" placeholder="mis. TAMBAHAN MOBIL, PINDAH KARENA LIBUR">'
      + '<label>Jarak group <span style="font-weight:400;color:#64748b">(berlaku semua minggu)</span></label><select id="jbJ"><option value="">—</option>' + ['DEKAT', 'MENENGAH', 'JAUH'].map(x => '<option' + (it.jarak === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>'
      + '<label>Area kirim <span style="font-weight:400;color:#64748b">(berlaku semua minggu)</span></label><input id="jbA" maxlength="120" value="' + E(it.area) + '" placeholder="mis. BANYUWANGI SELATAN">'
      + '<div class="bt">' + (it.ov ? '<button class="b s" id="jbR" style="margin-right:auto">Kembalikan ke jadwal asli</button>' : '') + '<button class="b s" data-x>Batal</button><button class="b p" id="jbS">Simpan</button></div>',
    (ov, close) => {
      const fillP = () => {
        const to = Q('#jbD', ov).value, n = dayOf(to).items.length + (to === d ? 0 : 1), sel = to === d ? it.pos : n;
        Q('#jbP', ov).innerHTML = Array.from({ length: n }, (_, i) => '<option value="' + (i + 1) + '"' + (i + 1 === sel ? ' selected' : '') + '>Mobil ' + (i + 1) + '</option>').join('');
      };
      fillP(); Q('#jbD', ov).onchange = fillP;
      const rs = Q('#jbR', ov); if (rs) rs.onclick = () => { close(); send([{ op: 'reset', zk: it.zk, asal: it.asal }], 'Zona ' + it.z + ' dikembalikan ke jadwal asli'); };
      Q('#jbS', ov).onclick = () => {
        const to = Q('#jbD', ov).value, pos = +Q('#jbP', ov).value, ket = Q('#jbK', ov).value.trim(), jr = Q('#jbJ', ov).value, ar = Q('#jbA', ov).value.trim();
        let ops = [];
        if (to !== d || pos !== it.pos || ket !== (it.ket || '')) {
          const r = relocate(d, zk, to, pos - 1); r.it.ket = ket; ops = opsFor(r.L, r.dates);
        }
        if (jr !== (it.jarak || '') || ar !== (it.area || '')) ops.push({ op: 'zona', zona: it.z, nama: it.nama || '', area: ar, tipe: jr });
        close(); send(ops, 'Zona ' + it.z + ' disimpan');
      };
    });
  }
  function openDel(d, zk) {
    const it = dayOf(d).items.find(i => i.zk === zk); if (!it) return;
    modal('<h3>Hapus zona ' + E(it.z) + ' dari jadwal?</h3><div class="s">' + fl(d) + ' · ' + f0(it.n) + ' toko' + (it.pb ? ' · ' + f0(it.pb) + ' PB' : '') + '</div>'
      + '<div class="jb-note jb-warn">Zona ini <b>tidak dikirim minggu ini</b>. PB toko di zona ini akan masuk daftar <b>PB tidak sesuai jadwal</b> sampai direvisi. Di Simulasi Outbound tampil merah. Bisa dikembalikan kapan saja.</div>'
      + '<label>Keterangan</label><input id="jbK" maxlength="60" placeholder="mis. LIBUR NATAL (kosongkan bila tidak perlu)">'
      + '<div class="bt"><button class="b s" data-x>Batal</button><button class="b p" id="jbS" style="background:#dc2626">Hapus zona</button></div>',
    (ov, close) => {
      Q('#jbS', ov).onclick = () => {
        const ket = Q('#jbK', ov).value.trim(), L = layoutOf(), src = L[d], k = src.findIndex(i => i.zk === zk); src.splice(k, 1);
        const ops = opsFor(L, [d]); ops.push({ op: 'set', zk: it.zk, zona: it.z, asal: it.asal, tgl: null, mobil: 0, ket: ket });
        close(); send(ops, 'Zona ' + it.z + ' dihapus dari jadwal');
      };
    });
  }
  function openLibur(d) {
    const day = dayOf(d), items = day.items;
    if (day.isLibur) {
      modal('<h3>Libur ' + E(fl(d)) + '</h3><div class="s">' + (day.libur ? E(day.libur) : 'Tanggal ditandai libur') + '</div>'
        + '<div class="jb-note">Membatalkan libur mengembalikan zona yang dihapus karena libur. Zona yang sudah dipindah ke hari lain tetap di tempatnya (kembalikan lewat ✎).</div>'
        + '<div class="bt"><button class="b s" data-x>Tutup</button><button class="b p" id="jbS">Batalkan libur</button></div>',
      (ov, close) => { Q('#jbS', ov).onclick = () => { close(); send([{ op: 'libur', tgl: d, on: false }], 'Libur ' + fm(d) + ' dibatalkan'); }; });
      return;
    }
    modal('<h3>Tandai libur ' + E(fl(d)) + '</h3><div class="s">Tanggal libur tidak bisa dipilih sebagai tujuan zona.</div>'
      + '<label>Keterangan libur</label><input id="jbK" maxlength="40" placeholder="mis. NATAL">'
      + (items.length ? '<label>' + items.length + ' zona terjadwal di tanggal ini</label>' + items.map((i, n) => '<div class="lr"><b>' + E(i.z) + '</b><select data-n="' + n + '"><option value="">Hapus dari jadwal</option>'
        + S.data.days.filter(x => x.d !== d && !x.isLibur && !lewat(x.d)).map(x => '<option value="' + x.d + '">Pindah ke ' + dn(x.d) + ' ' + fm(x.d) + '</option>').join('') + '</select></div>').join('')
        + '<div class="hint">Zona yang dihapus tampil merah di Simulasi Outbound dengan keterangan LIBUR.</div>' : '<div class="jb-note">Tidak ada zona terjadwal di tanggal ini.</div>')
      + '<div class="bt"><button class="b s" data-x>Batal</button><button class="b p" id="jbS">Tandai libur</button></div>',
    (ov, close) => {
      Q('#jbS', ov).onclick = () => {
        const ket = Q('#jbK', ov).value.trim(), lk = 'LIBUR' + (ket ? ' ' + ket : ''), ops = [{ op: 'libur', tgl: d, ket: ket, on: true }], L = layoutOf(), dates = [];
        items.forEach((it, n) => {
          const to = Q('[data-n="' + n + '"]', ov).value;
          if (!to) ops.push({ op: 'set', zk: it.zk, zona: it.z, asal: it.asal, tgl: null, mobil: 0, ket: lk });
          else { const x = Object.assign({}, it, { ket: 'PINDAH ' + lk }); L[to].push(x); if (dates.indexOf(to) < 0) dates.push(to); }
        });
        dates.forEach(t => L[t].forEach((i, n) => ops.push({ op: 'set', zk: i.zk, zona: i.z, asal: i.asal, tgl: t, mobil: n + 1, ket: i.ket || '' })));
        close(); send(ops, fm(d) + ' ditandai libur');
      };
    });
  }
  function openFree(zk) {
    const b = S.data.bebas.find(x => x.zk === zk); if (!b) return;
    modal('<h3>Tambah zona ' + E(b.z) + ' ke minggu ini</h3><div class="s">' + E(b.mg || '') + (b.asal ? ' · jadwal biasanya ' + E(fl(b.asal)) : '') + ' · ' + f0(b.n) + ' toko</div>'
      + '<label>Tanggal kirim</label><select id="jbD">' + dayOpts('', true) + '</select><label>Keterangan</label><input id="jbK" maxlength="80" placeholder="mis. TAMBAHAN">'
      + '<div class="bt"><button class="b s" data-x>Batal</button><button class="b p" id="jbS">Tambahkan</button></div>',
    (ov, close) => {
      Q('#jbS', ov).onclick = () => {
        const to = Q('#jbD', ov).value, n = dayOf(to).items.length;
        close(); send([{ op: 'set', zk: b.zk, zona: b.z, asal: b.asal, tgl: to, mobil: n + 1, ket: Q('#jbK', ov).value.trim() }], 'Zona ' + b.z + ' ditambahkan ke ' + fl(to));
      };
    });
  }

  /* ---------- tab: pola tetap ---------- */
  const MGS = ['MINGGU 1', 'MINGGU 2', 'PRIORITAS'];
  function polaRow(r, isNew) {
    return '<tr data-id="' + (r.id || '') + '"' + (isNew ? ' class="ch"' : '') + '><td><input data-f="zona" value="' + E(r.z || '') + '" style="min-width:60px;text-transform:uppercase"></td>'
      + '<td><input data-f="minggu" list="jbMg" value="' + E(r.mg || '') + '" style="min-width:100px"></td>'
      + '<td><input data-f="tanggal" type="date" value="' + E(r.tgl || '') + '"></td>'
      + '<td><input data-f="mobil" type="number" min="0" value="' + (r.mobil == null ? '' : r.mobil) + '" style="min-width:56px"></td>'
      + '<td><input data-f="interval_hari" type="number" min="0" value="' + (r.iv == null ? '' : r.iv) + '" placeholder="otomatis" style="min-width:76px"></td>'
      + '<td style="white-space:nowrap">' + (r.nx ? E(fm(r.nx)) + ' <small style="color:#64748b">(tiap ' + (r.step || '-') + ' hr)</small>' : '') + '</td>'
      + '<td class="act"><button class="b p" data-a="psave">Simpan</button>' + (r.id ? '<button class="b s" data-a="pdel">Hapus</button>' : '<button class="b s" data-a="pcancel">Batal</button>') + '</td></tr>';
  }
  function panePola(el) {
    if (!S.pola) { el.innerHTML = errBox(); return; }
    const q = (S.pq || '').toLowerCase(), rows = S.pola.rows.filter(r => !q || (r.z + ' ' + r.mg).toLowerCase().indexOf(q) > -1);
    el.innerHTML = '<div class="jb-note"><b>Pola tetap</b> = jadwal dasar yang berulang otomatis: <b>MINGGU 1 / MINGGU 2</b> tiap 14 hari, <b>PRIORITAS</b> tiap 7 hari (atau isi interval sendiri). '
      + '<b>Tanggal acuan</b> = salah satu tanggal kirim zona itu; tanggal berikutnya dihitung otomatis. Mengubah pola berlaku untuk semua minggu ke depan. Untuk perubahan satu minggu saja (geser, hapus, libur) pakai tab <b>Jadwal minggu</b>.</div>'
      + '<datalist id="jbMg">' + MGS.map(m => '<option value="' + m + '">').join('') + '</datalist>'
      + '<div class="jb-bar"><input class="in" id="jbPq" placeholder="Cari zona / kelompok…" value="' + E(S.pq || '') + '" style="max-width:220px"><span class="sp"></span><button class="b p" data-a="padd">+ Tambah pola</button></div>'
      + '<div class="jb-tw"><table class="jb-t"><thead><tr><th>Zona</th><th>Kelompok</th><th>Tanggal acuan</th><th>Mobil</th><th>Interval (hari)</th><th>Kirim berikutnya</th><th></th></tr></thead><tbody id="jbPb">'
      + (S.newZona !== null && S.newRow ? polaRow({ z: S.newZona, mg: 'MINGGU 1', mobil: 1 }, true) : '') + rows.map(r => polaRow(r)).join('') + '</tbody></table></div>';
    const qi = Q('#jbPq'); if (qi) qi.oninput = () => { S.pq = qi.value; panePola(el); const n = Q('#jbPq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
  }
  async function polaSave(tr) {
    const g = f => Q('[data-f="' + f + '"]', tr).value, op = { op: 'upsert', id: tr.dataset.id || null, zona: g('zona'), minggu: g('minggu'), tanggal: g('tanggal'), mobil: g('mobil') || 0, interval_hari: g('interval_hari') || null };
    try { await rpc('jadwal_pola_save', { p_ops: [op] }); say('Pola disimpan'); S.newRow = false; S.newZona = ''; await loadPola(); await loadWeek(); refreshApp(); }
    catch (e) { say(e.miss ? 'Jalankan migrasi-jadwal.sql dulu' : e.message, true); }
    paint();
  }
  async function polaDel(btn, tr) {
    if (!btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = 'Yakin hapus?'; btn.style.background = '#dc2626'; btn.style.color = '#fff'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.textContent = 'Hapus'; btn.style.cssText = ''; } }, 3500); return; }
    try { await rpc('jadwal_pola_save', { p_ops: [{ op: 'delete', id: tr.dataset.id }] }); say('Pola dihapus'); await loadPola(); await loadWeek(); refreshApp(); }
    catch (e) { say(e.message, true); }
    paint();
  }

  /* ---------- tab: zona & area ---------- */
  function paneZona(el) {
    if (!S.pola) { el.innerHTML = errBox(); return; }
    const q = (S.zq || '').toLowerCase(), rows = S.pola.zona.filter(r => !q || (r.z + ' ' + r.nama + ' ' + r.area).toLowerCase().indexOf(q) > -1);
    el.innerHTML = '<div class="jb-note"><b>Jarak group</b> dan <b>area kirim</b> dipakai di tabel PB PER ZONA (Simulasi Outbound, JPG, Excel, Download Master). Berlaku untuk semua minggu.</div>'
      + '<div class="jb-bar"><input class="in" id="jbZq" placeholder="Cari zona / area…" value="' + E(S.zq || '') + '" style="max-width:240px"><span class="sp"></span>'
      + '<input class="in" id="jbZn" placeholder="Kode zona baru" maxlength="12" style="width:120px;text-transform:uppercase"><button class="b s" data-a="zadd">+ Tambah zona</button></div>'
      + '<div class="jb-tw"><table class="jb-t"><thead><tr><th>Zona</th><th>Nama zona</th><th>Jarak group</th><th>Area kirim</th><th></th></tr></thead><tbody>'
      + rows.map(r => '<tr data-z="' + E(r.z) + '"><td><b>' + E(r.z) + '</b></td><td><input data-f="nama" value="' + E(r.nama) + '" maxlength="60"></td>'
        + '<td><select data-f="tipe"><option value="">—</option>' + ['DEKAT', 'MENENGAH', 'JAUH'].map(x => '<option' + (r.tipe === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></td>'
        + '<td><input data-f="area" value="' + E(r.area) + '" maxlength="120" style="min-width:220px"></td><td class="act"><button class="b p" data-a="zsave">Simpan</button></td></tr>').join('') + '</tbody></table></div>';
    const qi = Q('#jbZq'); if (qi) qi.oninput = () => { S.zq = qi.value; paneZona(el); const n = Q('#jbZq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
  }
  async function zonaSave(z, tr) {
    const g = f => Q('[data-f="' + f + '"]', tr).value;
    try { await rpc('jadwal_edit_apply', { p_ops: [{ op: 'zona', zona: z, nama: g('nama'), area: g('area'), tipe: g('tipe') }] }); say('Zona ' + z + ' disimpan'); await loadPola(); await loadWeek(); refreshApp(); }
    catch (e) { say(e.miss ? 'Jalankan migrasi-jadwal.sql dulu' : e.message, true); }
    paint();
  }

  /* ---------- kerangka ---------- */
  function errBox() {
    const e = S.err;
    if (e && e.miss) return '<div class="jb-note jb-warn"><b>Fitur belum aktif di database.</b> Jalankan file <code>migrasi-jadwal.sql</code> sekali di Supabase → SQL Editor, lalu muat ulang halaman ini.</div>';
    return '<div class="jb-note jb-warn">' + (e ? 'Gagal memuat: ' + E(e.message) : 'Memuat…') + '</div>';
  }
  const TABS = [['minggu', 'Jadwal minggu'], ['pola', 'Pola tetap'], ['zona', 'Zona & area'], ['toko', 'Toko mingguan']];
  /* tinggi judul hari dan kartu nomor mobil yang sama disamakan */
  function sejajar() {
    const g = Q('.jb-grid'); if (!g || !g.offsetParent) return;
    const cols = QA('.jb-col', g);
    const samakan = els => { els.forEach(x => { x.style.minHeight = ''; }); const h = Math.max(0, ...els.map(x => x.offsetHeight)); els.forEach(x => { x.style.minHeight = h + 'px'; x.style.boxSizing = 'border-box'; }); };
    samakan(cols.map(c => Q('.jb-ch', c)).filter(Boolean));
    const baris = cols.map(c => QA('.jb-body > .jb-card, .jb-body > .jb-slot', c));
    for (let i = 0; i < Math.max(0, ...baris.map(b => b.length)); i++) samakan(baris.map(b => b[i]).filter(Boolean));
  }
  let rsT = 0;
  window.addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(sejajar, 150); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(sejajar);

  function paint() {
    const el = S.el; if (!el || !el.isConnected) return;
    const keep = el.querySelector('.jb-grid'), sx = keep ? keep.scrollLeft : 0;
    el.innerHTML = '<div class="jb-tabs" id="jbTabs">' + TABS.map(t => '<button data-t="' + t[0] + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div><div id="jbBody"' + (S.busy ? ' style="opacity:.55;pointer-events:none"' : '') + '></div>';
    const b = Q('#jbBody', el);
    if (S.tab === 'minggu') { paneMinggu(b); sejajar(); requestAnimationFrame(sejajar); } else if (S.tab === 'pola') panePola(b); else if (S.tab === 'zona') paneZona(b);
    else if (S.ctx && S.ctx.toko) S.ctx.toko(b);
    const g = el.querySelector('.jb-grid'); if (g) g.scrollLeft = sx;
  }
  async function setTab(t) {
    S.tab = t; S.err = null; paint();
    if ((t === 'pola' || t === 'zona')) { await loadPola(); paint(); }
    if (t === 'minggu' && !S.data) { await loadWeek(); paint(); }
  }
  function wire(el) {
    el.onclick = async e => {
      const t = e.target.closest('#jbTabs button'); if (t) { setTab(t.dataset.t); return; }
      const a = e.target.closest('[data-a]'); if (!a) return;
      const act = a.dataset.a, cardEl = a.closest('.jb-card'), colEl = a.closest('.jb-col');
      if (act === 'mkpola') { e.preventDefault(); S.newZona = a.dataset.z; S.newRow = true; await setTab('pola'); return; }
      if (act === 'prev' || act === 'next') { S.mon = add(S.mon, act === 'next' ? 7 : -7); await loadWeek(); paint(); return; }
      if (act === 'share') { openShare(); return; }
      if (act === 'rl') { await loadWeek(); paint(); say('Jadwal dimuat ulang'); return; }
      if (act === 'lib') { openLibur(colEl.dataset.d); return; }
      if (act === 'free') { openFree(a.dataset.zk); return; }
      if (act === 'back') { send([{ op: 'reset', zk: cardEl.dataset.zk, asal: cardEl.dataset.asal }], 'Zona dikembalikan ke jadwal'); return; }
      if (cardEl && cardEl.dataset.d) {
        const d = cardEl.dataset.d, zk = cardEl.dataset.zk, i = dayOf(d).items.findIndex(x => x.zk === zk);
        if (act === 'ed') openEdit(d, zk);
        else if (act === 'del') openDel(d, zk);
        else if (act === 'up' && i > 0) moveTo(d, zk, d, i - 1, 'Urutan mobil diubah');
        else if (act === 'dn' && i < dayOf(d).items.length - 1) moveTo(d, zk, d, i + 1, 'Urutan mobil diubah');
        return;
      }
      const tr = a.closest('tr');
      if (act === 'padd') { S.newRow = true; S.newZona = ''; paint(); return; }
      if (act === 'pcancel') { S.newRow = false; paint(); return; }
      if (act === 'psave') polaSave(tr); else if (act === 'pdel') polaDel(a, tr);
      else if (act === 'zsave') zonaSave(tr.dataset.z, tr);
      else if (act === 'zadd') {
        const z = (Q('#jbZn', el).value || '').trim().toUpperCase(); if (!z) return;
        if (S.pola.zona.some(r => r.z.toUpperCase() === z)) { say('Zona sudah ada', true); return; }
        S.pola.zona.unshift({ z: z, nama: '', area: '', tipe: '' }); S.zq = ''; paint();
      }
    };
    /* seret & lepas */
    el.ondragstart = e => { const c = e.target.closest && e.target.closest('.jb-card[data-d]'); if (!c || S.busy) return; S.drag = { d: c.dataset.d, zk: c.dataset.zk }; c.classList.add('dg'); try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.dataset.zk); } catch (x) { /* abaikan */ } };
    el.ondragend = () => { S.drag = null; QA('.dg,.dro', el).forEach(x => x.classList.remove('dg', 'dro')); };
    el.ondragover = e => { if (!S.drag) return; const c = e.target.closest('.jb-col'); if (!c) return; e.preventDefault(); QA('.jb-col.dro', el).forEach(x => { if (x !== c) x.classList.remove('dro'); }); c.classList.add('dro'); };
    el.ondrop = e => {
      const c = e.target.closest('.jb-col'); if (!S.drag || !c) return; e.preventDefault();
      const g = S.drag; S.drag = null; QA('.dro', el).forEach(x => x.classList.remove('dro'));
      const cards = QA('.jb-card[data-d]', c).filter(x => x.dataset.zk !== g.zk || c.dataset.d !== g.d);
      let idx = cards.length; for (let i = 0; i < cards.length; i++) { const r = cards[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { idx = i; break; } }
      moveTo(g.d, g.zk, c.dataset.d, idx);
    };
  }


  /* ---------- bagikan perubahan jadwal (gambar JPG: sebelum / sesudah, ctn per zona, keterangan) ---------- */
  const sd = d => dn(d) + ', ' + fm(d);   // "Senin, 21 Des"
  const sdn = d => dn(d).slice(0, 3) + ' ' + d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(2, 4);   // "Sen 21-12-26"
  const SH_W = 1680;
  function shareHtml(note) {
    const D = S.data, FF = 'font-family:Calibri,Arial,sans-serif;';
    const showSun = D.days[6].items.length || D.days[6].isLibur || D.hapus.some(h => h.asal === D.days[6].d);
    const days = D.days.slice(0, showSun ? 7 : 6), lib = {};
    D.days.forEach(d => { if (d.isLibur) lib[d.d] = d.libur || ''; });
    const all = [];
    D.days.forEach(d => d.items.forEach(i => all.push({ zk: i.zk, z: i.z, n: +i.n || 0, pb: +i.pb || 0, cab: i.cab || '', area: i.area || '', jarak: i.jarak || '', ket: i.ket || '', pos: i.pos || 0, from: i.asal || d.d, to: d.d, del: false })));
    D.hapus.forEach(h => all.push({ zk: h.zk, z: h.z, n: +h.n || 0, pb: +h.pb || 0, cab: h.cab || '', area: h.area || '', jarak: h.jarak || '', ket: h.ket || '', pos: 999, from: h.asal, to: null, del: true }));
    const mvd = x => !x.del && x.from !== x.to, byZ = (a, b) => String(a.z).localeCompare(String(b.z));
    const nMv = all.filter(mvd).length, nDel = all.filter(x => x.del).length, nLib = Object.keys(lib).length, nCtn = all.filter(x => x.del).reduce((t, x) => t + x.pb, 0);   // total PB zona yang dihapus
    const wk = fm(S.mon).toUpperCase() + ' – ' + fl(add(S.mon, showSun ? 6 : 5)).split(', ')[1].toUpperCase();

    /* ---- grid BEFORE / AFTER (hari x mobil) ---- */
    const befOf = d => { const l = all.filter(x => x.from === d); return l.filter(x => !x.del && x.to === d).sort((a, b) => a.pos - b.pos).concat(l.filter(mvd).sort(byZ), l.filter(x => x.del).sort(byZ)); };
    const aftOf = d => all.filter(x => x.to === d).sort((a, b) => a.pos - b.pos);
    const B = days.map(d => befOf(d.d)), A = days.map(d => aftOf(d.d));
    const rows = Math.max(1, ...B.map(l => l.length), ...A.map(l => l.length));
    const BD = '1px solid #d5d9ee', W = Math.floor(100 / days.length) + '%';
    const hd = (d, isL) => '<th style="' + FF + 'width:' + W + ';background:' + (isL ? '#dc2626' : '#3730a3') + ';color:#ffffff;font-size:13px;font-weight:bold;padding:5px 4px;border:' + BD + ';text-align:center;line-height:1.25">' + E(dn(d.d).toUpperCase()) + '<br/><span style="font-weight:normal;font-size:12px">' + E(fm(d.d)) + (isL ? ' · LIBUR' : '') + '</span></th>';
    const head = '<thead><tr><th style="' + FF + 'width:46px;background:#1e1b6b;color:#ffffff;font-size:11px;padding:5px 2px;border:' + BD + '">$LBL</th>' + days.map(d => hd(d, d.d in lib)).join('') + '</tr></thead>';
    const cell = (bg, l1, l2, l3, c3) => '<td style="' + FF + 'background:' + bg + ';border:' + BD + ';text-align:center;padding:4px 3px;height:46px;vertical-align:middle;line-height:1.25"><div style="font-size:17px;font-weight:bold;color:#1e1b4b">' + l1 + '</div><div style="font-size:11px;color:#475569">' + l2 + '</div>' + (l3 ? '<div style="font-size:11px;font-weight:bold;color:' + (c3 || '#b45309') + '">' + l3 + '</div>' : '') + '</td>';
    const blank = bg => '<td style="background:' + (bg || '#f8fafc') + ';border:' + BD + '">&#160;</td>';
    const num = r => '<td style="' + FF + 'background:#eef0ff;border:' + BD + ';text-align:center;font-weight:bold;font-size:13px;color:#3730a3">' + r + '</td>';
    let gb = '', ga = '';
    for (let r = 0; r < rows; r++) {
      gb += '<tr>' + num(r + 1) + days.map((d, k) => {
        const x = B[k][r]; if (!x) return blank(d.d in lib ? '#fef2f2' : '#f8fafc');
        const sub = f0(x.n) + ' toko · ' + f0(x.pb) + ' ctn';
        if (x.del) return cell('#fecaca', E(x.z), sub, 'DIHAPUS', '#b91c1c');
        if (mvd(x)) return cell('#fed7aa', E(x.z), sub, '→ ' + E(dn(x.to).slice(0, 3) + ' ' + fm(x.to)));
        return cell('#fff4c2', E(x.z), sub);
      }).join('') + '</tr>';
      ga += '<tr>' + num(r + 1) + days.map((d, k) => {
        const x = A[k][r], isL = d.d in lib;
        if (!x) return r === 0 && isL ? '<td style="' + FF + 'background:#fef2f2;border:' + BD + ';text-align:center;font-weight:bold;font-size:14px;color:#b91c1c" rowspan="' + rows + '">LIBUR' + (lib[d.d] ? '<br/><span style="font-size:12px">' + E(lib[d.d]) + '</span>' : '') + '</td>' : (isL ? '' : blank());
        const sub = f0(x.pb) + ' ctn' + (x.jarak ? ' · ' + E(x.jarak) : '');
        return mvd(x) ? cell('#bfdbfe', E(x.z), sub, '← ' + E(dn(x.from).slice(0, 3) + ' ' + fm(x.from)), '#1d4ed8') : cell('#dcfce7', E(x.z), sub);
      }).join('') + '</tr>';
    }
    const tbl = (lbl, body) => '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;table-layout:fixed">' + head.replace('$LBL', lbl) + '<tbody>' + body + '</tbody></table>';
    const tag = (t, bg) => '<div style="' + FF + 'display:inline-block;background:' + bg + ';color:#ffffff;font-weight:bold;font-size:15px;letter-spacing:2px;border-radius:7px;padding:3px 18px;margin:0 0 6px">' + t + '</div>';
    const arrow = '<div style="text-align:center;padding:10px 0 8px"><div style="display:inline-block;width:0;height:0;border-left:30px solid transparent;border-right:30px solid transparent;border-top:30px solid #38bdf8"></div></div>';

    /* ---- tabel zona (sebelum / sesudah / keterangan) ---- */
    const zl = all.slice().sort((a, b) => (a.del - b.del) || (String(a.to || a.from) < String(b.to || b.from) ? -1 : String(a.to || a.from) > String(b.to || b.from) ? 1 : (a.pos - b.pos) || byZ(a, b)));
    const tot = zl.filter(x => !x.del).reduce((t, x) => t + x.pb, 0);
    const th = (t, al, bg) => '<th style="' + FF + 'background:' + (bg || '#3730a3') + ';color:' + (bg ? '#3b2f00' : '#ffffff') + ';font-size:12.5px;font-weight:bold;padding:5px 6px;border:' + BD + ';text-align:' + (al || 'center') + ';white-space:nowrap">' + t + '</th>';
    const td = (t, bg, ex) => '<td style="' + FF + 'font-size:12.5px;padding:3px 6px;border:' + BD + ';background:' + bg + ';white-space:nowrap;' + (ex || '') + '">' + t + '</td>';
    let pk = '';
    const zr = zl.map((x, i) => {
      const gk = x.del ? 'DEL' : x.to, ln = (gk !== pk && i > 0) ? 'border-top:2px solid #3730a3;' : ''; pk = gk;   // sekat antar tanggal kirim
      const tz = (t, bg, ex) => td(t, bg, (ex || '') + ';' + ln);
      const geser = mvd(x) ? Math.round((pd(x.to) - pd(x.from)) / 86400000) : 0;   // minus = maju, plus = mundur
      const ch = x.del || mvd(x), bg = x.del ? '#fee2e2' : geser ? '#dbeafe' : x.ket ? '#fffbeb' : (i % 2 ? '#f8fafc' : '#ffffff');
      const big = x.pb > (window.PB_ZMAX || 300);   // di atas 300 ctn = over tonase, diberi tanda merah
      const after = x.del ? 'DIHAPUS' : sdn(x.to);
      const zmax = window.PB_ZMAX || 300;
      /* keterangan: arah geser + catatan yang diketik admin + kelebihan tonase */
      const ket = [x.del ? '<span style="color:#b91c1c">TIDAK DIKIRIM</span>' : '', geser ? '<span style="color:' + '#1d4ed8' + '">' + (geser < 0 ? 'MAJU ' : 'MUNDUR ') + Math.abs(geser) + ' HARI</span>' : '',
        x.ket ? '<span style="color:' + (x.del ? '#b91c1c' : '#1e1b4b') + '">' + E(x.ket) + '</span>' : '',
        big && !x.del ? '<span style="color:#b91c1c">OVER ' + f0(x.pb - zmax) + '</span>' : ''].filter(Boolean).join(' · ');
      return '<tr>' + tz('<b>' + E(x.z) + '</b>', bg, 'text-align:center') + tz(E(x.cab), bg, 'text-align:center') + tz('<b>' + f0(x.pb) + '</b>', big ? '#e9d5ff' : bg, 'text-align:right;min-width:62px;' + (big ? 'color:#6b21a8;' : ''))
        + tz(E(sdn(x.from)), bg, 'text-align:center;' + (ch ? 'color:#b91c1c;' : '')) + tz(x.del ? '<b style="color:#b91c1c">' + after + '</b>' : (mvd(x) ? '<b>' + after + '</b>' : after), bg, 'text-align:center')
        + tz(E(x.area), bg, 'max-width:200px;overflow:hidden;text-overflow:ellipsis') + tz(ket, bg, 'font-weight:bold') + '</tr>';
    }).join('');
    const tZ = '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%"><thead><tr>' + th('ZONA') + th('CABANG') + th('QTY PB<br/>(CTN)') + th('SEBELUM') + th('SESUDAH', 'center', '#fde68a') + th('AREA KIRIM', 'left') + th('KETERANGAN', 'left') + '</tr></thead><tbody>' + zr
      + '</tbody><tfoot><tr>' + td('<b>TOTAL</b>', '#3730a3', 'text-align:center;color:#ffffff').replace('<td ', '<td colspan="2" ') + td('<b>' + f0(tot) + '</b>', '#3730a3', 'text-align:right;color:#ffffff') + td('', '#3730a3').replace('<td ', '<td colspan="4" ') + '</tr></tfoot></table>';

    const chip = (t, bg, fg) => '<span style="display:inline-block;background:' + bg + ';color:' + fg + ';border-radius:99px;padding:3px 12px;margin-left:6px;font-size:13px;font-weight:bold">' + t + '</span>';
    const noteH = note ? '<div style="margin:0 0 10px;padding:8px 12px;background:#fff8db;border:1px solid #f0b400;border-radius:8px;color:#78350f;font-size:14px;font-weight:bold;white-space:pre-wrap;text-align:left">' + E(note) + '</div>' : '';
    const sw = (bg, t) => '<span style="display:inline-block;width:12px;height:12px;background:' + bg + ';border:1px solid #94a3b8;border-radius:3px;vertical-align:-2px;margin:0 4px 0 12px"></span>' + t;
    const legend = '<div style="font-size:12px;color:#475569;padding-top:8px;text-align:left">' + sw('#fed7aa', 'Sebelum: zona pindah') + sw('#fecaca', 'zona dihapus') + sw('#e9d5ff', 'OVER TONASE') + sw('#bfdbfe', 'Sesudah: zona hasil geser') + sw('#dcfce7', 'tidak berubah') + '</div>';
    const now = new Date(), stamp = now.getDate() + ' ' + MN[now.getMonth()] + ' ' + now.getFullYear() + ' ' + String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    return '<div id="jbShareImg" style="display:inline-block;width:' + SH_W + 'px;box-sizing:border-box;background:#ffffff;padding:18px 22px;line-height:1.3;' + FF + '">'
      + '<div style="overflow:hidden;border-bottom:3px solid #3730a3;padding-bottom:8px;margin-bottom:12px"><div style="float:right;padding-top:6px">' + chip(nMv + ' zona digeser', '#dbeafe', '#1d4ed8') + chip(nDel + ' zona dihapus', '#fee2e2', '#b91c1c') + chip(nLib + ' hari libur', '#fee2e2', '#b91c1c') + chip(f0(nCtn) + ' ctn dihapus', '#e0e7ff', '#3730a3') + '</div>'
      + '<div style="font-weight:bold;font-size:26px;color:#3730a3;text-align:left">PLAN KIRIMAN ' + E(wk) + '</div><div style="font-size:13px;color:#64748b;text-align:left">Perubahan jadwal &amp; zona · jumlah PB dalam ctn'
      + Object.keys(lib).sort().map(d => ' · <b style="color:#b91c1c">' + E(dn(d) + ' ' + fm(d)) + ' libur' + (lib[d] ? ' ' + E(lib[d]) : '') + '</b>').join('') + '</div></div>'
      + noteH
      + '<div style="overflow:hidden"><div style="float:left;width:790px">' + tag('BEFORE', '#64748b') + tbl('MOBIL', gb) + arrow + tag('AFTER', '#15803d') + tbl('MOBIL', ga) + legend + '</div>'
      + '<div style="float:right;width:' + (SH_W - 44 - 790 - 22) + 'px"><div style="font-weight:bold;font-size:14px;color:#3730a3;text-align:left;padding:0 0 6px">DAFTAR ZONA : TANGGAL KIRIM SEBELUM &amp; SESUDAH</div>' + tZ + '</div></div>'
      + '<div style="font-size:11px;color:#94a3b8;text-align:right;padding-top:8px;clear:both">PB SAY BREAD · dibuat ' + stamp + '</div></div>';
  }
  async function shareBlob(el) {
    const w = Math.ceil(el.offsetWidth) + 2;
    /* tinggi diukur tanpa CSS halaman, sama seperti saat digambar, agar legenda & footer tidak terpotong */
    const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:-9999px;top:0;width:' + w + 'px;height:10px;border:0'; document.body.appendChild(fr);
    fr.contentDocument.open(); fr.contentDocument.write('<!DOCTYPE html><body style="margin:0">' + el.outerHTML); fr.contentDocument.close();
    const h = Math.ceil(Math.max(el.offsetHeight, fr.contentDocument.body.firstElementChild.offsetHeight)) + 4; fr.remove();
    const html = new XMLSerializer().serializeToString(el);   // XHTML valid untuk foreignObject
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">' + html + '</div></foreignObject></svg>';
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('render')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    const sc = 2, c = document.createElement('canvas'); c.width = w * sc; c.height = h * sc;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(sc, sc); g.drawImage(img, 0, 0);
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', .93));
  }
  function openShare() {
    if (!S.data) return;
    const fname = 'Perubahan Jadwal Kirim ' + fm(S.mon) + ' - ' + fl(add(S.mon, 5)).split(', ')[1] + '.jpg';
    const ov = modal('<h3>Bagikan perubahan jadwal</h3><div class="s">Gambar berisi zona yang berubah, jadwal sebelum &amp; sesudah, jumlah PB (ctn) per zona, dan keterangan. Unduh lalu kirim ke semua user.</div>'
      + '<label>Catatan tambahan (opsional, tampil di gambar)</label><textarea id="jbShN" rows="2" maxlength="200" style="width:100%;box-sizing:border-box;border:1px solid #cfd4ee;border-radius:8px;padding:7px 9px;font:inherit" placeholder="mis. Pengiriman Jumat 25 Des LIBUR NATAL, zona dipindah ke hari lain"></textarea>'
      + '<div id="jbShP" style="margin-top:10px;max-height:56vh;overflow:auto;border:1px solid #e2e5f5;border-radius:8px"></div>'
      + '<div class="bt"><button class="b s" data-x>Tutup</button><button class="b s" id="jbShS" style="display:none">Bagikan…</button><button class="b p" id="jbShD">Unduh JPG</button></div>',
      (ov, close) => {
        const P = Q('#jbShP', ov), N = Q('#jbShN', ov), draw = () => {
          P.innerHTML = '<div id="jbShH" style="position:relative;overflow:hidden"><div id="jbShW" style="position:absolute;left:0;top:0;transform-origin:0 0">' + shareHtml(N.value.trim()) + '</div></div>';
          const w = Q('#jbShW', P), h = Q('#jbShH', P), im = Q('#jbShareImg', P), k = Math.min(1, (P.clientWidth - 2) / im.offsetWidth);   // pratinjau diperkecil, gambar asli tetap ukuran penuh
          w.style.transform = 'scale(' + k + ')'; h.style.width = Math.ceil(im.offsetWidth * k) + 'px'; h.style.height = Math.ceil(im.offsetHeight * k) + 'px';
        };
        draw(); N.oninput = draw;
        const make = async () => { const b = await shareBlob(Q('#jbShareImg', P)); if (!b) throw new Error('Gagal membuat JPG'); return b; };
        Q('#jbShD', ov).onclick = async () => {
          try { const b = await make(), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fname; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); say('JPG diunduh'); }
          catch (e) { say('Gagal membuat JPG: ' + (e && e.message || e), true); }
        };
        try { const f = new File([new Blob(['x'])], 'a.jpg', { type: 'image/jpeg' }); if (navigator.canShare && navigator.canShare({ files: [f] })) Q('#jbShS', ov).style.display = ''; } catch (e) { /* tanpa tombol bagikan */ }
        Q('#jbShS', ov).onclick = async () => {
          try { const b = await make(); await navigator.share({ files: [new File([b], fname, { type: 'image/jpeg' })], title: 'Perubahan Jadwal Kirim' }); }
          catch (e) { if (!e || e.name !== 'AbortError') say('Gagal membagikan: ' + (e && e.message || e), true); }
        };
      });
    const md = ov.firstElementChild; md.style.width = 'min(96vw,1240px)';
  }

  /* ---------- pintu masuk dari pb-setting.js ---------- */
  async function render(el, ctx) {
    css(); S.el = el; S.ctx = ctx;
    el.innerHTML = ctx.head('cal', 'Jadwal & Zona', 'Satu pengaturan untuk jadwal kirim, libur, urutan mobil, jarak, dan area') + '<div id="jbRoot"><div class="card empty"><span class="spin"></span><div>Memuat jadwal…</div></div></div>';
    const root = Q('#jbRoot', el); S.el = root; wire(root);
    await loadWeek(); if (S.tab === 'pola' || S.tab === 'zona') await loadPola();
    paint();
  }
  window.PBJADWAL = { render };
})();
