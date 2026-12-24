/* PB SAY BREAD - "PB Berjalan" (revisi PB minggu berjalan) dan "History PB" (arsip PB minggu-minggu lalu).
   Tabel & fungsi: migrasi-history-pb.sql (pb_history, get_history_minggu, get_history, history_revisi, history_simpan, history_auto).
   - Revisi diaktifkan administrator di Setting > History PB. Hanya baris dengan jadwal kirim hari ini atau setelahnya yang bisa diubah.
   - History otomatis tersimpan saat minggu PB lewat / PB dikosongkan; administrator juga bisa menyimpan manual. */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const QA = (s, r) => [...(r || document).querySelectorAll(s)];
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 1 });
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const pd = s => new Date(s + 'T00:00:00Z');
  const fdm = s => s ? pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()] : '';
  const addD = (s, n) => { const d = pd(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const fmin = m => fdm(m) + ' – ' + fdm(addD(m, 6)) + ' ' + pd(addD(m, 6)).getUTCFullYear();
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const msg = (m, err) => { if (window.toast) window.toast(m, err); else alert(m); };
  const call = (fn, a, ok, er) => window.PBAPI.call(fn, a, ok, er || (e => msg(String((e && e.message) || e), true)));
  const ic = n => '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const icb = n => '<svg class="ic o" aria-hidden="true"><use href="#i-' + n + '"/></svg>';

  let INFO = null, INFO_AT = 0;
  const RUN = { rows: null, q: '', cab: '', lim: 300, dirty: new Map(), busy: false };
  const HIS = { rows: null, minggu: '', q: '', cab: '', lim: 300 };

  /* ---------- gaya ---------- */
  function css() {
    if (Q('#hvCss')) return;
    const s = document.createElement('style'); s.id = 'hvCss';
    s.textContent = `
.hseg{display:inline-flex;gap:2px;padding:3px;border-radius:11px;background:#eef2ff;margin:0 0 8px}
.hseg button{border:0;background:transparent;padding:5px 14px;border-radius:9px;font-size:12.5px;font-weight:700;color:#4338ca;cursor:pointer}
.hseg button.on{background:#fff;box-shadow:0 1px 4px rgba(67,56,202,.25)}
.hv-wrap{overflow:auto;max-height:68vh;border:1px solid var(--bd);border-radius:10px;margin-top:8px}
.hv{width:100%;border-collapse:collapse;font-size:12px}
.hv th{position:sticky;top:0;background:#f1f5f9;text-align:left;padding:6px 8px;font-size:10.5px;letter-spacing:.03em;z-index:1}
.hv td{padding:3px 8px;border-top:1px solid #eef2f7;white-space:nowrap}
.hv td.r,.hv th.r{text-align:right}
.hv input.hvi{width:70px;height:24px;text-align:right;padding:0 6px;border:1px solid #c7d2fe;border-radius:6px;font-size:12px}
.hv input.hvi.ch{background:#fef9c3;border-color:#eab308}
.hv tr.lk td{color:#94a3b8}
.hv .mb{display:inline-flex;align-items:center;gap:2px;margin-left:4px;font-size:10px;font-weight:700;color:#7c3aed;background:#f3e8ff;border-radius:6px;padding:0 5px}
.hvnote{margin:6px 0;padding:6px 10px;border-radius:9px;font-size:12px;background:#eff6ff;color:#1e3a8a}
.hvnote.w{background:#fef9c3;color:#713f12}.hvnote.r{background:#fef2f2;color:#991b1b}
.hvbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}
.hvbar .in{height:30px;padding:2px 8px;font-size:12.5px;max-width:260px}`;
    document.head.appendChild(s);
  }

  /* ---------- info minggu (revisi aktif? minggu apa saja?) ---------- */
  function loadInfo(force, cb) {
    if (!gD() || !gD().user) return cb && cb();
    if (!force && INFO && Date.now() - INFO_AT < 60000) return cb && cb();
    call('getHistoryMinggu', [], r => { INFO = r; INFO_AT = Date.now(); if (cb) cb(); }, () => { if (cb) cb(); });
  }
  const canEditRow = r => (adm() || (INFO && INFO.revisi)) && (!r[8] || r[8] >= (INFO ? INFO.today : '9999'));

  /* ---------- kontrol minggu depan / berjalan ---------- */
  const segHTML = a => '<div class="hseg"><button type="button" data-g="lap"' + (a === 'lap' ? ' class="on"' : '') + '>Minggu depan</button><button type="button" data-g="run"' + (a === 'run' ? ' class="on"' : '') + '>Minggu berjalan</button></div>';

  /* ---------- tabel umum ---------- */
  function filt(rows, st) {
    const q = st.q.trim().toUpperCase();
    return rows.filter(r => (!st.cab || r[1] === st.cab) && (!q || (r[2] + ' ' + r[3] + ' ' + r[4] + ' ' + r[5] + ' ' + r[6]).toUpperCase().includes(q)));
  }
  const cabOpts = (rows, v) => '<option value="">Semua cabang</option>' + [...new Set(rows.map(r => r[1]))].sort().map(c => '<option' + (c === v ? ' selected' : '') + '>' + E(c) + '</option>').join('');
  function tableHTML(list, st, editable) {
    const show = list.slice(0, st.lim);
    let h = '<div class="hv-wrap"><table class="hv"><thead><tr><th>CAB</th><th>KODE</th><th>TOKO</th><th>BAS</th><th>ZONA</th><th>DESKRIPSI</th><th>KIRIM</th><th class="r">PB_FINAL</th></tr></thead><tbody>';
    show.forEach(r => {
      const ed = editable && canEditRow(r), ds = st === RUN && RUN.dirty.has(r[0]), v = ds ? RUN.dirty.get(r[0]) : r[7];
      const man = r[9] === 'MANUAL' ? '<span class="mb" title="PB manual' + (r[10] ? ': ' + E(r[10]) : '') + '">' + icb('plus') + 'MANUAL</span>' : '';
      h += '<tr' + (editable && !ed ? ' class="lk"' : '') + '><td>' + E(r[1]) + '</td><td>' + E(r[2]) + '</td><td>' + E(r[3]) + man + '</td><td>' + E(r[4]) + '</td><td>' + E(r[5]) + '</td><td>' + E(r[6]) + '</td><td>' + (r[8] ? E(fdm(r[8])) : '-') + '</td><td class="r">'
        + (ed ? '<input class="hvi' + (ds ? ' ch' : '') + '" type="number" min="0" step="1" data-id="' + E(r[0]) + '" value="' + E(v) + '">' : n0(r[7])) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    if (list.length > show.length) h += '<div class="hvbar"><button type="button" class="b s" data-more="1">Tampilkan lebih banyak (' + n0(list.length - show.length) + ' baris lagi)</button></div>';
    return h;
  }

  /* ---------- halaman PB Berjalan ---------- */
  function renderRun() {
    const el = Q('#vRun'); if (!el) return;
    if (!INFO || !RUN.rows) { el.innerHTML = '<div class="card">' + segHTML('run') + '<div class="card empty"><span class="spin"></span><div>Memuat…</div></div></div>'; return; }
    const m = INFO.berjalan, on = adm() || INFO.revisi, list = filt(RUN.rows, RUN), tot = list.reduce((n, r) => n + (+r[7] || 0), 0);
    const hasRows = RUN.rows.length > 0;
    let note;
    if (!hasRows) note = '<div class="hvnote w">Belum ada data PB minggu berjalan di History. ' + (adm() ? 'Simpan lewat <b>Setting &gt; History PB &gt; Simpan sekarang</b>.' : 'Hubungi administrator.') + '</div>';
    else if (!on) note = '<div class="hvnote">Revisi PB berjalan belum diaktifkan administrator — tampilan hanya untuk melihat.</div>';
    else note = '<div class="hvnote">Revisi <b>aktif</b>. Hanya baris dengan jadwal kirim hari ini atau setelahnya yang bisa diubah (baris abu-abu sudah lewat).</div>';
    el.innerHTML = '<div class="card">' + segHTML('run')
      + '<div style="font-weight:700">PB minggu berjalan · ' + E(fmin(m)) + '</div>' + note
      + '<div class="hvbar"><select class="in" id="rnCab">' + cabOpts(RUN.rows, RUN.cab) + '</select><input class="in" id="rnQ" placeholder="Cari kode / toko / BAS / zona / item…" value="' + E(RUN.q) + '">'
      + '<span class="cnt">' + n0(list.length) + ' baris · ' + n0(tot) + ' ctn</span><span style="flex:1"></span>'
      + '<button type="button" class="b p" id="rnSave" disabled>Simpan revisi</button></div>'
      + '<div id="rnTb">' + tableHTML(list, RUN, true) + '</div></div>';
    updSave();
  }
  function updSave() { const b = Q('#rnSave'); if (b) { b.disabled = !RUN.dirty.size || RUN.busy; b.textContent = RUN.dirty.size ? 'Simpan revisi (' + RUN.dirty.size + ')' : 'Simpan revisi'; } }
  function loadRun(force) {
    loadInfo(force, () => {
      if (!INFO) return;
      if (RUN.rows && !force) return renderRun();
      renderRun();
      call('getHistory', [INFO.berjalan], r => { RUN.rows = r || []; RUN.dirty.clear(); renderRun(); });
    });
  }
  function saveRun() {
    if (!RUN.dirty.size || RUN.busy) return;
    RUN.busy = true; updSave();
    const items = [...RUN.dirty].map(([id, v]) => ({ id: id, v: v }));
    call('historyRevisi', [items], n => { RUN.busy = false; msg(n + ' baris PB direvisi'); loadRun(true); },
      e => { RUN.busy = false; updSave(); msg(String((e && e.message) || e), true); });
  }

  /* ---------- halaman History PB ---------- */
  function renderHis() {
    const el = Q('#vHist'); if (!el) return;
    if (!INFO) { el.innerHTML = '<div class="card"><div class="card empty"><span class="spin"></span><div>Memuat…</div></div></div>'; return; }
    const W = INFO.weeks || [];
    if (!W.length) { el.innerHTML = '<div class="card"><div class="hvnote w">Belum ada History PB. History tersimpan otomatis saat minggu PB lewat atau saat PB dikosongkan' + (adm() ? '; atau simpan manual di <b>Setting &gt; History PB</b>.' : '.') + '</div></div>'; return; }
    if (!HIS.minggu) HIS.minggu = W[0].minggu;
    const w = W.find(x => x.minggu === HIS.minggu) || W[0];
    const list = HIS.rows ? filt(HIS.rows, HIS) : [], tot = list.reduce((n, r) => n + (+r[7] || 0), 0);
    el.innerHTML = '<div class="card"><div class="hvbar" style="margin-top:0"><select class="in" id="hsWk">' + W.map(x => '<option value="' + E(x.minggu) + '"' + (x.minggu === HIS.minggu ? ' selected' : '') + '>' + E(fmin(x.minggu)) + '</option>').join('') + '</select>'
      + '<span class="cnt">Minggu ini: ' + n0(w.toko) + ' toko · ' + n0(w.total) + ' ctn</span></div>'
      + '<div class="hvbar"><select class="in" id="hsCab">' + cabOpts(HIS.rows || [], HIS.cab) + '</select><input class="in" id="hsQ" placeholder="Cari kode / toko / BAS / zona / item…" value="' + E(HIS.q) + '">'
      + '<span class="cnt">' + (HIS.rows ? n0(list.length) + ' baris · ' + n0(tot) + ' ctn' : '') + '</span><span style="flex:1"></span>'
      + '<select class="in" id="hsRg" title="Rentang unduhan" style="max-width:200px"><option value="1"' + (HIS.rg === '1' ? ' selected' : '') + '>Minggu ini saja</option><option value="4"' + (HIS.rg === '4' ? ' selected' : '') + '>4 minggu terakhir</option><option value="8"' + (!HIS.rg || HIS.rg === '8' ? ' selected' : '') + '>8 minggu (±2 bulan)</option><option value="13"' + (HIS.rg === '13' ? ' selected' : '') + '>13 minggu (±3 bulan)</option><option value="0"' + (HIS.rg === '0' ? ' selected' : '') + '>Semua minggu</option></select>'
      + '<button type="button" class="b s" id="hsCsv"' + (HIS.rows ? '' : ' disabled') + '>' + ic('filetext') + 'Download CSV</button></div>'
      + (HIS.rows ? '<div id="hsTb">' + tableHTML(list, HIS, false) + '</div>' : '<div class="card empty"><span class="spin"></span><div>Memuat…</div></div>') + '</div>';
  }
  function loadHis(force) {
    loadInfo(force, () => {
      if (!INFO) return;
      renderHis();
      if (!(INFO.weeks || []).length) return;
      const m = HIS.minggu || INFO.weeks[0].minggu; HIS.minggu = m;
      if (HIS.rows && !force && HIS.loaded === m) return;
      HIS.rows = null; renderHis();
      call('getHistory', [m], r => { HIS.rows = r || []; HIS.loaded = m; renderHis(); });
    });
  }
  /* unduh CSV: minggu terpilih, atau beberapa minggu terakhir (mengikuti filter cabang & pencarian) */
  const cache = {};
  function getWeek(m, ok, er) { if (cache[m]) return ok(cache[m]); call('getHistory', [m], r => { cache[m] = r || []; ok(cache[m]); }, er); }
  function csvHis() {
    const W = (INFO && INFO.weeks) || [], rg = HIS.rg == null ? '8' : HIS.rg, btn = Q('#hsCsv');
    let weeks;
    if (rg === '1') weeks = [HIS.minggu];
    else { const i0 = Math.max(0, W.findIndex(x => x.minggu === HIS.minggu)); weeks = W.slice(i0, rg === '0' ? undefined : i0 + (+rg)).map(x => x.minggu); }
    if (!weeks.length) return;
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', lines = [['MINGGU', 'CAB', 'KODE', 'TOKO', 'BAS', 'ZONA', 'DESKRIPSI', 'TGL_KIRIM', 'PB_FINAL', 'SUMBER'].join(',')];
    let i = 0, tot = 0; const old = btn ? btn.innerHTML : '';
    const stop = () => { if (btn) { btn.disabled = false; btn.innerHTML = old; } };
    if (btn) btn.disabled = true;
    (function next() {
      if (i >= weeks.length) {
        stop();
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
        a.download = 'History_PB_' + weeks[weeks.length - 1] + (weeks.length > 1 ? '_sd_' + weeks[0] : '') + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        msg(tot + ' baris dari ' + weeks.length + ' minggu diunduh'); return;
      }
      const m = weeks[i]; if (btn) btn.textContent = 'Mengunduh ' + (i + 1) + '/' + weeks.length + '…';
      getWeek(m, rows => {
        filt(rows, HIS).forEach(r => { lines.push([m, r[1], r[2], r[3], r[4], r[5], r[6], r[8], r[7], r[9]].map(q).join(',')); tot++; });
        i++; next();
      }, e => { stop(); msg(String((e && e.message) || e), true); });
    })();
  }

  /* ---------- event ---------- */
  document.addEventListener('click', e => {
    const g = e.target.closest && e.target.closest('.hseg button'); if (g) { e.stopPropagation(); window.showView(g.dataset.g); return; }
    if (e.target.closest && e.target.closest('#rnSave')) return saveRun();
    if (e.target.closest && e.target.closest('#hsCsv')) return csvHis();
    const mo = e.target.closest && e.target.closest('[data-more]');
    if (mo) { if (Q('#vRun') && Q('#vRun').contains(mo)) { RUN.lim += 300; renderRun(); } else { HIS.lim += 300; renderHis(); } }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'rnQ') { RUN.q = t.value; RUN.lim = 300; const p = t.selectionStart; renderRun(); const n = Q('#rnQ'); n.focus(); n.setSelectionRange(p, p); }
    else if (t.id === 'hsQ') { HIS.q = t.value; HIS.lim = 300; const p = t.selectionStart; renderHis(); const n = Q('#hsQ'); n.focus(); n.setSelectionRange(p, p); }
    else if (t.classList && t.classList.contains('hvi')) {
      const id = t.dataset.id, row = (RUN.rows || []).find(r => r[0] === id); if (!row) return;
      const v = Math.max(0, Math.round(+t.value || 0));
      if (v === +row[7]) { RUN.dirty.delete(id); t.classList.remove('ch'); } else { RUN.dirty.set(id, v); t.classList.add('ch'); }
      updSave();
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'rnCab') { RUN.cab = t.value; RUN.lim = 300; renderRun(); }
    else if (t.id === 'hsCab') { HIS.cab = t.value; HIS.lim = 300; renderHis(); }
    else if (t.id === 'hsRg') { HIS.rg = t.value; }
    else if (t.id === 'hsWk') { HIS.minggu = t.value; HIS.cab = ''; HIS.q = ''; loadHis(true); }
  });
  window.PBHistory = { reload: () => { INFO = null; RUN.rows = null; HIS.rows = null; loadInfo(true); } };

  /* ---------- pemasangan ---------- */
  function mount() {
    const nbL = Q('#nbL'), nbC = Q('#nbC'); if (!nbL || !nbC || Q('#nbRun')) return;
    css();
    const mk = (id, ico, txt, after) => { const b = document.createElement('button'); b.className = 'nb'; b.id = id; b.style.display = 'none'; b.innerHTML = '<span class="ni">' + icb(ico) + '</span><span class="nt">' + txt + '</span>'; after.after(b); return b; };
    const bRun = mk('nbRun', 'truck', 'PB Berjalan', nbL), bHis = mk('nbHS', 'inbox', 'History PB', nbC);
    const main = Q('main .wrap');
    ['vRun', 'vHist'].forEach(id => { const v = document.createElement('div'); v.id = id; v.style.display = 'none'; main.appendChild(v); });
    VID.run = '#vRun'; VID.hist = '#vHist';
    const av = window.applyView;
    window.applyView = function (x) { av(x); bRun.classList.toggle('on', x === 'run'); bHis.classList.toggle('on', x === 'hist'); const L = Q('#nbL'); if (L && x === 'run') L.classList.remove('on'); };
    bRun.onclick = e => { e.stopPropagation(); window.showView('run'); };
    bHis.onclick = e => { e.stopPropagation(); window.showView('hist'); };
    const sv = window.showView;
    window.showView = function (x) { sv(x); if (x === 'run') loadRun(false); if (x === 'hist') loadHis(false); };
    /* kontrol minggu + tombol PB Manual di halaman Input PB */
    const vl = Q('#vLap'); if (vl && !Q('#vLap > .hseg')) vl.insertAdjacentHTML('afterbegin', segHTML('lap'));
    const stat = Q('#vLap #stat');
    if (stat && !Q('#bAddMan')) stat.insertAdjacentHTML('beforebegin',
      '<button class="b s" id="bAddMan" title="Tambah PB manual (toko/zona/item di luar PB reguler)">' + ic('plus') + 'PB Manual</button>'
      + '<button class="b s" id="bMan" title="Lihat, ubah, dan hapus data PB manual">' + ic('pencil') + 'Kelola PB Manual</button>');
    const ba = Q('#bAddMan'); if (ba) ba.onclick = () => { const m = Q('#m_add'); if (m) m.click(); };
    const bm = Q('#bMan'); if (bm) bm.onclick = () => window.showView('edit');
    const ve = Q('#vEdit'); if (ve && !Q('#vEdit > .hback')) ve.insertAdjacentHTML('afterbegin', '<div class="hback" style="margin:0 0 6px"><button type="button" class="b s" id="bBack">← Kembali ke Input PB</button></div>');
    const bb = Q('#bBack'); if (bb) bb.onclick = () => window.showView('lap');
    setInterval(() => {
      const d = gD(), ok = !!(d && d.user);
      bHis.style.display = ok ? '' : 'none';
      bRun.style.display = ok && (adm() || (INFO && INFO.revisi)) ? '' : 'none';
      if (ok && Date.now() - INFO_AT > 60000 && !document.hidden) loadInfo(true, () => { if (Q('#vRun') && Q('#vRun').style.display !== 'none') renderRun(); });
      if (!ok) { INFO = null; INFO_AT = 0; RUN.rows = null; HIS.rows = null; }
    }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
