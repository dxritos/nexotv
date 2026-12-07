// Aparelhos vinculados (celular ↔ computador): cada um manda o backup para o site (lib/nuvem.ts) e, a cada
// poucos minutos, junta aqui o histórico do outro — "Continuar assistindo", onde parou, assistidos, favoritos
// e "Assistir depois". Juntar, não substituir: nada que só existe aqui se perde.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { aparelho, lerListas, type Lista } from './armazem';
import { assinatura, fazerBackup } from './nuvem';
import { ehPC } from './pc';
import { SITE } from './site';

export type Vinculado = { mac: string; label: string; kind: string; visto: number; backupEm: number };
const semSync = Platform.OS === 'web' && !ehPC;

const ler = <T,>(txt: string | null | undefined, padrao: T): T => { try { return txt ? (JSON.parse(txt) as T) : padrao; } catch { return padrao; } };
/** chave do episódio (s:nome:T:E) → chave da série (s:nome); filme/canal ficam iguais */
const baseDe = (k: string) => (/^s:.*:\d+:\d+$/.test(k) ? k.replace(/:\d+:\d+$/, '') : k);

type Rec = { base?: string; url?: string; em: number };
function juntarRecentes<T extends Rec>(meus: T[], deles: T[], chave: (r: T) => string, max: number) {
  const m = new Map<string, T>();
  for (const r of [...meus, ...deles]) { const k = chave(r); const a = m.get(k); if (!a || (r.em || 0) >= (a.em || 0)) m.set(k, r); } // empate: o de lá (já com a lista certa daqui)
  return [...m.values()].sort((a, b) => (b.em || 0) - (a.em || 0)).slice(0, max);
}
/** posição: fica a do aparelho que viu aquele título por último; assistido lá → tira daqui também */
function juntarPos(meus: Record<string, any>, deles: Record<string, any>, emMeu: (k: string) => number, emDele: (k: string) => number, vistosDeles: Record<string, 1>) {
  const out = { ...meus };
  for (const [k, v] of Object.entries(deles)) if (!(k in out) || emDele(k) > emMeu(k)) out[k] = v;
  for (const k of Object.keys(out)) if (vistosDeles[k] && emDele(k) >= emMeu(k) && !(k in deles)) delete out[k];
  return out;
}
const uniao = (a: Record<string, 1>, b: Record<string, 1>) => ({ ...a, ...b });
function juntarMarcas(a: any[], b: any[], chave: (x: any) => string) {
  const m = new Map<string, any>(); for (const x of [...a, ...b]) if (x) m.set(chave(x), x); return [...m.values()]; // o de lá por cima (lista certa)
}

/** junta o backup de outro aparelho com o que existe aqui; devolve se mudou algo */
export async function juntarHistorico(dados: any, listas: Lista[]): Promise<boolean> {
  if (!dados || dados.app !== 'android') return false;
  const g = dados.global || {};
  const chaves = ['g_recentes', 'g_pos', 'g_vistos', 'g_favs', 'g_depois', 'g_removidos'];
  const aqui = Object.fromEntries(await AsyncStorage.multiGet(chaves));
  const pares: [string, string][] = [];

  // os itens do outro aparelho apontam para o número da lista DE LÁ: troca pelo da mesma lista aqui
  // (pelo nome, pela lista aberta lá ou, se aqui só tem uma, por ela) — senão o filtro de adulto e o "abrir" se perdem
  const porAss0 = new Map(listas.map((l) => [assinatura(l), l.id]));
  const porNome = new Map(listas.map((l) => [String(l.name || '').trim().toLowerCase(), l.id]));
  const idPadrao = (dados.listaAtual && porAss0.get(dados.listaAtual)) ?? (listas.length === 1 ? listas[0].id : undefined);
  const mapear = (x: any) => {
    const id = (x?.nomeLista && porNome.get(String(x.nomeLista).trim().toLowerCase())) ?? idPadrao;
    return id != null && x ? { ...x, origem: id } : x;
  };
  const rM = ler<any[]>(aqui.g_recentes, []), rD = ler<any[]>(g.g_recentes, []).map(mapear);
  const emM = new Map(rM.map((r) => [r.base, r.em || 0])), emD = new Map(rD.map((r) => [r.base, r.em || 0]));
  // tirados do "Continuar assistindo" em qualquer um dos dois: some dos dois (até ser visto de novo depois disso)
  const tirados: Record<string, number> = { ...ler<Record<string, number>>(aqui.g_removidos, {}) };
  for (const [b, t] of Object.entries(ler<Record<string, number>>(g.g_removidos, {}))) if (!tirados[b] || t > tirados[b]) tirados[b] = t;
  pares.push(['g_removidos', JSON.stringify(tirados)]);
  pares.push(['g_recentes', JSON.stringify(juntarRecentes(rM, rD, (r) => r.base || r.url || '', 40).filter((r) => !(tirados[r.base] >= (r.em || 0))))]);
  const vD = ler<Record<string, 1>>(g.g_vistos, {});
  pares.push(['g_pos', JSON.stringify(juntarPos(ler(aqui.g_pos, {}), ler(g.g_pos, {}), (k) => emM.get(baseDe(k)) || 0, (k) => emD.get(baseDe(k)) || 0, vD))]);
  pares.push(['g_vistos', JSON.stringify(uniao(ler(aqui.g_vistos, {}), vD))]);
  for (const q of ['g_favs', 'g_depois'] as const) pares.push([q, JSON.stringify(juntarMarcas(ler(aqui[q], []), ler<any[]>(g[q], []).map(mapear), (x) => `${x.base}|${x.item?.tipo}`))]);

  // por lista (mesmo servidor + usuário nos dois aparelhos)
  const porAss = new Map(listas.map((l) => [assinatura(l), l.id]));
  for (const [ass, o] of Object.entries((dados.porLista || {}) as Record<string, Record<string, string>>)) {
    const id = porAss.get(ass); if (id == null) continue;
    const k = (n: string) => `l${id}_${n}`;
    const loc = Object.fromEntries(await AsyncStorage.multiGet(['recentes', 'pos', 'vistos', 'fav_live', 'fav_vod', 'fav_series', 'depois'].map(k)));
    const lrM = ler<any[]>(loc[k('recentes')], []), lrD = ler<any[]>(o.recentes, []);
    const eM = new Map(lrM.map((r) => [r.url, r.em || 0])), eD = new Map(lrD.map((r) => [r.url, r.em || 0]));
    pares.push([k('recentes'), JSON.stringify(juntarRecentes(lrM, lrD, (r) => r.url || '', 30))]);
    const lvD = ler<Record<string, 1>>(o.vistos, {});
    pares.push([k('pos'), JSON.stringify(juntarPos(ler(loc[k('pos')], {}), ler(o.pos, {}), (u) => eM.get(u) || 0, (u) => eD.get(u) || 0, lvD))]);
    pares.push([k('vistos'), JSON.stringify(uniao(ler(loc[k('vistos')], {}), lvD))]);
    for (const f of ['fav_live', 'fav_vod', 'fav_series', 'depois']) if (o[f]) pares.push([k(f), JSON.stringify(juntarMarcas(ler(loc[k(f)], []), ler(o[f], []), (x) => `${x.tipo}|${x.id}`))]);
  }
  const antes = Object.fromEntries(await AsyncStorage.multiGet(pares.map(([c]) => c)));
  const mudou = pares.filter(([c, v]) => antes[c] !== v);
  if (mudou.length) await AsyncStorage.multiSet(mudou);
  return mudou.length > 0;
}

// ---------- site ----------
async function pedir(corpo?: object) {
  const a = await aparelho();
  if (corpo) {
    const r = await fetch(`${SITE}/api/vinculo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, ...corpo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
    return j;
  }
  const ja = ler<Record<string, string>>(await AsyncStorage.getItem('vinculo_hash2'), {});
  const r = await fetch(`${SITE}/api/vinculo?mac=${encodeURIComponent(a.mac)}&key=${a.key}&ja=${encodeURIComponent(Object.entries(ja).map(([m, h]) => `${m}=${h}`).join(','))}`);
  if (!r.ok) throw new Error(`Erro ${r.status}`);
  return r.json();
}

export async function vincular(outroMac: string, outroKey: string) {
  const j = await pedir({ outroMac: outroMac.trim().toUpperCase(), outroKey: outroKey.replace(/\D/g, '') });
  await AsyncStorage.removeItem('nuvem_em'); // manda o backup daqui já
  fazerBackup(true).catch(() => {});
  await sincronizar(true);
  return j.outro as { mac: string; label: string; kind: string };
}
export async function desvincular(mac: string) { await pedir({ desvincular: mac }); await sincronizar(true); }

let ouvintes: ((v: Vinculado[]) => void)[] = [];
export const aoMudarVinculos = (cb: (v: Vinculado[]) => void) => { ouvintes.push(cb); return () => { ouvintes = ouvintes.filter((x) => x !== cb); }; };
let ultimaLista: Vinculado[] = [];
export const vinculados = () => ultimaLista;

let rodando = false, ultimo = 0;
/** busca o histórico dos aparelhos vinculados e junta aqui (no máximo a cada 2 min, salvo "forcar") */
export async function sincronizar(forcar = false) {
  if (semSync || rodando || (!forcar && Date.now() - ultimo < 2 * 60e3)) return;
  rodando = true; ultimo = Date.now();
  try {
    const j = await pedir();
    const lista: Vinculado[] = (j.vinculados || []).map(({ data: _d, hash: _h, ...v }: any) => v);
    ultimaLista = lista; await AsyncStorage.setItem('vinculos', JSON.stringify(lista));
    ouvintes.forEach((cb) => cb(lista));
    const novos = (j.vinculados || []).filter((v: any) => v.data);
    if (novos.length) {
      const listas = await lerListas();
      const ja = ler<Record<string, string>>(await AsyncStorage.getItem('vinculo_hash2'), {});
      for (const v of novos) { try { await juntarHistorico(JSON.parse(v.data), listas); ja[v.mac] = v.hash; } catch { /* backup estranho: ignora */ } }
      await AsyncStorage.setItem('vinculo_hash2', JSON.stringify(ja));
    }
  } catch { /* sem internet: tenta depois */ }
  finally { rodando = false; }
}

let ligado = false;
/** com aparelho vinculado: manda o backup e busca o do outro ao abrir, a cada 5 min e ao voltar para o app */
export function ligarSincronia() {
  if (ligado || semSync) return;
  ligado = true;
  AsyncStorage.getItem('vinculos').then((t) => { ultimaLista = ler(t, []); ouvintes.forEach((cb) => cb(ultimaLista)); });
  const ciclo = () => { if (ultimaLista.length) fazerBackup(false, 4 * 60e3).catch(() => {}); sincronizar().catch(() => {}); };
  setTimeout(ciclo, 8000);
  setInterval(ciclo, 5 * 60e3);
  AppState.addEventListener('change', (st) => { if (st === 'active') sincronizar().catch(() => {}); if (st === 'background' && ultimaLista.length) fazerBackup(false, 60e3).catch(() => {}); });
}
