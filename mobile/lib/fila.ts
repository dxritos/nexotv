// O que o player vai tocar (fica em memória: listas de episódios/canais são grandes demais para a URL).
import type { Item } from './armazem';

export type Faixa = {
  url: string;
  titulo: string;   // nome do filme/série/canal
  sub?: string;     // "T1 · E2 · Nome do episódio" ou categoria do canal
  tipo: 'live' | 'vod' | 'episode';
  item: Item;
  serieId?: string;
  temporada?: string;
  episodio?: string;
  img?: string;
  sinopse?: string; // episódio: para a lista do player
  dur?: number;     // episódio: duração em segundos (do servidor)
  ultimoDaSerie?: boolean; // último episódio da última temporada: ao terminar, a série sai do "Continuar assistindo"
};
let fila: Faixa[] = [];
let pos = 0;
export function tocar(faixas: Faixa[], indice: number) { fila = faixas; pos = indice; }
export const atual = () => fila[pos];
export const proxima = () => fila[pos + 1];
export const anterior = () => fila[pos - 1];
export const todas = () => fila;
export const indice = () => pos;
export function avancar(d: number) { pos = Math.max(0, Math.min(fila.length - 1, pos + d)); return fila[pos]; }
export function irPara(i: number) { pos = Math.max(0, Math.min(fila.length - 1, i)); return fila[pos]; }
