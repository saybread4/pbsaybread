/* PB SAY BREAD - "PB (Minggu Berjalan)" dan "History PB".
   Database: migrasi-pb-berjalan.sql (pb_snapshot, get_data_berjalan, simpan_berjalan, get_history_master).
   - PB (Minggu Berjalan) memakai halaman yang sama dengan PB (Minggu Depan); isinya data beku saat PB disimpan ke History.
   - History PB dikelompokkan per bulan dan minggu (Minggu 1 = Senin pertama di bulan itu). */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 1 });
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const pd = s => new Date(s + 'T00:00:00Z');
  const fdm = s => s ? pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()] : '';
  const addD = (s, n) => { const d = pd(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const periode = m => fdm(m) + ' – ' + fdm(addD(m, 5)) + ' ' + pd(addD(m, 5)).getUTCFullYear();
  const mingguKe = m => Math.ceil(pd(m).getUTCDate() / 7);
  const bulan = m => BLN[pd(m).getUTCMonth()] + ' ' + pd(m).getUTCFullYear();
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const msg = (m, err) => { if (window.toast) window.toast(m, err); };
  const call = (fn, a, ok, er) => window.PBAPI.call(fn, a, ok, er || (e => msg(String((e && e.message) || e), true)));
  const ic = n => '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const icb = n => '<svg class="ic o" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const LOAD = '<div class="card empty"><span class="spin"></span><div>Memuat…</div></div>';

  let INFO = null;
  // sel = minggu yang dipilih (boleh lebih dari satu), data = isi tiap minggu yang sudah dimuat
  const HIS = { sel: new Set(), bln: new Set(), dd: false, data: {}, q: '', lim: 300, busy: false };

  function css() {
    if (Q('#hvCss')) return;
    const s = document.createElement('style'); s.id = 'hvCss';
    s.textContent = `
body.mode-run #bKosong,body.mode-run #kBtn,body.mode-run #bAddMan,body.mode-run #pmMenu,body.mode-run #bFill,body.mode-run #zwarn,body.mode-run #noBas,body.mode-run #out .del{display:none!important}
body.mode-run.run-empty #vLap>.card,body.mode-run.run-empty #sum,body.mode-run.run-empty #sumTop{display:none!important}
.hpil{position:relative;z-index:20}
.hbaris{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.hdd{position:relative}
.hdd>button{display:flex;align-items:center;gap:6px;height:29px;max-width:280px;border:1px solid #c7d2fe;background:#fff;border-radius:8px;padding:0 9px;cursor:pointer;font-size:12px;font-weight:800;color:#312e81}
.hdd>button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hdd .ic{width:13px;height:13px;flex:none}
.hddp{display:none;position:absolute;left:0;top:33px;z-index:30;min-width:250px;background:#fff;border:1px solid var(--bd);border-radius:10px;box-shadow:0 14px 34px rgba(13,20,48,.18);padding:4px}
.hdd.open .hddp{display:block}
.hddl{max-height:260px;overflow:auto}
.hdr{display:flex;align-items:center;gap:6px;border-radius:7px;padding:0 4px}
.hdr:hover{background:#f1f5f9}
.hdr label{flex:1;display:flex;align-items:center;gap:8px;margin:0;padding:6px 4px;cursor:pointer;font-size:12.5px;font-weight:700;color:#1e293b;letter-spacing:0;text-transform:none}
.hdr label input{width:14px;height:14px;margin:0;accent-color:#4f46e5}
.hdr label small{margin-left:auto;font-weight:400;font-size:11px;color:#64748b}
.hdr button{border:1px solid var(--bd);background:#fff;border-radius:6px;width:27px;height:24px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#4f46e5}
.hmon{display:flex;flex-wrap:wrap;gap:3px;align-items:center;border:1px solid var(--bd);border-radius:8px;padding:2px}
.hmon button{border:1px solid var(--bd);background:#fff;border-radius:6px;padding:2px 7px;cursor:pointer;font-size:11px;line-height:17px;font-weight:600;color:#312e81;white-space:nowrap}
.hmon button.on{background:#4f46e5;border-color:#4f46e5;color:#fff}
.hmon button.hm{border:0;background:transparent;font-weight:800;padding:2px 4px}
.hmon button.hd{border:0;padding:2px 5px;display:flex;align-items:center;height:21px}
.hmon button.hd .ic{width:13px;height:13px}
.hsel{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:7px;font-size:11.5px;color:#64748b}
.hsel button{border:0;background:none;padding:0;cursor:pointer;font-size:11.5px;font-weight:700;color:#4f46e5;text-decoration:underline}
.hv-wrap{overflow:auto;max-height:68vh;border:1px solid var(--bd);border-radius:10px;margin-top:8px}
.hv{width:100%;border-collapse:collapse;font-size:12px}
.hv th{position:sticky;top:0;background:#f1f5f9;color:#1e293b!important;text-align:left;padding:6px 8px;font-size:11px}
.hv td{padding:3px 8px;border-top:1px solid #eef2f7;white-space:nowrap}
.hvnote{margin:6px 0;padding:6px 10px;border-radius:9px;font-size:12px;background:#eff6ff;color:#1e3a8a}
.hvbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}
.hvbar .in{height:30px;padding:2px 8px;font-size:12.5px;max-width:260px}`;
    document.head.appendChild(s);
  }

  /* ---------- pindah antara minggu depan dan minggu berjalan ---------- */
  function setMode(m) {
    if ((window.PBMODE || 'next') === m) return false;
    clearTimeout(sv);
    if (PEND.size) flush();   // disimpan dulu ke minggu yang sedang dibuka
    window.PBMODE = m;
    document.body.classList.toggle('mode-run', m === 'run');
    document.body.classList.remove('run-empty');
    Q('#out').innerHTML = LOAD; Q('#sum').style.display = 'none';
    loadData(false);
    return true;
  }
  function tandaiRun() {
    Q('#nbRun').classList.add('on'); Q('#nbL').classList.remove('on');
    const T = Q('#pgT'); if (T) T.textContent = 'PB Berjalan';
    document.title = 'PB Berjalan — PB SAY BREAD';
  }

  /* ---------- History PB ---------- */
  function kolom(rows) {   // data History dalam susunan kolom Download Master (dipakai bila file Master tidak ada)
    const head = ['Kode', 'Toko', 'Desc', 'Cabang', 'Jadwal Kirim', 'Zona', 'PB (Ctn)', 'KETR'].map(v => ({ v: v }));
    return [head].concat(rows.map(r => [r[2], r[3], r[6], r[1], r[8], r[5], r[7], r[10]].map(v => ({ v: v }))));
  }
  const pekan = () => ((INFO && INFO.weeks) || []).map(w => w.minggu).sort();
  const bulanKey = m => m.slice(0, 7);
  const dipilih = () => pekan().filter(m => HIS.sel.has(m));
  const siap = list => list.every(m => HIS.data[m]);
  const label = m => { const a = pd(m), b = pd(addD(m, 5)); return 'M' + mingguKe(m) + ' · ' + (a.getUTCMonth() === b.getUTCMonth() ? a.getUTCDate() + '–' + b.getUTCDate() : fdm(m) + '–' + fdm(addD(m, 5))); };
  const sumber = m => { const d = HIS.data[m]; return d.master ? d.master.rows : kolom(d.rows || []); };

  /* gabungan baris beberapa minggu; kolom dicocokkan menurut nama judulnya */
  function gabung(list) {
    if (!list.length) return [[]];
    const head = sumber(list[0])[0], out = [head];
    list.forEach(m => {
      const src = sumber(m), idx = head.map(h => src[0].findIndex(x => x.v === h.v));
      for (let r = 1; r < src.length; r++) out.push(idx.map(i => src[r][i] || { v: '' }));
    });
    return out;
  }
  function tabel() {
    const src = gabung(dipilih()), q = HIS.q.trim().toUpperCase();
    const list = src.slice(1).filter(c => !q || c.map(x => x.v).join(' ').toUpperCase().includes(q)), show = list.slice(0, HIS.lim);
    return '<div class="cnt">' + n0(list.length) + ' baris</div><div class="hv-wrap"><table class="hv"><thead><tr>' + src[0].map(c => '<th>' + E(c.v) + '</th>').join('') + '</tr></thead><tbody>'
      + show.map(r => '<tr>' + r.map(c => '<td' + (c.bg ? ' style="background:' + E(c.bg) + '"' : '') + '>' + E(c.v) + '</td>').join('') + '</tr>').join('')
      + '</tbody></table></div>' + (list.length > show.length ? '<div class="hvbar"><button type="button" class="b s" id="hsMore">Tampilkan lebih banyak (' + n0(list.length - show.length) + ' baris lagi)</button></div>' : '');
  }
  function renderHis() {
    const el = Q('#vHist'); if (!el) return;
    if (!INFO) { el.innerHTML = '<div class="card">' + LOAD + '</div>'; return; }
    const W = INFO.weeks || [];
    if (!W.length) { el.innerHTML = '<div class="card"><div class="hvnote">Belum ada Riwayat PB. Simpan lewat <b>Setting &gt; Riwayat PB</b>.</div></div>'; return; }
    const grup = {}; pekan().forEach(m => (grup[bulanKey(m)] = grup[bulanKey(m)] || []).push(m));
    const keys = Object.keys(grup).sort().reverse(), pilihan = keys.filter(k => HIS.bln.has(k));
    const nama = k => bulan(grup[k][0]);
    const judulDd = !pilihan.length ? 'Pilih bulan' : pilihan.length <= 2 ? pilihan.slice().reverse().map(nama).join(', ') : pilihan.length + ' bulan dipilih';
    const dd = '<div class="hdd' + (HIS.dd ? ' open' : '') + '"><button type="button" id="hsDd" aria-expanded="' + HIS.dd + '">' + ic('cal') + '<span>' + E(judulDd) + '</span>' + ic('chev') + '</button><div class="hddp"><div class="hddl">'
      + keys.map(k => '<div class="hdr"><label><input type="checkbox" data-bln="' + k + '"' + (HIS.bln.has(k) ? ' checked' : '') + '>' + E(nama(k)) + '<small>' + grup[k].length + ' minggu</small></label>'
        + '<button type="button" data-dlb="' + k + '" title="Download ' + E(nama(k)) + '" aria-label="Download ' + E(nama(k)) + '">' + ic('down') + '</button></div>').join('') + '</div></div></div>';
    const kotak = pilihan.map(k => '<div class="hmon"><button type="button" class="hm" data-bm="' + k + '" title="Pilih / lepas semua minggu ' + E(nama(k)) + '">' + E(nama(k)) + '</button>'
      + grup[k].map(m => '<button type="button" data-wk="' + E(m) + '"' + (HIS.sel.has(m) ? ' class="on"' : '') + ' title="Kirim ' + E(periode(m)) + '">' + E(label(m)) + '</button>').join('')
      + '<button type="button" class="hd" data-dlb="' + k + '" title="Download ' + E(nama(k)) + '" aria-label="Download ' + E(nama(k)) + '">' + ic('down') + '</button></div>').join('');
    const sel = dipilih(), ok = siap(sel), semuaMaster = ok && sel.every(m => HIS.data[m].master);
    const judul = !sel.length ? 'Belum ada minggu dipilih' : sel.length === 1 ? bulan(sel[0]) + ' · Minggu ' + mingguKe(sel[0]) + ' · periode kirim ' + periode(sel[0])
      : sel.length + ' minggu dipilih · kirim ' + fdm(sel[0]) + ' – ' + fdm(addD(sel[sel.length - 1], 5)) + ' ' + pd(addD(sel[sel.length - 1], 5)).getUTCFullYear();
    const catatan = semuaMaster ? 'Isi sheet PB dari file Download Master yang disimpan. Revisi sesudahnya tidak mengubah file ini.'
      : (adm() ? 'Sebagian atau semua minggu belum punya file Download Master; ditampilkan data History.' : 'Data History PB.');
    el.innerHTML = '<div class="card hpil"><div class="hbaris">' + dd + kotak + '</div><div class="hsel"><span>Pilih bulan di dropdown (boleh lebih dari satu), lalu klik minggu untuk menambah atau melepas.</span>'
      + '<button type="button" id="hsAll">Pilih semua</button><button type="button" id="hsNone">Hapus pilihan</button></div></div>'
      + '<div class="card" style="margin-top:12px"><div style="font-weight:700">' + E(judul) + '</div>'
      + (!sel.length ? '' : !ok ? LOAD : '<div class="hvnote">' + catatan + '</div>'
        + '<div class="hvbar"><input class="in" id="hsQ" placeholder="Cari kode / toko / zona / item…" value="' + E(HIS.q) + '"><span style="flex:1"></span>'
        + '<button type="button" class="b p" id="hsDl">' + ic('down') + (sel.length > 1 ? 'Download Excel (' + sel.length + ' minggu)' : semuaMaster ? 'Download Excel (Master)' : 'Download CSV') + '</button></div><div id="hsTb">' + tabel() + '</div>') + '</div>';
  }

  /* isi satu minggu: file Master (admin) atau data History; disimpan agar tidak diunduh ulang */
  const minta = (fn, m) => new Promise((ok, no) => window.PBAPI.call(fn, [m], ok, no));
  async function ambil(m) {
    if (HIS.data[m]) return;
    const store = HIS.data;
    if (adm()) {
      try { const f = await minta('getHistoryMaster', m); if (f) { store[m] = { master: f }; return; } }
      catch (e) { msg(String((e && e.message) || e), true); }
    }
    const r = await minta('getHistory', m); store[m] = { rows: r || [] };
  }
  async function muat(list) { for (const m of list) await ambil(m); }
  async function tampil() {
    HIS.lim = 300; renderHis();
    const list = dipilih(); if (siap(list)) return;
    try { await muat(list); } catch (e) { msg(String((e && e.message) || e), true); return; }
    renderHis();
  }
  function loadHis() {
    HIS.data = {}; renderHis();
    call('getHistoryMinggu', [], r => {
      INFO = r; const W = pekan();
      HIS.sel = new Set(W.filter(m => HIS.sel.has(m)));
      if (!HIS.sel.size && W.length) HIS.sel.add(W[W.length - 1]);
      HIS.bln = new Set(dipilih().map(bulanKey)); HIS.dd = false;
      tampil();
    });
  }
  function simpan(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const b64u8 = b => { const bin = atob(b), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
  /* satu minggu: file aslinya. Beberapa minggu: satu file Excel, satu sheet per minggu */
  async function unduh(list, nama) {
    if (HIS.busy || !list.length) return;
    HIS.busy = true;
    try {
      if (!siap(list)) msg('Menyiapkan file…');
      await muat(list);
      const d1 = HIS.data[list[0]];
      if (list.length === 1 && d1.master) return simpan(new Blob([b64u8(d1.master.b64)], { type: XLSX_MIME }), 'Alokasi Dough Per Toko ' + periode(list[0]) + '.xlsx');
      if (list.length === 1 && !nama) {
        const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        return simpan(new Blob(['\ufeff' + kolom(d1.rows || []).map(r => r.map(c => q(c.v)).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'History_PB_' + list[0] + '.csv');
      }
      const EJ = await new Promise((ok, no) => window.PBAPI.call('excelJS', [], ok, no)), out = new EJ.Workbook();
      for (const m of list) {
        const d = HIS.data[m], sheet = fdm(m) + ' ' + pd(m).getUTCFullYear();
        const ws = out.addWorksheet(sheet);
        if (d.master) {   // salin sheet PB apa adanya (lebar kolom, warna, dan format ikut)
          const wb = new EJ.Workbook(); await wb.xlsx.load(b64u8(d.master.b64).buffer);
          const src = wb.worksheets[0].model;
          ws.model = Object.assign({}, src, { id: ws.id, name: sheet, mergeCells: src.merges });
        } else {
          kolom(d.rows || []).forEach(r => ws.addRow(r.map(c => c.v)));
          ws.getRow(1).font = { bold: true };
          [8, 28, 34, 14, 14, 8, 10, 30].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
        }
      }
      simpan(new Blob([await out.xlsx.writeBuffer()], { type: XLSX_MIME }), 'Alokasi Dough Per Toko ' + (nama || namaFile(list)) + '.xlsx');
    } catch (e) { msg(String((e && e.message) || e), true); }
    finally { HIS.busy = false; }
  }
  function namaFile(list) {
    const bl = [...new Set(list.map(bulanKey))];
    const penuh = bl.every(k => pekan().filter(m => bulanKey(m) === k).every(m => list.includes(m)));
    if (penuh) return bl.length === 1 ? bulan(list[0]) : bulan(list[0]) + ' - ' + bulan(list[list.length - 1]);
    return list.length + ' minggu (' + fdm(list[0]) + ' - ' + periode(list[list.length - 1]).split(' – ')[1] + ')';
  }

  const mingguBulan = k => pekan().filter(m => bulanKey(m) === k);
  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    /* klik di luar dropdown bulan menutupnya */
    if (HIS.dd && !e.target.closest('.hdd')) { HIS.dd = false; const o = Q('#vHist .hdd'); if (o) o.classList.remove('open'); }
    if (e.target.closest('#hsDd')) { HIS.dd = !HIS.dd; Q('#vHist .hdd').classList.toggle('open', HIS.dd); return; }
    const w = e.target.closest('[data-wk]');
    if (w) { const m = w.dataset.wk; if (!HIS.sel.delete(m)) HIS.sel.add(m); return tampil(); }
    const b = e.target.closest('[data-bm]');
    if (b) {
      const ws = mingguBulan(b.dataset.bm), semua = ws.every(m => HIS.sel.has(m));
      ws.forEach(m => (semua ? HIS.sel.delete(m) : HIS.sel.add(m))); return tampil();
    }
    const dl = e.target.closest('[data-dlb]');
    if (dl) { const ws = mingguBulan(dl.dataset.dlb); return unduh(ws, bulan(ws[0])); }
    if (e.target.closest('#hsAll')) { HIS.sel = new Set(pekan()); HIS.bln = new Set(pekan().map(bulanKey)); return tampil(); }
    if (e.target.closest('#hsNone')) { HIS.sel.clear(); HIS.bln.clear(); return tampil(); }
    if (e.target.closest('#hsDl')) return unduh(dipilih());
    if (e.target.closest('#hsMore')) { HIS.lim += 300; Q('#hsTb').innerHTML = tabel(); }
  });
  /* centang bulan di dropdown: semua minggunya ikut terpilih / dilepas */
  document.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.bln; if (!k || !e.target.closest('#vHist')) return;
    const on = e.target.checked;
    HIS.bln[on ? 'add' : 'delete'](k);
    mingguBulan(k).forEach(m => (on ? HIS.sel.add(m) : HIS.sel.delete(m)));
    tampil();
  });
  document.addEventListener('input', e => { if (e.target.id === 'hsQ') { HIS.q = e.target.value; HIS.lim = 300; Q('#hsTb').innerHTML = tabel(); } });
  window.PBHistory = { reload: () => { INFO = null; HIS.data = {}; } };

  /* ---------- pemasangan ---------- */
  /* satu tombol PB Manual -> menu Tambah / Kelola. Menu ditaruh di body agar tidak terpotong toolbar */
  function menuManual() {
    const b = Q('#bAddMan'); if (!b || Q('#pmMenu')) return;
    const m = document.createElement('div'); m.id = 'pmMenu'; m.setAttribute('role', 'menu');
    const item = (id, ico, t, s) => '<button type="button" role="menuitem" id="' + id + '"><span>' + ic(ico) + '</span><b>' + t + '<small>' + s + '</small></b></button>';
    m.innerHTML = item('pmAdd', 'plus', 'Tambah PB Manual', 'Toko / item di luar PB reguler') + item('bMan', 'pencil', 'Kelola PB Manual', 'Lihat, ubah, dan hapus data');
    document.body.appendChild(m);
    const tutup = () => { m.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); };
    b.onclick = e => {
      e.stopPropagation(); if (m.classList.contains('on')) return tutup();
      m.classList.add('on'); b.setAttribute('aria-expanded', 'true');
      const r = b.getBoundingClientRect(), t = r.bottom + 6;
      m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8)) + 'px';
      m.style.top = (t + m.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - m.offsetHeight - 6) : t) + 'px';
    };
    Q('#pmAdd').onclick = () => { tutup(); const a = Q('#m_add'); if (a) a.click(); };
    Q('#bMan').onclick = () => { tutup(); window.showView('edit'); };
    document.addEventListener('click', e => { if (!m.contains(e.target)) tutup(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') tutup(); });
    window.addEventListener('scroll', tutup, true); window.addEventListener('resize', tutup);
  }
  function mount() {
    const nbL = Q('#nbL'), nbC = Q('#nbC'); if (!nbL || !nbC || Q('#nbRun')) return;
    css();
    const mk = (id, ico, txt, after) => { const b = document.createElement('button'); b.className = 'nb'; b.id = id; b.style.display = 'none'; b.innerHTML = '<span class="ni">' + icb(ico) + '</span><span class="nt">' + txt + '</span>'; after.after(b); return b; };
    const bRun = mk('nbRun', 'truck', 'PB Berjalan', nbL), bHis = mk('nbHS', 'inbox', 'Riwayat PB', nbC);
    const v = document.createElement('div'); v.id = 'vHist'; v.style.display = 'none'; Q('main .wrap').appendChild(v);
    VID.hist = '#vHist';
    const av = window.applyView;
    window.applyView = function (x) { av(x); bRun.classList.remove('on'); bHis.classList.toggle('on', x === 'hist'); };
    const sv0 = window.showView;
    window.showView = function (x) {
      if (x === 'run') {
        if (!gD()) return msg('Data masih dimuat, coba sebentar lagi', true);
        sv0('lap'); setMode('run'); tandaiRun(); return;
      }
      setMode('next'); sv0(x); if (x === 'hist') loadHis();
    };
    bRun.onclick = e => { e.stopPropagation(); window.showView('run'); };
    bHis.onclick = e => { e.stopPropagation(); window.showView('hist'); };
    nbL.onclick = e => { e.stopPropagation(); window.showView('lap'); };
    /* tombol PB Manual di halaman PB */
    const stat = Q('#vLap #stat');
    if (stat && !Q('#bAddMan')) stat.insertAdjacentHTML('beforebegin',
      '<button type="button" class="b pmb" id="bAddMan" aria-haspopup="menu" aria-expanded="false" title="Tambah atau kelola PB manual (toko/zona/item di luar PB reguler)">' + ic('plus') + 'PB Manual<span class="pmc" aria-hidden="true"></span></button>');
    menuManual();
    const ve = Q('#vEdit'); if (ve && !Q('#vEdit > .hback')) ve.insertAdjacentHTML('afterbegin', '<div class="hback" style="margin:0 0 6px"><button type="button" class="b s" id="bBack">← Kembali ke Input PB</button></div>');
    const bb = Q('#bBack'); if (bb) bb.onclick = () => window.showView('lap');
    setInterval(() => {
      const ok = !!(gD() && gD().user);
      bHis.style.display = bRun.style.display = ok ? '' : 'none';
      if (!ok) { INFO = null; window.PBMODE = 'next'; document.body.classList.remove('mode-run', 'run-empty'); }
      else if (window.PBMODE === 'run' && Q('#vLap') && !Q('#vLap').classList.contains('vh')) tandaiRun();
    }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
