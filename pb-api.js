/* PB SAY BREAD - jembatan data ke Supabase.
   Tampilan (index.html) tidak berubah: ia tetap memanggil run('namaFungsi', [...]). */
(function () {
  // Kunci publik (aman dibuka): akses data dijaga RLS di database.
  const SB_URL = 'https://bhdmmyyceggqnxwzbvwm.supabase.co';
  const SB_KEY = 'sb_publishable_Iy1TPv_bSac7P2NLSBCh-w_BhfMpKTv';
  const MAIL = '@pb.saybread.local';
  const SESI = 'SESSION berakhir, silakan login kembali.';
  // sesi login hilang saat tab ditutup, seperti web lama
  // Saat disematkan di Google Sites (iframe ber-sandbox) browser bisa menolak sessionStorage dan Web Locks:
  // pakai penyimpanan sesi di memori sebagai cadangan, dan lewati kunci (lock) bawaan supabase-js.
  const memStore = (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })();
  const sesStore = (() => { try { const t = window.sessionStorage; t.setItem('__pbt', '1'); t.removeItem('__pbt'); return t; } catch (e) { return memStore; } })();
  const noLock = async (name, timeout, fn) => await fn();
  const sb = supabase.createClient(SB_URL, SB_KEY, { auth: { storage: sesStore, persistSession: true, autoRefreshToken: true, lock: noLock } });

  const err = e => new Error((e && e.message) || 'Terjadi kesalahan');
  async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw err(error); return data; }
  // Snapshot hasil hitungan berat (Rekap Cabang, Stock-DC vs PB, Simulasi Outbound) di tabel snapshot_web: dibaca langsung (cepat, tanpa timeout).
  // pg_cron menghitung ulang tiap 3 menit, atau dalam <= 30 detik setelah "Muat ulang" (request_snapshot). Bila snapshot belum ada / gagal dibaca,
  // dihitung langsung seperti sebelumnya (fallback).
  async function snap(key, force, fallback) {
    let cur = null;
    try { cur = await rpc('get_snapshot', { p_key: key }); } catch (e) { cur = null; }
    if (force) {
      try {
        await rpc('request_snapshot');
        const t0 = (cur && cur.t) || 0, end = Date.now() + 60000;
        while (Date.now() < end) {   // tunggu pg_cron memperbarui; bila belum selesai dalam 60 detik, data lama tetap dipakai
          await new Promise(r => setTimeout(r, 2000));
          const n = await rpc('get_snapshot', { p_key: key });
          if (n && n.t > t0) { cur = n; break; }
        }
      } catch (e) { /* pakai data yang ada */ }
    }
    if (cur && cur.d) return cur.d;
    return fallback();
  }
  // sama seperti rpc(), tetapi memberi petunjuk bila migrasi-user.sql belum dijalankan
  async function rpcU(fn, args) {
    const { data, error } = await sb.rpc(fn, args || {});
    if (error) {
      if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || ''))
        throw new Error('Fitur user belum aktif di database. Jalankan migrasi-user.sql di Supabase SQL Editor.');
      throw err(error);
    }
    return data;
  }
  async function setSetting(k, v) {
    const { error } = await sb.from('settings').upsert({ key: k, value: v });
    if (error) throw new Error(/row-level security/i.test(error.message) ? 'Hanya administrator yang boleh mengubah pengaturan ini.' : error.message);
  }
  // nama bagian BAS tanpa awalan NIK ("2004007098-RUDI ERWANTO" -> "RUDI ERWANTO")
  const basNama = b => String(b || '').replace(/^\d+\s*-\s*/, '');
  const JAB = { ADMIN: 'Administrator', BAS: 'BAS', TEAM8: 'Team 8', BAM: 'BAM' };
  window.PBU = {
    jab: u => !u ? '' : (u.admin ? 'Administrator' : (JAB[u.jabatan] || 'Pengguna')),
    basNama: basNama,
    // teks lingkup akses: SEMUA CAB / nama BAS (cabang) / daftar cabang
    scope: u => {
      if (!u) return '';
      if (u.admin) return 'SEMUA CAB';
      const cabs = (u.cabs || []).join(', ');
      if (u.jabatan === 'BAS') return (u.bas || []).map(basNama).join(', ') + (cabs ? ' (' + cabs + ')' : '');
      return cabs || '-';
    }
  };
  async function me() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) throw new Error(SESI);
    let q = await sb.from('users').select('username,nama,cab,aktif,jabatan,area_bas,wajib_ganti').eq('id', session.user.id).maybeSingle();
    if (q.error) q = await sb.from('users').select('username,nama,cab,aktif').eq('id', session.user.id).maybeSingle();   // database belum dimigrasi (migrasi-user.sql)
    const data = q.data;
    if (q.error || !data || !data.aktif) throw new Error(SESI);
    const cabs = String(data.cab).split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
    return { name: data.nama || data.username, nik: data.username, cabs: cabs, admin: cabs.includes('ALL'),
             jabatan: data.jabatan || null, bas: data.area_bas || [], wajib: !!data.wajib_ganti };
  }
  async function isOpen() {
    const { data } = await sb.from('settings').select('value').eq('key', 'web_open').maybeSingle();
    return !(data && data.value === false);
  }

  // filter bersama untuk Kelola Data: kode toko (pisah koma) + kata kunci
  function dataFilter(q, o, forDelete) {
    let used = false;
    if (o.kode && o.kode.length && o.kodeCol) { q = q.in(o.kodeCol, o.kode); used = true; }
    const w = String(o.q || '').replace(/[,()*%\\]/g, ' ').trim();
    if (w && o.qcols && o.qcols.length) { q = q.or(o.qcols.map(c => c + '.ilike.%' + w + '%').join(',')); used = true; }
    if (forDelete && !used) q = q.not(o.pk, 'is', null);   // hapus semua: butuh WHERE
    return q;
  }

  // ---------- Pembuat file Excel di browser (pengganti export lewat Google Sheets) ----------
  const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = EXCELJS;
      s.onload = () => window.ExcelJS ? ok(window.ExcelJS) : no(new Error('Pustaka Excel gagal dimuat.'));
      s.onerror = () => no(new Error('Pustaka Excel gagal dimuat. Periksa koneksi internet lalu coba lagi.'));
      document.head.appendChild(s);
    });
  }
  const proper = s => String(s == null ? '' : s).toLowerCase().replace(/(^|[\s(\-\/&.])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const isoDate = iso => { const p = String(iso).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); };
  const slash = iso => iso ? String(iso).split('-').reverse().join('/') : '';
  const kc = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const cmpRow = (a, b) => (a.src === b.src ? 0 : a.src === 'SYS' ? -1 : 1) || kc(a.cab, b.cab) || kc(a.jd || '9999', b.jd || '9999') || kc(a.zn, b.zn) || kc(a.kode, b.kode) || (a.ord - b.ord);
  async function toB64(wb) {
    const buf = new Uint8Array(await wb.xlsx.writeBuffer()); let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const NUMFMT = '_(* #,##0_);_(* -#,##0_);_(* "-"_);_(@_)';
  function styleSheet(ws, ncol, widths, hdrFill) {
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      for (let c = 1; c <= ncol; c++) {
        const cell = row.getCell(c);
        cell.font = Object.assign({ name: 'Calibri', size: 11 }, rn === 1 ? { bold: true } : {});
        cell.alignment = Object.assign({ vertical: 'middle' }, rn === 1 ? { horizontal: 'center', wrapText: true } : {});
      }
    });
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = Math.round(w / 7 * 10) / 10; });
    ws.getRow(1).height = 25.5;
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (hdrFill) for (let c = 1; c <= ncol; c++) ws.getRow(1).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hdrFill } };
  }
  // Susun workbook rekap: sheet FIX PB (+ PERLU REVISI bila ada baris tidak sesuai jadwal)
  async function buildRekapBook(d, lenient, wbIn, opt) {
    opt = opt || {};
    const names = d.names || {}, nameOf = k => String(names[k] || k).toUpperCase();
    const rows = d.rows || [];
    // baris tanpa PLU tidak ikut di sheet FIX PB (kecuali ada PB > 0, supaya PB yang nyata tidak hilang)
    const adaPlu = r => String(r.plu == null ? '' : r.plu).trim() !== '' || Number(r.fn) > 0;
    const good = rows.filter(r => !r.why && adaPlu(r)).sort(cmpRow), bad = rows.filter(r => r.why && r.fn > 0).sort(cmpRow);
    if (!good.length && !lenient) throw new Error('Tidak ada PB yang sesuai jadwal minggu depan. Periksa jadwal / zona.');
    const EJ = await loadExcelJS(), wb = wbIn || new EJ.Workbook();
    const ws = wb.addWorksheet(opt.sheetName || 'FIX PB');
    ws.addRow(['Kode', 'Toko', 'Plu', 'Desc', 'Cabang', 'Jadwal Kirim', 'Zona', 'PB (Ctn)', 'KETR']);
    good.forEach(x => ws.addRow([x.kode, x.toko, x.plu, proper(x.ds), nameOf(x.cab), x.jd ? isoDate(x.jd) : '', x.zn, x.fn, x.ket]));
    const tt = (d.titipan || []).filter(adaPlu);   // PB TITIPAN: paling bawah FIX PB
    tt.forEach(x => ws.addRow([x.kode, x.toko, x.plu, proper(x.ds), x.cab, x.jd ? isoDate(x.jd) : '', x.zn, x.fn, x.ket]));
    styleSheet(ws, 9, [55, 190, 62, 190, 85, 100, 41, 71, 167]);   // lebar mengikuti Master contoh; kolom Jadwal Kirim dilebarkan agar tanggal tidak tampil ####
    const n = good.length + tt.length + 1;
    for (let r = 1; r <= n; r++) {
      ws.getCell(r, 1).numFmt = '@'; ws.getCell(r, 3).numFmt = '@';
      ws.getCell(r, 8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
      if (r > 1) {
        ws.getCell(r, 6).numFmt = 'dd/mm/yyyy'; ws.getCell(r, 8).numFmt = NUMFMT;
        ws.getCell(r, 5).alignment = { vertical: 'middle', horizontal: 'center' }; ws.getCell(r, 6).alignment = { vertical: 'middle', horizontal: 'center' }; ws.getCell(r, 7).alignment = { vertical: 'middle', horizontal: 'center' };
      }
    }
    for (let c = 1; c <= 9; c++) ws.getCell(1, c).border = { bottom: { style: 'thin' } };
    // warna baris berdasarkan KETR (kolom PB ikut diwarnai; baris tanpa warna, kolom PB tetap kuning): TURUN -> ungu muda, pemenuhan (+/-) -> biru muda, keterangan lain -> oranye muda,
    // PB Titipan -> satu warna per KODE titipan. Warna pastel pekat + huruf hitam agar tetap terbaca.
    const CL = { turun: 'FFD8B4FE', pm: 'FF7DD3FC', lain: 'FFFDBA74', smp: 'FFA7F3D0' };
    const CT = { 'P032': 'FF86EFAC', 'P036': 'FFF9A8D4', 'PCSA': 'FFFDE047', 'IGRMLG': 'FF5EEAD4', 'SAMPLE': 'FFFCA5A5' };
    const CF = ['FFBEF264', 'FFFDA4AF', 'FFFCD34D', 'FF99F6E4', 'FFF5D0A9'];
    const tcol = kd => { const k = String(kd || '').toUpperCase().replace(/\s+/g, ''); if (CT[k]) return CT[k]; let h = 0; for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0; return CF[h % CF.length]; };
    const used = {}, cnt = {};   // untuk legenda: teks -> warna, teks -> jumlah CTN
    good.concat(tt).forEach((x, i) => {
      const isTt = i >= good.length && !x.pm && !x.sm; let argb = null, lg = '';
      if (isTt) { argb = tcol(x.kode); lg = 'PB Titipan ' + (String(x.kode || '').trim() || '(tanpa kode)'); }
      else if (x.pm || /\(\+\/-\)/.test(String(x.ket || ''))) { argb = CL.pm; lg = 'Pemenuhan plus / minus (+/-)'; }
      else if (x.sm || /ITEM SAMPLE/i.test(String(x.ket || ''))) { argb = CL.smp; lg = 'Item Sample'; }
      else if (/TURUN/i.test(String(x.ket || ''))) { argb = CL.turun; lg = 'Turun di toko lain'; }
      else if (String(x.ket || '').trim()) { argb = CL.lain; lg = 'Keterangan lain'; }
      if (!argb) return;
      used[lg] = argb;
      const q = lg === 'Item Sample' ? (Number(x.smq) || 0) : (x.pm || /\(\+\/-\)/.test(String(x.ket || ''))) && !isTt ? (x.pmq != null ? Number(x.pmq) : Number(x.fn) || 0) : (Number(x.fn) || 0);
      cnt[lg] = (cnt[lg] || 0) + q;
      if (lg !== 'Item Sample' && Number(x.smq) > 0) { used['Item Sample'] = CL.smp; cnt['Item Sample'] = (cnt['Item Sample'] || 0) + Number(x.smq); }   // sample di baris yang warnanya pemenuhan (+/-)
      for (let c = 1; c <= 9; c++) {
        const cell = ws.getCell(i + 2, c); cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } };
        cell.font = Object.assign({}, cell.font || {}, { color: { argb: 'FF000000' } });
      }
    });
    const lgk = Object.keys(used);
    if (lgk.length) {   // legenda warna di kolom K (di luar tabel data)
      ws.getColumn(11).width = 38;
      ws.getCell(1, 11).value = 'Keterangan'; ws.getCell(1, 11).font = { name: 'Calibri', size: 11, bold: true };
      lgk.forEach((t, j) => { const c = ws.getCell(j + 2, 11); c.value = t + ' : ' + Math.round((cnt[t] || 0) * 10) / 10 + ' Ctn'; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: used[t] } }; c.font = { name: 'Calibri', size: 11, color: { argb: 'FF000000' } }; });
    }
    if (bad.length && !opt.noRevisi) {
      const rv = wb.addWorksheet('PERLU REVISI', { properties: { tabColor: { argb: 'FFDC2626' } } });
      rv.addRow(['Kode', 'Toko', 'Plu', 'Desc', 'Cabang', 'Zona', 'Jadwal', 'PB (Ctn)', 'KETR', 'ALASAN (mohon direvisi)']);
      bad.forEach(x => rv.addRow([x.kode, x.toko, x.plu, proper(x.ds), nameOf(x.cab), x.zn, slash(x.jd), x.fn, x.ket, x.why]));
      styleSheet(rv, 10, [55, 190, 62, 190, 85, 41, 71, 62, 167, 290], 'FFFECACA');
      for (let r = 1; r <= bad.length + 1; r++) { rv.getCell(r, 1).numFmt = '@'; rv.getCell(r, 3).numFmt = '@'; if (r > 1) rv.getCell(r, 10).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFB91C1C' } }; }
    }
    return { wb: wb, good: good.length, bad: bad.length };
  }


  // ---------- Download Master: FIX PB + PERLU REVISI + PIVOT + STOCK-DC vs PB + OUTBOUND + PB PER ZONA ----------
  const dmy = iso => { const p = String(iso).split('-'); return p[2] + '.' + p[1]; };
  function numCols(ws, from, to, rows) {
    for (let r = 2; r <= rows; r++) for (let c = from; c <= to; c++) ws.getCell(r, c).numFmt = NUMFMT;
  }
  function boldRow(ws, r, ncol, fill) {
    for (let c = 1; c <= ncol; c++) { const cell = ws.getCell(r, c); cell.font = { name: 'Calibri', size: 11, bold: true }; if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; }
  }
  // ----- pembantu gaya untuk 6 sheet Master (JADWAL, SIMULASI OUTBOUND, PB PER CABANG, STOCK-DC VS PB, FIX PB, PERLU REVISI) -----
  const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const BLN3 = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const HARI = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
  const p2 = n => String(n).padStart(2, '0');
  const isoParts = iso => String(iso).split('-').map(Number);
  const addDaysIso = (iso, n) => { const t = isoParts(iso), dt = new Date(Date.UTC(t[0], t[1] - 1, t[2] + n)); return dt.toISOString().slice(0, 10); };
  const dowIso = iso => { const t = isoParts(iso); return new Date(Date.UTC(t[0], t[1] - 1, t[2])).getUTCDay(); };
  const longId = iso => { const t = isoParts(iso); return p2(t[2]) + ' ' + BLN[t[1] - 1] + ' ' + t[0]; };
  const shortId = iso => { const t = isoParts(iso); return p2(t[2]) + ' ' + BLN3[t[1] - 1] + ' ' + t[0]; };
  const dotYY = iso => { const t = isoParts(iso); return p2(t[2]) + '.' + p2(t[1]) + '.' + String(t[0]).slice(2); };
  const fid = n => Math.round(Number(n) || 0).toLocaleString('id-ID');
  const nowJkt = () => { const f = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }); const m = f.match(/(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/); return m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] + ':' + m[5]; };
  const solid = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb } });
  const bside = (c, st) => ({ style: st || 'thin', color: { argb: c } });
  const boxB = c => ({ top: bside(c), left: bside(c), bottom: bside(c), right: bside(c) });
  // tulis satu sel lengkap dengan gaya
  function put(ws, r, c, v, o) {
    o = o || {}; const cell = ws.getCell(r, c);
    if (v !== undefined && v !== null) cell.value = v;
    cell.font = { name: 'Calibri', size: o.sz || 11, bold: !!o.b, color: { argb: o.fc || 'FF000000' } };
    if (o.bg) cell.fill = solid(o.bg);
    cell.alignment = { horizontal: o.h || 'left', vertical: 'middle', wrapText: !!o.wrap };
    if (o.bd) cell.border = o.bdx || boxB(o.bd);
    if (o.nf) cell.numFmt = o.nf;
    return cell;
  }
  // gabung sel + beri gaya ke seluruh sel dalam rentang (agar garis & warna rata)
  function putM(ws, r1, c1, r2, c2, v, o) {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) put(ws, r, c, (r === r1 && c === c1) ? v : null, o);
    if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
  }
  const NF0 = '#,##0', NFDASH = '#,##0;-#,##0;"-"', NFPAR = '#,##0;(#,##0)', NFSEL = '+#,##0;-#,##0;0';

  // ===== Sheet Master mengikuti tampilan web (palet navy, kartu ringkasan, zebra, badge rank) =====
  const W = { NAVY: 'FF232B63', NAV2: 'FF323B7C', INK: 'FF0F172A', INK2: 'FF334155', MU: 'FF64748B', MU2: 'FF94A3B8', HL: 'FFE6E9F2', LN2: 'FFEDEFF7', ZEB: 'FFF8F9FC', SOFT: 'FFF1F3F9', TOT: 'FFE9ECF6', RED: 'FFC2272D', LN: 'FFDDE1EE', WH: 'FFFFFFFF', FNT: 'Calibri' };
  const dDotId = iso => String(iso).split('-').reverse().join('.');
  const DAYF = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const dLongId = iso => DAYF[dowIso(iso)] + ', ' + longId(iso);
  const NFNEG = '#,##0;[Red](#,##0)';
  // bagi kolom 1..last menjadi n rentang berlebar kira-kira sama (untuk kartu ringkasan)
  function splitCols(ws, last, n) {
    const cum = []; let tot = 0;
    for (let c = 1; c <= last; c++) { tot += (ws.getColumn(c).width || 9); cum.push(tot); }
    const out = []; let from = 1;
    for (let k = 1; k <= n; k++) {
      let to = last;
      if (k < n) {
        const tgt = tot * k / n; to = from;
        for (let c = from; c <= last - (n - k); c++) { to = c; if (cum[c - 1] >= tgt) { if (c > from && Math.abs(cum[c - 2] - tgt) < Math.abs(cum[c - 1] - tgt)) to = c - 1; break; } }
      }
      out.push([from, to]); from = to + 1;
    }
    return out;
  }
  // kartu ringkasan 3 baris (label, angka, keterangan) berbingkai tipis
  function tile(ws, r, c1, c2, lb, v, sub, o) {
    o = o || {};
    const edge = (rr, c) => { const b = {}; if (rr === 0) b.top = bside(W.LN); if (rr === 2) b.bottom = bside(W.LN); if (c === c1) b.left = bside(W.LN); if (c === c2) b.right = bside(W.LN); return b; };
    const rows = [
      [lb, { sz: 9, b: true, fc: W.MU, h: 'left', wrap: true }],
      [v, { sz: typeof v === 'string' ? (String(v).length > 16 ? 12 : 15) : 18, b: true, fc: o.vfc || W.NAVY, h: 'left', nf: o.nf }],
      [sub, { sz: 9.5, fc: o.sfc || W.MU, b: !!o.sb, h: 'left' }]];
    rows.forEach((x, rr) => {
      for (let c = c1; c <= c2; c++) put(ws, r + rr, c, c === c1 ? x[0] : null, Object.assign({ bg: W.WH, bd: W.LN, bdx: edge(rr, c) }, x[1]));
      if (c2 > c1) ws.mergeCells(r + rr, c1, r + rr, c2);
      const cell = ws.getCell(r + rr, c1); cell.alignment = Object.assign({}, cell.alignment, { indent: 1 });
    });
    ws.getRow(r).height = 24; ws.getRow(r + 1).height = 28; ws.getRow(r + 2).height = 15;
  }
  const hdrOpt = (bg, o) => Object.assign({ b: true, sz: 10, fc: W.WH, bg: bg, h: 'center', wrap: true, bd: 'FF4A5395' }, o || {});

  // ---- sheet 1: JADWAL (minggu ini + minggu depan), mengikuti halaman Jadwal Kirim ----
  function sheetJadwal(wb, jw, who, today) {
    const ws = wb.addWorksheet('JADWAL', { properties: { tabColor: { argb: 'FF3730A3' } } }); ws.views = [{ showGridLines: false }];
    ws.getColumn(1).width = 24; for (let c = 2; c <= 8; c++) ws.getColumn(c).width = 17;
    const BD = 'FFE6EAF5', libur = jw.libur || {}, moved = jw.moved || {}, zpbd = jw.zpbd || {};
    const isLib = d => Object.prototype.hasOwnProperty.call(libur, d);
    putM(ws, 1, 1, 1, 8, 'JADWAL KIRIM SAY BREAD', { sz: 16, b: true, fc: W.NAVY });
    putM(ws, 2, 1, 2, 8, who + ' \u00b7 dibuat ' + nowJkt(), { fc: W.MU });
    const curMon = monIso(today);
    const defs = [
      { mon: curMon, isNow: true, pill: '\u25cf MINGGU INI \u00b7 BERJALAN', hd: 'FF3730A3', zn: 'FFDFF5E8', lab: 'FFF4FBF7', pbc: 'FF1F8F52', zfc: 'FF14532D' },
      { mon: addDaysIso(curMon, 7), isNow: false, pill: 'MINGGU DEPAN', hd: 'FFB45309', zn: 'FFFFF1B8', lab: 'FFFFFAF0', pbc: 'FFB7791F', zfc: 'FF78350F' }];
    const by = {}; (jw.days || []).forEach(x => by[x.d] = x.c || []);
    const weeks = defs.map(w => {
      const dates = []; for (let i = 0; i < 7; i++) dates.push(addDaysIso(w.mon, i));
      let zc = 0, tk = 0, pb = 0, np = 0, car = 0;
      dates.forEach(d => (by[d] || []).forEach((c, ix) => { if (!c) return; car = Math.max(car, ix + 1); if (c.n > 0 || c.pb > 0) zc++; tk += Number(c.n) || 0; pb += Number(c.pb) || 0; np += Number(c.np) || 0; }));
      return Object.assign({}, w, { dates: dates, zc: zc, tk: tk, pb: pb, np: np, car: car });
    });
    const a = weeks[0], b = weeks[1];
    // kartu ringkasan (5 kartu, sama dengan web)
    const tc = [[1, 1], [2, 3], [4, 5], [6, 7], [8, 8]];
    tile(ws, 4, tc[0][0], tc[0][1], 'MINGGU INI \u00b7 TOTAL TOKO', a.tk, 'toko terjadwal', { nf: NF0 });
    tile(ws, 4, tc[1][0], tc[1][1], 'MINGGU INI \u00b7 TOTAL PB FINAL', a.pb, 'ctn', { nf: NF0 });
    tile(ws, 4, tc[2][0], tc[2][1], 'MINGGU INI \u00b7 TOKO SUDAH PB', fid(a.np) + ' / ' + fid(a.tk), 'toko');
    tile(ws, 4, tc[3][0], tc[3][1], 'MINGGU DEPAN \u00b7 TOTAL TOKO', b.tk, 'toko terjadwal', { nf: NF0 });
    tile(ws, 4, tc[4][0], tc[4][1], 'MINGGU DEPAN \u00b7 ZONA', b.zc, 'zona', { nf: NF0 });
    let r = 8;
    const SUN = { hari: 'FFDC2626', tgl: 'FFEF4444', zn: 'FFFEE2E2' }, LIB = { hari: 'FF7F1D1D', tgl: 'FFB91C1C', zn: 'FFFECACA' };
    weeks.forEach(w => {
      if (!w.car && !(w.dates.some(d => (by[d] || []).length))) { putM(ws, r, 1, r, 8, w.pill + ' \u00b7 ' + longId(w.mon) + ' \u2013 ' + longId(w.dates[6]) + ' \u00b7 belum ada jadwal', { sz: 12, b: true, fc: W.WH, bg: w.hd }); ws.getRow(r).height = 20; r += 2; return; }
      const showPB = w.isNow || w.pb > 0;
      let st = w.pill + '   ' + longId(w.mon) + ' \u2013 ' + longId(w.dates[6]) + '   |   ' + w.zc + ' zona  \u00b7  ' + fid(w.tk) + ' toko';
      if (showPB) st += '  \u00b7  ' + fid(w.pb) + ' PB final  \u00b7  ' + fid(w.np) + ' toko sudah PB';
      putM(ws, r, 1, r, 8, st, { sz: 12, b: true, fc: W.WH, bg: w.hd }); ws.getRow(r).height = 20; r++;
      const todayI = w.dates.indexOf(today);
      const bdc = (i, extra) => { const x = boxB(BD); if (i === todayI) { x.left = bside('FF635BFF', 'medium'); x.right = bside('FF635BFF', 'medium'); } return Object.assign(x, extra || {}); };
      put(ws, r, 1, 'HARI', { b: true, sz: 10, fc: W.WH, bg: 'FF1E1B4B', h: 'center', bd: BD });
      w.dates.forEach((d, i) => {
        const lib = isLib(d), sub = lib ? 'LIBUR' + (libur[d] ? ' \u00b7 ' + libur[d] : '') : (d === today ? 'HARI INI' : '');
        put(ws, r, i + 2, JD[i] + (sub ? '\n' + sub : ''), { b: true, sz: 10.5, fc: W.WH, bg: lib ? LIB.hari : (i === 6 ? SUN.hari : 'FF312E81'), h: 'center', wrap: true, bd: BD, bdx: d === today ? Object.assign(boxB(BD), { bottom: bside('FFFBBF24', 'medium') }) : null });
      });
      ws.getRow(r).height = w.dates.some(d => isLib(d) || d === today) ? 27 : 18; r++;
      put(ws, r, 1, 'TANGGAL', { b: true, sz: 10, fc: W.WH, bg: 'FF1E1B4B', h: 'center', bd: BD });
      w.dates.forEach((d, i) => put(ws, r, i + 2, shortId(d), { sz: 10, fc: W.WH, bg: isLib(d) ? LIB.tgl : (i === 6 ? SUN.tgl : 'FF4338CA'), h: 'center', bd: BD, nf: '@' }));
      ws.getRow(r).height = 16; r++;
      for (let m = 0; m < w.car; m++) {
        put(ws, r, 1, 'ZONA KIRIM MOBIL ' + (m + 1), { b: true, sz: 10, fc: w.zfc, bg: w.zn, bd: BD });
        put(ws, r + 1, 1, 'TOTAL TOKO', { b: true, sz: 9, fc: 'FF6B7280', bg: w.lab, bd: BD });
        if (showPB) put(ws, r + 2, 1, 'TOTAL PB FINAL', { b: true, sz: 9, fc: 'FF6B7280', bg: w.lab, bd: BD });
        w.dates.forEach((d, i) => {
          const c = (by[d] || [])[m], col = i + 2, off = isLib(d) || i === 6, offBg = isLib(d) ? LIB.zn : SUN.zn;
          const mv = c && moved[d + '|' + c.k];
          put(ws, r, col, c ? String(c.z) + (mv ? ' *' : '') : null, { sz: 12, b: true, fc: 'FF312E81', bg: off ? offBg : w.zn, h: 'center', bd: BD, bdx: bdc(i), nf: '@' });
          put(ws, r + 1, col, c ? Number(c.n) || 0 : null, { b: true, sz: 10.5, fc: 'FF374151', bg: off ? offBg : W.WH, h: 'center', bd: BD, bdx: bdc(i), nf: NF0 });
          if (showPB) {
            let v = null, fc = w.pbc, bold = true;
            if (c) { if (Number(c.pb) > 0) v = Number(c.pb); else if (zpbd[c.k] === d) { v = 0; fc = 'FFC0C6D6'; bold = false; } else { v = '\u2013'; fc = 'FFCBD2E0'; bold = false; } }
            put(ws, r + 2, col, v, { b: bold, sz: 10.5, fc: fc, bg: off ? offBg : w.lab, h: 'center', bd: BD, bdx: bdc(i), nf: NF0 });
          }
        });
        ws.getRow(r).height = 21; ws.getRow(r + 1).height = 16; if (showPB) ws.getRow(r + 2).height = 16;
        r += showPB ? 3 : 2;
      }
      put(ws, r, 1, 'TOTAL HARI', { b: true, sz: 9.5, fc: 'FF4B5563', bg: 'FFE3E6F8', bd: BD });
      w.dates.forEach((d, i) => {
        let t = 0, p = 0; (by[d] || []).forEach(c => { if (c) { t += Number(c.n) || 0; p += Number(c.pb) || 0; } });
        let txt = t ? fid(t) + ' toko' : ''; if (showPB && p) txt += (txt ? ' \u00b7 ' : '') + fid(p) + ' PB';
        put(ws, r, i + 2, txt || null, { b: true, sz: 10, fc: 'FF4B5563', bg: isLib(d) ? LIB.zn : (i === 6 ? SUN.zn : 'FFEEF0FB'), h: 'center', bd: BD, bdx: bdc(i) });
      });
      ws.getRow(r).height = 17; r += 2;
    });
    return ws;
  }
  const JD = ['SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU', 'MINGGU'];

  // ---- sheet 2: SIMULASI OUTBOUND (kartu ringkasan + tabel item x tanggal + PB PER ZONA), mengikuti halaman web ----
  function sheetSimulasi(wb, ob, title) {
    const ws = wb.addWorksheet('SIMULASI OUTBOUND', { properties: { tabColor: { argb: 'FF232B63' } } }); ws.views = [{ showGridLines: false }];
    const od = ob.dates || [], nd = od.length, last = 3 + nd * 2 + 1, BD = W.HL;
    ws.getColumn(1).width = 12.5; ws.getColumn(2).width = 31; ws.getColumn(3).width = 12.5;
    for (let k = 0; k < nd; k++) { ws.getColumn(4 + k * 2).width = 9.5; ws.getColumn(5 + k * 2).width = 10.5; }
    ws.getColumn(last).width = 12; for (let c = last + 1; c <= 9; c++) ws.getColumn(c).width = 10;
    const sdl = dotYY(ob.stockDate).replace(/\./g, '.');
    // data zona (dipakai kartu & tabel PB PER ZONA)
    const zAll = ob.zones || [], zl = zAll.filter(z => !z.del), liveD = {};
    zl.forEach(z => { liveD[z.jd] = 1; });
    zAll.forEach(z => { if (z.del && !liveD[z.jd]) { liveD[z.jd] = 1; zl.push({ libur: true, jd: z.jd }); } });
    zl.sort((x, y) => (x.jd < y.jd ? -1 : x.jd > y.jd ? 1 : (x.libur ? 1 : 0) - (y.libur ? 1 : 0)));
    const stT = ob.items.reduce((a, i) => a + i.stock, 0), pbT = od.map((d, k) => ob.items.reduce((a, i) => a + i.pb[k], 0)), stk = od.map(() => 0);
    ob.items.forEach(it => { let st = it.stock; od.forEach((d, k) => { st -= it.pb[k]; stk[k] += st; }); });
    const pbAll = pbT.reduce((a, b) => a + b, 0), lastI = nd - 1;
    const neg = ob.items.filter(i => i.stock - i.pb.reduce((a, b) => a + b, 0) < 0).length;
    const zActive = zl.filter(z => !z.libur), gnpAll = zActive.reduce((a, z) => a + z.np, 0);
    putM(ws, 1, 1, 1, last, 'SIMULASI OUTBOUND', { sz: 20, b: true, fc: W.NAVY });
    putM(ws, 2, 1, 2, last, 'Periode : ' + (title || ob.title || '') + '  \u00b7  dibuat ' + nowJkt(), { sz: 11.5, fc: W.MU });
    ws.getRow(1).height = 28;
    const tc = splitCols(ws, last, 4);
    tile(ws, 4, tc[0][0], tc[0][1], 'TOTAL PB', pbAll, nd + ' hari kirim', { nf: '#,##0" ctn"' });
    tile(ws, 4, tc[1][0], tc[1][1], 'STOCK AKHIR ' + sdl, stT, 'sebelum PB', { nf: NF0 });
    tile(ws, 4, tc[2][0], tc[2][1], 'SISA STOK ' + dDotId(od[lastI]), stk[lastI], neg ? neg + ' item minus' : 'semua item aman', { nf: NFNEG, vfc: stk[lastI] < 0 ? W.RED : W.NAVY, sfc: neg ? W.RED : W.MU, sb: !!neg });
    tile(ws, 4, tc[3][0], tc[3][1], 'TOKO YANG PB', gnpAll, zActive.length + ' zona kirim', { nf: NF0 });
    // tabel 1
    const R0 = 8;
    const H1 = hdrOpt(W.NAVY), H2 = hdrOpt(W.NAV2);
    putM(ws, R0, 1, R0 + 1, 1, 'PLU', H1); putM(ws, R0, 2, R0 + 1, 2, 'DESKRIPSI', H1);
    putM(ws, R0, 3, R0 + 1, 3, 'STOCK AKHIR\n' + sdl, H1);
    od.forEach((d, k) => { const c = 4 + k * 2; putM(ws, R0, c, R0, c + 1, dDotId(d), H1); put(ws, R0 + 1, c, 'PB', H2); put(ws, R0 + 1, c + 1, 'STOK', H2); });
    putM(ws, R0, last, R0 + 1, last, 'TOTAL PB', H1);
    ws.getRow(R0).height = 22; ws.getRow(R0 + 1).height = 18;
    const sd = new Array(nd).fill(0);
    const cb = (extra) => Object.assign({ bottom: bside(BD) }, extra || {});
    ob.items.forEach((it, ri) => {
      const r = R0 + 2 + ri, zb = ri % 2 ? W.ZEB : W.WH; let st = it.stock;
      put(ws, r, 1, String(it.plu || ''), { sz: 10.5, fc: W.MU2, bg: zb, h: 'center', bd: BD, bdx: cb(), nf: '@' });
      put(ws, r, 2, it.ds, { b: true, fc: W.INK, bg: zb, bd: BD, bdx: cb() });
      put(ws, r, 3, it.stock, { b: true, fc: W.INK, bg: W.SOFT, h: 'right', bd: BD, bdx: cb({ left: bside(BD) }), nf: NF0 });
      od.forEach((d, k) => {
        st -= it.pb[k]; const c = 4 + k * 2;
        put(ws, r, c, it.pb[k] ? it.pb[k] : '-', { fc: it.pb[k] ? W.INK : 'FFCBD5E1', bg: zb, h: 'right', bd: BD, bdx: cb({ left: bside(BD) }), nf: NF0 });
        put(ws, r, c + 1, st, { b: true, fc: st < 0 ? W.RED : W.INK, bg: W.SOFT, h: 'right', bd: BD, bdx: cb(), nf: NFNEG });
      });
      put(ws, r, last, it.tot, { b: true, fc: W.NAVY, bg: W.TOT, h: 'right', bd: BD, bdx: cb({ left: bside(BD) }), nf: NF0 });
      ws.getRow(r).height = 18;
    });
    let r = R0 + 2 + ob.items.length;
    const FTB = { top: bside('FFB9C0DC', 'medium') }, TF = { b: true, fc: W.INK, bg: W.TOT, h: 'right', bd: BD, bdx: FTB, nf: NF0 };
    putM(ws, r, 1, r, 2, 'TOTAL', Object.assign({}, TF, { h: 'center', nf: null }));
    put(ws, r, 3, stT, TF);
    od.forEach((d, k) => { const c = 4 + k * 2; put(ws, r, c, pbT[k], TF); put(ws, r, c + 1, stk[k], Object.assign({}, TF, { nf: NFNEG, fc: stk[k] < 0 ? W.RED : W.INK })); });
    put(ws, r, last, pbAll, Object.assign({}, TF, { fc: W.NAVY }));
    ws.getRow(r).height = 20;
    // ---- PB PER ZONA ----
    r += 2; putM(ws, r, 1, r, last, 'PB PER ZONA', { sz: 12.5, b: true, fc: W.NAVY }); ws.getRow(r).height = 22; r++;
    const aLast = Math.max(9, last);
    const zh = ['CABANG', 'TANGGAL KIRIM', 'ZONA', 'JML TOKO\nPER ZONA', 'PB\n(IN CTN)', 'JML TOKO\nYANG PB', 'AVG\nPB/TOKO', 'JARAK\nGROUP', 'AREA KIRIM'];
    zh.forEach((t, i) => {
      const o = hdrOpt(W.NAVY, { sz: 10 });
      if (i === 8) { putM(ws, r, 9, r, aLast, t, o); }
      else put(ws, r, i + 1, t, i === 7 ? Object.assign(o, { bdx: Object.assign(boxB('FF4A5395'), { left: bside('FF8F99C4', 'medium') }) }) : o);
    });
    ws.getRow(r).height = 30; r++;
    let prev = '', gn = 0, gp = 0, gnp = 0, anyMv = false, anyHi = false;
    zl.forEach((z, ri) => {
      const first = z.jd !== prev; prev = z.jd;
      const topB = (first && ri > 0) ? { top: bside('FF8F99C4', 'medium') } : {};
      const bdx = Object.assign(boxB(BD), topB);
      if (z.libur) {
        const o = e => Object.assign({ bg: 'FFEF4444', fc: W.WH, b: true, bd: BD, bdx: bdx }, e);
        put(ws, r, 1, '', o()); put(ws, r, 2, dLongId(z.jd), o({ h: 'left' }));
        putM(ws, r, 3, r, aLast, 'LIBUR', o({ h: 'center' })); ws.getRow(r).height = 16; r++; return;
      }
      const mvd = !!z.mv; if (mvd) anyMv = true;
      gn += z.n; gp += z.pb; gnp += z.np;
      const zb = ri % 2 ? W.ZEB : W.WH, hi = (!mvd && z.pb > (window.PB_ZMAX || 300)); if (hi) anyHi = true;
      const o = e => Object.assign({ bg: zb, bd: BD, bdx: bdx, fc: W.INK }, e);
      put(ws, r, 1, z.nama, o({ b: true, bdx: mvd ? Object.assign({}, bdx, { left: bside(W.NAV2, 'thick') }) : bdx }));
      put(ws, r, 2, dLongId(z.jd), o({ b: true }));
      put(ws, r, 3, String(z.zn) + (mvd ? ' *' : ''), o({ b: true, h: 'center', nf: '@' }));
      put(ws, r, 4, z.n, o({ h: 'right', nf: NF0 }));
      put(ws, r, 5, z.pb, o({ b: true, h: 'right', nf: hi ? '#,##0" \u25b2"' : NF0, fc: hi ? W.RED : W.INK }));
      put(ws, r, 6, z.np, o({ h: 'right', nf: NF0 }));
      put(ws, r, 7, Math.round(z.avg), o({ h: 'right', nf: NF0 }));
      put(ws, r, 8, z.jarak || '', o({ h: 'center', b: true, sz: 9, fc: 'FF475569', bdx: Object.assign({}, bdx, { left: bside('FFAEB6D3', 'medium') }) }));
      putM(ws, r, 9, r, aLast, z.area || '', o({ fc: W.INK2 }));
      ws.getRow(r).height = 16.5; r++;
    });
    const TZ = { b: true, fc: W.INK, bg: W.TOT, h: 'right', bd: BD, bdx: FTB, nf: NF0 };
    putM(ws, r, 1, r, 3, 'TOTAL', Object.assign({}, TZ, { h: 'center', nf: null }));
    put(ws, r, 4, gn, TZ); put(ws, r, 5, gp, TZ); put(ws, r, 6, gnp, TZ); put(ws, r, 7, gnp ? Math.round(gp / gnp) : 0, TZ);
    putM(ws, r, 8, r, aLast, '', Object.assign({}, TZ, { nf: null })); ws.getRow(r).height = 18; r++;
    if (anyMv || anyHi) {
      const t = (anyMv ? '* Zona dipindah jadwalnya     ' : '') + (anyHi ? '\u25b2 PB di atas ' + (window.PB_ZMAX || 300) + ' ctn' : '');
      putM(ws, r + 1, 1, r + 1, aLast, t, { sz: 10, fc: W.MU });
    }
    return ws;
  }

  // item ditampilkan jika punya PLU (terdaftar di master item) atau total PB-nya > 0
  const keepPivotItem = it => String((it && it.plu) || '').trim() !== '' || Number(it && it.t) > 0;

  // ---- sheet 3: PB PER CABANG (kartu ringkasan + tabel Rincian per Item), mengikuti halaman Rekap Cabang ----
  function sheetPivot(wb, pv, title) {
    const ws = wb.addWorksheet('PB PER CABANG', { properties: { tabColor: { argb: 'FF16A34A' } } }); ws.views = [{ showGridLines: false }];
    const pc = pv.cabs || [], nc = 4 + pc.length, BD = W.LN2, items = pv.items || [];
    ws.getColumn(1).width = 5; ws.getColumn(2).width = 11.5; ws.getColumn(3).width = 31;
    for (let c = 4; c < nc; c++) ws.getColumn(c).width = 12; ws.getColumn(nc).width = 15;
    putM(ws, 1, 1, 1, nc, 'PB PER CABANG', { sz: 20, b: true, fc: W.NAVY }); ws.getRow(1).height = 28;
    putM(ws, 2, 1, 2, nc, 'Minggu depan \u00b7 kirim ' + (title || '') + '  \u00b7  dibuat ' + nowJkt(), { sz: 11.5, fc: W.MU });
    const mx = Math.max.apply(null, items.map(i => i.t).concat([1])), tot = pv.tot || [], gt = pv.gt || 0;
    let best = 0; tot.forEach((v, k) => { if (v > tot[best]) best = k; });
    const act = items.filter(i => i.t > 0).length, share = gt ? Math.round((tot[best] || 0) * 100 / gt) : 0, top = items[0] || { ds: '-', t: 0 };
    const tc = splitCols(ws, nc, 4);
    tile(ws, 4, tc[0][0], tc[0][1], 'TOTAL PB FINAL', gt, 'minggu depan', { nf: NF0 });
    tile(ws, 4, tc[1][0], tc[1][1], 'ITEM AKTIF', act, 'dari ' + items.length + ' item', { nf: NF0 });
    tile(ws, 4, tc[2][0], tc[2][1], 'CABANG TERBESAR', String((pc[best] && pc[best].nama) || '-'), fid(tot[best] || 0) + ' \u00b7 ' + share + '% dari total');
    tile(ws, 4, tc[3][0], tc[3][1], 'ITEM TERLARIS', String(top.ds), fid(top.t) + ' CTN \u00b7 ' + (gt ? Math.round(top.t * 100 / gt) : 0) + '%');
    const R0 = 8, HB = { bottom: bside('FFE1E4F3') };
    const HH = { b: true, sz: 10, fc: 'FF4A5275', bg: 'FFF2F4FC', bd: BD, bdx: HB, h: 'right' };
    ['#', 'PLU', 'DESKRIPSI'].forEach((t, i) => put(ws, R0, i + 1, t, Object.assign({}, HH, { h: i === 0 ? 'center' : 'left' })));
    pc.forEach((c, k) => put(ws, R0, 4 + k, String(c.nama).toUpperCase(), HH));
    put(ws, R0, nc, 'TOTAL', HH); ws.getRow(R0).height = 22;
    const rankBg = ['FFF59E0B', 'FF94A3B8', 'FFC2864A'];
    items.forEach((it, ri) => {
      const r = R0 + 1 + ri, bdx = { bottom: bside(BD) };
      put(ws, r, 1, ri + 1, { b: true, sz: 10, fc: ri < 3 ? W.WH : W.MU2, bg: ri < 3 ? rankBg[ri] : W.WH, h: 'center', bd: BD, bdx: bdx });
      put(ws, r, 2, String(it.plu || ''), { sz: 10.5, fc: W.MU, bg: W.WH, bd: BD, bdx: bdx, nf: '@' });
      put(ws, r, 3, it.ds, { b: true, fc: W.INK, bg: W.WH, bd: BD, bdx: bdx });
      it.v.forEach((v, k) => put(ws, r, 4 + k, v, { fc: v ? W.INK2 : 'FFC3C8DD', bg: W.WH, h: 'right', bd: BD, bdx: bdx, nf: NF0 }));
      put(ws, r, nc, it.t, { b: true, fc: W.INK, bg: W.WH, h: 'right', bd: BD, bdx: bdx, nf: NF0 });
      ws.getRow(r).height = 18;
    });
    const r = R0 + 1 + items.length, T = { b: true, fc: W.INK, bg: 'FFF2F4FC', bd: BD, bdx: { top: bside('FFCFD4F1', 'medium') }, h: 'right', nf: NF0 };
    putM(ws, r, 1, r, 3, 'TOTAL', Object.assign({}, T, { h: 'left', nf: null }));
    tot.forEach((v, k) => put(ws, r, 4 + k, v, T)); put(ws, r, nc, gt, T); ws.getRow(r).height = 20;
    if (items.length) ws.addConditionalFormatting({ ref: ws.getCell(R0 + 1, nc).address + ':' + ws.getCell(R0 + items.length, nc).address, rules: [{ type: 'dataBar', priority: 1, gradient: false, cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: 'FFC7CDFC' } }] });
    return ws;
  }

  // ---- sheet 4: STOCK-DC VS PB, mengikuti halaman web (satu kolom per cabang: "PB -> JATAH (-kurang)") ----
  function sheetStock(wb, sp, title, stockDate) {
    const ws = wb.addWorksheet('STOCK-DC VS PB', { properties: { tabColor: { argb: 'FFF59E0B' } } }); ws.views = [{ showGridLines: false }];
    const sc = sp.cabs || [], nc = 5 + sc.length, BD = 'FFEDF0F8', IND = 'FF3730A3';
    ws.getColumn(1).width = 32; [12, 11, 11, 11].forEach((w, i) => ws.getColumn(i + 2).width = w);
    for (let c = 6; c <= nc; c++) ws.getColumn(c).width = 19;
    const lbl = sp.stkLbl || 'STOCK-DC', sdate = sp.stockDate || stockDate;
    putM(ws, 1, 1, 1, nc, 'STOCK-DC vs PB', { sz: 20, b: true, fc: W.NAVY }); ws.getRow(1).height = 28;
    putM(ws, 2, 1, 2, nc, 'Minggu depan \u00b7 ' + (title || '') + ' \u00b7 stok = ' + lbl + (sdate ? ' (' + dotYY(sdate) + ')' : '') + ' \u00b7 dibuat ' + nowJkt(), { sz: 11.5, fc: W.MU });
    const items = sp.items.slice().sort((a, b) => (a.sel - b.sel) || (b.pb - a.pb) || String(a.ds).localeCompare(String(b.ds)));
    const kur = items.filter(i => i.sel < 0), tk = kur.reduce((t, i) => t + (-i.sel), 0);
    const tc = splitCols(ws, nc, 3);
    tile(ws, 4, tc[0][0], tc[0][1], 'ITEM DIPANTAU', items.length, 'punya PB minggu depan', { nf: NF0 });
    tile(ws, 4, tc[1][0], tc[1][1], 'ITEM STOK KURANG', kur.length, kur.length ? 'perlu pengurangan PB' : 'semua cukup', { nf: NF0, vfc: kur.length ? 'FFB91C1C' : 'FF15803D' });
    tile(ws, 4, tc[2][0], tc[2][1], 'TOTAL KEKURANGAN', tk, 'pcs/ctn sesuai satuan PB', { nf: NF0, vfc: tk ? 'FFB91C1C' : 'FF15803D' });
    putM(ws, 8, 1, 8, nc, 'Bila stok kurang, stok dibagi proporsional sesuai kontribusi sales tiap cabang (maksimal sebesar PB cabang itu; cabang tanpa sales dibagi sesuai PB). JATAH = rekomendasi stok untuk cabang, KURANGI (angka merah dalam kurung) = PB yang perlu dikurangi dari PB final cabang.', { sz: 10, fc: W.MU, wrap: true, h: 'left' });
    ws.getRow(8).height = 28;
    const R0 = 10, H = { b: true, sz: 10.5, fc: W.WH, bg: IND, bd: 'FF4F46E5', h: 'right', wrap: true };
    put(ws, R0, 1, 'DESKRIPSI', Object.assign({}, H, { h: 'left' })); put(ws, R0, 2, lbl, H); put(ws, R0, 3, 'TOTAL PB', H); put(ws, R0, 4, 'SELISIH', H); put(ws, R0, 5, 'STATUS', Object.assign({}, H, { h: 'center' }));
    const F = { name: W.FNT, size: 11 };
    sc.forEach((c, ci) => put(ws, R0, 6 + ci, { richText: [{ text: String(c.nama).toUpperCase() + '\n', font: Object.assign({}, F, { bold: true, size: 10.5, color: { argb: W.WH } }) }, { text: 'PB \u2192 JATAH', font: Object.assign({}, F, { size: 9, color: { argb: W.WH } }) }] }, H));
    ws.getRow(R0).height = 30;
    items.forEach((i, ri) => {
      const r = R0 + 1 + ri, bad = i.sel < 0, zb = ri % 2 ? 'FFFAFBFF' : W.WH, bdx = { bottom: bside(BD) }, o = e => Object.assign({ bg: zb, bd: BD, bdx: bdx, fc: W.INK }, e);
      put(ws, r, 1, i.ds, o());
      put(ws, r, 2, i.stock, o({ h: 'right', nf: NF0 })); put(ws, r, 3, i.pb, o({ h: 'right', nf: NF0 }));
      put(ws, r, 4, i.sel, o({ b: true, h: 'right', nf: NFSEL, fc: bad ? 'FFB91C1C' : 'FF15803D' }));
      put(ws, r, 5, bad ? 'KURANG' : 'CUKUP', o({ b: true, sz: 10, h: 'center', bg: bad ? 'FFFEE2E2' : 'FFDCFCE7', fc: bad ? 'FFB91C1C' : 'FF15803D' }));
      sc.forEach((c, ci) => {
        const pb = i.pbc[ci], j = i.jat[ci], kr = pb - j;
        if (!pb) { put(ws, r, 6 + ci, '-', o({ h: 'right', fc: W.MU2 })); return; }
        const rt = [{ text: fid(pb) + ' \u2192 ', font: Object.assign({}, F, { color: { argb: W.INK } }) }, { text: fid(j), font: Object.assign({}, F, { bold: true, color: { argb: W.INK } }) }];
        if (kr > 0) rt.push({ text: ' (\u2212' + fid(kr) + ')', font: Object.assign({}, F, { bold: true, color: { argb: 'FFB91C1C' } }) });
        put(ws, r, 6 + ci, { richText: rt }, o({ h: 'right' }));
      });
      ws.getRow(r).height = 17;
    });
    return ws;
  }

  // ---------- PB Titipan: ikut TONASE per zona saja (tidak mengurangi stok). Tabel & fungsi: migrasi-pb-titipan.sql ----------
  const cabEq = (a, b) => { const n = window.PBCAB ? window.PBCAB.norm : (v => String(v || '').trim().toUpperCase()); return n(a) === n(b); };
  async function withTitipan(R) {
    try {
      if (!R || !Array.isArray(R.zones) || !Array.isArray(R.dates) || !R.dates.length) return R;
      const mon = monIso(R.dates[0]), rows = await rpc('titipan_tonase', { p_minggu: mon });
      (rows || []).forEach(t => {
        const hit = R.zones.filter(z => !z.del && z.jd && monIso(z.jd) === mon && normK(z.zn) === normK(t.zona));
        const z = hit.find(x => cabEq(x.nama || x.cab, t.cabang)) || hit[0];
        if (z) { z.pb = (Number(z.pb) || 0) + Number(t.ctn || 0); z.tt = (z.tt || 0) + Number(t.ctn || 0); }
      });
    } catch (e) { /* migrasi-pb-titipan.sql belum dijalankan / gagal dibaca: tonase tanpa titipan */ }
    return R;
  }
  // ---------- Pemenuhan Selisih (migrasi-pemenuhan.sql): jenis FISIK dan SAMPLE (item sample) ikut TONASE zona; jenis NPB tidak ada barang di mobil ----------
  async function withPemenuhan(R) {
    try {
      if (!R || !Array.isArray(R.zones) || !Array.isArray(R.dates) || !R.dates.length) return R;
      const mon = monIso(R.dates[0]), rows = await rpc('pemenuhan_tonase', { p_minggu: mon });
      (rows || []).forEach(t => {
        const hit = R.zones.filter(z => !z.del && z.jd && monIso(z.jd) === mon && normK(z.zn) === normK(t.zona));
        const z = hit.find(x => cabEq(x.nama || x.cab, t.cabang)) || hit[0];
        if (z) { z.pb = (Number(z.pb) || 0) + Number(t.ctn || 0); z.pm = (z.pm || 0) + Number(t.ctn || 0); }
      });
    } catch (e) { /* migrasi-pemenuhan.sql belum dijalankan / gagal dibaca: tonase tanpa pemenuhan */ }
    return R;
  }
  // FISIK: qty ditambahkan ke baris FIX PB toko + item yang sama; NPB: qty FIX PB tetap, hanya KETR diisi (otomatis); toko + item tanpa baris -> baris baru di paling bawah
  async function mergePemenuhan(ob, rows) {
    const extra = [];
    try {
      if (!ob || !Array.isArray(ob.dates) || !ob.dates.length) return { rows: rows, extra: extra };
      const mon = monIso(ob.dates[0]);
      const q = await sb.from('pb_pemenuhan').select('kode,toko,cabang,zona,plu,deskripsi,qty,jenis').eq('minggu', mon).order('dibuat_at', { ascending: true });
      if (q.error || !(q.data || []).length) return { rows: rows, extra: extra };
      const g = {};   // gabung per toko + item
      q.data.forEach(p => { const k = String(p.kode).toUpperCase() + '|' + (String(p.plu || '').trim() || normK(p.deskripsi)); const o = g[k] || (g[k] = { p: p, fisik: 0, npb: 0, smp: 0 }); if (p.jenis === 'NPB') o.npb += Number(p.qty) || 0; else if (p.jenis === 'SAMPLE') o.smp += Number(p.qty) || 0; else o.fisik += Number(p.qty) || 0; });
      const fmt = v => Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 });
      const out = rows.map(r => Object.assign({}, r));
      Object.keys(g).forEach(k => {
        const o = g[k], p = o.p, kd = String(p.kode).toUpperCase();
        const ket = [o.fisik ? fmt(o.fisik) + ' CTN FISIK SAJA (+/-)' : '', o.npb ? fmt(o.npb) + ' CTN NPB (+/-)' : '', o.smp ? fmt(o.smp) + ' CTN ITEM SAMPLE' : ''].filter(Boolean).join(' · ');
        const pmF = !!(o.fisik || o.npb), smF = !!o.smp;
        const add = o.fisik + o.smp;   // NPB tidak ada barang di mobil: FIX PB tetap, hanya KETR yang bertambah
        const hit = out.find(r => !r.why && String(r.kode || '').toUpperCase() === kd && ((String(p.plu || '').trim() && String(r.plu || '').trim() === String(p.plu).trim()) || normK(r.ds) === normK(p.deskripsi)));
        if (hit) { hit.fn = (Number(hit.fn) || 0) + add; hit.ket = hit.ket ? hit.ket + ' · ' + ket : ket; if (pmF) hit.pm = true; if (smF) hit.sm = true; hit.pmq = (hit.pmq || 0) + o.fisik + o.npb; hit.smq = (hit.smq || 0) + o.smp; return; }
        const z = (ob.zones || []).filter(x => !x.del && x.jd && monIso(x.jd) === mon && normK(x.zn) === normK(p.zona));
        const zz = z.find(x => cabEq(x.nama || x.cab, p.cabang)) || z[0];
        extra.push({ kode: p.kode, toko: p.toko || '', plu: p.plu || '', ds: p.deskripsi, cab: String(p.cabang || '').toUpperCase(), jd: zz ? zz.jd : '', zn: p.zona || '', fn: add, ket: ket, pm: pmF, sm: smF, pmq: o.fisik + o.npb, smq: o.smp });
      });
      return { rows: out, extra: extra };
    } catch (e) { return { rows: rows, extra: [] }; }
  }
  // baris titipan untuk sheet FIX PB (paling bawah) pada minggu kirim yang sama dengan Download Master
  async function titipanRows(ob) {
    try {
      if (!ob || !Array.isArray(ob.dates) || !ob.dates.length) return [];
      const cf = await sb.from('settings').select('value').eq('key', 'titipan_cfg').maybeSingle();
      if (cf && cf.data && cf.data.value && cf.data.value.master === false) return [];   // Setting > PB Titipan: tidak ikut Download Master
      const mon = monIso(ob.dates[0]);
      const q = await sb.from('pb_titipan').select('kode,penerima,cabang,zona,ket,pb_titipan_item(plu,deskripsi,qty)').eq('minggu', mon).order('dibuat_at', { ascending: true });
      if (q.error) return [];
      const out = [];
      (q.data || []).forEach(t => {
        const hit = (ob.zones || []).filter(z => !z.del && z.jd && monIso(z.jd) === mon && normK(z.zn) === normK(t.zona));
        const z = hit.find(x => cabEq(x.nama || x.cab, t.cabang)) || hit[0];
        (t.pb_titipan_item || []).forEach(i => out.push({ kode: t.kode || '', toko: t.penerima, plu: i.plu || '', ds: i.deskripsi, cab: String(t.cabang || '').toUpperCase(), jd: z ? z.jd : '', zn: t.zona, fn: Number(i.qty) || 0, ket: t.ket || 'PB TITIPAN' }));
      });
      return out;
    } catch (e) { return []; }
  }

  async function buildMasterBook(d, jw, who, today) {
    const EJ = await loadExcelJS(), wb = new EJ.Workbook(), ob = d.outbound || {};
    // Download Master kini hanya berisi sheet PB (sheet JADWAL, SIMULASI OUTBOUND, PB PER CABANG, STOCK-DC VS PB, PERLU REVISI dihilangkan)
    const pm = await mergePemenuhan(ob, d.rows || []);   // Pemenuhan Selisih: FISIK / NPB masuk baris toko + item yang sama
    // "TURUN SESUAI TOKO" tidak perlu ditulis di Master: KETR dikosongkan sehingga barisnya juga tidak diblok warna (keterangan lain pada baris yang sama tetap ada)
    const tanpaSesuai = x => Object.assign({}, x, { ket: String(x.ket == null ? '' : x.ket).split('·').map(t => t.trim()).filter(t => t && t.toUpperCase().replace(/\s+/g, ' ') !== 'TURUN SESUAI TOKO').join(' · ') });
    const b = await buildRekapBook({ names: d.names, rows: pm.rows.map(tanpaSesuai), titipan: (await titipanRows(ob)).concat(pm.extra).map(tanpaSesuai) }, true, wb, { sheetName: 'PB', noRevisi: true });   // hanya sheet PB (+ PB TITIPAN di baris paling bawah)
    return { wb: wb, bad: b.bad };
  }

  // ---------- Jadwal Kirim: gabungan data langsung (database) + arsip beku (padanan getJadwal lama) ----------
  const normK = s => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const monIso = iso => {
    const p = String(iso).split('-').map(Number), dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    return dt.toISOString().slice(0, 10);
  };
  const todayJkt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  function slotOf(cm) {
    const list = Object.keys(cm).map(k => cm[k]).sort((a, b) => a.m - b.m), slots = [], used = {};
    list.forEach(c => { if (c.m > 0 && !slots[c.m - 1]) { slots[c.m - 1] = c; used[c.k] = 1; } });
    list.forEach(c => { if (used[c.k]) return; let i = 0; while (slots[i]) i++; slots[i] = c; });
    const arr = [];
    for (let i = 0; i < slots.length; i++) arr.push(slots[i] ? { k: slots[i].k, z: slots[i].z, n: slots[i].n, np: slots[i].np, pb: slots[i].pb } : null);
    return arr;
  }
  function mergeJadwal(live, arc, today, atur) {
    const curMon = monIso(today);
    const A = { cells: {}, zset: {}, pbs: {} };
    (arc.rows || []).forEach(r => {
      const d = r[0], z = r[1], zk = normK(z);
      const c = ((A.cells[d] = A.cells[d] || {})[zk] = A.cells[d][zk] || { k: zk, z: z, m: Math.round(Number(r[2]) || 0), n: 0, np: 0, pb: 0 });
      A.zset[zk] = 1; c.n += Number(r[4]) || 0; c.np += Number(r[5]) || 0; c.pb += Number(r[6]) || 0;
    });
    (arc.pbs || []).forEach(r => { if (r[0] < curMon) return; const k = r[0] + '|' + normK(r[1]); (A.pbs[k] = A.pbs[k] || {})[String(r[2]).toUpperCase()] = Number(r[3]) || 0; });
    // sel dari data langsung (dijumlahkan semua CAB yang boleh dilihat pengguna)
    const lv = {};
    (live.days || []).forEach(dy => (dy.k || []).forEach((zk, idx) => {
      if (!zk) return;
      const ag = (live.agg || {})[zk] || {}, own = (live.zpbd || {})[zk] === dy.d;
      let n = 0, np = 0, pb = 0;
      Object.keys(ag).forEach(cab => { n += ag[cab].n; if (own) { np += ag[cab].np; pb += ag[cab].pb; } });
      (lv[dy.d] = lv[dy.d] || {})[zk] = { k: zk, z: (live.zlab || {})[zk] || zk, m: idx + 1, n: n, np: np, pb: pb };
    }));
    // minggu depan dst. = data langsung (nilai tidak turun ke 0 bila PB sudah dihapus); minggu berjalan & lewat = arsip beku
    const dates = {}, zset = {};
    Object.keys(A.cells).forEach(d => dates[d] = 1);
    Object.keys(lv).forEach(d => dates[d] = 1);
    const zch = live.zch || {};
    const days = Object.keys(dates).sort().map(d => {
      const arcD = A.cells[d] || {}, l = lv[d] || {}, future = monIso(d) > curMon, out = {};
      const keys = (future && lv[d]) ? Object.keys(l) : Object.keys(Object.assign({}, arcD, l));
      keys.forEach(zk => {
        const ch = zch[zk + '|' + monIso(d)];
        if (ch && ch !== d) return;   // zona sudah punya tanggal lain di minggu ini
        const a = arcD[zk], x = l[zk];
        if (future && x) out[zk] = { k: zk, z: x.z, m: x.m, n: x.n > 0 ? x.n : (a ? a.n : 0), np: x.np > 0 ? x.np : (a ? a.np : 0), pb: x.pb > 0 ? x.pb : (a ? a.pb : 0) };
        else out[zk] = a || x;
        zset[zk] = 1;
      });
      return { d: d, c: slotOf(out) };
    });
    const un = [];
    Object.keys(live.ztot || {}).forEach(zk => {
      const t = live.ztot[zk];
      if (!zset[zk] && !A.zset[zk] && (t[1] > 0 || t[2] > 0)) un.push(t);
    });
    un.sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'id', { numeric: true }));
    return applyDb({ today: today, updated: live.updated, sel: live.sel, days: days, pbs: A.pbs, zst: live.zst, zpbd: live.zpbd, unsched: un }, live);
  }

  // ---------- Atur jadwal dari halaman Jadwal Kirim: tanggal libur + geser zona ke hari lain ----------
  // Disimpan di tabel settings, key 'jadwal_atur' (hanya administrator yang boleh menulis, dijaga RLS).
  // Bentuk: { libur: [{d:'2026-11-28', ket:'...'}], geser: [{k:'S', z:'S', from:'2026-11-23', to:'2026-11-25', car:0, ket:''}] }
  // Jadwal dasar (hasil database) tidak diubah; pengaturan ini dipasang di atasnya setiap kali jadwal dimuat.
  const isoOk = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  function normAtur(v) {
    const o = { libur: [], geser: [] };
    if (!v || typeof v !== 'object') return o;
    (Array.isArray(v.libur) ? v.libur : []).forEach(l => { if (l && isoOk(l.d)) o.libur.push({ d: l.d, ket: String(l.ket || '').slice(0, 60) }); });
    (Array.isArray(v.geser) ? v.geser : []).forEach(g => {
      if (g && g.k && isoOk(g.from) && isoOk(g.to)) o.geser.push({ k: String(g.k), z: String(g.z || g.k), from: g.from, to: g.to, car: Math.max(0, Math.round(Number(g.car) || 0)), ket: String(g.ket || '').slice(0, 60) });
    });
    return o;
  }
  async function readAtur() {
    try {
      const { data } = await sb.from('settings').select('value').eq('key', 'jadwal_atur').maybeSingle();
      return normAtur(data && data.value);
    } catch (e) { return normAtur(null); }
  }
  function applyAtur(res, atur) {
    atur = normAtur(atur);
    res.atur = atur; res.libur = {}; res.moved = {}; res.orphans = [];
    atur.libur.forEach(l => { res.libur[l.d] = l.ket || ''; });
    if (!atur.geser.length) return res;
    const dm = {};
    res.days.forEach(x => { dm[x.d] = (x.c || []).slice(); });
    atur.geser.forEach(g => {
      const from = dm[g.from], i = from ? from.findIndex(c => c && c.k === g.k) : -1;
      if (i < 0) { res.orphans.push(g); return; }   // jadwal dasar sudah berubah: pengaturan ini tidak dipakai
      const cell = from[i]; from[i] = null;
      const to = (dm[g.to] = dm[g.to] || []);
      let sl = (g.car > 0 && !to[g.car - 1]) ? g.car - 1 : 0;
      if (!(g.car > 0 && !to[g.car - 1])) while (to[sl]) sl++;
      for (let j = 0; j < sl; j++) if (to[j] === undefined) to[j] = null;
      to[sl] = cell;
      res.moved[g.to + '|' + g.k] = { from: g.from, ket: g.ket || '' };
      if (res.zpbd && res.zpbd[g.k] === g.from) res.zpbd[g.k] = g.to;
      const pk = g.from + '|' + g.k;
      if (res.pbs && res.pbs[pk]) res.pbs[g.to + '|' + g.k] = res.pbs[pk];
    });
    res.days = Object.keys(dm).sort().map(d => {
      const a = dm[d], out = [];
      for (let i = 0; i < a.length; i++) out.push(a[i] || null);
      while (out.length && !out[out.length - 1]) out.pop();
      return { d: d, c: out };
    });
    return res;
  }

  // Perubahan jadwal (geser, hapus, libur, keterangan) sekarang dihitung di database (migrasi-jadwal.sql) dan sudah ada di data langsung.
  function applyDb(res, live) {
    res.atur = { v: Date.now() }; res.libur = Object.assign({}, live.libur || {}); res.moved = {}; res.orphans = []; res.hapus = live.hapus || [];
    Object.keys(live.ovr || {}).forEach(k => { const o = live.ovr[k]; if (o && o.from && o.from !== k.split('|')[0]) res.moved[k] = { from: o.from, ket: o.ket || '' }; });
    return res;
  }

  const belum = nama => () => Promise.reject(new Error('Fitur "' + nama + '" sedang dipindahkan ke Supabase dan belum aktif.'));

  const API = {
    async login(u, p) {
      u = String(u || '').trim().toLowerCase();
      if (!u) throw new Error('Masukkan NIK Anda.');
      const { error } = await sb.auth.signInWithPassword({ email: u + MAIL, password: String(p || '') });
      if (error) {
        if (error.code === 'user_banned' || /banned/i.test(error.message || ''))   // hanya muncul bila password benar
          throw new Error('Akun Anda belum aktif. Bila baru mendaftar, tunggu persetujuan administrator; bila sebelumnya aktif, hubungi administrator.');
        throw new Error('NIK atau password salah.');
      }
      const user = await me();
      return { token: 'sb', user: user, open: await isOpen() };
    },
    // ---- Daftar akun / lupa password (sebelum login) ----
    async opsiDaftar() { return (await rpcU('opsi_daftar')) || { cabs: [], bas: [] }; },
    async daftarAkun(f) {
      return rpcU('daftar_akun', { p_nik: f.nik, p_nama: f.nama, p_password: f.password, p_jabatan: f.jabatan, p_cab: f.cab || [], p_bas: f.bas || [] });
    },
    async mintaReset(nik) { await rpcU('minta_reset', { p_nik: nik }); return true; },
    // ---- Ganti password (sudah login): password lama diperiksa dulu ----
    async gantiPassword(token, lama, baru) {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error(SESI);
      const v = await sb.auth.signInWithPassword({ email: session.user.email, password: String(lama || '') });
      if (v.error) throw new Error('Password lama salah.');
      const x = await sb.auth.updateUser({ password: String(baru || '') });
      if (x.error) throw new Error(/different from the old/i.test(x.error.message || '') ? 'Password baru harus berbeda dari password lama.' : x.error.message);
      try { await sb.rpc('selesai_ganti_password'); } catch (e) { /* tidak fatal */ }
      return true;
    },
    // ---- Pengelola User (administrator) ----
    async userList() {
      const { data, error } = await sb.from('users')
        .select('id,username,nama,cab,aktif,status,jabatan,area_bas,minta_reset,wajib_ganti,dibuat,disetujui_oleh,disetujui_pada')
        .order('dibuat', { ascending: false });
      if (error) throw new Error(/column .* does not exist|42703/i.test((error.code || '') + (error.message || '')) ? 'MIGRASI' : error.message);
      return data || [];
    },
    async userSimpan(token, o) { return rpcU('admin_simpan_user', { p_id: o.id, p_nama: o.nama, p_jabatan: o.jabatan, p_cab: o.cab || [], p_bas: o.bas || [] }); },
    async userStatus(token, id, st) { return rpcU('admin_status_user', { p_id: id, p_status: st }); },
    async userReset(token, id, pw) { return rpcU('admin_reset_password', { p_id: id, p_password: pw || null }); },
    async userHapus(token, id) { return rpcU('admin_hapus_user', { p_id: id }); },
    async logout() { await sb.auth.signOut(); return true; },
    async getRevisi() {   // saklar "revisi PB berjalan" milik administrator
      const { data, error } = await sb.from('settings').select('value').eq('key', 'revisi_berjalan').maybeSingle();
      if (error) throw error;
      return { aktif: !!data && (data.value === true || data.value === 'true') };
    },
    async getStatus() { return { open: await isOpen() }; },
    async getPublicStatus() {   // status Input PB + teks pengumuman admin untuk kartu Pengumuman di layar login (boleh dibaca sebelum login)
      const a = await sb.rpc('info_login');
      if (!a.error && a.data && typeof a.data.open === 'boolean') return { open: a.data.open, teks: String(a.data.teks || ''), status: a.data.status || {} };
      const b = await sb.rpc('status_web');   // cadangan: migrasi lama (tanpa teks)
      if (b.error || typeof b.data !== 'boolean') throw new Error('Status belum tersedia');
      return { open: b.data, teks: '' };
    },
    async getData() { return rpc(window.PBMODE === 'run' ? 'get_data_berjalan' : 'get_data'); },
    async savePB(token, ed) {
      const p = (ed || []).map(e => ({ id: e.id || '', kode: e.kode, ds: e.ds, v: e.v, auto: !!e.auto }));
      const fn = window.PBMODE === 'run' ? 'simpan_berjalan' : 'simpan_pb';   // PB minggu berjalan ditulis ke History, bukan ke PB minggu depan
      for (let i = 0; i < p.length; i += 150) await rpc(fn, { p: p.slice(i, i + 150) });   // per batch agar tidak kena batas waktu query
      return true;
    },
    async setWebOpen(token, open) { await setSetting('web_open', !!open); return { open: !!open }; },
    async setDataUpd(token, iso) {
      if (!/^\d{4}-\d\d-\d\d$/.test(String(iso))) throw new Error('Tanggal tidak valid.');
      await setSetting('data_upd', iso); return true;
    },
    async setWeeks(token, list, auto) {
      await setSetting('week_mode', auto ? 'AUTO' : 'MANUAL');
      if (!auto) await setSetting('week_sel', list || []);
      return true;
    },
    async gantiData(token, tabel, rows, mode, tgl) {
      return rpc('ganti_data', { p_tabel: tabel, p: rows, p_mode: mode, p_tgl: tgl || null });
    },
    // ---- Kelola Data (administrator): tambah/perbarui, lihat, edit, hapus ----
    async upsertData(token, tabel, rows, tgl) { return rpc('upsert_data', { p_tabel: tabel, p: rows, p_tgl: tgl || null }); },
    async dataCount(token, o) {
      let q = sb.from(o.t).select('*', { count: 'exact', head: true });
      if (o.kode && o.kode.length && o.kodeCol) q = q.in(o.kodeCol, o.kode);
      const { count, error } = await q; if (error) throw err(error); return count || 0;
    },
    async dataList(token, o) {
      let q = sb.from(o.t).select(Array.from(new Set([o.pk].concat(o.cols))).join(','), { count: 'exact' });
      q = dataFilter(q, o);
      (o.order || []).forEach(c => { q = q.order(c, { ascending: true }); });
      q = q.order(o.pk, { ascending: true }).range(o.from, o.to);
      const { data, count, error } = await q; if (error) throw err(error);
      return { rows: data || [], total: count || 0 };
    },
    async dataSave(token, o) {
      const { data, error } = await sb.from(o.t).update(o.row).eq(o.pk, o.id).select(o.pk);
      if (error) throw new Error(/row-level security/i.test(error.message) ? 'Hanya administrator yang boleh mengubah data.' : error.message);
      if (!data || !data.length) throw new Error('Baris tidak ditemukan atau tidak boleh diubah.');
      return true;
    },
    async dataInsert(token, o) {
      const { error } = await sb.from(o.t).insert(o.row);
      if (error) throw new Error(/duplicate key|unique/i.test(error.message) ? 'Data dengan kunci yang sama sudah ada.' : /row-level security/i.test(error.message) ? 'Hanya administrator yang boleh menambah data.' : error.message);
      return true;
    },
    async dataDelete(token, o) {
      let n = 0;
      for (let i = 0; i < o.ids.length; i += 100) {
        const { data, error } = await sb.from(o.t).delete().in(o.pk, o.ids.slice(i, i + 100)).select(o.pk);
        if (error) throw err(error); n += (data || []).length;
      }
      return n;
    },
    async dataDeleteFilter(token, o) {
      let q = sb.from(o.t).delete({ count: 'exact' });
      const f = dataFilter(q, o, true);
      const { count, error } = await f; if (error) throw err(error); return count || 0;
    },
    async uploadCsvPB(token, rows) { return rpc('upload_csv_pb', { p: rows }); },
    async getManual() { return rpc('get_manual'); },
    async addManual(token, o) { await rpc('add_manual', { o: o }); return true; },
    async delManual(token, id) { await rpc('del_manual', { p_id: String(id) }); return true; },
    async updateManualGroup(token, o) { await rpc('update_manual_group', { o: o }); return true; },
    async daftarItem() { return rpc('daftar_item'); },     // migrasi-item-tambahan.sql
    async getItemAdmin() { return rpc('get_item_admin'); },
    async setManItems(token, list, news) { await rpc('set_man_items', { p_list: list || [], p_news: news || [] }); return true; },
    async getRekapCab(token, force) { return snap('rekap_cab', !!force, () => rpc('get_rekap_cab')); },
    async getBadPB() { return rpc('get_bad_pb'); },
    async getStatusBas() { return rpc('get_status_bas'); },   // migrasi-status-bas.sql
    async getZonaBas(zk) { return rpc('get_zona_bas', { p_zk: zk || [] }); },       // migrasi-zona-bas.sql
    async getItemBas() { return rpc('get_item_bas'); },       // migrasi-item-bas.sql
    async zonaCfgGet() { const { data } = await sb.from('settings').select('value').eq('key', 'zona_cfg').maybeSingle(); return (data && data.value) || {}; },
    async historyAuto() { return rpc('history_auto'); },                              // migrasi-history-pb.sql
    async getHistoryMinggu() { return rpc('get_history_minggu'); },
    async getHistory(minggu) { return rpc('get_history', { p_minggu: minggu }); },
    async historyRevisi(items) { return rpc('history_revisi', { p: items }); },
    async historySimpan(minggu) { return rpc('history_simpan', { p_minggu: minggu || null }); },
    async getJatahSaya() { return rpc('jatah_bas_saya'); },   // migrasi-kunci-jatah.sql
    async getZonaCab() { return rpc('get_zona_cab'); },       // migrasi-status-bas.sql
    async delCsvPB(token, cab) { await rpc('del_csv_pb', { p_cab: String(cab || '') }); return true; },
    async kosongkanPB(token) { return rpc('kosongkan_pb'); },
    async exportRekapCab(token, force) {
      const d = await rpc('export_rekap', { p_force: !!force });
      const b = await buildRekapBook(d);
      return { name: 'Alokasi Dough Per Toko ' + d.title + '.xlsx', b64: await toB64(b.wb), rows: b.good, bad: b.bad, partial: d.pend || [] };
    },
    async getJadwal(token, force) {
      if (force) { try { await rpc('snap_jadwal', { p_force: true }); } catch (e) { /* hanya admin yang mengarsipkan */ } }
      const r = await Promise.all([rpc('jadwal_live'), rpc('arsip_read')]);
      return mergeJadwal(r[0], r[1], todayJkt(), null);
    },
    async getPivotCab(token, force) {
      const r = await snap('pivot', !!force, () => rpc('get_pivot_cab', { p_force: !!force }));
      // item tidak aktif (tidak ada di master item = PLU kosong, dan total PB = 0) tidak ditampilkan; item aktif ber-PLU tetap tampil walau 0
      ['next', 'cur'].forEach(w => { if (r && r[w] && Array.isArray(r[w].items)) r[w].items = r[w].items.filter(it => keepPivotItem(it)); });
      return r;
    },
    async getStockPlan(token, force) { return snap('stock_plan', !!force, () => rpc('get_stock_plan', { p_force: !!force })); },
    async getOutbound(token, force, w) { const cur = w === 'cur'; return withPemenuhan(await withTitipan(await snap(cur ? 'outbound_cur' : 'outbound_next', !!force, () => rpc('get_outbound', { p_force: !!force, p_w: cur ? 'cur' : 'next' })))); },
    async exportMaster() {
      const d = await rpc('export_master'), today = todayJkt();
      const jw = null, who = '';
      // PLU & nama item mengacu ke Setting > Item (tabel stokdcf_item); dicocokkan lewat PLU, atau lewat nama yang spasinya sudah dirapikan
      try {
        const q = await sb.from('stokdcf_item').select('plu_dc,deskripsi');
        if (q.error) throw new Error(q.error.message);
        const nk = x => String(x == null ? '' : x).toUpperCase().replace(/\s+/g, ' ').trim(), byP = {}, byN = {};
        (q.data || []).forEach(i => { const m = { plu: String(i.plu_dc || '').trim(), ds: nk(i.deskripsi) }; if (m.plu) byP[m.plu] = m; if (m.ds) byN[m.ds] = m; });
        const fix = list => (list || []).forEach(it => {
          const m = byP[String(it.plu || '').trim()] || byN[nk(it.ds)];
          if (m) { if (m.plu) it.plu = m.plu; if (m.ds) it.ds = m.ds; }
        });
        fix((d.pivot || {}).items); fix((d.outbound || {}).items); fix((d.stock || {}).items); fix(d.rows);
      } catch (e) { /* tetap pakai PLU & nama bawaan export */ }
      try { if (d.outbound) { await withTitipan(d.outbound); await withPemenuhan(d.outbound); } } catch (e) { /* tonase tanpa titipan */ }   // PB PER ZONA ikut titipan
      const m = await buildMasterBook(d, jw, who, today);
      return { name: 'Alokasi Dough Per Toko ' + d.title + '.xlsx', b64: await toB64(m.wb), bad: m.bad };
    },
    // file Download Master disimpan per minggu agar History PB sama persis dengan hasil unduhan
    async historySimpanMaster(minggu) {
      const f = await API.exportMaster();
      await rpc('history_simpan_master', { p_minggu: minggu, p_file: f.b64 });
      return true;
    },
    async excelJS() { return loadExcelJS(); },   // dipakai Riwayat PB untuk menggabung beberapa minggu
    async getHistoryMaster(minggu) {
      const b64 = await rpc('get_history_master', { p_minggu: minggu });
      if (!b64) return null;
      const EJ = await loadExcelJS(), wb = new EJ.Workbook(), bin = atob(b64), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      await wb.xlsx.load(u8.buffer);
      const ws = wb.worksheets[0], rows = [];
      ws.eachRow({ includeEmpty: false }, row => {
        const c = [];
        for (let i = 1; i <= 9; i++) {
          const x = row.getCell(i), v = x.value, f = x.fill;
          c.push({ v: v instanceof Date ? v.toISOString().slice(0, 10) : v && typeof v === 'object' ? String(v.result != null ? v.result : '') : v == null ? '' : v,
            bg: f && f.fgColor && f.fgColor.argb ? '#' + f.fgColor.argb.slice(2) : '' });
        }
        rows.push(c);
      });
      return { b64: b64, rows: rows };
    },
    async getInfo() { return rpc('get_info'); },
    async daftarBas(token, items) { return rpc('daftar_bas', { p_items: items || [] }); },   // daftarkan BAS untuk toko baru (admin: semua; user: cabang sendiri)
    async getJadwalSheet() { return rpc('get_jadwal_sheet'); },
    async saveJadwalAtur(token, atur) {
      const a = normAtur(atur), lim = new Date(); lim.setDate(lim.getDate() - 45);
      const cut = lim.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
      a.libur = a.libur.filter(l => l.d >= cut); a.geser = a.geser.filter(g => g.to >= cut || g.from >= cut);   // buang yang sudah lama lewat
      await setSetting('jadwal_atur', a); return true;
    },
    async saveJadwalDates(token, edits) { await rpc('save_jadwal_dates', { p_edits: edits || [] }); return true; },
    async snapNow() { try { await rpc('snap_jadwal', { p_force: false }); } catch (e) { /* abaikan */ } return true; }   // tidak diperlukan lagi: data dihitung langsung di database
  };

  window.PBAPI = {
    sb: sb,
    call(fn, args, ok, fail) {
      (API[fn] || belum(fn))(...args).then(r => ok(r), e => fail(e));
    }
  };
})();
