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
    document.documentElement.classList.toggle('side-pin', p.pin === '1');
    syncPin(p);
  }
  /* ---------- tombol kunci sidebar (pin): sidebar tetap terbuka & mendorong konten ---------- */
  function syncPin(p) {
    const b = Q('#spinBtn'); if (!b) return;
    const on = (p || readPref()).pin === '1';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = on ? 'Lepas kunci (sidebar kembali mengecil)' : 'Kunci sidebar tetap terbuka';
    const s = Q('.spt', b); if (s) s.textContent = on ? 'Sidebar terkunci' : 'Kunci sidebar';
  }
  function bindPin() {
    const b = Q('#spinBtn'); if (!b) return;
    b.addEventListener('click', () => setPref('pin', readPref().pin === '1' ? '0' : '1'));
    syncPin();
  }
  function setPref(k, v) {
    const p = readPref(); p[k] = v;
    try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) { /* abaikan */ }
    applyPref(p);
  }

  /* ---------- judul halaman ---------- */
  const TITLES = {
    log: ['Log Aktivitas', 'Siapa mengubah apa dan kapan'],
    lap: ['Input PB', 'Isi dan periksa PB per toko'],
    edit: ['PB Manual', 'Tambah dan ubah PB manual'],
    run: ['PB Berjalan', 'Lihat dan revisi PB minggu berjalan'],
    hist: ['Riwayat PB', 'PB final minggu-minggu sebelumnya'],
    titipan: ['PB Titipan', 'PB di luar toko reguler, dihitung ke tonase zona'],
    pemenuhan: ['Kurang / Lebih Kirim', 'Penggantian item kurang / lebih (+/-) dari kiriman sebelumnya'],
    jdw: ['Jadwal Kirim', 'Jadwal pengiriman per zona'],
    sim: ['Simulasi Outbound', 'Simulasi PB dan sisa stok per hari kirim'],
    cab: ['Rekap Cabang', 'Ringkasan PB, stok, dan status per cabang'],
    info: ['Kelengkapan Data', 'Kelengkapan data toko dan BAS'],
    sdcf: ['Stock DCF', 'Stok, tanggal kedaluwarsa, PO Jalan, dan riwayat PO'],
    potakaki: ['PO TAKAKI', 'Hitung dan kirim PO per mobil'],
    setting: ['Setting', 'Pengaturan item, PO, toko, akses, dan tampilan']
  };
  const NBMAP = { log: '#nbLog', lap: '#nbL', edit: '#nbL', run: '#nbRun', hist: '#nbHS', titipan: '#nbTT', pemenuhan: '#nbPM', jdw: '#nbJ', sim: '#nbSim', cab: '#nbC', info: '#nbI', sdcf: '#nbSD', potakaki: '#nbPT', setting: '#nbS' };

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

  /* ---------- susunan menu sidebar (tombol disisipkan modul lain, jadi diurutkan berulang) ---------- */
  const GROUPS = [
    ['PB', ['#nbL', '#nbM', '#nbRun', '#nbTT', '#nbPM']],
    ['Pengiriman', ['#nbJ', '#nbSim']],
    ['Laporan', ['#nbC', '#nbHS']],
    ['Stok & PO', ['#nbSD', '#nbPT']],
    ['Administrasi', ['#nbI', '#nbOn', '#nbLog']]
  ];
  /* periode kirim (Senin - Sabtu) di bawah nama menu PB */
  function periode(tambah) {
    const d = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + tambah);
    const e = new Date(d); e.setUTCDate(e.getUTCDate() + 5);
    const f = (x, o) => x.toLocaleDateString('id-ID', Object.assign({ timeZone: 'UTC' }, o));
    const sama = d.getUTCMonth() === e.getUTCMonth();
    return 'Kirim ' + f(d, sama ? { day: 'numeric' } : { day: 'numeric', month: 'short' }) + ' – ' + f(e, { day: 'numeric', month: 'short' });
  }
  function tanggalMenu() {
    if (!Q('#nsubCss')) { const c = document.createElement('style'); c.id = 'nsubCss'; c.textContent = '.nsub{display:block;font-size:10.5px;font-weight:500;opacity:.65;line-height:1.3}@media(max-width:860px){.nsub{display:none}}'; document.head.appendChild(c); }
    [['#nbL', 7], ['#nbRun', 0]].forEach(x => {
      const nt = Q(x[0] + ' .nt'); if (!nt) return;
      let s = Q('small', nt);
      if (!s) { s = document.createElement('small'); s.className = 'nsub'; nt.appendChild(s); }
      const t = periode(x[1]); if (s.textContent !== t) s.textContent = t;
    });
  }
  function labels() {
    const nav = Q('#side nav .wrap'); if (!nav) return;
    const want = [];
    GROUPS.forEach(g => {
      const items = g[1].map(id => { const b = Q(id); return b && (b.closest('.nd') || b); }).filter(Boolean);
      if (!items.length) return;
      let l = Q('.ngl[data-g="' + g[0] + '"]', nav);
      if (!l) { l = document.createElement('div'); l.className = 'ngl'; l.dataset.g = g[0]; l.textContent = g[0]; }
      want.push(l, ...items);
    });
    if (want.some((el, i) => nav.children[i] !== el)) want.forEach(el => nav.appendChild(el));
    tanggalMenu();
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
      if (v === 'setting' && !(gD() && gD().user && gD().user.admin)) v = 'lap';   // Setting hanya administrator
      av(v);
      setTitle(v);
      if ((v === 'lap' || v === 'edit') && typeof checkOpen === 'function') checkOpen();
      const nbS = Q('#nbS'); if (nbS) nbS.classList.toggle('on', v === 'setting');
      const vid = (typeof VID !== 'undefined') ? VID[v] : null, el = vid && Q(vid);
      if (el && v !== 'lap') { el.classList.remove('view-in'); void el.offsetWidth; el.classList.add('view-in'); }
      const nb = Q(NBMAP[v] || ''); if (nb && nb.scrollIntoView) { try { nb.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* abaikan */ } }
      window.scrollTo({ top: 0 });
    };
  }

  /* panel status/aksi + menu pengguna: di sidebar saat layar lebar, di bar atas saat HP */
  function placeInfo() {
    const mob = matchMedia('(max-width:860px)').matches;
    const i = Q('#sinfo'), u = Q('#umenu');
    const hi = mob ? Q('#topbar') : Q('#side .sinfo-slot');
    if (i && hi && i.parentNode !== hi) hi.appendChild(i);
    if (u) {
      if (mob) { const t = Q('#topbar'); if (t && u.parentNode !== t) t.insertBefore(u, Q('#sinfo', t)); }
      else { const s = Q('#side'); if (s && u.parentNode !== s) s.insertBefore(u, Q('.sband', s)); }
    }
  }

  /* ---------- menu pengguna ---------- */
  function userMenu() {
    const d = gD(), u = d && d.user, b = Q('#ubtn'); if (!b) return;
    const m = Q('#umenu'); if (m) m.style.display = u ? '' : 'none';
    if (!u) { if (PW.forced) { PW.forced = false; const o = Q('#ovPw'); if (o) o.classList.remove('show', 'forced'); } return; }
    const nm = u.name || '-';
    Q('#unm').textContent = nm; Q('#upn').textContent = nm;
    Q('#uav').textContent = nm.trim().charAt(0).toUpperCase() || '?';
    const U = window.PBU;
    Q('#urole').textContent = U ? U.jab(u) : (u.admin ? 'Administrator' : 'Pengguna');
    Q('#upr').textContent = (U ? U.jab(u) + ' · ' + (u.admin ? 'Semua cabang' : U.scope(u)) : (u.admin ? 'Administrator' : 'Pengguna'));
    if (u.nik) Q('#upn').title = 'NIK ' + String(u.nik).toUpperCase();
    // setelah password direset administrator: wajib ganti password
    if (u.wajib && !PW.forced) { PW.forced = true; openPw(true); }
  }
  function closeUM() { const p = Q('#upop'), b = Q('#ubtn'); if (p) p.classList.remove('on'); if (b) b.setAttribute('aria-expanded', 'false'); }
  function bindUserMenu() {
    const b = Q('#ubtn'); if (!b) return;
    b.onclick = e => { e.stopPropagation(); const p = Q('#upop'), on = !p.classList.contains('on'); closeUM(); if (on) { p.classList.add('on'); b.setAttribute('aria-expanded', 'true'); } };
    document.addEventListener('click', e => { if (!e.target.closest('#umenu')) closeUM(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeUM(); closePw(); } });
    Q('#upo').onclick = () => { closeUM(); const l = Q('#lo'); if (l) l.click(); };
    Q('#upw').onclick = () => { closeUM(); openPw(); };
  }

  /* ---------- ganti password ---------- */
  const PW = { forced: false };
  function closePw() { if (PW.forced) return; const o = Q('#ovPw'); if (o) o.classList.remove('show'); }
  function openPw(forced) {
    let o = Q('#ovPw');
    if (!o) {
      o = document.createElement('div'); o.className = 'ov'; o.id = 'ovPw';
      o.innerHTML = '<div class="card" role="dialog" aria-modal="true" aria-labelledby="pwT"><h3 id="pwT">Ganti password</h3><div class="note" id="pwNote" style="padding:0 0 4px">Gunakan minimal 6 karakter. Anda tetap login di perangkat ini.</div>'
        + '<label for="pwO">Password lama</label><input class="in" id="pwO" type="password" autocomplete="current-password">'
        + '<label for="pwN">Password baru</label><input class="in" id="pwN" type="password" autocomplete="new-password">'
        + '<label for="pwR">Ulangi password baru</label><input class="in" id="pwR" type="password" autocomplete="new-password">'
        + '<div class="pe" id="pwE" role="alert"></div>'
        + '<div class="bar" style="justify-content:flex-end"><button type="button" class="b s" id="pwX">Batal</button><button type="button" class="b p" id="pwS">Simpan</button></div></div>';
      document.body.appendChild(o);
      o.addEventListener('click', e => { if (e.target === o) closePw(); });
      Q('#pwX').onclick = closePw;
      const go = async () => {
        const l = Q('#pwO').value, a = Q('#pwN').value, r = Q('#pwR').value, er = Q('#pwE'), sv = Q('#pwS'); er.textContent = '';
        if (!l) { er.textContent = 'Isi password lama (password sementara dari administrator bila baru direset).'; return; }
        if (a.length < 6) { er.textContent = 'Password baru minimal 6 karakter.'; return; }
        if (a !== r) { er.textContent = 'Pengulangan password tidak sama.'; return; }
        if (a === l) { er.textContent = 'Password baru harus berbeda dari password lama.'; return; }
        const api = window.PBAPI; if (!api) { er.textContent = 'Koneksi belum siap, coba lagi.'; return; }
        sv.disabled = true; sv.textContent = 'Menyimpan…';
        api.call('gantiPassword', [null, l, a], () => {
          PW.forced = false; const d = gD(); if (d && d.user) d.user.wajib = false;
          o.classList.remove('forced'); o.classList.remove('show'); sv.disabled = false; sv.textContent = 'Simpan';
          try { toast('Password berhasil diganti'); } catch (e) { /* abaikan */ }
        }, e => { er.textContent = (e && e.message) || String(e); sv.disabled = false; sv.textContent = 'Simpan'; });
      };
      Q('#pwS').onclick = go;
      o.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    }
    if (forced === true) PW.forced = true;
    const f = PW.forced;
    o.classList.toggle('forced', f);
    Q('#pwNote').className = f ? 'note warn' : 'note';
    Q('#pwNote').textContent = f ? 'Password Anda baru direset administrator. Demi keamanan, ganti dengan password pribadi sekarang (minimal 6 karakter). Password lama = password sementara dari administrator.' : 'Gunakan minimal 6 karakter. Anda tetap login di perangkat ini.';
    Q('#pwO').value = ''; Q('#pwN').value = ''; Q('#pwR').value = ''; Q('#pwE').textContent = '';
    o.classList.add('show'); setTimeout(() => Q('#pwO').focus(), 50);
  }
  function start() {
    placeInfo(); bindPin(); bindUserMenu(); userMenu(); matchMedia('(max-width:860px)').addEventListener('change', placeInfo);
    applyPref();
    labels(); watch(); setTitle('lap');
    // applyView dibuat oleh skrip inline di index.html; modul lain membungkusnya juga, jadi bungkus paling akhir
    let n = 0;
    const iv = setInterval(() => { wrapApplyView(); labels(); if (window.__shellWrapped || ++n > 50) clearInterval(iv); }, 120);
    // tombol Setting tampil bila sudah login
    setInterval(() => { const d = gD(), b = Q('#nbS'); if (b) b.style.display = (d && d.user && d.user.admin) ? '' : 'none'; userMenu(); labels(); }, 1200);
  }
  window.PBFX = { setPref, readPref, applyPref, countUp, hello, TITLES, openPw };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
