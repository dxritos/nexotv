// Rastro do catálogo: o Android mata o app sem aviso quando a memória acaba (listas gigantes).
// Antes de montar o catálogo o app anota onde está; se na próxima abertura a anotação ainda existir,
// ele fechou no meio: avisa o painel (aba Erros do aparelho) e liga o modo leve para aquela lista.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { aparelho } from './armazem';

const K = 'rastro_catalogo';
type Rastro = { lista: string; nome: string; etapa: string; itens: number; em: number };
let ultimo = 0;

// sair do app (trocar de app, minimizar, fechar pelo multitarefa) não é travamento: só conta o que fecha
// com o app na frente. Sem isso, fechar o app no meio da montagem ligava o modo leve à toa.
let ouvindo = false;
export function anotar(r: Omit<Rastro, 'em'>, forcar = false) {
  if (!ouvindo) { ouvindo = true; AppState.addEventListener('change', (st) => { if (st !== 'active') limparRastro(); }); }
  if (AppState.currentState && AppState.currentState !== 'active') return;
  const t = Date.now();
  if (!forcar && t - ultimo < 1500) return; // no máximo ~1 gravação a cada 1,5 s
  ultimo = t;
  AsyncStorage.setItem(K, JSON.stringify({ ...r, em: t })).catch(() => {});
}
export function limparRastro() { AsyncStorage.removeItem(K).catch(() => {}); }

const LEVE_DIAS = 3;
/** modo leve (sem as fileiras do catálogo) vale por 3 dias e depois tenta de novo; o antigo ("1", sem data) não vale mais */
export async function listaLeve(id: string | number): Promise<boolean> {
  const v = Number((await AsyncStorage.getItem(`leve_${id}`).catch(() => null)) || 0);
  return v > 1e12 && Date.now() - v < LEVE_DIAS * 86400e3;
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
  if (leve) await AsyncStorage.setItem(`leve_${r.lista}`, String(Date.now())).catch(() => {});
  try {
    const a = await aparelho();
    const m = `App fechou montando o catálogo da lista "${r.nome}" (${r.etapa}, ${r.itens.toLocaleString('pt-BR')} itens).${leve ? ' Modo leve ligado para essa lista.' : ''}`;
    await fetch(`${site}/api/diag`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, events: [{ at: Math.floor(r.em / 1000), k: 'crash', m }] }) });
  } catch { /* sem internet: fica só o modo leve */ }
}

/** manda um erro do app para o painel (aba Erros do aparelho) */
export async function enviarErro(site: string, m: string) {
  try {
    const a = await aparelho();
    await fetch(`${site}/api/diag`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, events: [{ at: Math.floor(Date.now() / 1000), k: 'crash', m: m.slice(0, 300) }] }) });
  } catch { /* sem internet */ }
}
/** antes de reiniciar o app para aplicar uma atualização: não é travamento */
export const antesDeReiniciar = () => AsyncStorage.removeItem(K).catch(() => {});
const resumo = (e: any) => `${String(e?.message || e)} | ${String(e?.stack || '').split('\n').slice(0, 3).map((x) => x.replace(/@.*$/, '').trim()).filter(Boolean).join(' < ')}`;

// erro fora da tela (ex.: em um timer): guarda e tenta mandar antes do app fechar; o que não deu vai na próxima abertura
export function capturarErros(site: string) {
  const EU = (globalThis as any).ErrorUtils;
  if (!EU?.setGlobalHandler) return;
  const antes = EU.getGlobalHandler?.();
  EU.setGlobalHandler((e: any, fatal?: boolean) => {
    const m = `App ${fatal ? 'fechou' : 'teve um erro'}: ${resumo(e)}`;
    AsyncStorage.setItem('erro_pendente', m).catch(() => {});
    enviarErro(site, m).then(() => AsyncStorage.removeItem('erro_pendente').catch(() => {}));
    if (fatal) setTimeout(() => antes?.(e, fatal), 1200); else antes?.(e, fatal);
  });
  AsyncStorage.getItem('erro_pendente').then((m) => { if (m) enviarErro(site, m).then(() => AsyncStorage.removeItem('erro_pendente').catch(() => {})); }).catch(() => {});
}
export { resumo as resumoErro };
