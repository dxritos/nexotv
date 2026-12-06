// App de Windows (Electron): as mesmas telas rodando no PC. `window.nexo` vem do preload do desktop/.
import { Platform } from 'react-native';

type PontePC = {
  desktop: true;
  telaCheia: (ligar?: boolean) => Promise<boolean>;
  aoMudarTelaCheia: (cb: (v: boolean) => void) => () => void;
  mpvDisponivel: () => Promise<boolean>;
  mpv: (o: { url: string; titulo?: string; inicio?: number; legenda?: string }) => Promise<{ ok: boolean; pos?: number; dur?: number; erro?: string }>;
  versao: () => Promise<string>;
  gpu: () => Promise<{ decodificacao: string; composicao: string; placa: string }>;
  atualizacaoPendente?: () => Promise<boolean>;
  aoAtualizacaoPronta?: (cb: () => void) => () => void;
  aplicarAtualizacao?: () => Promise<void>;
};

export const pc: PontePC | null = Platform.OS === 'web' && typeof window !== 'undefined' && (window as any).nexo?.desktop ? (window as any).nexo : null;
export const ehPC = !!pc;

/** o <video> que o expo-video cria na web (para checar som/imagem que o Chromium não decodifica) */
export function videoDaTela(): HTMLVideoElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  return document.querySelector('video');
}

/** formatos que o Chromium não toca: vão direto para o player completo */
export const precisaMpv = (url: string) => /\.(ts|avi|wmv|flv|rmvb)(\?|$)/i.test(url);

/** na web o <video> não estica com left/right/top/bottom: precisa de largura e altura explícitas */
export const CHEIO = { width: '100%', height: '100%' } as const;

/** PC: abrir tudo direto no player completo (mpv), para quem tem o player embutido travando */
export function sempreMpv(): boolean { try { return !!pc && localStorage.getItem('pc_sempre_mpv') === '1'; } catch { return false; } }
export function definirSempreMpv(on: boolean) { try { localStorage.setItem('pc_sempre_mpv', on ? '1' : '0'); } catch { /* ok */ } }
