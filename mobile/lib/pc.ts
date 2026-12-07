// App de Windows (Electron): as mesmas telas rodando no PC. `window.nexo` vem do preload do desktop/.
import { Platform } from 'react-native';

type PontePC = {
  desktop: true;
  telaCheia: (ligar?: boolean) => Promise<boolean>;
  aoMudarTelaCheia: (cb: (v: boolean) => void) => () => void;
  mpvDisponivel: () => Promise<boolean>;
  mpv: (o: { url: string; titulo?: string; inicio?: number; legenda?: string }) => Promise<{ ok: boolean; pos?: number; dur?: number; erro?: string }>;
  versao: () => Promise<string>;
  dlPasta?: () => Promise<string>;
  dlIniciar?: (o: { id: string; url: string; destino: string }) => Promise<boolean>;
  dlPausar?: (id: string) => Promise<boolean>;
  dlCancelar?: (id: string, destino: string) => Promise<boolean>;
  dlExiste?: (destino: string) => Promise<boolean>;
  dlEspaco?: () => Promise<{ livre: number; total: number }>;
  aoEventoDownload?: (cb: (ev: { id: string; tipo: 'begin' | 'progress' | 'done' | 'error'; bytes?: number; total?: number; erro?: string }) => void) => () => void;
  gpu: () => Promise<{ decodificacao: string; composicao: string; placa: string }>;
  modoVideo?: () => Promise<string>;
  definirModoVideo?: (m: string) => Promise<boolean>;
  atualizacaoPendente?: () => Promise<boolean>;
  procurarAtualizacao?: () => Promise<'pronta' | 'nada'>;
  aoAtualizacaoPronta?: (cb: () => void) => () => void;
  aplicarAtualizacao?: () => Promise<void>;
};

export const pc: PontePC | null = Platform.OS === 'web' && typeof window !== 'undefined' && (window as any).nexo?.desktop ? (window as any).nexo : null;
export const ehPC = !!pc;

/** o <video> que o expo-video cria na web (para checar som/imagem que o Chromium não decodifica) */
export function videoDaTela(): HTMLVideoElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  // pode haver mais de um <video> (o da prévia do Ao vivo fica vazio na tela de trás): pega o que está tocando
  const vs = Array.from(document.querySelectorAll('video'));
  return vs.find((v) => v.currentSrc && v.videoWidth > 0) || vs.find((v) => v.currentSrc) || vs[0] || null;
}

/** formatos que o Chromium não toca: vão direto para o player completo */
export const precisaMpv = (url: string) => /\.(ts|avi|wmv|flv|rmvb)(\?|$)/i.test(url);

/** na web o <video> não estica com left/right/top/bottom: precisa de largura e altura explícitas */
export const CHEIO = { width: '100%', height: '100%' } as const;

/** PC: abrir tudo direto no player completo (mpv), para quem tem o player embutido travando */
export function sempreMpv(): boolean { try { return !!pc && localStorage.getItem('pc_sempre_mpv') === '1'; } catch { return false; } }
export function definirSempreMpv(on: boolean) { try { localStorage.setItem('pc_sempre_mpv', on ? '1' : '0'); } catch { /* ok */ } }

/** modos de vídeo do app de PC (desktop/main.js): o que funciona varia com a placa de vídeo */
export const MODOS_VIDEO = [
  { id: 'auto', nome: 'Automático', sub: 'Placa de vídeo, o mais rápido' },
  { id: 'processador', nome: 'Decodificar no processador', sub: 'Para placas que travam o vídeo' },
  { id: 'd3d9', nome: 'Compatível com placas antigas', sub: 'Intel HD 2000–4000 e drivers antigos' },
  { id: 'opengl', nome: 'OpenGL', sub: 'Alternativa se os outros travarem' },
  { id: 'semplaca', nome: 'Sem placa de vídeo', sub: 'Último recurso: tudo no processador' },
];
