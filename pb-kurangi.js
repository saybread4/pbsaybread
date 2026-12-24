/* Kurangi PB otomatis (khusus administrator) - tombol di Input PB.
   Hanya PB biasa: PB Titipan, Pemenuhan Selisih dan PB Manual tidak disentuh. */
(function () {
  const jk = v => String(v == null ? '' : v).replace(/^\d+\s*-\s*/, '').trim().toUpperCase();
  const H = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ask = (fn, args) => new Promise((ok, no) => run(fn, args, ok, no));

  /* baris PB biasa milik satu zona */
  function barisZona(d, z) {
    const out = [];
    d.rows.forEach(r => {
      if (r[18] === 1 || r[11] || d.d.jd[r[4]] !== z.jd) return;
      if (jk(d.d.zn[r[3]]) !== jk(z.zn)) return;
      const mq = r[15] || 0, q = r[6];
      if (!(r[9] > 0)) return;
      out.push({ cab: d.d.cab[r[14]], kode: d.d.tk[r[1]][0], toko: d.d.tk[r[1]][1], ds: d.d.ds[r[2]], bas: jk(d.d.bas[r[0]]), lama: r[9], mq: mq, rk: r[8] || 0, stok: r[7],
        dsi: q ? (r[7] + r[9] * r[5]) / q : 9999, cut: 0 });
    });
    return out;
  }

  /* batas bawah: bagian PB manual, dan minimal 1 ctn bila stok toko kosong */
  const dasar = x => Math.max(x.mq, x.stok > 0 ? 0 : 1);

  function rencana(rows, ex, jatah) {
    const potong = (list, mau, batas) => {
      let sisa = mau;
      list.slice().sort((a, b) => b.dsi - a.dsi).forEach(x => {
        const k = Math.max(0, Math.min(sisa, x.lama - x.cut - batas(x)));
        x.cut += k; sisa -= k;
      });
      return sisa;
    };
    const diAtas = x => Math.max(dasar(x), Math.ceil(x.rk));
    if (jatah) {
      const g = new Map();
      rows.forEach(x => { if (!g.has(x.bas)) g.set(x.bas, { pb: 0, jt: +jatah[x.bas] || 0, x: [] }); const a = g.get(x.bas); a.pb += x.lama; a.x.push(x); });
      const A = [...g.values()]; bagiJatah(A, ex);
      A.forEach(a => potong(a.x, potong(a.x, a.k, diAtas), dasar));
    }
    const kurang = () => ex - rows.reduce((n, x) => n + x.cut, 0);
    if (kurang() > 0) potong(rows, kurang(), diAtas);
    if (kurang() > 0) potong(rows, kurang(), dasar);
    return rows.filter(x => x.cut > 0);
  }

  const logGet = async () => { const r = await window.PBAPI.sb.from('settings').select('value').eq('key', 'pb_kurang_log').maybeSingle(); if (r.error) throw new Error(r.error.message); return (r.data && r.data.value) || {}; };
  const logSet = async v => { const r = await window.PBAPI.sb.from('settings').upsert({ key: 'pb_kurang_log', value: v }); if (r.error) throw new Error(r.error.message); };
  const kirim = list => ask('savePB', [TOKEN, list.map(x => ({ id: '', kode: x.kode, ds: x.ds, v: x.baru - x.mq, auto: false }))]);

  async function buka() {
    if (PEND.size) flush();
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:12px';
    ov.innerHTML = '<div style="background:#fff;color:#111827;border-radius:14px;width:min(760px,100%);max-height:90vh;display:flex;flex-direction:column;padding:16px;gap:10px">'
      + '<div style="display:flex;justify-content:space-between;gap:8px"><b>Kurangi PB otomatis</b><button type="button" class="b s" id="kX">Tutup</button></div>'
      + '<div id="kZ" style="display:flex;flex-wrap:wrap;gap:6px"></div><div id="kT" style="overflow:auto;flex:1">Memuat PB terbaru…</div><div id="kF"></div></div>';
    document.body.appendChild(ov);
    const $k = id => ov.querySelector(id);
    let sibuk = false;
    $k('#kX').onclick = () => { if (!sibuk) ov.remove(); };

    let zona = [], J = {}, LOG = {}, sel = null;
    const kunci = z => jk(z.cab) + '|' + jk(z.zn) + '|' + z.jd;

    async function muat() {
      const o = await ask('getOutbound', [TOKEN, true, 'next']);
      zona = gabungZona((o && o.zones || []).filter(z => !z.del && z.pb > 0).map(z => ({ cab: z.nama || z.cab, jd: z.jd, zn: z.zn, pb: +z.pb })));
      J = await window.zonaCfg.jatah(); LOG = await logGet();
      zona = zona.filter(z => z.pb > ZONA_MAX || LOG[kunci(z)]);
      sel = zona.find(z => sel && kunci(z) === kunci(sel)) || zona[0] || null;
      await gambar();
    }

    async function gambar() {
      $k('#kZ').innerHTML = zona.map((z, i) => '<button type="button" data-i="' + i + '" style="cursor:pointer;border-radius:8px;padding:6px 10px;border:2px solid ' + (z === sel ? '#4f46e5' : 'transparent') + ';background:' + (z.pb > ZONA_MAX ? '#fee2e2' : '#dcfce7') + '"><b>' + H(z.cab) + ' · ' + H(z.zn) + '</b> ' + (z.pb > ZONA_MAX ? '−' + Math.ceil(z.pb - ZONA_MAX) : 'aman') + '</button>').join('');
      ov.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { if (sibuk) return; sel = zona[+b.dataset.i]; gambar(); });
      $k('#kF').innerHTML = ''; 
      if (!sel) { $k('#kT').textContent = 'Tidak ada zona yang over tonase.'; return; }
      const ex = Math.max(0, Math.ceil(sel.pb - ZONA_MAX)), L = LOG[kunci(sel)];
      const B = ex ? barisZona(await ask('getData', []), sel) : [];
      const P = ex ? rencana(B, ex, jatahZona(J, { zn: sel.zn, cabs: B.length ? [...new Set(B.map(x => x.cab))] : sel.cabs })) : [];
      P.sort((a, b) => a.bas.localeCompare(b.bas) || b.dsi - a.dsi);
      $k('#kT').innerHTML = !ex ? 'Zona ini sudah tidak over.' : !P.length ? 'Tidak ada PB biasa yang bisa dikurangi.'
        : '<table style="width:100%;min-width:0;table-layout:fixed;border-collapse:collapse;font-size:12px;word-break:break-word"><colgroup><col style="width:28px"><col style="width:42%"><col><col style="width:44px"><col style="width:66px"></colgroup><thead><tr style="text-align:left"><th></th><th>BAS / Toko</th><th>Item</th><th>DSI</th><th>PB</th></tr></thead><tbody>'
        + P.map((x, i) => '<tr style="border-top:1px solid #e5e7eb"><td><input type="checkbox" data-c="' + i + '" checked></td><td><b>' + H(x.bas) + '</b><br>' + H(x.kode) + ' ' + H(x.toko) + '</td><td>' + H(x.ds) + '</td><td>' + (x.dsi >= 9999 ? '-' : Math.round(x.dsi)) + '</td><td style="white-space:nowrap;text-align:right">' + x.lama + ' → <b>' + (x.lama - x.cut) + '</b></td></tr>').join('') + '</tbody></table>';
      $k('#kF').innerHTML = '<div id="kS" style="margin-bottom:8px"></div>' + (P.length ? '<button type="button" class="b" id="kOk">Terapkan</button> ' : '') + (L ? '<button type="button" class="b s" id="kUndo">Batalkan pengurangan sebelumnya (' + L.length + ' baris)</button>' : '') + ' <span id="kM"></span>';
      const pilih = () => P.filter((x, i) => $k('[data-c="' + i + '"]').checked);
      const hitung = () => { const n = pilih().reduce((a, x) => a + x.cut, 0); $k('#kS').innerHTML = ex ? 'Dikurangi <b>' + n + '</b> dari ' + ex + ' ctn' + (n < ex ? ' · <b style="color:#b91c1c">masih over ' + (ex - n) + ' ctn</b>' : ' · <b style="color:#15803d">pas</b>') : ''; };
      ov.querySelectorAll('[data-c]').forEach(c => c.onchange = hitung); hitung();

      const jalan = async (tugas) => {
        sibuk = true; ov.querySelectorAll('#kF button').forEach(b => b.disabled = true); $k('#kM').textContent = 'Menyimpan…';
        try { await tugas(); loadData(true, true); await muat(); }
        catch (e) { $k('#kM').textContent = 'Gagal: ' + ((e && e.message) || e); ov.querySelectorAll('#kF button').forEach(b => b.disabled = false); }
        sibuk = false;
      };
      /* confirm() diblokir bila web dibuka di dalam Google Sites, jadi konfirmasi = klik dua kali */
      const yakin = (b, teks) => {
        if (b.dataset.y) return true;
        const asal = b.textContent; b.dataset.y = '1'; b.textContent = teks;
        setTimeout(() => { delete b.dataset.y; b.textContent = asal; }, 6000);
        return false;
      };
      /* nilai PB saat ini, untuk memastikan tidak menimpa perubahan BAS sesudah pratinjau */
      const kini = async () => new Map(barisZona(await ask('getData', []), sel).map(x => [x.kode + '|' + x.ds, x.lama]));

      if ($k('#kOk')) $k('#kOk').onclick = () => {
        const C = pilih(); if (!C.length) { $k('#kM').textContent = 'Belum ada baris yang dicentang.'; return; }
        if (!yakin($k('#kOk'), 'Klik lagi untuk mengurangi ' + C.length + ' baris')) return;
        jalan(async () => {
          const now = await kini();
          if (C.some(x => now.get(x.kode + '|' + x.ds) !== x.lama)) { await gambar(); throw new Error('PB sudah berubah, periksa pratinjau baru.'); }
          const S = C.map(x => ({ kode: x.kode, ds: x.ds, mq: x.mq, lama: x.lama, baru: x.lama - x.cut }));
          const N = await logGet(), k = kunci(sel);
          N[k] = (N[k] || []).concat(S); await logSet(N);   // catat dulu agar tetap bisa dibatalkan bila simpan terputus
          await kirim(S);
        });
      };
      if ($k('#kUndo')) $k('#kUndo').onclick = () => {
        if (!yakin($k('#kUndo'), 'Klik lagi untuk mengembalikan PB')) return;
        jalan(async () => {
          const now = await kini(), balik = new Map();
          L.slice().reverse().forEach(x => {   // yang sudah diubah lagi setelahnya dibiarkan
            const k = x.kode + '|' + x.ds, v = balik.has(k) ? balik.get(k).baru : (now.get(k) || 0);
            if (v === x.baru) balik.set(k, { kode: x.kode, ds: x.ds, mq: x.mq, baru: x.lama });
          });
          if (balik.size) await kirim([...balik.values()]);
          const N = await logGet(); delete N[kunci(sel)]; await logSet(N);
        });
      };
    }
    try { await muat(); } catch (e) { $k('#kT').textContent = 'Gagal memuat: ' + ((e && e.message) || e); }
  }

  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'kBtn';
  btn.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 12h8"/></svg> Kurangi PB Over';
  btn.style.display = 'none';
  btn.onclick = buka;
  /* sebaris dengan tombol Kosongkan PB, gaya mengikuti tombol itu */
  const pasang = () => {
    const kb = document.getElementById('bKosong'); if (!kb) return;
    if (kb.nextElementSibling !== btn) { btn.className = kb.className; kb.parentNode.insertBefore(btn, kb.nextSibling); }
    btn.style.display = INFO_ADM() ? '' : 'none';
  };
  pasang(); setInterval(pasang, 1000);
})();
