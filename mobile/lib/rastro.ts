// Rastro do catálogo: o Android mata o app sem aviso quando a memória acaba (listas gigantes).
// Antes de montar o catálogo o app anota onde está; se na próxima abertura a anotação ainda existir,
// ele fechou no meio: avisa o painel (aba Erros do aparelho) e liga o modo leve para aquela lista.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aparelho } from './armazem';

const K = 'rastro_catalogo';
type Rastro = { lista: string; nome: string; etapa: string; itens: number; em: number };
let ultimo = 0;

export function anotar(r: Omit<Rastro, 'em'>, forcar = false) {
  const t = Date.now();
  if (!forcar && t - ultimo < 1500) return; // no máximo ~1 gravação a cada 1,5 s
  ultimo = t;
  AsyncStorage.setItem(K, JSON.stringify({ ...r, em: t })).catch(() => {});
}
export function limparRastro() { AsyncStorage.removeItem(K).catch(() => {}); }

export async function listaLeve(id: string | number): Promise<boolean> {
  return (await AsyncStorage.getItem(`leve_${id}`).catch(() => null)) === '1';
}

/** chamado ao abrir o app */
export async function conferirFechamento(site: string) {
  let r: Rastro | null = null;
  try { r = JSON.parse((await AsyncStorage.getItem(K)) || 'null'); } catch { r = null; }
  if (!r) return;
  await AsyncStorage.removeItem(K).catch(() => {});
  // fechou com muita coisa carregada (ou pela 2ª vez): modo leve para a lista
  const n = Number((await AsyncStorage.getItem(`fechou_${r.lista}`).catch(() => null)) || 0) + 1;
  await AsyncStorage.setItem(`fechou_${r.lista}`, String(n)).catch(() => {});
  const leve = r.itens >= 20000 || n >= 2;
  if (leve) await AsyncStorage.setItem(`leve_${r.lista}`, '1').catch(() => {});
  try {
    const a = await aparelho();
    const m = `App fechou montando o catálogo da lista "${r.nome}" (${r.etapa}, ${r.itens.toLocaleString('pt-BR')} itens).${leve ? ' Modo leve ligado para essa lista.' : ''}`;
    await fetch(`${site}/api/diag`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, events: [{ at: Math.floor(r.em / 1000), k: 'crash', m }] }) });
  } catch { /* sem internet: fica só o modo leve */ }
}
