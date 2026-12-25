/* PB SAY BREAD - halaman "PO TAKAKI" (hanya administrator).  Semua satuan CTN, PALLET boleh desimal.
   Isi halaman mengikuti Excel EST. PO TAKAKI JATIM:
   - PO 1, PO 2, dst. (satu PO = satu mobil, bisa ditambah/dihapus; kendaraan, tanggal kirim, ctn per pallet bisa diubah)
   - STOCK (tanpa forecast) = Est. STOCK terakhir di Stock DCF (mis. Est. STOCK 22 Nov); STOCK (ada forecast) = STOCK + total PO
   - BUFFER % = (STOCK - rata-rata PB per minggu) / rata-rata PB per minggu, minimal 0
   - DSI = STOCK / QPD (Ctn);  QPD (Ctn) = sales per hari / FRC (sama dengan Stock DCF)
   - JML TOKO JUAL dan rata-rata PB per minggu dari fungsi database potakaki_info()
   - Rekomendasi jumlah PO: kebutuhan CTN agar semua item mencapai target DSI -> jumlah & jenis kendaraan paling pas
     (tonase TRONTON / JUMBO / BUILT-UP), lalu bisa diisi otomatis (DSI diratakan) dan tetap bisa diedit.
   Tabel Supabase: potakaki_po, potakaki_po_item, potakaki_cfg (hanya admin, RLS is_admin()) - lihat migrasi-po-takaki.sql.
   Memakai window.PBSTOKDCF (est15, calcStok) dari pb-stokdcf.js. */
(function () {
  'use strict';
  const MONL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const pd = s => new Date(s + 'T00:00:00Z');
  const iso = d => d.toISOString().slice(0, 10);
  const addD = (s, n) => iso(new Date(pd(s).getTime() + n * 864e5));
  const dmm = s => pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()];
  const dml = s => pd(s).getUTCDate() + ' ' + MONL[pd(s).getUTCMonth()];
  const dmy = s => pd(s).getUTCDate() + ' ' + MONL[pd(s).getUTCMonth()] + ' ' + String(pd(s).getUTCFullYear()).slice(2);
  const n0 = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 });
  const q1 = v => v ? (v >= 10 ? n0(v) : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 })) : '-';
  const fmtP = v => v ? String(Math.round(v * 100) / 100).replace('.', ',') : '';      // pallet: koma desimal
  const fmtP1 = v => v ? Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }) : '-';
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Q = (s, r) => (r || document).querySelector(s);
  const sbc = () => window.PBAPI.sb;
  const gD = () => (typeof D !== 'undefined' ? D : null);
  const adm = () => { const d = gD(); return !!(d && d.user && d.user.admin); };
  const msg = (m, err) => { if (window.toast) window.toast(m, err); else alert(m); };
  const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  const ic = n => '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
  const numIn = s => { s = String(s == null ? '' : s).trim().replace(/\s/g, '').replace(',', '.'); if (!s) return 0; const v = Number(s); return isFinite(v) && v >= 0 ? v : NaN; };

  const KEND0 = { 'TRONTON': 1518, 'JUMBO': 1782, 'BUILT-UP': 2178 };
  const MAXPO = 12;

  // ---------------- perhitungan murni (diuji terpisah) ----------------
  const toCtn = (pallet, cp) => Math.round((Number(pallet) || 0) * cp);
  // pengisian otomatis dalam satuan 0,1 pallet
  const UP = 10;
  // kapasitas kendaraan dalam satuan 0,1 pallet (muatan yang bisa diisi otomatis tanpa melebihi tonase)
  const unitsCap = (cap, cp) => Math.floor(cap / cp * UP + 1e-9);
  // DSI akhir item CORE harus lebih tinggi minimal GAP hari dari item lainnya (mis. core 40 hari -> item lain 35 hari)
  const GAP = 5;
  const tgtOf = (r, T) => r.core ? T : Math.max(0, T - GAP);
  // kebutuhan CTN agar setiap item mencapai DSI target (core = T, lainnya = T - GAP; hanya item yang punya QPD)
  const needCtn = (rows, T) => rows.reduce((t, r) => t + (r.qc > 0 && !r.disc ? Math.max(0, tgtOf(r, T) * r.qc - r.s1) : 0), 0);
  // jumlah PO paling sedikit, lalu kapasitas paling pas, dari kombinasi jenis kendaraan
  function pickVehicles(need, caps, cp) {
    if (!(need > 0)) return [];
    const names = Object.keys(caps).filter(k => caps[k] > 0).sort((a, b) => caps[a] - caps[b]);
    if (!names.length) return [];
    const use = n => unitsCap(caps[n], cp) * cp / UP;
    for (let n = 1; n <= MAXPO; n++) {
      let best = null;
      const rec = (i, left, cur, cap) => {
        if (left === 0) { if (cap >= need - 1e-9 && (!best || cap < best.cap)) best = { cap, list: cur.slice() }; return; }
        if (i >= names.length) return;
        for (let k = left; k >= 0; k--) {
          for (let t = 0; t < k; t++) cur.push(names[i]);
          rec(i + 1, left - k, cur, cap + k * use(names[i]));
          for (let t = 0; t < k; t++) cur.pop();
        }
      };
      rec(0, n, [], 0);
      if (best) return best.list.sort((a, b) => caps[b] - caps[a]);
    }
    const big = names[names.length - 1];
    return Array(Math.min(MAXPO, Math.ceil(need / use(big)))).fill(big);
  }
  // rekomendasi. Tiap item minimal mencapai DSI target (dibulatkan ke atas 0,1 pallet).
  // mode 'full' = kendaraan diisi penuh, kelebihan kapasitas dibagi dengan DSI diratakan (water-filling); 'pas' = tepat sampai target DSI.
  // hasil: { need (ctn mentah), veh (daftar kendaraan), capUnits, capCtn, level (DSI rata-rata), plan: [{kendaraan, items:{plu: pallet}}] }
  function recommend(rows, T, caps, cp, mode) {
    const items = rows.filter(r => r.qc > 0 && !r.disc), cu = cp / UP;   // item discontinue tidak direkomendasikan
    const need = needCtn(rows, T);
    const mn = items.map(r => Math.ceil(Math.max(0, tgtOf(r, T) * r.qc - r.s1) / cu - 1e-9)), off = items.map(r => T - tgtOf(r, T));
    const veh = pickVehicles(mn.reduce((a, b) => a + b, 0) * cu, caps, cp);
    const vu = veh.map(n => unitsCap(caps[n], cp)), capUnits = vu.reduce((a, b) => a + b, 0);
    const out = { need, veh, capUnits, capCtn: capUnits * cu, level: T, plan: veh.map(n => ({ kendaraan: n, items: {} })) };
    if (!veh.length || !items.length) return out;
    let x = mn.slice(), level = T;
    if (mode !== 'pas') {
      const xs = lv => items.map((r, i) => Math.max(mn[i], ((lv - off[i]) * r.qc - r.s1) / cu));   // item non-core diratakan di level (lv - GAP)
      const f = lv => xs(lv).reduce((a, b) => a + b, 0);
      let lo = T, hi = T + 1; while (f(hi) < capUnits && hi < 1e6) hi *= 2;
      for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (f(mid) < capUnits) lo = mid; else hi = mid; }
      level = hi; x = xs(level);
    }
    out.level = level;
    // pembulatan ke 0,1 pallet (sisa pecahan terbesar dulu); total tidak melebihi kapasitas
    const base = x.map(v => Math.floor(v + 1e-9)), fr = x.map((v, i) => v - base[i]);
    let left = Math.min(capUnits, Math.round(x.reduce((a, b) => a + b, 0))) - base.reduce((a, b) => a + b, 0);
    fr.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { base[i]++; left--; } });
    // bagi ke mobil per blok (maks. 0,5 pallet, tidak dipecah bila muat) ke mobil yang paling longgar (sisa/kapasitas terbesar);
    // item kecil jadi utuh di satu mobil, item besar tersebar rata
    const rem = vu.slice(), U = veh.map(() => ({})), BLK = 5;
    const put = (j, plu, u) => { U[j][plu] = (U[j][plu] || 0) + u; rem[j] -= u; };
    items.forEach((r, i) => {
      let u = base[i];
      while (u > 0) {
        const blk = Math.min(u, BLK); let j = -1, bv = -1;
        rem.forEach((m, k) => { if (m >= blk && m / vu[k] > bv + 1e-12) { bv = m / vu[k]; j = k; } });
        if (j < 0) { let mx = 0; rem.forEach((m, k) => { if (m > mx) { mx = m; j = k; } }); if (j < 0) return; const t = Math.min(blk, rem[j]); put(j, r.plu, t); u -= t; }
        else { put(j, r.plu, blk); u -= blk; }
      }
    });
    // CTN dibulatkan per item: pastikan muatan tiap mobil tidak melebihi tonase (kurangi dari item yang DSI-nya masih paling longgar sesudah dikurangi),
    // lalu pastikan tiap item tetap mencapai DSI target (tambah 0,1 pallet bila pembulatan membuatnya kurang)
    const tu = {}, byP = {}; U.forEach(m => Object.keys(m).forEach(k => { tu[k] = (tu[k] || 0) + m[k]; })); items.forEach(r => { byP[r.plu] = r; });
    const dsiAfter = k => (byP[k].s1 + (tu[k] - 1) * cu) / byP[k].qc;   // DSI item bila dikurangi 0,1 pallet
    const poTot = j => Object.keys(U[j]).reduce((a, k) => a + Math.round(U[j][k] / UP * cp), 0);
    U.forEach((m, j) => {
      const cap = caps[veh[j]]; let g = 0;
      while (poTot(j) > cap && g++ < 500) { const k = Object.keys(m).filter(q => m[q] > 0).sort((a, b) => dsiAfter(b) - dsiAfter(a))[0]; if (!k) break; m[k]--; tu[k]--; }
    });
    // mode 'full': sisa muatan (akibat pembulatan CTN per item) diisi tambahan 0,1 pallet yang membuat muatan paling dekat ke tonase
    if (mode !== 'pas') U.forEach((m, j) => {
      const cap = caps[veh[j]]; let g = 0;
      while (g++ < 60) {
        const cur = poTot(j); if (cur >= cap) break;
        let bk = null, bt = cur;
        items.forEach(r => { m[r.plu] = (m[r.plu] || 0) + 1; const t = poTot(j); m[r.plu]--; if (!m[r.plu]) delete m[r.plu];
          if (t <= cap && (t > bt || (t === bt && bk && (r.s1 + t) / r.qc < (byP[bk].s1 + t) / byP[bk].qc))) { bt = t; bk = r.plu; } });
        if (!bk || bt <= cur) break;
        m[bk] = (m[bk] || 0) + 1; tu[bk] = (tu[bk] || 0) + 1;
      }
    });
    const ctnOf = k => U.reduce((a, m) => a + Math.round((m[k] || 0) / UP * cp), 0);
    items.forEach(r => {
      const reqC = Math.max(0, tgtOf(r, T) * r.qc - r.s1); let g = 0;
      while (ctnOf(r.plu) < reqC - 1e-9 && g++ < 30) {
        const order = U.map((m, j) => j).sort((a, b) => ((U[b][r.plu] > 0) - (U[a][r.plu] > 0)) || (caps[veh[b]] - poTot(b)) - (caps[veh[a]] - poTot(a)));
        let ok = false;
        for (const j of order) { U[j][r.plu] = (U[j][r.plu] || 0) + 1; if (poTot(j) <= caps[veh[j]]) { tu[r.plu]++; ok = true; break; } U[j][r.plu]--; if (!U[j][r.plu]) delete U[j][r.plu]; }
        if (!ok) break;
      }
    });
    U.forEach((m, j) => Object.keys(m).forEach(k => { if (m[k] > 0) out.plan[j].items[k] = m[k] / UP; }));
    return out;
  }

  // skala daftar muatan (satuan 0,1 pallet) ke total tertentu: proporsional, sisa pembulatan ke pecahan terbesar (total tepat = totalUnits)
  function scaleUnits(us, totalUnits) {
    const sum = us.reduce((a, b) => a + b, 0); if (!(sum > 0)) return us.map(() => 0);
    const f = totalUnits / sum, sc = us.map(u => u * f), base = sc.map(v => Math.floor(v + 1e-9));
    let left = Math.round(totalUnits) - base.reduce((a, b) => a + b, 0);
    sc.map((v, i) => [v - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { base[i]++; left--; } });
    return base;
  }

  // ---------------- status ----------------
  const P = { ready: false, loading: false, err: '', noTbl: false, run: 0, busy: false, mode: 'full',
    periode: null, tab: 'hitung', tglPO: '', reqCustom: '', tt: [], all: [], hid: new Set(), estDate: null, reqFrom: null, reqTo: null, rows: [], pos: [], pal: new Map(), info: {}, nw: 0,
    cfg: { target: 30, cp: 77, kend: Object.assign({}, KEND0) } };
  const pk = (id, plu) => id + '|' + plu;
  const isDisc = plu => { const r = (P.all || []).find(x => x.plu === plu); return !!(r && r.disc); };
  const palOf = (id, plu) => isDisc(plu) ? 0 : (P.pal.get(pk(id, plu)) || 0);   // item discontinue: pallet selalu 0
  const capOf = po => Number(P.cfg.kend[po.kendaraan]) || 0;
  // daftar kendaraan urut tonase terkecil -> terbesar (TRONTON, JUMBO, BUILT-UP), tidak tergantung urutan data tersimpan
  const kendKeys = () => Object.keys(P.cfg.kend).sort((a, b) => (Number(P.cfg.kend[a]) || 0) - (Number(P.cfg.kend[b]) || 0));
  const cpOf = po => Number(po.ctn_pallet) || P.cfg.cp || 77;
  const root = () => Q('#vPoTakaki');

  // ---------------- gaya ----------------
  function css() {
    if (Q('#ptCss')) return;
    const s = document.createElement('style'); s.id = 'ptCss';
    s.textContent = `
#vPoTakaki{--p-nv0:#0d1433;--p-nv2:#1a2656;--p-nv3:#27346f;--p-gd:#f5b800;--p-tl:#0e8583;--p-tl2:#0b6f6d;--p-ln:#e3e7f3;--p-zb:#f7f8fc;--p-ink:#161d3f;--p-mu:#6b7392}
#vPoTakaki .ic{width:16px;height:16px;flex:none}
/* ===== header gelap ===== */
#vPoTakaki .pt-top{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:14px 22px;margin-top:8px;border-radius:18px;background:var(--p-nv0);color:#fff;box-shadow:0 10px 28px rgba(13,20,51,.25)}
#vPoTakaki .pt-ico{width:46px;height:46px;border-radius:13px;background:linear-gradient(135deg,#ffb020,#f26b1d);display:grid;place-items:center;flex:none}
#vPoTakaki .pt-ico svg{width:24px;height:24px;fill:none;stroke:#fff!important;color:#fff!important;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#vPoTakaki .pt-t{font-weight:800;font-size:19px;color:#fff;letter-spacing:.01em;line-height:1.2}
#vPoTakaki .pt-s{font-size:12.5px;color:#aab3d6;margin-top:2px}
#vPoTakaki input.pt-rq{font:inherit;font-size:12.5px;color:#aab3d6;border:1px dashed transparent;background:transparent;border-radius:6px;padding:0 4px;margin:0 0 0 -4px;width:auto;min-width:0;max-width:100%;box-shadow:none}
#vPoTakaki input.pt-rq:hover{border-color:#5a6699;background:rgba(255,255,255,.06)}#vPoTakaki input.pt-rq:focus{outline:2px solid var(--p-gd);border-color:transparent;background:#fff;color:#111}
#vPoTakaki .pt-seg{display:inline-flex;gap:2px;padding:4px;border-radius:99px;background:#1c2753;margin-left:14px}
#vPoTakaki .pt-seg button{border:0;border-radius:99px;padding:7px 20px;font-weight:700;font-size:13px;background:transparent;color:#c9d0ee;cursor:pointer;transition:background .15s,color .15s}
#vPoTakaki .pt-seg button:hover{color:#fff}
#vPoTakaki .pt-seg button.on{background:var(--p-gd);color:#1a1400}
#vPoTakaki .pt-btn{border:0;border-radius:11px;padding:9px 16px;font-weight:700;font-size:13px;background:#232d5c;color:#fff;cursor:pointer;display:inline-flex;gap:7px;align-items:center;transition:filter .15s}
#vPoTakaki .pt-btn:hover{filter:brightness(1.15)}#vPoTakaki .pt-btn:disabled{opacity:.5;cursor:not-allowed}
#vPoTakaki .pt-btn.gd{background:var(--p-gd);color:#1a1400}
#vPoTakaki .pt-top .ic{color:currentColor!important;stroke:currentColor}
/* ===== kartu ringkasan ===== */
#vPoTakaki .pt-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-top:14px}
@media (max-width:1100px){#vPoTakaki .pt-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){#vPoTakaki .pt-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
#vPoTakaki .pt-kp{position:relative;background:#fff;border:1px solid var(--p-ln);border-radius:16px;padding:13px 16px 12px 18px;overflow:hidden;box-shadow:0 1px 3px rgba(20,30,70,.05)}
#vPoTakaki .pt-kp:before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--c)}
#vPoTakaki .pt-kp small{display:block;font-size:10.5px;font-weight:700;letter-spacing:.07em;color:var(--p-mu);text-transform:uppercase}
#vPoTakaki .pt-kp b{display:block;font-size:29px;font-weight:800;color:var(--p-nv0);line-height:1.15;margin-top:3px;font-variant-numeric:tabular-nums}
#vPoTakaki .pt-kp span{display:block;font-size:12.5px;color:#7a8199;margin-top:1px}
/* ===== kontrol ===== */
#vPoTakaki .pt-ctl{display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap;margin-top:14px;padding:14px 20px;background:#fff;border:1px solid var(--p-ln);border-radius:16px;box-shadow:0 1px 3px rgba(20,30,70,.05)}
#vPoTakaki .pt-ctl label{display:block;font-size:10.5px;font-weight:700;letter-spacing:.07em;color:var(--p-mu);text-transform:uppercase;margin-bottom:5px}
#vPoTakaki .pt-in{border:1px solid #dfe3f1;border-radius:11px;background:#fff;padding:8px 14px;font:inherit;font-size:14px;color:var(--p-ink);height:40px;width:auto;box-shadow:none}
#vPoTakaki .pt-in.n{text-align:right;color:#1f4fd8;font-weight:800}
#vPoTakaki .pt-in:focus{outline:2px solid var(--p-gd);border-color:transparent}
#vPoTakaki .pt-act{height:40px;border-radius:11px;padding:0 18px;font-weight:700;font-size:13.5px;cursor:pointer;display:inline-flex;gap:7px;align-items:center;border:1px solid #dfe3f1;background:#fff;color:var(--p-ink)}
#vPoTakaki .pt-act:hover{background:#f5f6fb}
#vPoTakaki .pt-act.gd{background:var(--p-gd);border-color:var(--p-gd);color:#1a1400}#vPoTakaki .pt-act.gd:hover{filter:brightness(1.06)}
#vPoTakaki .pt-act:disabled{opacity:.5;cursor:not-allowed}
#vPoTakaki .pt-act .ic{color:currentColor!important;stroke:currentColor}
#vPoTakaki .pt-note{align-self:center;font-size:11.5px;color:var(--p-mu)}
/* ===== tabel ===== */
#vPoTakaki .pt-kbar{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin-top:10px;padding:14px 16px;background:#fff;border:1px solid #dfe3f1;border-radius:14px;box-shadow:0 2px 10px rgba(20,30,70,.06)}
#vPoTakaki .pt-kbar label{display:block;font-size:11px;font-weight:700;color:#6b7399;margin-bottom:4px}
#vPoTakaki .pt-kbar input.in{width:170px!important;height:36px;box-sizing:border-box;margin:0}
#vPoTakaki .pt-kbar button{height:36px;box-sizing:border-box;margin:0;padding:0 16px;font-size:13px;white-space:nowrap;border-radius:10px}
#vPoTakaki .pt-kbar #ptRekap{margin-left:auto}
#vPoTakaki .pt-kbar .n{flex-basis:100%;border-top:1px solid #eef0f7;padding-top:8px;font-size:12px;color:#6b7399}
@media (max-width:560px){#vPoTakaki .pt-kbar #ptRekap{margin-left:0;width:100%;justify-content:center}}
#vPoTakaki .pt-wrap{overflow-x:auto;overflow-y:hidden;margin-top:14px;border:1px solid #dfe3f1;border-radius:16px;background:#fff;box-shadow:0 2px 12px rgba(20,30,70,.07);max-width:100%}
#vPoTakaki table.pt-tb{border-collapse:separate;border-spacing:0;font-size:12.5px;line-height:1.25;color:var(--p-ink);width:max-content!important;min-width:100%!important;max-width:none!important;table-layout:auto}
#vPoTakaki .pt-tb th{position:sticky;top:0;z-index:2;background:var(--p-nv2);color:#fff;padding:8px 9px;font-size:10.5px;font-weight:700;letter-spacing:.05em;text-align:center;white-space:nowrap;text-transform:uppercase;border-right:1px solid rgba(255,255,255,.07);border-bottom:1px solid rgba(255,255,255,.07)}
#vPoTakaki .pt-tb th small{display:block;font-size:10px;font-weight:600;letter-spacing:0;text-transform:none;opacity:.8;margin-top:1px}
#vPoTakaki .pt-tb th.k{background:var(--p-nv0)}
#vPoTakaki .pt-tb th.al{text-align:left}
#vPoTakaki .pt-tb th.band{color:var(--p-gd);letter-spacing:.3em;padding:10px}
#vPoTakaki .pt-tb th.po{text-transform:none;letter-spacing:0;font-size:11.5px;padding:7px 10px}
#vPoTakaki .pt-tb th.ps{background:#e8ebf6;color:#5a6388;border-bottom-color:#dde1ef;border-right-color:#dde1ef}
#vPoTakaki .pt-tb th.tp{background:var(--p-gd);color:#1a1400;border-right-color:rgba(0,0,0,.06)}
#vPoTakaki .pt-tb th.st,#vPoTakaki .pt-tb th.bf{background:var(--p-nv3)}
#vPoTakaki .pt-tb th.ds{background:var(--p-tl)}
#vPoTakaki .pt-tb th.dss{background:var(--p-tl2)}
#vPoTakaki .pt-tb th.lt{background:#e8ebf6;color:#1b2352;border-right-color:#dde1ef;border-bottom-color:#dde1ef}
#vPoTakaki .pt-tb th.lts{background:#f1f3fa;color:#1b2352;border-right-color:#dde1ef;border-bottom-color:#dde1ef;letter-spacing:.03em}
#vPoTakaki .pt-tb td.rmc{padding:0 4px;text-align:center}
#vPoTakaki .pt-poh1{display:flex;align-items:center;gap:6px;justify-content:center}
#vPoTakaki .pt-poh2{display:flex;align-items:center;gap:6px;justify-content:center;margin-top:5px;font-weight:600}
#vPoTakaki .pt-sel{position:relative;display:inline-block}
#vPoTakaki .pt-sel:after{content:"\\25BE";position:absolute;right:8px;top:50%;transform:translateY(-52%);font-size:10px;color:#1b2352;pointer-events:none}
#vPoTakaki .pt-tb select.pt-kd{appearance:none;-webkit-appearance:none;border:0;border-radius:99px;background:#fff;color:#1b2352;font:inherit;font-size:11.5px;font-weight:700;height:21px;padding:0 24px 0 10px;cursor:pointer;box-shadow:none;width:auto}
#vPoTakaki .pt-dtw{position:relative;display:inline-block;background:#fff;color:#1b2352;border-radius:99px;padding:1px 12px;font-size:11.5px;font-weight:700;height:21px;line-height:19px;cursor:pointer}
#vPoTakaki .pt-dtw input.pt-dt{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;padding:0;margin:0;border:0}
#vPoTakaki .pt-x{cursor:pointer;opacity:.6;font-size:15px;line-height:1;padding:0 2px;color:#c9d0ee}#vPoTakaki .pt-x:hover{opacity:1;color:#ff8d9a}
/* kolom kiri menempel saat digeser; lebar diukur JS -> --w0 / --w1 */
#vPoTakaki .pt-tb .sk0,#vPoTakaki .pt-tb .sk1,#vPoTakaki .pt-tb .sk2,#vPoTakaki .pt-tb .skg{position:sticky}
#vPoTakaki .pt-tb .sk0{left:0}
#vPoTakaki .pt-tb .sk1{left:var(--w0,0px)}
#vPoTakaki .pt-tb .sk2{left:calc(var(--w0,0px) + var(--w1,0px))}
#vPoTakaki .pt-tb .skg{left:0}
#vPoTakaki .pt-tb td.sk0,#vPoTakaki .pt-tb td.sk1,#vPoTakaki .pt-tb td.sk2,#vPoTakaki .pt-tb td.skg{z-index:3}
#vPoTakaki .pt-tb th.sk0,#vPoTakaki .pt-tb th.sk1,#vPoTakaki .pt-tb th.sk2{z-index:5}
#vPoTakaki .pt-tb .sk2,#vPoTakaki .pt-tb .skg{box-shadow:3px 0 5px -2px rgba(13,20,51,.22)}
@media (max-width:640px){
  #vPoTakaki .pt-tb .sk1,#vPoTakaki .pt-tb .skg{position:static;z-index:auto;box-shadow:none}
  #vPoTakaki .pt-tb .sk2{left:var(--w0,0px)}
}
#vPoTakaki .pt-tb td{padding:3px 9px;border-bottom:1px solid #eef0f7;white-space:nowrap;text-align:right;height:27px;background:#fff;font-variant-numeric:tabular-nums}
#vPoTakaki .pt-tb tbody tr:nth-child(even) td{background:var(--p-zb)}
#vPoTakaki .pt-tb td.l{text-align:left}#vPoTakaki .pt-tb td.c{text-align:center}
#vPoTakaki .pt-tb td.sk0{color:#7a819c}
#vPoTakaki .pt-tb td.sk1{color:#7a819c;border-left:3px solid transparent}
#vPoTakaki .pt-tb td.dsc{font-weight:700}
#vPoTakaki .pt-tb td.frc{color:#7a819c}
#vPoTakaki .pt-tb td.cn{font-weight:700}
#vPoTakaki .pt-tb tbody tr td.core{background:#e9f7ee}
#vPoTakaki .pt-tb tbody tr td.sk1.core{border-left-color:#34b27b}
#vPoTakaki .pt-tb tbody tr.disc td{background:#fdeff1}
#vPoTakaki .pt-tb tbody tr.disc td.sk1{border-left-color:#e5737f}
#vPoTakaki .pt-tb tbody tr td.tot{background:#fff6d6;font-weight:800}
#vPoTakaki .pt-tb tbody tr td.pt-jt{background:#fff6c8}
#vPoTakaki .pt-tb td.bf{color:var(--p-mu);min-width:62px}
#vPoTakaki .pt-tb td.avg{color:#6b7392}
#vPoTakaki .pt-tb td.z{color:#c0172b;font-weight:700}
#vPoTakaki .pt-tb td.neg{color:#c00000}
#vPoTakaki .pt-bd{display:inline-block;min-width:34px;text-align:center;padding:1px 10px;border-radius:99px;font-weight:800}
#vPoTakaki .pt-bd.r{background:#fde2e4;color:#c0172b}
#vPoTakaki .pt-bd.y{background:#fff0b8;color:#8a6200}
#vPoTakaki .pt-bd.g{background:#d8f3e2;color:#0f7a3c}
#vPoTakaki input.pt-p{width:54px;border:0;border-radius:8px;background:#edf1ff;text-align:right;font:inherit;font-weight:700;padding:2px 9px;color:#1f4fd8;height:22px;box-shadow:none}
#vPoTakaki input.pt-p:placeholder-shown{background:#f0f2f9}
#vPoTakaki input.pt-p::placeholder{color:transparent}
#vPoTakaki input.pt-p:hover{background:#dfe6ff}#vPoTakaki input.pt-p:focus{outline:2px solid var(--p-gd);background:#fff}
#vPoTakaki input.pt-p:disabled{cursor:not-allowed;opacity:.5}
#vPoTakaki .pt-tb tbody tr.gt td{background:var(--p-nv0);color:#fff;font-weight:800;border-bottom:0;height:36px}
#vPoTakaki input.pt-gd{width:56px;border:0;border-radius:99px;background:var(--p-gd);text-align:center;font:inherit;font-weight:800;padding:2px 6px;color:#1a1400;height:22px;box-shadow:none}
#vPoTakaki input.pt-gd:focus{outline:2px solid #fff}
#vPoTakaki .pt-tb tbody tr.cp td{background:#fff1df;color:#8a5200;font-weight:700;border-bottom:0;height:30px}
/* ===== legenda & tonase ===== */
#vPoTakaki .pt-leg{display:flex;gap:6px 16px;flex-wrap:wrap;font-size:11.5px;color:var(--p-mu);padding:12px 4px 0;align-items:center}
#vPoTakaki .pt-leg>span{display:inline-flex;align-items:center;gap:6px}
#vPoTakaki .pt-sw{display:inline-block;width:18px;height:13px;border-radius:4px;border:1px solid}
#vPoTakaki .pt-sw.cr{background:#e9f7ee;border-color:#9fd9b8}
#vPoTakaki .pt-sw.dc{background:#fdeff1;border-color:#f0aab3}
#vPoTakaki .pt-sw.r{background:#fde2e4;border-color:#f0aab3}
#vPoTakaki .pt-sw.y{background:#fff0b8;border-color:#ecd277}
#vPoTakaki .pt-sw.g{background:#d8f3e2;border-color:#9fd9b8}
#vPoTakaki .pt-ton{display:inline-block;margin-top:12px;background:#fff1df;border:1px solid #f1d3ad;border-radius:12px;padding:9px 14px;font-size:12px;color:#8a5200}
#vPoTakaki .pt-ton table{border-collapse:collapse;width:auto;min-width:0;margin-top:3px}#vPoTakaki .pt-ton td{padding:2px 8px 2px 0}
#vPoTakaki .pt-ton input{width:72px;text-align:right;font:inherit;font-weight:700;padding:2px 6px;border:1px solid #e3c79f;border-radius:7px;background:#fff;color:#1f4fd8}
#vPoTakaki .pt-er{color:#b00020}
/* ===== mode ringkas (layar) ===== */
#vPoTakaki .pt-top{padding:7px 12px;gap:8px;border-radius:12px;margin-top:4px}
#vPoTakaki .pt-ico{width:30px;height:30px;border-radius:9px}
#vPoTakaki .pt-ico svg{width:17px;height:17px}
#vPoTakaki .pt-t{font-size:14px}
#vPoTakaki .pt-s{font-size:11px;margin-top:0}
#vPoTakaki .pt-seg{padding:2px;margin-left:4px}
#vPoTakaki .pt-seg button{padding:4px 12px;font-size:12px}
#vPoTakaki .pt-btn{padding:5px 10px;font-size:12px;border-radius:8px}
#vPoTakaki .pt-kpis{gap:6px;margin-top:6px}
#vPoTakaki .pt-kp{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:6px;padding:4px 8px 4px 11px;border-radius:9px}
#vPoTakaki .pt-kp:before{width:3px}
#vPoTakaki .pt-kp small{width:100%;font-size:9px;letter-spacing:.03em}
#vPoTakaki .pt-kp b{font-size:17px;margin-top:0}
#vPoTakaki .pt-kp span{font-size:10.5px;margin-top:0}
#vPoTakaki .pt-ctl{gap:8px;margin-top:6px;padding:6px 10px;border-radius:10px}
#vPoTakaki .pt-ctl label{font-size:9px;margin-bottom:2px}
#vPoTakaki .pt-in{height:28px;padding:2px 8px;font-size:12px;border-radius:8px}
#vPoTakaki .pt-act{height:28px;padding:0 10px;font-size:12px;border-radius:8px}
#vPoTakaki .pt-wrap{margin-top:6px;border-radius:10px}
#vPoTakaki table.pt-tb{font-size:11px;line-height:1.15}
#vPoTakaki .pt-tb th{padding:3px 5px;font-size:9.5px;letter-spacing:.02em}
#vPoTakaki .pt-tb th.band{padding:4px}
#vPoTakaki .pt-tb th.po{padding:3px 5px;font-size:10.5px}
#vPoTakaki .pt-poh2{margin-top:2px}
#vPoTakaki .pt-tb td{padding:1px 5px;height:21px}
#vPoTakaki .pt-tb td.bf{min-width:44px}
#vPoTakaki .pt-bd{min-width:26px;padding:0 6px}
#vPoTakaki input.pt-p{width:42px;height:18px;padding:0 5px;border-radius:5px}
`;
    document.head.appendChild(s);
  }

  // baris item mengikuti urutan & penanda core halaman Stock DCF
  const mapRows = rows => { const SD = window.PBSTOKDCF; return rows.map(r => { const k = String(r.i.plu_dc).trim(); return { plu: k, raw: r.i.plu_dc, desk: r.i.deskripsi, core: !!r.i.core, disc: !!r.i.discontinue, s1: Number(r.estLast != null ? r.estLast : r.est3) || 0,   // Est. STOCK kolom terakhir di Stock DCF (termasuk minggu Est. PB tambahan)
         qc: Number(r.qc) || 0, frc: (SD.X.qpd[k] || {}).frc || 0 }; }); };

  // ---------------- data ----------------
  async function load(force) {
    const run = ++P.run; P.loading = true; P.err = ''; P.noTbl = false; paint();
    try {
      const SD = window.PBSTOKDCF; if (!SD) throw new Error('modul Stock DCF belum termuat');
      await SD.est15(!!force);
      if (run !== P.run) return;
      const C = SD.calcStok();
      if (!C.to2) throw new Error('Belum ada data stock DCF - unggah dulu di Stock DCF > Data Exp Date');
      setDates(C);
      P.all = mapRows(C.rows);
      const s = sbc();
      const [po, cf, inf] = await Promise.all([
        s.from('potakaki_po').select('*').eq('periode', P.periode).order('urut'),
        s.from('potakaki_cfg').select('key,value'),
        s.rpc('potakaki_info')]);
      if (run !== P.run) return;
      const miss = e => e && (e.code === '42P01' || e.code === 'PGRST202' || e.code === 'PGRST205' || /potakaki/i.test(e.message || ''));
      if (miss(po.error) || miss(cf.error) || miss(inf.error)) { P.noTbl = true; throw new Error('Tabel/fungsi PO TAKAKI belum ada di Supabase'); }
      P.pos = must(po);
      P.pal = new Map();
      if (P.pos.length) must(await s.from('potakaki_po_item').select('po_id,plu_dc,pallet').in('po_id', P.pos.map(p => p.id))).forEach(r => P.pal.set(pk(r.po_id, String(r.plu_dc).trim()), Number(r.pallet) || 0));
      P.cfg = { target: 30, cp: 77, kend: Object.assign({}, KEND0) }; P.reqCustom = ''; P.hid = new Set(); P.tt = [];
      must(cf).forEach(r => {
        if (r.key === 'item_hidden' && Array.isArray(r.value)) P.hid = new Set(r.value.map(v => String(v).trim()));
        if (r.key === 'request_text|' + P.periode && typeof r.value === 'string') P.reqCustom = r.value.trim();
        if (r.key === 'po_titipan|' + P.periode && Array.isArray(r.value)) P.tt = r.value.map(t => ({ id: String(t.id), nama: String(t.nama || ''), ctn: Object.assign({}, t.ctn) }));
        if (r.key === 'target_dsi' && Number(r.value) > 0) P.cfg.target = Number(r.value);
        if (r.key === 'ctn_pallet' && Number(r.value) > 0) P.cfg.cp = Number(r.value);
        if (r.key === 'kendaraan' && r.value && typeof r.value === 'object') P.cfg.kend = r.value;
      });
      P.info = {}; P.nw = 0;
      must(inf).forEach(r => { P.info[String(r.plu).trim()] = { toko: Number(r.jml_toko) || 0, avg: Number(r.avg_pb) || 0 }; P.nw = Number(r.n_minggu) || P.nw; });
      P.rows = P.all.filter(r => !P.hid.has(r.plu)); P.ready = true; P.at = Date.now();
    } catch (e) { if (run !== P.run) return; P.ready = false; P.err = e.message || String(e); }
    P.loading = false; paint();
  }

  // ---------------- hitung tampilan ----------------
  function calc() {
    const pos = P.pos;
    const rows = P.rows.map(r => {
      const inf = P.info[r.plu] || { toko: 0, avg: 0 };
      const ctn = pos.map(po => toCtn(palOf(po.id, r.plu), cpOf(po)));
      const tot = ctn.reduce((a, b) => a + b, 0), s2 = r.s1 + tot;
      const buf = s => inf.avg > 0 ? Math.max(0, (s - inf.avg) / inf.avg) : 0;
      return { r, inf, ctn, tot, s2, b1: buf(r.s1), b2: buf(s2), d1: r.qc > 0 ? r.s1 / r.qc : null, d2: r.qc > 0 ? s2 / r.qc : null };
    });
    const T = { pal: pos.map(() => 0), ctn: pos.map(() => 0), tot: 0, s1: 0, s2: 0, qc: 0, avg: 0 };
    rows.forEach(x => { x.ctn.forEach((v, k) => { T.ctn[k] += v; T.pal[k] += palOf(pos[k].id, x.r.plu); }); T.tot += x.tot; T.s1 += x.r.s1; T.s2 += x.s2; T.qc += x.r.qc; T.avg += x.inf.avg; });
    return { rows, T };
  }
  const reco = () => recommend(P.rows, P.cfg.target, P.cfg.kend, P.cfg.cp, P.mode);

  // baris "Muatan kendaraan": 100% penuh -> hanya nama kendaraan (mis. TRONTON); selain itu + sisa / kapasitas
  function muatText(po, used) {
    const cap = capOf(po); if (!cap) return po.kendaraan || '-';
    const left = cap - used;
    if (left === 0) return po.kendaraan;
    const pct = left > 0 ? Math.floor(used / cap * 100) : Math.round(used / cap * 100);   // tidak dibulatkan ke 100% bila belum penuh
    return po.kendaraan + ' · ' + (left < 0 ? 'Lebih ' + n0(-left) : 'Sisa ' + n0(left)) + ' / ' + n0(cap) + ' (' + pct + '%)';
  }

  // ---------------- tampilan ----------------
  // periode default "23 - 28 NOVEMBER 2026"
  // periode request pengiriman tetap (minggu setelah Est. STOCK 22 Nov, mis. 23-28 Nov); minggu Est. PB tambahan di Stock DCF hanya menggeser
  // tanggal Est. STOCK / DSI di judul kolom (mis. 29 Nov) karena stock yang dipakai adalah Est. STOCK terakhir
  function setDates(C) {
    const tL = C.toLast || C.to2;
    P.estDate = addD(tL, 1); P.reqFrom = addD(C.to2, 2); P.reqTo = addD(C.to2, 7); P.periode = P.reqFrom;
    P.hdrDate = tL !== C.to2 ? P.estDate : null;
  }
  const hdrD = () => P.hdrDate || P.reqTo;
  const reqPeriod = () => { const sm = pd(P.reqFrom).getUTCMonth() === pd(P.reqTo).getUTCMonth(); return (sm ? pd(P.reqFrom).getUTCDate() : dml(P.reqFrom).toUpperCase()) + ' - ' + dml(P.reqTo).toUpperCase() + ' ' + pd(P.reqTo).getUTCFullYear(); };
  const defLine = () => 'REQUEST PENGIRIMAN : ' + reqPeriod();
  // teks baris di bawah judul: bisa diubah administrator (tersimpan per periode), kosong = otomatis
  const reqLine = () => P.reqCustom || defLine();
  const rqSize = v => Math.max(24, Math.min(90, String(v).length + 2));
  const dss = s => pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()] + ' ' + String(pd(s).getUTCFullYear()).slice(2);
  const fmtKirim = s => s ? pd(s).getUTCDate() + ' ' + MON[pd(s).getUTCMonth()] + '/' + pd(s).getUTCFullYear() : 'Pilih tanggal';
  const txT = v => String(Math.round(v * 10) / 10).replace('.', ',');
  const f1 = v => v ? fmtP1(v) : '0';
  // warna DSI akhir: < target-5 merah, target-5 .. < target kuning, >= target hijau (nilai dibulatkan seperti yang tampil)
  const bdc = (d, T) => { const v = Math.round(d); return v < T - 5 ? 'r' : (v < T ? 'y' : 'g'); };
  const pctTxt = v => n0((v || 0) * 100) + '%';
  const legDsi = T => { const lo = T - 5; return ['DSI < ' + txT(lo), 'DSI ' + txT(lo) + '–' + (Number.isInteger(T) ? String(T - 1) : txT(T)), 'DSI ≥ ' + txT(T)]; };
  // lima kartu ringkasan (dipakai halaman, JPG, dan Excel)
  function kpis(R, C) {
    const T = P.cfg.target, cp = P.cfg.cp, TT = C.T, hasQ = P.rows.some(r => r.qc > 0);
    const below = C.rows.filter(x => x.r.qc > 0 && !x.r.disc && x.d2 != null && x.d2 < tgtOf(x.r, T) - 1e-9).length;
    const cnt = {}; R.veh.forEach(v => { cnt[v] = (cnt[v] || 0) + 1; });
    const palT = TT.pal.reduce((a, b) => a + b, 0);
    return [
      { c: '#f5b800', l: 'Rekomendasi', v: R.veh.length + ' PO', s: R.veh.length ? Object.keys(cnt).map(v => cnt[v] + ' × ' + v).join(' + ') : (hasQ ? 'semua item sudah memenuhi target' : 'QPD belum terbaca') },
      { c: '#1a2656', l: 'Terisi sekarang', v: P.pos.length + ' PO', s: n0(TT.tot) + ' ctn · ' + f1(palT) + ' pallet' },
      { c: '#1a2656', l: 'Kebutuhan core ≥ ' + txT(T) + ' hari', v: n0(R.need) + ' ctn', s: f1(R.need / cp) + ' pallet' },
      { c: '#ef6b7b', l: 'Item DSI < target', v: String(below), s: 'setelah PO' },
      { c: '#2fb67c', l: 'DSI total akhir', v: TT.qc > 0 ? n0(TT.s2 / TT.qc) + ' hari' : '-', s: TT.qc > 0 ? 'awal ' + n0(TT.s1 / TT.qc) + ' hari' : '' }
    ];
  }
  function head() {
    const rq = P.reqFrom ? reqLine() : '', ok = P.ready && !P.loading && !P.err;
    return '<div class="pt-top"><span class="pt-ico">' + ic('truck') + '</span><div style="min-width:0"><div class="pt-t">EST. PO TAKAKI JATIM</div><div class="pt-s">'
      + (P.reqFrom && P.tab !== 'kirim' ? '<input class="pt-rq" id="ptRq" size="' + rqSize(rq) + '" value="' + E(rq) + '" spellcheck="false" title="Klik untuk mengubah teks ini (ikut tampil di hasil download). Kosongkan lalu Enter untuk kembali otomatis."> · satuan CTN · hanya administrator' : 'satuan CTN · hanya administrator') + '</div></div>'
      + '<span style="flex:1"></span>'
      + (ok ? '<span class="pt-seg" id="ptSeg"><button data-t="hitung" class="' + (P.tab !== 'kirim' ? 'on' : '') + '">Hitung PO</button><button data-t="kirim" class="' + (P.tab === 'kirim' ? 'on' : '') + '">Kirim PO</button></span>' : '')
      + '<button class="pt-btn" id="ptRl">' + ic('refresh') + ' Muat ulang</button>'
      + (ok ? '<div class="dmw" id="ptDm"><button class="pt-btn gd" id="ptDl">' + ic('down') + ' Download ' + ic('chev') + '</button>'
        + '<div class="dmn"><a data-f="jpg">' + ic('image') + ' JPG</a><a data-f="xls">' + ic('sheet') + ' Excel (.xlsx)</a></div></div>' : '') + '</div>';
  }
  function kpiHtml(R, C) {
    return '<div class="pt-kpis">' + kpis(R, C).map(k => '<div class="pt-kp" style="--c:' + k.c + '"><small>' + E(k.l) + '</small><b>' + E(k.v) + '</b><span>' + E(k.s || '\u00a0') + '</span></div>').join('') + '</div>';
  }
  function ctlHtml(R) {
    return '<div class="pt-ctl"><div><label>Target DSI (hari)</label><input class="pt-in n" id="ptTg" inputmode="decimal" style="width:84px" value="' + E(String(P.cfg.target).replace('.', ',')) + '"></div>'
      + '<div><label>Cara isi otomatis</label><select class="pt-in" id="ptMd"><option value="full"' + (P.mode === 'full' ? ' selected' : '') + '>Kendaraan diisi penuh (DSI diratakan)</option><option value="pas"' + (P.mode === 'pas' ? ' selected' : '') + '>Pas sampai target DSI</option></select></div>'
      + '<button class="pt-act gd" id="ptApply"' + (R.veh.length ? '' : ' disabled') + '>' + ic('spark') + ' Terapkan rekomendasi</button>'
      + '<button class="pt-act" id="ptAdd"' + (P.pos.length >= MAXPO ? ' disabled' : '') + '>' + ic('plus') + ' Tambah PO (mobil)</button>'
      + '<div><label>CTN per pallet</label><input class="pt-in n" id="ptCp" inputmode="decimal" style="width:84px" value="' + E(String(P.cfg.cp).replace('.', ',')) + '" title="Berlaku untuk semua PO"></div>'
      + (P.hid.size ? '<div class="pt-note">' + P.all.filter(r => P.hid.has(r.plu)).length + ' item disembunyikan · atur di Stock DCF &gt; Pengaturan Item</div>' : '') + '</div>';
  }
  function tableHtml() {
    const pos = P.pos, np = pos.length, d1 = hdrD() ? dss(hdrD()) : '';
    const kopt = sel => kendKeys().map(k => '<option' + (k === sel ? ' selected' : '') + '>' + E(k) + '</option>').join('');
    const poh = pos.map((po, i) => '<th colspan="2" class="po"><div class="pt-poh1"><b>PO ' + (i + 1) + '</b><span class="pt-sel"><select class="pt-kd" data-po="' + po.id + '">' + kopt(po.kendaraan) + '</select></span><span class="pt-x" data-del="' + po.id + '" title="Hapus PO ini">×</span></div>'
      + '<div class="pt-poh2">Kirim <label class="pt-dtw"><span class="pt-dtx">' + E(fmtKirim(po.tgl_kirim)) + '</span><input type="date" class="pt-dt" data-po="' + po.id + '" value="' + E(po.tgl_kirim || '') + '" title="Tanggal kirim PO ini"></label></div></th>').join('');
    let h = '<div class="pt-wrap"><table class="pt-tb"><thead>'
      + '<tr class="h1"><th class="k rs sk0" rowspan="3">NO</th><th class="k al rs sk1" rowspan="3">PLU DC</th><th class="k al rs sk2" rowspan="3">DESCRIPTION</th><th class="k rs" rowspan="3">FRC</th>'
      + '<th class="band" colspan="' + (np ? np * 2 : 2) + '">PO TAKAKI</th><th class="tp rs" rowspan="2">TOTAL<br>PO</th>'
      + '<th class="st" colspan="2">EST. STOCK DCF<small>' + E(d1) + '</small></th><th class="bf rs" rowspan="3">BUFFER %</th><th class="ds" colspan="2">DSI DCF<small>' + E(d1) + '</small></th>'
      + '<th class="lt rs" rowspan="2">QPD<br>(Ctn)</th><th class="lt rs" rowspan="2">JML TOKO<br>JUAL</th><th class="lt">AVERAGE</th></tr>'
      + '<tr class="h2">' + (np ? poh : '<th colspan="2" class="po">belum ada PO</th>')
      + '<th class="st rs" rowspan="2">AWAL</th><th class="st rs" rowspan="2">AKHIR</th><th class="dss rs" rowspan="2">AWAL</th><th class="dss rs" rowspan="2">AKHIR</th><th class="lt">OUTB (PB)</th></tr>'
      + '<tr class="h3">' + (np ? pos.map(() => '<th class="ps">PALLET</th><th class="ps">CTN</th>').join('') : '<th class="ps">PALLET</th><th class="ps">CTN</th>')
      + '<th class="tp">CTN</th><th class="lts">per hari</th><th class="lts">(toko)</th><th class="lts">PER WEEK</th></tr></thead><tbody>';
    P.rows.forEach((r, n) => {
      const k = E(r.plu), inf = P.info[r.plu] || {};
      h += '<tr data-p="' + k + '"' + (r.disc ? ' class="disc"' : '') + '><td class="c sk0">' + (n + 1) + '</td><td class="l sk1' + (r.core ? ' core' : '') + '">' + k + '</td><td class="l dsc sk2' + (r.core ? ' core' : '') + '">' + E(r.desk) + '</td><td class="c frc">' + (r.frc ? n0(r.frc) : '-') + '</td>'
        + (np ? pos.map(po => '<td class="pl"><input class="pt-p" inputmode="decimal" placeholder=" "' + (r.disc ? ' disabled title="Item discontinue - tidak bisa diisi"' : '') + ' data-po="' + po.id + '" data-p="' + k + '" value="' + fmtP(palOf(po.id, r.plu)) + '"></td><td class="cn" data-k="c|' + po.id + '|' + k + '"></td>').join('') : '<td class="pl"></td><td></td>')
        + '<td class="tot" data-k="t|' + k + '"></td><td data-k="s1|' + k + '"></td><td data-k="s2|' + k + '"></td><td class="bf" data-k="b2|' + k + '"></td>'
        + '<td data-k="d1|' + k + '"></td><td data-k="d2|' + k + '"></td><td>' + q1(r.qc) + '</td><td class="pt-jt">' + (inf.toko ? n0(inf.toko) : '-') + '</td><td class="avg">' + (inf.avg ? n0(inf.avg) : '-') + '</td></tr>';
    });
    h += '<tr class="gt"><td class="l skg" colspan="3">Grand Total</td><td></td>' + (np ? pos.map(po => '<td data-k="gp|' + po.id + '"></td><td data-k="gc|' + po.id + '"></td>').join('') : '<td></td><td></td>')
      + '<td data-k="gt"></td><td data-k="gs1"></td><td data-k="gs2"></td><td data-k="gb2"></td><td data-k="gd1"></td><td class="gdc"><input class="pt-gd" inputmode="decimal" title="Klik untuk mengatur DSI total akhir: pallet semua PO disesuaikan proporsional" value=""></td><td data-k="gq"></td><td></td><td data-k="ga"></td></tr>'
      + '<tr class="cp"><td class="l skg" colspan="3">Muatan kendaraan</td><td></td>' + (np ? pos.map(po => '<td colspan="2" data-k="cap|' + po.id + '"></td>').join('') : '<td colspan="2"></td>') + '<td colspan="9"></td></tr>'
      + '</tbody></table></div>';
    return h;
  }
  function legHtml() {
    const L = legDsi(P.cfg.target);
    return '<div class="pt-leg"><span><i class="pt-sw cr"></i>Item core</span><span><i class="pt-sw dc"></i>Item discontinue</span>'
      + '<span><i class="pt-sw r"></i><u id="ptL1" style="text-decoration:none">' + E(L[0]) + '</u></span><span><i class="pt-sw y"></i><u id="ptL2" style="text-decoration:none">' + E(L[1]) + '</u></span><span><i class="pt-sw g"></i><u id="ptL3" style="text-decoration:none">' + E(L[2]) + '</u></span>'
      + '</div>';
  }
  function tonHtml() {
    return '<div class="pt-ton"><b>Tonase Kendaraan (ctn)</b><table>' + kendKeys().map(k => '<tr><td><input class="pt-cap" data-k="' + E(k) + '" inputmode="numeric" value="' + n0(P.cfg.kend[k]) + '"></td><td>' + E(k) + '</td></tr>').join('') + '</table></div>';
  }
  function paint() {
    const el = root(); if (!el) return; css();
    if (!adm()) { el.innerHTML = '<div class="card empty" style="margin-top:10px">Halaman ini hanya untuk administrator.</div>'; return; }
    if (P.loading) { el.innerHTML = head() + '<div class="card empty" style="margin-top:12px"><span class="spin"></span><div>Memuat PO TAKAKI…</div></div>'; bindHead(); return; }
    if (P.err || !P.ready) {
      el.innerHTML = head() + '<div class="card empty" style="color:#b00020;margin-top:12px">Gagal memuat: ' + E(P.err || 'belum dimuat')
        + (P.noTbl ? '<br><span class="note">Jalankan <b>migrasi-po-takaki.sql</b> di Supabase (SQL Editor) lalu klik Muat ulang.</span>' : '') + '</div>';
      bindHead(); return;
    }
    if (P.tab === 'kirim') { el.innerHTML = head() + kirimPage(); bindHead(); return; }
    const R = reco(), C = calc();
    el.innerHTML = head() + '<div id="ptKpi">' + kpiHtml(R, C) + '</div>' + ctlHtml(R) + tableHtml() + legHtml() + tonHtml();
    bindHead(); recalc(); fixSticky();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fixSticky);   // ukur ulang setelah font Inter termuat
  }
  // header 3 baris menempel di atas saat tabel digulir: tinggi baris diukur setelah tampil
  function fixSticky() {
    const r1 = Q('#vPoTakaki tr.h1'), r2 = Q('#vPoTakaki tr.h2'), r3 = Q('#vPoTakaki tr.h3'); if (!r1 || !r2 || !r3) return;
    const tb = Q('#vPoTakaki table.pt-tb'), k0 = r1.querySelector('th.sk0'), k1 = r1.querySelector('th.sk1');
    if (tb && k0 && k1) { tb.style.setProperty('--w0', k0.getBoundingClientRect().width + 'px'); tb.style.setProperty('--w1', k1.getBoundingClientRect().width + 'px'); }
    const a = r1.getBoundingClientRect().height, b = r2.getBoundingClientRect().height;
    r2.querySelectorAll('th').forEach(t => { t.style.top = a + 'px'; });
    r3.querySelectorAll('th').forEach(t => { t.style.top = (a + b) + 'px'; });
  }
  const cellOf = k => Q('#vPoTakaki [data-k="' + k + '"]');
  const setT = (k, t) => { const c = cellOf(k); if (c) c.textContent = t; };
  function setBadge(k, d, T) {
    const c = cellOf(k); if (!c) return;
    c.innerHTML = d == null ? '-' : '<span class="pt-bd ' + bdc(d, T) + '">' + n0(d) + '</span>';
  }
  function recalc() {
    const C = calc(), pos = P.pos, tg = P.cfg.target, R = reco();
    C.rows.forEach(x => {
      const p = E(x.r.plu);
      pos.forEach((po, k) => setT('c|' + po.id + '|' + p, x.ctn[k] ? n0(x.ctn[k]) : '-'));
      setT('t|' + p, x.tot ? n0(x.tot) : '-');
      setT('s1|' + p, n0(x.r.s1)); const c1 = cellOf('s1|' + p); if (c1) c1.classList.toggle('z', x.r.s1 <= 0);
      setT('s2|' + p, n0(x.s2)); const c2 = cellOf('s2|' + p); if (c2) c2.classList.toggle('z', x.s2 <= 0);
      setT('b2|' + p, pctTxt(x.b2));
      setT('d1|' + p, x.d1 == null ? '-' : n0(x.d1)); setBadge('d2|' + p, x.d2, tg);
    });
    const T = C.T;
    pos.forEach((po, k) => {
      setT('gp|' + po.id, fmtP1(T.pal[k])); setT('gc|' + po.id, T.ctn[k] ? n0(T.ctn[k]) : '-');
      const cap = capOf(po), left = cap - T.ctn[k], c = cellOf('cap|' + po.id);
      if (c) { c.textContent = muatText(po, T.ctn[k]); c.title = 'Muatan ' + n0(T.ctn[k]) + ' dari ' + n0(cap) + ' ctn (' + po.kendaraan + ')'; c.classList.toggle('neg', left < 0); c.style.textAlign = 'center'; }
    });
    setT('gt', T.tot ? n0(T.tot) : '-'); setT('gs1', n0(T.s1)); setT('gs2', n0(T.s2)); setT('gb2', pctTxt(T.avg > 0 ? Math.max(0, (T.s2 - T.avg) / T.avg) : 0));
    setT('gd1', T.qc > 0 ? n0(T.s1 / T.qc) : '-'); { const gi = Q('#vPoTakaki input.pt-gd'); if (gi && document.activeElement !== gi) gi.value = T.qc > 0 ? n0(T.s2 / T.qc) : ''; } setT('gq', q1(T.qc)); setT('ga', n0(T.avg));
    const kp = Q('#ptKpi'); if (kp) kp.innerHTML = kpiHtml(R, C);
    const ap = Q('#ptApply'); if (ap && !P.busy) ap.disabled = !R.veh.length;
    legDsi(tg).forEach((t, i) => { const e = Q('#ptL' + (i + 1)); if (e) e.textContent = t; });
  }

  // ---------------- download (JPG / Excel) ----------------
  const saveBlob = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
  const fname = ext => 'PO TAKAKI ' + (P.reqFrom || '') + ' s.d. ' + (P.reqTo || '') + '.' + ext;
  const poLabel = (po, i) => 'PO ' + (i + 1) + ' (Kirim ' + (po.tgl_kirim ? dmm(po.tgl_kirim) : '?') + ')';

  // JPG: tampilan sama dengan halaman Hitung PO (header gelap, kartu ringkasan, tabel, legenda, tonase). Gaya inline agar ikut ke gambar.
  async function downloadJpg() {
    const C = calc(), R = reco(), pos = P.pos, np = pos.length, T = C.T, tg = P.cfg.target, d1 = dss(hdrD());
    const FF = "font-family:'Segoe UI','Helvetica Neue',Calibri,Arial,sans-serif;";
    const NV0 = '#0d1433', NV2 = '#1a2656', NV3 = '#27346f', GD = '#f5b800', TL = '#0e8583', TL2 = '#0b6f6d', LT = '#e8ebf6', LT2 = '#f1f3fa', ZB = '#f7f8fc', LN = '#eef0f7', INK = '#161d3f', MU = '#6b7392';
    const th = (t, bg, fg, at, xs) => '<th ' + (at || '') + ' style="' + FF + 'background-color:' + bg + ';color:' + fg + ';font-size:11px;font-weight:700;letter-spacing:.05em;text-align:center;white-space:nowrap;padding:9px 13px;border-right:1px solid rgba(255,255,255,.1);line-height:1.35;' + (xs || '') + '">' + t + '</th>';
    const td = (t, bg, xs, at) => '<td ' + (at || '') + ' style="' + FF + 'background-color:' + bg + ';color:' + INK + ';font-size:13px;white-space:nowrap;text-align:right;padding:5px 13px;border-bottom:1px solid ' + LN + ';' + (xs || '') + '">' + t + '</td>';
    const pill = (t, bg, fg, xs) => '<span style="display:inline-block;background-color:' + bg + ';color:' + fg + ';border-radius:99px;padding:1px 11px;font-weight:700;' + (xs || '') + '">' + t + '</span>';
    const sm = t => '<div style="font-size:10px;font-weight:600;letter-spacing:0;opacity:.85">' + t + '</div>';
    // pallet: angka samar tanpa kotak; SK = sekat tipis antar PO (badan tabel), SKH = di header gelap
    const pal = v => v ? '<span style="color:#8b93b0">' + fmtP(v) + '</span>' : '<span style="color:#c9cede">-</span>';
    const SK = 'border-left:1px solid #cfd4e6;', SKH = 'border-left:1px solid rgba(255,255,255,.35);';
    const BD = { r: ['#fde2e4', '#c0172b'], y: ['#fff0b8', '#8a6200'], g: ['#d8f3e2', '#0f7a3c'] };
    const bd = d => { if (d == null) return '-'; const b = BD[bdc(d, tg)]; return '<span style="display:inline-block;min-width:34px;text-align:center;background-color:' + b[0] + ';color:' + b[1] + ';border-radius:99px;padding:1px 10px;font-weight:800">' + n0(d) + '</span>'; };
    const dsh = '<span style="color:#b4bad0">-</span>';
    let h = '<div style="' + FF + 'display:inline-block;background-color:#ffffff;padding:22px">'
      // judul: tulisan biasa tanpa latar warna
      + '<div style="padding:0 4px 2px"><div style="' + FF + 'font-weight:800;font-size:21px;color:' + NV0 + ';line-height:1.25">EST. PO TAKAKI JATIM</div>'
      + '<div style="' + FF + 'font-size:13px;color:' + MU + ';padding-top:2px">' + E(reqLine()) + ' · satuan CTN · hanya administrator</div></div>'
      // tabel
      + '<div style="margin-top:12px;background-color:#ffffff;border:1px solid #dfe3f1;border-radius:16px;overflow:hidden"><table cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0"><thead>'
      + '<tr>' + th('NO', NV0, '#fff', 'rowspan="3"') + th('PLU DC', NV0, '#fff', 'rowspan="3"', 'text-align:left;') + th('DESCRIPTION', NV0, '#fff', 'rowspan="3"', 'text-align:left;') + th('FRC', NV0, '#fff', 'rowspan="3"')
      + th('PO TAKAKI', NV2, GD, 'colspan="' + (np ? np * 2 : 2) + '"', 'letter-spacing:.34em;padding:11px;') + th('TOTAL<br/>PO', GD, '#1a1400', 'rowspan="2"')
      + th('EST. STOCK DCF' + sm(E(d1)), NV3, '#fff', 'colspan="2"') + th('BUFFER %', NV3, '#fff', 'rowspan="3"') + th('DSI DCF' + sm(E(d1)), TL, '#fff', 'colspan="2"')
      + th('QPD<br/>(Ctn)', LT, '#1b2352', 'rowspan="2"') + th('JML TOKO<br/>JUAL', LT, '#1b2352', 'rowspan="2"') + th('AVERAGE', LT, '#1b2352') + '</tr>'
      + '<tr>' + (np ? pos.map((po, i) => th('<b>PO ' + (i + 1) + '</b>&#160; Kirim ' + E(po.tgl_kirim ? dmm(po.tgl_kirim) : '? ' + MON[pd(P.reqFrom).getUTCMonth()]), NV2, '#fff', 'colspan="2"', 'letter-spacing:0;' + SKH)).join('') : th('belum ada PO', NV2, '#fff', 'colspan="2"'))
      + th('AWAL', NV3, '#fff', 'rowspan="2"') + th('AKHIR', NV3, '#fff', 'rowspan="2"') + th('AWAL', TL2, '#fff', 'rowspan="2"') + th('AKHIR', TL2, '#fff', 'rowspan="2"') + th('OUTB (PB)', LT, '#1b2352') + '</tr>'
      + '<tr>' + (np ? pos.map(() => th('PALLET', LT, '#5a6388', '', SK) + th('CTN', LT, '#5a6388')).join('') : th('PALLET', LT, '#5a6388') + th('CTN', LT, '#5a6388'))
      + th('CTN', GD, '#1a1400') + th('per hari', LT2, '#1b2352') + th('(toko)', LT2, '#1b2352') + th('PER WEEK', LT2, '#1b2352') + '</tr></thead><tbody>';
    C.rows.forEach((x, n) => {
      const r = x.r, z = n % 2 ? ZB : '#ffffff', cb = r.core ? '#e9f7ee' : (r.disc ? '#fdeff1' : z), wb = r.disc ? '#fdeff1' : z;
      const bar = 'border-left:4px solid ' + (r.core ? '#34b27b' : (r.disc ? '#e5737f' : 'transparent')) + ';';
      h += '<tr>' + td(n + 1, wb, 'text-align:center;color:#7a819c;') + td(E(r.plu), cb, 'text-align:left;color:#7a819c;' + bar) + td(E(r.desk), cb, 'text-align:left;font-weight:700;') + td(r.frc ? n0(r.frc) : '-', wb, 'text-align:center;color:#7a819c;')
        + (np ? pos.map((po, k) => td(pal(palOf(po.id, r.plu)), wb, SK) + td(x.ctn[k] ? n0(x.ctn[k]) : dsh, wb, 'font-weight:700;')).join('') : td(pal(0), wb) + td('', wb))
        + td(x.tot ? n0(x.tot) : dsh, '#fff6d6', 'font-weight:800;') + td(n0(r.s1), wb, r.s1 <= 0 ? 'color:#c0172b;font-weight:700;' : '') + td(n0(x.s2), wb, x.s2 <= 0 ? 'color:#c0172b;font-weight:700;' : '') + td(pctTxt(x.b2), wb, 'color:' + MU + ';')
        + td(x.d1 == null ? dsh : n0(x.d1), wb) + td(bd(x.d2), wb, 'text-align:center;') + td(q1(r.qc), wb) + td(x.inf.toko ? n0(x.inf.toko) : dsh, '#fff6c8') + td(x.inf.avg ? n0(x.inf.avg) : dsh, wb, 'color:' + MU + ';') + '</tr>';
    });
    const g = 'background-color:' + NV0 + ';color:#ffffff;font-weight:800;border-bottom:0;padding:9px 13px;';
    h += '<tr>' + td('Grand Total', NV0, g + 'text-align:left;', 'colspan="3"') + td('', NV0, g)
      + (np ? pos.map((po, k) => td(fmtP1(T.pal[k]), NV0, g + SKH + 'color:#9aa3c7;font-weight:400;') + td(T.ctn[k] ? n0(T.ctn[k]) : '-', NV0, g)).join('') : td('', NV0, g) + td('', NV0, g))
      + td(T.tot ? n0(T.tot) : '-', NV0, g) + td(n0(T.s1), NV0, g) + td(n0(T.s2), NV0, g) + td(pctTxt(T.avg > 0 ? Math.max(0, (T.s2 - T.avg) / T.avg) : 0), NV0, g)
      + td(T.qc > 0 ? n0(T.s1 / T.qc) : '-', NV0, g) + td(T.qc > 0 ? '<span style="display:inline-block;min-width:34px;text-align:center;background-color:' + GD + ';color:#1a1400;border-radius:99px;padding:1px 10px;font-weight:800">' + n0(T.s2 / T.qc) + '</span>' : '-', NV0, g + 'text-align:center;')
      + td(q1(T.qc), NV0, g) + td('', NV0, g) + td(n0(T.avg), NV0, g) + '</tr>';
    if (np) {
      const cp = 'background-color:#fff1df;color:#8a5200;font-weight:700;border-bottom:0;padding:8px 13px;';
      h += '<tr>' + td('Muatan kendaraan', '#fff1df', cp + 'text-align:left;', 'colspan="4"')
        + pos.map((po, k) => { const left = capOf(po) - T.ctn[k]; return td(E(muatText(po, T.ctn[k])), '#fff1df', cp + 'text-align:center;' + (left < 0 ? 'color:#c00000;' : '') + 'border-left:1px solid #e8c99c;', 'colspan="2"'); }).join('')
        + td('', '#fff1df', cp, 'colspan="9"') + '</tr>';
    }
    const L = legDsi(tg), sw = (bg, bc) => '<span style="display:inline-block;width:18px;height:13px;border-radius:4px;background-color:' + bg + ';border:1px solid ' + bc + ';vertical-align:-2px;margin-right:6px"></span>';
    h += '</tbody></table></div>'
      + '<div style="padding:13px 4px 0;font-size:11.5px;color:' + MU + ';white-space:nowrap">' + sw('#e9f7ee', '#9fd9b8') + 'Item core &#160;&#160;&#160;' + sw('#fdeff1', '#f0aab3') + 'Item discontinue &#160;&#160;&#160;'
      + sw('#fde2e4', '#f0aab3') + E(L[0]) + ' &#160;&#160;&#160;' + sw('#fff0b8', '#ecd277') + E(L[1]) + ' &#160;&#160;&#160;' + sw('#d8f3e2', '#9fd9b8') + E(L[2]) + ' &#160;&#160;&#160;'
      + '</div>'
      + '<div style="display:inline-block;margin-top:12px;background-color:#fff1df;border:1px solid #f1d3ad;border-radius:12px;padding:9px 16px;font-size:12px;color:#8a5200"><b>Tonase Kendaraan (ctn)</b>'
      + kendKeys().map(k => '<div><b style="display:inline-block;width:50px;text-align:right;color:#1f4fd8">' + n0(P.cfg.kend[k]) + '</b> ' + E(k) + '</div>').join('') + '</div></div>';
    await htmlToJpg(h, fname('jpg'));
  }

  // html bergaya inline -> JPG (dipakai Hitung PO dan Kirim PO)
  async function htmlToJpg(h, name) {
    const hold = document.createElement('div'); hold.style.cssText = 'position:fixed;left:-99999px;top:0'; hold.innerHTML = h; document.body.appendChild(hold);
    const el = hold.firstElementChild, w = Math.ceil(el.offsetWidth) + 2, ht = Math.ceil(el.offsetHeight) + 2; hold.remove();
    // Ukuran ukur di halaman bisa lebih kecil dari hasil gambar (gaya halaman ikut mempengaruhi) -> kanvas dibuat longgar,
    // lalu dipotong tepat pada isi tabel (piksel non-putih) supaya kolom paling kanan tidak terpotong.
    const W = Math.ceil(w * 1.35) + 240, H = Math.ceil(ht * 1.2) + 120;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">' + h.replace(/&nbsp;/g, '&#160;').replace(/<br>/g, '<br/>') + '</div></foreignObject></svg>';
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('gagal merender gambar')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    let x0 = 0, y0 = 0, x1 = w, y1 = ht;
    try {
      const c0 = document.createElement('canvas'); c0.width = W; c0.height = H;
      const g0 = c0.getContext('2d'); g0.fillStyle = '#fff'; g0.fillRect(0, 0, W, H); g0.drawImage(img, 0, 0);
      const px = g0.getImageData(0, 0, W, H).data; let a = W, b = H, c1 = -1, d1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0, i = y * W * 4; x < W; x++, i += 4) {
        if (px[i] < 245 || px[i + 1] < 245 || px[i + 2] < 245) { if (x < a) a = x; if (x > c1) c1 = x; if (y < b) b = y; if (y > d1) d1 = y; }
      }
      if (c1 >= 0) { x0 = a; y0 = b; x1 = c1 + 1; y1 = d1 + 1; }
    } catch (e) { x1 = Math.min(W, Math.ceil(w * 1.15) + 40); y1 = Math.min(H, Math.ceil(ht * 1.05) + 20); }
    const M = 12, cx = Math.max(0, x0 - M), cy = Math.max(0, y0 - M), cw = Math.min(W, x1 + M) - cx, ch = Math.min(H, y1 + M) - cy;
    const sc = Math.max(1, Math.min(3, Math.floor(14000 / Math.max(cw, ch)))), c = document.createElement('canvas'); c.width = cw * sc; c.height = ch * sc;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(sc, sc); g.translate(-cx, -cy); g.drawImage(img, 0, 0);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .93)); if (!blob) throw new Error('gagal membuat JPG');
    saveBlob(blob, name);
  }

  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      s.onload = () => window.ExcelJS ? ok(window.ExcelJS) : no(new Error('Pustaka Excel gagal dimuat.'));
      s.onerror = () => no(new Error('Pustaka Excel gagal dimuat. Periksa koneksi internet lalu coba lagi.'));
      document.head.appendChild(s);
    });
  }
  // Excel: tampilan sama dengan halaman (header gelap, kartu ringkasan, tabel navy/emas/teal). Memakai rumus (CTN = ROUND(pallet x ctn/plt), STOCK akhir = awal + TOTAL PO,
  // BUFFER = DSI akhir / target - 1, DSI) dan warna DSI otomatis (format bersyarat) agar bisa diedit lagi
  async function downloadXlsx() {
    const EJ = await loadExcelJS(), C = calc(), R = reco(), pos = P.pos, np = pos.length, T = C.T, n = C.rows.length, tg = P.cfg.target, K = kpis(R, C);
    const wb = new EJ.Workbook(), ws = wb.addWorksheet('PO TAKAKI', { properties: { tabColor: { argb: 'FFF5B800' } } });
    const L = c => { let t = ''; while (c > 0) { const m = (c - 1) % 26; t = String.fromCharCode(65 + m) + t; c = Math.floor((c - 1) / 26); } return t; };
    const solid = a => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: a } });
    const bs = c => ({ style: 'thin', color: { argb: c || 'FFE3E7F3' } }), bx = { top: bs(), left: bs(), bottom: bs(), right: bs() };
    const NV0 = 'FF0D1433', NV2 = 'FF1A2656', NV3 = 'FF27346F', GD = 'FFF5B800', TL = 'FF0E8583', TL2 = 'FF0B6F6D', LT = 'FFE8EBF6', LT2 = 'FFF1F3FA', ZB = 'FFF7F8FC', INK = 'FF161D3F', MU = 'FF6B7392';
    const cT = 5 + 2 * np, c1 = cT + 1, cs2 = cT + 2, cb2 = cT + 3, cd1 = cT + 4, cd2 = cT + 5, cq = cT + 6, cj = cT + 7, ca = cT + 8, NC = ca;
    const h1 = 6, h2 = 7, h3 = 8, R0 = 9, RG = R0 + n;     // baris 3 = parameter tersembunyi, baris 4 = kartu ringkasan
    const put = (r, c, v, o) => { const cell = ws.getCell(r, c); if (v !== undefined && v !== null) cell.value = v; o = o || {};
      cell.font = Object.assign({ name: 'Calibri', size: 10, color: { argb: INK } }, o.font || {}); cell.alignment = { vertical: 'middle', horizontal: o.h || 'right', wrapText: !!o.wrap };
      cell.border = o.bd || bx; if (o.fill) cell.fill = solid(o.fill); if (o.nf) cell.numFmt = o.nf; return cell; };
    const merge = (r1, c1_, r2, c2, v, o) => { for (let r = r1; r <= r2; r++) for (let c = c1_; c <= c2; c++) put(r, c, null, o); if (r1 !== r2 || c1_ !== c2) ws.mergeCells(r1, c1_, r2, c2); return put(r1, c1_, v, o); };
    const none = { top: { style: 'thin', color: { argb: 'FFFFFFFF' } }, left: { style: 'thin', color: { argb: 'FFFFFFFF' } }, bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } }, right: { style: 'thin', color: { argb: 'FFFFFFFF' } } };
    // --- judul (pita gelap) ---
    merge(1, 1, 1, NC, 'EST. PO TAKAKI JATIM', { font: { size: 17, bold: true, color: { argb: 'FFFFFFFF' } }, h: 'left', fill: NV0, bd: none }); ws.getRow(1).height = 32;
    merge(2, 1, 2, NC, reqLine() + ' · satuan CTN · hanya administrator', { font: { size: 10, color: { argb: 'FFAAB3D6' } }, h: 'left', fill: NV0, bd: none }); ws.getRow(2).height = 20;
    // --- parameter rumus (baris 3 disembunyikan): target DSI di C3, ctn/plt tiap PO di kolom PALLET ---
    ws.getCell(3, 3).value = tg; ws.getCell(3, 4).value = 'ctn/plt'; ws.getCell(3, 4).font = { name: 'Calibri', size: 9, italic: true }; ws.getCell(3, 4).alignment = { horizontal: 'right' };
    pos.forEach((po, k) => { const c = ws.getCell(3, 5 + 2 * k); c.value = cpOf(po); c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F4FD8' } }; c.alignment = { horizontal: 'center' }; });
    ws.getRow(3).hidden = true;
    ws.getRow(4).hidden = true; ws.getRow(5).height = 8;
    // --- header tabel ---
    const H = (bg, fg) => ({ font: { bold: true, size: 10, color: { argb: fg || 'FFFFFFFF' } }, h: 'center', wrap: true, fill: bg });
    ['NO', 'PLU DC', 'DESCRIPTION', 'FRC'].forEach((t, i) => merge(h1, i + 1, h3, i + 1, t, Object.assign(H(NV0), i === 1 || i === 2 ? { h: 'left' } : {})));
    if (np) merge(h1, 5, h1, 4 + 2 * np, 'PO TAKAKI', H(NV2, GD)); else merge(h1, 5, h1, 6, 'PO TAKAKI', H(NV2, GD));
    pos.forEach((po, k) => { const pc = 5 + 2 * k; merge(h2, pc, h2, pc + 1, 'PO ' + (k + 1) + ' Kirim ' + (po.tgl_kirim ? dmm(po.tgl_kirim) + '/' + pd(po.tgl_kirim).getUTCFullYear() : '?'), H(NV2));
      put(h3, pc, 'PALLET', H(LT, 'FF5A6388')); put(h3, pc + 1, 'CTN', H(LT, 'FF5A6388')); });
    if (!np) { merge(h2, 5, h2, 6, 'belum ada PO', H(NV2)); put(h3, 5, 'PALLET', H(LT, 'FF5A6388')); put(h3, 6, 'CTN', H(LT, 'FF5A6388')); }
    merge(h1, cT, h2, cT, 'TOTAL PO', H(GD, 'FF1A1400')); put(h3, cT, 'CTN', H(GD, 'FF1A1400'));
    merge(h1, c1, h1, cs2, 'EST. STOCK DCF\n' + dss(hdrD()), H(NV3)); merge(h2, c1, h3, c1, 'AWAL', H(NV3)); merge(h2, cs2, h3, cs2, 'AKHIR', H(NV3));
    merge(h1, cb2, h3, cb2, 'BUFFER %', H(NV3));
    merge(h1, cd1, h1, cd2, 'DSI DCF\n' + dss(hdrD()), H(TL)); merge(h2, cd1, h3, cd1, 'AWAL', H(TL2)); merge(h2, cd2, h3, cd2, 'AKHIR', H(TL2));
    merge(h1, cq, h2, cq, 'QPD (Ctn)', H(LT, 'FF1B2352')); put(h3, cq, 'per hari', H(LT2, 'FF1B2352'));
    merge(h1, cj, h2, cj, 'JML TOKO JUAL', H(LT, 'FF1B2352')); put(h3, cj, '(toko)', H(LT2, 'FF1B2352'));
    put(h1, ca, 'AVERAGE', H(LT, 'FF1B2352')); put(h2, ca, 'OUTB (PB)', H(LT, 'FF1B2352')); put(h3, ca, 'PER WEEK', H(LT2, 'FF1B2352'));
    ws.getRow(h1).height = 30; ws.getRow(h2).height = 32; ws.getRow(h3).height = 18;
    const NI = '#,##0', NPL = 'General';
    C.rows.forEach((x, i) => {
      const r = R0 + i, rr = x.r, zb = i % 2 ? ZB : 'FFFFFFFF', wb = rr.disc ? 'FFFDEFF1' : zb, cb = rr.core ? 'FFE9F7EE' : wb, f = (fml, res) => ({ formula: fml, result: res });
      const barC = rr.core ? 'FF34B27B' : (rr.disc ? 'FFE5737F' : null);
      put(r, 1, i + 1, { h: 'center', fill: wb, font: { color: { argb: 'FF7A819C' } } });
      put(r, 2, rr.plu, { h: 'left', nf: '@', fill: cb, font: { color: { argb: 'FF7A819C' } }, bd: barC ? Object.assign({}, bx, { left: { style: 'thick', color: { argb: barC } } }) : bx });
      put(r, 3, rr.desk, { h: 'left', fill: cb, font: { bold: true } }); put(r, 4, rr.frc || '-', { h: 'center', nf: NI, fill: wb, font: { color: { argb: 'FF7A819C' } } });
      pos.forEach((po, k) => { const pc = 5 + 2 * k, pal = palOf(po.id, rr.plu);
        put(r, pc, pal || null, { nf: NPL, font: { color: { argb: 'FF1F4FD8' }, bold: true }, fill: pal ? 'FFEDF1FF' : 'FFF0F2F9' });
        put(r, pc + 1, f('ROUND(' + L(pc) + r + '*' + L(pc) + '$3,0)', x.ctn[k]), { nf: '#,##0;-#,##0;"-"', fill: wb, font: { bold: true } }); });
      if (!np) { put(r, 5, null, { fill: 'FFF0F2F9' }); put(r, 6, null, { fill: wb }); }
      put(r, cT, np ? f('SUM(' + pos.map((po, k) => L(6 + 2 * k) + r).join(',') + ')', x.tot) : 0, { nf: '#,##0;-#,##0;"-"', font: { bold: true, size: 10 }, fill: 'FFFFF6D6' });
      put(r, c1, rr.s1, { nf: NI, fill: wb });
      put(r, cs2, f(L(c1) + r + '+' + L(cT) + r, x.s2), { nf: NI, fill: wb });
      put(r, cb2, f('IF(' + L(ca) + r + '>0,MAX(0,(' + L(cs2) + r + '-' + L(ca) + r + ')/' + L(ca) + r + '),0)', x.b2), { nf: '0%', fill: wb, font: { color: { argb: MU } } });
      put(r, cd1, f('IF(' + L(cq) + r + '>0,' + L(c1) + r + '/' + L(cq) + r + ',"-")', x.d1 == null ? '-' : x.d1), { nf: NI, fill: wb, h: 'right' });
      put(r, cd2, f('IF(' + L(cq) + r + '>0,' + L(cs2) + r + '/' + L(cq) + r + ',"-")', x.d2 == null ? '-' : x.d2), { nf: NI, fill: wb, h: 'center', font: { bold: true } });
      put(r, cq, rr.qc, { nf: rr.qc >= 10 ? NI : '#,##0.0', fill: wb }); put(r, cj, x.inf.toko || null, { nf: NI, fill: 'FFFFF6C8' }); put(r, ca, x.inf.avg, { nf: NI, fill: wb, font: { color: { argb: MU } } });
    });
    // --- Grand Total (gelap) ---
    const G0 = { fill: NV0, font: { bold: true, size: 10, color: { argb: 'FFFFFFFF' } } }, sum = c => 'SUM(' + L(c) + R0 + ':' + L(c) + (RG - 1) + ')', gd = (o) => Object.assign({}, G0, o || {});
    merge(RG, 1, RG, 4, 'Grand Total', gd({ h: 'left' }));
    pos.forEach((po, k) => { put(RG, 5 + 2 * k, { formula: n ? sum(5 + 2 * k) : '0', result: T.pal[k] }, gd({ nf: NPL })); put(RG, 6 + 2 * k, { formula: n ? sum(6 + 2 * k) : '0', result: T.ctn[k] }, gd({ nf: NI })); });
    if (!np) { put(RG, 5, null, G0); put(RG, 6, null, G0); }
    put(RG, cT, { formula: n ? sum(cT) : '0', result: T.tot }, gd({ nf: NI })); put(RG, c1, { formula: n ? sum(c1) : '0', result: T.s1 }, gd({ nf: NI })); put(RG, cs2, { formula: n ? sum(cs2) : '0', result: T.s2 }, gd({ nf: NI }));
    put(RG, cb2, { formula: 'IF(' + L(ca) + RG + '>0,MAX(0,(' + L(cs2) + RG + '-' + L(ca) + RG + ')/' + L(ca) + RG + '),0)', result: T.avg > 0 ? Math.max(0, (T.s2 - T.avg) / T.avg) : 0 }, gd({ nf: '0%' }));
    put(RG, cd1, { formula: 'IF(' + L(cq) + RG + '>0,' + L(c1) + RG + '/' + L(cq) + RG + ',"-")', result: T.qc > 0 ? T.s1 / T.qc : '-' }, gd({ nf: NI, h: 'right' }));
    put(RG, cd2, { formula: 'IF(' + L(cq) + RG + '>0,' + L(cs2) + RG + '/' + L(cq) + RG + ',"-")', result: T.qc > 0 ? T.s2 / T.qc : '-' }, { nf: NI, h: 'center', fill: GD, font: { bold: true, size: 10, color: { argb: 'FF1A1400' } } });
    put(RG, cq, { formula: n ? sum(cq) : '0', result: T.qc }, gd({ nf: NI })); put(RG, cj, null, G0); put(RG, ca, { formula: n ? sum(ca) : '0', result: T.avg }, gd({ nf: NI }));
    ws.getRow(RG).height = 22;
    // --- Muatan kendaraan (nama kendaraan; 100% = nama saja), kapasitas & sisa ---
    const PCF = 'FFFFF1DF', BR = 'FF8A5200';
    let rr2 = RG + 1;
    if (np) {
      const lab = (r, t) => merge(r, 1, r, 4, t, { h: 'left', fill: PCF, font: { bold: true, size: 10, color: { argb: BR } } });
      lab(rr2, 'Muatan kendaraan'); lab(rr2 + 1, 'Kapasitas kendaraan (ctn)'); lab(rr2 + 2, 'Sisa kapasitas (ctn)');
      pos.forEach((po, k) => { const pc = 5 + 2 * k, cap = capOf(po), cc = L(pc) + (rr2 + 1), tc = L(pc + 1) + RG, kn = String(po.kendaraan).replace(/"/g, '""');
        const fm = 'IF(AND(' + cc + '>0,' + cc + '-' + tc + '=0),"' + kn + '","' + kn + ' · "&IF(' + cc + '-' + tc + '<0,"Lebih ","Sisa ")&TEXT(ABS(' + cc + '-' + tc + '),"#,##0")&" / "&TEXT(' + cc + ',"#,##0")&" ("&TEXT(IF(' + cc + '>0,IF(' + cc + '>' + tc + ',INT(' + tc + '/' + cc + '*100),ROUND(' + tc + '/' + cc + '*100,0)),0)/100,"0%")&")")';
        const mo = { h: 'center', wrap: true, fill: PCF, font: { bold: true, size: 9, color: { argb: BR } } };
        merge(rr2, pc, rr2, pc + 1, { formula: fm, result: muatText(po, T.ctn[k]) }, mo);
        merge(rr2 + 1, pc, rr2 + 1, pc + 1, cap, Object.assign({ nf: NI }, mo));
        merge(rr2 + 2, pc, rr2 + 2, pc + 1, { formula: cc + '-' + tc, result: cap - T.ctn[k] }, Object.assign({ nf: '#,##0;[Red]-#,##0' }, mo)); });
      for (let r = rr2; r <= rr2 + 2; r++) for (let c = 5 + 2 * np; c <= NC; c++) put(r, c, null, { fill: PCF });
      ws.getRow(rr2).height = 28; rr2 += 3;
    }
    // --- legenda, tonase, catatan ---
    rr2 += 1; const Lg = legDsi(tg);
    { const sq = (cl, t) => [{ text: '\u25A0 ', font: { name: 'Calibri', size: 11, color: { argb: cl } } }, { text: t + '      ', font: { name: 'Calibri', size: 9, color: { argb: MU } } }];
      ws.mergeCells(rr2, 1, rr2, NC);
      ws.getCell(rr2, 1).value = { richText: [].concat(sq('FF9FD9B8', 'Item core'), sq('FFF0AAB3', 'Item discontinue'), sq('FFF0AAB3', Lg[0]), sq('FFECD277', Lg[1]), sq('FF9FD9B8', Lg[2])) };
      ws.getCell(rr2, 1).alignment = { horizontal: 'left', vertical: 'middle' }; }
    rr2 += 2; ws.getCell(rr2, 1).value = 'Tonase Kendaraan (ctn)'; ws.getCell(rr2, 1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: BR } };
    kendKeys().forEach((k, i) => { const r = rr2 + 1 + i; put(r, 1, null, { fill: PCF }); put(r, 2, P.cfg.kend[k], { nf: NI, fill: PCF, font: { bold: true, color: { argb: 'FF1F4FD8' } } }); put(r, 3, k, { h: 'left', fill: PCF, font: { color: { argb: BR } } }); });
    const nk = Object.keys(P.cfg.kend).length;
    ws.getCell(rr2 + nk + 2, 1).value = 'Warna DSI AKHIR otomatis mengikuti target DSI (sel C3, baris 3 disembunyikan: klik kanan nomor baris > Unhide). Kolom CTN, STOCK AKHIR, BUFFER, DSI memakai rumus sehingga ikut berubah bila PALLET / ctn per pallet / target diubah.';
    ws.getCell(rr2 + nk + 2, 1).font = { name: 'Calibri', size: 9, italic: true, color: { argb: MU } };
    // --- lebar kolom, bekukan header ---
    const wd = { 1: 5, 2: 12, 3: 30, 4: 6 }; wd[cT] = 10; wd[c1] = 10; wd[cs2] = 10; wd[cb2] = 10; wd[cd1] = 8; wd[cd2] = 8; wd[cq] = 9; wd[cj] = 11; wd[ca] = 11;
    for (let c = 1; c <= NC; c++) ws.getColumn(c).width = wd[c] || (c >= 5 && c < cT ? ((c - 5) % 2 === 0 ? 11 : 10) : 9);
    ws.views = [{ state: 'frozen', xSplit: 3, ySplit: h3, showGridLines: false }];
    try {
      const rg = (c) => L(c) + R0 + ':' + L(c) + (RG - 1), a = L(cd2) + R0, cs = (bg, fg) => ({ fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: bg } }, font: { bold: true, color: { argb: fg } } });
      ws.addConditionalFormatting({ ref: rg(cd2), rules: [
        { type: 'expression', formulae: ['AND(ISNUMBER(' + a + '),ROUND(' + a + ',0)<$C$3-5)'], style: cs('FFFDE2E4', 'FFC0172B') },
        { type: 'expression', formulae: ['AND(ISNUMBER(' + a + '),ROUND(' + a + ',0)>=$C$3-5,ROUND(' + a + ',0)<$C$3)'], style: cs('FFFFF0B8', 'FF8A6200') },
        { type: 'expression', formulae: ['AND(ISNUMBER(' + a + '),ROUND(' + a + ',0)>=$C$3)'], style: cs('FFD8F3E2', 'FF0F7A3C') }] });
      [c1, cs2].forEach(c => ws.addConditionalFormatting({ ref: rg(c), rules: [{ type: 'cellIs', operator: 'equal', formulae: [0], style: { font: { bold: true, color: { argb: 'FFC0172B' } } } }] }));
    } catch (e) { /* format bersyarat opsional */ }
    try { ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }; } catch (e) { /* opsional */ }
    const buf = await wb.xlsx.writeBuffer();
    saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fname('xlsx'));
  }

  // ======================= Kirim PO =======================
  // Lembar PO yang dikirim ke Takaki: data diambil dari Hitung PO (item, stock, PO 1..n). Download JPG / Excel.
  const pad2 = v => String(v).padStart(2, '0');
  const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const tglPO = () => P.tglPO || todayIso();                       // otomatis hari ini, bisa diubah
  const tglPOText = () => { const t = tglPO(); return pd(t).getUTCDate() + ' ' + MONL[pd(t).getUTCMonth()] + " '" + String(pd(t).getUTCFullYear()).slice(2); };
  const kirimLabel = (po, i) => 'PO ' + (i + 1) + ' (kirim ' + (po.tgl_kirim ? dml(po.tgl_kirim) : '? ' + MONL[pd(P.reqFrom).getUTCMonth()]) + ')';
  const kirimFname = ext => 'PO TAKAKI ' + tglPO() + '.' + ext;
  // nama file Excel: ORDER TAKAKI 24.12.2026 Kirim 5 6 7 9 10 Jan '27
  // belum ada tanggal kirim: ... est Kirim ？ Jan '27 ; baru sebagian: ... est Kirim 5 6 ？ Jan '27
  // "？" lebar dipakai karena "?" biasa tidak boleh ada di nama file Windows
  const kirimXlsName = () => {
    const m = s => MON[pd(s).getUTCMonth()], y = s => "'" + String(pd(s).getUTCFullYear()).slice(2);
    const t = tglPO(), tg = [...new Set(P.pos.map(po => po.tgl_kirim).filter(Boolean))].sort(), kurang = !tg.length || P.pos.some(po => !po.tgl_kirim);
    const hari = tg.map((s, i) => pd(s).getUTCDate() + (i < tg.length - 1 && m(tg[i + 1]) !== m(s) ? ' ' + m(s) : '')).join(' ');
    const z = tg[tg.length - 1] || P.reqFrom;
    return 'ORDER TAKAKI ' + t.slice(8, 10) + '.' + t.slice(5, 7) + '.' + t.slice(0, 4) + (kurang ? ' est' : '') + ' Kirim ' + (hari ? hari + ' ' : '') + (kurang ? '？ ' : '') + m(z) + ' ' + y(z) + '.xlsx';
  };
  function kirimData() {
    const C = calc(), pos = P.pos, T = C.T;
    const rows = C.rows.map(x => ({ plu: x.r.plu, desk: x.r.desk, core: x.r.core, disc: x.r.disc, frc: x.r.frc, s1: x.r.s1, qc: x.r.qc, pal: pos.map(po => palOf(po.id, x.r.plu)), ctn: x.ctn, pcs: x.ctn.map(c => c * (x.r.frc || 0)), d1: x.d1, d2: x.d2 }));
    const pcs = pos.map((po, k) => rows.reduce((a, r) => a + r.pcs[k], 0));
    return { rows, pos, T, pcs, d1: T.qc > 0 ? T.s1 / T.qc : null, d2: T.qc > 0 ? T.s2 / T.qc : null, avg: rows.length ? T.s1 / rows.length : 0 };
  }
  // ---------------- PO titipan ----------------
  // Baris tambahan di atas GRAND TOTAL pada lembar Kirim PO. Hanya tampil: TIDAK ikut Grand Total, PALLET/PCS, DSI, muatan kendaraan, maupun Rekap PO.
  // Tersimpan per periode di potakaki_cfg (key po_titipan|<periode>); CTN dicatat per nomor urut PO agar tidak hilang saat rekomendasi diterapkan ulang.
  const TT = { bg: '#ffedd5', bar: '#f97316', ink: '#9a3412', line: '#fdba74' };
  const ttName = t => t.nama || 'PO TITIPAN';
  const ttCtn = (t, po) => Number(t.ctn[po.urut]) || 0;
  // di halaman semua baris tampil (bisa diisi), di hasil download hanya yang ada isinya
  const ttRows = web => P.tt.filter(t => web || t.nama || P.pos.some(po => ttCtn(t, po) > 0));
  const saveTt = () => saveCfg('po_titipan|' + P.periode, P.tt);
  async function addTt() {
    const t = { id: String(Date.now()), nama: '', ctn: {} };
    try {
      P.tt.push(t); await saveTt(); paint();
      const i = Q('input.pt-ttn[data-tt="' + t.id + '"]'); if (i) i.focus();
    } catch (e) { P.tt = P.tt.filter(x => x !== t); paint(); msg('Gagal menambah titipan: ' + e.message, true); }
  }
  function delTt(id) {
    const t = P.tt.find(x => x.id === id); if (!t) return;
    ask('Hapus ' + ttName(t) + '?', async () => {
      const lama = P.tt;
      try { P.tt = P.tt.filter(x => x.id !== id); await saveTt(); paint(); }
      catch (e) { P.tt = lama; msg('Gagal menghapus titipan: ' + e.message, true); }
    }, 'Hapus');
  }
  // ---------------- simpan ke Stock DCF > Rekap PO ----------------
  // CTN tiap PO masuk ke kolom tanggal kirimnya. PO dengan tanggal sama dijumlah. Angka lama di tanggal itu diganti (bukan ditambah).
  let savingRk = false;
  async function saveRekap() {
    if (savingRk) return;
    const D = kirimData(), SD = window.PBSTOKDCF, by = new Map(), skip = [];
    const ids = new Map(SD.X.items.map(i => [String(i.plu_dc).trim(), i.plu_dc]));
    D.pos.forEach((po, k) => {
      if (!D.T.ctn[k]) return;                       // PO kosong
      if (!po.tgl_kirim) { skip.push('PO ' + (k + 1)); return; }
      const m = by.get(po.tgl_kirim) || new Map(); by.set(po.tgl_kirim, m);
      D.rows.forEach(r => { const id = ids.get(String(r.plu).trim()); if (id != null) m.set(id, (m.get(id) || 0) + r.ctn[k]); });
    });
    if (!by.size) return msg(skip.length ? 'Isi dulu tanggal kirim PO' : 'Belum ada isi PO yang bisa disimpan', true);
    const dates = [...by.keys()].sort(), rows = [];
    dates.forEach(d => by.get(d).forEach((qty, plu_dc) => rows.push({ tgl: d, plu_dc, qty })));
    const run = async () => {
      savingRk = true;
      try {
        must(await sbc().from('stokdcf_po').upsert(rows, { onConflict: 'tgl,plu_dc' }));
        rows.forEach(r => SD.X.poM.set(r.tgl + '|' + r.plu_dc, r.qty));
        msg('Tersimpan ke Rekap PO: ' + dates.map(dmm).join(', ') + (skip.length ? ' · belum masuk (tanpa tanggal): ' + skip.join(', ') : ''));
      } catch (e) { msg('Gagal menyimpan ke Rekap PO: ' + e.message, true); }
      savingRk = false;
    };
    try {
      const lama = must(await sbc().from('stokdcf_po').select('tgl,plu_dc,qty').in('tgl', dates));
      const beda = dates.filter(d => lama.some(r => r.tgl === d && Number(r.qty) > 0 && by.get(d).has(r.plu_dc) && by.get(d).get(r.plu_dc) !== Number(r.qty)));
      ask(beda.length ? 'Rekap PO tanggal ' + beda.map(dmm).join(', ') + ' sudah berisi angka lain. Ganti dengan angka PO ini?' : 'Simpan PO ke Rekap PO tanggal ' + dates.map(dmm).join(', ') + '?', run, beda.length ? 'Ganti' : 'Simpan');
    } catch (e) { msg('Gagal membaca Rekap PO: ' + e.message, true); }
  }
  // Tampilan lembar PO: palet navy + emas + teal, garis tipis, baris zebra, sudut membulat. Gaya inline agar sama di halaman dan JPG.
  const KFF = "font-family:'Segoe UI','Helvetica Neue',Calibri,Arial,sans-serif;";
  const KC = { navy: '#232b63', nav2: '#323b7c', ink: '#1e2547', mu: '#6b7399', ln: '#e6e9f2', zeb: '#f8f9fc', soft: '#eef0f8', gold: '#f5b800', goldS: '#fff3c7', teal: '#0e7c7b', tealS: '#dff2f0', core: '#34b27b', coreS: '#eaf7f0', disc: '#e5737f', discS: '#fdeff1', dash: '#b4bad0' };
  const KS = {
    band: 'background-color:' + KC.navy + ';color:#ffffff;font-weight:700;font-size:11px;letter-spacing:.22em;text-align:center;padding:8px 10px;',
    hd: 'background-color:' + KC.nav2 + ';color:#ffffff;font-weight:700;font-size:11px;letter-spacing:.04em;text-align:center;padding:8px 10px;border-left:1px solid rgba(255,255,255,.14);',
    hg: 'background-color:' + KC.gold + ';color:' + KC.navy + ';font-weight:800;font-size:11px;text-align:center;padding:8px 10px;line-height:1.3;',
    hq: 'background-color:' + KC.soft + ';color:' + KC.navy + ';font-weight:800;font-size:11px;text-align:center;padding:8px 10px;line-height:1.3;',
    hs: 'background-color:' + KC.soft + ';color:' + KC.nav2 + ';font-weight:700;font-size:10.5px;letter-spacing:.06em;text-align:center;padding:5px 10px;border-bottom:1px solid #d5d9ea;',
    ht: 'background-color:' + KC.teal + ';color:#ffffff;font-weight:700;font-size:11px;letter-spacing:.04em;text-align:center;padding:8px 10px;border-left:1px solid rgba(255,255,255,.18);',
    hts: 'background-color:' + KC.tealS + ';color:#0b5f5e;font-weight:700;font-size:10.5px;letter-spacing:.06em;text-align:center;padding:5px 10px;border-bottom:1px solid #bfe3df;',
    cell: 'border-bottom:1px solid ' + KC.ln + ';font-size:12.5px;color:' + KC.ink + ';padding:6px 10px;',
    nb: 'background-color:#ffffff;'
  };
  const kc = (t, k, at, xs) => '<td ' + (at || '') + ' style="' + KFF + 'white-space:nowrap;vertical-align:middle;' + (KS[k] || '') + (xs || '') + '">' + t + '</td>';
  const kcell = (t, bg, xs) => kc(t, 'cell', '', 'background-color:' + bg + ';' + (xs || ''));
  // dokumen (judul + tabel): sama untuk tampilan halaman dan JPG; web = true menambah isian tanggal kirim di header PO
  function kirimDoc(web) {
    const D = kirimData(), pos = D.pos, np = pos.length, d1 = dmy(hdrD()), T = D.T;
    const pcsT = D.pcs.reduce((a, b) => a + b, 0), dsh = '<span style="color:' + KC.dash + '">-</span>';
    const q = v => v == null ? dsh : n0(v), nz = v => v ? n0(v) : dsh, pz = v => v ? fmtP1(v) : dsh;
    const SEP = 'border-left:1px solid #d5d9ea;';
    let h = '<div style="' + KFF + 'display:inline-block;background-color:#ffffff;padding:24px 28px">'
      + '<div style="display:flex;align-items:stretch;gap:12px;padding-bottom:16px"><div style="width:6px;border-radius:3px;background-color:' + KC.gold + '"></div><div>'
      + '<div style="font-weight:800;font-size:25px;letter-spacing:.01em;color:' + KC.navy + ';line-height:1.15">PO TAKAKI <span style="font-weight:500;color:' + KC.mu + ';font-size:19px">(U/ DCF SBY)</span></div>'
      + '<div style="font-size:12px;color:' + KC.mu + ';padding-top:5px">Tanggal PO <span style="display:inline-block;margin-left:6px;padding:2px 11px;border-radius:99px;background-color:' + KC.goldS + ';color:#7a5a00;font-weight:700">' + E(tglPOText()) + '</span></div></div></div>'
      + '<div style="border:1px solid #d5d9ea;border-radius:14px;overflow:hidden">'
      + '<table cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0"><thead>'
      + '<tr>' + kc('', 'nb', 'colspan="5"') + (np ? kc('PO TAKAKI', 'band', 'colspan="' + 3 * np + '"') : '') + kc('', 'nb', 'colspan="2"') + '</tr>'
      + '<tr>' + kc('PLU_DC', 'hd', 'rowspan="2"', 'text-align:left;border-left:0;') + kc('DESCRIPTION', 'hd', 'rowspan="2"', 'text-align:left;') + kc('FRC', 'hd', 'rowspan="2"') + kc('EST. STOCK<br>AKHIR DCF<br>' + E(d1), 'hg', 'rowspan="2"') + kc('QPD<br>(CTN)', 'hq', 'rowspan="2"')
      + pos.map((po, i) => kc(E(kirimLabel(po, i)) + (web ? '<br><input type="date" class="pt-dt" data-po="' + E(po.id) + '" value="' + E(po.tgl_kirim || '') + '" style="font-size:11px;width:118px;margin-top:3px" title="Tanggal kirim PO ini (sama dengan Hitung PO)">' : ''), 'hd', 'colspan="3"', SEP)).join('')
      + kc('DSI DCF', 'ht', 'colspan="2"') + '</tr>'
      + '<tr>' + pos.map(() => kc('PALLET', 'hs', '', SEP) + kc('CTN', 'hs') + kc('PCS', 'hs')).join('') + kc('AWAL', 'hts') + kc('AKHIR', 'hts') + '</tr></thead><tbody>';
    D.rows.forEach((r, i) => {
      const z = i % 2 ? KC.zeb : '#ffffff', bg = r.core ? KC.coreS : (r.disc ? KC.discS : z), bar = r.core ? 'border-left:4px solid ' + KC.core + ';' : (r.disc ? 'border-left:4px solid ' + KC.disc + ';' : 'border-left:4px solid transparent;');
      h += '<tr>' + kcell(E(r.plu), bg, 'text-align:left;color:' + KC.mu + ';font-variant-numeric:tabular-nums;' + bar) + kcell(E(r.desk), bg, 'text-align:left;font-weight:600;') + kcell(r.frc ? n0(r.frc) : dsh, z, 'text-align:center;color:' + KC.mu + ';') + kcell(n0(r.s1), z, 'text-align:right;font-weight:600;') + kcell(q1(r.qc), z, 'text-align:right;')
        + pos.map((po, k) => kcell(pz(r.pal[k]), z, 'text-align:center;color:' + KC.mu + ';' + SEP) + kcell(nz(r.ctn[k]), z, 'text-align:center;font-weight:700;color:' + KC.navy + ';') + kcell(nz(r.pcs[k]), z, 'text-align:center;color:' + KC.mu + ';')).join('')
        + kcell(q(r.d1), z, 'text-align:center;' + SEP) + kcell(q(r.d2), z, 'text-align:center;font-weight:800;color:' + KC.teal + ';') + '</tr>';
    });
    const tin = 'font:inherit;font-size:12px;font-weight:700;color:' + TT.ink + ';background:#ffffff;border:1px solid ' + TT.line + ';border-radius:6px;padding:2px 6px;height:auto;box-sizing:border-box;box-shadow:none;margin:0;';
    ttRows(web).forEach(t => {
      h += '<tr>' + kc(web ? '<input type="text" class="pt-ttn" data-tt="' + E(t.id) + '" value="' + E(t.nama) + '" maxlength="60" placeholder="Nama titipan, mis. PO PCG HMS SUKOREJO" style="' + tin + 'width:100%;min-width:240px">' : E(ttName(t)), 'cell', 'colspan="5"', 'background-color:' + TT.bg + ';text-align:left;font-weight:700;color:' + TT.ink + ';border-left:4px solid ' + TT.bar + ';')
        + pos.map(po => { const v = ttCtn(t, po);
          return kcell(dsh, TT.bg, 'text-align:center;' + SEP)
            + kcell(web ? '<input type="text" inputmode="numeric" class="pt-ttc" data-tt="' + E(t.id) + '" data-u="' + E(po.urut) + '" value="' + (v || '') + '" placeholder="-" style="' + tin + 'width:48px;text-align:center">' : nz(v), TT.bg, 'text-align:center;font-weight:800;color:' + TT.ink + ';')
            + kcell(dsh, TT.bg, 'text-align:center;'); }).join('')
        + kc(web ? '<button type="button" class="pt-ttx" data-tt="' + E(t.id) + '" title="Hapus baris titipan" style="border:0;background:none;color:#c0172b;font-size:16px;font-weight:700;cursor:pointer;line-height:1">&#215;</button>' : '', 'cell', 'colspan="2"', 'background-color:' + TT.bg + ';text-align:center;' + SEP) + '</tr>';
    });
    const tb = 'border-top:2px solid ' + KC.navy + ';border-bottom:0;font-weight:600;color:' + KC.mu + ';font-size:13px;padding:9px 10px;', tbc = tb + 'font-weight:800;color:' + KC.navy + ';';   // selain CTN dibuat samar
    h += '<tr>' + kc('GRAND TOTAL', 'cell', 'colspan="3"', 'background-color:' + KC.soft + ';text-align:left;letter-spacing:.1em;' + tb + 'font-weight:800;color:' + KC.navy + ';') + kcell(n0(T.s1), KC.goldS, 'text-align:right;' + tb) + kcell(q1(T.qc), KC.soft, 'text-align:right;' + tb)
      + pos.map((po, k) => kcell(pz(T.pal[k]), KC.soft, 'text-align:center;' + tb + SEP) + kcell(nz(T.ctn[k]), KC.soft, 'text-align:center;' + tbc) + kcell(nz(D.pcs[k]), KC.soft, 'text-align:center;' + tb)).join('')
      + kcell(q(D.d1), KC.tealS, 'text-align:center;' + tb + SEP) + kcell(q(D.d2), KC.tealS, 'text-align:center;' + tb) + '</tr>'
      + '</tbody></table></div>';
    const pill = (t, bg, fc) => '<span style="display:inline-block;padding:4px 14px;border-radius:99px;background-color:' + bg + ';color:' + fc + ';font-weight:700;font-size:12px;margin:0 6px 0 0">' + t + '</span>';
    h += '<div style="padding-top:14px;font-size:11px;color:' + KC.mu + '"><span style="letter-spacing:.12em;font-weight:700;margin-right:8px">AVERAGE STOCK DCF</span>' + pill(n0(D.avg) + ' CTN', KC.goldS, '#7a5a00')
      + (np ? '<span style="letter-spacing:.12em;font-weight:700;margin:0 8px 0 18px">KENDARAAN</span>' + pos.map((po, k) => pill('PO ' + (k + 1) + ' · ' + E(po.kendaraan), KC.soft, KC.navy)).join('') : '') + '</div></div>';
    return h;
  }
  function kirimPage() {
    let h = '<div class="pt-kbar"><div class="f"><label for="ptTgl">Tanggal PO</label><input type="date" class="in" id="ptTgl" value="' + E(tglPO()) + '"></div>'
      + '<button class="b s" id="ptTglNow" title="Kembali otomatis ke hari ini">Hari ini</button>'
      + (P.pos.length ? '<button class="b s" id="ptTtAdd" title="Tambah baris titipan di atas Grand Total (tidak ikut total)">+ PO Titipan</button>' : '')
      + (P.pos.length ? '<button class="pt-btn gd" id="ptRekap" title="Masukkan jumlah CTN tiap PO ke Stock DCF > Rekap PO, sesuai tanggal kirimnya">' + ic('down') + ' Simpan ke Rekap PO</button>' : '')
      + '<div class="n">Item, stock, dan PO 1-' + Math.max(1, P.pos.length) + ' diambil dari Hitung PO. Tanggal kirim tiap PO diisi di judul tabel.</div></div>';
    if (!P.pos.length) h += '<div class="card empty" style="margin-top:10px">Belum ada PO. Tambah PO (mobil) di tab <b>Hitung PO</b> terlebih dulu.</div>';
    h += '<div class="pt-wrap" style="margin-top:10px;border:1px solid #dde1ee;border-radius:14px;box-shadow:0 2px 10px rgba(35,43,99,.08)">' + kirimDoc(true) + '</div>';
    return h;
  }
  async function downloadKirimJpg() { await htmlToJpg(kirimDoc(false), kirimFname('jpg')); }
  async function downloadKirimXlsx() {
    const EJ = await loadExcelJS(), D = kirimData(), pos = D.pos, np = pos.length, n = D.rows.length, T = D.T;
    const wb = new EJ.Workbook(), ws = wb.addWorksheet('PO TAKAKI', { properties: { tabColor: { argb: 'FFFFE600' } } });
    const L = c => { let t = ''; while (c > 0) { const m = (c - 1) % 26; t = String.fromCharCode(65 + m) + t; c = Math.floor((c - 1) / 26); } return t; };
    const solid = a => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: a } });
    const bs = { style: 'thin', color: { argb: 'FFD5D9EA' } }, bx = { top: bs, left: bs, bottom: bs, right: bs };
    // palet sama dengan JPG: navy, emas, teal
    const NAVY = 'FF232B63', NAV2 = 'FF323B7C', SOFT = 'FFEEF0F8', GOLD = 'FFF5B800', GOLDS = 'FFFFF3C7', TEAL = 'FF0E7C7B', TEALS = 'FFDFF2F0', ZEB = 'FFF8F9FC', CORE = 'FFEAF7F0', DISC = 'FFFDEFF1';
    const MU = { color: { argb: 'FF6B7399' } }, NV = { bold: true, color: { argb: NAVY } }, WH = { bold: true, color: { argb: 'FFFFFFFF' } };
    const put = (r, c, v, o) => { const cell = ws.getCell(r, c); if (v !== undefined && v !== null) cell.value = v; o = o || {};
      cell.font = Object.assign({ name: 'Calibri', size: 10 }, o.font || {}); cell.alignment = { vertical: 'middle', horizontal: o.h || 'right', wrapText: !!o.wrap };
      if (!o.nb) cell.border = bx; if (o.fill) cell.fill = solid(o.fill); if (o.nf) cell.numFmt = o.nf; return cell; };
    const merge = (r1, c1, r2, c2, v, o) => { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) put(r, c, null, o); if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2); put(r1, c1, v, o); };
    const cd1 = 6 + 3 * np, cd2 = cd1 + 1, R0 = 7, tt = ttRows(false), RG = R0 + n + tt.length, RA = RG + 1, NC = cd2;
    const NI = '#,##0;-#,##0;"-"', NP = '#,##0.0#;-#,##0.0#;"-"', NQ = '#,##0.0';
    ws.getCell(1, 1).value = 'PO TAKAKI (U/ DCF SBY)'; ws.getCell(1, 1).font = { name: 'Calibri', size: 18, bold: true, color: { argb: NAVY } };
    ws.getCell(2, 1).value = 'Tanggal PO : ' + tglPOText(); ws.getCell(2, 1).font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF6B7399' } };
    const hw = { font: WH, h: 'center', wrap: true, fill: NAVY }, hn = { font: WH, h: 'center', wrap: true, fill: NAV2 }, hy = { font: NV, h: 'center', wrap: true, fill: GOLD }, hb = { font: NV, h: 'center', wrap: true, fill: SOFT }, hs = { font: { bold: true, color: { argb: NAV2 } }, h: 'center', wrap: true, fill: SOFT }, ht = { font: WH, h: 'center', wrap: true, fill: TEAL }, hts = { font: { bold: true, color: { argb: 'FF0B5F5E' } }, h: 'center', wrap: true, fill: TEALS };
    if (np) merge(4, 6, 4, 5 + 3 * np, 'PO TAKAKI', hw);
    merge(5, 1, 6, 1, 'PLU_DC', hn); merge(5, 2, 6, 2, 'DESCRIPTION', hn); merge(5, 3, 6, 3, 'FRC', hn);
    merge(5, 5, 6, 5, 'QPD (CTN)', hb);
    merge(5, 4, 6, 4, 'EST. STOCK AKHIR DCF ' + dmy(hdrD()), hy);
    pos.forEach((po, k) => { const pc = 6 + 3 * k; merge(5, pc, 5, pc + 2, kirimLabel(po, k), hn); put(6, pc, 'PALLET', hs); put(6, pc + 1, 'CTN', hs); put(6, pc + 2, 'PCS', hs); });
    merge(5, cd1, 5, cd2, 'DSI DCF', ht); put(6, cd1, 'AWAL', hts); put(6, cd2, 'AKHIR', hts);
    ws.getRow(4).height = 18; ws.getRow(5).height = 24; ws.getRow(6).height = 18;   // baris judul dirapatkan (judul 2 baris di sel gabungan tetap muat: 24 + 18)
    D.rows.forEach((r, i) => {
      const x = R0 + i, zb = i % 2 ? ZEB : 'FFFFFFFF', f = r.core ? CORE : (r.disc ? DISC : zb), ctns = pos.map((po, k) => L(8 + 3 * k - 1) + x);   // kolom CTN tiap PO
      put(x, 1, r.plu, { h: 'left', nf: '@', fill: f, font: MU }); put(x, 2, r.desc || r.desk, { h: 'left', fill: f, font: { bold: true, color: { argb: 'FF1E2547' } } }); put(x, 3, r.frc || '-', { h: 'center', fill: zb, font: MU });
      put(x, 4, r.s1, { nf: NI, fill: zb, font: { bold: true } }); put(x, 5, r.qc, { nf: NQ, fill: zb });
      pos.forEach((po, k) => { const pc = 6 + 3 * k;
        put(x, pc, r.pal[k] || 0, { h: 'center', nf: NP, fill: zb, font: MU }); put(x, pc + 1, r.ctn[k] || 0, { h: 'center', nf: NI, fill: zb, font: NV });
        put(x, pc + 2, { formula: L(pc + 1) + x + '*' + (r.frc || 0), result: r.pcs[k] }, { h: 'center', nf: NI, fill: zb, font: MU }); });
      const sum = ctns.length ? '+' + ctns.join('+') : '';
      put(x, cd1, { formula: 'IF(E' + x + '>0,D' + x + '/E' + x + ',0)', result: r.d1 || 0 }, { h: 'center', nf: NI, fill: zb });
      put(x, cd2, { formula: 'IF(E' + x + '>0,(D' + x + sum + ')/E' + x + ',0)', result: r.d2 || 0 }, { h: 'center', nf: NI, fill: zb, font: { bold: true, color: { argb: TEAL } } });
    });
    tt.forEach((t, i) => {                          // baris titipan: di luar rentang SUM Grand Total
      const x = R0 + n + i, f = 'FF' + TT.bg.slice(1).toUpperCase(), ink = { bold: true, color: { argb: 'FF' + TT.ink.slice(1).toUpperCase() } };
      merge(x, 1, x, 5, ttName(t), { h: 'left', fill: f, font: ink });
      pos.forEach((po, k) => { const pc = 6 + 3 * k, v = ttCtn(t, po);
        put(x, pc, '-', { h: 'center', fill: f, font: MU }); put(x, pc + 1, v, { h: 'center', nf: NI, fill: f, font: ink }); put(x, pc + 2, '-', { h: 'center', fill: f, font: MU }); });
      merge(x, cd1, x, cd2, '', { fill: f });
    });
    const rng = c => L(c) + R0 + ':' + L(c) + (R0 + n - 1), tot = pos.map((po, k) => L(7 + 3 * k) + RG);
    const gm = { font: { bold: true, color: { argb: 'FF6B7399' } }, fill: SOFT };
    merge(RG, 1, RG, 3, 'GRAND TOTAL', { font: NV, h: 'left', fill: SOFT });
    put(RG, 4, { formula: n ? 'SUM(' + rng(4) + ')' : '0', result: T.s1 }, { nf: NI, font: gm.font, fill: GOLDS }); put(RG, 5, { formula: n ? 'SUM(' + rng(5) + ')' : '0', result: T.qc }, { nf: NQ, font: gm.font, fill: SOFT });
    pos.forEach((po, k) => { const pc = 6 + 3 * k;
      put(RG, pc, { formula: n ? 'SUM(' + rng(pc) + ')' : '0', result: T.pal[k] }, { h: 'center', nf: NP, font: gm.font, fill: SOFT });
      put(RG, pc + 1, { formula: n ? 'SUM(' + rng(pc + 1) + ')' : '0', result: T.ctn[k] }, { h: 'center', nf: NI, font: NV, fill: SOFT });
      put(RG, pc + 2, { formula: n ? 'SUM(' + rng(pc + 2) + ')' : '0', result: D.pcs[k] }, { h: 'center', nf: NI, font: gm.font, fill: SOFT }); });
    put(RG, cd1, { formula: 'IF(E' + RG + '>0,D' + RG + '/E' + RG + ',0)', result: D.d1 || 0 }, { h: 'center', nf: NI, font: gm.font, fill: TEALS });
    put(RG, cd2, { formula: 'IF(E' + RG + '>0,(D' + RG + (tot.length ? '+' + tot.join('+') : '') + ')/E' + RG + ',0)', result: D.d2 || 0 }, { h: 'center', nf: NI, font: gm.font, fill: TEALS });
    merge(RA, 1, RA, 3, 'AVERAGE STOCK DCF', { nb: true, h: 'center' });
    merge(RA, 4, RA, 5, { formula: n ? 'ROUND(D' + RG + '/' + n + ',0)&" CTN"' : '"0 CTN"', result: n0(D.avg) + ' CTN' }, { nb: true, h: 'center', font: { bold: true, color: { argb: NAVY } } });
    pos.forEach((po, k) => merge(RA, 6 + 3 * k, RA, 8 + 3 * k, po.kendaraan, { nb: true, h: 'center', font: { bold: true, color: { argb: NAVY } } }));
    const wd = { 1: 11, 2: 32, 3: 6, 4: 15, 5: 8 }; for (let c = 1; c <= NC; c++) ws.getColumn(c).width = wd[c] || 9;
    ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 6, showGridLines: false }];
    try { ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }; } catch (e) { /* opsional */ }
    const buf = await wb.xlsx.writeBuffer();
    saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), kirimXlsName());
  }
  async function doDownload(f) {
    const b = Q('#ptDl'); if (b) b.disabled = true;
    try { if (P.tab === 'kirim') { if (f === 'jpg') await downloadKirimJpg(); else await downloadKirimXlsx(); } else if (f === 'jpg') await downloadJpg(); else await downloadXlsx(); }
    catch (e) { msg('Gagal download ' + (f === 'jpg' ? 'JPG' : 'Excel') + ': ' + e.message, true); }
    const b2 = Q('#ptDl'); if (b2) b2.disabled = false;
  }

  // ---------------- aksi ----------------
  // lebar kolom teks REQUEST PENGIRIMAN mengikuti isinya
  const fitRq = t => {
    if (!t) return; const cs = getComputedStyle(t), sp = document.createElement('span');
    sp.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:-9999px;font-family:' + cs.fontFamily + ';font-size:' + cs.fontSize + ';font-weight:' + cs.fontWeight;
    sp.textContent = t.value || ' '; document.body.appendChild(sp);
    t.style.width = (Math.ceil(sp.getBoundingClientRect().width) + 16) + 'px'; sp.remove();
  };
  const bindHead = () => { const b = Q('#ptRl'); if (b) b.onclick = () => load(true); fitRq(Q('#ptRq')); };
  async function addPO() {
    if (P.pos.length >= MAXPO) return;
    try {
      const urut = P.pos.reduce((m, p) => Math.max(m, p.urut), 0) + 1, last = P.pos[P.pos.length - 1];
      const r = must(await sbc().from('potakaki_po').insert({ periode: P.periode, urut, kendaraan: last ? last.kendaraan : 'BUILT-UP', ctn_pallet: P.cfg.cp }).select().single());
      P.pos.push(r); paint();
    } catch (e) { msg('Gagal menambah PO: ' + e.message, true); }
  }
  // confirm() bawaan diblokir di iframe Google Sites -> pakai dialog sendiri (pbConfirm di index.html)
  const ask = (text, fn, okText) => { if (window.pbConfirm) window.pbConfirm(text, fn, okText); else if (confirm(text)) fn(); };
  function delPO(id) {
    const i = P.pos.findIndex(p => String(p.id) === String(id)); if (i < 0) return;
    const po = P.pos[i];
    ask('Hapus PO ' + (i + 1) + ' beserta isinya?', async () => {
      try {
        must(await sbc().from('potakaki_po').delete().eq('id', po.id));
        [...P.pal.keys()].forEach(k => { if (k.startsWith(po.id + '|')) P.pal.delete(k); });
        const j = P.pos.findIndex(p => p.id === po.id); if (j >= 0) P.pos.splice(j, 1);
        if (P.tt.some(t => t.ctn[po.urut])) { P.tt.forEach(t => { delete t.ctn[po.urut]; }); await saveTt(); }
        paint();
      } catch (e) { msg('Gagal menghapus PO: ' + e.message, true); }
    }, 'Hapus');
  }
  function applyReco() {
    const R = reco(); if (!R.veh.length || P.busy) return;
    const has = P.pos.length && [...P.pal.values()].some(v => v > 0);
    const go = async () => {
      if (P.busy) return;
      P.busy = true; const b = Q('#ptApply'); if (b) b.disabled = true;
      try {
        const s = sbc();
        if (P.pos.length) must(await s.from('potakaki_po').delete().eq('periode', P.periode));
        const ins = must(await s.from('potakaki_po').insert(R.plan.map((m, i) => ({ periode: P.periode, urut: i + 1, kendaraan: m.kendaraan, ctn_pallet: P.cfg.cp }))).select());
        ins.sort((a, b2) => a.urut - b2.urut);
        const items = []; ins.forEach((po, i) => Object.keys(R.plan[i].items).forEach(plu => { if (R.plan[i].items[plu] > 0) items.push({ po_id: po.id, plu_dc: plu, pallet: R.plan[i].items[plu] }); }));
        if (items.length) must(await s.from('potakaki_po_item').insert(items));
        P.pos = ins; P.pal = new Map(); items.forEach(r => P.pal.set(pk(r.po_id, r.plu_dc), r.pallet));
        msg('Rekomendasi diterapkan: ' + ins.length + ' PO — pallet masih bisa diedit');
      } catch (e) { msg('Gagal menerapkan: ' + e.message, true); await load(false); }
      P.busy = false; paint();
    };
    if (P.pos.length) ask('Ganti ' + P.pos.length + ' PO yang ada' + (has ? ' (termasuk isinya)' : '') + ' dengan rekomendasi ' + R.veh.length + ' PO?', go, 'Ganti');
    else go();
  }
  // hapus / tambah item pada tabel (daftar item yang dihapus tersimpan di potakaki_cfg, key item_hidden)
  async function setHidden(h) {
    await saveCfg('item_hidden', [...h]); P.hid = h; P.rows = P.all.filter(r => !h.has(r.plu)); paint();
  }
  async function rmItem(plu) { try { const h = new Set(P.hid); h.add(plu); await setHidden(h); } catch (e) { msg('Gagal menghapus item: ' + e.message, true); } }
  async function addItem(plu) { if (!plu) return; try { const h = new Set(P.hid); h.delete(plu); await setHidden(h); } catch (e) { msg('Gagal menambah item: ' + e.message, true); } }
  async function saveCfg(key, value) {
    const r = await sbc().from('potakaki_cfg').upsert({ key, value }, { onConflict: 'key' });
    if (r.error) throw new Error(r.error.message);
  }
  // edit Grand Total DSI DCF AKHIR: semua pallet PO yang sudah terisi diskalakan proporsional agar DSI total akhir = angka yang diketik
  async function setTotalDsi(t) {
    const v = numIn(t.value), C = calc(), T = C.T;
    if (isNaN(v) || v <= 0) { msg('Angka DSI tidak valid', true); return recalc(); }
    if (!(T.qc > 0)) { msg('QPD belum terbaca - DSI total belum bisa diatur', true); return recalc(); }
    if (!P.pos.length || !(T.tot > 0)) { msg('Isi pallet PO dulu (atau Terapkan rekomendasi), baru DSI total bisa diatur', true); return recalc(); }
    const cp = P.cfg.cp, need = Math.max(0, v * T.qc - T.s1);
    const ents = []; P.pos.forEach(po => P.rows.forEach(r => { const p = palOf(po.id, r.plu); if (p > 0) ents.push({ po, plu: r.plu, p }); }));
    const nu = scaleUnits(ents.map(e => e.p * UP), Math.round(need / cp * UP));
    const rows = []; ents.forEach((e, i) => { const np = nu[i] / UP; if (Math.abs(np - e.p) > 1e-9) rows.push({ po_id: e.po.id, plu_dc: e.plu, pallet: np }); });
    if (rows.length) must(await sbc().from('potakaki_po_item').upsert(rows, { onConflict: 'po_id,plu_dc' }));
    rows.forEach(r => P.pal.set(pk(r.po_id, r.plu_dc), r.pallet));
    const C2 = calc(), over = P.pos.filter((po, k) => C2.T.ctn[k] > capOf(po)).length;
    recalc();
    msg('DSI total akhir diatur ke ±' + n0(v) + ' hari: total PO ' + n0(T.tot) + ' → ' + n0(C2.T.tot) + ' ctn' + (over ? ' · ' + over + ' PO melebihi tonase kendaraan' : ''), !!over);
  }
  function bindBody() {
    const el = root(); if (!el || el.dataset.bound) return; el.dataset.bound = '1';
    document.addEventListener('click', () => { const w = Q('#ptDm'); if (w) w.classList.remove('open'); });
    el.addEventListener('focusin', e => { if (e.target.classList && (e.target.classList.contains('pt-p') || e.target.classList.contains('pt-gd') || e.target.id === 'ptCp')) e.target.select(); });
    el.addEventListener('input', e => { if (e.target.id === 'ptRq') { e.target.size = rqSize(e.target.value); fitRq(e.target); } });
    el.addEventListener('keydown', e => { if (e.target.id === 'ptRq' && e.key === 'Enter') e.target.blur(); });
    el.addEventListener('click', e => {
      const dtp = e.target.closest('input.pt-dt'); if (dtp && dtp.showPicker) { try { dtp.showPicker(); } catch (er) { /* browser lama: pakai kalender bawaan */ } }
      const sg = e.target.closest('#ptSeg button'); if (sg) { e.stopPropagation(); P.tab = sg.dataset.t; return paint(); }
      if (e.target.closest('#ptTglNow')) { P.tglPO = ''; return paint(); }
      if (e.target.closest('#ptRekap')) return saveRekap();
      if (e.target.closest('#ptTtAdd')) return addTt();
      const tx = e.target.closest('.pt-ttx'); if (tx) { e.stopPropagation(); return delTt(tx.dataset.tt); }
      const rm = e.target.closest('.pt-rm'); if (rm) { e.stopPropagation(); return rmItem(rm.dataset.rm); }
      const x = e.target.closest('.pt-x'); if (x) { e.stopPropagation(); return delPO(x.dataset.del); }
      const dl = e.target.closest('#ptDl'); if (dl) { e.stopPropagation(); const w = dl.closest('.dmw'), o = w.classList.contains('open'); w.classList.toggle('open', !o); return; }
      const da = e.target.closest('#ptDm .dmn a'); if (da) { e.stopPropagation(); const w = da.closest('.dmw'); if (w) w.classList.remove('open'); return doDownload(da.dataset.f); }
      if (e.target.closest('#ptAdd')) return addPO();
      if (e.target.closest('#ptApply')) return applyReco();
    });
    el.addEventListener('change', async e => {
      const t = e.target, c = t.classList; if (!c) return;
      const po = t.dataset.po ? P.pos.find(p => String(p.id) === String(t.dataset.po)) : null;
      try {
        if (c.contains('pt-ttn') || c.contains('pt-ttc')) {   // PO titipan (tanpa gambar ulang agar fokus tidak hilang)
          const it = P.tt.find(x => x.id === t.dataset.tt); if (!it) return;
          if (c.contains('pt-ttn')) { it.nama = t.value.replace(/\s+/g, ' ').trim(); t.value = it.nama; }
          else {
            const u = t.dataset.u, v = numIn(t.value);
            if (isNaN(v)) { msg('Angka tidak valid', true); t.value = it.ctn[u] || ''; return; }
            const n = Math.round(v); if (n) it.ctn[u] = n; else delete it.ctn[u]; t.value = n || '';
          }
          await saveTt();
        } else if (c.contains('pt-p')) {                 // pallet (desimal)
          const v = numIn(t.value), plu = t.dataset.p;
          if (!po) return; if (isNaN(v)) { msg('Angka tidak valid', true); t.value = fmtP(palOf(po.id, plu)); return; }
          must(await sbc().from('potakaki_po_item').upsert({ po_id: po.id, plu_dc: plu, pallet: v }, { onConflict: 'po_id,plu_dc' }));
          P.pal.set(pk(po.id, plu), v); t.value = fmtP(v); recalc();
        } else if (c.contains('pt-gd')) {                // grand total DSI akhir (bisa diedit)
          await setTotalDsi(t);
        } else if (c.contains('pt-kd') && po) {          // kendaraan
          must(await sbc().from('potakaki_po').update({ kendaraan: t.value }).eq('id', po.id)); po.kendaraan = t.value; recalc();
        } else if (c.contains('pt-dt') && po) {          // tanggal kirim
          const v = t.value || null; must(await sbc().from('potakaki_po').update({ tgl_kirim: v }).eq('id', po.id)); po.tgl_kirim = v; if (P.tab === 'kirim') paint(); else { const sx = t.parentNode && t.parentNode.querySelector('.pt-dtx'); if (sx) sx.textContent = fmtKirim(v); }
        } else if (t.id === 'ptTgl') {                   // tanggal PO (Kirim PO); kosong = hari ini
          P.tglPO = t.value || ''; paint();
        } else if (t.id === 'ptRq') {                    // teks REQUEST PENGIRIMAN (kosong = otomatis)
          const v = String(t.value).replace(/\s+/g, ' ').trim(), store = v && v !== defLine() ? v : '';
          await saveCfg('request_text|' + P.periode, store); P.reqCustom = store; t.value = reqLine(); t.size = rqSize(t.value); fitRq(t);
        } else if (t.id === 'ptAddItem') {               // tambah item yang pernah dihapus
          await addItem(t.value);
        } else if (t.id === 'ptCp') {                    // ctn per pallet (semua PO)
          const v = numIn(t.value); if (isNaN(v) || v <= 0) { msg('Angka tidak valid', true); t.value = String(P.cfg.cp).replace('.', ','); return; }
          await saveCfg('ctn_pallet', v); P.cfg.cp = v;
          if (P.pos.length) must(await sbc().from('potakaki_po').update({ ctn_pallet: v }).eq('periode', P.periode));
          P.pos.forEach(po => { po.ctn_pallet = v; }); t.value = String(v).replace('.', ','); recalc();
        } else if (t.id === 'ptTg') {                    // target DSI
          const v = numIn(t.value); if (isNaN(v) || v <= 0) { msg('Target DSI tidak valid', true); t.value = String(P.cfg.target).replace('.', ','); return; }
          await saveCfg('target_dsi', v); P.cfg.target = v; t.value = String(v).replace('.', ','); recalc();
        } else if (t.id === 'ptMd') {
          P.mode = t.value; recalc();
        } else if (c.contains('pt-cap')) {               // tonase kendaraan
          const v = numIn(String(t.value).replace(/\./g, '')); if (isNaN(v) || v <= 0) { msg('Angka tidak valid', true); t.value = n0(P.cfg.kend[t.dataset.k]); return; }
          const kend = Object.assign({}, P.cfg.kend, { [t.dataset.k]: v }); await saveCfg('kendaraan', kend); P.cfg.kend = kend; t.value = n0(v); recalc();
        }
      } catch (er) { msg('Gagal menyimpan: ' + er.message, true); }
    });
  }
  function open() {
    if (!adm()) return;
    css(); bindBody();
    if (!P.ready || P.err || Date.now() - (P.at || 0) > 60000) load(false);   // data lebih dari 1 menit: muat ulang
    else { try { const C = window.PBSTOKDCF.calcStok(); if (C.to2 && addD(C.to2, 2) !== P.periode) { load(false); return; }   // data Stock DCF berganti periode: muat ulang
      setDates(C);   // jumlah minggu Est. PB tambahan bisa berubah: tanggal judul kolom ikut
      P.all = mapRows(C.rows); P.rows = P.all.filter(r => !P.hid.has(r.plu)); } catch (e) { /* pakai data sebelumnya */ } paint(); }
  }
  // ringkasan untuk halaman Beranda (pb-beranda.js)
  async function ringkas() {
    if (!P.loading && (!P.ready || P.err || Date.now() - (P.at || 0) > 60000)) await load(false);
    for (let i = 0; P.loading && i < 200; i++) await new Promise(ok => setTimeout(ok, 100));
    if (!P.ready) throw new Error(P.err || 'data PO TAKAKI belum termuat');
    const C = calc();
    return {
      items: C.rows.map(x => ({ desk: x.r.desk, s1: x.r.s1, qc: x.r.qc, disc: x.r.disc, d1: x.d1, d2: x.d2, target: tgtOf(x.r, P.cfg.target) })),
      pos: P.pos.map((po, k) => ({ no: k + 1, tgl: po.tgl_kirim, ctn: C.T.ctn[k] }))
    };
  }
  window.PBPOTAKAKI = { ringkas, open, invalidate: () => { P.at = 0; },   // dipanggil dari Stock DCF > Pengaturan Item
    downloadJpg, downloadXlsx, reload: () => load(true), _t: { scaleUnits, tgtOf, recommend, pickVehicles, needCtn, unitsCap, toCtn, numIn } };
})();
