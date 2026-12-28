/* PB SAY BREAD — halaman Setting.
   Satu tempat untuk: Item, PO TAKAKI, PB Titipan, Toko/Zona/Jadwal, Akses, Tampilan & Data, Bersihkan Arsip, dan pengguna yang sedang online.
   - Item memakai ulang halaman "Pengaturan Item" milik pb-stokdcf.js (dipindah ke sini, logikanya tidak berubah).
   - Pengguna online butuh migrasi-online.sql (tabel user_presence + fungsi presence_ping / presence_list). */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const QA = (s, r) => Array.from((r || document).querySelectorAll(s));
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, c) => '<svg class="ic' + (c ? ' ' + c : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const gTok = () => (typeof TOKEN !== 'undefined' ? TOKEN : null);
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const sbc = () => window.PBAPI && window.PBAPI.sb;
  const say = (m, err) => { try { if (typeof toast === 'function') toast(m, !!err); } catch (e) { /* abaikan */ } };

  /* Menu Setting: dikelompokkan. Entri yang punya `tabs` menggabungkan beberapa pengaturan sejenis. */
  const PANES = [
    { grp: 'PB & Pengiriman' },
    { id: 'jadwal', t: 'Jadwal & Zona', s: 'Geser, libur, area, toko', ic: 'cal', admin: true },
    { id: 'aturan', t: 'Aturan PB', s: 'Tonase, jatah, revisi, riwayat', ic: 'scale', admin: true, tabs: [['zona', 'Tonase & Jatah'], ['history', 'Revisi & Riwayat']] },
    { grp: 'Barang & PO' },
    { id: 'item', t: 'Item', s: 'PLU, CORE, default PB Manual', ic: 'package', admin: true, tabs: [['master', 'Item Master'], ['pbm', 'Item PB Manual']] },
    { id: 'po', t: 'PO TAKAKI', s: 'Target DSI, kendaraan', ic: 'truck', admin: true },
    { id: 'titipan', t: 'PB Titipan', s: 'Kode, item, perhitungan', ic: 'parcel', admin: true },
    { grp: 'Sistem' },
    { id: 'user', t: 'Pengguna & Pengumuman', s: 'Akun, persetujuan, info login', ic: 'users', admin: true, badge: 'stBadgeU' },
    { id: 'data', t: 'Tampilan & Data', s: 'Huruf, cache, bersihkan arsip', ic: 'sliders', admin: true, tabs: [['tampil', 'Tampilan & Cache'], ['arsip', 'Bersihkan Arsip']] }
  ];
  const secOf = id => PANES.find(p => p.id === id || (p.tabs && p.tabs.some(t => t[0] === id)));
  const ST = { pane: null, tab: {}, kend: null, cfg: null, online: [], onlineErr: null, tmr: 0 };

  /* ---------------- kerangka halaman ---------------- */
  function allowed() { return PANES.filter(p => p.id && (!p.admin || adm())); }
  function pick(id) {   // menerima id menu maupun id tab (nama lama: zona, history, user, akses, tampil, arsip)
    const sec = secOf(id); if (!sec) return;
    ST.pane = sec.id; if (sec.id !== id) ST.tab[sec.id] = id;
  }
  function shell() {
    const v = Q('#vSetting'); if (!v) return;
    if (!adm()) { goView('lap'); return; }   // Setting hanya untuk administrator
    const list = allowed();
    if (!ST.pane || !list.some(p => p.id === ST.pane)) ST.pane = list[0].id;
    v.innerHTML = '<div class="stg"><nav class="stn" id="stNav" aria-label="Menu setting">' + PANES.map(p => p.grp ? '<div class="stg-h">' + E(p.grp) + '</div>' :
      '<button type="button" data-p="' + p.id + '" class="' + (p.id === ST.pane ? 'on' : '') + '"><span class="ni2">' + ic(p.ic) + '</span><span class="tx">' + E(p.t) + '<small>' + E(p.s) + '</small></span>' + (p.badge ? '<span class="ba" id="' + p.badge + '" style="display:none"></span>' : '') + '</button>').join('')
      + '</nav><div class="stp" id="stPane"></div></div>';
    Q('#stNav').onclick = e => { const b = e.target.closest('button'); if (!b) return; open(b.dataset.p); };
    pane(); refreshPend();
  }
  function head(icon, t, s, extra) {
    const sec = secOf(ST.pane);
    if (sec && sec.tabs) return extra ? '<div class="sta">' + extra + '</div>' : '';   // judul sudah ada di atas tab
    return '<div class="sth"><span class="si">' + ic(icon) + '</span><div><b>' + E(t) + '</b><span>' + E(s) + '</span></div><span style="flex:1"></span>' + (extra || '') + '</div>';
  }
  function open(id) {
    leaveItem();
    if (id) pick(id);
    if (!Q('#stNav')) shell(); else {
      QA('#stNav button').forEach(b => b.classList.toggle('on', b.dataset.p === ST.pane));
      pane();
    }
  }
  const RENDER = () => ({ master: paneItem, pbm: paneItemPbm, history: paneHistory, zona: paneZona, po: panePo, titipan: paneTitipan, jadwal: paneJadwal, user: paneUser, tampil: paneTampil, arsip: paneArsip });
  function pane() {
    clearInterval(ST.tmr); ST.tmr = 0;
    const el = Q('#stPane'); if (!el) return;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    const on = Q('#stNav button.on'), nav = Q('#stNav');
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;   // HP: menu aktif tetap terlihat
    const sec = secOf(ST.pane);
    if (!sec.tabs) return RENDER()[sec.id](el);
    const cur = ST.tab[sec.id] || sec.tabs[0][0];
    el.innerHTML = '<div class="sth"><span class="si">' + ic(sec.ic) + '</span><div><b>' + E(sec.t) + '</b><span>' + E(sec.s) + '</span></div></div>'
      + '<div class="stt" role="tablist">' + sec.tabs.map(t => '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (t[0] === cur) + '" class="' + (t[0] === cur ? 'on' : '') + '">' + E(t[1]) + '</button>').join('') + '</div><div></div>';
    Q('.stt', el).onclick = e => { const b = e.target.closest('button'); if (b) open(b.dataset.t); };
    RENDER()[cur](el.lastElementChild);   // wadah baru tiap pindah tab, jadi muatan lama yang terlambat tidak menimpa
  }

  /* ---------------- Item (memakai pb-stokdcf.js) ---------------- */
  function leaveItem() {
    window.__stgItem = false;
    const SD = window.PBSTOKDCF, body = Q('#sdBody'), root = Q('#vStokDcf');
    if (SD && body && root && !root.contains(body)) { root.appendChild(body); }
    if (SD && SD.X && SD.X.tab === 'set') SD.X.tab = 'stok';
  }
  async function paneItem(el) {
    const SD = window.PBSTOKDCF;
    el.innerHTML = head('package', 'Pengaturan Item', 'Berlaku untuk Stock, Data Exp Date, PO Jalan, dan PO TAKAKI') + '<div id="stItem"><div class="card empty"><span class="spin"></span><div>Memuat pengaturan…</div></div></div>';
    if (!SD) { Q('#stItem').innerHTML = '<div class="snote">Modul Stock DCF belum termuat. Muat ulang halaman.</div>'; return; }
    const host = Q('#stItem');
    window.__stgItem = true; SD.X.tab = 'set';
    try {
      if (!SD.X.ready) await SD.start(); else { const r = Q('#vStokDcf'); if (r && !Q('#sdSeg', r)) { /* kerangka belum ada */ } SD.paint ? SD.paint() : null; }
    } catch (e) { /* start() menampilkan pesan galat sendiri */ }
    if (!el.isConnected) return;
    let body = Q('#sdBody');
    if (!body) { host.innerHTML = '<div class="snote">Data Stock DCF belum bisa dimuat. Coba <b>Muat ulang</b> lalu buka lagi.</div>'; return; }
    host.innerHTML = ''; host.appendChild(body);
    SD.X.tab = 'set';
    if (SD.paintSet) SD.paintSet(); else if (SD.paint) SD.paint();
  }

  /* ---------------- Item default form Tambah PB Manual (dialog "Kelola Item" di index.html) ---------------- */
  function paneItemPbm(el) {
    el.innerHTML = '<div class="sc"><h4>Item default PB Manual</h4><p>Item yang otomatis muncul di form <b>Tambah PB Manual</b> untuk semua pengguna.</p><div id="stPbm"></div>'
      + '<div style="margin-top:12px"><button type="button" class="b p" id="stPbmE">' + ic('pen') + 'Atur daftar item</button></div></div>';
    const draw = () => {
      const d = gD(), L = (d && d.descs) || [];
      Q('#stPbm', el).innerHTML = L.length ? '<ol class="pbm">' + L.map(x => '<li>' + E(x) + '</li>').join('') + '</ol>' : '<span class="note">' + (d ? 'Daftar kosong.' : 'Data masih dimuat, coba sebentar lagi.') + '</span>';
    };
    draw();
    Q('#stPbmE', el).onclick = () => { if (typeof openItems === 'function') openItems(); };
    clearInterval(ST.tmr); ST.tmr = setInterval(() => { if (!el.isConnected) return; draw(); }, 1500);   // ikut berubah setelah daftar disimpan
  }

  /* ---------------- PO TAKAKI ---------------- */
  async function loadCfg() {
    const s = sbc(); if (!s) throw new Error('Koneksi belum siap');
    const r = await s.from('potakaki_cfg').select('key,value');
    if (r.error) throw new Error(r.error.message);
    const c = { target: 30, cp: 77, kend: { TRONTON: 1518, JUMBO: 1782, 'BUILT-UP': 2178 } };
    r.data.forEach(o => {
      if (o.key === 'target_dsi' && Number(o.value) > 0) c.target = Number(o.value);
      if (o.key === 'ctn_pallet' && Number(o.value) > 0) c.cp = Number(o.value);
      if (o.key === 'kendaraan' && o.value && typeof o.value === 'object') c.kend = o.value;
    });
    return c;
  }
  async function putCfg(key, value) {
    const r = await sbc().from('potakaki_cfg').upsert({ key, value }, { onConflict: 'key' });
    if (r.error) throw new Error(r.error.message);
    if (window.PBPOTAKAKI && window.PBPOTAKAKI.invalidate) window.PBPOTAKAKI.invalidate();
  }
  async function panePo(el) {
    el.innerHTML = head('truck', 'PO TAKAKI', 'Nilai dasar untuk rekomendasi dan hitungan PO') + '<div class="card empty"><span class="spin"></span><div>Memuat…</div></div>';
    let c;
    try { c = await loadCfg(); } catch (e) {
      if (ST.pane !== 'po') return;
      el.innerHTML = head('truck', 'PO TAKAKI', 'Nilai dasar untuk rekomendasi dan hitungan PO') + '<div class="snote">Belum bisa membaca pengaturan: ' + E(e.message) + '<br>Pastikan <code>migrasi-po-takaki.sql</code> sudah dijalankan.</div>'; return;
    }
    if (ST.pane !== 'po') return;
    ST.cfg = c;
    const kv = Object.keys(c.kend);
    el.innerHTML = head('truck', 'PO TAKAKI', 'Nilai dasar untuk rekomendasi dan hitungan PO')
      + '<div class="sgrid"><div class="sc"><h4>Target & kemasan</h4><p>Dipakai tombol <b>Terapkan rekomendasi</b>. Item non-core otomatis 5 hari lebih rendah dari target.</p>'
      + '<div class="row"><label for="sTg">Target DSI<small>hari persediaan</small></label><input class="in num" id="sTg" type="number" min="1" step="1" value="' + c.target + '"></div>'
      + '<div class="row"><label for="sCp">CTN per pallet<small>berlaku semua PO</small></label><input class="in num" id="sCp" type="number" min="1" step="1" value="' + c.cp + '"></div></div>'
      + '<div class="sc"><h4>Tonase kendaraan</h4><p>Kapasitas maksimum tiap jenis kendaraan, satuan CTN.</p>'
      + kv.map(k => '<div class="row"><label for="sK_' + E(k) + '">' + E(k) + '</label><input class="in num" data-k="' + E(k) + '" id="sK_' + E(k) + '" type="number" min="1" step="1" value="' + Number(c.kend[k]) + '"></div>').join('') + '</div></div>';
    const save = async (key, val, lbl) => { try { await putCfg(key, val); say(lbl + ' disimpan'); } catch (e) { say('Gagal menyimpan: ' + e.message, true); } };
    Q('#sTg').onchange = e => { const v = Math.round(Number(e.target.value)); if (!(v > 0)) { e.target.value = c.target; return; } c.target = v; save('target_dsi', v, 'Target DSI'); };
    Q('#sCp').onchange = e => { const v = Math.round(Number(e.target.value)); if (!(v > 0)) { e.target.value = c.cp; return; } c.cp = v; save('ctn_pallet', v, 'CTN per pallet'); };
    QA('[data-k]', el).forEach(i => i.onchange = e => { const v = Math.round(Number(e.target.value)); if (!(v > 0)) { e.target.value = c.kend[i.dataset.k]; return; } c.kend[i.dataset.k] = v; save('kendaraan', c.kend, 'Tonase ' + i.dataset.k); });
  }

  /* ---------------- PB Titipan (pb-titipan.js) ---------------- */
  function paneTitipan(el) {
    if (!window.PBTITIPAN) { el.innerHTML = head('parcel', 'PB Titipan', 'Modul belum termuat') + '<div class="snote">Modul <code>pb-titipan.js</code> belum termuat. Muat ulang halaman.</div>'; return; }
    window.PBTITIPAN.renderSetting(el, { head: head });
  }

  /* ---------------- Bersihkan Arsip (pb-arsip.js) ---------------- */
  function paneArsip(el) {
    if (!window.PBARSIP) { el.innerHTML = head('inbox', 'Bersihkan Arsip', 'Modul belum termuat') + '<div class="snote">Modul <code>pb-arsip.js</code> belum termuat. Muat ulang halaman.</div>'; return; }
    window.PBARSIP.render(el, { head: head });
  }

  /* ---------------- Jadwal & Zona (pb-jadwal.js) ---------------- */
  /* ---------------- batas tonase per zona ---------------- */
  window.zonaCfg = { get: async () => { const r = await sbc().from('settings').select('value').eq('key', 'zona_cfg').maybeSingle(); if (r.error) throw new Error(r.error.message); return (r.data && r.data.value) || {}; },
    jatah: async () => { const r = await sbc().from('settings').select('value').eq('key', 'zona_jatah').maybeSingle(); if (r.error) throw new Error(r.error.message); return (r.data && r.data.value) || {}; } };

  /* ---------------- jatah PB per BAS per zona ---------------- */
  const jk = v => String(v == null ? '' : v).replace(/^\d+\s*-\s*/, '').trim().toUpperCase();
  async function paneJatah(el, max) {
    const box = Q('#zJt', el); if (!box) return;
    /* selalu data PB minggu depan (minggu Input PB). Data yang sedang dimuat halaman lain bisa milik PB Berjalan */
    box.innerHTML = '<span class="note">Memuat data minggu Input PB…</span>';
    let d;
    try { d = await new Promise((ok, no) => run('getData', [TOKEN], ok, no)); }
    catch (e) { box.innerHTML = '<div class="snote">Gagal memuat data: ' + E((e && e.message) || e) + '</div>'; return; }
    if (!box.isConnected || !d || !d.rows) return;
    const hari = (s, tahun) => new Date(s + 'T00:00:00Z').toLocaleDateString('id-ID', Object.assign({ day: 'numeric', month: 'short', timeZone: 'UTC' }, tahun ? { year: 'numeric' } : {}));
    const minggu = d.tgt && d.tgt[0] ? '<div class="snote" style="margin:0 0 8px">Zona yang tampil: <b>minggu kirim ' + E(hari(d.tgt[0]) + ' – ' + hari(d.tgt[1], true)) + '</b> (minggu Input PB). Jatah tersimpan per cabang dan zona, jadi dipakai lagi setiap zona itu terjadwal.</div>' : '';
    let J = {};
    try { J = await window.zonaCfg.jatah(); } catch (e) { box.innerHTML = '<div class="snote">Gagal membaca jatah: ' + E(e.message) + '</div>'; return; }
    const Z = new Map();   // "CAB|ZONA" -> Map(BAS -> {rk: total PB_REKOM, tk: kode toko})
    const G = new Map();   // zona + tanggal kirim -> cabang yang satu mobil
    d.rows.forEach(r => {
      const zn = jk(d.d.zn[r[3]]), jd = d.d.jd[r[4]];
      if (r[18] === 1 || !jd || !zn || zn === '-') return;
      const g = zn + '|' + jd; if (!G.has(g)) G.set(g, new Set()); G.get(g).add(jk(d.d.cab[r[14]]));
    });
    d.rows.forEach(r => {
      if (r[18] === 1 || !d.d.jd[r[4]]) return;
      const cab = jk(d.d.cab[r[14]]), zn = jk(d.d.zn[r[3]]), b = jk(d.d.bas[r[0]]);
      if (!zn || zn === '-') return;
      const k = [...G.get(zn + '|' + d.d.jd[r[4]])].sort().join(' + ') + '|' + zn; if (!Z.has(k)) Z.set(k, new Map());
      if (!Z.get(k).has(b)) Z.get(k).set(b, { rk: 0, tk: new Set() });
      const x = Z.get(k).get(b); x.rk += r[8] || 0; x.tk.add(r[1]);
    });
    if (!Z.size) { box.innerHTML = '<span class="note">Data toko belum termuat.</span>'; return; }

    /* PB input minggu depan per zona, sumbernya sama dengan grafik PB per Zona */
    const ask = (fn, args) => new Promise((ok, no) => run(fn, args, ok, no));
    const P = new Map();   // "CAB|ZONA" -> {jd, pb, bas: Map(BAS -> PB)}
    let gagal = '';
    box.innerHTML = '<span class="note">Memuat PB per zona…</span>';
    try {
      let L;
      try { const r = await ask('getOutbound', [TOKEN, false, 'next']); L = (r && r.zones || []).filter(z => !z.del).map(z => ({ cab: z.nama || z.cab, jd: z.jd, zn: z.zn, pb: +z.pb })); }
      catch (e) { L = (await ask('getZonaCab', []) || []).map(z => ({ cab: z.cab, jd: z.jd, zn: z.zn, pb: +z.pb })); }
      L = L.filter(o => o.pb > 0);
      const F = d;   // PB input sama dengan halaman Input PB
      Z.forEach((v, k) => {
        const [c, zn] = k.split('|'), cabs = c.split(' + ');
        gabungZona(L.filter(o => jk(o.zn) === zn && cabs.includes(jk(o.cab)))).forEach(o => {
          if (P.has(k) && P.get(k).pb >= o.pb) return;   // lebih dari satu jadwal: pakai yang terbesar
          const bas = new Map();
          F.rows.forEach(r => {
            if (r[18] === 1 || F.d.jd[r[4]] !== o.jd || jk(F.d.zn[r[3]]) !== zn || !cabs.includes(jk(F.d.cab[r[14]]))) return;
            const b = jk(F.d.bas[r[0]]); bas.set(b, (bas.get(b) || 0) + (+r[9] || 0));
          });
          P.set(k, { jd: o.jd, pb: o.pb, bas: bas });
        });
      });
    } catch (e) { gagal = (e && e.message) || String(e); }

    const sk = k => k.replace(/ \+ /g, '+');   // kunci simpan jatah
    const over = k => { const p = P.get(k); return p ? Math.max(0, Math.ceil(p.pb - max)) : 0; };
    const num = n => Math.round(n).toLocaleString('id-ID');
    const C = new Map();   // cabang -> daftar kunci zona
    [...Z.keys()].sort().forEach(k => { const c = k.split('|')[0]; if (!C.has(c)) C.set(c, []); C.get(c).push(k); });
    let sel = [...Z.keys()].sort((a, b) => over(b) - over(a) || a.localeCompare(b))[0];   // buka zona paling over

    box.innerHTML = minggu + (gagal ? '<div class="snote">PB per zona gagal dimuat: ' + E(gagal) + '</div>' : '')
      + '<div id="jZ"></div><div id="jL" style="margin:8px 0"></div>'
      + '<button type="button" class="b s" id="jAuto">Usulkan otomatis</button> <button type="button" class="b" id="jSave">Simpan jatah</button> <button type="button" class="b s" id="jDel">Hapus jatah zona ini</button> <span id="jMsg"></span>';

    const inputs = () => QA('[data-b]', box);
    const hitung = () => {   // total jatah + pengurangan per BAS, ikut berubah saat jatah diketik
      const I = inputs(), t = I.reduce((n, i) => n + (+i.value || 0), 0), p = P.get(sel), ex = over(sel);
      Q('#jTot', box).textContent = 'Total jatah ' + t + ' / ' + max + ' CTN';
      const A = I.map(i => ({ b: i.dataset.b, jt: +i.value || 0, pb: p && p.bas.get(i.dataset.b) || 0 }));
      const ada = t > 0;
      if (ex > 0 && ada) bagiJatah(A, ex);
      A.forEach((a, n) => {
        const o = QA('[data-k]', box)[n];
        o.textContent = !ex ? 'aman' : !ada ? 'isi jatah' : a.k > 0 ? '– ' + num(a.k) + ' ctn' : '0 ctn';
        o.style.color = ex && a.k > 0 ? '#b91c1c' : '#64748b';
      });
    };
    const zona = () => {
      Q('#jZ', box).innerHTML = [...C].map(([c, ks]) => '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px"><b style="min-width:90px">' + E(c) + '</b>'
        + ks.map(k => '<button type="button" data-z="' + E(k) + '" style="cursor:pointer;border-radius:8px;padding:6px 10px;border:2px solid ' + (k === sel ? '#4f46e5' : 'transparent') + ';background:' + (over(k) ? '#fee2e2;color:#b91c1c' : '#eef2ff;color:#1e1b4b') + '"><b>' + E(k.split('|')[1]) + '</b>' + (over(k) ? ' −' + num(over(k)) : '') + (J[sk(k)] ? ' ✓' : '') + '</button>').join('') + '</div>').join('')
        + '<div class="note">Merah = over, angkanya yang harus dikurangi (ctn). ✓ = jatah sudah diisi.</div>';
      QA('[data-z]', box).forEach(b => b.onclick = () => { sel = b.dataset.z; draw(); });
    };
    const draw = () => {
      zona();
      const k = sel, cur = J[sk(k)] || {}, m = Z.get(k), p = P.get(k), all = [...m.values()];
      Q('#jL', box).innerHTML = [...m.keys()].sort().map(b => '<div class="row"><label>' + E(b || '(TANPA BAS)') + '<small>' + m.get(b).tk.size + ' toko · PB rekomendasi ' + num(m.get(b).rk) + ' · PB input ' + num(p && p.bas.get(b) || 0) + ' ctn</small></label>'
        + '<span style="display:flex;gap:12px;align-items:center"><b data-k style="min-width:80px;text-align:right"></b><input class="in num" type="number" min="0" step="1" data-b="' + E(b) + '" value="' + (cur[b] != null ? +cur[b] : '') + '"></span></div>').join('')
        + '<div class="snote" style="margin:8px 0">Zona ' + E(k.replace('|', ' · ')) + ': <b>' + new Set(all.flatMap(x => [...x.tk])).size + ' toko</b> · total PB rekomendasi <b>' + num(all.reduce((n, x) => n + x.rk, 0)) + ' ctn</b> · PB input <b>' + num(p ? p.pb : 0) + ' ctn</b> · '
        + (over(k) ? '<b style="color:#b91c1c">harus dikurangi ' + num(over(k)) + ' ctn</b>' : '<b>tidak over</b>') + '</div><b id="jTot"></b>';
      inputs().forEach(i => i.oninput = hitung); hitung(); Q('#jMsg', box).textContent = '';
    };
    const store = async (k, val, msg) => {
      Q('#jMsg', box).textContent = 'Menyimpan...';
      try {
        const N = await window.zonaCfg.jatah(); if (val) N[k] = val; else delete N[k];
        const r = await sbc().from('settings').upsert({ key: 'zona_jatah', value: N }); if (r.error) throw new Error(r.error.message);
        J = N; draw(); Q('#jMsg', box).textContent = msg;
        if (window.cekTonaseSekarang) window.cekTonaseSekarang();
      } catch (e) { Q('#jMsg', box).textContent = 'Gagal: ' + e.message; }
    };
    Q('#jAuto', box).onclick = () => {   // porsi PB_REKOM; bila semua 0, dibagi rata
      const m = Z.get(sel), I = inputs();
      let w = I.map(i => Math.max(0, (m.get(i.dataset.b) || {}).rk || 0));
      if (!w.some(x => x > 0)) w = w.map(() => 1);
      const s = w.reduce((a, b) => a + b, 0), v = w.map(x => max * x / s), f = v.map(Math.floor);
      let left = max - f.reduce((a, b) => a + b, 0);
      v.map((x, i) => [x - f[i], i]).sort((a, b) => b[0] - a[0]).forEach(p => { if (left > 0) { f[p[1]]++; left--; } });
      I.forEach((i, n) => i.value = f[n]); hitung();
    };
    Q('#jSave', box).onclick = () => {
      if (inputs().reduce((n, i) => n + (+i.value || 0), 0) > max) { Q('#jMsg', box).textContent = 'Total jatah melebihi ' + max + ' CTN.'; return; }
      const o = {}; inputs().forEach(i => { if (i.value !== '') o[i.dataset.b] = Math.max(0, Math.floor(+i.value || 0)); });
      store(sk(sel), Object.keys(o).length ? o : null, 'Tersimpan.');
    };
    Q('#jDel', box).onclick = () => store(sk(sel), null, 'Jatah dihapus.');
    draw();
  }

  /* ---------------- revisi PB berjalan & History PB ---------------- */
  async function paneHistory(el) {
    const rd1 = async k => { const r = await sbc().from('settings').select('value').eq('key', k).maybeSingle(); return r.data ? r.data.value : null; };
    let rev = false, mg = '';
    try { rev = (await rd1('revisi_berjalan')) === true || (await rd1('revisi_berjalan')) === 'true'; mg = String((await rd1('pb_minggu')) || ''); } catch (e) { /* bawaan */ }
    if (!el.isConnected) return;
    el.innerHTML = head('gear', 'Riwayat PB', 'Revisi PB minggu berjalan dan penyimpanan riwayat')
      + '<div class="sc"><h4>Revisi PB minggu berjalan</h4><p>Bila aktif, pengguna bisa mengubah PB_FINAL minggu berjalan lewat menu <b>PB Berjalan</b>, hanya untuk baris dengan jadwal kirim hari ini atau setelahnya. Administrator selalu bisa.</p>'
      + '<label><input type="checkbox" id="hvRev"' + (rev ? ' checked' : '') + '> Aktifkan revisi PB berjalan untuk pengguna</label></div>'
      + '<div class="sc"><h4>Minggu PB aktif</h4><p>Tanggal <b>Senin</b> dari minggu kirim isi tabel PB saat ini. Diisi otomatis saat PB dikosongkan (Senin berikutnya). Riwayat minggu ini tersimpan otomatis setelah minggunya lewat.</p>'
      + '<input type="date" id="hvMg" value="' + mg + '" style="padding:6px 10px"></div>'
      + '<div style="margin-top:10px"><button type="button" class="b p" id="hvSave">Simpan pengaturan</button> <button type="button" class="b s" id="hvNow">Simpan PB sekarang ke Riwayat</button> <span id="hvMsg"></span></div>';
    const say = t => { Q('#hvMsg').textContent = t; };
    Q('#hvSave').onclick = async () => {
      say('Menyimpan...');
      const a = await sbc().from('settings').upsert({ key: 'revisi_berjalan', value: Q('#hvRev').checked });
      const b = Q('#hvMg').value ? await sbc().from('settings').upsert({ key: 'pb_minggu', value: Q('#hvMg').value }) : { error: null };
      say(a.error || b.error ? 'Gagal: ' + (a.error || b.error).message : 'Tersimpan.');
      if (window.PBHistory) window.PBHistory.reload();
    };
    Q('#hvNow').onclick = () => {
      const m = Q('#hvMg').value; if (!m) { say('Isi Minggu PB aktif dulu.'); return; }
      // confirm() bawaan diblokir di iframe Google Sites -> pakai dialog sendiri (pbConfirm di index.html)
      window.pbConfirm('Simpan isi tabel PB saat ini ke Riwayat untuk minggu ' + m + '? Riwayat minggu itu akan diganti.', () => {
        const btns = [Q('#hvSave'), Q('#hvNow')], msg = Q('#hvMsg'), label = btns[1].textContent;
        btns.forEach(x => { x.disabled = true; });
        btns[1].innerHTML = '<span class="spin" style="margin:0 14px 0 8px"></span>Menyimpan…';
        const t0 = Date.now(), tick = () => { msg.textContent = 'Sedang menyimpan ke Riwayat, mohon tunggu… ' + Math.floor((Date.now() - t0) / 1000) + ' dtk'; };
        tick(); const iv = setInterval(tick, 1000);
        const done = t => { clearInterval(iv); btns.forEach(x => { x.disabled = false; }); btns[1].textContent = label; msg.textContent = t; };
        window.PBAPI.call('historySimpan', [m], c => {
          const selesai = t => { done(c + ' baris disimpan ke Riwayat.' + t); if (window.PBHistory) window.PBHistory.reload(); };
          // Download Master selalu berisi PB minggu depan, jadi filenya hanya disimpan untuk minggu depan
          const d = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) + 'T00:00:00Z');
          d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
          if (m !== d.toISOString().slice(0, 10)) return selesai('');
          window.PBAPI.call('historySimpanMaster', [m], () => selesai(' File Download Master ikut disimpan.'), e => selesai(' Tetapi file Master gagal disimpan: ' + ((e && e.message) || e)));
        }, e => done('Gagal: ' + ((e && e.message) || e)));
      }, 'Simpan');
    };
  }

  async function paneZona(el) {
    let v = {}; try { v = await window.zonaCfg.get(); } catch (e) { /* pakai bawaan */ }
    if (!el.isConnected) return;
    el.innerHTML = head('gear', 'Tonase Zona', 'Berlaku untuk semua pengguna')
      + '<div class="sc"><h4>Maksimal CTN per zona</h4><p>Zona di atas angka ini ditandai over tonase.</p><input type="number" id="zMax" min="1" step="1" value="' + (+v.max || 300) + '" style="width:120px;padding:6px 10px"> CTN'
      + '<h4 style="margin-top:14px">Peringatan untuk BAS</h4><label><input type="checkbox" id="zWarn"' + (v.warn === false ? '' : ' checked') + '> Tampilkan peringatan pengurangan PB di halaman Input PB</label>'
      + '<h4 style="margin-top:14px">Kunci jatah BAS</h4><label><input type="checkbox" id="zLock"' + (v.kunci === true ? ' checked' : '') + '> Kunci input PB: BAS tidak bisa melebihi jatahnya</label>'
      + '<p class="note">Berlaku untuk Input PB dan PB Manual akun BAS. Jatah diatur di bawah; kolom jatah yang dikosongkan = tidak dibatasi, angka 0 = tidak boleh input.</p>'
      + '<h4 style="margin-top:14px">Kunci zona BAM &amp; Team 8</h4><label><input type="checkbox" id="zLockZ"' + (v.kunciZona === true ? ' checked' : '') + '> Kunci zona untuk BAM &amp; Team 8: total zona tidak bisa melebihi maksimal CTN per zona</label>'
      + '<p class="note">Total zona = semua cabang, termasuk PB Titipan dan Pemenuhan.</p>'
      + '<div style="margin-top:14px"><button type="button" class="b" id="zSave">Simpan</button> <span id="zMsg"></span></div></div>'
      + '<div class="sc" style="margin-top:14px"><h4>Jatah PB per BAS</h4><p>Berlaku tiap minggu per cabang dan zona. Sisa jatah yang tidak terpakai otomatis dibagi ke BAS yang melebihi jatah (hanya untuk rekomendasi pengurangan; kunci jatah tetap memakai angka jatah tiap BAS).</p><div id="zJt"><span class="note">Memuat…</span></div></div>';
    paneJatah(el, +v.max || 300);
    Q('#zSave').onclick = async () => {
      const max = Math.floor(+Q('#zMax').value);
      if (!(max > 0)) { Q('#zMsg').textContent = 'Isi angka CTN yang benar.'; return; }
      Q('#zMsg').textContent = 'Menyimpan...';
      const kunci = Q('#zLock').checked;
      const kunciZona = Q('#zLockZ').checked;
      if (kunci || kunciZona) {   // tanpa migrasi, centang saja tidak mengunci apa pun
        const t = await sbc().rpc('jatah_bas_saya');
        if (t.error || !t.data || t.data.versi !== 2) { Q('#zMsg').textContent = 'Gagal: jalankan migrasi-kunci-jatah.sql (versi terbaru) di Supabase dulu.' + (t.error ? ' (' + t.error.message + ')' : ''); return; }
      }
      const r = await sbc().from('settings').upsert({ key: 'zona_cfg', value: { max: max, warn: Q('#zWarn').checked, kunci: kunci, kunciZona: kunciZona } });
      Q('#zMsg').textContent = r.error ? 'Gagal: ' + r.error.message : 'Tersimpan.';
      if (!r.error && window.cekTonaseSekarang) window.cekTonaseSekarang();
    };
  }

  function paneJadwal(el) {
    if (!window.PBJADWAL) { el.innerHTML = head('cal', 'Jadwal & Zona', 'Modul belum termuat') + '<div class="snote">Modul <code>pb-jadwal.js</code> belum termuat. Muat ulang halaman.</div>'; return; }
    window.PBJADWAL.render(el, { head: head, toko: paneToko });
    const root = Q('#jbRoot', el);   // render() memasang kerangka secara sinkron; kartu filter ditaruh di atas tab
    if (root) { const c = document.createElement('div'); c.className = 'sc wkc'; c.id = 'stWk'; root.parentNode.insertBefore(c, root); syncWk(); }
  }
  /* Filter jadwal kirim (Otomatis · MINGGU 1/2, PRIORITAS): dulu chip di sidebar, kini kartu di Setting > Jadwal & Zona */
  function syncWk() {
    const c = Q('#stWk'), d = gD(); if (!c || !d) return;
    const w = d.weeks || [], auto = !!d.weekAuto;
    const kirim = (auto && d.tgt && d.tgt[0] && typeof jMid === 'function') ? jMid(d.tgt[0]) : '';
    c.innerHTML = '<span class="si2">' + ic('cal') + '</span><div class="wkb"><h4>Filter jadwal kirim</h4><p>Hanya toko dengan zona pada jadwal terpilih yang tampil untuk semua pengguna.</p><div class="wkv">'
      + '<span class="wkp m">' + (auto ? 'Otomatis' : 'Manual') + '</span>'
      + (w.length ? w.map(x => '<span class="wkp">' + E(x) + '</span>').join('') : '<span class="wkp">Semua jadwal</span>')
      + (kirim ? '<span class="wkp d">' + ic('truck') + 'Kirim ' + E(kirim) + '</span>' : '') + '</div></div>'
      + '<button class="b s" id="stWkE">' + ic('pen') + 'Ubah</button>';
    Q('#stWkE', c).onclick = () => { if (typeof openWk === 'function') openWk(); };
  }

  /* ---------------- Toko mingguan (tab di Jadwal & Zona) ---------------- */
  const goView = v => { if (typeof showView === 'function') showView(v); };
  function link(icon, t, p, fn) { return '<div class="sc lnk" role="button" tabindex="0" data-go="' + fn + '"><span class="si2">' + ic(icon) + '</span><div><h4>' + t + '</h4><p>' + p + '</p></div><span class="go">›</span></div>'; }
  async function paneToko(el) {
    el.innerHTML = head('store', 'Toko mingguan', 'Toko yang dikirim tiap minggu dan pintasan ke alat lain')
      + '<div class="sgrid">'
      + link('building', 'Toko per zona', 'Ubah zona toko tiap minggu dan unggah data toko di <b>Kelola Data</b>.', 'data')
      + link('cal', 'Lihat Jadwal Kirim', 'Tampilan jadwal untuk semua pengguna di halaman <b>Jadwal Kirim</b>.', 'jdw')
      + link('info', 'Toko baru tanpa BAS', 'Lengkapi nama BAS untuk toko baru di halaman <b>Kelengkapan Data</b>.', 'info') + '</div>'
      + '<div class="sc" style="margin-top:14px"><h4>Toko kirim mingguan</h4><p>Toko yang dikirim tiap minggu walau zonanya berganti. Stok PB minggu lalu otomatis ditambahkan ke STOCK.</p><div id="stTm"><span class="note">Memuat…</span></div>'
      + '<div class="row" style="border-top:0;margin-top:6px;justify-content:flex-start"><input class="in" id="stTmK" placeholder="Kode toko, mis. TIMX" maxlength="12" style="width:170px;text-transform:uppercase"><button class="b p" id="stTmAdd">' + ic('plus') + 'Tambah</button></div></div>';
    QA('[data-go]', el).forEach(c => { const f = () => { const g = c.dataset.go; if (g === 'data') { const d = Q('#dataU'); if (d) d.click(); } else goView(g); }; c.onclick = f; c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }; });
    let list = null;
    const draw = () => {
      const box = Q('#stTm'); if (!box) return;
      if (list === null) { box.innerHTML = '<div class="snote">Daftar belum bisa dibaca (tabel <code>settings</code> tidak bisa diakses). Ubah lewat SQL Editor seperti biasa.</div>'; return; }
      box.innerHTML = list.length ? '<div style="display:flex;flex-wrap:wrap;gap:8px">' + list.map(k => '<span class="chip" style="background:var(--pris);color:var(--prid);border:1px solid #c7ccf3;display:inline-flex;align-items:center;gap:6px;padding:3px 6px 3px 11px;border-radius:99px;font-weight:700">' + E(k) + '<button class="ib d" data-del="' + E(k) + '" title="Hapus" style="width:20px;height:20px;padding:0;border-radius:50%">' + ic('x') + '</button></span>').join('') + '</div>' : '<span class="note">Belum ada toko mingguan.</span>';
      QA('[data-del]', box).forEach(b => b.onclick = () => write(list.filter(x => x !== b.dataset.del), 'Toko ' + b.dataset.del + ' dihapus'));
    };
    const write = async (arr, msg) => {
      try { const r = await sbc().from('settings').update({ value: arr }).eq('key', 'toko_mingguan'); if (r.error) throw new Error(r.error.message); list = arr; draw(); say(msg); }
      catch (e) { say('Gagal menyimpan: ' + e.message, true); }
    };
    try { const r = await sbc().from('settings').select('value').eq('key', 'toko_mingguan').maybeSingle(); list = (!r.error && r.data && Array.isArray(r.data.value)) ? r.data.value.map(String) : null; } catch (e) { list = null; }
    draw();
    const add = Q('#stTmAdd'); if (add) add.onclick = () => { const k = Q('#stTmK').value.trim().toUpperCase(); if (!k) return; if (list === null) { say('Daftar belum bisa dibaca', true); return; } if (list.includes(k)) { say('Sudah ada', true); return; } write(list.concat(k), 'Toko ' + k + ' ditambahkan'); Q('#stTmK').value = ''; };
  }

  /* ---------------- Pengumuman di layar login, hanya administrator yang bisa menulis (dijaga RLS) ----------------
     settings.pengumuman = pesan tambahan; settings.pengumuman_status = judul & isi buatan sendiri (kosong = teks bawaan). */
  const PGS = [['on', 'Saat Input PB dibuka'], ['off', 'Saat Input PB ditutup']];
  function pengumumanCard() {
    return '<div class="sc pgm"><div class="pgm-h"><span class="si2">' + ic('megaphone') + '</span><div><h4>Pengumuman halaman login</h4><p>Judul dan isi mengikuti saklar Input PB di bar atas.</p></div></div>'
      + '<div id="stPgW"></div><div class="pgm-g">' + PGS.map(g => '<div class="pgm-b ' + g[0] + '"><b class="pgm-t">' + g[1] + '</b>'
        + '<label for="pg_' + g[0] + '_judul">Judul</label><input class="in" id="pg_' + g[0] + '_judul" maxlength="60" disabled>'
        + '<label for="pg_' + g[0] + '_isi">Isi</label><textarea class="in" id="pg_' + g[0] + '_isi" rows="4" maxlength="300" disabled></textarea></div>').join('') + '</div>'
      + '<label class="pgm-l" for="stPg">Pesan tambahan <small>opsional, contoh: Input PB dibuka sampai Kamis 17.00</small></label>'
      + '<textarea class="in" id="stPg" rows="2" maxlength="200" disabled></textarea>'
      + '<div class="pgm-f"><button type="button" class="b s" id="stPgDef" disabled>Kembalikan teks bawaan</button><button type="button" class="b p" id="stPgSave" disabled>Simpan</button></div></div>';
  }
  async function pengumuman() {
    const pg = Q('#stPg'); if (!pg) return;
    const save_ = Q('#stPgSave'), def = Q('#stPgDef'), warn = Q('#stPgW'), T = window.PB_PENG || {};
    const F = []; PGS.forEach(g => ['judul', 'isi'].forEach((k, i) => F.push({ key: g[0] + '_' + k, el: Q('#pg_' + g[0] + '_' + k), bawaan: (T[g[0]] || [])[i + 1] || '' })));
    try {
      const r = await sbc().from('settings').select('key,value').in('key', ['pengumuman', 'pengumuman_status']);
      if (r.error) throw new Error(r.error.message);
      const v = {}; (r.data || []).forEach(o => { v[o.key] = o.value; });
      if (!pg.isConnected) return;
      pg.value = typeof v.pengumuman === 'string' ? v.pengumuman : '';
      const st = v.pengumuman_status || {};
      F.forEach(f => { f.el.value = st[f.key] || f.bawaan; });
    } catch (e) { warn.innerHTML = '<div class="snote warn">Pengumuman belum bisa dibaca: ' + E(e.message) + '. Muat ulang halaman sebelum mengubahnya.</div>'; return; }   // tetap terkunci agar teks lama tidak tertimpa
    [pg, save_, def].concat(F.map(f => f.el)).forEach(x => { x.disabled = false; });
    sbc().rpc('info_login').then(r => { if (!r.error && r.data && !r.data.status) warn.innerHTML = '<div class="snote warn">Judul & isi buatan sendiri <b>belum tampil di halaman login</b>. Jalankan <code>migrasi-pengumuman.sql</code> versi terbaru sekali di Supabase → SQL Editor.</div>'; });
    def.onclick = () => { F.forEach(f => { f.el.value = f.bawaan; }); say('Teks bawaan dipasang, klik Simpan untuk menerapkan'); };
    save_.onclick = async () => {
      const st = {}; F.forEach(f => { const t = f.el.value.trim(); if (t && t !== f.bawaan) st[f.key] = t; else f.el.value = f.bawaan; });
      save_.disabled = true;
      try {
        const r = await sbc().from('settings').upsert([{ key: 'pengumuman', value: pg.value.trim().slice(0, 200) }, { key: 'pengumuman_status', value: st }]);
        if (r.error) throw new Error(r.error.message);
        say('Pengumuman disimpan');
      } catch (e) { say('Gagal menyimpan: ' + e.message, true); }
      save_.disabled = false;
    };
  }

  /* ---------------- Pengelola User ---------------- */
  const JABL = { ADMIN: 'Administrator', BAS: 'BAS', TEAM8: 'Team 8', BAM: 'BAM' };
  const STL = { AKTIF: 'Aktif', MENUNGGU: 'Menunggu persetujuan', DITOLAK: 'Ditolak', NONAKTIF: 'Nonaktif' };
  const UX = { rows: null, ops: null, filter: null, q: '', err: null };
  const callA = (fn, args) => new Promise((ok, no) => window.PBAPI.call(fn, args || [], ok, no));
  const basNm = b => String(b || '').replace(/^\d+\s*-\s*/, '');
  const myId = () => { const d = gD(); return d && d.user && d.user.nik ? String(d.user.nik).toLowerCase() : ''; };
  const scopeTxt = r => r.jabatan === 'ADMIN' || String(r.cab).toUpperCase() === 'ALL' ? 'Semua cabang'
    : r.jabatan === 'BAS' ? ((r.area_bas || []).map(basNm).join(', ') || '(area belum diisi)') + (r.cab ? ' · ' + r.cab : '')
    : (r.cab || '(cabang belum diisi)').split(',').join(', ');
  const nikCocok = r => r.jabatan === 'BAS' && (r.area_bas || []).some(b => String(b).toLowerCase().indexOf(String(r.username).toLowerCase() + '-') === 0);

  function setPend(n) {
    const b = Q('#stBadgeU'); if (b) { b.style.display = n ? '' : 'none'; b.textContent = n; b.style.background = '#fef3c7'; b.style.color = '#92400e'; }
    let nb = Q('#nbSBadge');
    const host = Q('#nbS');
    if (host && !nb) { nb = document.createElement('span'); nb.id = 'nbSBadge'; nb.className = 'nbp'; nb.style.display = 'none'; host.appendChild(nb); }
    if (nb) { nb.style.display = n ? '' : 'none'; nb.textContent = n; nb.title = n + ' pendaftaran menunggu persetujuan'; }
  }
  async function refreshPend() {
    const s = sbc(); if (!s || !adm() || !gTok()) return;
    try {
      const r = await s.from('users').select('id', { count: 'exact', head: true }).eq('status', 'MENUNGGU');
      if (!r.error) setPend(r.count || 0);
    } catch (e) { /* abaikan */ }
  }

  async function loadUsers(force) {
    const box = Q('#usBox'); if (!box) return;
    if (force || !UX.rows) { box.innerHTML = '<div class="card empty"><span class="spin"></span><div>Memuat…</div></div>'; }
    try {
      UX.rows = await callA('userList');
      if (!UX.ops) { try { UX.ops = await callA('opsiDaftar'); } catch (e) { UX.ops = { cabs: [], bas: [] }; } }
      UX.err = null;
    } catch (e) { UX.err = e.message || String(e); }
    if (UX.rows && UX.filter === null) UX.filter = UX.rows.some(r => r.status === 'MENUNGGU') ? 'MENUNGGU' : 'ALL';
    drawUsers();
  }
  function cnt(f) {
    const R = UX.rows || [];
    return f === 'ALL' ? R.length : f === 'RESET' ? R.filter(r => r.minta_reset).length
      : f === 'NONAKTIF' ? R.filter(r => r.status === 'NONAKTIF' || r.status === 'DITOLAK').length : R.filter(r => r.status === f).length;
  }
  function drawUsers() {
    const box = Q('#usBox'); if (!box) return;
    if (UX.err === 'MIGRASI' || (UX.err && /does not exist|belum aktif/i.test(UX.err))) {
      box.innerHTML = '<div class="snote warn"><b>Fitur user baru belum aktif di database.</b> Jalankan file <code>migrasi-user.sql</code> sekali di Supabase → SQL Editor, lalu muat ulang halaman ini.</div>'; return;
    }
    if (UX.err) { box.innerHTML = '<div class="snote">Gagal memuat: ' + E(UX.err) + '</div>'; return; }
    setPend(cnt('MENUNGGU'));
    const F = [['ALL', 'Semua'], ['MENUNGGU', 'Menunggu'], ['AKTIF', 'Aktif'], ['NONAKTIF', 'Nonaktif / ditolak'], ['RESET', 'Minta reset']];
    const q = UX.q.trim().toLowerCase();
    const rows = (UX.rows || []).filter(r => {
      if (UX.filter === 'RESET' ? !r.minta_reset : UX.filter === 'NONAKTIF' ? !(r.status === 'NONAKTIF' || r.status === 'DITOLAK') : UX.filter !== 'ALL' && r.status !== UX.filter) return false;
      return !q || (r.username + ' ' + (r.nama || '') + ' ' + scopeTxt(r)).toLowerCase().indexOf(q) >= 0;
    });
    const me_ = myId();
    box.innerHTML = '<div class="sc usl"><h4 style="margin-bottom:10px">Daftar pengguna</h4><div class="ufil" id="usF">' + F.map(f => '<button data-f="' + f[0] + '" class="' + (UX.filter === f[0] ? 'on ' : '') + ((f[0] === 'MENUNGGU' || f[0] === 'RESET') && cnt(f[0]) ? 'hot' : '') + '">' + f[1] + '<b>' + cnt(f[0]) + '</b></button>').join('') + '</div>'
      + '<input class="in" id="usQ" placeholder="Cari NIK, nama, cabang, atau BAS…" value="' + E(UX.q) + '" style="margin-bottom:6px">'
      + '<div class="ul" id="usL">' + (rows.length ? rows.map((r, i) => {
        const self = String(r.username).toLowerCase() === me_, st = r.status || (r.aktif ? 'AKTIF' : 'NONAKTIF');
        let act = '';
        if (st === 'MENUNGGU') act = '<button class="b p" data-a="ok" data-id="' + r.id + '">Setujui</button><button class="b s" data-a="edit" data-id="' + r.id + '">Edit area</button><button class="b s" data-a="no" data-id="' + r.id + '">Tolak</button>';
        else if (st === 'AKTIF') act = '<button class="b s" data-a="edit" data-id="' + r.id + '">Edit area</button>' + (self ? '' : '<button class="b s" data-a="rs" data-id="' + r.id + '">Reset password</button><button class="b s" data-a="off" data-id="' + r.id + '">Nonaktifkan</button>');
        else act = '<button class="b p" data-a="on" data-id="' + r.id + '">Aktifkan</button><button class="b s" data-a="edit" data-id="' + r.id + '">Edit</button>' + (r.jabatan === 'ADMIN' ? '' : '<button class="b s" data-a="del" data-id="' + r.id + '">Hapus</button>');
        const hint = st === 'MENUNGGU' && r.jabatan === 'BAS' ? (!(r.area_bas || []).length ? '<div class="hint no">⚠ Area BAS belum ditentukan. Klik Edit area untuk memilih BAS' + (r.cab ? ' (cabang pilihan pendaftar: ' + E(r.cab) + ')' : '') + ' sebelum menyetujui.</div>' : nikCocok(r) ? '<div class="hint ok">✓ NIK cocok dengan BAS yang dipilih</div>' : '<div class="hint no">⚠ NIK tidak sama dengan NIK pada nama BAS yang dipilih. Periksa sebelum menyetujui.</div>') : '';
        return '<div class="ur" style="animation-delay:' + Math.min(i, 12) * 30 + 'ms"><span class="av">' + E((r.nama || r.username || '?').trim().charAt(0).toUpperCase()) + '</span>'
          + '<div class="im"><b>' + E(r.nama || '-') + (self ? ' <small style="display:inline">(Anda)</small>' : '') + '</b><small>NIK ' + E(String(r.username).toUpperCase()) + ' · ' + E(JABL[r.jabatan] || 'Akun lama') + '</small><small>' + E(scopeTxt(r)) + '</small>'
          + '<div class="tg"><span class="ub st-' + st + '">' + E(STL[st] || st) + '</span>' + (r.minta_reset ? '<span class="ub rs">Minta reset password</span>' : '') + (r.wajib_ganti ? '<span class="ub wg">Wajib ganti password</span>' : '') + '</div>' + hint + '</div>'
          + '<div class="act">' + act + '</div></div>';
      }).join('') : '<div class="empty" style="padding:26px 0"><div class="e">' + ic('user', 'o') + '</div>Tidak ada user pada filter ini.</div>') + '</div></div>';
    Q('#usF').onclick = e => { const b = e.target.closest('button'); if (!b) return; UX.filter = b.dataset.f; drawUsers(); };
    const qi = Q('#usQ'); qi.oninput = () => { UX.q = qi.value; const p = qi.selectionStart; drawUsers(); const n = Q('#usQ'); n.focus(); try { n.setSelectionRange(p, p); } catch (e) { /* abaikan */ } };
    Q('#usL').onclick = e => { const b = e.target.closest('button[data-a]'); if (!b) return; userAct(b.dataset.a, (UX.rows || []).find(r => r.id === b.dataset.id)); };
  }

  /* dialog */
  function modal(html) {
    let o = Q('#ovUsr');
    if (!o) { o = document.createElement('div'); o.className = 'ov'; o.id = 'ovUsr'; document.body.appendChild(o); o.addEventListener('click', e => { if (e.target === o) closeM(); }); }
    o.innerHTML = '<div class="card" role="dialog" aria-modal="true">' + html + '</div>'; o.classList.add('show'); return o;
  }
  function closeM() { const o = Q('#ovUsr'); if (o) o.classList.remove('show'); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeM(); });
  const ask = (text, fn, okText) => { if (window.pbConfirm) window.pbConfirm(text, fn, okText); else { /* tanpa dialog bawaan: lanjut langsung */ fn(); } };
  async function doStatus(r, st, msg) {
    try { await callA('userStatus', [null, r.id, st]); say(msg); await loadUsers(true); } catch (e) { say(e.message || String(e), true); }
  }
  function userAct(a, r) {
    if (!r) return;
    const nm = (r.nama || r.username);
    if (a === 'ok' && r.jabatan === 'BAS' && !(r.area_bas || []).length) { say('Tentukan Area BAS dulu, lalu setujui.', true); editDlg(r); }
    else if (a === 'ok') doStatus(r, 'AKTIF', 'Akun ' + nm + ' disetujui');
    else if (a === 'on') doStatus(r, 'AKTIF', 'Akun ' + nm + ' diaktifkan');
    else if (a === 'no') ask('Tolak pendaftaran ' + nm + '? Yang bersangkutan masih bisa mendaftar ulang.', () => doStatus(r, 'DITOLAK', 'Pendaftaran ' + nm + ' ditolak'), 'Tolak');
    else if (a === 'off') ask('Nonaktifkan akun ' + nm + '? Ia langsung keluar dan tidak bisa masuk lagi sampai diaktifkan.', () => doStatus(r, 'NONAKTIF', 'Akun ' + nm + ' dinonaktifkan'), 'Nonaktifkan');
    else if (a === 'del') ask('Hapus akun ' + nm + ' secara permanen? Data PB yang pernah ia input tidak ikut terhapus.', async () => { try { await callA('userHapus', [null, r.id]); say('Akun dihapus'); await loadUsers(true); } catch (e) { say(e.message || String(e), true); } }, 'Hapus');
    else if (a === 'rs') resetDlg(r);
    else if (a === 'edit') editDlg(r);
  }

  function editDlg(r) {
    const self = String(r.username).toLowerCase() === myId(), O = UX.ops || { cabs: [], bas: [] };
    let jab = r.jabatan || (String(r.cab).toUpperCase() === 'ALL' ? 'ADMIN' : 'BAM');
    const regC = String(r.cab || '').split(',')[0].trim().toUpperCase();
    const selB = new Set((r.area_bas || []).map(String)), selC = new Set(String(r.cab || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean));
    const o = modal('<h3>Edit user</h3><div class="note" style="padding:0 0 4px">NIK <b>' + E(String(r.username).toUpperCase()) + '</b>' + (r.jabatan ? '' : ' · akun lama (belum punya jabatan)') + '</div>'
      + '<label for="ueN">Nama</label><input class="in" id="ueN" maxlength="60" value="' + E(r.nama || '') + '">'
      + '<label for="ueJ">Jabatan</label><select class="in" id="ueJ"' + (self ? ' disabled' : '') + '><option value="BAS">BAS</option><option value="TEAM8">Team 8</option><option value="BAM">BAM</option><option value="ADMIN">Administrator</option></select>'
      + '<div id="ueA"></div><div class="pe" id="ueE" role="alert"></div>'
      + '<div class="bar" style="justify-content:flex-end"><button type="button" class="b s" id="ueX">Batal</button><button type="button" class="b p" id="ueS">Simpan</button></div>');
    Q('#ueJ', o).value = jab;
    const area = () => {
      const A = Q('#ueA', o); jab = Q('#ueJ', o).value;
      if (jab === 'ADMIN') { A.innerHTML = '<div class="snote" style="margin-top:8px">Administrator dapat mengakses semua cabang dan semua menu Setting.</div>'; return; }
      if (jab === 'BAS') {
        A.innerHTML = (regC && !selB.size ? '<div class="snote" style="margin-top:8px">Cabang pilihan pendaftar: <b>' + E(regC) + '</b> (BAS cabang ini ditampilkan paling atas).</div>' : '') + '<label>Area BAS <small style="font-weight:500;color:var(--mu)">(boleh lebih dari satu)</small></label><input class="in" id="ueQ" placeholder="Cari nama / NIK BAS…" autocomplete="off"><div class="alist" id="ueL">'
          + (O.bas || []).slice().sort((x, y) => (String(x.cab) === regC ? 0 : 1) - (String(y.cab) === regC ? 0 : 1)).map(x => '<label class="aopt" data-q="' + E(String(x.bas).toLowerCase()) + '"><input type="checkbox" data-b="' + E(x.bas) + '"' + (selB.has(x.bas) ? ' checked' : '') + '><span>' + E(basNm(x.bas)) + '<small>' + E((String(x.bas).match(/^\d+/) || [''])[0]) + (x.cab ? ' · ' + E(x.cab) : '') + '</small></span></label>').join('') + '</div>';
        Q('#ueQ', o).oninput = ev => { const q = ev.target.value.trim().toLowerCase(); QA('#ueL .aopt', o).forEach(e => { e.style.display = (!q || e.dataset.q.indexOf(q) >= 0) ? '' : 'none'; }); };
        Q('#ueL', o).onchange = ev => { const c = ev.target; if (c.dataset.b) { c.checked ? selB.add(c.dataset.b) : selB.delete(c.dataset.b); } };
      } else {
        A.innerHTML = '<label>Cabang <small style="font-weight:500;color:var(--mu)">(boleh lebih dari satu)</small></label><div class="alist">'
          + (O.cabs || []).map(c => '<label class="aopt"><input type="checkbox" data-c="' + E(c) + '"' + (selC.has(c) ? ' checked' : '') + '><span>' + E(c) + '</span></label>').join('') + '</div>';
        Q('.alist', A).onchange = ev => { const c = ev.target; if (c.dataset.c) { c.checked ? selC.add(c.dataset.c) : selC.delete(c.dataset.c); } };
      }
    };
    Q('#ueJ', o).onchange = area; area();
    Q('#ueX', o).onclick = closeM;
    Q('#ueS', o).onclick = async () => {
      const er = Q('#ueE', o), b = Q('#ueS', o); er.textContent = '';
      b.disabled = true; b.textContent = 'Menyimpan…';
      try {
        await callA('userSimpan', [null, { id: r.id, nama: Q('#ueN', o).value, jabatan: jab, cab: jab === 'ADMIN' ? [] : Array.from(selC), bas: jab === 'BAS' ? Array.from(selB) : [] }]);
        closeM(); say('Data user disimpan'); await loadUsers(true);
      } catch (e) { er.textContent = e.message || String(e); b.disabled = false; b.textContent = 'Simpan'; }
    };
  }

  function resetDlg(r) {
    const nm = r.nama || r.username;
    const o = modal('<h3>Reset password</h3><div class="note" style="padding:0 0 6px">Untuk <b>' + E(nm) + '</b> (NIK ' + E(String(r.username).toUpperCase()) + ').</div>'
      + '<label class="aopt" style="border:0;padding:6px 0"><input type="radio" name="rsm" value="auto" checked><span>Buatkan password sementara <small>disarankan, 8 karakter acak</small></span></label>'
      + '<label class="aopt" style="border:0;padding:6px 0"><input type="radio" name="rsm" value="man"><span>Tentukan sendiri</span></label>'
      + '<input class="in" id="rsP" placeholder="Password sementara (min. 6 karakter)" style="display:none" maxlength="72" autocomplete="off">'
      + '<div class="snote" style="margin-top:10px">Saat masuk berikutnya, user diminta mengganti password ini dengan password pribadinya. Sesi lamanya akan berakhir.</div>'
      + '<div class="pe" id="rsE" role="alert"></div><div class="bar" style="justify-content:flex-end"><button type="button" class="b s" id="rsX">Batal</button><button type="button" class="b p" id="rsS">Reset password</button></div>');
    QA('input[name=rsm]', o).forEach(x => x.onchange = () => { Q('#rsP', o).style.display = Q('input[name=rsm]:checked', o).value === 'man' ? '' : 'none'; });
    Q('#rsX', o).onclick = closeM;
    Q('#rsS', o).onclick = async () => {
      const er = Q('#rsE', o), b = Q('#rsS', o), man = Q('input[name=rsm]:checked', o).value === 'man', pw = Q('#rsP', o).value.trim();
      er.textContent = ''; if (man && pw.length < 6) { er.textContent = 'Password minimal 6 karakter.'; return; }
      b.disabled = true; b.textContent = 'Memproses…';
      try {
        const res = await callA('userReset', [null, r.id, man ? pw : null]);
        modal('<h3>Password sementara</h3><div class="note" style="padding:0 0 4px">Untuk <b>' + E(nm) + '</b> (NIK ' + E(String(r.username).toUpperCase()) + '). Berikan ke yang bersangkutan.</div>'
          + '<div class="pwbox" id="rsR">' + E(res) + '</div>'
          + '<div class="snote warn">Password ini <b>hanya tampil sekarang</b> dan tidak tersimpan. Bila tertutup, lakukan reset ulang.</div>'
          + '<div class="bar" style="justify-content:flex-end;margin-top:10px"><button type="button" class="b s" id="rsC">Salin</button><button type="button" class="b p" id="rsD">Selesai</button></div>');
        Q('#rsD').onclick = closeM;
        Q('#rsC').onclick = () => { const t = Q('#rsR').textContent; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => say('Password disalin'), () => { const rg = document.createRange(); rg.selectNodeContents(Q('#rsR')); const se = getSelection(); se.removeAllRanges(); se.addRange(rg); say('Tekan Ctrl+C untuk menyalin'); }); };
        loadUsers(true);
      } catch (e) { er.textContent = e.message || String(e); b.disabled = false; b.textContent = 'Reset password'; }
    };
  }
  function paneUser(el) {
    el.innerHTML = head('users', 'Pengguna & Pengumuman', 'Kelola akun dan pesan di halaman login', '<button class="b s" id="usRl">' + ic('refresh') + 'Muat ulang</button>')
      + pengumumanCard()
      + '<div id="usBox"><div class="card empty"><span class="spin"></span><div>Memuat…</div></div></div>';
    Q('#usRl').onclick = () => loadUsers(true);
    pengumuman();
    loadUsers(true);
  }

  /* ---------------- Tampilan & Data ---------------- */
  function opts(key, arr, cur) { return '<div class="opts" data-pk="' + key + '">' + arr.map(a => '<button data-v="' + a[0] + '" class="' + (a[0] === cur ? 'on' : '') + '">' + a[1] + '</button>').join('') + '</div>'; }
  function paneTampil(el) {
    const p = (window.PBFX && window.PBFX.readPref()) || {};
    let cache = 0; try { cache = (localStorage.getItem('pb_data') || '').length; } catch (e) { /* abaikan */ }
    el.innerHTML = head('gear', 'Tampilan & Data', 'Tersimpan di browser perangkat ini saja')
      + '<div class="sgrid"><div class="sc"><h4>Tampilan tabel</h4><p>Kepadatan baris dan ukuran huruf. Pilih <b>Rapat</b> untuk melihat lebih banyak baris sekaligus.</p>'
      + '<div class="row"><label>Kepadatan</label>' + opts('dens', [['rapat', 'Rapat'], ['normal', 'Normal'], ['lega', 'Lega']], p.dens || 'normal') + '</div>'
      + '<div class="row"><label>Ukuran huruf</label>' + opts('fs', [['s', 'Kecil'], ['m', 'Sedang'], ['l', 'Besar']], p.fs || 'm') + '</div>'
      + '<div class="row"><label>Animasi<small>efek gerak halaman & grafik</small></label>' + opts('motion', [['on', 'Aktif'], ['off', 'Mati']], p.motion || 'on') + '</div></div>'
      + '<div class="sc"><h4>Data di perangkat ini</h4><p>Data PB terakhir disimpan lokal agar halaman cepat terbuka.</p>'
      + '<div class="row"><label>Cache data PB<small id="stCs">' + (cache ? Math.round(cache / 1024) + ' KB' : 'kosong') + '</small></label><button class="b s" id="stClr">Bersihkan</button></div>'
      + '</div></div>';
    QA('.opts', el).forEach(o => o.onclick = e => { const b = e.target.closest('button'); if (!b) return; QA('button', o).forEach(x => x.classList.toggle('on', x === b)); window.PBFX.setPref(o.dataset.pk, b.dataset.v); });
    Q('#stClr').onclick = () => { try { localStorage.removeItem('pb_data'); } catch (e) { /* abaikan */ } Q('#stCs').textContent = 'kosong'; say('Cache dibersihkan'); };
  }

  /* ---------------- Sedang Online (butuh migrasi-online.sql) ---------------- */
  const PR = { ok: true, last: 0 };
  function pingNow() {
    const d = gD(), s = sbc();
    if (!PR.ok || !s || !d || !d.user || !gTok() || document.hidden) return;
    const v = (typeof VIEW !== 'undefined' ? VIEW : '') || '';
    s.rpc('presence_ping', { p_nama: d.user.name || '', p_peran: d.user.admin ? 'admin' : (d.user.jabatan || 'user'), p_cabang: d.user.admin ? 'SEMUA' : (window.PBU ? PBU.scope(d.user) : (d.user.cabs || []).join(',')), p_page: (window.PBFX && window.PBFX.TITLES[v] ? window.PBFX.TITLES[v][0] : v) })
      .then(r => { if (r && r.error && (r.error.code === 'PGRST202' || r.error.code === '42883' || /presence_ping/i.test(r.error.message || ''))) PR.ok = false; });
  }
  const isOn = t => Date.now() - new Date(t).getTime() < 180000;   // online = aktif dalam 3 menit
  function ago(t) {
    const m = Math.max(0, Math.floor((Date.now() - new Date(t).getTime()) / 60000));
    return m < 1 ? 'baru saja' : m < 60 ? m + ' menit yang lalu' : m < 1440 ? Math.floor(m / 60) + ' jam yang lalu' : Math.floor(m / 1440) + ' hari yang lalu';
  }
  async function loadOnline() {
    const s = sbc(); if (!s) return;
    const r = await s.rpc('presence_list');
    if (r.error) { ST.onlineErr = /presence_list|PGRST202|42883/i.test((r.error.code || '') + (r.error.message || '')) ? 'missing' : r.error.message; ST.online = []; }
    else { ST.onlineErr = null; ST.online = (r.data || []).filter(o => o.peran !== 'admin'); }   /* administrator tidak ditampilkan */
    const b = Q('#stBadge'); if (b) { const n = ST.online.filter(o => isOn(o.last_seen)).length; b.style.display = n ? '' : 'none'; b.textContent = n; }
  }
  function drawOnline() {
    const box = Q('#stOl'); if (!box) return;
    if (ST.onlineErr === 'missing') { box.innerHTML = '<div class="snote"><b>Fitur belum aktif di database.</b> Jalankan file <code>migrasi-online.sql</code> sekali di Supabase → SQL Editor. Setelah itu daftar pengguna yang sedang membuka web ini muncul di sini (diperbarui tiap 20 detik).</div>'; return; }
    if (ST.onlineErr) { box.innerHTML = '<div class="snote">Gagal memuat: ' + E(ST.onlineErr) + '</div>'; return; }
    box.innerHTML = ST.online.length ? '<div class="ol">' + ST.online.map((o, i) => '<div class="olr' + (isOn(o.last_seen) ? '' : ' off') + '" style="animation-delay:' + Math.min(i, 12) * 40 + 'ms"><span class="av">' + E((o.nama || '?').trim().charAt(0).toUpperCase()) + '</span><div class="nm">' + E(o.nama || '-') + '<small>' + E(o.peran === 'admin' ? 'Administrator' : (JABL[o.peran] ? JABL[o.peran] + ' · ' : 'Cabang ') + (o.cabang || '-')) + '</small></div><div class="pg"><b>' + E(o.page || '-') + '</b>' + (isOn(o.last_seen) ? 'Online' : 'Terakhir online ' + ago(o.last_seen)) + '</div></div>').join('') + '</div>' : '<div class="empty" style="padding:26px 0"><div class="e">' + ic('user', 'o') + '</div>Belum ada riwayat pengguna.</div>';
    const c = Q('#stOc'); if (c) c.textContent = ST.online.filter(o => isOn(o.last_seen)).length + ' online';
  }
  function paneOnline(el) {
    el.innerHTML = head('user', 'Sedang Online', 'Pengguna online dan kapan terakhir online', '<span class="sbadge" id="stOc">… online</span>')
      + '<div class="sc"><div id="stOl"><div class="card empty"><span class="spin"></span><div>Memuat…</div></div></div></div>';
    const go = () => loadOnline().then(drawOnline).catch(e => { ST.onlineErr = e.message; drawOnline(); });
    go(); ST.tmr = setInterval(() => { if (!Q('#stOl')) { clearInterval(ST.tmr); ST.tmr = 0; return; } go(); }, 20000);
  }

  /* menu Sedang Online di sidebar (di bawah PO TAKAKI), hanya administrator; daftar tampil sebagai panel */
  function closeOnline() { clearInterval(ST.tmr); ST.tmr = 0; const m = Q('#onBox'); if (m) m.remove(); }
  function openOnline() {
    if (Q('#onBox')) return closeOnline();
    clearInterval(ST.tmr);
    const m = document.createElement('div'); m.id = 'onBox';
    m.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:14px';
    m.innerHTML = '<div style="background:#fff;color:#0f172a;width:min(760px,100%);max-height:85vh;overflow:auto;border-radius:14px;padding:14px"><div style="text-align:right"><button type="button" id="onX" class="b s">Tutup</button></div><div id="onBody"></div></div>';
    m.onclick = e => { if (e.target === m || e.target.closest('#onX')) closeOnline(); };
    document.body.appendChild(m); paneOnline(Q('#onBody'));
  }
  function navOnline() {
    let b = Q('#nbOn');
    if (!b) {
      const after = Q('#nbPT'); if (!after) return;
      b = document.createElement('button'); b.type = 'button'; b.className = 'nb'; b.id = 'nbOn'; b.style.display = 'none';
      b.innerHTML = '<span class="ni"><svg class="ic o" aria-hidden="true"><use href="#i-user"/></svg></span><span class="nt">Sedang Online</span><span id="stBadge" style="display:none;margin-left:auto;background:#22c55e;color:#fff;border-radius:99px;padding:0 7px;font-size:10.5px;font-weight:700"></span>';
      b.onclick = e => { e.stopPropagation(); if (adm()) openOnline(); };
      after.after(b);
    }
    const show = adm(), was = b.style.display !== 'none';
    b.style.display = show ? '' : 'none';
    if (!show) closeOnline(); else if (!was) loadOnline().catch(() => {});
  }

  /* ---------------- pemasangan ---------------- */
  function mount() {
    const wrap = Q('main .wrap'); if (!wrap || Q('#vSetting')) return;
    const v = document.createElement('div'); v.id = 'vSetting'; v.style.display = 'none'; wrap.appendChild(v);
    if (typeof VID !== 'undefined') VID.setting = '#vSetting';
    const av = window.applyView;
    window.applyView = function (x) { av(x); if (x !== 'setting') leaveItem(); };
    const b = Q('#nbS');
    if (b) b.onclick = e => { e.stopPropagation(); if (!adm()) return; goView('setting'); shell(); };
    setInterval(navOnline, 1500);
    setInterval(() => { if (adm() && !document.hidden) loadOnline().catch(() => {}); }, 60000);
    // heartbeat pengguna online
    setInterval(pingNow, 60000); setTimeout(pingNow, 8000);
    setInterval(refreshPend, 60000); setTimeout(refreshPend, 6000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pingNow(); });
  }
  window.PBSETTING = { syncWk, refreshPend, open: id => { if (!adm()) return; leaveItem(); goView('setting'); if (id) pick(id); shell(); }, shell };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
