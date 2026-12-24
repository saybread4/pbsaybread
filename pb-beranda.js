/* PB SAY BREAD - halaman "Beranda" dan "Log Aktivitas" (hanya administrator).
   Beranda: tanggal Data Update, item DSI di bawah target, PO 7 hari ke depan, PB per zona.
   Log Aktivitas: isi tabel log_aktivitas (lihat migrasi-log-aktivitas.sql). */
(function () {
  'use strict';
  const Q = (s, r) => (r || document).querySelector(s);
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const sb = () => window.PBAPI.sb;
  const api = (fn, args) => new Promise((ok, no) => window.PBAPI.call(fn, args || [], ok, no));
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 });
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const addD = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const tgl = s => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'belum diisi';
  const senDepan = () => { const t = today(), h = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7; return addD(t, 7 - h); };
  const normZ = z => String(z || '').replace(/^\d+\s*-\s*/, '').trim().toUpperCase();

  function css() {
    if (Q('#brCss')) return;
    const s = document.createElement('style'); s.id = 'brCss';
    s.textContent = '#vBeranda .br-kp .card.w{border-left:4px solid #f5b800!important;background:#fff6d6!important}.br-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:10px}'
      + '.br-kp .card{margin:0;padding:12px 14px;border-left:4px solid #232b63}'
      + '.br-kp small{display:block;font-size:11px;font-weight:700;letter-spacing:.06em;color:#6b7399;text-transform:uppercase}.br-kp b{display:block;font-size:22px;color:#232b63}.br-kp span{font-size:12px;color:#6b7399}'
      + '.br-sec{margin-top:12px;padding:12px 14px}.br-sec h4{margin:0 0 8px;font-size:14px;color:#232b63}'
      + '.br-wrap{overflow-x:auto}.br-t{width:100%;border-collapse:collapse;font-size:12.5px}.br-t th{text-align:left;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:#6b7399;border-bottom:2px solid #dde1ee;padding:6px 8px}'
      + '.br-t td{border-bottom:1px solid #e6e9f2;padding:6px 8px;vertical-align:top}.br-t .r{text-align:right;font-variant-numeric:tabular-nums}.br-red{color:#c62839;font-weight:700}'
      + '.br-bar{height:7px;border-radius:99px;background:#eef0f8;min-width:90px;margin-top:5px}.br-bar i{display:block;height:100%;border-radius:99px;background:#0e7c7b}.br-bar i.o{background:#c62839}'
      + '.br-f{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}.br-f .in{width:auto}.br-d{font-size:11.5px;color:#4a5178;margin-top:3px}';
    document.head.appendChild(s);
  }

  /* ====================== BERANDA ====================== */
  const card = (t, v, sub, warn) => '<div class="card' + (warn ? ' w' : '') + '"><small>' + E(t) + '</small><b>' + E(v) + '</b><span>' + E(sub) + '</span></div>';
  const sec = (id, t) => '<div class="card br-sec"><h4>' + E(t) + '</h4><div id="' + id + '"><span class="spin"></span> Memuat…</div></div>';
  const table = (head, rows, empty) => rows.length
    ? '<div class="br-wrap"><table class="br-t"><thead><tr>' + head.map(h => '<th' + (h[1] ? ' class="r"' : '') + '>' + E(h[0]) + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'
    : '<div class="note">' + E(empty) + '</div>';
  let run = 0;
  const setKp = (i, html) => { const el = Q('#brKp' + i); if (el) el.outerHTML = html.replace('<div ', '<div id="brKp' + i + '" '); };
  const fail = (id, e) => { const el = Q(id); if (el) el.innerHTML = '<div class="note" style="color:#b00020">Gagal memuat: ' + E((e && e.message) || e) + '</div>'; };

  const L = { rows: [], n: 0, more: false, tabel: '', nama: '', dari: '', sampai: '' };
  const val = v => { if (v == null || v === '') return '(kosong)'; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return s.length > 60 ? s.slice(0, 60) + '…' : s; };
  const label = r => NAMA.filter(k => r[k] != null && r[k] !== '').slice(0, 3).map(k => val(r[k])).join(' · ') || Object.keys(r).slice(0, 3).map(k => k + ': ' + val(r[k])).join(', ');
  const keyOf = r => KUNCI.filter(k => k in r).map(k => k + '=' + JSON.stringify(r[k])).join('|');
  function detail(x) {
    const lama = x.lama || [], baru = x.baru || []; let out;
    if (x.aksi === 'UPDATE') {
      const m = new Map(lama.map(r => [keyOf(r), r]));
      out = baru.map(b => { const a = m.get(keyOf(b)) || {}; return label(b) + ' → ' + Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => k + ': ' + (k in a ? val(a[k]) + ' jadi ' : '') + val(b[k])).join(', '); });
    } else out = (x.aksi === 'DELETE' ? lama : baru).map(r => label(r) + (r.pallet != null ? ' · pallet ' + val(r.pallet) : r.qty != null ? ' · qty ' + val(r.qty) : r.pb_final != null ? ' · PB ' + val(r.pb_final) : ''));
    const lihat = out.slice(0, 3), sisa = out.slice(3);
    return lihat.map(t => '<div class="br-d">' + E(t) + '</div>').join('')
      + (sisa.length ? '<details class="br-d"><summary>' + sisa.length + ' baris lagi</summary>' + sisa.map(t => '<div>' + E(t) + '</div>').join('') + '</details>' : '')
      + (x.jumlah > out.length ? '<div class="br-d">(dari ' + n0(x.jumlah) + ' baris, disimpan contoh ' + out.length + ')</div>' : '');
  }
  const waktu = s => new Date(s).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
  function paintLog() {
    Q('#lgOut').innerHTML = table([['Waktu (WIB)'], ['Oleh'], ['Bagian'], ['Aksi'], ['Rincian']],
      L.rows.map(x => '<tr><td style="white-space:nowrap">' + E(waktu(x.waktu)) + '</td><td>' + E(x.nama) + '</td><td>' + E(TBL[x.tabel] || x.tabel) + '</td><td style="white-space:nowrap">' + E(AKSI[x.aksi] || x.aksi) + ' ' + n0(x.jumlah) + '</td><td>' + detail(x) + '</td></tr>'),
      'Belum ada aktivitas yang cocok.') + (L.more ? '<div class="br-f"><button class="b s" id="lgMore">Muat lebih banyak</button></div>' : '');
    const m = Q('#lgMore'); if (m) m.onclick = () => ambil(false);
  }
  async function ambil(ulang) {
    const me = ++L.n;
    if (ulang) { L.rows = []; Q('#lgOut').innerHTML = '<span class="spin"></span> Memuat…'; }
    try {
      let q = sb().from('log_aktivitas').select('*').order('id', { ascending: false }).limit(50);
      if (L.rows.length) q = q.lt('id', L.rows[L.rows.length - 1].id);
      if (L.tabel) q = q.eq('tabel', L.tabel);
      if (L.nama) q = q.ilike('nama', '%' + L.nama + '%');
      if (L.dari) q = q.gte('waktu', L.dari + 'T00:00:00+07:00');
      if (L.sampai) q = q.lt('waktu', addD(L.sampai, 1) + 'T00:00:00+07:00');
      const r = await q; if (me !== L.n) return;
      if (r.error) {
        if (r.error.code === '42P01' || r.error.code === 'PGRST205') throw new Error('Tabel log belum ada. Jalankan migrasi-log-aktivitas.sql di Supabase > SQL Editor, lalu klik Muat ulang.');
        throw new Error(r.error.message);
      }
      L.rows = L.rows.concat(r.data); L.more = r.data.length === 50; paintLog();
    } catch (e) { if (me === L.n) fail('#lgOut', e); }
  }
  function logPage() {
    const v = Q('#vLog'); if (!v || !adm()) return;
    css();
    v.innerHTML = '<div class="br-f"><select class="in" id="lgT" aria-label="Bagian"><option value="">Semua bagian</option>' + Object.keys(TBL).map(k => '<option value="' + k + '"' + (L.tabel === k ? ' selected' : '') + '>' + E(TBL[k]) + '</option>').join('') + '</select>'
      + '<input class="in" id="lgN" placeholder="Nama pengguna" value="' + E(L.nama) + '"><label>Dari <input type="date" class="in" id="lgA" value="' + L.dari + '"></label><label>Sampai <input type="date" class="in" id="lgB" value="' + L.sampai + '"></label>'
      + '<button class="b s" id="lgR">Muat ulang</button></div><div class="card br-sec" id="lgOut"></div>';
    const baca = () => { L.tabel = Q('#lgT').value; L.nama = Q('#lgN').value.trim(); L.dari = Q('#lgA').value; L.sampai = Q('#lgB').value; ambil(true); };
    ['lgT', 'lgN', 'lgA', 'lgB'].forEach(id => { Q('#' + id).onchange = baca; }); Q('#lgR').onclick = baca;
    ambil(true);
  }

  /* ====================== menu ====================== */
  function mount() {
    const nbL = Q('#nbL'); if (!nbL || Q('#nbLog')) return;
    const b = document.createElement('button'); b.className = 'nb'; b.id = 'nbLog'; b.style.display = 'none';
    b.innerHTML = '<span class="ni"><svg class="ic o" aria-hidden="true"><use href="#i-clip"/></svg></span><span class="nt">Log Aktivitas</span>';
    const navs = document.querySelectorAll('nav .nb'); navs[navs.length - 1].after(b);
    const vl = document.createElement('div'); vl.id = 'vLog'; vl.style.display = 'none'; Q('main .wrap').appendChild(vl);
    VID.log = '#vLog';
    const av = window.applyView; window.applyView = function (x) { av(x); b.classList.toggle('on', x === 'log'); };
    b.onclick = e => { e.stopPropagation(); if (!adm()) return; window.showView('log'); logPage(); };
    setInterval(() => {
      const d = gD(), isA = adm(); b.style.display = isA ? '' : 'none';
      if (!isA && vl.style.display !== 'none') window.showView('lap');
      if (!d) { run++; L.rows = []; vl.innerHTML = ''; }
    }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
