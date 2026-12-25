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
  const HIS = { minggu: '', rows: null, master: null, q: '', lim: 300 };

  function css() {
    if (Q('#hvCss')) return;
    const s = document.createElement('style'); s.id = 'hvCss';
    s.textContent = `
body.mode-run #bKosong,body.mode-run #kBtn,body.mode-run #bAddMan,body.mode-run #pmMenu,body.mode-run #bFill,body.mode-run #zwarn,body.mode-run #noBas,body.mode-run #out .del{display:none!important}
body.mode-run.run-empty #vLap>.card,body.mode-run.run-empty #sum,body.mode-run.run-empty #sumTop{display:none!important}
.hmon{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px}
.hmon>b{min-width:130px;font-size:13px}
.hmon button{border:1px solid var(--bd);background:#fff;border-radius:10px;padding:5px 12px;cursor:pointer;text-align:left;font-size:12.5px;font-weight:700;color:#312e81}
.hmon button small{display:block;font-weight:400;font-size:10.5px;color:#64748b}
.hmon button.on{background:#eef2ff;border-color:#6366f1}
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
  function tabel() {
    const src = HIS.master ? HIS.master.rows : kolom(HIS.rows || []), q = HIS.q.trim().toUpperCase();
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
    const grup = {}; W.forEach(w => (grup[bulan(w.minggu)] = grup[bulan(w.minggu)] || []).unshift(w));
    const siap = HIS.rows !== null || HIS.master !== null;
    el.innerHTML = '<div class="card">' + Object.keys(grup).map(b => '<div class="hmon"><b>' + E(b) + '</b>' + grup[b].map(w =>
        '<button type="button" data-wk="' + E(w.minggu) + '"' + (w.minggu === HIS.minggu ? ' class="on"' : '') + '>Minggu ' + mingguKe(w.minggu) + '<small>Kirim ' + E(periode(w.minggu)) + '</small></button>').join('') + '</div>').join('') + '</div>'
      + '<div class="card" style="margin-top:12px"><div style="font-weight:700">' + E(bulan(HIS.minggu)) + ' · Minggu ' + mingguKe(HIS.minggu) + ' · periode kirim ' + E(periode(HIS.minggu)) + '</div>'
      + (!siap ? LOAD : (HIS.master ? '<div class="hvnote">Isi sheet PB dari file Download Master yang disimpan untuk minggu ini. Revisi sesudahnya tidak mengubah file ini.</div>'
          : '<div class="hvnote">' + (adm() ? 'File Download Master minggu ini belum tersimpan; ditampilkan data History.' : 'Data History PB minggu ini.') + '</div>')
        + '<div class="hvbar"><input class="in" id="hsQ" placeholder="Cari kode / toko / zona / item…" value="' + E(HIS.q) + '"><span style="flex:1"></span>'
        + '<button type="button" class="b p" id="hsDl">' + ic('down') + (HIS.master ? 'Download Excel (Master)' : 'Download CSV') + '</button></div><div id="hsTb">' + tabel() + '</div>') + '</div>';
  }
  function pilih(m) {
    HIS.minggu = m; HIS.rows = null; HIS.master = null; HIS.q = ''; HIS.lim = 300; renderHis();
    const data = () => call('getHistory', [m], r => { if (HIS.minggu !== m) return; HIS.rows = r || []; renderHis(); });
    if (!adm()) return data();
    call('getHistoryMaster', [m], f => { if (HIS.minggu !== m) return; if (!f) return data(); HIS.master = f; renderHis(); }, e => { msg(String((e && e.message) || e), true); data(); });
  }
  function loadHis() {
    renderHis();
    call('getHistoryMinggu', [], r => {
      INFO = r; const W = r.weeks || [];
      if (!W.length) return renderHis();
      pilih(W.some(w => w.minggu === HIS.minggu) ? HIS.minggu : W[0].minggu);
    });
  }
  function unduh() {
    let blob, name = 'History_PB_' + HIS.minggu;
    if (HIS.master) {
      const bin = atob(HIS.master.b64), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      blob = new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); name = 'Alokasi Dough Per Toko ' + periode(HIS.minggu) + '.xlsx';
    } else {
      const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      blob = new Blob(['\ufeff' + kolom(HIS.rows || []).map(r => r.map(c => q(c.v)).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }); name += '.csv';
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    const w = e.target.closest('[data-wk]'); if (w) return pilih(w.dataset.wk);
    if (e.target.closest('#hsDl')) return unduh();
    if (e.target.closest('#hsMore')) { HIS.lim += 300; Q('#hsTb').innerHTML = tabel(); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'hsQ') { HIS.q = e.target.value; HIS.lim = 300; Q('#hsTb').innerHTML = tabel(); } });
  window.PBHistory = { reload: () => { INFO = null; HIS.rows = null; HIS.master = null; } };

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
