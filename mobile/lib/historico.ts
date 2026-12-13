// Histórico que segue o TÍTULO, não a lista: progresso, assistidos e "Continuar assistindo" continuam
// valendo ao trocar de lista (o mesmo filme/série/episódio é achado pelo nome na lista nova).
// O que não existir na lista atual aparece em "Indisponíveis nesta lista" (capa + nome) e continua salvo.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Item, Lista, Posicao, Recente } from './armazem';

/** nome "limpo" para comparar entre listas: sem acento, ano, [4K], (DUB), pontuação… */
export function normTitulo(raw: string) {
  return String(raw || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ')
    .replace(/\s[-|–]\s.*$/, ' ')
    .replace(/\b(4k|uhd|fhd|full ?hd|hd|sd|1080p|720p|2160p|hevc|h\.?26[45]|dublado|dub|legendado|leg|dual|nacional|cinema|cam|hdr|multi)\b/g, ' ')
    .replace(/\b(19[2-9]\d|20[0-4]\d)\b/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
export const chaveFilme = (nome: string) => `f:${normTitulo(nome)}`;
export const chaveSerie = (nome: string) => `s:${normTitulo(nome)}`;
export const chaveCanal = (nome: string) => `c:${normTitulo(nome)}`;
export const chaveEp = (serie: string, t?: string, e?: string) => `${chaveSerie(serie)}:${Number(t) || 0}:${Number(e) || 0}`;
type FaixaLike = { tipo: 'live' | 'vod' | 'episode'; titulo: string; temporada?: string; episodio?: string };
export const chaveFaixa = (f: FaixaLike) => (f.tipo === 'live' ? chaveCanal(f.titulo) : f.tipo === 'vod' ? chaveFilme(f.titulo) : chaveEp(f.titulo, f.temporada, f.episodio));
/** chave do título inteiro (a série, não o episódio) — usada no "Continuar assistindo" */
export const chaveBase = (r: { item: Item; titulo: string }) => (r.item.tipo === 'live' ? chaveCanal(r.titulo) : r.item.tipo === 'vod' ? chaveFilme(r.titulo) : chaveSerie(r.titulo));

async function ler<T>(k: string, padrao: T): Promise<T> { try { const v = await AsyncStorage.getItem(k); return v == null ? padrao : JSON.parse(v); } catch { return padrao; } }
const gravar = (k: string, v: unknown) => AsyncStorage.setItem(k, JSON.stringify(v)).catch(() => {});

// ---------- progresso e assistidos por título ----------
export const posicoesG = () => ler<Record<string, Posicao>>('g_pos', {});
export const vistosG = () => ler<Record<string, 1>>('g_vistos', {});
export async function salvarPosicaoG(chave: string, pos: number, dur: number) {
  const m = await posicoesG();
  if (pos < 30 || (dur > 0 && dur - pos < 90)) delete m[chave]; else m[chave] = { pos, dur };
  await gravar('g_pos', m);
}
export async function marcarVistoG(chave: string) { const v = await vistosG(); if (!v[chave]) { v[chave] = 1; await gravar('g_vistos', v); } }
export async function definirVistosG(chaves: string[], on: boolean) {
  const [v, m] = await Promise.all([vistosG(), posicoesG()]);
  for (const c of chaves) { if (on) { v[c] = 1; delete m[c]; } else delete v[c]; }
  await Promise.all([gravar('g_vistos', v), on ? gravar('g_pos', m) : null]);
}
export async function restaurarPosicoesG(pos: Record<string, Posicao>) { await gravar('g_pos', { ...(await posicoesG()), ...pos }); }

// ---------- "Continuar assistindo" de todas as listas ----------
export type RecenteG = Recente & { base: string; origem: number; nomeLista: string };
export const recentesG = () => ler<RecenteG[]>('g_recentes', []);
export async function guardarRecenteG(lista: Lista, r: Recente) {
  const base = chaveBase(r);
  const outros = (await recentesG()).filter((x) => x.base !== base);
  await gravar('g_recentes', [{ ...r, base, origem: lista.id, nomeLista: lista.name }, ...outros].slice(0, 40));
}
export async function removerRecenteG(base: string) {
  const novo = (await recentesG()).filter((x) => x.base !== base);
  await gravar('g_recentes', novo);
  // lembra que foi tirado: o aparelho vinculado (lib/vinculo.ts) não traz de volta e tira de lá também
  const tirados = await ler<Record<string, number>>('g_removidos', {});
  tirados[base] = Date.now();
  await gravar('g_removidos', Object.fromEntries(Object.entries(tirados).sort((a, b) => b[1] - a[1]).slice(0, 200)));
  return novo;
}

/** 1ª vez: junta o "Continuar assistindo" que cada lista já tinha (e o progresso desses títulos) */
export async function migrarHistorico(listas: Lista[]) {
  if (await AsyncStorage.getItem('g_migrado')) return;
  const todos: RecenteG[] = [];
  const pos = await posicoesG();
  for (const l of listas) {
    const rec = await ler<Recente[]>(`l${l.id}_recentes`, []);
    const p = await ler<Record<string, Posicao>>(`l${l.id}_pos`, {});
    for (const r of rec) {
      todos.push({ ...r, base: chaveBase(r), origem: l.id, nomeLista: l.name });
      const k = r.item.tipo === 'series' ? chaveEp(r.titulo, r.temporada, r.episodio) : chaveBase(r);
      if (p[r.url] && !pos[k]) pos[k] = p[r.url];
    }
  }
  const vistos = new Set<string>();
  const unicos = todos.sort((a, b) => b.em - a.em).filter((r) => (vistos.has(r.base) ? false : (vistos.add(r.base), true))).slice(0, 40);
  await gravar('g_recentes', unicos);
  await gravar('g_pos', pos);
  await AsyncStorage.setItem('g_migrado', '1');
}

// ---------- favoritos e "Assistir depois" que seguem o título entre listas ----------
export type MarcaG = { base: string; item: Item; origem: number; em: number };
export type QualG = 'g_favs' | 'g_depois';
export const chaveItem = (it: Item) => (it.tipo === 'live' ? chaveCanal(it.nome) : it.tipo === 'vod' ? chaveFilme(it.nome) : chaveSerie(it.nome));
export const marcasG = (qual: QualG) => ler<MarcaG[]>(qual, []);
export async function temMarcaG(qual: QualG, it: Item) { const b = chaveItem(it); return (await marcasG(qual)).some((m) => m.base === b && m.item.tipo === it.tipo); }
export async function marcarG(qual: QualG, lista: number, it: Item, ligar: boolean) {
  const b = chaveItem(it);
  const resto = (await marcasG(qual)).filter((m) => !(m.base === b && m.item.tipo === it.tipo));
  await gravar(qual, ligar ? [{ base: b, item: it, origem: lista, em: Date.now() }, ...resto].slice(0, 300) : resto);
}
/** 1ª vez: junta os favoritos e o "Assistir depois" de todas as listas */
export async function migrarMarcas(listas: Lista[]) {
  if (await AsyncStorage.getItem('g_marcas_migrado')) return;
  for (const [qual, nomes] of [['g_favs', ['fav_live', 'fav_vod', 'fav_series']], ['g_depois', ['depois']]] as const) {
    const mapa = new Map<string, MarcaG>();
    for (const m of await marcasG(qual)) mapa.set(`${m.item.tipo}|${m.base}`, m);
    for (const l of listas) for (const n of nomes) for (const it of await ler<Item[]>(`l${l.id}_${n}`, [])) {
      const k = `${it.tipo}|${chaveItem(it)}`;
      if (!mapa.has(k)) mapa.set(k, { base: chaveItem(it), item: it, origem: l.id, em: 0 });
    }
    await gravar(qual, [...mapa.values()]);
  }
  await AsyncStorage.setItem('g_marcas_migrado', '1');
}
