/* PB SAY BREAD - halaman "PB Titipan" (hanya administrator), di bawah menu PB Manual.
   PB untuk penerima di luar toko reguler (mis. Point Coffee, Indogrosir, ITEM SAMPLE).
   - Header: kode (opsional, boleh dipilih dari daftar toko), nama penerima (teks bebas / dari daftar), cabang, zona (sesuai jadwal), keterangan.
   - Item: hanya dari master item (Setting > Item = tabel stokdcf_item), jumlah dalam CTN. Item bisa ditambah sendiri.
   - Dampak: hanya TONASE per zona (Simulasi Outbound, PB per Zona, Download Master). TIDAK mengurangi stok.
   - Download Master: baris titipan ada di sheet FIX PB paling bawah (pb-api.js).
   Tabel & fungsi: migrasi-pb-titipan.sql (pb_titipan, pb_titipan_item, titipan_tonase). */
(function () {
  'use strict';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Q = (s, r) => (r || document).querySelector(s);
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 1 });
  const nk = s => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const sbc = () => window.PBAPI.sb;
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const msg = (m, err) => { if (window.toast) window.toast(m, err); else alert(m); };
  const ic = n => '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const icb = n => '<svg class="ic o" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const cabNorm = v => (window.PBCAB ? window.PBCAB.norm(v) : String(v || '').trim().toUpperCase());
  const cabList = () => (window.PBCAB ? window.PBCAB.list() : ['GRESIK', 'JEMBER', 'JOMBANG', 'MALANG', 'SURABAYA']);
  const pd = s => new Date(s + 'T00:00:00Z');
  const fdm = s => pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()];
  const fdl = s => DAYS[pd(s).getUTCDay()] + ', ' + String(pd(s).getUTCDate()).padStart(2, '0') + ' ' + MON[pd(s).getUTCMonth()] + ' ' + pd(s).getUTCFullYear();
  const monOf = iso => { const d = pd(iso); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const addD = (iso, n) => new Date(pd(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
  const todayJkt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

  const T = { rows: [], items: null, mon: '', loading: false, noTbl: false, edit: null };

  /* hari Senin minggu kirim = minggu dari jadwal minggu depan (D.zjd); cadangan: Senin minggu berikutnya */
  function targetMon() {
    const d = gD(), ds = d && d.zjd ? Object.keys(d.zjd).map(k => d.zjd[k]).filter(Boolean).sort() : [];
    return ds.length ? monOf(ds[0]) : addD(monOf(todayJkt()), 7);
  }
  const zoneJd = z => {
    const d = gD(); if (!z || !d || !d.zjd) return '';
    if (d.zjd[z]) return d.zjd[z];
    const k = nk(z); for (const x in d.zjd) if (nk(x) === k) return d.zjd[x];
    return '';
  };

  /* ---------- data ---------- */
  async function load(spin) {
    const el = Q('#ttOut'); T.mon = targetMon(); T.loading = true;
    if (spin && el) el.innerHTML = '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat PB Titipan…</div></div>';
    try {
      const q = await sbc().from('pb_titipan').select('*,pb_titipan_item(*)').eq('minggu', T.mon).order('dibuat_at', { ascending: false });
      if (q.error) throw q.error;
      T.rows = q.data || []; T.noTbl = false;
    } catch (e) {
      T.rows = []; T.noTbl = /pb_titipan|relation|schema cache|does not exist/i.test((e && e.message) || '');
      if (!T.noTbl) msg((e && e.message) || 'Gagal memuat PB Titipan', true);
    }
    T.loading = false; paint();
  }
  async function loadItems() {
    if (T.items) return T.items;
    const q = await sbc().from('stokdcf_item').select('plu_dc,deskripsi,discontinue,urut').order('urut');
    if (q.error) throw q.error;
    T.items = (q.data || []).filter(i => i.deskripsi).map(i => ({ plu: String(i.plu_dc || '').trim(), ds: String(i.deskripsi).trim(), dis: !!i.discontinue }));
    return T.items;
  }

  /* ---------- tampilan ---------- */
  function shell() {
    const v = Q('#vTitipan'); if (!v) return;
    v.innerHTML = '<div class="card">'
      + '<h3 style="margin:0;color:var(--br)">' + ic('package') + 'PB Titipan</h3>'
      + '<div class="note" style="padding:2px 0 0">PB di luar toko reguler. Dihitung ke <b>tonase zona</b> saja, <b>tidak mengurangi stok</b>. Ikut di Download Master (sheet FIX PB, baris paling bawah).</div>'
      + '<div class="bar"><input class="in" id="ttQ" placeholder="Cari kode / penerima / cabang / zona / item…" style="max-width:340px"><span id="ttCnt" class="cnt"></span><span style="flex:1"></span>'
      + '<button class="b p" id="ttAdd">' + ic('plus') + 'Tambah PB Titipan</button></div></div>'
      + '<div id="ttSum"></div><div id="ttOut"></div>';
    Q('#ttQ').oninput = () => paint();
    Q('#ttAdd').onclick = () => openForm(null);
    Q('#ttOut').onclick = onTable;
  }
  function paint() {
    if (!Q('#ttOut')) return;
    if (T.noTbl) { Q('#ttSum').innerHTML = ''; Q('#ttCnt').textContent = ''; Q('#ttOut').innerHTML = '<div class="card empty" style="margin-top:12px;color:#b00020">Tabel PB Titipan belum ada di database.<br><span class="note">Jalankan <b>migrasi-pb-titipan.sql</b> di Supabase &gt; SQL Editor, lalu muat ulang halaman.</span></div>'; return; }
    const q = Q('#ttQ').value.trim().toLowerCase();
    const sum = t => (t.pb_titipan_item || []).reduce((a, i) => a + Number(i.qty || 0), 0);
    const hay = t => [t.kode, t.penerima, t.cabang, t.zona, t.ket].concat((t.pb_titipan_item || []).map(i => i.deskripsi)).join(' ').toLowerCase();
    const list = T.rows.filter(t => !q || hay(t).includes(q));
    const tot = T.rows.reduce((a, t) => a + sum(t), 0), wkEnd = addD(T.mon, 5);
    Q('#ttCnt').textContent = list.length + ' titipan';
    Q('#ttSum').innerHTML = '<div class="sum" style="grid-template-columns:repeat(3,1fr);margin:10px 0 0"><div><small>Minggu kirim</small><b style="font-size:15px">' + E(fdm(T.mon) + ' – ' + fdm(wkEnd)) + '</b></div><div><small>Jumlah titipan</small><b>' + T.rows.length + '</b></div><div><small>Total titipan (CTN)</small><b>' + n0(tot) + '</b></div></div>';
    if (!list.length) { Q('#ttOut').innerHTML = '<div class="card empty" style="margin-top:12px"><div class="e">' + icb('inbox') + '</div><div>' + (T.rows.length ? 'Tidak ada data yang cocok.' : 'Belum ada PB Titipan untuk minggu ini. Klik tombol <b>Tambah PB Titipan</b>.') + '</div></div>'; return; }
    const rows = list.map(t => {
      const its = (t.pb_titipan_item || []).slice().sort((a, b) => String(a.deskripsi).localeCompare(String(b.deskripsi)));
      const jd = zoneJd(t.zona);
      return '<tr><td>' + E(t.kode || '') + '</td><td>' + E(t.penerima) + '</td><td>' + E(t.cabang) + '</td><td class="c">' + E(t.zona) + '</td><td>' + E(jd ? fdl(jd) : '-') + '</td>'
        + '<td>' + its.map(i => E(i.deskripsi) + ' <b>' + n0(i.qty) + '</b>').join(' · ') + '</td><td class="r"><b>' + n0(sum(t)) + '</b></td><td>' + E(t.ket || '') + '</td>'
        + '<td class="ac"><button class="ib e" data-a="edit" data-id="' + E(t.id) + '" title="Edit">' + icb('pencil') + '</button><button class="ib d" data-a="del" data-id="' + E(t.id) + '" title="Hapus">' + icb('trash') + '</button></td></tr>';
    }).join('');
    Q('#ttOut').innerHTML = '<div class="tw"><table class="mt" style="min-width:980px"><thead><tr><th>KODE</th><th>PENERIMA</th><th>CABANG</th><th>ZONA</th><th>JADWAL KIRIM</th><th>ITEM (CTN)</th><th>TOTAL</th><th>KETERANGAN</th><th class="ac">AKSI</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function onTable(e) {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const t = T.rows.find(x => x.id === b.dataset.id); if (!t) return;
    if (b.dataset.a === 'edit') openForm(t);
    else pbConfirm('Hapus PB Titipan ' + t.penerima + (t.kode ? ' (' + t.kode + ')' : '') + '?\nTonase zona ' + t.zona + ' akan berkurang.', async () => {
      const r = await sbc().from('pb_titipan').delete().eq('id', t.id);
      if (r.error) return msg(r.error.message, true);
      msg('PB Titipan dihapus'); afterChange();
    }, 'Hapus');
  }
  /* data tonase di halaman lain (Simulasi Outbound, PB per Zona) ikut diperbarui */
  function afterChange() {
    try { if (typeof SIMC !== 'undefined') { Object.keys(SIMC).forEach(k => delete SIMC[k]); } if (typeof ZNC !== 'undefined') { Object.keys(ZNC).forEach(k => delete ZNC[k]); } } catch (e) { /* abaikan */ }
    load(false);
  }

  /* ---------- form tambah / edit ---------- */
  function ensureModal() {
    if (Q('#ovTT')) return;
    const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'ovTT';
    ov.innerHTML = '<div class="card frm" style="max-height:92vh;overflow:auto;width:min(94vw,560px)">'
      + '<h3 id="ttH" style="margin:0;color:var(--br)"></h3>'
      + '<div class="g4" style="grid-template-columns:1fr 1fr">'
      + '<div><label>KODE <span style="font-weight:400">(opsional)</span></label><input class="in" id="ttK" list="ttKodes" autocomplete="off" style="text-transform:uppercase"><datalist id="ttKodes"></datalist></div>'
      + '<div><label>NAMA PENERIMA</label><input class="in" id="ttN" list="ttNamas" autocomplete="off"><datalist id="ttNamas"></datalist></div>'
      + '<div><label>CABANG</label><select class="in" id="ttC"></select></div>'
      + '<div><label>ZONA</label><select class="in" id="ttZ"></select></div></div>'
      + '<div id="ttHint" class="note" style="padding:3px 0 0;min-height:16px"></div>'
      + '<label>KETERANGAN</label><input class="in" id="ttT" maxlength="200" placeholder="mis. TITIPAN TURUN DI TOKO …">'
      + '<div class="dr hd" style="margin-top:12px;grid-template-columns:1fr 96px 34px"><span>ITEM (master)</span><span class="r">CTN</span><span></span></div>'
      + '<div id="ttL"></div>'
      + '<div style="margin-top:6px"><button class="b s" id="ttAI" type="button">' + ic('plus') + 'Tambah item</button></div>'
      + '<div class="sum" style="grid-template-columns:1fr;margin:8px 0 0"><div><small>Total CTN</small><b id="ttTot">0</b></div></div>'
      + '<div class="bar" style="justify-content:flex-end"><button class="b s" id="ttX">Batal</button><button class="b p" id="ttOk">Simpan</button></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { if (e.target === ov) ov.classList.remove('show'); });
    Q('#ttX').onclick = () => ov.classList.remove('show');
    Q('#ttAI').onclick = () => addLine();
    Q('#ttL').addEventListener('input', total);
    Q('#ttL').addEventListener('click', e => { const x = e.target.closest('[data-rm]'); if (!x) return; x.closest('.tt-l').remove(); if (!Q('#ttL .tt-l')) addLine(); total(); });
    Q('#ttOk').onclick = save;
    Q('#ttK').addEventListener('input', fromKode);
    Q('#ttN').addEventListener('input', fromNama);
    Q('#ttZ').addEventListener('change', hint); Q('#ttC').addEventListener('change', hint);
  }
  const stores = () => (gD() && gD().stores) || {};
  function fromStore(k) {
    const s = stores()[k]; if (!s) return;
    if (s[0]) Q('#ttN').value = String(s[0]).toUpperCase();
    const c = cabNorm(s[1]); if (c && [...Q('#ttC').options].some(o => o.value === c)) Q('#ttC').value = c;
    if (s[3]) { const zo = [...Q('#ttZ').options].find(o => o.value && nk(o.value) === nk(s[3])); if (zo) Q('#ttZ').value = zo.value; }
    hint();
  }
  function fromKode() { const k = Q('#ttK').value.trim().toUpperCase(); if (stores()[k]) fromStore(k); }
  function fromNama() {
    const v = nk(Q('#ttN').value), st = stores(), k = Object.keys(st).find(x => nk(st[x][0]) === v);
    if (k) { Q('#ttK').value = k; fromStore(k); }
  }
  function hint() {
    const z = Q('#ttZ').value, jd = zoneJd(z);
    Q('#ttHint').textContent = z ? (jd ? 'Zona ' + z + ' dikirim ' + fdl(jd) + '. Tonase zona ini bertambah sesuai total CTN titipan.' : 'Zona ' + z + ' belum punya tanggal kirim di jadwal minggu depan.') : 'Pilih zona sesuai jadwal kirim minggu depan.';
  }
  function itemOpts(sel) {
    return '<option value="">— pilih item —</option>' + (T.items || []).map(i => '<option value="' + E(i.plu) + '|' + E(i.ds) + '"' + (sel && sel === i.ds ? ' selected' : '') + '>' + E(i.ds) + (i.plu ? ' (' + E(i.plu) + ')' : '') + (i.dis ? ' · discontinue' : '') + '</option>').join('');
  }
  function addLine(ds, qty) {
    const d = document.createElement('div'); d.className = 'dr tt-l'; d.style.gridTemplateColumns = '1fr 96px 34px';
    d.innerHTML = '<select class="in tt-i" style="min-width:0">' + itemOpts(ds) + '</select><input class="in tt-q" type="number" min="0" step="1" placeholder="0" style="width:96px;text-align:right" value="' + (qty != null ? E(qty) : '') + '"><button type="button" class="ib d" data-rm title="Hapus baris">' + icb('x') + '</button>';
    Q('#ttL').appendChild(d);
  }
  function total() { Q('#ttTot').textContent = n0([...document.querySelectorAll('#ttL .tt-q')].reduce((a, i) => a + (Number(i.value) || 0), 0)); }

  async function openForm(t) {
    const d = gD(); if (!d) return msg('Data masih dimuat, coba sebentar lagi', true);
    try { await loadItems(); } catch (e) { return msg('Master item gagal dimuat: ' + ((e && e.message) || e), true); }
    ensureModal(); T.edit = t;
    Q('#ttH').innerHTML = ic(t ? 'pencil' : 'plus') + (t ? 'Edit PB Titipan' : 'Tambah PB Titipan');
    Q('#ttKodes').innerHTML = Object.keys(stores()).sort().map(k => '<option value="' + E(k) + '">' + E(stores()[k][0] || '') + '</option>').join('');
    Q('#ttNamas').innerHTML = [...new Set(Object.keys(stores()).map(k => String(stores()[k][0] || '').toUpperCase()).filter(Boolean))].sort().map(n => '<option value="' + E(n) + '"></option>').join('');
    Q('#ttC').innerHTML = '<option value="">— pilih cabang —</option>' + cabList().map(c => '<option>' + E(c) + '</option>').join('');
    const zs = ((d.zoneOpts && d.zoneOpts.length) ? d.zoneOpts : []).slice();
    if (t && t.zona && !zs.some(z => nk(z) === nk(t.zona))) zs.unshift(t.zona);
    Q('#ttZ').innerHTML = '<option value="">— pilih zona —</option>' + zs.map(z => '<option value="' + E(z) + '">' + E(z) + (zoneJd(z) ? ' · ' + fdl(zoneJd(z)) : '') + '</option>').join('');
    Q('#ttK').value = t ? (t.kode || '') : ''; Q('#ttN').value = t ? t.penerima : '';
    Q('#ttC').value = t ? cabNorm(t.cabang) : ''; Q('#ttZ').value = t ? t.zona : ''; Q('#ttT').value = t ? (t.ket || '') : '';
    Q('#ttL').innerHTML = '';
    if (t && (t.pb_titipan_item || []).length) t.pb_titipan_item.forEach(i => addLine(i.deskripsi, i.qty)); else addLine();
    total(); hint(); Q('#ovTT').classList.add('show');
  }
  async function save() {
    const t = T.edit, kode = Q('#ttK').value.trim().toUpperCase(), pen = Q('#ttN').value.trim(), cab = Q('#ttC').value, zona = Q('#ttZ').value, ket = Q('#ttT').value.trim();
    if (kode && !/^[A-Z0-9 ._-]{1,20}$/.test(kode)) return msg('KODE tidak valid', true);
    if (!pen) return msg('NAMA PENERIMA wajib diisi', true);
    if (!cab) return msg('CABANG wajib dipilih', true);
    if (!zona) return msg('ZONA wajib dipilih sesuai jadwal', true);
    const items = [], seen = new Set();
    for (const r of document.querySelectorAll('#ttL .tt-l')) {
      const sv = r.querySelector('.tt-i').value, q = r.querySelector('.tt-q').value.trim();
      if (!sv && q === '') continue;
      if (!sv) return msg('Pilih item untuk baris yang sudah diisi jumlahnya', true);
      const n = Number(q); if (!(n > 0)) return msg('Jumlah CTN harus lebih dari 0', true);
      const i = sv.indexOf('|'), plu = sv.slice(0, i), ds = sv.slice(i + 1);
      if (seen.has(ds)) return msg('Item ' + ds + ' dipilih dua kali, gabungkan jumlahnya', true);
      seen.add(ds); items.push({ plu: plu || null, deskripsi: ds, qty: n });
    }
    if (!items.length) return msg('Isi minimal satu item dan jumlah CTN', true);
    const ok = Q('#ttOk'); ok.disabled = true;
    try {
      const s = sbc(), u = (gD().user && (gD().user.name || gD().user.nama)) || 'admin';
      const head = { kode: kode || null, penerima: pen, cabang: cab, zona: zona, ket: ket || null };
      let id;
      if (t) {
        const r = await s.from('pb_titipan').update(head).eq('id', t.id); if (r.error) throw r.error;
        const dl = await s.from('pb_titipan_item').delete().eq('titipan_id', t.id); if (dl.error) throw dl.error;
        id = t.id;
      } else {
        const r = await s.from('pb_titipan').insert(Object.assign({ minggu: T.mon || targetMon(), dibuat_oleh: u }, head)).select('id').single(); if (r.error) throw r.error;
        id = r.data.id;
      }
      const ins = await s.from('pb_titipan_item').insert(items.map(i => Object.assign({ titipan_id: id }, i))); if (ins.error) throw ins.error;
      Q('#ovTT').classList.remove('show'); msg(t ? 'PB Titipan diperbarui' : 'PB Titipan tersimpan'); afterChange();
    } catch (e) { msg((e && e.message) || 'Gagal menyimpan', true); }
    ok.disabled = false;
  }

  /* ---------- menu ---------- */
  function mount() {
    const nbM = Q('#nbM'); if (!nbM || Q('#nbTT')) return;
    const b = document.createElement('button'); b.className = 'nb'; b.id = 'nbTT'; b.style.display = 'none';
    b.innerHTML = '<span class="ni"><svg class="ic o" aria-hidden="true"><use href="#i-parcel"/></svg></span><span class="nt">PB Titipan</span>';
    (nbM.closest('.nd') || nbM).after(b);
    const v = document.createElement('div'); v.id = 'vTitipan'; v.style.display = 'none'; Q('main .wrap').appendChild(v);
    VID.titipan = '#vTitipan';
    const av = window.applyView; window.applyView = function (x) { av(x); b.classList.toggle('on', x === 'titipan'); };
    b.onclick = e => { e.stopPropagation(); if (!adm()) return; window.showView('titipan'); if (!Q('#ttOut')) shell(); load(true); };   // hanya administrator
    setInterval(() => {
      const d = gD(), ok = !!(d && d.user && adm());
      b.style.display = ok ? '' : 'none';
      if (!ok && v.style.display !== 'none') window.showView('lap');
    }, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
