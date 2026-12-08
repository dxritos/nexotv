// Cor principal da capa (para o fundo dos detalhes no app). Lê só a cor média de cada bloco 8×8 do JPEG
// (o coeficiente DC), sem decodificar a imagem inteira: rápido e suficiente para achar a cor dominante.
// Aceita JPEG sequencial e progressivo (usa a 1ª passada, que já traz a cor média). Qualquer erro: ''.

/** cor dominante (#rrggbb) de uma capa; '' se não der (fora do ar, não é JPEG, capa cinza/preta) */
export async function corDaCapa(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return '';
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > 600000) return '';
    const px = blocosJpeg(buf);
    return px ? dominante(px) : '';
  } catch { return ''; }
}

/** cores médias dos blocos 8×8 (lista de [r, g, b]) ou null */
export function blocosJpeg(d) {
  if (d[0] !== 0xff || d[1] !== 0xd8) return null;
  const qt = [], dc = [], ac = [];
  let frame = null, prog = false, dri = 0, p = 2;
  const u16 = (i) => (d[i] << 8) | d[i + 1];
  while (p + 4 <= d.length) {
    if (d[p] !== 0xff) { p++; continue; }
    const m = d[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { p += 2; continue; }
    if (m === 0xd9) break;
    const len = u16(p + 2), ini = p + 4, fim = p + 2 + len;
    if (m === 0xdb) { // tabelas de quantização: só o 1º valor (o do DC) importa
      for (let i = ini; i < fim;) { const pq = d[i] >> 4, tq = d[i] & 15; qt[tq] = pq ? u16(i + 1) : d[i + 1]; i += 1 + 64 * (pq ? 2 : 1); }
    } else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      prog = m === 0xc2;
      const comps = [];
      for (let i = 0; i < d[ini + 5]; i++) { const o = ini + 6 + i * 3; comps.push({ id: d[o], h: d[o + 1] >> 4, v: d[o + 1] & 15, tq: d[o + 2] }); }
      frame = { alt: u16(ini + 1), larg: u16(ini + 3), comps };
      const hmax = Math.max(...comps.map((c) => c.h)), vmax = Math.max(...comps.map((c) => c.v));
      frame.hmax = hmax; frame.vmax = vmax;
      frame.mx = Math.ceil(frame.larg / (8 * hmax)); frame.my = Math.ceil(frame.alt / (8 * vmax));
      for (const c of comps) {
        c.bl = Math.ceil(Math.ceil((frame.larg * c.h) / hmax) / 8); c.ba = Math.ceil(Math.ceil((frame.alt * c.v) / vmax) / 8);
        c.w = frame.mx * c.h; c.dc = new Float32Array(c.w * frame.my * c.v); c.ok = false;
      }
      if (!frame.larg || !frame.alt || frame.larg * frame.alt > 4e6) return null;
    } else if (m === 0xc4) { // tabelas de Huffman
      for (let i = ini; i < fim;) {
        const tc = d[i] >> 4, th = d[i] & 15, cont = d.subarray(i + 1, i + 17);
        const n = cont.reduce((a, b) => a + b, 0);
        (tc ? ac : dc)[th] = huff(cont, d.subarray(i + 17, i + 17 + n));
        i += 17 + n;
      }
    } else if (m === 0xdd) dri = u16(ini);
    else if (m === 0xda) {
      if (!frame) return null;
      const ns = d[ini], sc = [];
      for (let i = 0; i < ns; i++) { const c = frame.comps.find((x) => x.id === d[ini + 1 + i * 2]); if (!c) return null; sc.push({ c, td: d[ini + 2 + i * 2] >> 4, ta: d[ini + 2 + i * 2] & 15 }); }
      const o = ini + 1 + ns * 2, ss = d[o], ah = d[o + 2] >> 4, al = d[o + 2] & 15;
      const fimDados = varrer(d, fim, frame, sc, prog, ss, ah, al, dri, dc, ac);
      if (frame.comps.every((c) => c.ok)) break; // já tem a cor média de todas as componentes
      p = fimDados; continue;
    }
    p = fim;
  }
  if (!frame || !frame.comps.every((c) => c.ok) || ![1, 3].includes(frame.comps.length)) return null;
  // DC → valor médio do bloco: DC × Q / 8 + 128
  const [Y, Cb, Cr] = frame.comps;
  const val = (c, x, y) => c.dc[y * c.w + x] * (qt[c.tq] || 1) / 8 + 128;
  const px = [];
  for (let y = 0; y < Y.ba; y++) for (let x = 0; x < Y.bl; x++) {
    const l = val(Y, x, y);
    if (!Cb) { px.push([l, l, l]); continue; }
    const cx = (k) => Math.min(k.bl - 1, Math.floor((x * k.h) / Y.h)), cy = (k) => Math.min(k.ba - 1, Math.floor((y * k.v) / Y.v));
    const b = val(Cb, cx(Cb), cy(Cb)) - 128, r = val(Cr, cx(Cr), cy(Cr)) - 128;
    px.push([l + 1.402 * r, l - 0.344136 * b - 0.714136 * r, l + 1.772 * b].map((v) => Math.max(0, Math.min(255, v))));
  }
  return px;
}

/** Huffman canônico: devolve um decodificador (lê bit a bit) */
function huff(cont, simb) {
  const max = new Int32Array(18).fill(-1), min = new Int32Array(17), ptr = new Int32Array(17);
  let code = 0, k = 0;
  for (let l = 1; l <= 16; l++) {
    ptr[l] = k; min[l] = code;
    code += cont[l - 1]; k += cont[l - 1];
    if (cont[l - 1]) max[l] = code - 1;
    code <<= 1;
  }
  return (bit) => { let c = 0; for (let l = 1; l <= 16; l++) { c = (c << 1) | bit(); if (c <= max[l] && max[l] >= 0) return simb[ptr[l] + c - min[l]]; } return 0; };
}

/** lê os dados de uma passada (scan) guardando o DC de cada bloco; devolve onde os dados terminam */
function varrer(d, p, frame, sc, prog, ss, ah, al, dri, dcT, acT) {
  let buf = 0, n = 0, parou = false;
  const bit = () => {
    if (!n) {
      if (parou || p >= d.length) return 0;
      const b = d[p];
      if (b === 0xff) { if (d[p + 1] === 0) p += 2; else { parou = true; return 0; } } else p++;
      buf = b; n = 8;
    }
    n--; return (buf >> n) & 1;
  };
  const ler = (s) => { let v = 0; for (let i = 0; i < s; i++) v = (v << 1) | bit(); return v; };
  const ext = (s) => { if (!s) return 0; const v = ler(s); return v < 1 << (s - 1) ? v - (1 << s) + 1 : v; };
  const soDc = prog && ss === 0 && ah === 0; // 1ª passada do DC no progressivo
  const usar = !prog || soDc;
  if (usar) {
    const pred = sc.map(() => 0);
    const bloco = (k, x, y) => {
      const { c } = sc[k], D = dcT[sc[k].td];
      if (!D) return;
      pred[k] += ext(D(bit));
      if (y < frame.my * c.v && x < c.w) c.dc[y * c.w + x] = prog ? pred[k] * (1 << al) : pred[k];
      if (prog) return;
      const A = acT[sc[k].ta];
      if (!A) return;
      for (let i = 1; i < 64;) { const rs = A(bit), r = rs >> 4, s = rs & 15; if (!s) { if (r !== 15) break; i += 16; } else { i += r; ler(s); i++; } }
    };
    const restart = () => { n = 0; parou = false; if (d[p] === 0xff && d[p + 1] >= 0xd0 && d[p + 1] <= 0xd7) p += 2; pred.fill(0); };
    let cont = 0;
    if (sc.length === 1) {
      const { c } = sc[0];
      for (let y = 0; y < c.ba; y++) for (let x = 0; x < c.bl; x++) { if (dri && cont && cont % dri === 0) restart(); bloco(0, x, y); cont++; }
    } else {
      for (let my = 0; my < frame.my; my++) for (let mx = 0; mx < frame.mx; mx++) {
        if (dri && cont && cont % dri === 0) restart();
        sc.forEach((s, k) => { for (let v = 0; v < s.c.v; v++) for (let h = 0; h < s.c.h; h++) bloco(k, mx * s.c.h + h, my * s.c.v + v); });
        cont++;
      }
    }
    sc.forEach((s) => { s.c.ok = true; });
  }
  // fim dos dados: próximo marcador que não seja enchimento (FF00) nem reinício (RSTn)
  for (let i = usar ? Math.max(0, p - 2) : p; i + 1 < d.length; i++) if (d[i] === 0xff && d[i + 1] !== 0 && !(d[i + 1] >= 0xd0 && d[i + 1] <= 0xd7) && d[i + 1] !== 0xff) return i;
  return d.length;
}

/** cor dominante: agrupa por matiz, pesando as cores vivas; capa quase toda cinza/preta → '' */
export function dominante(px) {
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let total = 0;
  for (const [r, g, b] of px) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
    if (v < 0.15 || s < 0.25) continue;
    let h = 0;
    if (mx === r) h = ((g - b) / (mx - mn) + 6) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
    const w = s * v, bin = bins[Math.floor(h * 2) % 12];
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w; total += w;
  }
  if (total < px.length * 0.04) return '';
  const m = bins.reduce((a, b) => (b.w > a.w ? b : a));
  const hex = (x) => Math.round(x / m.w).toString(16).padStart(2, '0');
  return `#${hex(m.r)}${hex(m.g)}${hex(m.b)}`;
}
