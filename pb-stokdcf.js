/* PB SAY BREAD - menu "Stock DCF" (semua user login; edit hanya administrator) + tombol menu PO TAKAKI (isi halaman: pb-potakaki.js).  Semua satuan CTN.
   Sub halaman (kiri ke kanan): Data ED, Stock, PO Jalan.
   Tabel Supabase: stokdcf_item (kolom core, discontinue), stokdcf_ed, stokdcf_po; fungsi stokdcf_sales() (lihat migrasi-stok-dcf.sql).
   Kolom PB di Stock diambil dari fungsi get_outbound (PB per tanggal kirim). Semua user login boleh melihat; unggah/edit/kolom core hanya admin (dijaga RLS di database). */
(function () {
  'use strict';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const MONL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const MONI = { jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6, agu: 7, aug: 7, agt: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11 };
  const pd = s => new Date(s + 'T00:00:00Z');
  const iso = d => d.toISOString().slice(0, 10);
  const addD = (s, n) => iso(new Date(pd(s).getTime() + n * 864e5));
  const fd = s => s ? String(pd(s).getUTCDate()).padStart(2, '0') + ' ' + MON[pd(s).getUTCMonth()] + ' ' + pd(s).getUTCFullYear() : '';
  const fdl = s => s ? pd(s).getUTCDate() + ' ' + MONL[pd(s).getUTCMonth()] + ' ' + pd(s).getUTCFullYear() : '';
  const dm = s => pd(s).getUTCDate() + '-' + MON[pd(s).getUTCMonth()];
  const dmm = s => pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()];
  const lab = (a, b) => dmm(a) + '-' + dmm(b);
  const isoDow = s => pd(s).getUTCDay() || 7;
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 });
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Q = (s, r) => (r || document).querySelector(s);
  const sbc = () => window.PBAPI.sb;
  const gTok = () => (typeof TOKEN !== 'undefined' ? TOKEN : null), gD = () => (typeof D !== 'undefined' ? D : null);
  const msg = (m, err) => { if (window.toast) window.toast(m, err); else alert(m); };
  const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const callApi = (fn, args) => new Promise((ok, no) => window.PBAPI.call(fn, args, ok, no));
  const ic = n => '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const norm = s => String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ').trim();

  const X = { tab: 'stok', ready: false, items: [], ed: [], sales: {}, salesErr: null, poM: new Map(), pb: {}, pb2: {}, pbLabel: '-', pbLabel2: '-', pbTo: null, pbTo2: null, qpd: {}, qpdErr: null, pbState: 'load', pbErr: '', snap: null, file: null, imp: null, impOpen: false, run: 0,
    extra: 0, avgPb: {}, avgN: 0, avgErr: null };   // extra = jumlah minggu "Est. PB" tambahan (hanya administrator, tersimpan); avgPb = rata-rata PB per minggu per PLU
  const MAXX = 8, XKEY = 'stok_extra_pb', XLS = 'pb_stok_extra', DELKEY = 'stokdcf_item_hapus';   // DELKEY = PLU DC yang dihapus di Pengaturan Item (tidak ditambahkan lagi otomatis)

  // ---------------- gaya (mengikuti tema web: indigo + hijau, kartu putih) ----------------
  function css() {
    if (Q('#sdCss')) return;
    const s = document.createElement('style'); s.id = 'sdCss';
    s.textContent = `
#vPoTakaki .sd-head{display:flex;align-items:center;gap:10px;padding:8px 12px;margin-top:8px;border:1px solid var(--bd);border-radius:10px;background:linear-gradient(135deg,#f1f0ff,#e8f7ee)}\n#vPoTakaki .sd-ico{width:30px;height:30px;border-radius:8px;background:var(--br);color:#fff;display:grid;place-items:center;flex:none}\n#vPoTakaki .sd-ico svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2}\n#vPoTakaki .sd-t{font-weight:800;font-size:14px;color:var(--br)}#vPoTakaki .sd-s{font-size:11px;color:var(--mu)}\n#vStokDcf .sd-card{background:#fff;border:1px solid var(--bd);border-radius:10px;padding:8px 10px;margin-top:8px}
#vStokDcf .sd-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-top:8px;border:1px solid var(--bd);border-radius:10px;background:linear-gradient(135deg,#f1f0ff,#eef9f2);border-left:4px solid var(--br)}
#vStokDcf .sd-ico{width:30px;height:30px;border-radius:8px;background:var(--br);color:#fff;display:grid;place-items:center;flex:none}
#vStokDcf .sd-ico svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#vStokDcf .sd-t{font-weight:800;font-size:14px;letter-spacing:.03em;color:var(--br);line-height:1.2}
#vStokDcf .sd-s{font-size:11px;color:var(--mu)}
#vStokDcf .sd-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 10px;border-radius:99px;background:#fff;border:1px solid #cfe5d6;font-size:11px;font-weight:700;color:var(--br2)}
#vStokDcf .sd-badge svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:2}
#vStokDcf .sd-wrap{overflow-x:auto;overflow-y:hidden;margin-top:8px;border:1px solid var(--bd);border-radius:9px;background:#fff;display:inline-block;max-width:100%;vertical-align:top}
#vStokDcf table.sd-tb{border-collapse:separate;border-spacing:0;font-size:11.5px;line-height:1.25}
#vStokDcf .sd-tb th{background:var(--br);color:#fff;padding:3px 7px;font-size:10.5px;font-weight:700;white-space:nowrap;text-align:center;height:21px;border-right:1px solid rgba(255,255,255,.18);letter-spacing:.02em}
#vStokDcf .sd-tb th.sp,#vStokDcf .sd-tb th.sp[rowspan="2"],#vStokDcf .sd-tb td.sp{width:8px;min-width:0;max-width:8px;padding:0;background:#fff!important;border-right:0;border-bottom-color:transparent}
#vStokDcf .sd-tb tbody tr:nth-child(even) td.sp,#vStokDcf .sd-tb tbody tr.core td.sp,#vStokDcf .sd-tb tbody tr.disc td.sp{background:#fff!important}
#vStokDcf .sd-tb th.g{background:#2f9f61}
#vStokDcf .sd-tb th.x{background:#7c4dcc}
#vStokDcf .sd-tb td.xv{color:#6d28d9;font-style:italic}
#vStokDcf .sd-tb th[rowspan="2"]{white-space:normal;line-height:1.15;min-width:44px}
#vStokDcf .sd-tb td{padding:1px 7px;border-bottom:1px solid #e6eee9;white-space:nowrap;text-align:right;height:20px}
#vStokDcf .sd-tb td.l{text-align:left}#vStokDcf .sd-tb td.c{text-align:center}
#vStokDcf .sd-tb tbody tr:nth-child(even) td{background:#fafcfb}
#vStokDcf .sd-tb tbody tr.core td{background:#e3f5e8}
#vStokDcf .sd-tb tbody tr.disc td,#vStokDcf .sd-tb tbody tr.disc:nth-child(even) td{background:#ffeef0}
#vStokDcf .sd-tb tbody tr.y td{background:#fff8cc}
#vStokDcf .sd-tb tbody tr.r td{background:#fde4e6}
#vStokDcf .sd-tb td.z{background:#fde4e6!important;color:#9c0006;font-weight:700}
#vStokDcf .sd-tb td.rr{color:#9c0006;font-weight:700}
#vStokDcf .sd-tb tr.tot td{background:#d9f0e2;font-weight:800;color:var(--br);border-top:1px solid #b9dcc6}
#vStokDcf .sd-leg{display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:var(--mu);padding:6px 2px 0;align-items:center}
#vStokDcf .sd-sw{display:inline-block;width:12px;height:12px;border-radius:3px;border:1px solid rgba(0,0,0,.15);vertical-align:-2px;margin-right:4px}
#vStokDcf .sd-sw.d{background:#ffeef0;border-color:#f3b9bf}#vStokDcf .sd-sw.g{background:#e3f5e8}#vStokDcf .sd-sw.y{background:#fff8cc}#vStokDcf .sd-sw.r{background:#fde4e6}
#vStokDcf input.sd-c{width:58px;border:0;border-radius:4px;background:transparent;text-align:right;font:inherit;padding:1px 3px}
#vStokDcf input.sd-c:hover{background:rgba(55,48,163,.07)}#vStokDcf input.sd-c:focus{outline:2px solid #34b96f;background:#fff}
#vStokDcf input.sd-c::placeholder{color:#9aa8a0}
#vStokDcf input[type=checkbox].sd-ck{accent-color:#2f9f61;width:14px;height:14px;cursor:pointer;vertical-align:middle}
#vStokDcf .sd-row{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap}
#vStokDcf .sd-row .in{width:auto;padding:3px 7px}
#vStokDcf .sd-dt{cursor:pointer}
#vStokDcf .sd-dt:hover{background:#4b43c4}
#vStokDcf .sd-dt input.sd-dh{width:128px;font:inherit;font-size:11px;padding:1px 3px;border:0;border-radius:4px;background:#fff;color:#111}
#vStokDcf .sd-x{margin-left:5px;opacity:.55;font-size:12px;line-height:1}#vStokDcf .sd-x:hover{opacity:1;color:#ffd2d6}
#vStokDcf textarea.sd-ta{width:100%;min-height:80px;font:12px/1.35 ui-monospace,Consolas,monospace;border:1px solid var(--bd);border-radius:8px;padding:6px 8px;resize:vertical}
#vStokDcf .sd-ok{color:#15803d}#vStokDcf .sd-er{color:#b00020}
#vStokDcf .sd-split{display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap}
#vStokDcf .sd-split>div{min-width:0;max-width:100%}
#vStokDcf .sd-split table.sd-tb{width:auto;min-width:0}
#vStokDcf #sdRk .sd-wrap{overflow-x:auto;max-width:100%}
#vStokDcf #sdRk .sd-tb{font-size:11px}
#vStokDcf #sdRk .sd-tb th,#vStokDcf #sdRk .sd-tb td{padding-left:4px;padding-right:4px}
#vStokDcf #sdRk .sd-tb th{font-size:10px;letter-spacing:0}
#vStokDcf #sdRk .sd-tb td:nth-child(2){max-width:140px;overflow:hidden;text-overflow:ellipsis}
#vStokDcf #sdRk .sd-tb td:nth-child(n+3){min-width:38px}
@media (max-width:1320px){#vStokDcf #sdRk{order:-1}}   /* layar sempit: rekap tampil di atas tabel data, bukan tersembunyi di bawahnya */
#vStokDcf #sdRk .note{max-width:100%}
#vStokDcf .sd-tb th.rk-t{background:#1e1b6b;text-align:left;padding-left:9px}
#vStokDcf .dl{position:relative;display:inline-block;margin-left:2px}
#vStokDcf .dl .b{display:inline-flex;align-items:center;gap:5px}
#vStokDcf .dl .ic.ch{width:10px;height:10px;opacity:.85}
#vStokDcf .dl-menu{display:none;position:absolute;right:0;top:100%;margin-top:4px;z-index:50;min-width:120px;background:#fff;border:1px solid var(--bd);border-radius:10px;box-shadow:0 12px 30px rgba(15,23,42,.2);padding:4px}
#vStokDcf .dl-menu.on{display:block}
#vStokDcf .dl-menu a{display:block;padding:6px 12px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:700;color:var(--br);text-align:left;white-space:nowrap}
#vStokDcf .dl-menu a:hover{background:#e3f5e8}
`;
    document.head.appendChild(s);
  }

  // ---------------- data ----------------
  // Item baru (menu Unggah Data > ITEM) otomatis dibuat di stokdcf_item agar muncul di Stock DCF, PO Jalan dan PO TAKAKI.
  // Hanya administrator (RLS). PLU Cust diisi sama dengan PLU; ubah di database bila kode di Takaki berbeda.
  // "ROTI DURIAN" -> "Roti Durian" (hanya bila seluruhnya huruf kapital, supaya sama dengan item lain)
  const rapi = d => { d = String(d == null ? '' : d); return (d === d.toUpperCase() && d !== d.toLowerCase()) ? d.toLowerCase().replace(/(^|[\s(\-\/])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : d; };
  async function syncItemBaru() {
    if (!adm()) { X.items.forEach(i => { i.deskripsi = rapi(i.deskripsi); }); return; }
    try {
      const s = sbc(), [r, hp] = await Promise.all([s.from('item').select('plu,deskripsi,aktif'), s.from('potakaki_cfg').select('value').eq('key', DELKEY)]);
      if (r.error || !r.data) return;
      X.delSet = new Set((!hp.error && hp.data && hp.data[0] && Array.isArray(hp.data[0].value) ? hp.data[0].value : []).map(v => String(v).trim()));
      const ada = new Set(X.items.map(i => String(i.plu_dc).trim()).concat([...X.delSet]));
      let urut = X.items.reduce((m, i) => Math.max(m, Number(i.urut) || 0), 0);
      const baru = r.data.filter(o => o.aktif !== false && o.plu && !ada.has(String(o.plu).trim()) && !ada.has(String(Number(o.plu))))
        .map(o => ({ plu_dc: String(o.plu).trim(), plu_cust: String(o.plu).trim(), deskripsi: rapi(o.deskripsi), core: false, discontinue: false, urut: ++urut }));
      // rapikan item lama yang deskripsinya masih huruf kapital semua (mis. ROTI DURIAN yang sudah terlanjur masuk)
      for (const i of X.items) { const n = rapi(i.deskripsi); if (n !== i.deskripsi) { const u = await s.from('stokdcf_item').update({ deskripsi: n }).eq('plu_dc', i.plu_dc); if (!u.error) i.deskripsi = n; } }
      if (!baru.length) return;
      const ins = await s.from('stokdcf_item').insert(baru);
      if (ins.error) { console.warn('sync item baru gagal:', ins.error.message); X.syncErr = ins.error.message; return; }
      X.items = must(await s.from('stokdcf_item').select('*').order('urut'));
      X.syncBaru = baru.map(b => b.deskripsi);
    } catch (e) { console.warn('sync item baru:', e); }
  }
  async function loadAll() {
    const s = sbc();
    const [it, ed, po, sl, qp] = await Promise.all([
      s.from('stokdcf_item').select('*').order('urut'),
      s.from('stokdcf_ed').select('*').order('tgl_exp').limit(10000),
      s.from('stokdcf_po').select('tgl,plu_dc,qty').limit(20000),
      s.rpc('stokdcf_sales'), s.rpc('stokdcf_qpd')]);
    X.items = must(it); X.ed = must(ed);
    await syncItemBaru();   // item baru di menu Data > ITEM otomatis ikut masuk daftar Stock DCF (& PO TAKAKI)
    X.poM = new Map(); must(po).forEach(r => X.poM.set(r.tgl + '|' + r.plu_dc, Number(r.qty) || 0));
    X.sales = {}; X.salesErr = sl.error ? sl.error.message : null;
    if (!sl.error) (sl.data || []).forEach(r => { X.sales[String(r.plu).trim()] = Number(r.qty) || 0; });
    X.qpd = {}; X.qpdErr = qp.error ? qp.error.message : null;
    if (!qp.error) (qp.data || []).forEach(r => { X.qpd[String(r.plu).trim()] = { qpd: Number(r.qpd) || 0, frc: Number(r.frc) || 0 }; });
    X.snap = X.ed.length ? X.ed.reduce((m, b) => b.tgl_data > m ? b.tgl_data : m, '0000-00-00') : null;
    await loadExtra();
    X.ready = true;
  }
  // Est. PB tambahan: jumlah minggu tersimpan di potakaki_cfg (key stok_extra_pb, hanya admin) + cadangan localStorage;
  // Est. PB per minggu = rata-rata PB per minggu (arsip PB) dari fungsi potakaki_info()
  async function loadExtra() {
    X.extra = 0; X.avgPb = {}; X.avgN = 0; X.avgErr = null;
    if (!adm()) return;
    let n = null;
    try { const v = localStorage.getItem(XLS); if (v != null && v !== '') n = Number(v); } catch (e) { /* abaikan */ }
    try {
      const s = sbc(), [cf, inf] = await Promise.all([s.from('potakaki_cfg').select('value').eq('key', XKEY), s.rpc('potakaki_info')]);
      if (!cf.error && cf.data && cf.data.length) n = Number(cf.data[0].value);
      if (inf.error) X.avgErr = inf.error.message;
      else (inf.data || []).forEach(r => { X.avgPb[String(r.plu).trim()] = Number(r.avg_pb) || 0; X.avgN = Number(r.n_minggu) || X.avgN; });
    } catch (e) { X.avgErr = e.message; }
    X.extra = n >= 0 ? Math.min(MAXX, Math.floor(n)) : 0;
  }
  async function setExtra(n) {
    n = Math.max(0, Math.min(MAXX, n)); X.extra = n;
    try { localStorage.setItem(XLS, String(n)); } catch (e) { /* abaikan */ }
    paintStok();
    try { const r = await sbc().from('potakaki_cfg').upsert({ key: XKEY, value: n }, { onConflict: 'key' }); if (r.error) throw new Error(r.error.message); }
    catch (e) { msg('Jumlah minggu belum tersimpan di database (' + e.message + '); tersimpan di browser ini.', true); }
  }
  // PB = jumlah PB yang DIKIRIM. Minggu berjalan: sehari setelah tanggal stock s/d Sabtu (stock 9 Nov -> kirim 10-14 Nov).
  // Minggu depan: Senin s/d Sabtu berikutnya (16-21 Nov). Hari Minggu (15 Nov) tidak ada pengiriman.
  // loadPB dibungkus: simpan promise (agar halaman lain menunggu, bukan memanggil ulang) dan waktu muat (cache)
  function loadPB(run) { const p = loadPB0(run); X.pbP = p; return p; }
  async function loadPB0(run) {
    X.pbState = 'load'; X.pbErr = ''; X.pb = {}; X.pb2 = {};
    const from = X.snap ? addD(X.snap, 1) : null;
    if (!from) { X.pbLabel = X.pbLabel2 = '-'; X.pbTo = X.pbTo2 = null; X.pbState = 'ok'; return; }
    const dow = isoDow(from), to = addD(from, dow === 7 ? 6 : 6 - dow), from2 = addD(to, 2), to2 = addD(to, 7);
    X.pbTo = to; X.pbLabel = lab(from, to); X.pbTo2 = to2; X.pbLabel2 = lab(from2, to2);
    try {
      const tryGet = async w => { try { return await callApi('getOutbound', [gTok(), false, w]); } catch (e) { if (/timeout|canceling/i.test(String(e && e.message || e))) { await new Promise(r => setTimeout(r, 1500)); return callApi('getOutbound', [gTok(), false, w]); } throw e; } };   // 1x ulang bila timeout
      const get = w => tryGet(w).catch(() => null);
      const res = await Promise.all([get('cur'), get('next')]);
      if (run !== X.run) return;
      if (!res[0] && !res[1]) throw new Error('data PB (outbound) tidak bisa dimuat');
      const seen = new Set();
      // PLU di data PB bisa kosong / beda: hubungkan ke item di Pengaturan Item lewat PLU DC, lalu lewat nama item
      const byPlu = new Set((X.items || []).map(i => String(i.plu_dc).trim())), byDs = new Map((X.items || []).map(i => [norm(i.deskripsi), String(i.plu_dc).trim()]));
      const keyOf = i => { const p = String(i.plu == null ? '' : i.plu).trim(); return byPlu.has(p) ? p : (byDs.get(norm(i.ds)) || p); };
      res.forEach(R => {
        if (!R || !R.dates || !R.dates.length) return;
        const ks = [];   // [indeks kolom, minggu 1/2]
        R.dates.forEach((d, k) => { if (seen.has(d)) return; const wk = d >= from && d <= to ? 1 : (d >= from2 && d <= to2 ? 2 : 0); if (wk) { seen.add(d); ks.push([k, wk]); } });
        (R.items || []).forEach(i => {
          const p = keyOf(i);
          ks.forEach(([k, wk]) => { const v = Number(i.pb && i.pb[k]) || 0; if (!v) return; const o = wk === 1 ? X.pb : X.pb2; o[p] = (o[p] || 0) + v; });
        });
      });
      X.pbState = 'ok'; X.pbAt = Date.now();
    } catch (e) { if (run !== X.run) return; X.pbState = 'err'; X.pbErr = e.message; }
  }
  // PLU Cust (kode Takaki di Data ED) boleh lebih dari satu per item, dipisah koma (mis. "SIN-050549, SIN-050550")
  const pcsOf = i => String(i && i.plu_cust != null ? i.plu_cust : '').split(/[,;]/).map(x => x.trim()).filter(Boolean);
  const stokOf = pc => { const set = new Set(Array.isArray(pc) ? pc : [pc]); return X.ed.reduce((t, b) => set.has(String(b.plu_cust).trim()) ? t + Number(b.stok || 0) : t, 0); };
  // urutan item (dipakai Stock dan PO Jalan): core dulu, lalu sales tertinggi
  const ordered = () => X.items.filter(i => i.aktif).sort((a, b) =>
    (Number(!!b.core) - Number(!!a.core)) || ((X.sales[String(b.plu_dc).trim()] || 0) - (X.sales[String(a.plu_dc).trim()] || 0)) || (a.urut - b.urut));

  // ---------------- kerangka ----------------
  const root = () => Q('#vStokDcf');
  const head = (icon, title, sub, badge) => '<div class="sd-head"><span class="sd-ico">' + ic(icon) + '</span><div><div class="sd-t">' + title + '</div><div class="sd-s">' + sub + '</div></div><span style="flex:1"></span>' + (badge || '') + '</div>';
  const badge = (t, icon) => '<span class="sd-badge">' + (icon ? ic(icon) : '') + t + '</span>';

  function shell() {
    css();
    const tabs = [['ed', 'Data Exp Date'], ['stok', 'Stock'], ['po', 'PO Jalan'], ['riw', 'Riwayat PO']];   // Pengaturan Item pindah ke halaman Setting (pb-setting.js)
    if (X.tab === 'set' && (!adm() || !window.__stgItem)) X.tab = 'stok';
    root().innerHTML = '<div class="card" style="padding:8px 12px"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3 style="margin:0;color:var(--br);font-size:15px">Stock DCF</h3><span id="sdSub" class="note" style="padding:0"></span><span style="flex:1"></span>'
      + '<span id="sdSeg" style="display:inline-flex;gap:4px">' + tabs.map(t => '<button class="b ' + (X.tab === t[0] ? 'p' : 's') + '" data-t="' + t[0] + '">' + t[1] + '</button>').join('') + '</span>'
      + '<button class="b s" id="sdRl">Muat ulang</button></div></div><div id="sdBody"></div>';
    Q('#sdSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; X.tab = b.dataset.t; shell(); paint(); };
    Q('#sdRl').onclick = () => start();
  }
  function paint() {
    if (!X.ready) return;
    const b = Q('#sdBody'); if (!b) return; b.onchange = b.onclick = b.onpaste = null;
    Q('#sdSub').textContent = X.snap ? 'Data ED per ' + fdl(X.snap) + ' · satuan CTN' : 'Belum ada data ED — unggah di sub halaman Data ED';
    ({ ed: paintED, po: paintPO, riw: paintRiw, set: paintSet }[X.tab] || paintStok)();
  }

  // ---------------- Download gabungan: satu tombol "Download" berisi pilihan Excel dan JPG ----------------
  const dlBtn = id => '<span class="dl" id="' + id + '" style="display:inline-block"><button type="button" class="b p" title="Unduh halaman ini sebagai Excel atau JPG">' + ic('down') + ' Download<svg class="ic ch" aria-hidden="true"><use href="#i-chev"/></svg></button>'
    + '<div class="dl-menu"><a data-f="xlsx">Excel</a><a data-f="jpg">JPG</a></div></span>';
  function bindDl(id, fn) {
    const d = Q('#' + id); if (!d) return;
    const b = Q('button', d), mn = Q('.dl-menu', d);
    b.onclick = e => { e.stopPropagation(); if (b.disabled) return; const o = mn.classList.contains('on'); document.querySelectorAll('.dl-menu.on').forEach(m => m.classList.remove('on')); if (!o) mn.classList.add('on'); };
    mn.onclick = async e => {
      const a = e.target.closest('a'); if (!a) return; e.stopPropagation(); mn.classList.remove('on'); b.disabled = true;
      try { await fn(a.dataset.f); } catch (er) { msg('Gagal membuat ' + (a.dataset.f === 'jpg' ? 'JPG' : 'Excel') + ': ' + er.message, true); }
      b.disabled = false;
    };
  }
  function saveF(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  // Excel: sheets = [{name, title, sub, head:[..], rows:[{v:[..], bg:'E3F5E8', red:[kolom]}], foot:{v:[..], bg}, dash}]
  async function xlsxSave(sheets, fname) {
    const EJ = await loadEJ(), wb = new EJ.Workbook(), thin = { style: 'thin', color: { argb: 'FFCDD3E6' } }, bd = { top: thin, left: thin, bottom: thin, right: thin };
    const fill = h => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + h } });
    sheets.forEach(S => {
      const ws = wb.addWorksheet(String(S.name).slice(0, 31)); let r = 1;
      if (S.title) { const x = ws.getCell(r++, 1); x.value = S.title; x.font = { bold: true, size: 14, color: { argb: 'FF3730A3' } }; }
      if (S.sub) { const x = ws.getCell(r++, 1); x.value = S.sub; x.font = { size: 10, color: { argb: 'FF475569' } }; }
      if (S.title || S.sub) r++;
      const hr = r, wd = S.head.map(t => String(t).length);
      S.head.forEach((t, c) => { const x = ws.getCell(r, c + 1); x.value = t; x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = fill('3730A3'); x.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; x.border = bd; }); r++;
      const put = (o, bold) => {
        o.v.forEach((v, c) => {
          const x = ws.getCell(r, c + 1); x.value = v === '' ? null : v; x.border = bd; if (o.bg) x.fill = fill(o.bg);
          const isRed = o.red && o.red.indexOf(c) >= 0; x.font = { bold: !!bold || isRed, color: isRed ? { argb: 'FF9C0006' } : undefined };
          if (isRed) x.fill = fill('FDE4E6');
          if (typeof v === 'number') { x.numFmt = Number.isInteger(v) ? (S.dash ? '#,##0;-#,##0;"-"' : '#,##0') : '#,##0.0'; x.alignment = { horizontal: 'right' }; wd[c] = Math.max(wd[c] || 0, n0(v).length + 1); }
          else if (v instanceof Date) { x.numFmt = 'dd mmm yyyy'; x.alignment = { horizontal: 'center' }; wd[c] = Math.max(wd[c] || 0, 11); }
          else if (v != null) wd[c] = Math.max(wd[c] || 0, String(v).length);
        }); r++;
      };
      S.rows.forEach(o => put(o)); if (S.foot) put(S.foot, true);
      wd.forEach((w, c) => { ws.getColumn(c + 1).width = Math.min(42, Math.max(8, w + 2)); });
      ws.views = [{ state: 'frozen', ySplit: hr }];
    });
    saveF(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fname);
  }
  // JPG: tabel dibuat ulang dengan gaya inline lalu digambar ke canvas
  const IFF = 'font-family:Calibri,Arial,sans-serif;', IB = 'border:1px solid #cdd3e6;', IP = 'padding:3px 8px;', IAL = { l: 'text-align:left;', c: 'text-align:center;', r: 'text-align:right;' };
  const ith = (t, bg, ex) => '<th style="' + IFF + IB + IP + 'background-color:' + (bg || '#3730a3') + ';color:#ffffff;font-size:12px;font-weight:bold;white-space:nowrap;text-align:center" ' + (ex || '') + '>' + t + '</th>';
  const itd = (t, bg, st, ex) => '<td style="' + IFF + IB + IP + 'background-color:' + bg + ';font-size:12px;white-space:nowrap;' + (st || '') + '" ' + (ex || '') + '>' + t + '</td>';
  // heads = baris judul (tiap sel: teks atau {t, cs, bg}); al = perataan per kolom (l/c/r); rows = [{c:[..], bg, st:{kolom:'css'}}]; foot = {c:[..], cs, bg}
  function itbl(heads, al, rows, foot) {
    let h = '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse"><thead>' + heads.map(hr => '<tr>' + hr.map(x => { x = typeof x === 'object' ? x : { t: x }; return ith(E(x.t), x.bg, x.cs ? 'colspan="' + x.cs + '"' : ''); }).join('') + '</tr>').join('') + '</thead><tbody>';
    rows.forEach((r, n) => { const bg = r.bg || (n % 2 ? '#fafcfb' : '#ffffff'); h += '<tr>' + r.c.map((v, k) => itd(E(v), bg, IAL[al[k]] + ((r.st && r.st[k]) || ''))).join('') + '</tr>'; });
    if (foot) { const cs = foot.cs || 1, bg = foot.bg || '#d9f0e2'; h += '<tr>' + foot.c.map((v, k) => itd(E(v), bg, (k ? IAL[al[k + cs - 1]] : 'text-align:left;') + 'font-weight:bold;', k === 0 && cs > 1 ? 'colspan="' + cs + '"' : '')).join('') + '</tr>'; }
    return h + '</tbody></table>';
  }
  const iwrap = (title, sub, inner, note) => '<div style="' + IFF + 'display:inline-block;background-color:#ffffff;padding:8px"><div style="font-weight:bold;font-size:17px;color:#3730a3">' + title + '</div>'
    + '<div style="font-size:12px;color:#475569;padding-bottom:4px">' + sub + '</div>' + inner + (note ? '<div style="font-size:10px;color:#64748b;padding-top:3px">' + note + '</div>' : '') + '</div>';
  async function htmlToJpg(h, fname) {
    // diukur di shadow DOM tanpa CSS halaman (halaman punya aturan global table{min-width:820px}) supaya ukurannya sama dengan hasil gambar
    const hold = document.createElement('div'); hold.style.cssText = 'all:initial;position:fixed;left:-99999px;top:0';
    const sh = hold.attachShadow({ mode: 'open' }); sh.innerHTML = h; document.body.appendChild(hold);
    const el = sh.firstElementChild, w = Math.ceil(el.offsetWidth) + 2, ht = Math.ceil(el.offsetHeight) + 2; hold.remove();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + ht + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">' + h.replace(/&nbsp;/g, '&#160;') + '</div></foreignObject></svg>';
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('gagal merender gambar')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    // cari batas isi (bukan putih) pada ukuran 1x, lalu potong supaya tidak ada ruang kosong
    const c1 = document.createElement('canvas'); c1.width = w; c1.height = ht; const g1 = c1.getContext('2d', { willReadFrequently: true });
    g1.fillStyle = '#fff'; g1.fillRect(0, 0, w, ht); g1.drawImage(img, 0, 0);
    const d = g1.getImageData(0, 0, w, ht).data; let x0 = w, y0 = ht, x1 = 0, y1 = 0;
    for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    const PAD = 10; if (x1 < x0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = ht - 1; }
    x0 = Math.max(0, x0 - PAD); y0 = Math.max(0, y0 - PAD); x1 = Math.min(w, x1 + PAD); y1 = Math.min(ht, y1 + PAD);
    const cw = x1 - x0, ch = y1 - y0, sc = Math.max(1, Math.min(3, Math.floor(14000 / Math.max(cw, ch)))), c = document.createElement('canvas'); c.width = cw * sc; c.height = ch * sc;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(sc, sc); g.drawImage(img, -x0, -y0);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .93)); if (!blob) throw new Error('gagal membuat JPG');
    saveF(blob, fname);
  }

  // ===== Rekap Exp Date per item per bulan exp (di sebelah kanan tabel Data Exp Date) =====
  // Baris = item AKTIF (urutan sama dengan halaman Stock), QTY STK = total stok item, kolom EXP = stok yang exp di bulan tsb.
  function calcRekap() {
    const act = ordered(), byPc = new Map(act.flatMap(i => pcsOf(i).map(pc => [pc, i]))), acc = new Map(act.map(i => [i, { qty: 0, m: {} }])), ms = new Set();
    let other = 0;
    X.ed.forEach(b => {
      const s = Number(b.stok) || 0, i = byPc.get(String(b.plu_cust).trim());
      if (!i) { other += s; return; }
      const o = acc.get(i); o.qty += s;
      if (b.tgl_exp) { const k = String(b.tgl_exp).slice(0, 7); o.m[k] = (o.m[k] || 0) + s; ms.add(k); }
    });
    const months = [];
    if (ms.size) {
      const a = [...ms].sort(), e = a[a.length - 1].split('-').map(Number); let [y, m] = a[0].split('-').map(Number);
      while ((y < e[0] || (y === e[0] && m <= e[1])) && months.length < 24) { months.push(y + '-' + String(m).padStart(2, '0')); if (++m > 12) { m = 1; y++; } }
    }
    // bulan tanpa stok sama sekali (semua item AKTIF) tidak ditampilkan
    const mm = months.filter(k => act.some(i => acc.get(i).m[k])); months.length = 0; mm.forEach(k => months.push(k));
    const rows = act.map(i => { const o = acc.get(i); return { i, qty: o.qty, v: months.map(k => o.m[k] || 0) }; });
    const tot = { qty: rows.reduce((t, r) => t + r.qty, 0), v: months.map((k, n) => rows.reduce((t, r) => t + r.v[n], 0)) };
    const sm = X.snap ? X.snap.slice(0, 7) : null, multi = new Set(months.map(k => k.slice(5))).size < months.length;   // tahun hanya ditulis bila ada nama bulan kembar (mis. Des 26 dan Des 27)
    return { months, rows, tot, other, past: months.map(k => !!sm && k < sm), labs: months.map(k => 'EXP ' + MON[Number(k.slice(5)) - 1].toUpperCase() + (multi ? ' ' + k.slice(2, 4) : '')) };
  }
  function rekapHtml(R) {
    if (!R.rows.length) return '';
    const dash = v => v ? n0(v) : '-', n = R.months.length;
    return '<div class="sd-wrap"><table class="sd-tb"><thead><tr><th colspan="3" class="rk-t">STOK DCF ' + E(X.snap ? fd(X.snap) : '-') + '</th>' + (n ? '<th colspan="' + n + '" class="g">REKAP EXP DATE</th>' : '') + '</tr>'
      + '<tr><th>PLU DC</th><th>DESKRIPSI</th><th>QTY STK</th>' + R.labs.map(t => '<th class="g">' + E(t) + '</th>').join('') + '</tr></thead><tbody>'
      + R.rows.map(r => '<tr class="' + (r.i.core ? 'core' : (r.i.discontinue ? 'disc' : '')) + '"><td class="l">' + E(r.i.plu_dc) + '</td><td class="l">' + E(r.i.deskripsi) + '</td><td>' + n0(r.qty) + '</td>'
        + r.v.map((v, k) => '<td class="' + (R.past[k] && v ? 'z' : '') + '">' + dash(v) + '</td>').join('') + '</tr>').join('')
      + '<tr class="tot"><td class="l" colspan="2">Grand Total</td><td>' + n0(R.tot.qty) + '</td>' + R.tot.v.map(v => '<td>' + dash(v) + '</td>').join('') + '</tr></tbody></table></div>'
      + '<div class="note" style="padding:4px 2px 0">Rekap semua item AKTIF per bulan exp (tidak ikut filter di kiri).' + (R.past.some(Boolean) ? ' Merah = bulan exp sudah lewat.' : '') + (R.other ? ' Stok item tidak AKTIF (' + n0(R.other) + ' ctn) tidak ikut.' : '') + '</div>';
  }
  // ---- unduh halaman Data Exp Date: Excel (sheet Data + Rekap) / JPG (tabel data + rekap berdampingan) ----
  function edFiltered() {
    const F = X.edF || {};
    return (X.edAll || []).filter(r => (!F.d || String(r.b.deskripsi || '').trim() === F.d) && (!F.i || r.b.tgl_inbound === F.i) && (!F.e || r.b.tgl_exp === F.e));
  }
  async function dlED(f) {
    const A = adm(), rows = edFiltered(), R = calcRekap(), tag = X.snap || '';
    if (f === 'xlsx') {
      const sub = 'Per ' + (X.snap ? fdl(X.snap) : '-') + ' · satuan CTN';
      await xlsxSave([
        { name: 'Data Exp Date', title: 'DATA EXP DATE', sub, head: ['PLU_CUST', 'DESKRIPSI', 'STOK', 'INBOUND', 'EXP DATE', 'MASA SIMPAN (Hari)', 'SISA HARI SIMPAN (Hari)'].concat(A ? ['AKTIF'] : []),
          rows: rows.map(r => ({ v: [r.pc, r.b.deskripsi || '', Number(r.b.stok) || 0, r.b.tgl_inbound ? pd(r.b.tgl_inbound) : '', r.b.tgl_exp ? pd(r.b.tgl_exp) : '', r.ms == null ? '' : r.ms, r.sh == null ? '' : r.sh].concat(A ? [r.aktif ? 'AKTIF' : ''] : []),
            bg: r.sh != null && r.sh < 30 ? 'FDE4E6' : (r.sh != null && r.sh < 40 ? 'FFF8CC' : null), red: r.sh != null && r.sh < 30 ? [6] : [] })),
          foot: { v: ['Total', '', rows.reduce((t, r) => t + (Number(r.b.stok) || 0), 0), '', '', '', ''].concat(A ? [''] : []) } },
        { name: 'Rekap Exp', title: 'REKAP STOK DCF PER BULAN EXP', sub: 'STOK DCF ' + (X.snap ? fdl(X.snap) : '-') + ' · satuan CTN', dash: true, head: ['PLU DC', 'DESKRIPSI', 'QTY STK'].concat(R.labs),
          rows: R.rows.map(r => ({ v: [r.i.plu_dc, r.i.deskripsi, r.qty].concat(r.v), bg: r.i.core ? 'E3F5E8' : (r.i.discontinue ? 'FFEEF0' : null), red: r.v.map((v, k) => R.past[k] && v ? 3 + k : -1).filter(k => k >= 0) })),
          foot: { v: ['Grand Total', '', R.tot.qty].concat(R.tot.v), bg: 'D9F0E2' } }
      ], 'Data Exp Date ' + tag + '.xlsx');
      return;
    }
    const nm = n0(rows.length), dash = v => v ? n0(v) : '-';
    const dat = itbl([['PLU_CUST', 'DESKRIPSI', 'STOK', 'INBOUND', 'EXP DATE', 'MASA SIMPAN', 'SISA HARI SIMPAN'].concat(A ? ['AKTIF'] : [])], ['l', 'l', 'r', 'c', 'c', 'r', 'r', 'c'],
      rows.map((r, n) => { const red = r.sh != null && r.sh < 30; return { c: [r.pc, r.b.deskripsi || '', n0(r.b.stok), fd(r.b.tgl_inbound), fd(r.b.tgl_exp), r.ms == null ? '' : r.ms + ' Hari', r.sh == null ? '' : r.sh + ' Hari'].concat(A ? [r.aktif ? 'AKTIF' : ''] : []),
        bg: red ? '#fde4e6' : (r.sh != null && r.sh < 40 ? '#fff8cc' : (n % 2 ? '#fafcfb' : '#ffffff')), st: red ? { 6: 'color:#9c0006;font-weight:bold;' } : null }; }));
    const rk = itbl([[{ t: 'STOK DCF ' + (X.snap ? fd(X.snap) : '-'), cs: 3, bg: '#1e1b6b' }].concat(R.months.length ? [{ t: 'REKAP EXP DATE', cs: R.months.length, bg: '#2f9f61' }] : []), ['PLU DC', 'DESKRIPSI', 'QTY STK'].concat(R.labs.map(t => ({ t, bg: '#2f9f61' })))],
      ['l', 'l', 'r'].concat(R.months.map(() => 'r')),
      R.rows.map((r, n) => ({ c: [r.i.plu_dc, r.i.deskripsi, n0(r.qty)].concat(r.v.map(dash)), bg: r.i.core ? '#e3f5e8' : (r.i.discontinue ? '#ffeef0' : (n % 2 ? '#fafcfb' : '#ffffff')),
        st: r.v.reduce((o, v, k) => { if (R.past[k] && v) o[3 + k] = 'background-color:#fde4e6;color:#9c0006;font-weight:bold;'; return o; }, {}) })),
      { c: ['Grand Total', n0(R.tot.qty)].concat(R.tot.v.map(dash)), cs: 2 });
    const inner = '<table cellspacing="0" cellpadding="0"><tr><td valign="top">' + dat + '</td><td style="width:16px"></td><td valign="top">' + rk + '</td></tr></table>';
    await htmlToJpg(iwrap('DATA EXP DATE STOK DCF JATIM', 'Per ' + E(X.snap ? fdl(X.snap) : '-') + ' · ' + nm + ' baris · satuan CTN', inner, ''), 'Data Exp Date ' + tag + '.jpg');
  }
  // ---- unduh halaman Stock (Excel = semua kolom tabel; JPG = kolom NO s/d DSI) ----
  async function dlStokXlsx() {
    const C = calcStok(), { to, to2, pcols, p2cols, rows, wks } = C;
    const e1 = to ? dmm(to) : '-', e2 = to ? dmm(addD(to, 1)) : '-', e3 = to2 ? dmm(addD(to2, 1)) : '-';
    const po2lab = to ? (p2cols.length ? lab(p2cols[0], p2cols[p2cols.length - 1]) : lab(addD(C.cut1, 1), C.cut2)) : '-';
    const head = ['NO', 'PLU', 'DESKRIPSI', 'STOCK', 'QPD (Ctn)', 'DSI', 'PB ' + X.pbLabel, 'Est. STOCK ' + e1].concat(pcols.map(d => 'PO ' + dm(d)), ['Est. STOCK ' + e2, 'PB ' + X.pbLabel2, 'PO ' + po2lab, 'Est. STOCK ' + e3]);
    wks.forEach(w => { head.push('Est. PB ' + lab(w.from, w.to), 'Est. STOCK ' + dmm(w.estDate)); });
    const rd = x => Math.round(x * 100) / 100;
    const xr = rows.map((r, n) => {
      const v = [n + 1, r.i.plu_dc, r.i.deskripsi, r.qty, rd(r.qc), r.dsi == null ? '' : Math.round(r.dsi), r.pb, r.sisa].concat(r.pov, [r.est2, r.pb2, r.po2, r.est3]); const red = [];
      if (r.sisa === 0) red.push(7); if (r.sisa2 === 0 && r.po2 === 0) red.push(8 + pcols.length + 3);
      r.ex.forEach((x, k) => { v.push(x.pb, x.est); if (x.est === 0) red.push(8 + pcols.length + 4 + 2 * k + 1); });
      return { v, red, bg: r.i.core ? 'E3F5E8' : (r.i.discontinue ? 'FFEEF0' : null) };
    });
    const T = rows.reduce((t, r) => { t.qty += r.qty; t.qc += r.qc; t.pb += r.pb; t.sisa += r.sisa; t.est2 += r.est2; t.pb2 += r.pb2; t.po2 += r.po2; t.est3 += r.est3; r.pov.forEach((v, k) => { t.pov[k] += v; }); r.ex.forEach((x, k) => { t.ex[k].pb += x.pb; t.ex[k].est += x.est; }); return t; },
      { qty: 0, qc: 0, pb: 0, sisa: 0, est2: 0, pb2: 0, po2: 0, est3: 0, pov: pcols.map(() => 0), ex: wks.map(() => ({ pb: 0, est: 0 })) });
    const fv = ['Grand Total', '', '', T.qty, rd(T.qc), T.qc > 0 ? Math.round(T.qty / T.qc) : '', T.pb, T.sisa].concat(T.pov, [T.est2, T.pb2, T.po2, T.est3]); T.ex.forEach(x => fv.push(x.pb, x.est));
    await xlsxSave([{ name: 'Stock DCF', title: 'MONITORING STOK DCF JATIM', sub: 'Stok DCF ' + (X.snap ? fdl(X.snap) : '-') + ' · PB kirim ' + X.pbLabel + ' · satuan CTN', dash: true, head, rows: xr, foot: { v: fv, bg: 'D9F0E2' } }], 'Stock DCF ' + (X.snap || '') + '.xlsx');
  }
  // ---- unduh halaman PO Jalan ----
  async function dlPO(f) {
    const cols = poCols(), act = ordered(), tag = X.snap || '', rt = i => cols.reduce((a, d) => a + poQ(d, i.plu_dc), 0);
    const ct = cols.map(d => act.reduce((a, i) => a + poQ(d, i.plu_dc), 0)), gt = ct.reduce((a, v) => a + v, 0), dash = v => v ? n0(v) : '-';
    if (f === 'xlsx') {
      await xlsxSave([{ name: 'PO Jalan', title: 'PO TAKAKI JATIM', sub: 'PO Jalan per tanggal · satuan CTN', dash: true, head: ['PLU', 'DESKRIPSI'].concat(cols.map(dm), ['TOTAL']),
        rows: act.map(i => ({ v: [i.plu_dc, i.deskripsi].concat(cols.map(d => poQ(d, i.plu_dc)), [rt(i)]), bg: i.core ? 'E3F5E8' : (i.discontinue ? 'FFEEF0' : null) })),
        foot: { v: ['Grand Total', ''].concat(ct, [gt]), bg: 'D9F0E2' } }], 'PO Jalan ' + (cols[0] || '') + '.xlsx');
      return;
    }
    const tb = itbl([[{ t: 'PLU' }, { t: 'DESKRIPSI' }].concat(cols.map(d => ({ t: dm(d) })), [{ t: 'TOTAL', bg: '#2f9f61' }])], ['l', 'l'].concat(cols.map(() => 'r'), ['r']),
      act.map((i, n) => ({ c: [i.plu_dc, i.deskripsi].concat(cols.map(d => dash(poQ(d, i.plu_dc))), [dash(rt(i))]), bg: i.core ? '#e3f5e8' : (i.discontinue ? '#ffeef0' : (n % 2 ? '#fafcfb' : '#ffffff')), st: { [cols.length + 2]: 'font-weight:bold;' } })),
      { c: ['Grand Total'].concat(ct.map(dash), [dash(gt)]), cs: 2 });
    await htmlToJpg(iwrap('PO TAKAKI JATIM', 'PO Jalan ' + E(dm(cols[0])) + ' s/d ' + E(dm(cols[cols.length - 1])) + ' · satuan CTN', tb, ''), 'PO Jalan ' + (cols[0] || tag) + '.jpg');
  }

  // ===== Sub halaman: Stock =====
  // Est. STOCK (Sabtu) = STOCK - PB (min. 0). PO Jalan dipakai: tanggal <= Sabtu - 3 hari (stock 14 Nov -> PO tgl 7-11 Nov).
  // Est. STOCK (h-1 jadwal kirim minggu depan, mis. 15 Nov) = Est. STOCK Sabtu + total PO Jalan tersebut.
  // Est. STOCK (h-1 jadwal kirim berikutnya, mis. 22 Nov) = (Est. STOCK 15 Nov - PB minggu depan, min. 0) + PO Jalan tanggal 12-18 Nov.
  // QPD (Ctn) = sales per hari (pcs) / FRC.  DSI = STOCK / QPD (Ctn).
  function calcStok() {
    const to = X.pbTo, to2 = X.pbTo2, cut1 = to ? addD(to, -3) : null, cut2 = to2 ? addD(to2, -3) : null;
    const cols = poCols(), pcols = cut1 ? cols.filter(d => d <= cut1) : [], p2cols = cut1 ? cols.filter(d => d > cut1 && d <= cut2) : [];
    const nx = to2 ? Math.min(MAXX, X.extra || 0) : 0, wks = [];
    for (let k = 1; k <= nx; k++) { const t = addD(to2, 7 * k); wks.push({ from: addD(to2, 2 + 7 * (k - 1)), to: t, estDate: addD(t, 1) }); }
    const rows = ordered().map(i => {
      const k = String(i.plu_dc).trim(), qty = stokOf(pcsOf(i)), pb = X.pb[k] || 0, pb2 = X.pb2[k] || 0, sisa = Math.max(0, qty - pb);
      const pov = pcols.map(d => poQ(d, i.plu_dc)), po = pov.reduce((t, v) => t + v, 0), est2 = sisa + po;
      const sisa2 = Math.max(0, est2 - pb2), po2 = p2cols.reduce((t, d) => t + poQ(d, i.plu_dc), 0);
      const q = X.qpd[k] || { qpd: 0, frc: 0 }, qc = q.frc > 0 ? q.qpd / q.frc : 0;
      let prev = sisa2 + po2; const avg = Math.round(X.avgPb[k] || 0);
      const ex = wks.map(() => { const est = Math.max(0, prev - avg); prev = est; return { pb: avg, est }; });   // Est. PB tambahan = rata-rata PB per minggu
      return { i, qty, pb, sisa, pov, est2, pb2, sisa2, po2, est3: sisa2 + po2, ex, estLast: prev, qc, dsi: qc > 0 ? qty / qc : null };
    });
    return { to, to2, toLast: wks.length ? wks[wks.length - 1].to : to2, wks, cut1, cut2, pcols, p2cols, rows };
  }
  // Download JPG: kolom NO s/d DSI (tabel dibuat ulang dengan gaya inline lalu digambar ke canvas)
  async function downloadJpg() {
    try {
      const C = calcStok(), FF = 'font-family:Calibri,Arial,sans-serif;', bd = 'border:1px solid #cdd3e6;', pd = 'padding:3px 8px;';
      const th = t => '<th style="' + FF + bd + pd + 'background-color:#3730a3;color:#ffffff;font-size:12px;font-weight:bold;white-space:nowrap;text-align:center">' + t + '</th>';
      const td = (t, bg, st) => '<td style="' + FF + bd + pd + 'background-color:' + bg + ';font-size:12px;white-space:nowrap;' + (st || '') + '">' + t + '</td>';
      const q1 = v => v ? (v >= 10 ? n0(v) : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 })) : '-';
      let tq = 0, tc = 0;
      let h = '<div style="' + FF + 'display:inline-block;background-color:#ffffff;padding:8px"><div style="font-weight:bold;font-size:17px;color:#3730a3">MONITORING STOK DCF JATIM</div>'
        + '<div style="font-size:12px;color:#475569;padding-bottom:4px">Stok DCF ' + E(X.snap ? fdl(X.snap) : '-') + ' · satuan CTN</div>'
        + '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse"><thead><tr>' + ['NO', 'PLU', 'DESKRIPSI', 'STOCK', 'QPD (Ctn)', 'DSI'].map(th).join('') + '</tr></thead><tbody>';
      C.rows.forEach((r, n) => {
        const bg = r.i.core ? '#e3f5e8' : (r.i.discontinue ? '#ffeef0' : (n % 2 ? '#fafcfb' : '#ffffff')); tq += r.qty; tc += r.qc;
        h += '<tr>' + td(n + 1, bg, 'text-align:center') + td(E(r.i.plu_dc), bg) + td(E(r.i.deskripsi), bg) + td(n0(r.qty), bg, 'text-align:right') + td(q1(r.qc), bg, 'text-align:right') + td(r.dsi == null ? '-' : n0(r.dsi), bg, 'text-align:right') + '</tr>';
      });
      const TB = '#d9f0e2', ts = 'text-align:right;font-weight:bold;';
      h += '<tr>' + td('Grand Total', TB, 'font-weight:bold').replace('<td ', '<td colspan="3" ') + td(n0(tq), TB, ts) + td(q1(tc), TB, ts) + td(tc > 0 ? n0(tq / tc) : '-', TB, ts) + '</tr></tbody></table>'
        + '</div>';
      await htmlToJpg(h, 'Stock DCF ' + (X.snap || '') + '.jpg');
    } catch (e) { msg('Gagal membuat JPG: ' + e.message, true); }
  }
  function paintStok() {
    const A = adm(), load = X.pbState === 'load', C = calcStok(), { to, to2, pcols, p2cols, rows, wks } = C;
    const e1 = to ? dmm(to) : '-', e2 = to ? dmm(addD(to, 1)) : '-', e3 = to2 ? dmm(addD(to2, 1)) : '-';
    const T = rows.reduce((t, r) => { t.qty += r.qty; t.qc += r.qc; t.pb += r.pb; t.sisa += r.sisa; t.est2 += r.est2; t.pb2 += r.pb2; t.po2 += r.po2; t.est3 += r.est3; r.pov.forEach((v, k) => { t.pov[k] += v; }); r.ex.forEach((x, k) => { t.ex[k].pb += x.pb; t.ex[k].est += x.est; }); return t; },
      { qty: 0, qc: 0, pb: 0, sisa: 0, est2: 0, pb2: 0, po2: 0, est3: 0, pov: pcols.map(() => 0), ex: wks.map(() => ({ pb: 0, est: 0 })) });
    const L = v => load ? '…' : n0(v), dash = v => v ? n0(v) : '-';
    const q1 = v => v ? (v >= 10 ? n0(v) : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 })) : '-';
    const po2lab = to ? (p2cols.length ? lab(p2cols[0], p2cols[p2cols.length - 1]) : lab(addD(C.cut1, 1), C.cut2)) : '-';
    let h = head('package', 'MONITORING STOK DCF JATIM', 'Stok DCF ' + (X.snap ? E(fdl(X.snap)) : '-'), badge('PB kirim ' + E(X.pbLabel), 'cal') + (A && to2 ? ' <button class="b s" id="sdXAdd" title="Tambah 1 minggu Est. PB (rata-rata PB per minggu) dan Est. STOCK berikutnya"' + (X.extra >= MAXX ? ' disabled' : '') + '>' + ic('plus') + ' Est. PB 1 minggu</button>' + (X.extra ? ' <button class="b s" id="sdXDel" title="Hapus minggu Est. PB terakhir">Hapus minggu</button>' : '') : '') + ' ' + dlBtn('sdDl'))
      + '<div class="sd-wrap"><table class="sd-tb"><thead><tr><th rowspan="2">NO</th><th rowspan="2">PLU</th><th rowspan="2">DESKRIPSI</th><th rowspan="2">STOCK</th>'
      + '<th rowspan="2" title="Sales per hari dibagi FRC">QPD<br>(Ctn)</th><th rowspan="2" title="Stock dibagi QPD (Ctn)">DSI</th><th rowspan="2" class="sp"></th>'
      + '<th>PB</th><th rowspan="2">Est. STOCK<br>' + E(e1) + '</th>'
      + (pcols.length ? '<th colspan="' + pcols.length + '" class="g">PO JALAN</th>' : '')
      + '<th rowspan="2">Est. STOCK<br>' + E(e2) + '</th>'
      + '<th>PB</th><th class="g">PO JALAN</th><th rowspan="2">Est. STOCK<br>' + E(e3) + '</th>'
      + wks.map((w, k) => '<th class="x" title="Est. PB = rata-rata PB per minggu">Est. PB' + (A && k === wks.length - 1 ? '<b class="sd-x" data-xdel="1" title="Hapus minggu ini">×</b>' : '') + '</th><th rowspan="2" class="x">Est. STOCK<br>' + E(dmm(w.estDate)) + '</th>').join('')
      + '</tr>'
      + '<tr><th>' + E(X.pbLabel) + '</th>' + pcols.map(d => '<th class="g">' + E(dm(d)) + '</th>').join('') + '<th>' + E(X.pbLabel2) + '</th><th class="g">' + E(po2lab) + '</th>' + wks.map(w => '<th class="x">' + E(lab(w.from, w.to)) + '</th>').join('') + '</tr></thead><tbody>'
      + rows.map((r, n) => '<tr class="' + (r.i.core ? 'core' : (r.i.discontinue ? 'disc' : '')) + '"><td class="c">' + (n + 1) + '</td><td class="l">' + E(r.i.plu_dc) + '</td><td class="l">' + E(r.i.deskripsi) + '</td>'
        + '<td>' + n0(r.qty) + '</td><td>' + q1(r.qc) + '</td><td>' + (r.dsi == null ? '-' : n0(r.dsi)) + '</td><td class="sp"></td>'
        + '<td>' + L(r.pb) + '</td>'
        + '<td class="' + (!load && r.sisa === 0 ? 'z' : '') + '">' + L(r.sisa) + '</td>'
        + r.pov.map(v => '<td>' + dash(v) + '</td>').join('')
        + '<td style="font-weight:700">' + L(r.est2) + '</td>'
        + '<td>' + L(r.pb2) + '</td><td>' + dash(r.po2) + '</td>'
        + '<td class="' + (!load && r.sisa2 === 0 && r.po2 === 0 ? 'z' : '') + '" style="font-weight:700">' + L(r.est3) + '</td>'
        + r.ex.map(x => '<td class="xv">' + L(x.pb) + '</td><td class="' + (!load && x.est === 0 ? 'z' : '') + '" style="font-weight:700">' + L(x.est) + '</td>').join('') + '</tr>').join('')
      + '<tr class="tot"><td class="l" colspan="3">Grand Total</td><td>' + n0(T.qty) + '</td><td>' + q1(T.qc) + '</td><td>' + (T.qc > 0 ? n0(T.qty / T.qc) : '-') + '</td><td class="sp"></td>'
      + '<td>' + L(T.pb) + '</td><td>' + L(T.sisa) + '</td>'
      + T.pov.map(v => '<td>' + dash(v) + '</td>').join('') + '<td>' + L(T.est2) + '</td>'
      + '<td>' + L(T.pb2) + '</td><td>' + dash(T.po2) + '</td><td>' + L(T.est3) + '</td>' + T.ex.map(x => '<td class="xv">' + L(x.pb) + '</td><td>' + L(x.est) + '</td>').join('') + '</tr>'
      + '</tbody></table></div>'
      + '<div class="sd-leg"><span><i class="sd-sw g"></i>Item core</span><span><i class="sd-sw d"></i>Item discontinue</span>' + (A ? '<span>Core / discontinue / aktif diatur di <a href="#" id="sdGoSet" style="color:var(--br);font-weight:700">Pengaturan Item</a></span>' : '')
      + (wks.length ? '<span><i class="sd-sw" style="background:#7c4dcc"></i>Est. PB tambahan = rata-rata PB per minggu' + (X.avgN ? ' (' + X.avgN + ' minggu terakhir)' : '') + '; Est. STOCK = Est. STOCK sebelumnya - Est. PB (min. 0). Dipakai sebagai stock di Hitung PO.</span>' : '')
      + (A && X.avgErr ? '<span class="sd-er">Rata-rata PB per minggu tidak terbaca (' + E(X.avgErr) + ').</span>' : '')
      + (X.pbState === 'err' ? '<span class="sd-er">PB belum bisa dimuat (' + E(X.pbErr) + ') — klik Muat ulang.</span>' : '')
      + (X.qpdErr ? '<span class="sd-er">QPD tidak terbaca (' + E(X.qpdErr) + ') — jalankan fungsi <b>stokdcf_qpd</b> di Supabase.</span>' : '')
      + (X.salesErr ? '<span class="sd-er">Sales tidak terbaca (' + E(X.salesErr) + ') — urutan sementara sesuai master.</span>' : '') + '</div>';
    Q('#sdBody').innerHTML = h;
    bindDl('sdDl', f => f === 'jpg' ? downloadJpg() : dlStokXlsx());
    if (A) {
      const ad = Q('#sdXAdd'), dl = Q('#sdXDel');
      if (ad) ad.onclick = () => setExtra(X.extra + 1);
      if (dl) dl.onclick = () => setExtra(X.extra - 1);
      Q('#sdBody').onclick = e => { if (e.target.closest('[data-xdel]')) setExtra(X.extra - 1); };
    }
    const gs = Q('#sdGoSet'); if (gs) gs.onclick = e => { e.preventDefault(); if (window.PBSETTING) window.PBSETTING.open('item'); };
  }

  // ===== Sub halaman: Pengaturan Item (hanya administrator) =====
  // Semua pengaturan item ada di sini: PLU Cust (kode Takaki di Data ED), deskripsi, AKTIF, CORE, DISCONTINUE, tampil di PO TAKAKI,
  // tambah item baru, hapus item, dan menghubungkan kode Data ED yang belum punya item.
  const ask = (text, fn, okText) => { if (window.pbConfirm) window.pbConfirm(text, fn, okText); else if (confirm(text)) fn(); };
  const S = { q: '', f: 'all', hid: null, hidErr: null };
  async function loadHid() {
    try { const r = await sbc().from('potakaki_cfg').select('key,value').in('key', ['item_hidden', DELKEY]); if (r.error) throw new Error(r.error.message);
      S.hid = new Set(); X.delSet = X.delSet || new Set();
      r.data.forEach(o => { if (o.key === 'item_hidden' && Array.isArray(o.value)) S.hid = new Set(o.value.map(v => String(v).trim())); if (o.key === DELKEY && Array.isArray(o.value)) X.delSet = new Set(o.value.map(v => String(v).trim())); });
      S.hidErr = null;
    } catch (e) { S.hid = new Set(); S.hidErr = e.message; }
  }
  async function cfgPut(key, value) { const r = await sbc().from('potakaki_cfg').upsert({ key, value }, { onConflict: 'key' }); if (r.error) throw new Error(r.error.message); }
  const poReload = () => { if (window.PBPOTAKAKI && window.PBPOTAKAKI.invalidate) window.PBPOTAKAKI.invalidate(); };
  // kode Data ED (PLU Cust) yang belum terhubung ke item mana pun
  function unmapped() {
    const used = new Set(X.items.flatMap(pcsOf)), m = new Map();
    X.ed.forEach(b => { const pc = String(b.plu_cust).trim(); if (!pc || used.has(pc)) return; const o = m.get(pc) || { pc, ds: b.deskripsi || '', stok: 0 }; o.stok += Number(b.stok) || 0; m.set(pc, o); });
    return [...m.values()].sort((a, b) => b.stok - a.stok);
  }
  // tebak item untuk kode ED dari kemiripan deskripsi (ROTI DURIAN -> Roti Durian)
  function guess(ds) {
    const n = norm(ds).replace(/\(.*?\)/g, '').replace(/^FD\s+TA\s+/, '').trim(); if (!n) return null;
    return X.items.find(i => norm(i.deskripsi) === n) || X.items.find(i => norm(i.deskripsi).includes(n) || n.includes(norm(i.deskripsi))) || null;
  }
  async function updItem(plu, upd) {
    const r = await sbc().from('stokdcf_item').update(upd).eq('plu_dc', plu);
    if (r.error) throw new Error(/discontinue/i.test(r.error.message) ? 'Kolom discontinue belum ada di database. Jalankan migrasi-item-discontinue.sql di Supabase.' : r.error.message);
    const it = X.items.find(i => String(i.plu_dc) === String(plu)); if (it) Object.assign(it, upd);
    poReload();
  }
  async function linkCode(pc, plu) {
    const it = X.items.find(i => String(i.plu_dc) === String(plu)); if (!it) return;
    const edSet = new Set(X.ed.map(b => String(b.plu_cust).trim()));
    // PLU Cust lama yang tidak ada di Data ED (mis. sama dengan PLU DC, isian otomatis) diganti; yang ada di Data ED tetap dan kode baru ditambahkan
    const keep = pcsOf(it).filter(x => edSet.has(x) && x !== pc);
    await updItem(plu, { plu_cust: keep.concat([pc]).join(', ') });
    msg(pc + ' dihubungkan ke ' + it.deskripsi + ' (stok ' + n0(stokOf(pcsOf(it))) + ' ctn)');
  }
  async function addNew(o) {
    const plu = String(o.plu_dc || '').trim(); if (!plu) throw new Error('PLU DC wajib diisi');
    if (X.items.some(i => String(i.plu_dc).trim() === plu)) throw new Error('PLU DC ' + plu + ' sudah ada');
    const urut = X.items.reduce((m, i) => Math.max(m, Number(i.urut) || 0), 0) + 1;
    const row = { plu_dc: plu, plu_cust: String(o.plu_cust || '').trim() || plu, deskripsi: rapi(String(o.deskripsi || '').trim() || plu), core: false, discontinue: false, aktif: true, urut };
    const r = await sbc().from('stokdcf_item').insert(row).select('*');
    if (r.error) throw new Error(r.error.message);
    X.items.push(r.data && r.data[0] ? r.data[0] : row);
    if (X.delSet && X.delSet.has(plu)) { X.delSet.delete(plu); await cfgPut(DELKEY, [...X.delSet]).catch(() => {}); }
    poReload(); msg('Item ' + row.deskripsi + ' ditambahkan');
  }
  async function delItem(plu) {
    const s = sbc(), it = X.items.find(i => String(i.plu_dc) === String(plu));
    const p = await s.from('stokdcf_po').delete().eq('plu_dc', plu); if (p.error) throw new Error(p.error.message);
    const r = await s.from('stokdcf_item').delete().eq('plu_dc', plu); if (r.error) throw new Error(r.error.message);
    X.items = X.items.filter(i => String(i.plu_dc) !== String(plu));
    [...X.poM.keys()].forEach(k => { if (k.endsWith('|' + plu)) X.poM.delete(k); });
    X.delSet = X.delSet || new Set(); X.delSet.add(String(plu).trim());
    await cfgPut(DELKEY, [...X.delSet]).catch(e => msg('Item terhapus, tetapi daftar hapus belum tersimpan (' + e.message + '); item bisa muncul lagi dari master ITEM.', true));
    poReload(); msg('Item ' + (it ? it.deskripsi : plu) + ' dihapus');
  }

  function paintSet() {
    if (!adm()) { X.tab = 'stok'; shell(); return paint(); }
    if (!S.hid) { Q('#sdBody').innerHTML = '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat pengaturan…</div></div>'; loadHid().then(() => { if (X.tab === 'set') paintSet(); }); return; }
    const um = unmapped(), sOrd = new Map(ordered().map((i, k) => [i, k]));
    const all = X.items.slice().sort((a, b) => (Number(!!b.aktif) - Number(!!a.aktif)) || ((sOrd.has(a) ? sOrd.get(a) : 1e6) - (sOrd.has(b) ? sOrd.get(b) : 1e6)) || (a.urut - b.urut));
    const q = norm(S.q), F = { all: () => true, aktif: i => i.aktif, non: i => !i.aktif, core: i => i.core, disc: i => i.discontinue, nol: i => i.aktif && !stokOf(pcsOf(i)), po: i => S.hid.has(String(i.plu_dc).trim()) };
    const rows = all.filter(i => (F[S.f] || F.all)(i) && (!q || norm(i.plu_dc + ' ' + i.plu_cust + ' ' + i.deskripsi).includes(q)));
    const nNol = X.items.filter(F.nol).length;
    const opts = sel => X.items.filter(i => i.aktif).slice().sort((a, b) => String(a.deskripsi).localeCompare(String(b.deskripsi))).map(i => '<option value="' + E(i.plu_dc) + '"' + (sel === i ? ' selected' : '') + '>' + E(i.deskripsi + ' · ' + i.plu_dc) + '</option>').join('');
    const ck = (k, i, on, t) => '<td class="c"><input type="checkbox" class="sd-ck" data-k="' + k + '" data-p="' + E(i.plu_dc) + '"' + (on ? ' checked' : '') + ' title="' + t + '"></td>';
    let h = head('package', 'PENGATURAN ITEM', 'Berlaku untuk Stock, Data Exp Date, PO Jalan dan PO TAKAKI · ' + X.items.length + ' item (' + X.items.filter(i => i.aktif).length + ' aktif)');
    if (um.length) h += '<div class="sd-card" style="border-color:#f3b9bf;background:#fff7f8"><b style="color:#9c0006">Kode di Data Exp Date yang belum terhubung ke item (' + um.length + ')</b>'
      + '<div class="note" style="padding:2px 0 6px">Stok kode ini tidak masuk ke Stock DCF dan barisnya tidak AKTIF di Data Exp Date. Pilih itemnya lalu klik Hubungkan (PLU Cust item diisi kode ini), atau jadikan item baru.</div>'
      + '<div class="sd-wrap" style="margin-top:0"><table class="sd-tb"><thead><tr><th>PLU CUST (ED)</th><th>DESKRIPSI DI ED</th><th>STOK</th><th>HUBUNGKAN KE ITEM</th><th></th></tr></thead><tbody>'
      + um.map(u => { const g = guess(u.ds); return '<tr><td class="l">' + E(u.pc) + '</td><td class="l">' + E(u.ds) + '</td><td>' + n0(u.stok) + '</td><td class="l"><select class="in" style="padding:1px 4px;font-size:11px;max-width:260px" data-um="' + E(u.pc) + '"><option value="">— pilih item —</option>' + opts(g) + '</select></td>'
        + '<td class="l"><button class="b p" style="padding:2px 8px;font-size:11px" data-link="' + E(u.pc) + '">Hubungkan</button> <button class="b s" style="padding:2px 8px;font-size:11px" data-new="' + E(u.pc) + '" data-ds="' + E(u.ds) + '">Item baru</button></td></tr>'; }).join('')
      + '</tbody></table></div></div>';
    h += '<div class="sd-card"><div class="sd-row"><div><label class="k">Tambah item baru</label><br><input class="in" id="stPlu" placeholder="PLU DC" style="width:100px"></div>'
      + '<div><label class="k">PLU Cust (kode Takaki)</label><br><input class="in" id="stPc" placeholder="mis. SIN-050549" style="width:130px" list="stPcL"><datalist id="stPcL">' + um.map(u => '<option value="' + E(u.pc) + '">' + E(u.ds) + '</option>').join('') + '</datalist></div>'
      + '<div><label class="k">Deskripsi</label><br><input class="in" id="stDs" placeholder="Nama item" style="width:200px"></div><button class="b p" id="stAdd">' + ic('plus') + ' Tambah</button>'
      + '<span style="flex:1"></span><div><label class="k">Cari</label><br><input class="in" id="stQ" placeholder="PLU / deskripsi" value="' + E(S.q) + '" style="width:150px"></div>'
      + '<div><label class="k">Tampilkan</label><br><select class="in" id="stF">' + [['all', 'Semua item'], ['aktif', 'Aktif'], ['non', 'Tidak aktif'], ['core', 'Core'], ['disc', 'Discontinue'], ['nol', 'Aktif tapi stok 0 (' + nNol + ')'], ['po', 'Disembunyikan di PO TAKAKI']].map(o => '<option value="' + o[0] + '"' + (S.f === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div></div></div>';
    h += '<div class="sd-wrap"><table class="sd-tb"><thead><tr><th>NO</th><th>PLU DC</th><th title="Kode item di Data Exp Date (Takaki). Lebih dari satu: pisahkan dengan koma">PLU CUST (ED)</th><th>DESKRIPSI</th><th title="Stok dari Data Exp Date lewat PLU Cust">STOK DCF</th>'
      + '<th title="Item tidak aktif tidak tampil di Stock, PO Jalan dan PO TAKAKI">AKTIF</th><th title="Baris hijau, urutan paling atas, target DSI penuh">CORE</th><th title="Baris merah tipis">DISC</th><th title="Tampil di tabel PO TAKAKI">PO TAKAKI</th><th>HAPUS</th></tr></thead><tbody>'
      + rows.map((i, n) => { const st = stokOf(pcsOf(i)); return '<tr class="' + (!i.aktif ? '' : i.core ? 'core' : (i.discontinue ? 'disc' : '')) + '"' + (!i.aktif ? ' style="opacity:.55"' : '') + '><td class="c">' + (n + 1) + '</td><td class="l">' + E(i.plu_dc) + '</td>'
        + '<td class="l"><input class="sd-c" style="width:150px;text-align:left" data-e="plu_cust" data-p="' + E(i.plu_dc) + '" value="' + E(i.plu_cust || '') + '"></td>'
        + '<td class="l"><input class="sd-c" style="width:210px;text-align:left" data-e="deskripsi" data-p="' + E(i.plu_dc) + '" value="' + E(i.deskripsi || '') + '"></td>'
        + '<td class="' + (i.aktif && !st ? 'z' : '') + '" title="' + (i.aktif && !st ? 'Stok 0: cek PLU Cust sudah sama dengan kode di Data Exp Date' : '') + '">' + n0(st) + '</td>'
        + ck('aktif', i, i.aktif, 'Aktif') + ck('core', i, i.core, 'Core') + ck('discontinue', i, i.discontinue, 'Discontinue') + ck('po', i, !S.hid.has(String(i.plu_dc).trim()), 'Tampil di PO TAKAKI')
        + '<td class="c"><span class="sd-x" style="color:#b00020;cursor:pointer;font-size:14px" data-del="' + E(i.plu_dc) + '" title="Hapus item">×</span></td></tr>'; }).join('')
      + (rows.length ? '' : '<tr><td colspan="10" class="c" style="color:var(--mu)">Tidak ada item</td></tr>') + '</tbody></table></div>'
      + '<div class="sd-leg"><span><i class="sd-sw g"></i>Core</span><span><i class="sd-sw d"></i>Discontinue</span><span>Klik PLU Cust / Deskripsi untuk mengubah, Enter untuk simpan. PLU Cust lebih dari satu dipisah koma.</span><span>Merah di STOK DCF = item aktif tetapi stoknya 0 (biasanya PLU Cust belum sama dengan kode di Data Exp Date).</span>'
      + (S.hidErr ? '<span class="sd-er">Pengaturan PO TAKAKI tidak terbaca (' + E(S.hidErr) + ').</span>' : '') + '</div>';
    const body = Q('#sdBody'); body.innerHTML = h;
    const redo = () => { if (X.tab === 'set') paintSet(); };
    const run = (fn, okm) => fn().then(redo).catch(e => { msg('Gagal: ' + e.message, true); redo(); });
    Q('#stQ').oninput = e => { S.q = e.target.value; const p = e.target.selectionStart; paintSet(); const n = Q('#stQ'); n.focus(); n.setSelectionRange(p, p); };
    Q('#stF').onchange = e => { S.f = e.target.value; paintSet(); };
    Q('#stAdd').onclick = () => run(() => addNew({ plu_dc: Q('#stPlu').value, plu_cust: Q('#stPc').value, deskripsi: Q('#stDs').value }));
    body.onclick = e => {
      const l = e.target.closest('[data-link]'), nw = e.target.closest('[data-new]'), d = e.target.closest('[data-del]');
      if (l) { const sel = Q('select[data-um="' + CSS.escape(l.dataset.link) + '"]'); if (!sel || !sel.value) return msg('Pilih item dulu', true); return run(() => linkCode(l.dataset.link, sel.value)); }
      if (nw) { Q('#stPc').value = nw.dataset.new; Q('#stDs').value = rapi(nw.dataset.ds); Q('#stPlu').focus(); return msg('Isi PLU DC lalu klik Tambah'); }
      if (d) { const it = X.items.find(i => String(i.plu_dc) === d.dataset.del); if (!it) return;
        return ask('Hapus item ' + it.deskripsi + ' (' + it.plu_dc + ')? Data PO-nya di PO Jalan ikut terhapus. Jika item hanya ingin disembunyikan, hilangkan centang AKTIF saja.', () => run(() => delItem(it.plu_dc)), 'Hapus'); }
    };
    body.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.e) e.target.blur(); };
    body.onchange = e => {
      const t = e.target, p = t.dataset && t.dataset.p; if (!p || t.dataset.um != null) return;
      if (t.dataset.e) {   // PLU Cust / deskripsi
        const k = t.dataset.e, v = k === 'plu_cust' ? pcsOf({ plu_cust: t.value }).join(', ') : t.value.trim();
        if (!v) { msg((k === 'plu_cust' ? 'PLU Cust' : 'Deskripsi') + ' tidak boleh kosong', true); return redo(); }
        return run(() => updItem(p, { [k]: v }));
      }
      const k = t.dataset.k, v = t.checked;
      if (k === 'po') return run(async () => { const h = new Set(S.hid); if (v) h.delete(p); else h.add(p); await cfgPut('item_hidden', [...h]); S.hid = h; poReload(); });
      const upd = { [k]: v };   // core dan discontinue saling meniadakan
      if (v && k === 'core') upd.discontinue = false;
      if (v && k === 'discontinue') upd.core = false;
      run(() => updItem(p, upd));
    };
  }
  // ===== Sub halaman: Data ED =====
  const toISO = v => {
    if (v instanceof Date) return isNaN(v) ? null : iso(v);
    const s = String(v == null ? '' : v).trim(); let m;
    if ((m = s.match(/^(\d{4})(\d\d)(\d\d)$/))) return m[1] + '-' + m[2] + '-' + m[3];
    if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)/))) return m[0];
    if ((m = s.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return null;
  };
  const cv = c => { let v = c && c.value; if (v && typeof v === 'object' && !(v instanceof Date)) v = 'result' in v ? v.result : (v.richText ? v.richText.map(x => x.text).join('') : null); return v; };
  const dayDiff = (a, b) => a && b ? Math.round((pd(b) - pd(a)) / 864e5) : null;
  async function loadEJ() {
    if (window.ExcelJS) return window.ExcelJS;
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'; s.onload = ok; s.onerror = () => no(new Error('Pustaka Excel gagal dimuat.')); document.head.appendChild(s); });
    return window.ExcelJS;
  }
  // baca sheet "data ED": tanggal B2, PLU_CUST kolom A, deskripsi B, stok C, inbound J (cadangan D), ED K (cadangan E)
  function parseED(ws) {
    const rows = [];
    ws.eachRow((row, rn) => {
      if (rn < 4) return;
      const pc = String(cv(row.getCell(1)) || '').trim(); if (!pc) return;
      const stok = Number(cv(row.getCell(3))) || 0, ds = String(cv(row.getCell(2)) || '').trim();
      if (!ds && !stok) return;
      rows.push({ plu_cust: pc, deskripsi: ds, stok, tgl_inbound: toISO(cv(row.getCell(10))) || toISO(cv(row.getCell(4))), tgl_exp: toISO(cv(row.getCell(11))) || toISO(cv(row.getCell(5))) });
    });
    return rows;
  }
  // gabungkan baris dengan PLU_CUST + tanggal inbound + tanggal exp yang sama: stok dijumlahkan (urutan baris pertama dipertahankan)
  function groupED(rows) {
    const m = new Map();
    rows.forEach(r => { const k = String(r.plu_cust).trim() + '|' + (r.tgl_inbound || '') + '|' + (r.tgl_exp || ''); const o = m.get(k); if (o) o.stok += Number(r.stok) || 0; else m.set(k, Object.assign({}, r, { plu_cust: String(r.plu_cust).trim(), stok: Number(r.stok) || 0 })); });
    return [...m.values()];
  }
  // format file STOCKM_SI05_yyyymmdd.xlsx (baris 1 = nama kolom): _PLU_CUST, _DESCRIPTION, SOH (stok), _TRANSC (inbound), _EXP_DATE;
  // tanggal data = TGL_IMPORT (cadangan: yyyymmdd di nama file)
  function parseStockM(ws, fname) {
    const hdr = {}; let hr = 0;
    ws.eachRow((row, rn) => { if (hr) return; const m = {}; row.eachCell((c, ci) => { const t = String(cv(c) == null ? '' : cv(c)).trim().toUpperCase().replace(/^_+/, ''); if (t) m[t] = ci; }); if (m.PLU_CUST && m.SOH) { hr = rn; Object.assign(hdr, m); } });
    if (!hr) return null;
    const rows = []; let tgl = null;
    ws.eachRow((row, rn) => {
      if (rn <= hr) return;
      const g = k => hdr[k] ? cv(row.getCell(hdr[k])) : null;
      const pc = String(g('PLU_CUST') || '').trim(); if (!pc) return;
      if (!tgl && hdr.TGL_IMPORT) tgl = toISO(g('TGL_IMPORT'));
      const stok = Number(g('SOH')) || 0, ds = String(g('DESCRIPTION') || '').trim();
      if (!ds && !stok) return;
      rows.push({ plu_cust: pc, deskripsi: ds, stok, tgl_inbound: toISO(g('TRANSC')), tgl_exp: toISO(g('EXP_DATE')) });
    });
    if (!tgl) { const m = String(fname || '').match(/(\d{4})(\d\d)(\d\d)(?=\D*$)/); if (m) tgl = m[1] + '-' + m[2] + '-' + m[3]; }
    return { rows, tgl };
  }
  async function pickFile(f) {
    const st = Q('#sdFs'); if (!f) return; st.textContent = 'Membaca file…'; X.file = null;
    try {
      const EJ = await loadEJ(), wb = new EJ.Workbook(); await wb.xlsx.load(await f.arrayBuffer());
      let rows, t, ws = wb.worksheets.find(w => /data\s*ed/i.test(w.name));
      if (ws) { rows = parseED(ws); t = toISO(cv(ws.getCell('B2'))); }          // format lama: sheet "data ED"
      else {
        let r = null; for (const w of wb.worksheets) { r = parseStockM(w, f.name); if (r) break; }
        if (!r) throw new Error('Kolom _PLU_CUST dan SOH tidak ditemukan di file ini.');
        rows = r.rows; t = r.tgl;
      }
      if (!rows.length) throw new Error('Tidak ada baris data di file ini.');
      const n0r = rows.length; rows = groupED(rows);   // inbound tanggal sama langsung ditotal
      X.file = { name: f.name, rows };
      if (t) Q('#sdTgl').value = t;
      st.textContent = f.name + ' — ' + n0(n0r) + ' baris digabung jadi ' + n0(rows.length) + ' baris (inbound & exp sama ditotal), total ' + n0(rows.reduce((a, r) => a + r.stok, 0)) + ' ctn. Periksa tanggal lalu klik Simpan.';
      Q('#sdSave').disabled = false;
    } catch (e) { st.textContent = ''; Q('#sdSave').disabled = true; msg('Gagal: ' + e.message, true); }
  }
  async function saveED() {
    const tgl = Q('#sdTgl').value; if (!X.file) return msg('Pilih file dulu', true); if (!tgl) return msg('Isi tanggal data dulu', true);
    const b = Q('#sdSave'); b.disabled = true; b.textContent = 'Menyimpan…';
    try {
      const s = sbc(), rows = X.file.rows.map(r => Object.assign({ tgl_data: tgl }, r));
      must(await s.from('stokdcf_ed').delete().gt('id', 0));
      for (let i = 0; i < rows.length; i += 200) must(await s.from('stokdcf_ed').insert(rows.slice(i, i + 200)));
      X.file = null; msg(n0(rows.length) + ' baris data ED per ' + fd(tgl) + ' tersimpan'); await start();
    } catch (e) { msg('Gagal menyimpan: ' + e.message, true); b.disabled = false; b.textContent = 'Simpan'; }
  }
  // tabel Data ED menurut filter deskripsi / inbound / exp date (hanya isi tabel yang digambar ulang)
  function paintEdTable(A) {
    const F = X.edF || {}, th = t => '<th>' + t + '</th>';
    const rows = edFiltered();
    const tot = rows.reduce((t, r) => t + (Number(r.b.stok) || 0), 0), c = Q('#sdFc');
    if (c) c.textContent = n0(rows.length) + ' dari ' + n0((X.edAll || []).length) + ' baris · total stok ' + n0(tot) + ' ctn';
    Q('#sdEdT').innerHTML = '<div class="sd-wrap"><table class="sd-tb"><thead><tr>' + ['PLU_CUST', 'DESKRIPSI', 'STOK', 'INBOUND', 'EXP DATE', 'MASA SIMPAN', 'SISA HARI SIMPAN'].concat(A ? ['AKTIF'] : []).map(th).join('') + '</tr></thead><tbody>'
      + (rows.length ? rows.map(r => {
        const cls = r.sh != null && r.sh < 30 ? 'r' : (r.sh != null && r.sh < 40 ? 'y' : '');
        return '<tr class="' + cls + '"><td class="l">' + E(r.pc) + '</td><td class="l">' + E(r.b.deskripsi) + '</td><td>' + n0(r.b.stok) + '</td>'
          + '<td class="c">' + E(fd(r.b.tgl_inbound)) + '</td><td class="c">' + E(fd(r.b.tgl_exp)) + '</td>'
          + '<td>' + (r.ms == null ? '' : r.ms + ' Hari') + '</td>'
          + '<td' + (cls === 'r' ? ' class="rr"' : '') + '>' + (r.sh == null ? '' : r.sh + ' Hari') + '</td>'
          + (A ? '<td class="c">' + (r.aktif ? 'AKTIF' : '') + '</td>' : '') + '</tr>';
      }).join('') : '<tr><td colspan="' + (A ? 8 : 7) + '" class="c">Tidak ada data yang cocok dengan filter.</td></tr>') + '</tbody></table></div>';
  }
  function paintED() {
    const known = new Set(X.items.filter(i => i.aktif).flatMap(pcsOf));
    const th = t => '<th>' + t + '</th>';
    const A = adm();
    let h = head('cal', 'DATA EXP DATE', X.snap ? 'Per ' + E(fdl(X.snap)) + ' · ' + n0(X.ed.length) + ' baris' : 'Belum ada data', (X.snap ? badge('Tanggal data ' + E(fd(X.snap)), 'cal') : '') + (X.ed.length ? ' ' + dlBtn('sdDl') : ''))
      + (!A ? '' : '<div class="sd-card"><div class="sd-row"><div><label class="k">File Monitoring Stock Takaki (.xlsx)</label><br><input type="file" id="sdF" accept=".xlsx"></div>'
      + '<div><label class="k">Tanggal data</label><br><input type="date" class="in" id="sdTgl" value="' + (X.snap || '') + '" style="width:140px"></div>'
      + '<button class="b p" id="sdSave" disabled>Simpan</button>'
      + (X.snap ? '<button class="b s" id="sdTglOnly" title="Ubah tanggal data yang sudah tersimpan tanpa unggah ulang">Ubah tanggal saja</button>' : '') + '</div>'
      + '<div id="sdFs" class="note" style="padding:5px 0 0"></div>'
      + '<div class="note" style="padding:2px 0 0">File <b>STOCKM_SI05</b> dibaca menurut nama kolom: _PLU_CUST, _DESCRIPTION, SOH (stok), _TRANSC (inbound), _EXP_DATE. (Format lama sheet <b>data ED</b> tetap bisa.) Tanggal terisi dari TGL_IMPORT dan bisa diubah. Data ED lama diganti.</div></div>');
    if (X.ed.length) {
      const all = groupED(X.ed).map((b, n) => {
        const pc = String(b.plu_cust).trim();
        return { b, n, pc, aktif: known.has(pc), ms: dayDiff(b.tgl_inbound, b.tgl_exp), sh: dayDiff(X.snap, b.tgl_exp) };
      }).sort((a, b) => (Number(b.aktif) - Number(a.aktif)) || (a.n - b.n));   // yang tidak AKTIF di paling bawah
      X.edAll = all;
      const F = X.edF || (X.edF = { d: '', i: '', e: '' });
      const uniq = f => [...new Set(all.map(f).filter(Boolean))].sort();
      const dOpt = uniq(r => String(r.b.deskripsi || '').trim()), iOpt = uniq(r => r.b.tgl_inbound), eOpt = uniq(r => r.b.tgl_exp);
      if (F.d && !dOpt.includes(F.d)) F.d = ''; if (F.i && !iOpt.includes(F.i)) F.i = ''; if (F.e && !eOpt.includes(F.e)) F.e = '';
      const sel = (id, lbl, opts, cur, fmt) => '<div><label class="k">' + lbl + '</label><br><select class="in" id="' + id + '" style="max-width:240px"><option value="">Semua</option>' + opts.map(v => '<option value="' + E(v) + '"' + (v === cur ? ' selected' : '') + '>' + E(fmt ? fmt(v) : v) + '</option>').join('') + '</select></div>';
      h += '<div class="sd-card" style="margin-top:8px"><div class="sd-row">' + sel('sdFd', 'Deskripsi', dOpt, F.d) + sel('sdFi', 'Inbound', iOpt, F.i, fd) + sel('sdFe', 'Exp date', eOpt, F.e, fd)
        + '<button class="b s" id="sdFx">Reset filter</button><span id="sdFc" class="note" style="padding:0 0 4px"></span></div></div><div class="sd-split"><div id="sdEdT" style="min-width:0"></div><div id="sdRk"></div></div>'
        + '<div class="sd-leg"><span><i class="sd-sw y"></i>Sisa hari simpan di bawah 40 hari</span><span><i class="sd-sw r"></i>Di bawah 30 hari</span>' + (A ? '<span>Baris tanpa keterangan AKTIF ada di paling bawah</span>' : '') + '</div>';
    }
    Q('#sdBody').innerHTML = h;
    if (X.ed.length) {
      Q('#sdEdT').innerHTML = ''; Q('#sdRk').innerHTML = rekapHtml(calcRekap()); bindDl('sdDl', dlED);
      const F = X.edF, upd = () => paintEdTable(A);
      [['sdFd', 'd'], ['sdFi', 'i'], ['sdFe', 'e']].forEach(([id, k]) => { Q('#' + id).onchange = e => { F[k] = e.target.value; upd(); }; });
      Q('#sdFx').onclick = () => { F.d = F.i = F.e = ''; ['sdFd', 'sdFi', 'sdFe'].forEach(id => { Q('#' + id).value = ''; }); upd(); };
      upd();
    }
    if (!A) return;
    Q('#sdF').onchange = e => pickFile(e.target.files[0]);
    Q('#sdSave').onclick = saveED;
    const o = Q('#sdTglOnly'); if (o) o.onclick = async () => {
      const t = Q('#sdTgl').value; if (!t) return msg('Isi tanggal dulu', true);
      const r = await sbc().from('stokdcf_ed').update({ tgl_data: t }).gt('id', 0);
      if (r.error) return msg('Gagal: ' + r.error.message, true); msg('Tanggal data diubah'); start();
    };
  }

  // ===== Sub halaman: PO Jalan =====
  const poCols = () => [...new Set([...X.poM.keys()].map(k => k.split('|')[0]))].sort();
  const poQ = (d, p) => X.poM.get(d + '|' + p) || 0;
  const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? iso(t) : null; };
  const y4 = y => y < 100 ? 2000 + y : y;
  const guessYear = (mo0, d) => { const y = new Date().getUTCFullYear(); return [y - 1, y, y + 1].sort((a, b) => Math.abs(Date.UTC(a, mo0, d) - Date.now()) - Math.abs(Date.UTC(b, mo0, d) - Date.now()))[0]; };
  function dateOf(v) {
    if (v instanceof Date) return isNaN(v) ? null : iso(v);
    if (typeof v === 'number') return v > 30000 && v < 80000 ? iso(new Date(Math.round((v - 25569) * 864e5))) : null;
    const s = String(v == null ? '' : v).trim(); if (!s) return null; let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ymd(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})$/))) return ymd(y4(+m[3]), +m[2], +m[1]);
    if ((m = s.match(/^(\d{1,2})[\s\-\/]*([A-Za-z]{3,9})\.?(?:[\s\-\/,]*(\d{2,4}))?$/))) {
      const mo = MONI[m[2].slice(0, 3).toLowerCase()]; if (mo == null) return null;
      return ymd(m[3] ? y4(+m[3]) : guessYear(mo, +m[1]), mo + 1, +m[1]);
    }
    if ((m = s.match(/^(\d{1,2})[\/-](\d{1,2})$/))) return ymd(guessYear(+m[2] - 1, +m[1]), +m[2], +m[1]);
    return null;
  }
  function num(s) {
    if (typeof s === 'number') return s >= 0 ? s : NaN;
    s = String(s == null ? '' : s).trim().replace(/\s/g, ''); if (!s || /^[-–—]+$/.test(s)) return 0;
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
    const v = Number(s.replace(',', '.')); return isFinite(v) && v >= 0 ? v : NaN;
  }
  function splitLine(l, d) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true; else if (c === d) { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out;
  }
  function splitRows(text) {
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim() !== '');
    const all = lines.join('\n'), d = lines.some(l => l.includes('\t')) ? '\t' : ((all.match(/;/g) || []).length > (all.match(/,/g) || []).length ? ';' : ',');
    return lines.map(l => splitLine(l, d));
  }
  // rows = array of array. Baris judul = baris pertama yang berisi tanggal; baris data = PLU (kolom 1) atau deskripsi (kolom 2) yang cocok dengan item.
  function parsePORows(rows) {
    let h = -1, dc = [];
    for (let i = 0; i < rows.length; i++) { const ds = rows[i].map(dateOf); if (ds.some(x => x)) { h = i; dc = ds.map((d, j) => d ? j : -1).filter(j => j >= 0); break; } }
    if (h < 0) throw new Error('Baris tanggal tidak ditemukan. Baris judul harus berisi tanggal seperti 7-Nov, 8-Nov, …');
    const dates = dc.map(j => dateOf(rows[h][j]));
    if (new Set(dates).size !== dates.length) throw new Error('Ada tanggal ganda di baris judul.');
    const act = X.items.filter(i => i.aktif), byP = new Map(act.map(i => [String(i.plu_dc).trim(), i])), byD = new Map(act.map(i => [norm(i.deskripsi), i]));
    const vals = new Map(), unknown = []; let bad = 0;
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i], a = String(r[0] == null ? '' : r[0]).trim(), b = String(r[1] == null ? '' : r[1]).trim();
      if ((!a && !b) || /total/i.test(a) || /total/i.test(b)) continue;
      const it = byP.get(a) || byD.get(norm(b)) || byD.get(norm(a));
      if (!it) { unknown.push(a || b); continue; }
      vals.set(it.plu_dc, dc.map(j => { const n = num(r[j]); if (isNaN(n)) { bad++; return 0; } return n; }));
    }
    if (!vals.size) throw new Error('Tidak ada PLU/deskripsi yang cocok dengan daftar item.');
    return { dates, vals, unknown, bad };
  }
  function analyze(rows) {
    const st = Q('#sdImpS'), ap = Q('#sdApply'); X.imp = null; ap.disabled = true;
    try {
      const imp = parsePORows(rows); X.imp = imp;
      st.className = 'note sd-ok'; st.textContent = imp.vals.size + ' item · ' + imp.dates.length + ' tanggal (' + dm(imp.dates[0]) + ' s/d ' + dm(imp.dates[imp.dates.length - 1]) + ')'
        + (imp.unknown.length ? ' · dilewati karena tidak dikenal: ' + imp.unknown.slice(0, 5).join(', ') + (imp.unknown.length > 5 ? '…' : '') : '')
        + (imp.bad ? ' · ' + imp.bad + ' sel bukan angka dianggap 0' : '') + '. Item yang tidak ada di tempelan diisi 0. Klik Terapkan.';
      ap.disabled = false;
    } catch (e) { st.className = 'note sd-er'; st.textContent = e.message; }
  }
  async function readPoFile(f) {
    if (!f) return; const st = Q('#sdImpS'); st.className = 'note'; st.textContent = 'Membaca file…';
    try {
      let rows;
      if (/\.xlsx$/i.test(f.name)) {
        const EJ = await loadEJ(), wb = new EJ.Workbook(); await wb.xlsx.load(await f.arrayBuffer());
        const ws = wb.worksheets.find(w => /po/i.test(w.name)) || wb.worksheets[0]; rows = [];
        ws.eachRow({ includeEmpty: false }, row => { const a = []; for (let c = 1; c <= Math.max(row.cellCount, 1); c++) a.push(cv(row.getCell(c))); rows.push(a); });
      } else rows = splitRows(await f.text());
      Q('#sdTa').value = ''; analyze(rows);
    } catch (e) { st.className = 'note sd-er'; st.textContent = 'Gagal membaca file: ' + e.message; }
  }
  async function applyImp() {
    const imp = X.imp; if (!imp) return; const mode = Q('#sdMode').value, b = Q('#sdApply'); b.disabled = true; b.textContent = 'Menyimpan…';
    try {
      const s = sbc(), rows = [];
      ordered().forEach(it => imp.dates.forEach((d, k) => rows.push({ tgl: d, plu_dc: it.plu_dc, qty: (imp.vals.get(it.plu_dc) || [])[k] || 0 })));
      for (let i = 0; i < rows.length; i += 400) must(await s.from('stokdcf_po').upsert(rows.slice(i, i + 400), { onConflict: 'tgl,plu_dc' }));
      if (mode === 'replace') must(await s.from('stokdcf_po').delete().not('tgl', 'in', '(' + imp.dates.join(',') + ')'));
      X.imp = null; X.impOpen = false; await loadAll(); msg('PO Jalan tersimpan (' + imp.dates.length + ' tanggal)'); paint();
    } catch (e) { msg('Gagal menyimpan: ' + e.message, true); b.disabled = false; b.textContent = 'Terapkan'; }
  }
  function fillTotals() {
    const cols = poCols(), act = ordered(); let gt = 0;
    act.forEach(i => { const t = cols.reduce((a, d) => a + poQ(d, i.plu_dc), 0); gt += t; const el = Q('.sd-rt[data-p="' + i.plu_dc + '"]'); if (el) el.textContent = t ? n0(t) : '-'; });
    cols.forEach(d => { const t = act.reduce((a, i) => a + poQ(d, i.plu_dc), 0), el = Q('.sd-ct[data-d="' + d + '"]'); if (el) el.textContent = t ? n0(t) : '-'; });
    const g = Q('#sdGT'); if (g) g.textContent = gt ? n0(gt) : '-';
  }
  async function addCol() {
    const d = Q('#sdAddD').value; if (!d) return msg('Pilih tanggal dulu', true);
    if (poCols().includes(d)) return msg('Tanggal ' + dm(d) + ' sudah ada', true);
    try {
      must(await sbc().from('stokdcf_po').upsert(ordered().map(i => ({ tgl: d, plu_dc: i.plu_dc, qty: 0 })), { onConflict: 'tgl,plu_dc' }));
      ordered().forEach(i => X.poM.set(d + '|' + i.plu_dc, 0)); paintPO();
    } catch (e) { msg('Gagal: ' + e.message, true); }
  }
  function paintPO() {
    const A = adm(), cols = poCols(), act = ordered();
    const hasD = cols.length > 0;
    let h = head('truck', 'PO TAKAKI JATIM', 'PO Jalan per tanggal · satuan CTN · urutan item sama dengan halaman Stock',
      hasD ? badge(dm(cols[0]) + ' s/d ' + dm(cols[cols.length - 1]), 'cal') + ' ' + dlBtn('sdDl') : '')
      + (!A ? '' : '<div class="sd-card"><div class="sd-row"><button class="b p" id="sdOpenImp">' + ic('clip') + ' Tempel / unggah data</button>'
      + '<div><label class="k">Tambah kolom tanggal</label><br><input type="date" class="in" id="sdAddD" style="width:140px"></div><button class="b s" id="sdAddB">+ Tanggal</button>'
      + '<span class="note" style="padding:0 0 4px">Klik angka untuk mengubah · klik tanggal di judul untuk mengganti tanggalnya · × untuk menghapus kolom</span></div></div>')
      + (!A ? '' : '<div class="sd-card" id="sdImp" style="display:' + (X.impOpen ? 'block' : 'none') + '"><label class="k">Tempel dari Excel (blok tabel lengkap: baris tanggal + kolom PLU, DESKRIPSI, tanggal…)</label>'
      + '<textarea class="sd-ta" id="sdTa" placeholder="PLU&#9;DESKRIPSI&#9;7-Nov&#9;8-Nov&#9;…"></textarea>'
      + '<div class="sd-row" style="margin-top:6px"><div><label class="k">atau file CSV / Excel</label><br><input type="file" id="sdPf" accept=".csv,.tsv,.txt,.xlsx"></div>'
      + '<div><label class="k">Cara simpan</label><br><select class="in" id="sdMode"><option value="replace">Ganti seluruh data PO</option><option value="merge">Timpa tanggal yang sama saja</option></select></div>'
      + '<button class="b p" id="sdApply" disabled>Terapkan</button><button class="b s" id="sdCancel">Tutup</button></div>'
      + '<div id="sdImpS" class="note" style="padding:5px 0 0"></div></div>');
    if (!hasD) h += '<div class="sd-card"><div class="note" style="padding:10px;text-align:center">Belum ada data PO.' + (A ? ' Tempel tabel dari Excel / unggah CSV, atau tambahkan kolom tanggal lalu isi angkanya.' : '') + '</div></div>';
    else {
      h += '<div class="sd-wrap"><table class="sd-tb"><thead><tr><th rowspan="2">PLU</th><th rowspan="2">DESKRIPSI</th><th colspan="' + cols.length + '">PO JALAN</th><th rowspan="2" class="g">TOTAL</th></tr><tr>'
        + cols.map(d => A ? '<th class="sd-dt" data-d="' + d + '" title="Klik untuk mengganti tanggal"><span class="sd-dl">' + dm(d) + '</span><b class="sd-x" data-del="' + d + '" title="Hapus kolom ini">×</b></th>' : '<th>' + dm(d) + '</th>').join('') + '</tr></thead><tbody>'
        + act.map(i => '<tr class="' + (i.core ? 'core' : (i.discontinue ? 'disc' : '')) + '"><td class="l">' + E(i.plu_dc) + '</td><td class="l">' + E(i.deskripsi) + '</td>'
          + cols.map(d => { const v = poQ(d, i.plu_dc); return A ? '<td><input class="sd-c" inputmode="numeric" placeholder="-" data-p="' + E(i.plu_dc) + '" data-d="' + d + '" value="' + (v ? v : '') + '"></td>' : '<td>' + (v ? n0(v) : '-') + '</td>'; }).join('')
          + '<td class="sd-rt" data-p="' + E(i.plu_dc) + '" style="font-weight:700"></td></tr>').join('')
        + '<tr class="tot"><td class="l" colspan="2">Grand Total</td>' + cols.map(d => '<td class="sd-ct" data-d="' + d + '"></td>').join('') + '<td id="sdGT"></td></tr>'
        + '</tbody></table></div><div class="sd-leg"><span><i class="sd-sw g"></i>Item core</span><span><i class="sd-sw d"></i>Item discontinue</span></div>';
    }
    Q('#sdBody').innerHTML = h; if (hasD) { fillTotals(); bindDl('sdDl', dlPO); }
    if (!A) return;
    const body = Q('#sdBody'), imp = Q('#sdImp');
    Q('#sdOpenImp').onclick = () => { X.impOpen = !X.impOpen; imp.style.display = X.impOpen ? 'block' : 'none'; if (X.impOpen) Q('#sdTa').focus(); };
    Q('#sdCancel').onclick = () => { X.impOpen = false; X.imp = null; imp.style.display = 'none'; };
    Q('#sdAddB').onclick = addCol;
    Q('#sdTa').oninput = e => { const t = e.target.value; if (!t.trim()) { X.imp = null; Q('#sdApply').disabled = true; Q('#sdImpS').textContent = ''; return; } analyze(splitRows(t)); };
    Q('#sdPf').onchange = e => readPoFile(e.target.files[0]);
    Q('#sdApply').onclick = applyImp;
    // tempel blok tabel langsung ke sel angka -> dibuka di panel tempel (ditinjau dulu sebelum disimpan)
    body.onpaste = e => {
      const t = e.target; if (!t.classList || !t.classList.contains('sd-c')) return;
      const txt = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(txt.trim())) return;
      e.preventDefault(); X.impOpen = true; imp.style.display = 'block'; Q('#sdTa').value = txt; analyze(splitRows(txt)); imp.scrollIntoView({ block: 'nearest' });
    };
    body.onclick = async e => {
      const x = e.target.closest('.sd-x');
      if (x) {
        e.stopPropagation(); const d = x.dataset.del;
        const del = async () => {
          const r = await sbc().from('stokdcf_po').delete().eq('tgl', d); if (r.error) return msg('Gagal: ' + r.error.message, true);
          [...X.poM.keys()].forEach(k => { if (k.startsWith(d + '|')) X.poM.delete(k); }); paintPO();
        };
        const tx = 'Hapus kolom ' + dm(d) + ' beserta angkanya?';
        // confirm() bawaan diblokir di iframe Google Sites -> pakai dialog sendiri (pbConfirm di index.html)
        if (window.pbConfirm) window.pbConfirm(tx, () => del().catch(er => msg('Gagal: ' + er.message, true)), 'Hapus'); else if (confirm(tx)) del();
        return;
      }
      const th = e.target.closest('th.sd-dt');
      if (th && !e.target.classList.contains('sd-dh') && !Q('input.sd-dh', th)) {   // ubah judul jadi kolom tanggal; Enter/pilih tanggal = simpan, Esc = batal
        th.innerHTML = '<input type="date" class="sd-dh" value="' + th.dataset.d + '">';
        const inp = Q('input.sd-dh', th); inp.focus();
        inp.onkeydown = ev => { if (ev.key === 'Escape') paintPO(); };
        try { inp.showPicker(); } catch (er) { /* browser lama: ketik tanggal lalu Enter */ }
      }
    };
    body.onchange = async e => {
      const t = e.target;
      if (t.classList.contains('sd-dh')) {
        const old = t.closest('th').dataset.d, nw = t.value; if (!nw || nw === old) return;
        if (poCols().includes(nw)) { msg('Tanggal ' + dm(nw) + ' sudah ada', true); return paintPO(); }
        const r = await sbc().from('stokdcf_po').update({ tgl: nw }).eq('tgl', old); if (r.error) { msg('Gagal: ' + r.error.message, true); return paintPO(); }
        [...X.poM.keys()].forEach(k => { if (k.startsWith(old + '|')) { X.poM.set(nw + '|' + k.split('|')[1], X.poM.get(k)); X.poM.delete(k); } });
        msg('Tanggal diubah menjadi ' + dm(nw) + ' — kolom diurutkan otomatis'); return paintPO();   // poCols() selalu urut tanggal
      }
      if (!t.classList.contains('sd-c')) return;
      const v = num(t.value), d = t.dataset.d, p = t.dataset.p;
      if (isNaN(v)) { msg('Angka tidak valid', true); t.value = poQ(d, p) || ''; return; }
      const r = await sbc().from('stokdcf_po').upsert({ tgl: d, plu_dc: p, qty: v }, { onConflict: 'tgl,plu_dc' });
      if (r.error) { msg('Gagal menyimpan: ' + r.error.message, true); t.value = poQ(d, p) || ''; return; }
      X.poM.set(d + '|' + p, v); t.value = v ? v : ''; fillTotals();
    };
    body.addEventListener('focusin', e => { if (e.target.classList && e.target.classList.contains('sd-c')) e.target.select(); });
  }

  // ===== Sub halaman: Riwayat PO (tabel riwayat_po - tetap ada walau kolom tanggal di PO Jalan dihapus) =====
  const RW = { from: '', to: '', item: '', q: '', rows: [], view: [], run: 0 };
  const isoD = d => d.toISOString().slice(0, 10), dmy4 = d => d.split('-').reverse().join('/');
  function paintRiw() {
    if (!RW.from) { const t = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) + 'T00:00:00Z'); RW.from = isoD(new Date(+t - 30 * 864e5)); RW.to = isoD(new Date(+t + 30 * 864e5)); }
    Q('#sdBody').innerHTML = head('truck', 'RIWAYAT PO TAKAKI', 'PO per tanggal kirim · satuan CTN · tetap tersimpan walau kolomnya dihapus di PO Jalan')
      + '<div class="sd-card"><div class="sd-row"><div><label class="k">Dari tanggal kirim</label><br><input type="date" class="in" id="rwA" style="width:150px" value="' + RW.from + '"></div>'
      + '<div><label class="k">Sampai tanggal</label><br><input type="date" class="in" id="rwB" style="width:150px" value="' + RW.to + '"></div>'
      + '<div><label class="k">Item</label><br><select class="in" id="rwItem" style="width:220px"><option value="">Semua item</option></select></div>'
      + '<div><label class="k">Cari</label><br><input type="search" class="in" id="rwQ" style="width:200px" placeholder="PLU / deskripsi / tanggal" value="' + E(RW.q) + '"></div>'
      + '<button class="b p" id="rwDl" disabled>' + ic('down') + ' Download Excel</button><span class="note" id="rwInfo" style="padding:0 0 4px"></span></div></div><div id="rwOut"></div>';
    Q('#rwQ').oninput = e => { RW.q = e.target.value; showRiw(); };
    Q('#sdBody').onchange = e => {
      if (e.target.id === 'rwItem') { RW.item = e.target.value; return showRiw(); }
      if (e.target.id !== 'rwA' && e.target.id !== 'rwB') return;
      const a = Q('#rwA').value, b = Q('#rwB').value; if (!a || !b) return;
      if (a > b) return msg('Tanggal awal tidak boleh setelah tanggal akhir', true);
      RW.from = a; RW.to = b; loadRiw();
    };
    Q('#sdBody').onclick = e => {
      if (e.target.closest('#rwDl')) return dlRiw().catch(er => msg('Gagal membuat Excel: ' + er.message, true));
      const x = e.target.closest('.sd-x'); if (!x) return;
      const d = x.dataset.del, del = async () => {
        const r = await sbc().from('riwayat_po').delete().eq('tgl', d); if (r.error) return msg('Gagal: ' + r.error.message, true);
        msg('Riwayat tanggal ' + dmy4(d) + ' dihapus'); loadRiw();
      };
      const tx = 'Hapus SEMUA riwayat PO tanggal kirim ' + dmy4(d) + '? Tidak bisa dikembalikan.';
      if (window.pbConfirm) window.pbConfirm(tx, () => del().catch(er => msg('Gagal: ' + er.message, true)), 'Hapus'); else if (confirm(tx)) del();
    };
    loadRiw();
  }
  async function loadRiw() {
    const run = ++RW.run, out = Q('#rwOut'); if (!out) return;
    out.innerHTML = '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat riwayat…</div></div>';
    Q('#rwDl').disabled = true; Q('#rwInfo').textContent = ''; RW.rows = []; RW.view = [];
    try {
      const rows = [];
      for (let i = 0; ; i += 1000) {   // Supabase membatasi 1000 baris per permintaan
        const part = must(await sbc().from('riwayat_po').select('tgl,plu_cust,plu_dc,deskripsi,qty').gte('tgl', RW.from).lte('tgl', RW.to).order('tgl').order('plu_dc').range(i, i + 999));
        rows.push(...part); if (part.length < 1000) break;
      }
      if (run !== RW.run || !Q('#rwOut')) return;
      const urut = new Map(ordered().map((it, i) => [it.plu_dc, i])), u = r => urut.has(r.plu_dc) ? urut.get(r.plu_dc) : 1e9;
      RW.rows = rows.sort((a, b) => a.tgl.localeCompare(b.tgl) || u(a) - u(b));   // urutan item sama dengan PO Jalan
      const items = new Map(RW.rows.slice().sort((a, b) => u(a) - u(b)).map(r => [r.plu_dc, r.deskripsi]));
      if (RW.item && !items.has(RW.item)) RW.item = '';
      Q('#rwItem').innerHTML = '<option value="">Semua item</option>' + [...items].map(([p, d]) => '<option value="' + E(p) + '"' + (p === RW.item ? ' selected' : '') + '>' + E(d) + '</option>').join('');
      showRiw();
    } catch (e) {
      if (run !== RW.run || !Q('#rwOut')) return;
      const belum = /riwayat_po/.test(e.message) && /(schema cache|does not exist|not find)/i.test(e.message);
      Q('#rwOut').innerHTML = '<div class="sd-card"><div class="note sd-er" style="padding:10px;text-align:center">' + (belum ? 'Tabel riwayat belum dibuat. Jalankan migrasi-riwayat-po.sql di Supabase > SQL Editor.' : 'Gagal memuat riwayat: ' + E(e.message)) + '</div></div>';
    }
  }
  // gambar tabel sesuai filter (tanpa mengambil ulang dari database)
  function showRiw() {
    if (!Q('#rwOut')) return;
    const q = RW.q.trim().toLowerCase();
    const rows = RW.view = RW.rows.filter(r => (!RW.item || r.plu_dc === RW.item)
      && (!q || (dmy4(r.tgl) + ' ' + r.plu_cust + ' ' + r.plu_dc + ' ' + r.deskripsi).toLowerCase().includes(q)));
    const tot = rows.reduce((a, r) => a + Number(r.qty), 0), A = adm();
    Q('#rwInfo').textContent = rows.length ? rows.length + ' baris · total ' + n0(tot) + ' ctn' : '';
    Q('#rwDl').disabled = !rows.length;
    if (!rows.length) { Q('#rwOut').innerHTML = '<div class="sd-card"><div class="note" style="padding:10px;text-align:center">' + (RW.rows.length ? 'Tidak ada yang cocok dengan filter.' : 'Tidak ada PO pada rentang tanggal ini.') + '</div></div>'; return; }
      Q('#rwOut').innerHTML = '<div class="sd-wrap"><table class="sd-tb"><thead><tr><th>TGL KIRIM</th><th>PLU CUST</th><th>PLU</th><th>DESKRIPSI</th><th>CTN</th></tr></thead><tbody>'
        + rows.map((r, i) => {
          const baru = !i || rows[i - 1].tgl !== r.tgl;
          const g = baru && i ? 'border-top:2px solid #3730a3;' : '', td = (v, c, st) => '<td' + (c ? ' class="' + c + '"' : '') + ' style="' + g + (st || '') + '">' + v + '</td>';
          return '<tr>' + td(dmy4(r.tgl) + (A && baru ? ' <b class="sd-x" data-del="' + r.tgl + '" title="Hapus riwayat tanggal ini" style="cursor:pointer;color:#b91c1c;padding-left:6px">×</b>' : ''), 'l')
            + td(E(r.plu_cust), 'l') + td(E(r.plu_dc), 'l') + td(E(r.deskripsi), 'l') + td(n0(Number(r.qty)), '', 'text-align:right') + '</tr>';
        }).join('')
        + '<tr class="tot"><td class="l" colspan="4">Grand Total</td><td style="text-align:right">' + n0(tot) + '</td></tr></tbody></table></div>';
  }
  async function dlRiw() {
    const rows = RW.view; if (!rows.length) return;
    await xlsxSave([{ name: 'Riwayat PO', head: ['TGL KIRIM', 'PLU CUST', 'PLU', 'DESKRIPSI', 'CTN'],
      rows: rows.map(r => ({ v: [new Date(r.tgl + 'T00:00:00Z'), r.plu_cust, r.plu_dc, r.deskripsi, Number(r.qty)] })) }],
      'Riwayat PO ' + dmy4(RW.from).replace(/\//g, '.') + ' sd ' + dmy4(RW.to).replace(/\//g, '.') + '.xlsx');
  }

  // ---------------- pemasangan menu ----------------
  async function start() {
    S.hid = null;   // pengaturan PO TAKAKI dibaca ulang
    const run = ++X.run, body = Q('#sdBody'); if (body) body.innerHTML = '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat Stock DCF…</div></div>';
    try {
      await loadAll(); if (run !== X.run) return;
      X.pbState = 'load'; shell(); paint();
      loadPB(run).then(() => { if (run === X.run && X.tab === 'stok' && Q('#sdSeg')) paint(); });
    } catch (e) { shell(); Q('#sdBody').innerHTML = '<div class="card empty" style="color:#b00020;margin-top:12px">Gagal memuat: ' + E(e.message) + '<br><span class="note">Pastikan <b>migrasi-stok-dcf.sql</b> sudah dijalankan di Supabase.</span></div>'; }
  }
  function mount() {
    const navs = document.querySelectorAll('nav .nb'); if (!navs.length || Q('#nbSD')) return;
    const b = document.createElement('button'); b.className = 'nb'; b.id = 'nbSD'; b.style.display = 'none';
    b.innerHTML = '<span class="ni"><svg class="ic o" aria-hidden="true"><use href="#i-warehouse"/></svg></span><span class="nt">Stock DCF</span>';
    navs[navs.length - 1].after(b);
    const v = document.createElement('div'); v.id = 'vStokDcf'; v.style.display = 'none'; Q('main .wrap').appendChild(v);
    VID.sdcf = '#vStokDcf';
    const av = window.applyView; window.applyView = function (x) { av(x); b.classList.toggle('on', x === 'sdcf'); };
    b.onclick = e => { e.stopPropagation(); window.showView('sdcf'); if (!X.ready) start(); else { if (!Q('#sdSeg')) shell(); paint(); } };
    // menu PO TAKAKI (di kanan Stock DCF); isi halaman ada di pb-potakaki.js
    const b2 = document.createElement('button'); b2.className = 'nb'; b2.id = 'nbPT'; b2.style.display = 'none';
    b2.innerHTML = '<span class="ni"><svg class="ic o" aria-hidden="true"><use href="#i-truck"/></svg></span><span class="nt">PO TAKAKI</span>';
    b.after(b2);
    const v2 = document.createElement('div'); v2.id = 'vPoTakaki'; v2.style.display = 'none'; Q('main .wrap').appendChild(v2);
    VID.potakaki = '#vPoTakaki';
    const av2 = window.applyView; window.applyView = function (x) { av2(x); b2.classList.toggle('on', x === 'potakaki'); };
    b2.onclick = e => { e.stopPropagation(); if (!adm()) return; window.showView('potakaki'); if (window.PBPOTAKAKI) window.PBPOTAKAKI.open(); };   // hanya administrator
    setInterval(() => { const d = gD(), ok = !!(d && d.user && gTok()); b.style.display = ok ? '' : 'none'; const isA = ok && adm(); b2.style.display = isA ? '' : 'none'; if (!isA && v2.style.display !== 'none') window.showView('lap'); if (!ok && X.ready) X.ready = false; }, 1200);
  }
  document.addEventListener('click', () => document.querySelectorAll('#vStokDcf .dl-menu.on').forEach(m => m.classList.remove('on')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  // Est. STOCK h-1 jadwal kirim minggu depan (mis. 15 Nov) per PLU DC -> dipakai tabel Stock-DC vs PB di Rekap Cabang
  let estP = null;   // beberapa halaman (Rekap Cabang, Simulasi) minta bersamaan -> satu permintaan saja
  function est15(force) {
    if (!estP) estP = est15Run(force).finally(() => { estP = null; });
    return estP;
  }
  async function est15Run(force) {
    if (force || !X.ready) await loadAll();
    if (X.pbState === 'load' && X.pbP) await X.pbP;                                  // PB sedang dimuat halaman lain: tunggu
    if (X.pbState !== 'ok' || !X.pbAt || Date.now() - X.pbAt > (force ? 30000 : 180000)) await loadPB(++X.run);   // PB dipakai ulang selama 3 menit
    if (X.pbState !== 'ok') throw new Error(X.pbErr || 'PB belum termuat');
    const C = calcStok(), map = {}, byD = {};
    C.rows.forEach(r => { const o = { est: r.est2, ds: r.i.deskripsi, plu: String(r.i.plu_dc).trim() }; map[String(r.i.plu_dc).trim()] = o; byD[norm(r.i.deskripsi)] = o; });
    C.rows.forEach(r => { const o = map[String(r.i.plu_dc).trim()]; o.now = r.qty; o.est3 = r.est3; byD[norm(r.i.deskripsi)].now = r.qty; byD[norm(r.i.deskripsi)].est3 = r.est3; });
    // stok awal per tanggal: snap = STOCK Data Exp Date, d2 = Est. STOCK h-1 minggu depan (mis. 15 Nov), d3 = Est. STOCK berikutnya (mis. 22 Nov)
    return { date: addD(C.to, 1), label: 'Est. STOCK ' + dmm(addD(C.to, 1)), snap: X.snap, d3: addD(C.to2, 1), map, byD };
  }
  window.PBSTOKDCF = { groupED, est15, X, start, parseED, parsePORows, paintStok, paintPO, paintED, paintSet, paint, shell, calcStok };
})();
