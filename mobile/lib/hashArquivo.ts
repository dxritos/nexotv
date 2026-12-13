// "Impressão digital" do arquivo de vídeo (hash do OpenSubtitles): tamanho + soma dos primeiros e últimos 64 KB.
// Com ela o site acha a legenda feita para ESTE arquivo (sincronizada do começo ao fim).
// Baixa só 2 pedaços de 64 KB, direto do servidor da lista (o link com usuário/senha nunca sai do aparelho).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logAviso } from './log';

const BLOCO = 65536;
const CHAVE = 'hash_arquivos';
let memo: Record<string, { h: string; t: number } | 0> | null = null;

async function mapa() {
  if (!memo) { try { memo = JSON.parse((await AsyncStorage.getItem(CHAVE)) || '{}'); } catch { memo = {}; } }
  return memo!;
}

// pedaço do arquivo por Range; se o servidor ignorar o Range (mandaria o vídeo inteiro), cancela na hora
function pedaco(url: string, ini: number, fim: number, ms: number): Promise<{ dados: ArrayBuffer; total: number }> {
  return new Promise((ok, falha) => {
    const x = new XMLHttpRequest();
    const t = setTimeout(() => { x.abort(); falha(new Error('tempo esgotado')); }, ms);
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.setRequestHeader('Range', `bytes=${ini}-${fim}`);
    x.onreadystatechange = () => {
      if (x.readyState === 2 && x.status !== 206) { clearTimeout(t); x.abort(); falha(new Error(`servidor não aceita pedaços (${x.status || 'sem resposta'})`)); }
      if (x.readyState === 4 && x.status === 206) {
        clearTimeout(t);
        const total = Number(/\/(\d+)\s*$/.exec(x.getResponseHeader('Content-Range') || '')?.[1] || 0);
        ok({ dados: x.response as ArrayBuffer, total });
      }
    };
    x.onerror = () => { clearTimeout(t); falha(new Error('sem conexão')); };
    x.send();
  });
}

// soma de inteiros de 64 bits (little-endian) em duas metades de 32 bits, módulo 2^64
function somar(acc: [number, number], buf: ArrayBuffer) {
  const v = new DataView(buf);
  let [lo, hi] = acc;
  for (let i = 0; i + 8 <= v.byteLength; i += 8) {
    lo += v.getUint32(i, true);
    hi += v.getUint32(i + 4, true) + Math.floor(lo / 4294967296);
    lo >>>= 0; hi >>>= 0;
  }
  return [lo, hi] as [number, number];
}

/** hash do arquivo (16 hex) ou '' (servidor não aceita pedaços / sem resposta). Fica guardado por link. */
export async function hashDoArquivo(url: string, ms = 2500): Promise<string> {
  const m = await mapa();
  const g = m[url];
  if (g) return g.h;
  if (g === 0) return '';
  try {
    const a = await pedaco(url, 0, BLOCO - 1, ms);
    if (!a.total || a.total < BLOCO * 2) throw new Error('arquivo pequeno ou sem tamanho');
    const b = await pedaco(url, a.total - BLOCO, a.total - 1, ms);
    let acc: [number, number] = [a.total >>> 0, Math.floor(a.total / 4294967296) >>> 0];
    acc = somar(acc, a.dados); acc = somar(acc, b.dados);
    const h = acc[1].toString(16).padStart(8, '0') + acc[0].toString(16).padStart(8, '0');
    m[url] = { h, t: a.total };
    guardar();
    return h;
  } catch (e: any) {
    // servidor que não aceita pedaços: não tenta de novo neste link (evita atrasar toda abertura); falha de rede tenta na próxima
    if (/não aceita|pequeno/.test(String(e?.message))) { m[url] = 0; guardar(); }
    logAviso('legenda', `Impressão digital do arquivo indisponível: ${e?.message || e}`);
    return '';
  }
}
export async function tamanhoDoArquivo(url: string) { const g = (await mapa())[url]; return g ? g.t : 0; }
/** só o que já foi calculado (com o vídeo tocando, não abre outra conexão com o servidor da lista) */
export async function hashGuardado(url: string) { const g = (await mapa())[url]; return g ? g.h : ''; }

function guardar() {
  const m = memo || {};
  const ks = Object.keys(m);
  if (ks.length > 600) for (const k of ks.slice(0, ks.length - 600)) delete m[k];
  AsyncStorage.setItem(CHAVE, JSON.stringify(m)).catch(() => {});
}
