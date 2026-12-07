// Downloads offline (filmes e episódios) pelo gerenciador de downloads do Android:
// notificação com barra de progresso, continua com o app minimizado/fechado, retoma sozinho quando a rede volta.
// Fila: um por vez (cada download usa uma conexão da lista). Quando um termina, o próximo começa sozinho;
// se o app estava fechado nessa hora, a fila anda assim que ele abre. Falhas tentam de novo automaticamente.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import type { Faixa } from './fila';
import { pc } from './pc';

export type Estado = 'fila' | 'baixando' | 'pausado' | 'pronto' | 'erro';
export type Download = Faixa & {
  id: string;
  lista: number;
  arquivo: string; // caminho no celular (sem file://)
  estado: Estado;
  bytes: number;
  total: number;
  erro?: string;
  tentativas?: number;
  criado: number;
};

const CHAVE = 'downloads';
const CHAVE_WIFI = 'downloads_wifi';
const MAX_TENTATIVAS = 3;
const nativo = Platform.OS === 'android' || Platform.OS === 'ios';
const noPC = !!pc?.dlIniciar; // app de Windows 1.3+: o Electron baixa (desktop/baixar.js)
const suportado = nativo || noPC;
type Tarefa = { state: string; begin: (f: (e: { expectedBytes: number }) => void) => Tarefa; progress: (f: (e: { bytesDownloaded: number; bytesTotal: number }) => void) => Tarefa; done: (f: (e: { bytesDownloaded: number }) => void) => Tarefa; error: (f: (e: { error: string }) => void) => Tarefa; start: () => void; pause: () => Promise<void>; resume: () => Promise<void>; stop: () => Promise<void> };
type Baixador = {
  setConfig: (c: any) => void; directories: { documents: string }; completeHandler: (id: string) => void;
  getExistingDownloadTasks: () => Promise<(Tarefa & { id: string; bytesDownloaded: number; bytesTotal: number })[]>;
  createDownloadTask: (o: { id: string; url: string; destination: string; [k: string]: any }) => Tarefa;
};

// PC: mesma interface da biblioteca do celular, por cima da ponte do Electron
function baixadorPC(): Baixador {
  const cbs = new Map<string, any>();
  pc!.aoEventoDownload!((ev) => {
    const c = cbs.get(ev.id); if (!c) return;
    if (ev.tipo === 'begin') c.begin?.({ expectedBytes: ev.total || 0 });
    else if (ev.tipo === 'progress') c.progress?.({ bytesDownloaded: ev.bytes || 0, bytesTotal: ev.total || 0 });
    else if (ev.tipo === 'done') { c.t.state = 'DONE'; c.done?.({ bytesDownloaded: ev.bytes || 0 }); }
    else { c.t.state = 'FAILED'; c.error?.({ error: ev.erro || '' }); }
  });
  const b: Baixador = {
    setConfig: () => {}, completeHandler: (id) => { cbs.delete(id); }, directories: { documents: '' },
    getExistingDownloadTasks: async () => [],
    createDownloadTask: ({ id, url, destination }) => {
      const c: any = {};
      const t: Tarefa = {
        state: 'PENDING',
        begin: (f) => { c.begin = f; return t; }, progress: (f) => { c.progress = f; return t; },
        done: (f) => { c.done = f; return t; }, error: (f) => { c.error = f; return t; },
        start: () => { t.state = 'DOWNLOADING'; pc!.dlIniciar!({ id, url, destino: destination }).then((ok) => { if (!ok) c.error?.({ error: 'inválido' }); }); },
        pause: async () => { t.state = 'PAUSED'; await pc!.dlPausar!(id); },
        resume: async () => { t.state = 'DOWNLOADING'; await pc!.dlIniciar!({ id, url, destino: destination }); }, // continua do .parte
        stop: async () => { t.state = 'STOPPED'; await pc!.dlCancelar!(id, destination); },
      };
      c.t = t; cbs.set(id, c);
      return t;
    },
  };
  pc!.dlPasta!().then((p) => { b.directories.documents = p; }).catch(() => {});
  return b;
}
// biblioteca nativa só existe no app instalado; no PC, a ponte do Electron; no navegador a tela é só prévia
const BD: Baixador | null = nativo ? (require('@kesha-antonov/react-native-background-downloader') as Baixador) : noPC ? baixadorPC() : null;

let itens: Download[] = [];
let carregado = false;
let soWifi = false; // padrão: baixa também nos dados móveis (dá pra limitar ao Wi-Fi na tela de Downloads)
let semWifi = false;
const tarefas = new Map<string, Tarefa>();
const ouvintes = new Set<() => void>();
let ultimoAviso = 0;
let ultimoSalvo = 0;

const avisar = (forcar = true) => {
  const agora = Date.now();
  if (!forcar && agora - ultimoAviso < 400) return;
  ultimoAviso = agora;
  ouvintes.forEach((f) => f());
};
const salvar = async () => { ultimoSalvo = Date.now(); try { await AsyncStorage.setItem(CHAVE, JSON.stringify(itens)); } catch { /* sem espaço */ } };
const idDe = (url: string) => { let h = 0; for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) | 0; return 'nx' + (h >>> 0).toString(36) + url.length.toString(36); };
const extDe = (f: Faixa) => {
  const e = (f.item.ext || f.url.split('?')[0].split('.').pop() || '').toLowerCase();
  return /^(mp4|mkv|avi|mov|m4v|ts|webm)$/.test(e) ? e : 'mp4';
};
const mudar = (id: string, m: Partial<Download>) => { itens = itens.map((d) => (d.id === id ? { ...d, ...m } : d)); };
const achar = (id: string) => itens.find((d) => d.id === id);
const apagarArquivo = (d?: Download) => d && (noPC ? pc!.dlCancelar!(d.id, d.arquivo).catch(() => {}) : FS.deleteAsync('file://' + d.arquivo, { idempotent: true }).catch(() => {}));

function configurar() {
  BD?.setConfig({
    allowsCellularAccess: !soWifi,
    maxParallelDownloads: 1,
    progressInterval: 1000,
    showNotificationsEnabled: true,
    showCompletionNotification: true,
    notificationsGrouping: {
      enabled: true,
      mode: 'individual',
      texts: {
        downloadTitle: 'Baixando', downloadStarting: 'Começando…', downloadProgress: 'Baixando… {progress}%',
        downloadPaused: 'Pausado', downloadFinished: 'Pronto para assistir sem internet',
        groupTitle: 'Downloads do NexoTV', groupText: (n: number) => (n === 1 ? '1 download' : `${n} downloads`),
      },
    },
  });
}

// liga os eventos de uma tarefa (nova ou reencontrada depois que o app reabriu)
function ligar(id: string, t: Tarefa) {
  tarefas.set(id, t);
  t.begin(({ expectedBytes }) => { if (expectedBytes > 0) mudar(id, { total: expectedBytes }); avisar(); })
    .progress(({ bytesDownloaded, bytesTotal }) => {
      mudar(id, { estado: 'baixando', bytes: bytesDownloaded, total: bytesTotal > 0 ? bytesTotal : achar(id)?.total || 0 });
      avisar(false);
      if (Date.now() - ultimoSalvo > 5000) salvar();
    })
    .done(({ bytesDownloaded }) => {
      BD?.completeHandler(id);
      tarefas.delete(id);
      mudar(id, { estado: 'pronto', bytes: bytesDownloaded, total: bytesDownloaded, erro: undefined, tentativas: 0 });
      avisar(); salvar(); processar();
    })
    .error(({ error }) => {
      BD?.completeHandler(id);
      tarefas.delete(id);
      const d = achar(id);
      if (!d) return processar();
      const n = (d.tentativas || 0) + 1;
      if (n < MAX_TENTATIVAS) {
        // tenta de novo sozinho daqui a pouco (servidor ocupado, conexão caiu…)
        mudar(id, { estado: 'fila', tentativas: n, bytes: 0 });
        setTimeout(processar, 8000);
      } else {
        mudar(id, { estado: 'erro', tentativas: 0, erro: /40[13]|429|forbidden|limit/i.test(error || '') ? 'O servidor recusou. Pode ser o limite de conexões da lista (feche-a em outro aparelho).' : 'Não deu para baixar. Toque para tentar de novo.' });
      }
      avisar(); salvar(); processar();
    });
}

let inicio: Promise<void> | null = null;
export function iniciarDownloads() { return (inicio ??= iniciar()); }
export const temProntos = () => itens.some((d) => d.estado === 'pronto');
async function iniciar() {
  if (carregado) return;
  carregado = true;
  try {
    itens = JSON.parse((await AsyncStorage.getItem(CHAVE)) || '[]');
    soWifi = JSON.parse((await AsyncStorage.getItem(CHAVE_WIFI)) || 'false');
  } catch { itens = []; }
  if (!BD) {
    // PC com o app antigo (sem downloads): avisa em vez de ficar "Na fila" para sempre
    if (pc) itens = itens.map((d) => (d.estado === 'pronto' ? d : { ...d, estado: 'erro' as Estado, erro: 'Instale a versão nova do app de PC (1.3) para baixar.' }));
    avisar(); return;
  }
  if (noPC) {
    BD.directories.documents = await pc!.dlPasta!().catch(() => '');
    // o que estava baixando quando o app fechou continua do ponto onde parou; itens criados antes da pasta
    // existir (app 1.2) ganham o caminho certo em Vídeos\NexoTV
    const pasta = BD.directories.documents;
    itens = itens.map((d) => {
      const nome = d.arquivo.split(/[\\/]/).pop() || `${d.id}.${extDe(d)}`;
      const arquivo = d.estado !== 'pronto' && pasta && !d.arquivo.startsWith(pasta) ? `${pasta}/${nome}` : d.arquivo;
      return { ...d, arquivo, ...(d.estado === 'baixando' || (d.estado === 'erro' && /1\.3/.test(d.erro || '')) ? { estado: 'fila' as Estado, erro: undefined, tentativas: 0 } : {}) };
    });
  }
  configurar();
  // reencontra o que o Android continuou baixando enquanto o app estava fechado
  try {
    const vivas = await BD.getExistingDownloadTasks();
    for (const t of vivas) {
      const d = achar(t.id);
      if (!d) { t.stop().catch(() => {}); continue; }
      if (t.state === 'DONE') { BD.completeHandler(t.id); mudar(t.id, { estado: 'pronto', bytes: t.bytesTotal || t.bytesDownloaded, total: t.bytesTotal || t.bytesDownloaded }); continue; }
      ligar(t.id, t);
      mudar(t.id, { estado: t.state === 'PAUSED' ? (d.estado === 'fila' ? 'fila' : 'pausado') : 'baixando', bytes: t.bytesDownloaded, total: t.bytesTotal || d.total });
    }
  } catch { /* sem tarefas */ }
  // o que estava "baixando" mas o Android perdeu volta pra fila
  itens = itens.map((d) => (d.estado === 'baixando' && !tarefas.has(d.id) ? { ...d, estado: 'fila' as Estado } : d));
  avisar(); salvar();
  try { if (!noPC) Network.addNetworkStateListener(() => { verificarWifi(); processar(); }); } catch { /* sem aviso de rede */ }
  verificarWifi();
  processar();
}

async function verificarWifi() {
  if (noPC) { semWifi = false; avisar(); return; } // computador: cabo/Wi-Fi, sem plano de dados
  try {
    const n = await Network.getNetworkStateAsync();
    semWifi = soWifi && !(n.type === Network.NetworkStateType.WIFI || n.type === Network.NetworkStateType.ETHERNET);
  } catch { semWifi = false; }
  avisar();
}

// anda a fila: se nada está baixando, começa (ou retoma) o próximo
function processar() {
  if (!BD) return;
  if (itens.some((d) => d.estado === 'baixando')) return;
  const prox = itens.filter((d) => d.estado === 'fila').sort((a, b) => a.criado - b.criado)[0];
  if (!prox) return;
  const existente = tarefas.get(prox.id);
  mudar(prox.id, { estado: 'baixando', erro: undefined });
  avisar(); salvar();
  if (existente && existente.state === 'PAUSED') {
    existente.resume().catch(() => { tarefas.delete(prox.id); mudar(prox.id, { estado: 'fila' }); processar(); });
    return;
  }
  try {
    const t = BD.createDownloadTask({
      id: prox.id,
      url: prox.url,
      destination: prox.arquivo,
      metadata: { nx: 1 },
      notificationTitle: prox.sub ? `${prox.titulo} · ${prox.sub.split(' · ').slice(0, 2).join('')}` : prox.titulo,
      groupId: prox.serieId ? `s${prox.serieId}` : 'filmes',
      groupName: prox.serieId ? prox.titulo : 'Filmes',
      maxRedirects: 5,
    });
    ligar(prox.id, t);
    t.start();
  } catch {
    mudar(prox.id, { estado: 'erro', erro: 'Não deu para começar o download.' });
    avisar(); salvar();
  }
}

// Android 13+: pede uma vez para mostrar a notificação com o progresso
let pediuAviso = false;
function pedirNotificacao() {
  if (pediuAviso || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  pediuAviso = true;
  PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as any).catch(() => {});
}

export function baixar(faixas: Faixa[], lista: number) {
  pedirNotificacao();
  let n = 0;
  for (const f of faixas) {
    if (f.tipo === 'live') continue;
    const id = idDe(f.url);
    const ja = achar(id);
    if (ja) { if (ja.estado === 'erro') mudar(id, { estado: 'fila', tentativas: 0 }); continue; }
    const pasta = BD ? BD.directories.documents : '';
    // PC com o app antigo (sem downloads): já mostra o porquê, em vez de ficar "Na fila"
    const semMotor = !!pc && !BD;
    itens.push({ ...f, id, lista, arquivo: `${pasta}/${id}.${extDe(f)}`, estado: semMotor ? 'erro' : 'fila', ...(semMotor ? { erro: 'Instale a versão nova do app de PC (1.3) para baixar.' } : {}), bytes: 0, total: 0, criado: Date.now() + n++ });
  }
  avisar(); salvar(); processar();
}

export async function pausar(id: string) {
  const t = tarefas.get(id);
  mudar(id, { estado: 'pausado' });
  avisar(); salvar();
  if (t) await t.pause().catch(() => {});
  processar(); // libera a vez para o próximo da fila
}
const frente = () => Math.min(...itens.filter((d) => d.estado === 'fila').map((d) => d.criado), Date.now());
export function retomar(id: string) {
  // volta pra fila na frente dos que ainda não começaram
  mudar(id, { estado: 'fila', erro: undefined, tentativas: 0, criado: frente() - 1 });
  avisar(); salvar(); processar();
}
/** passa um item da fila para a frente (o atual é pausado e continua logo depois) */
export async function baixarAgora(id: string) {
  const atual = itens.find((d) => d.estado === 'baixando');
  const f = frente();
  mudar(id, { estado: 'fila', criado: f - 2, erro: undefined, tentativas: 0 });
  if (atual && atual.id !== id) {
    const t = tarefas.get(atual.id);
    mudar(atual.id, { estado: 'fila', criado: f - 1 });
    if (t) await t.pause().catch(() => {});
  }
  avisar(); salvar(); processar();
}

export async function remover(id: string) {
  const d = achar(id);
  const t = tarefas.get(id);
  tarefas.delete(id);
  itens = itens.filter((x) => x.id !== id);
  avisar(); salvar();
  if (t) await t.stop().catch(() => {});
  await apagarArquivo(d);
  processar();
}
export async function removerVarios(ids: string[]) { for (const id of ids) await remover(id); }
export async function removerTodos() { await removerVarios(itens.map((d) => d.id)); }

export async function definirSoWifi(v: boolean) {
  const estavaEsperando = semWifi;
  soWifi = v;
  await AsyncStorage.setItem(CHAVE_WIFI, JSON.stringify(v)).catch(() => {});
  configurar();
  // liberou os dados móveis: o download parado esperando Wi-Fi recomeça já com a regra nova
  if (!v && estavaEsperando) {
    for (const d of itens.filter((x) => x.estado === 'baixando' || x.estado === 'pausado')) {
      const t = tarefas.get(d.id);
      tarefas.delete(d.id);
      if (t) await t.stop().catch(() => {});
      if (d.estado === 'baixando') mudar(d.id, { estado: 'fila', bytes: 0 });
    }
    salvar();
  }
  await verificarWifi();
  avisar();
  processar();
}

/** arquivo local de uma URL já baixada (o player toca daqui, sem internet) */
export function arquivoDe(url: string) {
  const d = itens.find((x) => x.url === url && x.estado === 'pronto');
  if (!d) return undefined;
  // PC: servido pelo próprio app (protocolo app://), que dá conta de avançar/voltar no vídeo
  if (noPC) return `app://nexo/_baixados/${encodeURIComponent(d.arquivo.split(/[\\/]/).pop() || '')}`;
  return 'file://' + d.arquivo;
}
export async function espaco() {
  if (noPC) return pc!.dlEspaco!().catch(() => ({ livre: 0, total: 0 }));
  if (!suportado) return { livre: 0, total: 0 };
  const [livre, total] = await Promise.all([FS.getFreeDiskStorageAsync().catch(() => 0), FS.getTotalDiskCapacityAsync().catch(() => 0)]);
  return { livre, total };
}

export function useDownloads() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1); ouvintes.add(f); return () => { ouvintes.delete(f); }; }, []);
  const fila = itens.filter((d) => d.estado === 'fila').sort((a, b) => a.criado - b.criado);
  return { itens, soWifi, semWifi, suportado, fila, usado: itens.reduce((s, d) => s + (d.bytes || 0), 0) };
}
export function useDownload(url: string) {
  const { itens: todos, semWifi: sw, fila } = useDownloads();
  const d = todos.find((x) => x.url === url);
  const posFila = d?.estado === 'fila' ? fila.findIndex((x) => x.id === d.id) + 1 : 0;
  return { d, semWifi: sw, posFila };
}

export const tamanho = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(0, Math.round(b / 1e6))} MB`);
export const pct = (d: Download) => (d.total > 0 ? Math.min(100, Math.floor((d.bytes / d.total) * 100)) : 0);
