/* PB SAY BREAD - halaman "PB Titipan" (hanya administrator), di bawah menu PB Manual.
   PB untuk penerima di luar toko reguler (mis. Point Coffee, Indogrosir, ITEM SAMPLE).
   - Header: KODE hanya dari daftar kode titipan (tabel pb_titipan_kode), TOKO otomatis; cabang & zona mengikuti aturan kode (tetap / terbatas / bebas sesuai jadwal).
   - Item: master sheet ITEM (sama dengan PB Manual) langsung tampil semua dengan PB_FINAL (CTN) dan PB_PCS; daftar diatur lewat Kelola Item.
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

  const T = { rows: [], mon: '', loading: false, noTbl: false, edit: null };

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
  Object.assign(T, { kodes: [], all: null, sel: null });
  const frcOf = ds => { const k = nk(ds), x = (T.all || []).find(i => nk(i.ds) === k); if (x && x.frc) return x.frc; const d = gD(); return (d && d.frc && d.frc[k]) || 0; };
  async function load(spin) {
    const el = Q('#ttOut'); T.mon = targetMon(); T.loading = true;
    if (spin && el) el.innerHTML = '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat PB Titipan…</div></div>';
    try {
      const q = await sbc().from('pb_titipan').select('*,pb_titipan_item(*)').eq('minggu', T.mon).order('dibuat_at', { ascending: false });
      if (q.error) throw q.error;
      T.rows = q.data || []; T.noTbl = false;
      const k = await sbc().from('pb_titipan_kode').select('*').order('urut');
      if (k.error) throw k.error;
      T.kodes = k.data || [];
      await loadItems().catch(() => {});
    } catch (e) {
      T.rows = []; T.noTbl = /pb_titipan|relation|schema cache|does not exist/i.test((e && e.message) || '');
      if (!T.noTbl) msg((e && e.message) || 'Gagal memuat PB Titipan', true);
    }
    T.loading = false; paint();
  }
  /* master item = sheet ITEM yang sama dengan PB Manual (DESKRIPSI, PLU, FRC); daftar yang tampil di form diatur lewat Kelola Item */
  async function loadItems() {
    let all = [];
    try { const r = await sbc().rpc('get_item_admin'); if (r.error) throw r.error; all = (r.data && r.data.all) || []; }
    catch (e) { const d = gD(); all = ((d && d.descs) || []).map(ds => ({ ds: ds, plu: '', frc: (d.frc && d.frc[nk(ds)]) || 0 })); }
    T.all = all.map(x => ({ ds: String(x.ds || '').trim(), plu: String(x.plu || '').trim(), frc: Number(x.frc) || 0 })).filter(x => x.ds);
    try { const q = await sbc().from('settings').select('value').eq('key', 'titipan_items').maybeSingle(); T.sel = q && q.data && Array.isArray(q.data.value) ? q.data.value : null; } catch (e) { T.sel = null; }
    return T.all;
  }
  /* daftar item yang tampil di form: pilihan Kelola Item, atau semua item master bila belum diatur */
  function formItems() {
    const all = T.all || [];
    if (!T.sel) return all.slice();
    return T.sel.map(ds => all.find(i => nk(i.ds) === nk(ds)) || { ds: ds, plu: '', frc: frcOf(ds) });
  }

  /* ---------- tampilan ---------- */
  function shell() {
    const v = Q('#vTitipan'); if (!v) return;
    v.innerHTML = '<div class="card">'
      + '<h3 style="margin:0;color:var(--br)">' + ic('parcel') + 'PB Titipan</h3>'
      + '<div class="note" style="padding:2px 0 0">PB di luar toko reguler. Dihitung ke <b>tonase zona</b> saja, <b>tidak mengurangi stok</b>. Ikut di Download Master (sheet FIX PB, baris paling bawah).</div>'
      + '<div class="bar"><input class="in" id="ttQ" placeholder="Cari kode / toko / cabang / zona / item…" style="max-width:340px"><span id="ttCnt" class="cnt"></span><span style="flex:1"></span>'
      + '<button class="b s" id="ttKI">' + ic('gear') + 'Kelola Item</button>'
      + '<button class="b p" id="ttAdd">' + ic('plus') + 'Tambah PB Titipan</button></div></div>'
      + '<div id="ttSum"></div><div id="ttOut"></div>';
    Q('#ttQ').oninput = () => paint();
    Q('#ttAdd').onclick = () => openForm(null);
    Q('#ttKI').onclick = openItems;
    Q('#ttOut').onclick = onTable;
  }
  function paint() {
    if (!Q('#ttOut')) return;
    if (T.noTbl) { Q('#ttSum').innerHTML = ''; Q('#ttCnt').textContent = ''; Q('#ttOut').innerHTML = '<div class="card empty" style="margin-top:12px;color:#b00020">Tabel PB Titipan belum ada di database.<br><span class="note">Jalankan <b>migrasi-pb-titipan.sql</b> di Supabase &gt; SQL Editor, lalu muat ulang halaman.</span></div>'; return; }
    const q = Q('#ttQ').value.trim().toLowerCase();
    const sum = t => (t.pb_titipan_item || []).reduce((a, i) => a + Number(i.qty || 0), 0);
    const pcs = t => (t.pb_titipan_item || []).reduce((a, i) => a + Number(i.qty || 0) * frcOf(i.deskripsi), 0);
    const hay = t => [t.kode, t.penerima, t.cabang, t.zona, t.ket].concat((t.pb_titipan_item || []).map(i => i.deskripsi)).join(' ').toLowerCase();
    const list = T.rows.filter(t => !q || hay(t).includes(q));
    const tot = T.rows.reduce((a, t) => a + sum(t), 0), totP = T.rows.reduce((a, t) => a + pcs(t), 0), wkEnd = addD(T.mon, 5);
    Q('#ttCnt').textContent = list.length + ' titipan';
    Q('#ttSum').innerHTML = '<div class="sum" style="grid-template-columns:repeat(4,1fr);margin:10px 0 0"><div><small>Minggu kirim</small><b style="font-size:15px">' + E(fdm(T.mon) + ' – ' + fdm(wkEnd)) + '</b></div><div><small>Jumlah titipan</small><b>' + T.rows.length + '</b></div><div><small>Total CTN</small><b>' + n0(tot) + '</b></div><div><small>Total PCS</small><b>' + n0(totP) + '</b></div></div>';
    if (!list.length) { Q('#ttOut').innerHTML = '<div class="card empty" style="margin-top:12px"><div class="e">' + icb('inbox') + '</div><div>' + (T.rows.length ? 'Tidak ada data yang cocok.' : 'Belum ada PB Titipan untuk minggu ini. Klik tombol <b>Tambah PB Titipan</b>.') + '</div></div>'; return; }
    const rows = list.map(t => {
      const its = (t.pb_titipan_item || []).slice().sort((a, b) => String(a.deskripsi).localeCompare(String(b.deskripsi)));
      const jd = zoneJd(t.zona);
      return '<tr><td>' + E(t.kode || '') + '</td><td>' + E(t.penerima) + '</td><td>' + E(t.cabang) + '</td><td class="c">' + E(t.zona) + '</td><td>' + E(jd ? fdl(jd) : '-') + '</td>'
        + '<td>' + its.map(i => E(i.deskripsi) + ' <b>' + n0(i.qty) + '</b>').join(' · ') + '</td><td class="r"><b>' + n0(sum(t)) + '</b></td><td class="r">' + n0(pcs(t)) + '</td><td>' + E(t.ket || '') + '</td>'
        + '<td class="ac"><button class="ib e" data-a="edit" data-id="' + E(t.id) + '" title="Edit">' + icb('pencil') + '</button><button class="ib d" data-a="del" data-id="' + E(t.id) + '" title="Hapus">' + icb('trash') + '</button></td></tr>';
    }).join('');
    Q('#ttOut').innerHTML = '<div class="tw"><table class="mt" style="min-width:1040px"><thead><tr><th>KODE</th><th>TOKO</th><th>CAB</th><th>ZONA</th><th>JADWAL KIRIM</th><th>ITEM (CTN)</th><th>PB_FINAL</th><th>PB_PCS</th><th>KETERANGAN</th><th class="ac">AKSI</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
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
  const KP = { val: '', m: null };   // kode terpilih (hanya dari daftar kode titipan)
  function ensureModal() {
    if (Q('#ovTT')) return;
    const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'ovTT';
    ov.innerHTML = '<div class="card frm" style="max-height:92vh;overflow:auto;width:min(94vw,560px)">'
      + '<h3 id="ttH" style="margin:0;color:var(--br)"></h3>'
      + '<div class="g4" style="grid-template-columns:1fr 1fr">'
      + '<div><label>KODE</label><div class="zs" id="ttKw"></div></div>'
      + '<div><label>TOKO <span style="font-weight:400">(otomatis)</span></label><input class="in" id="ttN" readonly tabindex="-1" style="background:#f3f4f8" placeholder="terisi setelah pilih kode"></div>'
      + '<div><label>CABANG</label><select class="in" id="ttC"></select></div>'
      + '<div><label>ZONA</label><select class="in" id="ttZ"></select></div></div>'
      + '<div id="ttHint" class="note" style="padding:3px 0 0;min-height:16px"></div>'
      + '<label>KETERANGAN</label><input class="in" id="ttT" maxlength="200" placeholder="mis. TITIPAN TURUN DI TOKO …">'
      + '<div class="dr hd" style="margin-top:12px"><span>DESKRIPSI</span><span class="r">PB_FINAL</span><span class="r">PB_PCS</span></div>'
      + '<div id="ttL"></div>'
      + '<div class="sum" style="grid-template-columns:1fr 1fr;margin:8px 0 0"><div><small>Total PB FINAL</small><b id="ttTot">0</b></div><div><small>Total PB PCS</small><b id="ttPcs">0</b></div></div>'
      + '<div class="bar" style="justify-content:flex-end"><button class="b s" id="ttX">Batal</button><button class="b p" id="ttOk">Simpan</button></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { if (e.target === ov) ov.classList.remove('show'); });
    Q('#ttX').onclick = () => ov.classList.remove('show');
    Q('#ttL').addEventListener('input', total);
    Q('#ttOk').onclick = save;
    Q('#ttZ').addEventListener('change', hint); Q('#ttC').addEventListener('change', hint);
    buildKode();
  }
  /* pemilih KODE: hanya kode di daftar kode titipan; TOKO, CABANG, ZONA mengikuti kode */
  function buildKode() {
    const w = Q('#ttKw');
    w.innerHTML = '<button type="button" class="in zsb"><span class="zt"></span><span>' + ic('chev') + '</span></button><div class="zsp"><input class="in zss" placeholder="Cari kode / toko…" autocomplete="off"><div class="zsl"></div></div>';
    const btn = Q('.zsb', w), inp = Q('.zss', w), lst = Q('.zsl', w), zt = Q('.zt', w);
    const paint2 = () => {
      const q = inp.value.trim().toUpperCase(), o = T.kodes.filter(x => !q || (x.kode + ' ' + x.toko).toUpperCase().includes(q));
      lst.innerHTML = o.map(x => '<div data-v="' + E(x.kode) + '"' + (x.kode === KP.val ? ' class="on"' : '') + '><b>' + E(x.kode) + '</b> — ' + E(x.toko) + '</div>').join('') || '<div style="color:var(--mu)">Kode tidak ditemukan</div>';
    };
    KP.show = () => { zt.textContent = KP.val || '— pilih kode —'; zt.style.color = KP.val ? '' : '#8a948d'; };
    btn.onclick = e => { e.stopPropagation(); const o = w.classList.contains('open'); document.querySelectorAll('.zs.open').forEach(x => x.classList.remove('open')); if (!o) { w.classList.add('open'); inp.value = ''; paint2(); inp.focus(); } };
    inp.oninput = paint2; inp.onclick = e => e.stopPropagation();
    lst.onclick = e => { e.stopPropagation(); const d = e.target.closest('[data-v]'); if (!d || !d.dataset.v) return; w.classList.remove('open'); pickKode(d.dataset.v, true); };
    KP.show();
  }
  /* isi TOKO / CABANG / ZONA dari aturan kode: tetap bila hanya satu pilihan, terbatas bila beberapa, bebas bila kosong */
  function pickKode(k, reset) {
    const m = T.kodes.find(x => x.kode === k) || { kode: k, toko: (T.edit && T.edit.penerima) || '', cabang: null, zona: null };
    KP.val = k; KP.m = m; KP.show();
    Q('#ttN').value = String(m.toko || '').toUpperCase();
    const cs = Q('#ttC'), zsel = Q('#ttZ'), cur = reset ? '' : cs.value;
    cs.innerHTML = '<option value="">— pilih cabang —</option>' + cabList().map(c => '<option>' + E(c) + '</option>').join('');
    if (m.cabang) { cs.value = cabNorm(m.cabang); cs.disabled = true; } else { cs.disabled = false; cs.value = cur; }
    const sched = ((gD() && gD().zoneOpts) || []).slice(), curZ = reset ? '' : zsel.value;
    const zs = m.zona && m.zona.length ? m.zona.slice() : sched;
    zsel.innerHTML = '<option value="">— pilih zona —</option>' + zs.map(z => '<option value="' + E(z) + '">' + E(z) + (zoneJd(z) ? ' · ' + fdl(zoneJd(z)) : ' · belum terjadwal') + '</option>').join('');
    if (m.zona && m.zona.length === 1) { zsel.value = m.zona[0]; zsel.disabled = true; } else { zsel.disabled = false; zsel.value = zs.some(z => z === curZ) ? curZ : ''; }
    hint();
  }
  function hint() {
    const z = Q('#ttZ').value, jd = zoneJd(z), h = Q('#ttHint');
    h.style.color = z && !jd ? '#b45309' : '';
    h.textContent = !KP.val ? 'Pilih KODE: toko, cabang, dan zona mengikuti kode.' : (z ? (jd ? 'Zona ' + z + ' dikirim ' + fdl(jd) + '. Tonase zona ini bertambah sesuai total CTN titipan.' : 'Zona ' + z + ' belum punya tanggal kirim di jadwal minggu depan, tonasenya belum bisa dihitung.') : 'Pilih zona sesuai jadwal kirim minggu depan.');
  }
  function total() {
    let t = 0, p = 0;
    document.querySelectorAll('#ttL .tt-q').forEach(i => {
      const ok = i.value.trim() !== '' && !isNaN(Number(i.value)), n = ok ? Number(i.value) : 0, f = frcOf(i.dataset.ds);
      if (ok) { t += n; p += n * f; }
      const sp = i.parentNode.querySelector('.pcs'); if (sp) sp.textContent = ok && f ? n0(n * f) : '-';
    });
    Q('#ttTot').textContent = n0(t); Q('#ttPcs').textContent = n0(p);
  }

  async function openForm(t) {
    const d = gD(); if (!d) return msg('Data masih dimuat, coba sebentar lagi', true);
    if (!T.all) { try { await loadItems(); } catch (e) { return msg('Master item gagal dimuat: ' + ((e && e.message) || e), true); } }
    if (!T.kodes.length && !t) return msg('Daftar kode titipan kosong. Jalankan migrasi-pb-titipan.sql', true);
    T.edit = t; ensureModal();
    Q('#ttH').innerHTML = ic(t ? 'pencil' : 'plus') + (t ? 'Edit PB Titipan' : 'Tambah PB Titipan');
    KP.val = ''; KP.m = null; KP.show();
    Q('#ttN').value = ''; Q('#ttT').value = t ? (t.ket || '') : '';
    Q('#ttC').innerHTML = ''; Q('#ttZ').innerHTML = ''; Q('#ttC').disabled = true; Q('#ttZ').disabled = true;
    if (t) {
      pickKode(t.kode || '', true);
      Q('#ttN').value = t.penerima;
      if (!Q('#ttC').disabled) Q('#ttC').value = cabNorm(t.cabang);
      if (!Q('#ttZ').disabled) { if (![...Q('#ttZ').options].some(o => o.value === t.zona)) Q('#ttZ').insertAdjacentHTML('beforeend', '<option value="' + E(t.zona) + '">' + E(t.zona) + '</option>'); Q('#ttZ').value = t.zona; }
    }
    // semua item langsung tampil (seperti PB Manual); isi hanya yang dibutuhkan
    const have = {}; if (t) (t.pb_titipan_item || []).forEach(i => { have[nk(i.deskripsi)] = i.qty; });
    const items = formItems();
    if (t) (t.pb_titipan_item || []).forEach(i => { if (!items.some(x => nk(x.ds) === nk(i.deskripsi))) items.push({ ds: i.deskripsi, plu: i.plu || '', frc: frcOf(i.deskripsi) }); });
    Q('#ttL').innerHTML = items.map(i => '<div class="dr"><span>' + E(i.ds) + '</span><input class="in tt-q" type="number" min="0" step="1" placeholder="0" data-plu="' + E(i.plu) + '" data-ds="' + E(i.ds) + '" value="' + (have[nk(i.ds)] != null ? E(have[nk(i.ds)]) : '') + '"><span class="r pcs">-</span></div>').join('');
    total(); hint(); Q('#ovTT').classList.add('show');
  }
  async function save() {
    const t = T.edit, kode = KP.val, pen = Q('#ttN').value.trim(), cab = Q('#ttC').value, zona = Q('#ttZ').value, ket = Q('#ttT').value.trim();
    if (!kode) return msg('KODE wajib dipilih dari daftar', true);
    if (!T.kodes.some(x => x.kode === kode) && !(t && t.kode === kode)) return msg('KODE ' + kode + ' tidak ada di daftar kode titipan', true);
    if (!pen) return msg('TOKO belum terisi, pilih KODE dulu', true);
    if (!cab) return msg('CABANG wajib dipilih', true);
    if (!zona) return msg('ZONA wajib dipilih sesuai jadwal', true);
    const items = [];
    for (const r of document.querySelectorAll('#ttL .tt-q')) {
      const q = r.value.trim(); if (q === '') continue;
      const n = Number(q); if (!(n > 0)) return msg('Jumlah CTN harus lebih dari 0 (' + r.dataset.ds + ')', true);
      items.push({ plu: r.dataset.plu || null, deskripsi: r.dataset.ds, qty: n });
    }
    if (!items.length) return msg('Isi minimal satu jumlah CTN', true);
    const ok = Q('#ttOk'); ok.disabled = true;
    try {
      const s = sbc(), u = (gD().user && (gD().user.name || gD().user.nama)) || 'admin';
      const head = { kode: kode, penerima: pen, cabang: cab, zona: zona, ket: ket || null };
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

  /* ---------- Kelola Item (administrator): daftar item di form PB Titipan ---------- */
  const IT = { sel: [] };
  function ensureItemModal() {
    if (Q('#ovTI')) return;
    const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'ovTI';
    ov.innerHTML = '<div class="card" style="max-width:560px;width:min(94vw,560px)"><h3 style="margin:0;color:var(--br)">' + ic('gear') + 'Kelola Item PB Titipan</h3>'
      + '<div class="note" style="padding:2px 0 6px">Daftar item di form PB Titipan. Pilihan berasal dari sheet <b>ITEM</b> (sama dengan PB Manual). Menghapus item di sini hanya menyembunyikannya dari form (data lama tidak berubah).</div>'
      + '<div class="ir" style="font-size:11px;font-weight:800;color:var(--br)"><span>DESKRIPSI</span><span class="r">PLU</span><span class="r">FRC</span><span></span></div>'
      + '<div id="tiL" style="max-height:34vh;overflow:auto"></div>'
      + '<label>Tambah dari sheet ITEM</label><div style="display:flex;gap:6px"><select class="in" id="tiP" style="flex:1"></select><button class="b s" id="tiA">' + ic('plus') + 'Tambah</button></div>'
      + '<div class="bar" style="justify-content:flex-end"><button class="b s" id="tiX">Batal</button><button class="b p" id="tiOk">Simpan</button></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { if (e.target === ov) ov.classList.remove('show'); });
    Q('#tiX').onclick = () => ov.classList.remove('show');
    Q('#tiL').addEventListener('click', e => { const a = e.target.closest('[data-i]'); if (!a) return; IT.sel.splice(+a.dataset.i, 1); paintItems(); });
    Q('#tiA').onclick = () => { const v = Q('#tiP').value; if (!v) return msg('Pilih item dulu', true); IT.sel.push(v); paintItems(); };
    Q('#tiOk').onclick = async () => {
      if (!IT.sel.length) return msg('Daftar item tidak boleh kosong', true);
      const b = Q('#tiOk'); b.disabled = true;
      const r = await sbc().from('settings').upsert({ key: 'titipan_items', value: IT.sel });
      b.disabled = false;
      if (r.error) return msg(/row-level security/i.test(r.error.message) ? 'Hanya administrator yang boleh mengubah daftar item.' : r.error.message, true);
      T.sel = IT.sel.slice(); ov.classList.remove('show'); msg('Daftar item disimpan');
    };
  }
  function paintItems() {
    const all = T.all || [], info = {}; all.forEach(x => { info[nk(x.ds)] = x; });
    Q('#tiL').innerHTML = IT.sel.map((ds, i) => { const x = info[nk(ds)]; return '<div class="ir"><span>' + E(ds) + (x ? '' : ' <span class="wn">(tidak ada di sheet ITEM)</span>') + '</span><span class="r">' + (x ? E(x.plu) : '') + '</span><span class="r">' + (x && x.frc ? n0(x.frc) : '') + '</span><a class="del" data-i="' + i + '" title="Hapus dari daftar">' + icb('trash') + '</a></div>'; }).join('') || '<div class="note">Daftar kosong</div>';
    const have = new Set(IT.sel.map(nk));
    Q('#tiP').innerHTML = '<option value="">— pilih item dari sheet ITEM —</option>' + all.filter(x => !have.has(nk(x.ds))).map(x => '<option value="' + E(x.ds) + '">' + E(x.ds) + (x.plu ? ' · ' + E(x.plu) : '') + '</option>').join('');
  }
  async function openItems() {
    try { await loadItems(); } catch (e) { return msg('Master item gagal dimuat', true); }
    ensureItemModal(); IT.sel = formItems().map(i => i.ds); paintItems(); Q('#ovTI').classList.add('show');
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
