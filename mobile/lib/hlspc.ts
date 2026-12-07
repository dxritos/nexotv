// PC: canais/vídeos .m3u8 tocados pelo hls.js (baixa os pedaços adiantado, como o VLC) em vez do leitor de HLS
// do próprio Chromium, que no Windows chegava a ~5 quadros/s com listas IPTV.
import { ehPC } from './pc';

export const usaHlsJs = (url?: string) => ehPC && !!url && /\.m3u8(\?|$)/i.test(url);

/** o <video> de um VideoView do expo-video na web */
export const videoDoRef = (ref: any): HTMLVideoElement | null => ref?.current?.nativeRef?.current || null;

export type Hls = { destroy: () => void };

// o hls.js vem num arquivo à parte (só o PC baixa); um carregamento só, mesmo com dois players pedindo juntos
let carregando: Promise<any> | null = null;
function pegarHls(): Promise<any> {
  if (!carregando) {
    // no export web do Expo o 1º import às vezes chega antes do arquivo à parte terminar de carregar: tenta de novo
    carregando = (async () => {
      for (let i = 0; ; i++) {
        try { return (await import('hls.js')).default; } catch (e) { if (i >= 5) throw e; await new Promise((r) => setTimeout(r, 300)); }
      }
    })();
    carregando.catch(() => { carregando = null; });
  }
  return carregando;
}

/** liga o hls.js ao <video>; devolve o controle (para soltar ao trocar de canal/sair) */
export async function anexarHls(video: HTMLVideoElement, url: string, aoFalhar: (detalhe: string) => void): Promise<Hls | null> {
  const HlsJs = await pegarHls();
  if (!HlsJs.isSupported()) { video.src = url; video.play().catch(() => {}); return null; }
  const h = new HlsJs({
    enableWorker: true,
    maxBufferLength: 30, maxMaxBufferLength: 60, backBufferLength: 30, // ~30 s de folga baixados à frente
    liveSyncDurationCount: 3,
    manifestLoadingMaxRetry: 4, levelLoadingMaxRetry: 4, fragLoadingMaxRetry: 6,
  });
  let tentou = 0;
  h.on(HlsJs.Events.ERROR, (_e: unknown, d: any) => {
    if (!d?.fatal) return;
    if (tentou < 3 && d.type === HlsJs.ErrorTypes.NETWORK_ERROR) { tentou++; h.startLoad(); return; }
    if (tentou < 3 && d.type === HlsJs.ErrorTypes.MEDIA_ERROR) { tentou++; h.recoverMediaError(); return; }
    aoFalhar(String(d.details || d.type || 'erro'));
  });
  h.on(HlsJs.Events.MANIFEST_PARSED, () => { video.play().catch(() => {}); });
  h.loadSource(url);
  h.attachMedia(video);
  return h;
}

/** um hls.js por player: trocar de canal solta o anterior (e ignora um que ainda estava ligando) */
export function controleHls() {
  let h: Hls | null = null, gen = 0;
  const soltar = () => { gen++; try { h?.destroy(); } catch { /* ok */ } h = null; };
  const ligar = async (pegarVideo: () => HTMLVideoElement | null, url: string, aoFalhar: (d: string) => void) => {
    soltar();
    const g = gen;
    let v = pegarVideo();
    for (let i = 0; !v && i < 30; i++) { await new Promise((r) => setTimeout(r, 100)); if (g !== gen) return; v = pegarVideo(); }
    if (!v || g !== gen) return;
    const novo = await anexarHls(v, url, aoFalhar);
    if (g !== gen) { novo?.destroy(); return; }
    h = novo;
  };
  return { ligar, soltar };
}
