/* PB SAY BREAD - halaman "Pemenuhan Selisih" (hanya administrator), di bawah menu PB Titipan.
   Dipakai bila kiriman sebelumnya ada item yang kurang / lebih (+/-) dan harus dipenuhi di kiriman berikutnya:
   - jenis FISIK : barang fisik dikirim lagi, NPB tidak ditambah  -> ikut TONASE zona, KETR "n CTN FISIK SAJA (+/-)"
   - jenis NPB   : hanya proses terima barang (NPB) di program, tidak ada barang naik mobil -> TIDAK ikut tonase, KETR "n CTN NPB (+/-)"
   - jenis SAMPLE: ITEM SAMPLE (pengganti Free Sample). Sama seperti FISIK SAJA: barang ada di mobil (ikut tonase), tidak mengurangi stock DCF. KETR "n CTN ITEM SAMPLE"
   - Download Master: FISIK dan SAMPLE menambah PB toko + item yang sama; NPB tidak mengubah angka FIX PB, hanya KETR (otomatis). Bila belum ada barisnya, dibuat baris baru di bawah (pb-api.js).
   Input: form (1 toko, banyak item) atau upload CSV. Tabel & fungsi: migrasi-pemenuhan.sql (pb_pemenuhan, pemenuhan_tonase). */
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
  const pd = s => new Date(s + 'T00:00:00Z');
  const fdm = s => pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()];
  const fdl = s => DAYS[pd(s).getUTCDay()] + ', ' + String(pd(s).getUTCDate()).padStart(2, '0') + ' ' + MON[pd(s).getUTCMonth()] + ' ' + pd(s).getUTCFullYear();
  const monOf = iso => { const d = pd(iso); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const addD = (iso, n) => new Date(pd(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
  const todayJkt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const ketOf = (qty, jenis) => jenis === 'SAMPLE' ? n0(qty) + ' CTN ITEM SAMPLE' : n0(qty) + ' CTN ' + (jenis === 'NPB' ? 'NPB' : 'FISIK SAJA') + ' (+/-)';   // sama dengan KETR di sheet PB

  const P = { rows: [], mon: '', loading: false, noTbl: false, items: null, csv: null };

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
  const storeOf = kode => { const d = gD(), s = d && d.stores ? d.stores[String(kode || '').trim().toUpperCase()] : null; return s ? { kode: String(kode).trim().toUpperCase(), toko: String(s[0] || ''), cab: cabNorm(s[1]), zona: String(s[3] || '') } : null; };

  /* ---------- data ---------- */
  async function loadItems() {
    if (P.items) return P.items;
    let all = [];
    try { if (window.PBTITIPAN && window.PBTITIPAN.loadItems) all = await window.PBTITIPAN.loadItems(); } catch (e) { all = []; }
    if (!all || !all.length) { const d = gD(); all = ((d && d.descs) || []).map(ds => ({ ds: ds, plu: '', frc: 0 })); }
    P.items = all.map(x => ({ ds: String(x.ds || '').trim(), plu: String(x.plu || '').trim() })).filter(x => x.ds);
    return P.items;
  }
  async function load(spin) {
    const el = Q('#pmOut'); P.mon = targetMon(); P.loading = true;
    if (spin && el) el.innerHTML = '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat Kurang / Lebih Kirim…</div></div>';
    try {
      const q = await sbc().from('pb_pemenuhan').select('*').eq('minggu', P.mon).order('dibuat_at', { ascending: false });
      if (q.error) throw q.error;
      P.rows = q.data || []; P.noTbl = false;
      await loadItems().catch(() => {});
    } catch (e) {
      P.rows = []; P.noTbl = /pb_pemenuhan|relation|schema cache|does not exist/i.test((e && e.message) || '');
      if (!P.noTbl) msg((e && e.message) || 'Gagal memuat Kurang / Lebih Kirim', true);
    }
    P.loading = false; paint();
  }
  /* data tonase di halaman lain (Simulasi Outbound, PB per Zona) ikut diperbarui */
  function afterChange() {
    try { if (typeof SIMC !== 'undefined') { Object.keys(SIMC).forEach(k => delete SIMC[k]); } if (typeof ZNC !== 'undefined') { Object.keys(ZNC).forEach(k => delete ZNC[k]); } } catch (e) { /* abaikan */ }
    load(false);
  }

  /* ---------- tampilan ---------- */
  const badge = j => '<span style="display:inline-block;padding:1px 9px;border-radius:99px;font-weight:700;font-size:11.5px;' + (j === 'NPB' ? 'background:#e0e7ff;color:#3730a3' : j === 'SAMPLE' ? 'background:#d1fae5;color:#065f46' : 'background:#ffe9c7;color:#8a4b00') + '">' + (j === 'NPB' ? 'NPB' : j === 'SAMPLE' ? 'ITEM SAMPLE' : 'FISIK') + '</span>';
  function shell() {
    const v = Q('#vPemenuhan'); if (!v) return;
    v.innerHTML = '<div class="card">'
      + '<h3 style="margin:0;color:var(--br)">' + ic('checkc') + 'Kurang / Lebih Kirim</h3>'
      + '<div class="note" style="padding:2px 0 0">Untuk item yang <b>kurang / lebih (+/-)</b> di kiriman sebelumnya. <b>FISIK</b>: barang dikirim lagi, NPB tidak ditambah (ikut tonase zona). <b>NPB</b>: hanya proses terima barang di program, tidak ada barang di mobil (tidak ikut tonase). <b>ITEM SAMPLE</b>: barang sample (pengganti Free Sample), ada di mobil (ikut tonase) dan tidak mengurangi stock DCF, sama seperti FISIK. Di sheet <b>PB</b> Download Master: qty <b>FISIK</b> dan <b>ITEM SAMPLE</b> ditambahkan ke PB toko + item tersebut, qty <b>NPB</b> tidak mengubah angka PB (hanya KETR terisi otomatis).</div>'
      + '<div class="bar"><input class="in" id="pmQ" placeholder="Cari kode / toko / cabang / zona / item…" style="max-width:340px"><span id="pmCnt" class="cnt"></span><span style="flex:1"></span>'
      + '<button class="b s" id="pmUp">' + ic('up') + 'Upload CSV</button>'
      + '<button class="b p" id="pmAdd">' + ic('plus') + 'Tambah Pemenuhan</button></div></div>'
      + '<div id="pmSum"></div><div id="pmCsv"></div><div id="pmOut"></div>';
    Q('#pmQ').oninput = () => paint();
    Q('#pmAdd').onclick = () => openForm();
    Q('#pmUp').onclick = openCsv;
    Q('#pmOut').onclick = onTable;
  }
  function paint() {
    if (!Q('#pmOut')) return;
    if (P.noTbl) { Q('#pmSum').innerHTML = ''; Q('#pmCnt').textContent = ''; Q('#pmOut').innerHTML = '<div class="card empty" style="margin-top:12px;color:#b00020">Tabel Kurang / Lebih Kirim belum ada di database.<br><span class="note">Jalankan <b>migrasi-pemenuhan.sql</b> di Supabase &gt; SQL Editor, lalu buka halaman ini lagi.</span></div>'; return; }
    const q = Q('#pmQ').value.trim().toLowerCase();
    const hay = r => [r.kode, r.toko, r.cabang, r.zona, r.deskripsi, r.plu, r.catatan, r.jenis].join(' ').toLowerCase();
    const list = P.rows.filter(r => !q || hay(r).includes(q));
    const sm = j => P.rows.filter(r => r.jenis === j).reduce((a, r) => a + Number(r.qty || 0), 0);
    Q('#pmCnt').textContent = list.length + ' baris';
    Q('#pmSum').innerHTML = '<div class="sum" style="grid-template-columns:repeat(5,1fr);margin:10px 0 0"><div><small>Minggu kirim</small><b style="font-size:15px">' + E(fdm(P.mon) + ' – ' + fdm(addD(P.mon, 5))) + '</b></div><div><small>Jumlah baris</small><b>' + P.rows.length + '</b></div><div><small>FISIK (CTN, ikut tonase)</small><b>' + n0(sm('FISIK')) + '</b></div><div><small>NPB (CTN, tanpa tonase)</small><b>' + n0(sm('NPB')) + '</b></div><div><small>ITEM SAMPLE (CTN, ikut tonase)</small><b>' + n0(sm('SAMPLE')) + '</b></div></div>';
    if (!list.length) { Q('#pmOut').innerHTML = '<div class="card empty" style="margin-top:12px"><div class="e">' + icb('inbox') + '</div><div>' + (P.rows.length ? 'Tidak ada data yang cocok.' : 'Belum ada pemenuhan untuk minggu ini. Klik <b>Tambah Pemenuhan</b> atau <b>Upload CSV</b>.') + '</div></div>'; return; }
    const rows = list.map(r => {
      const jd = zoneJd(r.zona);
      return '<tr><td>' + E(r.kode) + '</td><td>' + E(r.toko || '') + '</td><td>' + E(r.cabang || '') + '</td><td class="c">' + E(r.zona || '-') + '</td><td>' + E(jd ? fdl(jd) : '-') + '</td>'
        + '<td>' + E(r.deskripsi) + '</td><td class="r"><b>' + n0(r.qty) + '</b></td><td class="c">' + badge(r.jenis) + '</td><td>' + E(ketOf(r.qty, r.jenis)) + '</td><td>' + E(r.catatan || '') + '</td>'
        + '<td class="ac"><button class="ib d" data-a="del" data-id="' + E(r.id) + '" title="Hapus">' + icb('trash') + '</button></td></tr>';
    }).join('');
    Q('#pmOut').innerHTML = '<div class="tw"><table class="mt" style="min-width:1100px"><thead><tr><th>KODE</th><th>TOKO</th><th>CAB</th><th>ZONA</th><th>JADWAL KIRIM</th><th>ITEM</th><th>QTY (CTN)</th><th>JENIS</th><th>KETR DI PB</th><th>CATATAN</th><th class="ac">AKSI</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      + '<div class="bar" style="justify-content:flex-end"><button class="b s" id="pmClr">' + ic('trash') + 'Kosongkan minggu ini</button></div>';
    const c = Q('#pmClr'); if (c) c.onclick = () => pbConfirm('Hapus SEMUA pemenuhan minggu ' + fdm(P.mon) + '?\nTidak bisa dikembalikan.', async () => {
      const r = await sbc().from('pb_pemenuhan').delete().eq('minggu', P.mon); if (r.error) return msg(r.error.message, true);
      msg('Pemenuhan minggu ini dihapus'); afterChange();
    }, 'Hapus');
  }
  function onTable(e) {
    const b = e.target.closest('[data-a="del"]'); if (!b) return;
    const r = P.rows.find(x => x.id === b.dataset.id); if (!r) return;
    pbConfirm('Hapus pemenuhan ' + r.deskripsi + ' ' + n0(r.qty) + ' CTN (' + r.jenis + ') untuk ' + (r.toko || r.kode) + '?', async () => {
      const x = await sbc().from('pb_pemenuhan').delete().eq('id', r.id); if (x.error) return msg(x.error.message, true);
      msg('Dihapus'); afterChange();
    }, 'Hapus');
  }

  /* ---------- form tambah ---------- */
  function ensureModal() {
    if (Q('#ovPM')) return;
    const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'ovPM';
    ov.innerHTML = '<div class="card frm" style="max-height:92vh;overflow:auto;width:min(94vw,700px)">'
      + '<h3 style="margin:0;color:var(--br)">Tambah Kurang / Lebih Kirim</h3>'
      + '<div style="display:flex;gap:8px;align-items:flex-end;margin-top:8px"><div style="flex:0 0 130px"><label style="display:block;margin:0 0 3px">KODE</label><input class="in" id="pmT" list="pmDl" autocomplete="off" placeholder="mis. FCLW" style="width:100%;box-sizing:border-box;text-transform:uppercase"><datalist id="pmDl"></datalist></div>'
      + '<div style="flex:1 1 auto;min-width:0"><label style="display:block;margin:0 0 3px">TOKO <span style="font-weight:400">(otomatis)</span></label><input class="in" id="pmTk" readonly tabindex="-1" placeholder="terisi setelah kode dipilih" style="width:100%;box-sizing:border-box;background:#f3f4f8"></div></div>'
      + '<div id="pmInfo" class="note" style="padding:3px 0 0;min-height:16px"></div>'
      + '<div id="pmL" style="margin-top:6px"></div>'
      + '<div class="bar"><button class="b s" id="pmAL">' + ic('plus') + 'Tambah item</button></div>'
      + '<label>CATATAN <span style="font-weight:400">(opsional, tidak masuk KETR)</span></label><input class="in" id="pmN" maxlength="200" placeholder="mis. kurang kiriman 16 Des / selisih NPB minggu lalu">'
      + '<div class="bar" style="justify-content:flex-end"><button class="b s" id="pmX">Batal</button><button class="b p" id="pmOk">Simpan</button></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { if (e.target === ov) ov.classList.remove('show'); });
    Q('#pmX').onclick = () => ov.classList.remove('show');
    Q('#pmAL').onclick = () => addLine();
    Q('#pmOk').onclick = save;
    Q('#pmT').addEventListener('input', info); Q('#pmT').addEventListener('change', info);
    Q('#pmL').addEventListener('click', e => { const x = e.target.closest('[data-rm]'); if (x) { x.closest('.pm-ln').remove(); if (!Q('#pmL .pm-ln')) addLine(); } });
    const d = gD(), st = (d && d.stores) || {};
    Q('#pmDl').innerHTML = Object.keys(st).sort().map(k => '<option value="' + E(k) + '" label="' + E(String(st[k][0] || '')) + '"></option>').join('');
  }
  const kodeIn = () => Q('#pmT').value.trim().toUpperCase();
  function info() {
    const s = storeOf(kodeIn()), h = Q('#pmInfo'); Q('#pmTk').value = s ? s.toko : '';
    if (!s) { h.style.color = Q('#pmT').value.trim() ? '#b00020' : ''; h.textContent = Q('#pmT').value.trim() ? 'Kode toko tidak ditemukan.' : 'Isi KODE: toko, cabang & zona terisi otomatis.'; return; }
    const jd = zoneJd(s.zona);
    h.style.color = s.zona && jd ? '' : '#b45309';
    h.textContent = s.cab + ' · zona ' + (s.zona || '-') + (jd ? ' · kirim ' + fdl(jd) : ' · belum terjadwal minggu depan (tonase FISIK belum bisa dihitung)');
  }
  function addLine(it) {
    const items = P.items || [], d = document.createElement('div'); d.className = 'pm-ln';
    d.style.cssText = 'display:flex;flex-wrap:nowrap;gap:6px;align-items:flex-end;border:1px solid #e3e6f3;border-radius:10px;padding:7px 9px 8px;margin-top:8px;background:#fafbff';
    const W = 'width:100%;box-sizing:border-box;font-size:12.5px;padding:5px 8px;', L = 'display:block;font-size:10.5px;margin:0 0 2px';
    d.innerHTML = '<div style="flex:1 1 0;min-width:0"><label style="' + L + '">ITEM</label><select class="in pm-i" style="' + W + '"><option value="">— pilih item —</option>' + items.map((x, i) => '<option value="' + i + '">' + E(x.ds) + '</option>').join('') + '</select></div>'
      + '<div style="flex:0 0 78px"><label style="' + L + '">QTY (CTN)</label><input class="in pm-q" type="number" min="1" step="1" placeholder="0" style="' + W + 'text-align:right"></div>'
      + '<div style="flex:0 0 122px"><label style="' + L + '">JENIS</label><select class="in pm-j" style="' + W + '"><option value="FISIK">FISIK SAJA</option><option value="NPB">NPB SAJA</option><option value="SAMPLE">ITEM SAMPLE</option></select></div>'
      + '<button type="button" class="ib d" data-rm="1" title="Hapus baris item" style="flex:0 0 auto;margin-bottom:1px">' + icb('x') + '</button>';
    const qi = d.querySelector('.pm-q');   // sama seperti kolom PB final di Input PB: panah naik / turun bawaan, hanya bilangan bulat
    qi.addEventListener('keydown', e => { if (['.', ',', 'e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); });
    qi.addEventListener('change', () => { const v = Math.round(Number(qi.value)); qi.value = v >= 1 ? String(Math.min(9999, v)) : ''; });
    Q('#pmL').appendChild(d);
  }
  async function openForm() {
    await loadItems().catch(() => {});
    ensureModal(); Q('#pmT').value = ''; Q('#pmTk').value = ''; Q('#pmN').value = ''; Q('#pmL').innerHTML = ''; addLine(); info();
    Q('#ovPM').classList.add('show');
  }
  async function save() {
    const s = storeOf(kodeIn()); if (!s) return msg('Isi KODE toko yang valid (pilih dari daftar)', true);
    const lines = [];
    for (const d of document.querySelectorAll('#pmL .pm-ln')) {
      const i = d.querySelector('.pm-i').value, q = d.querySelector('.pm-q').value.trim(), j = d.querySelector('.pm-j').value;
      if (i === '' && q === '') continue;
      if (i === '') return msg('Ada baris qty tanpa item', true);
      const n = Number(q); if (!Number.isInteger(n) || n < 1) return msg('Qty harus bilangan bulat CTN, minimal 1 (' + P.items[+i].ds + ')', true);
      lines.push({ it: P.items[+i], n: n, j: j });
    }
    if (!lines.length) return msg('Isi minimal 1 item', true);
    const nt = Q('#pmN').value.trim() || null;
    await insert(lines.map(l => ({ kode: s.kode, plu: l.it.plu, ds: l.it.ds, n: l.n, j: l.j, nt: nt })), () => Q('#ovPM').classList.remove('show'));
  }
  async function insert(list, done) {
    const d = gD(), by = (d && d.user && (d.user.nama || d.user.name || d.user.nik)) || null, mon = P.mon || targetMon();
    const rows = list.map(r => { const s = storeOf(r.kode); return { minggu: mon, kode: s.kode, toko: s.toko, cabang: s.cab, zona: s.zona || null, plu: r.plu || null, deskripsi: r.ds, qty: r.n, jenis: r.j, catatan: r.nt || null, dibuat_oleh: by }; });
    const r = await sbc().from('pb_pemenuhan').insert(rows);
    if (r.error) return msg(r.error.message, true);
    msg(rows.length + ' baris pemenuhan tersimpan'); if (done) done(); afterChange();
  }

  /* ---------- upload CSV (KODE, PLU, DESKRIPSI, QTY, JENIS, CATATAN) ---------- */
  function parseCsv(t) {
    t = String(t || '').replace(/^\uFEFF/, ''); const first = t.split(/\r?\n/)[0] || '', dl = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const out = []; let row = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === dl) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim() !== '')) out.push(row); row = []; }
      else f += c;
    }
    row.push(f); if (row.some(x => x.trim() !== '')) out.push(row);
    return out;
  }
  function openCsv() {
    const box = Q('#pmCsv');
    box.innerHTML = '<div class="card" style="margin-top:10px"><b style="color:var(--br)">' + ic('up') + 'Upload Pemenuhan lewat CSV</b>'
      + '<div class="note" style="padding:2px 0 8px">Kolom: <b>KODE, PLU, DESKRIPSI, QTY, JENIS, CATATAN</b>. JENIS diisi <b>FISIK</b>, <b>NPB</b>, atau <b>SAMPLE</b> (ITEM SAMPLE). PLU atau DESKRIPSI cukup salah satu. Upload <b>menambah</b> data minggu ini (tidak mengganti). <a id="pmTpl" style="color:var(--br2);cursor:pointer;text-decoration:underline">Unduh template CSV</a></div>'
      + '<div class="drop" id="pmDrop"><input type="file" id="pmFile" accept=".csv,text/csv,.txt"><div class="note" style="padding:6px 0 0">atau seret file CSV ke sini</div></div>'
      + '<div id="pmPrev" style="margin-top:8px"></div><div class="bar"><button class="b p" id="pmCok" disabled>Upload</button><button class="b s" id="pmCx">Tutup</button></div></div>';
    Q('#pmFile').onchange = e => readFile(e.target.files[0]);
    const dz = Q('#pmDrop');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('on'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('on'); }));
    dz.addEventListener('drop', e => readFile(e.dataTransfer.files[0]));
    Q('#pmCx').onclick = () => { P.csv = null; box.innerHTML = ''; };
    Q('#pmTpl').onclick = () => {
      const t = '\uFEFFKODE,PLU,DESKRIPSI,QTY,JENIS,CATATAN\r\nFCLW,20078877,Cream Cheese Topping Pie,1,FISIK,kurang 1 ctn kiriman 16 Des\r\nFCLW,20082421,Polo Coklat,1,NPB,lebih 1 ctn kiriman 16 Des\r\nFCLW,20141460,Salt Bread,10,SAMPLE,item sample\r\n';
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv;charset=utf-8' })); a.download = 'template_pemenuhan_selisih.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    };
    Q('#pmCok').onclick = async () => {
      if (!P.csv) return; const b = Q('#pmCok'); b.disabled = true; b.textContent = 'Mengunggah…';
      await insert(P.csv, () => { P.csv = null; Q('#pmCsv').innerHTML = ''; });
      if (Q('#pmCok')) { b.textContent = 'Upload'; b.disabled = !P.csv; }
    };
    loadItems().catch(() => {});
  }
  function readFile(f) {
    if (!f) return; const rd = new FileReader();
    rd.onload = () => csvPrev(String(rd.result || '')); rd.onerror = () => msg('Gagal membaca file', true); rd.readAsText(f, 'utf-8');
  }
  function csvPrev(txt) {
    const rows = parseCsv(txt), pv = Q('#pmPrev'); P.csv = null; Q('#pmCok').disabled = true;
    if (rows.length < 2) { pv.innerHTML = '<div class="note" style="color:#b00020">File kosong / tanpa data.</div>'; return; }
    const hd = rows[0].map(nk), ix = n => { for (const a of n) { const i = hd.indexOf(a); if (i > -1) return i; } return -1; };
    const C = { kode: ix(['KODE', 'KODETOKO']), plu: ix(['PLU']), ds: ix(['DESKRIPSI', 'DESC', 'ITEM']), qty: ix(['QTY', 'CTN', 'PBFINAL', 'FIXPB']), j: ix(['JENIS', 'TIPE']), nt: ix(['CATATAN', 'KETERANGAN', 'KET']) };
    const miss = []; if (C.kode < 0) miss.push('KODE'); if (C.qty < 0) miss.push('QTY'); if (C.j < 0) miss.push('JENIS'); if (C.plu < 0 && C.ds < 0) miss.push('PLU / DESKRIPSI');
    if (miss.length) { pv.innerHTML = '<div class="note" style="color:#b00020">Kolom tidak ditemukan di header: ' + E(miss.join(', ')) + '</div>'; return; }
    const items = P.items || [], good = [], bad = [];
    rows.slice(1).forEach((r, i) => {
      const g = k => (C[k] > -1 ? String(r[C[k]] == null ? '' : r[C[k]]).trim() : ''), n = i + 2, why = [];
      const kode = g('kode').toUpperCase(), s = storeOf(kode); if (!s) why.push('kode toko tidak dikenal');
      const qty = Number(g('qty').replace(',', '.')); if (!Number.isInteger(qty) || qty < 1) why.push('QTY harus bilangan bulat CTN (min. 1)');
      const jr = nk(g('j')), j = jr.startsWith('FISIK') ? 'FISIK' : jr.startsWith('NPB') ? 'NPB' : /SAMPLE/.test(jr) ? 'SAMPLE' : ''; if (!j) why.push('JENIS harus FISIK / NPB / SAMPLE');
      const plu = g('plu'), ds = g('ds'); const it = items.find(x => (plu && x.plu && x.plu === plu) || (ds && nk(x.ds) === nk(ds))); if (!it) why.push('item tidak ada di master');
      if (why.length) bad.push('baris ' + n + ': ' + why.join(', ')); else good.push({ kode: kode, plu: it.plu, ds: it.ds, n: qty, j: j, nt: g('nt') || null });
    });
    let h = '<div class="note"><b>' + good.length + '</b> baris siap diunggah' + (bad.length ? ', <b style="color:#b00020">' + bad.length + '</b> bermasalah (tidak diunggah)' : '') + '.</div>';
    if (bad.length) h += '<div class="note" style="color:#b00020">' + bad.slice(0, 8).map(E).join('<br>') + (bad.length > 8 ? '<br>…' : '') + '</div>';
    pv.innerHTML = h;
    if (good.length && !bad.length) { P.csv = good; Q('#pmCok').disabled = false; }
    else if (good.length) { P.csv = null; pv.innerHTML += '<div class="note">Perbaiki baris bermasalah lalu unggah ulang file.</div>'; }
  }

  window.PBPEMENUHAN = { load, ketOf };

  /* ---------- menu ---------- */
  function mount() {
    const anchor = Q('#nbTT') || Q('#nbM'); if (!anchor || Q('#nbPM')) return;
    const b = document.createElement('button'); b.className = 'nb'; b.id = 'nbPM'; b.style.display = 'none';
    b.innerHTML = '<span class="ni"><svg class="ic o" aria-hidden="true"><use href="#i-checkc"/></svg></span><span class="nt">Kurang / Lebih Kirim</span>';
    (anchor.id === 'nbM' ? (anchor.closest('.nd') || anchor) : anchor).after(b);
    const v = document.createElement('div'); v.id = 'vPemenuhan'; v.style.display = 'none'; Q('main .wrap').appendChild(v);
    VID.pemenuhan = '#vPemenuhan';
    const av = window.applyView; window.applyView = function (x) { av(x); b.classList.toggle('on', x === 'pemenuhan'); };
    b.onclick = e => { e.stopPropagation(); if (!adm()) return; window.showView('pemenuhan'); if (!Q('#pmOut')) shell(); load(true); };   // hanya administrator
    setInterval(() => {
      const d = gD(), ok = !!(d && d.user && adm());
      b.style.display = ok ? '' : 'none';
      if (!ok && v.style.display !== 'none') window.showView('lap');
    }, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
