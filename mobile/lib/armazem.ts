// Tudo que o app lembra no celular (AsyncStorage). Chaves por lista quando faz sentido.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { marcarG, temMarcaG } from './historico';
import { InteractionManager, Platform } from 'react-native';

async function ler<T>(k: string, padrao: T): Promise<T> {
  try {
    const v = await AsyncStorage.getItem(k);
    return v == null ? padrao : (JSON.parse(v) as T);
  } catch {
    return padrao;
  }
}
async function gravar(k: string, v: unknown) {
  try { await AsyncStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço: ignora */ }
}

// ---------- Aparelho (ID no formato de MAC + senha de 6 dígitos) ----------
export type Aparelho = { mac: string; key: string };
export async function aparelho(): Promise<Aparelho> {
  const salvo = await ler<Aparelho | null>('aparelho', null);
  if (salvo) return salvo;
  const hex = () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase();
  // 02 no começo = endereço "local" (nunca colide com MAC de TV de verdade)
  const mac = ['02', hex(), hex(), hex(), hex(), hex()].join(':');
  const key = String(100000 + Math.floor(Math.random() * 900000));
  const novo = { mac, key };
  await gravar('aparelho', novo);
  return novo;
}

// ---------- Listas ----------
export type Lista = { id: number; name: string; type: 'm3u' | 'xtream'; url: string; dns: string; user: string; pass: string; updatedAt?: number };
export const lerListas = () => ler<Lista[]>('listas', []);
export const gravarListas = (l: Lista[]) => gravar('listas', l);
export const lerListaAtual = () => ler<number | null>('lista_atual', null);
export const gravarListaAtual = (id: number) => gravar('lista_atual', id);

// ---------- Por lista: favoritos, continuar assistindo, posição, vistos ----------
export type Tipo = 'live' | 'vod' | 'series';
export type Item = { id: string; tipo: Tipo; nome: string; img: string; cat?: string; ext?: string; nota?: number; adicionado?: number; num?: number };

const k = (lista: number, nome: string) => `l${lista}_${nome}`;

export async function favoritos(lista: number, tipo: Tipo) {
  return ler<Item[]>(k(lista, `fav_${tipo}`), []);
}
/** favorito nesta lista OU (pelo título) em outra lista */
export async function ehFavorito(lista: number, it: Item) { return (await favoritos(lista, it.tipo)).some((x) => x.id === it.id) || temMarcaG('g_favs', it); }
export async function alternarFavorito(lista: number, it: Item) {
  const atual = await favoritos(lista, it.tipo);
  const tem = atual.some((x) => x.id === it.id) || (await temMarcaG('g_favs', it));
  await marcarG('g_favs', lista, it, !tem);
  const novo = tem ? atual.filter((x) => x.id !== it.id) : [it, ...atual].slice(0, 200);
  await gravar(k(lista, `fav_${it.tipo}`), novo);
  vibrar(tem ? 'leve' : 'media');
  return !tem;
}

export type Recente = { item: Item; titulo: string; sub?: string; url: string; serieId?: string; temporada?: string; episodio?: string; em: number };
export async function recentes(lista: number) {
  return ler<Recente[]>(k(lista, 'recentes'), []);
}
export async function guardarRecente(lista: number, r: Recente) {
  const chave = (x: Recente) => `${x.item.tipo}:${x.serieId || x.item.id}`;
  const atual = (await recentes(lista)).filter((x) => chave(x) !== chave(r));
  await gravar(k(lista, 'recentes'), [r, ...atual].slice(0, 20));
}

export async function removerRecente(lista: number, r: Recente) {
  const chave = (x: Recente) => `${x.item.tipo}:${x.serieId || x.item.id}`;
  const novo = (await recentes(lista)).filter((x) => chave(x) !== chave(r));
  await gravar(k(lista, 'recentes'), novo);
  return novo;
}

// ---------- Assistir depois (fila separada dos favoritos) ----------
export const depois = (lista: number) => ler<Item[]>(k(lista, 'depois'), []);
export async function naListaDepois(lista: number, it: Item) { return (await depois(lista)).some((x) => x.id === it.id && x.tipo === it.tipo) || temMarcaG('g_depois', it); }
export async function alternarDepois(lista: number, it: Item) {
  const atual = await depois(lista);
  const tem = atual.some((x) => x.id === it.id && x.tipo === it.tipo) || (await temMarcaG('g_depois', it));
  await marcarG('g_depois', lista, it, !tem);
  await gravar(k(lista, 'depois'), tem ? atual.filter((x) => !(x.id === it.id && x.tipo === it.tipo)) : [it, ...atual].slice(0, 200));
  vibrar(tem ? 'leve' : 'media');
  return !tem;
}


export type Posicao = { pos: number; dur: number };
export async function posicoes(lista: number) {
  return ler<Record<string, Posicao>>(k(lista, 'pos'), {});
}
export async function guardarPosicao(lista: number, url: string, pos: number, dur: number) {
  const mp = await posicoes(lista);
  if (pos < 30 || (dur > 0 && dur - pos < 90)) delete mp[url];
  else mp[url] = { pos, dur };
  await gravar(k(lista, 'pos'), mp);
}

export async function vistos(lista: number) {
  return ler<Record<string, 1>>(k(lista, 'vistos'), {});
}
export async function marcarVisto(lista: number, url: string) {
  const v = await vistos(lista);
  v[url] = 1;
  await gravar(k(lista, 'vistos'), v);
}
/** marca/desmarca vários de uma vez (menu do episódio); marcar também apaga o "onde parou" */
export async function definirVistos(lista: number, urls: string[], on: boolean) {
  const [v, mp] = await Promise.all([vistos(lista), posicoes(lista)]);
  for (const u of urls) { if (on) { v[u] = 1; delete mp[u]; } else delete v[u]; }
  await Promise.all([gravar(k(lista, 'vistos'), v), on ? gravar(k(lista, 'pos'), mp) : null]);
}
/** volta posições guardadas (desfazer) */
export async function restaurarPosicoes(lista: number, pos: Record<string, Posicao>) {
  const mp = await posicoes(lista);
  await gravar(k(lista, 'pos'), { ...mp, ...pos });
}

// ---------- Cache do catálogo (6 h) ----------
// Listas grandes (milhares de séries) passam de 2 MB: no Android isso não cabe no AsyncStorage
// (a leitura falha e o app baixava e processava tudo de novo, travando a tela). Agora fica em arquivo,
// e depois da primeira leitura fica na memória (trocar de aba não relê nada).
type Guardado<T> = { em: number; v: T };
const memoria = new Map<string, Guardado<any>>();
const buscando = new Map<string, Promise<any>>();
const PASTA_CACHE = FS.documentDirectory ? FS.documentDirectory + 'catalogo/' : '';
const usaArquivo = Platform.OS !== 'web' && !!PASTA_CACHE;
const arquivoCache = (chave: string) => PASTA_CACHE + chave.replace(/[^\w-]/g, '_') + '.json';

// itens de cada categoria ficam só no arquivo: na memória já fica o catálogo montado (evita guardar tudo em dobro)
const soArquivo = (chave: string) => usaArquivo && /_itens_\w+_c/.test(chave);
async function lerCache<T>(chave: string): Promise<Guardado<T> | null> {
  if (memoria.has(chave)) return memoria.get(chave)!;
  let g: Guardado<T> | null = null;
  if (usaArquivo) {
    try { g = JSON.parse(await FS.readAsStringAsync(arquivoCache(chave))); } catch { g = null; }
  } else g = await ler<Guardado<T> | null>(`c_${chave}`, null);
  if (g && !soArquivo(chave)) memoria.set(chave, g);
  return g;
}
async function gravarCache<T>(chave: string, g: Guardado<T>) {
  if (!soArquivo(chave)) memoria.set(chave, g);
  if (usaArquivo) {
    try {
      await FS.makeDirectoryAsync(PASTA_CACHE, { intermediates: true }).catch(() => {});
      await FS.writeAsStringAsync(arquivoCache(chave), JSON.stringify(g));
    } catch { /* sem espaço: fica só na memória */ }
  } else await gravar(`c_${chave}`, g);
}

export async function cache<T>(chave: string, horas: number, buscar: () => Promise<T>): Promise<T> {
  const c = await lerCache<T>(chave);
  const baixar = () => {
    // várias telas pedindo a mesma coisa ao mesmo tempo: busca uma vez só
    if (buscando.has(chave)) return buscando.get(chave)! as Promise<T>;
    const p = (async () => {
      try {
        const v = await buscar();
        await gravarCache(chave, { em: Date.now(), v });
        return v;
      } finally { buscando.delete(chave); }
    })();
    buscando.set(chave, p);
    return p;
  };
  if (!c) return baixar();
  // vencido: mostra o que já tem na hora e atualiza quieto, depois que a tela terminar de abrir
  if (Date.now() - c.em >= horas * 3600e3 && !buscando.has(chave)) {
    InteractionManager.runAfterInteractions(() => { baixar().catch(() => {}); });
  }
  return c.v;
}

/** catálogo já guardado (memória ou arquivo), sem baixar nada; null se nunca baixou */
export async function guardado<T>(chave: string): Promise<T | null> {
  const c = await lerCache<T>(chave);
  return c ? c.v : null;
}

export async function limparCatalogo() {
  memoria.clear();
  if (usaArquivo) await FS.deleteAsync(PASTA_CACHE, { idempotent: true }).catch(() => {});
  try { await AsyncStorage.multiRemove((await AsyncStorage.getAllKeys()).filter((x) => x.startsWith('c_'))); } catch { /* nada */ }
}

export async function preferencia<T>(nome: string, padrao: T) { return ler<T>(`pref_${nome}`, padrao); }
export async function gravarPreferencia(nome: string, v: unknown) { return gravar(`pref_${nome}`, v); }

// ---------- Preferências do app ----------
export type Audio = 'pt' | 'original' | 'auto';
export type Legenda = 'off' | 'pt' | 'auto';
export type Prefs = { autoProximo: boolean; ocultarAdulto: boolean; audio: Audio; legenda: Legenda; velocidade: number; avisarEpisodios: boolean };
const PREFS_PADRAO: Prefs = { autoProximo: true, ocultarAdulto: true, audio: 'pt', legenda: 'off', velocidade: 1, avisarEpisodios: true };
export const lerPrefs = async () => ({ ...PREFS_PADRAO, ...(await ler<Partial<Prefs>>('prefs', {})) });
// telas já abertas recarregam quando uma preferência muda (ex.: mostrar conteúdo adulto)
const ouvPrefs = new Set<() => void>();
export const avisarPrefs = () => ouvPrefs.forEach((f) => f());
export const gravarPrefs = async (p: Prefs) => { await gravar('prefs', p); avisarPrefs(); };
export function useVersaoPrefs() {
  const [v, setV] = useState(0);
  useEffect(() => { const f = () => setV((x) => x + 1); ouvPrefs.add(f); return () => { ouvPrefs.delete(f); }; }, []);
  return v;
}

// Vibração curta de confirmação (favoritar, gestos, downloads)
export function vibrar(forca: 'leve' | 'media' | 'ok' = 'leve') {
  if (Platform.OS === 'web') return;
  const f = forca === 'ok' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.impactAsync(forca === 'media' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
  f.catch(() => {});
}
