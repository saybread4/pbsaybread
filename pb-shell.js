/* PB SAY BREAD — kerangka tampilan v5: judul halaman, label grup sidebar, animasi pindah halaman,
   hitung-naik angka (count-up) dan preferensi tampilan (kepadatan, ukuran huruf, animasi). */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const QA = (s, r) => Array.from((r || document).querySelectorAll(s));
  const gD = () => (typeof D !== 'undefined' ? D : null);

  /* ---------- preferensi tampilan (disimpan di browser perangkat ini) ---------- */
  const PREF = 'pb_pref';
  function readPref() { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch (e) { return {}; } }
  function applyPref(p) {
    p = p || readPref();
    const b = document.body;
    b.dataset.dens = p.dens || 'normal';
    b.dataset.fs = p.fs || 'm';
    b.dataset.motion = p.motion || 'on';
  }
  function setPref(k, v) {
    const p = readPref(); p[k] = v;
    try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) { /* abaikan */ }
    applyPref(p);
  }

  /* ---------- judul halaman ---------- */
  const TITLES = {
    lap: ['Input PB', 'Isi dan periksa PB per toko'],
    edit: ['PB Manual', 'Tambah dan ubah PB manual'],
    jdw: ['Jadwal Kirim', 'Jadwal pengiriman per zona'],
    cab: ['Rekap Cabang', 'Ringkasan PB, stok, dan status per cabang'],
    info: ['Info', 'Kelengkapan data toko dan BAS'],
    sdcf: ['Stock DCF', 'Stok, tanggal kedaluwarsa, dan rekap PO'],
    potakaki: ['PO TAKAKI', 'Hitung dan kirim PO per mobil'],
    setting: ['Setting', 'Pengaturan item, PO, toko, akses, dan tampilan']
  };
  const NBMAP = { lap: '#nbL', edit: '#nbM', jdw: '#nbJ', cab: '#nbC', info: '#nbI', sdcf: '#nbSD', potakaki: '#nbPT', setting: '#nbS' };

  function hello() {
    const h = new Date().getHours();
    return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
  }
  function dateLong() {
    try { return new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; }
  }
  function setTitle(v) {
    const t = TITLES[v] || TITLES.lap, T = Q('#pgT'), S = Q('#pgS');
    if (T) T.textContent = t[0];
    if (S) S.textContent = dateLong() + ' · ' + t[1];
    document.title = t[0] + ' — PB SAY BREAD';
  }

  /* ---------- label grup di sidebar (tombol menu lain disisipkan modul lain, jadi dipasang berulang) ---------- */
  const GROUPS = [['#nbL', 'Operasional'], ['#nbC', 'Analisis'], ['#nbSD', 'Stok & PO']];
  function labels() {
    GROUPS.forEach(g => {
      const b = Q(g[0]); if (!b) return;
      const anchor = b.closest('.nd') || b;
      const prev = anchor.previousElementSibling;
      if (prev && prev.classList.contains('ngl') && prev.dataset.g === g[1]) return;
      const el = document.createElement('div'); el.className = 'ngl'; el.dataset.g = g[1]; el.textContent = g[1];
      anchor.parentNode.insertBefore(el, anchor);
    });
    // label grup tanpa tombol terlihat disembunyikan (mis. Stok & PO untuk user biasa tanpa Stock DCF)
    QA('#side .ngl').forEach(l => {
      let n = l.nextElementSibling, vis = false;
      while (n && !n.classList.contains('ngl')) { const b = n.matches('.nb') ? n : Q('.nb', n); if (b && b.style.display !== 'none' && n.style.display !== 'none') vis = true; n = n.nextElementSibling; }
      l.style.display = vis ? '' : 'none';
    });
  }

  /* ---------- count-up ---------- */
  const nf = new Intl.NumberFormat('id-ID');
  function countUp(el) {
    const to = Number(el.dataset.cu); if (!isFinite(to)) return;
    el.classList.add('cud');
    if (document.body.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion:reduce)').matches || to === 0) { el.textContent = nf.format(to); return; }
    const dur = 900, t0 = performance.now(), pre = el.dataset.pre || '', suf = el.dataset.suf || '';
    (function tick(t) {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = pre + nf.format(Math.round(to * e)) + suf;
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  }
  let moT = 0;
  function sweep() {
    moT = 0;
    QA('[data-cu]:not(.cud)').forEach(countUp);
    labels();
  }
  function watch() {
    const root = Q('#app'); if (!root) return;
    new MutationObserver(() => { if (!moT) moT = setTimeout(sweep, 60); }).observe(root, { childList: true, subtree: true });
  }

  /* ---------- pindah halaman ---------- */
  function wrapApplyView() {
    if (window.__shellWrapped || typeof window.applyView !== 'function') return;
    window.__shellWrapped = true;
    const av = window.applyView;
    window.applyView = function (v) {
      av(v);
      setTitle(v);
      const nbS = Q('#nbS'); if (nbS) nbS.classList.toggle('on', v === 'setting');
      const vid = (typeof VID !== 'undefined') ? VID[v] : null, el = vid && Q(vid);
      if (el && v !== 'lap') { el.classList.remove('view-in'); void el.offsetWidth; el.classList.add('view-in'); }
      const nb = Q(NBMAP[v] || ''); if (nb && nb.scrollIntoView) { try { nb.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* abaikan */ } }
      window.scrollTo({ top: 0 });
    };
  }

  /* panel status/aksi: di sidebar saat layar lebar, di bar atas saat HP */
  function placeInfo() {
    const i = Q('#sinfo'); if (!i) return;
    const host = matchMedia('(max-width:860px)').matches ? Q('#topbar') : Q('#side .sinfo-slot');
    if (host && i.parentNode !== host) host.appendChild(i);
  }
  function start() {
    placeInfo(); matchMedia('(max-width:860px)').addEventListener('change', placeInfo);
    applyPref();
    labels(); watch(); setTitle('lap');
    // applyView dibuat oleh skrip inline di index.html; modul lain membungkusnya juga, jadi bungkus paling akhir
    let n = 0;
    const iv = setInterval(() => { wrapApplyView(); labels(); if (window.__shellWrapped || ++n > 50) clearInterval(iv); }, 120);
    // tombol Setting tampil bila sudah login
    setInterval(() => { const d = gD(), b = Q('#nbS'); if (b) b.style.display = (d && d.user) ? '' : 'none'; labels(); }, 1200);
  }
  window.PBFX = { setPref, readPref, applyPref, countUp, hello, TITLES };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
