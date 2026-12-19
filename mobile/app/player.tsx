// Player com controles próprios (visual do NexoTV): tela cheia de verdade, controles que somem sozinhos,
// lista de canais/episódios por cima do vídeo, próximo episódio nos créditos.
// Gestos: arrastar na esquerda = brilho, na direita = volume, toque duplo = volta/avança 10 s.
// Ao minimizar o app vira janelinha (PiP) e o som continua com a tela apagada.
import { Ionicons } from '@expo/vector-icons';
import * as Brightness from 'expo-brightness';
import { getVolume, setVolume } from 'react-native-volume-manager';
import { LinearGradient } from 'expo-linear-gradient';
import * as NavigationBar from 'expo-navigation-bar';
import { router, useFocusEffect } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import { CHEIO } from '@/lib/pc';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, FlatList, PanResponder, ScrollView, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Barra from '@/components/Barra';
import { alternarFavorito, ehFavorito, favoritos, gravarPrefs, guardarPosicao, guardarRecente, lerPrefs, marcarVisto, posicoes, removerRecente, type Prefs } from '@/lib/armazem';
import { abrirMini, fecharMini, miniAtual } from '@/lib/mini';
import { chaveBase, chaveFaixa, guardarRecenteG, marcarVistoG, posicoesG, removerRecenteG, salvarPosicaoG } from '@/lib/historico';
import { useApp } from '@/lib/contexto';
import { arquivoDe } from '@/lib/downloads';
import { agoraEProximo, epgDe, hm } from '@/lib/epg';
import { atual, avancar, indice, irPara, proxima, todas, type Faixa } from '@/lib/fila';
import { status } from '@/lib/site';
import { avisoLimite } from '@/lib/xtream';
import { aoPerderTela, pegarTela, soltarTela } from '@/lib/telas';
import { atrasoEm, baixarLegenda, velocidadeMedida, buscarLegendas, comToque, encaixe, escolhaDe, falaEm, gravarEscolha, tempoLegenda, type Cue, type Escolha, type OpcaoLegenda } from '@/lib/legendas';
import { COR, FONTE, RAIO } from '@/lib/tema';
import { duracao, imgLeve } from '@/lib/formato';
import { marcasDo, pularAgora, type Marcas } from '@/lib/aberturas';
import { ehPC, pc, precisaMpv, sempreMpv, videoDaTela } from '@/lib/pc';
import { controleHls, usaHlsJs, videoDoRef } from '@/lib/hlspc';
import { logAviso, logErro, logInfo, semSenha } from '@/lib/log';
import { hashDoArquivo } from '@/lib/hashArquivo';
import { abrirSessao, amostra, dica, fecharSessao, sidAtual } from '@/lib/trechos';

const TENTATIVAS = 5;
const AJUSTES = [{ fit: 'contain', nome: 'Original' }, { fit: 'cover', nome: 'Preencher' }, { fit: 'fill', nome: 'Esticar' }] as const;
const tempo = (s: number) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
// toca do arquivo baixado quando existe (funciona sem internet); nome/capa vão para a notificação
const fonte = (f?: Faixa): VideoSource => (f ? { uri: arquivoDe(f.url) || f.url, metadata: { title: f.titulo, artist: f.sub, artwork: f.img || f.item.img || undefined } } : null);
const restamTxt = (s: number) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `Restam ${m} min` : `Restam ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}min`; };

// só um player grande por vez: se outro abrir por cima, este solta o vídeo (evita áudio duplicado)
let ativo = 0;

export default function Player() {
  const { lista } = useApp();
  const [faixa, setFaixa] = useState<Faixa | undefined>(atual());
  const [ui, setUi] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const carregandoRef = useRef(true);
  carregandoRef.current = carregando;
  const [msg, setMsg] = useState('');
  const [tocando, setTocando] = useState(true);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [arrasto, setArrasto] = useState<number | null>(null);
  const [ajuste, setAjuste] = useState(0);
  const [aviso, setAviso] = useState('');
  const [painel, setPainel] = useState<'' | 'lista' | 'legendas' | 'sinc' | 'vel'>('');
  // legenda da internet (SubDL): falas, ajuste de sincronia e resultados da busca
  const [legExt, setLegExt] = useState<{ id: string; nome: string; cues: Cue[] } | null>(null);
  const [atraso, setAtraso] = useState(0); // tempo do vídeo = escala × tempo da legenda + atraso
  const [escala, setEscala] = useState(1);
  const pontoSinc = useRef<{ c: number; v: number } | null>(null);
  const [guardada, setGuardada] = useState<Escolha | null>(null); // legenda desligada: a sincronia fica guardada para religar
  const pontos = useRef<[number, number][]>([]); // toques de sincronia desta legenda (guardados com a escolha)
  const [fala, setFala] = useState('');
  const [busca, setBusca] = useState<{ st: '' | 'buscando' | 'ok' | 'erro'; itens: OpcaoLegenda[]; erro?: string; baixando?: string; diag?: string; passo?: string }>({ st: '', itens: [] });
  const [cardProx, setCardProx] = useState<'' | 'mostrar' | 'fechado'>('');
  const [ignorados, setIgnorados] = useState<string[]>([]); // trechos de pular que o usuário dispensou (✕) neste episódio
  const [avisoPulo, setAvisoPulo] = useState<string>('');
  const avisoPuloT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [marcas, setMarcas] = useState<Marcas | null>(null); // abertura/resumo/créditos do episódio (TheIntroDB)
  const trilhasLogadas = useRef('');
  const prontoUrl = useRef(''); // vídeo que já abriu (readyToPlay) nesta faixa
  const trocouEm = useRef(0);
  const ultUrl = useRef('');
  const parado = useRef({ p: -1, desde: 0 });
  const pausouEm = useRef(0);
  const marcasRef = useRef<Marcas | null>(null); marcasRef.current = marcas;
  const [fav, setFav] = useState(false);
  const [autoProx, setAutoProx] = useState(true);
  const prefs = useRef<Prefs | null>(null);
  const [vel, setVel] = useState(1);
  const trilhasOk = useRef('');
  const legExtRef = useRef(false);
  const saindo = useRef(false); // minimizou/saiu: não tenta reconectar
  const [, setTick] = useState(0);
  const tentativas = useRef(0);
  const retomar = useRef(0);
  const ultimaBoa = useRef(0); // último ponto que tocou de verdade: a reconexão volta para ele (antes voltava ao início)
  const esconder = useRef<ReturnType<typeof setTimeout> | null>(null);
  const video = useRef<VideoView>(null);
  const [pip, setPip] = useState(false);
  const [gesto, setGesto] = useState<{ tipo: 'brilho' | 'volume'; v: number } | null>(null);
  const [busca2, setBusca2] = useState<{ de: number; para: number } | null>(null); // arrastar para os lados = avançar/voltar
  const [travado, setTravado] = useState(false); // tela bloqueada: ignora toques (só o cadeado)
  const [cadeado, setCadeado] = useState(false); // cadeado visível enquanto bloqueado
  const [dicaSinc, setDicaSinc] = useState(false); // depois de um salto grande com legenda: "ficou fora?"
  const [toque2, setToque2] = useState<'' | 'esq' | 'dir'>('');
  const [noMpv, setNoMpv] = useState(false); // PC: vídeo aberto no player completo (mpv)
  const noMpvRef = useRef(false);
  const [dicaMpv, setDicaMpv] = useState<'' | 'som' | 'imagem' | 'erro'>('');
  const jaAvisouMpv = useRef(false);
  const comecou = useRef(false); // web: o play() da criação se perde antes do <video> existir
  const [telaCheia, setTelaCheia] = useState(false);
  const [volApp, setVolApp] = useState<{ v: number; mudo: boolean }>(() => {
    if (!ehPC) return { v: 1, mudo: false };
    try { const x = JSON.parse(localStorage.getItem('pc_volume') || 'null'); if (x && typeof x.v === 'number') return x; } catch { /* ok */ }
    return { v: 1, mudo: false };
  });
  useEffect(() => { if (ehPC) { player.volume = volApp.v; player.muted = volApp.mudo; } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [diag, setDiag] = useState<string[] | null>(null); // PC: tecla I mostra quadros por segundo e a placa de vídeo
  const [rapido, setRapido] = useState(false); // segurando a tela: 2×
  const [toqueSoma, setToqueSoma] = useState(10); // toques seguidos somam: +10, +20, +30…
  const { width: larg, height: alt } = useWindowDimensions();

  // fonte inicial fixa: o mesmo player troca de vídeo com replace (não recria a cada canal/episódio)
  // PC + .m3u8: começa vazio e o hls.js liga no <video> logo depois (ver carregar)
  // filme/episódio da internet também começa vazio: o 1º vídeo passa por carregar(), que tira a impressão digital antes de abrir
  // (só no celular: no PC o navegador interno barra/demora o pedido direto ao servidor da lista e atrasava cada vídeo)
  const tiraHash = (f: Faixa) => Platform.OS !== 'web' && f.tipo !== 'live' && !arquivoDe(f.url);
  const vaiPorCarregar = (f?: Faixa | null) => !!f && !arquivoDe(f.url) && (usaHlsJs(f.url) || tiraHash(f));
  const [fonte0] = useState(() => { const f = atual(); return vaiPorCarregar(f) ? null : fonte(f); });
  const hls = useRef(controleHls()).current;
  const iniciado = useRef(false);
  const brilho = useRef(0.5);
  const volSistema = useRef(0.5); // volume do celular (o mesmo dos botões laterais)
  const player = useVideoPlayer(fonte0, (p) => {
    p.staysActiveInBackground = true;      // som continua com a tela apagada / app minimizado
    p.preservesPitch = true;               // 2× / 1,5×: só acelera, sem a voz ficar fina (no Android o padrão era mudar o tom)
    p.showNowPlayingNotification = true;   // controles na notificação e na tela de bloqueio
    p.play();
  });
  const live = faixa?.tipo === 'live';
  const carregar = (f: Faixa) => {
    prontoUrl.current = ''; trocouEm.current = Date.now(); dica('retomar');
    // outro vídeo (não reconexão): a última posição boa era do episódio anterior e faria o novo pular para o fim dele
    if (ultUrl.current !== f.url) { ultUrl.current = f.url; ultimaBoa.current = 0; }
    parado.current = { p: -1, desde: Date.now() };
    hls.soltar();
    if (usaHlsJs(f.url) && !arquivoDe(f.url)) {
      player.replace(null);
      hls.ligar(() => videoDoRef(video), f.url, (d) => {
        if (saindo.current) return;
        logErro('player', `HLS falhou (${d}): ${[f.titulo, f.sub].filter(Boolean).join(' · ')}`, { fonte: semSenha(f.url) });
        // PC: não abre mais o player completo sozinho (abria em tela cheia do nada): oferece no cartão
        setCarregando(false); setMsg(`Não foi possível reproduzir. ${d}`);
        if (pc) setDicaMpv('erro');
      });
      vigiar(f);
      return;
    }
    // solta o vídeo anterior antes de pedir o próximo: o servidor da lista (1 conexão) segurava o novo
    // enquanto a conexão do episódio anterior continuava aberta, e o player ficava carregando sem erro
    try { player.pause(); player.replace(null); } catch { /* ok */ }
    const v: any = videoDaTela();
    if (v) { try { v.removeAttribute('src'); v.load(); } catch { /* ok */ } }
    setTimeout(async () => {
      // 1ª vez neste vídeo: tira a "impressão digital" (2 pedaços de 64 KB) antes de abrir o vídeo,
      // porque o servidor da lista só aceita 1 conexão (depois de abrir, o pedido brigaria com o vídeo)
      if (tiraHash(f)) await hashDoArquivo(f.url).catch(() => '');
      if (saindo.current || atual()?.url !== f.url) return;
      player.replace(fonte(f)); player.play();
    }, 500);
    vigiar(f);
  };
  // vigia: vídeo que não carrega em 20 s (sem erro nenhum) conta como falha e reconecta
  const vigia = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ao fechar a tela o player é liberado: timers pendentes (status, trilhas, vigia, reconexão) não podem mais mexer nele
  useEffect(() => () => { saindo.current = true; if (vigia.current) clearTimeout(vigia.current); fecharSessao(); }, []);
  const vigiar = (f: Faixa) => {
    if (vigia.current) clearTimeout(vigia.current);
    vigia.current = setTimeout(() => {
      if (saindo.current || atual()?.url !== f.url || !carregandoRef.current) return;
      const nome = [f.titulo, f.sub].filter(Boolean).join(' · ');
      if (tentativas.current < TENTATIVAS) {
        tentativas.current += 1;
        logAviso('player', `Não carregou em 20 s, reconectando (tentativa ${tentativas.current} de ${TENTATIVAS}): ${nome}`, { fonte: semSenha(f.url) });
        if (f.tipo !== 'live' && ultimaBoa.current > 5) retomar.current = Math.max(retomar.current, ultimaBoa.current - 2);
        setMsg(`Demorando para carregar. Tentando de novo (${tentativas.current} de ${TENTATIVAS})…`);
        carregar(f);
      } else {
        logErro('player', `Não carregou depois de ${TENTATIVAS} tentativas: ${nome}`, { fonte: semSenha(f.url) });
        setCarregando(false); setMsg('O servidor da lista não está entregando este vídeo agora. Tente de novo em instantes.');
        if (pc) setDicaMpv('erro');
      }
    }, 20000);
  };
  useEffect(() => () => { if (vigia.current) clearTimeout(vigia.current); }, []);
  const meuId = useRef(0);
  // limite de telas da conta atingido: para o vídeo e explica (sem ficar reconectando)
  const negarTela = (m: string) => {
    tentativas.current = TENTATIVAS + 1;
    logAviso('telas', m);
    hls.soltar();
    try { player.pause(); player.replace(null); } catch { /* ok */ }
    setCarregando(false); setMsg(m);
  };
  useEffect(() => aoPerderTela((m) => { if (!saindo.current) negarTela(m); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // fechou o player (sem minimizar e sem outro player no lugar): libera a vaga
  useEffect(() => () => { if (ativo === meuId.current && !miniAtual()) soltarTela(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const abrirNoMpvRef = useRef<(() => void) | null>(null);
  useEffect(() => () => hls.soltar(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = ++ativo; meuId.current = id;
    const t = setInterval(() => {
      if (ativo !== id && !saindo.current) { saindo.current = true; hls.soltar(); try { player.pause(); player.replace(null); } catch { /* ok */ } }
    }, 500);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // voltou para este player depois de outro ter aberto por cima: ele já soltou o vídeo, então sai também
  useFocusEffect(useCallback(() => { if (ativo !== meuId.current && meuId.current) router.back(); }, []));

  // tela cheia de verdade: sem barra de status e sem barra de navegação do Android
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    if (Platform.OS === 'android') NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    fecharMini(); // abriu o player grande: o mini some
    lerPrefs().then((p) => { prefs.current = p; setAutoProx(p.autoProximo); setVel(p.velocidade || 1); if (atual()?.tipo !== 'live') player.playbackRate = p.velocidade || 1; escolherTrilhas(); });
    Brightness.getBrightnessAsync().then((b) => { brilho.current = b; }).catch(() => {});
    if (Platform.OS !== 'web') getVolume().then((r) => { volSistema.current = r.volume; }).catch(() => {});
    // ao sair do player o brilho volta ao do sistema
    return () => { Brightness.restoreSystemBrightnessAsync().catch(() => {}); };
  }, []);

  const mostrarUi = useCallback((manter = false) => {
    setUi(true);
    if (esconder.current) clearTimeout(esconder.current);
    if (!manter) esconder.current = setTimeout(() => setUi(false), 4000);
  }, []);
  useEffect(() => { mostrarUi(); return () => { if (esconder.current) clearTimeout(esconder.current); }; }, [mostrarUi]);

  const avisar = (t: string) => { setAviso(t); setTimeout(() => setAviso(''), 1500); };
  // chegou nos créditos/fim: marca visto; filme sai do "Continuar assistindo"; série só no último episódio dela
  const tirouDoContinuar = useRef('');
  const terminou = (f: Faixa) => {
    if (!lista) return;
    marcarVisto(lista.id, f.url); marcarVistoG(chaveFaixa(f));
    if (tirouDoContinuar.current === f.url || !(f.tipo === 'vod' || (f.tipo === 'episode' && f.ultimoDaSerie))) return;
    tirouDoContinuar.current = f.url;
    const r = { item: f.item, titulo: f.titulo, url: f.url, serieId: f.serieId, em: 0 };
    removerRecente(lista.id, r); removerRecenteG(chaveBase(r));
  };

  // ao trocar de faixa: posição salva, "continuar assistindo", favorito
  useEffect(() => {
    if (!faixa || !lista) return;
    tentativas.current = 0; ultimaBoa.current = 0; jaAvisouMpv.current = false; comecou.current = false; setDicaMpv('');
    logInfo('player', `Abriu ${[faixa.titulo, faixa.sub].filter(Boolean).join(' · ')}`, { tipo: faixa.tipo, fonte: semSenha(faixa.url) });
    abrirSessao(faixa); // painel > Assistidos: trechos com minutagem (só observa)
    setCardProx(''); setMsg(''); setCarregando(true); setPos(0); setDur(0);
    (async () => {
      // progresso desta lista; se não tiver, o do mesmo título visto em outra lista
      retomar.current = faixa.tipo === 'live' ? 0 : ((await posicoes(lista.id))[faixa.url]?.pos || (await posicoesG())[chaveFaixa(faixa)]?.pos || 0);
      const rec = { item: faixa.item, titulo: faixa.titulo, sub: faixa.sub, url: faixa.url, serieId: faixa.serieId, temporada: faixa.temporada, episodio: faixa.episodio, em: Date.now() };
      guardarRecente(lista.id, rec);
      guardarRecenteG(lista, rec);
      if (faixa.tipo === 'live') setFav(await ehFavorito(lista.id, faixa.item));
    })();
    setMarcas(null); setIgnorados([]); setAvisoPulo('');
    setLegExt(null); setGuardada(null); setFala(''); setAtraso(0); setEscala(1); pontoSinc.current = null; pontos.current = []; setBusca({ st: '', itens: [] });
    if (faixa.tipo !== 'live') {
      const f = faixa;
      escolhaDe(f.url).then(async (e) => {
        if (!e) return;
        if (e.off) { if (atual()?.url === f.url) setGuardada(e); return; } // desligada: não liga sozinha, mas lembra a sincronia
        // escolhas antigas (sem v: 2) vinham com velocidade errada da regra anterior: volta para 1
        try { const cues = await baixarLegenda(f, e.id); if (atual()?.url === f.url && cues.length) { setLegExt({ id: e.id, nome: e.nome, cues }); setAtraso(e.atraso || 0); setEscala(e.v === 2 ? e.escala || 1 : 1); pontos.current = [...(e.pts || [])].sort((x, y) => x[1] - y[1]); player.subtitleTrack = null; } } catch { /* sem internet: segue sem */ }
      });
    }
    // telas simultâneas: pega a vaga desta tela no site (arquivo baixado não usa conexão da lista)
    if (arquivoDe(faixa.url)) soltarTela();
    else { const fx = faixa; pegarTela(lista, [fx.titulo, fx.sub].filter(Boolean).join(' · ')).then((m) => { if (m && atual()?.url === fx.url && !saindo.current) negarTela(m); }); }
    if (pc && sempreMpv() && !arquivoDe(faixa.url)) { abrirNoMpv('Ajustes: sempre no player completo'); return; }
    if (iniciado.current || vaiPorCarregar(faixa)) carregar(faixa);
    iniciado.current = true;
    mostrarUi();
  }, [faixa?.url, lista]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const st = player.addListener('statusChange', ({ status: s, error }) => {
      if (s === 'readyToPlay') {
        if (faixa) prontoUrl.current = faixa.url;
        const reconectou = tentativas.current > 0 && tentativas.current <= TENTATIVAS;
        if (reconectou) logInfo('player', `Voltou a tocar depois de ${tentativas.current} tentativa(s)`);
        setCarregando(false); setMsg(''); tentativas.current = 0;
        if (Platform.OS === 'web' && !comecou.current) { comecou.current = true; if (!player.playing) player.play(); }
        if (retomar.current > 0) {
          if (reconectou) logInfo('player', `Reconectou e voltou para ${Math.floor(retomar.current / 60)}:${String(Math.floor(retomar.current % 60)).padStart(2, '0')}`);
          dica('retomar'); player.currentTime = retomar.current; retomar.current = 0;
        }
        if (!live && prefs.current?.velocidade) player.playbackRate = prefs.current.velocidade;
        escolherTrilhas();
        // diagnóstico: o arquivo da lista traz legenda embutida? (só uma vez por vídeo)
        if (!live && faixa && trilhasLogadas.current !== faixa.url) {
          trilhasLogadas.current = faixa.url;
          setTimeout(() => {
            if (saindo.current || atual()?.url !== faixa.url) return; // player já liberado (saiu/trocou): mexer nele derrubava o app
            let leg: string[] = [], aud: string[] = [];
            try {
              leg = (player.availableSubtitleTracks || []).map((t: any) => t.language || t.label || '?');
              aud = (player.availableAudioTracks || []).map((t: any) => t.language || t.label || '?');
            } catch { return; }
            logInfo('trilhas', `Legendas embutidas: ${leg.length ? leg.join(', ') : 'nenhuma'} · áudios: ${aud.length ? aud.join(', ') : 'nenhum'}`, { fonte: semSenha(faixa.url) });
          }, 3000);
        }
      } else if (s === 'loading') setCarregando(true);
      else if (s === 'error') {
        if (saindo.current) return;
        const cod = videoDaTela()?.error?.code || 0; // 3 = não decodifica, 4 = formato não suportado (ou servidor falhou)
        const nome = [faixa?.titulo, faixa?.sub].filter(Boolean).join(' · ');
        logErro('player', `Falha ao tocar ${nome}: ${error?.message || 'sem detalhe'}${cod ? ` (código ${cod})` : ''} · tentativa ${tentativas.current + 1}`, { fonte: semSenha(faixa?.url) });
        // PC: só vai direto para o player completo o que o Chromium nunca toca (.ts, .avi…).
        // Código 3/4 também aparece quando o servidor da lista pisca: aí reconecta e só oferece o player completo no cartão.
        if (pc && faixa && precisaMpv(faixa.url)) { abrirNoMpv('formato que o player embutido não toca'); return; }
        // NÃO desistir pelo "limite de telas" que o provedor informa (ver CLAUDE.md): muitos deixam esse número
        // desatualizado (plano com 3 telas e o servidor dizendo 2). Reconecta normalmente; o limite só explica no fim.
        if (tentativas.current > TENTATIVAS) return;
        if (tentativas.current < TENTATIVAS) {
          tentativas.current += 1;
          // reconecta e volta para onde estava (2 s antes, para não perder a fala)
          if (!live && ultimaBoa.current > 5) retomar.current = Math.max(retomar.current, ultimaBoa.current - 2);
          setMsg(`Sinal perdido. Reconectando (tentativa ${tentativas.current} de ${TENTATIVAS})…`);
          setTimeout(() => { if (faixa && !saindo.current && tentativas.current <= TENTATIVAS) carregar(faixa); }, 3000);
        } else {
          setCarregando(false);
          logErro('player', `${live ? 'Canal fora do ar' : 'Não abriu'} depois de ${TENTATIVAS} tentativas: ${[faixa?.titulo, faixa?.sub].filter(Boolean).join(' · ')}`, { fonte: semSenha(faixa?.url), erro: error?.message || '' });
          setMsg(live ? 'Este canal está fora do ar agora. Escolha outro em Canais.' : `Não foi possível reproduzir. ${error?.message || ''}`);
          if (pc) setDicaMpv('erro');
          // depois de tentar tudo: se o provedor diz que as telas estão todas em uso, essa é a explicação provável
          if (lista && faixa && !arquivoDe(faixa.url)) avisoLimite(lista).then((a) => { if (a && !saindo.current) setMsg(`Não abriu. ${a}`); });
        }
      }
    });
    const pl = player.addListener('playingChange', ({ isPlaying }) => { setTocando(isPlaying); setTimeout(() => mandarStatus(), 1500); }); // tocou/pausou: o painel fica sabendo na hora
    const ta = player.addListener('availableAudioTracksChange', () => escolherTrilhas());
    const tl = player.addListener('availableSubtitleTracksChange', () => escolherTrilhas());
    const fim = player.addListener('playToEnd', () => {
      if (!lista || !faixa || saindo.current || prontoUrl.current !== faixa.url) return;
      // trocar de episódio (Assistir agora) soltava o vídeo anterior e disparava "fim" → abria o seguinte também e pulava um
      if (Date.now() - trocouEm.current < 8000) { logAviso('proximo', 'Fim ignorado logo após trocar de episódio'); return; }
      terminou(faixa);
      guardarPosicao(lista.id, faixa.url, 0, 0); salvarPosicaoG(chaveFaixa(faixa), 0, 0);
      if (faixa.tipo === 'episode' && proxima() && autoProx) { logInfo('proximo', `Fim do episódio: abriu o próximo sozinho (${proxima()?.sub || ''})`); setFaixa(avancar(1)); } else sair();
    });
    return () => { st.remove(); pl.remove(); fim.remove(); ta.remove(); tl.remove(); };
  }, [player, faixa, lista, autoProx]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Agora" no painel: antes ia 1 s depois de abrir (ainda carregando = "pausado") e só repetia a cada 60 s
  const ultStatus = useRef<{ em: number; paused: boolean | null }>({ em: 0, paused: null });
  const pausouAqui = useRef(false);
  const mandarStatus = () => {
    const f = atual();
    if (!f || saindo.current) return;
    // "pausado" só quando a pessoa apertou pausar (no Android o player diz "parado" enquanto carrega/recupera o sinal)
    const paused = pausouAqui.current && !player.playing;
    const ag = Date.now(), u = ultStatus.current;
    if (u.paused === paused && ag - u.em < 55000) return;
    if (ag - u.em < 3000) return; // no máximo um envio a cada 3 s
    ultStatus.current = { em: ag, paused };
    const vivo = f.tipo === 'live'; // canal ao vivo: sem tempo/duração (a "duração" era a janela do ao vivo)
    status('player', { k: f.tipo, t: f.titulo, s: f.sub, pos: vivo ? 0 : Math.floor(player.currentTime || 0), dur: vivo ? 0 : Math.floor(player.duration || 0), paused, sid: vivo ? undefined : sidAtual() || undefined });
  };
  useEffect(() => { ultStatus.current = { em: 0, paused: null }; pausouAqui.current = false; }, [faixa?.url]);

  // relógio: posição na tela, salvar a cada 10 s, marcar visto, card do próximo episódio, status no painel
  useEffect(() => {
    let ciclo = 0;
    const id = setInterval(() => {
      if (!lista || !faixa) return;
      const p = player.currentTime || 0;
      const d = player.duration || 0;
      setPos(p); setDur(d);
      if (!live) { const vv: any = Platform.OS === 'web' ? videoDaTela() : null; amostra(p, !!(player.playing || (vv && !vv.paused)), player.playbackRate || 1, d, carregandoRef.current || !!noMpvRef.current, pausouAqui.current && !player.playing); }
      ciclo += 1;
      // travado: diz que está tocando mas a posição não anda (servidor da lista parou de mandar dados sem erro).
      // Acontecia ao ir para o próximo episódio: o vídeo "abria" e ficava parado sem nunca reconectar.
      if (!live && !saindo.current && !noMpvRef.current && !pausouAqui.current && !carregandoRef.current && !(d > 0 && d - p < 3)) {
        const v: any = Platform.OS === 'web' ? videoDaTela() : null;
        const querTocar = player.playing || (v && !v.paused);
        const tr = parado.current;
        if (!querTocar || Math.abs(p - tr.p) > 0.2) { tr.p = p; tr.desde = Date.now(); }
        else if (Date.now() - tr.desde > (Date.now() - trocouEm.current < 40000 ? 8000 : 15000) && tentativas.current < TENTATIVAS) {
          tr.desde = Date.now();
          tentativas.current += 1;
          logAviso('player', `Parado sem avançar em ${tempo(p)}, reconectando (tentativa ${tentativas.current} de ${TENTATIVAS}): ${[faixa.titulo, faixa.sub].filter(Boolean).join(' · ')}`, { fonte: semSenha(faixa.url) });
          if (p > 5) retomar.current = Math.max(retomar.current, p - 1);
          setCarregando(true);
          carregar(faixa);
          return;
        }
      } else { parado.current.p = p; parado.current.desde = Date.now(); }
      // já tocando com retomada pendente (a posição salva chegou depois do vídeo abrir): aplica agora
      if (!live && retomar.current > 0 && player.playing && p > 0.5) { dica('retomar'); player.currentTime = retomar.current; retomar.current = 0; return; }
      if (!live && d > 0 && player.playing && p > 1 && retomar.current === 0) ultimaBoa.current = p;
      // retomada pendente (abrindo ou reconectando): a posição ainda é 0 e não pode apagar o "onde parou"
      if (!live && d > 0 && retomar.current === 0) {
        if (ciclo % 10 === 0) { guardarPosicao(lista.id, faixa.url, Math.floor(p), Math.floor(d)); salvarPosicaoG(chaveFaixa(faixa), Math.floor(p), Math.floor(d)); }
        const visto = faixa.tipo === 'episode' ? Math.max(90, Math.min(150, d * 0.06)) : Math.max(180, d * 0.05);
        // card do próximo: sem marcas, só nos últimos ~40 s; com créditos marcados na base, quando eles começam
        let cred = 40;
        const mc = marcasRef.current?.credits;
        if (mc && mc[0] > d * 0.7 && mc[0] < d) cred = Math.max(20, d - mc[0]);
        if (d - p <= Math.max(visto, cred)) terminou(faixa);
        if (faixa.tipo === 'episode' && proxima() && d - p <= cred && d > 600) setCardProx((c) => {
          if (c === '') logInfo('proximo', `Card do próximo episódio a ${Math.round(d - p)} s do fim (créditos ${mc ? 'marcados na TheIntroDB' : 'estimados'})`);
          return c === '' ? 'mostrar' : c;
        });
      }
      if (live && ciclo % 30 === 0) setTick((t) => t + 1);
      // PC: som AC3/DTS ou imagem HEVC que o Chromium não decodifica → oferece o player completo
      if (pc && !jaAvisouMpv.current && player.playing && ciclo >= 6) {
        const v: any = videoDaTela();
        if (v && v.readyState >= 2) {
          // faixa de som que o Chromium não decodifica nem aparece em audioTracks: vídeo andando e 0 bytes de som
          const semSom = v.webkitAudioDecodedByteCount === 0 && v.webkitVideoDecodedByteCount > 0;
          const semImg = !live && v.videoWidth === 0 && (v.videoTracks?.length || 0) > 0;
          if (semSom || semImg) { jaAvisouMpv.current = true; setDicaMpv(semSom ? 'som' : 'imagem'); logAviso('player', `${semSom ? 'Sem som (AC3/DTS?)' : 'Sem imagem (HEVC?)'} no player embutido: ${[faixa.titulo, faixa.sub].filter(Boolean).join(' · ')}`, { fonte: semSenha(faixa.url) }); }
        }
      }
      if (ciclo >= 3) mandarStatus(); // manda quando muda (tocando/pausado) e, parado no mesmo estado, a cada ~1 min
    }, 1000);
    return () => clearInterval(id);
  }, [player, faixa, lista, live]);

  // abertura/resumo/créditos: pergunta ao site uma vez por episódio, quando a duração já é conhecida
  const durOk = dur > 0;
  useEffect(() => {
    // a duração tem de ser a do episódio novo (logo após trocar, o estado ainda tinha a do anterior e ia "dur 0")
    if (!faixa || faixa.tipo !== 'episode' || !durOk || !(player.duration > 0)) return;
    let vivo = true, t: ReturnType<typeof setTimeout> | undefined;
    // falha de rede: tenta de novo em 10 s e 30 s (antes ficava o episódio inteiro sem o botão de pular)
    const tentar = (n: number) => marcasDo(faixa, player.duration || 0).then((m) => {
      if (!vivo) return;
      if (m) setMarcas(m); else if (n < 2) t = setTimeout(() => tentar(n + 1), n ? 30000 : 10000);
    });
    tentar(0);
    return () => { vivo = false; clearTimeout(t); };
  }, [faixa, durOk]); // eslint-disable-line react-hooks/exhaustive-deps
  const pulo0 = !pip && !painel ? pularAgora(marcas, pos) : null;
  const pulo = pulo0 && !ignorados.includes(pulo0.tipo) ? pulo0 : null;
  const epTxt = () => `${faixa?.titulo || ''} ${faixa?.sub || ''}`;
  const fazerPulo = () => {
    if (!pulo) return;
    logInfo('abertura', `Pulou ${pulo.tipo} de ${Math.round(pos)} s para ${Math.round(pulo.ate)} s: ${epTxt()}`);
    dica('abertura'); player.currentTime = pulo.ate; setPos(pulo.ate);
  };
  const ignorarPulo = () => {
    if (!pulo) return;
    const t = pulo.tipo === 'resumo' ? marcas?.recap : marcas?.intro;
    logAviso('abertura', `Marca errada? Usuário dispensou "${pulo.tipo}" em ${Math.round(pos)} s (marca ${t ? `${t[0]}–${t[1]} s` : '?'}): ${epTxt()}`);
    setIgnorados((l) => [...l, pulo.tipo]);
    setAvisoPulo(pulo.tipo);
    clearTimeout(avisoPuloT.current); avisoPuloT.current = setTimeout(() => setAvisoPulo(''), 4000);
  };
  const desfazerIgnorar = () => { setIgnorados((l) => l.filter((x) => x !== avisoPulo)); setAvisoPulo(''); clearTimeout(avisoPuloT.current); };
  useEffect(() => () => clearTimeout(avisoPuloT.current), []);

  legExtRef.current = !!legExt;
  // fala da legenda da internet no tempo do vídeo (5x por segundo)
  useEffect(() => {
    if (!legExt) { setFala(''); return; }
    let antes = -1, dica: any = null;
    const id = setInterval(() => {
      const agora = player.currentTime || 0;
      // pulou mais de 2 min depois de sincronizar: oferece conferir a sincronia (um 2º ponto acerta a velocidade)
      if (antes >= 0 && pontoSinc.current && Math.abs(agora - antes) > 120) { setDicaSinc(true); clearTimeout(dica); dica = setTimeout(() => setDicaSinc(false), 9000); }
      antes = agora;
      const t = falaEm(legExt.cues, tempoLegenda(agora, pontos.current, escala, atraso)); setFala((x) => (x === t ? x : t));
      // o atraso mostrado no painel é o do trecho em que o vídeo está
      if (pontos.current.length) { const b = Math.round(atrasoEm(agora, pontos.current, escala, atraso) * 100) / 100; setAtraso((x) => (Math.abs(x - b) < 0.05 ? x : b)); }
    }, 200);
    return () => { clearInterval(id); clearTimeout(dica); };
  }, [legExt, atraso, escala, player]);

  async function procurarLegendas() {
    if (!faixa) return;
    setBusca({ st: 'buscando', itens: [] });
    try { const r = await buscarLegendas(faixa); setBusca({ st: 'ok', itens: r.itens, diag: r.diag }); }
    catch (e: any) { setBusca({ st: 'erro', itens: [], erro: e?.message || 'Não deu para buscar agora.' }); }
  }
  function aplicarLegenda(f: NonNullable<typeof faixa>, o: OpcaoLegenda, cues: Cue[], esc: number) {
    player.subtitleTrack = null;
    // a mesma versão que estava sincronizada e foi desligada: volta com a sincronia (desligar/ligar não zera nem conta toque)
    const g = guardada && guardada.id === o.id ? guardada : null;
    const at = g ? g.atraso || 0 : 0, e = g ? g.escala || 1 : esc;
    pontos.current = g?.pts || []; pontoSinc.current = null; setGuardada(null);
    setLegExt({ id: o.id, nome: o.nome, cues }); setAtraso(at); setEscala(e);
    gravarEscolha(f.url, { id: o.id, nome: o.nome, atraso: at, escala: e, pts: pontos.current });
    if (g) logInfo('legenda', `Religou a legenda com a sincronia guardada (atraso ${at.toFixed(2)} s, velocidade ${e.toFixed(4)}×)`);
  }
  async function usarLegenda(o: OpcaoLegenda) {
    if (!faixa) return;
    const f = faixa;
    setBusca((b) => ({ ...b, baixando: o.id }));
    try {
      const cues = await baixarLegenda(f, o.id);
      if (atual()?.url !== f.url) return;
      aplicarLegenda(f, o, cues, encaixe(cues, player.duration || 0).escala); // corrige 25/23,976 quadros sozinho
      setPainel(''); avisar('Legenda ativada');
    } catch (e: any) { avisar(e?.message || 'Não deu para baixar essa legenda'); }
    finally { setBusca((b) => ({ ...b, baixando: undefined })); }
  }
  // automático: baixa as melhores candidatas e fica com a que encaixa na duração do episódio
  async function ativarAuto() {
    if (!faixa) return;
    const f = faixa;
    setBusca({ st: 'buscando', itens: [], passo: 'Procurando legendas…' });
    let r: { itens: OpcaoLegenda[]; diag?: string };
    try { r = await buscarLegendas(f); } catch (e: any) { return setBusca({ st: 'erro', itens: [], erro: e?.message || 'Não deu para buscar agora.' }); }
    if (!r.itens.length) return setBusca({ st: 'ok', itens: [], diag: r.diag });
    // legenda feita para este arquivo (achada pela impressão digital): já vem sincronizada, usa direto
    const exata = r.itens.find((o) => o.exato);
    if (exata) {
      try {
        const cues = await baixarLegenda(f, exata.id);
        if (cues.length && atual()?.url === f.url) {
          setBusca({ st: 'ok', itens: r.itens });
          logInfo('legenda', `Usou a legenda feita para este arquivo: ${exata.nome}`);
          return aplicarLegenda(f, exata, cues, 1);
        }
      } catch { /* segue com a escolha normal */ }
    }
    // OpenSubtitles tem limite diário de downloads: no teste automático entram no máximo 2 dele (depois das do SubDL)
    const cands = [...r.itens.filter((o) => !o.exato && !o.id.startsWith('os:')), ...r.itens.filter((o) => !o.exato && o.id.startsWith('os:')).slice(0, 2)].slice(0, 6);
    let melhor: { o: OpcaoLegenda; cues: Cue[]; nota: number; escala: number } | null = null;
    let feitos = 0;
    const testar = async (o: OpcaoLegenda) => {
      try {
        const cues = await baixarLegenda(f, o.id);
        const e = encaixe(cues, player.duration || 0);
        if (cues.length && (!melhor || e.nota < melhor.nota)) melhor = { o, cues, ...e };
      } catch { /* pula esta */ }
      feitos += 1;
      if (atual()?.url === f.url) setBusca((b) => ({ ...b, passo: `Escolhendo a melhor versão (${feitos} de ${cands.length})…` }));
    };
    for (let i = 0; i < cands.length; i += 3) await Promise.all(cands.slice(i, i + 3).map(testar)); // 3 por vez
    if (atual()?.url !== f.url) return;
    setBusca({ st: 'ok', itens: r.itens });
    const m = melhor as { o: OpcaoLegenda; cues: Cue[]; nota: number; escala: number } | null;
    if (!m) return avisar('Não deu para baixar as legendas agora');
    aplicarLegenda(f, m.o, m.cues, m.escala);
    setPainel('');
    avisar(m.nota > 100 ? 'Legenda ativada, mas nenhuma versão encaixou certinho. Se precisar, use Sincronizar pela fala.' : 'Legenda ativada');
  }
  async function religar() {
    if (!faixa || !guardada) return;
    const f = faixa, g = guardada;
    try {
      const cues = await baixarLegenda(f, g.id);
      if (atual()?.url !== f.url || !cues.length) return;
      aplicarLegenda(f, { id: g.id, nome: g.nome } as OpcaoLegenda, cues, g.escala || 1);
      setPainel(''); avisar('Legenda ligada');
    } catch (e: any) { avisar(e?.message || 'Não deu para baixar a legenda'); }
  }
  function legendaEmbutida(t: any | null) {
    player.subtitleTrack = t;
    if (legExt && faixa) {
      // desligou: guarda a sincronia (atraso, velocidade e toques) para religar igual
      const e: Escolha = { id: legExt.id, nome: legExt.nome, atraso, escala, pts: pontos.current, off: true };
      setLegExt(null); setGuardada(e); gravarEscolha(faixa.url, e);
    }
    setTick((x) => x + 1);
  }
  const pulso = useRef(new Animated.Value(0)).current;
  function ajustarAtraso(d: number | null) {
    const n = d === null ? 0 : Math.round((atraso + d) * 100) / 100;
    const e = d === null ? 1 : escala;
    if (d === null) { pontoSinc.current = null; pontos.current = []; }
    else if (pontos.current.length) {
      // ajuste fino vale para o trecho atual: move o toque que manda nele
      const v = player.currentTime || 0;
      let i = 0;
      pontos.current.forEach((p, k) => { if (p[1] <= v + 0.01) i = k; });
      pontos.current = pontos.current.map((p, k) => (k === i ? [p[0], p[1] + d] as [number, number] : p));
    }
    setAtraso(n); setEscala(e);
    if (legExt && faixa) gravarEscolha(faixa.url, { id: legExt.id, nome: legExt.nome, atraso: n, escala: e, pts: pontos.current });
    pulso.setValue(1); Animated.timing(pulso, { toValue: 0, duration: 450, useNativeDriver: true }).start();
  }
  // sincronizar pela fala: você toca na fala que acabou de ouvir.
  // cada toque vale para o trecho dali para a frente (legenda de outra versão tem cortes diferentes)
  function sincronizarCom(c: number) {
    if (!legExt || !faixa) return;
    const v = Math.max(0, (player.currentTime || 0) - 0.4); // tempo de reação
    pontos.current = comToque(pontos.current, c, v);
    pontoSinc.current = { c, v };
    const b = Math.round((v - escala * c) * 100) / 100;
    setAtraso(b);
    gravarEscolha(faixa.url, { id: legExt.id, nome: legExt.nome, atraso: b, escala, pts: pontos.current });
    const vm = velocidadeMedida(pontos.current);
    logInfo('legenda', `Sincronizou pela fala: atraso ${b.toFixed(2)} s em ${tempo(v)} · ${pontos.current.length} toque(s) · ${vm ? `deriva medida ${((1 / vm - 1) * 100).toFixed(2)}%` : 'deriva ainda não medida'}`, { fala: Math.round(c), video: Math.round(v), dur: Math.round(player.duration || 0) });
    setPainel(''); setDicaSinc(false); avisar('Sincronizado a partir daqui');
  }

  function sair() {
    if (lista && faixa && !live) { guardarPosicao(lista.id, faixa.url, Math.floor(player.currentTime || 0), Math.floor(player.duration || 0)); salvarPosicaoG(chaveFaixa(faixa), Math.floor(player.currentTime || 0), Math.floor(player.duration || 0)); }
    status('home', null);
    soltarTela();
    router.back();
  }
  // PC: abre no mpv; ao fechar a janela dele, salva onde parou e volta para a tela anterior
  const abrirNoMpv = async (motivo = 'você escolheu') => {
    if (!pc || !faixa || noMpvRef.current) return;
    noMpvRef.current = true;
    const f = faixa;
    logAviso('mpv', `Abriu no player completo (${motivo}): ${[f.titulo, f.sub].filter(Boolean).join(' · ')}`, { fonte: semSenha(f.url) });
    const neg = await pegarTela(lista, [f.titulo, f.sub].filter(Boolean).join(' · '));
    if (neg) { noMpvRef.current = false; negarTela(neg); return; }
    const inicio = live ? 0 : player.currentTime || retomar.current || 0;
    saindo.current = true; // o player embutido para de reconectar e solta a conexão com o servidor
    hls.soltar();
    try { player.pause(); player.replace(null); } catch { /* ok */ }
    setNoMpv(true); setDicaMpv(''); setMsg(''); setCarregando(false);
    const r = await pc.mpv({ url: f.url, titulo: [f.titulo, f.sub].filter(Boolean).join(' · '), inicio });
    if (!r.ok) { logErro('mpv', `Player completo não abriu: ${r.erro || 'sem detalhe'}`); noMpvRef.current = false; setNoMpv(false); setMsg(r.erro || 'Não foi possível abrir o player completo.'); return; }
    if (lista && !live && r.pos) {
      const p0 = Math.floor(r.pos), d0 = Math.floor(r.dur || 0);
      guardarPosicao(lista.id, f.url, p0, d0); salvarPosicaoG(chaveFaixa(f), p0, d0);
      if (d0 > 0 && d0 - p0 < 120) terminou(f);
    }
    status('home', null);
    soltarTela();
    router.back();
  };
  abrirNoMpvRef.current = () => abrirNoMpv();
  // janelinha: no celular, o PiP do Android; no PC, a janela flutuante do Chromium (fica por cima dos outros programas)
  const abrirJanelinha = () => {
    if (ehPC && pc) pc.telaCheia(false);
    video.current?.startPictureInPicture().catch(() => avisar(ehPC ? 'Janelinha indisponível para este vídeo' : 'Janelinha indisponível neste celular'));
  };
  const alternarTelaCheia = () => {
    if (pc) pc.telaCheia();
    else if (typeof document !== 'undefined') { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen().catch(() => {}); }
  };
  const pausar = () => {
    if (player.playing) { pausouAqui.current = true; pausouEm.current = Date.now(); player.pause(); }
    else {
      pausouAqui.current = false;
      // pausa longa: o servidor da lista fecha a conexão parada e o "play" dava erro + reconexão + travada.
      // Volta já reconectando no mesmo ponto (1 recarga rápida em vez de erro e 20 s parado)
      if (!live && faixa && pausouEm.current && Date.now() - pausouEm.current > 60000 && (player.currentTime || 0) > 5) {
        logInfo('player', `Voltou de pausa de ${Math.round((Date.now() - pausouEm.current) / 60000)} min: reabrindo em ${tempo(player.currentTime || 0)}`);
        retomar.current = Math.max(0, (player.currentTime || 0) - 1); setCarregando(true); carregar(faixa);
      } else player.play();
      pausouEm.current = 0;
    } mostrarUi(!player.playing ? false : true); setTimeout(() => mandarStatus(), 300); };
  const pular = (s: number, semUi = false) => { dica(semUi ? 'toque' : 'seta'); player.currentTime = Math.max(0, Math.min((player.duration || 0) - 3, (player.currentTime || 0) + s)); setPos(player.currentTime); if (!semUi) mostrarUi(); };
  const trocarCanal = (d: number) => { const f = avancar(d); if (f) setFaixa(f); };
  const ir = (i: number) => { setPainel(''); const f = irPara(i); if (f) setFaixa(f); };
  // áudio e legenda do jeito que você escolheu em Ajustes (uma vez por vídeo; depois vale o que você mudar no painel)
  function escolherTrilhas() {
    const p = prefs.current;
    if (!p || !faixa || trilhasOk.current === faixa.url) return;
    const audios = (player.availableAudioTracks || []) as any[];
    const legs = (player.availableSubtitleTracks || []) as any[];
    if (!audios.length && !legs.length) return;
    trilhasOk.current = faixa.url;
    const ehPt = (t: any) => /^pt|^por/i.test(t?.language || '') || /portugu|dublad|pt-?br/i.test(t?.label || '');
    let audioPt = ehPt(player.audioTrack);
    if (audios.length > 1 && p.audio !== 'auto') {
      const alvo = p.audio === 'pt' ? audios.find(ehPt) : audios.find((t) => !ehPt(t));
      if (alvo) { player.audioTrack = alvo; audioPt = ehPt(alvo); }
    }
    const legPt = legExtRef.current ? undefined : legs.find(ehPt);
    if (p.legenda === 'pt' && legPt) player.subtitleTrack = legPt;
    else if (p.legenda === 'auto' && legPt && !audioPt) player.subtitleTrack = legPt;
    else if (p.legenda === 'off') player.subtitleTrack = null;
    setTick((x) => x + 1);
  }
  const VELS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const escolherVel = (n: number) => {
    setPainel(''); setVel(n); player.playbackRate = n; avisar(`Velocidade ${String(n).replace('.', ',')}×`); mostrarUi();
    if (prefs.current) { prefs.current = { ...prefs.current, velocidade: n }; gravarPrefs(prefs.current); }
  };
  const minimizar = () => {
    if (!faixa) return;
    if (lista && !live) { guardarPosicao(lista.id, faixa.url, Math.floor(player.currentTime || 0), Math.floor(player.duration || 0)); salvarPosicaoG(chaveFaixa(faixa), Math.floor(player.currentTime || 0), Math.floor(player.duration || 0)); }
    const pos = live ? 0 : player.currentTime || 0;
    // solta a conexão com o servidor antes do mini abrir a dele (listas com 1 conexão só)
    saindo.current = true;
    hls.soltar();
    player.pause();
    try { player.replace(null); } catch { /* ok */ }
    abrirMini({ faixas: todas(), indice: indice(), pos });
    router.back();
  };
  const trocarAjuste = () => { const n = (ajuste + 1) % AJUSTES.length; setAjuste(n); avisar(AJUSTES[n].nome); mostrarUi(); };

  // tela bloqueada: o botão voltar do Android não sai do vídeo (mostra o cadeado)
  useEffect(() => {
    if (!travado) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setCadeado(true); setTimeout(() => setCadeado(false), 3000); return true; });
    return () => sub.remove();
  }, [travado]);

  // ---------- gestos sobre o vídeo ----------
  const ult = useRef<any>({});
  ult.current = { live, larg, alt, alternarUi: () => (ui ? setUi(false) : mostrarUi()), pular, travado, dur, vel, pausar, mostrarUi, sair, painel, setPainel, alternarTelaCheia, telaCheia, pc: ehPC, faixa };
  const soltarRapido = () => { const G = g.current; clearTimeout(G.tRap); if (!G.rap) return; G.rap = false; player.playbackRate = ult.current.vel || 1; setRapido(false); };
  const g = useRef({ x0: 0, modo: '' as '' | 'brilho' | 'volume' | 'busca', v0: 0, alvo: 0, tc: null as any, ultimoToque: 0, lado: '', serie: 0, tSerie: 0, rap: false, tRap: null as any, timer: null as any, t2: null as any, t3: null as any });
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => true,
    onPanResponderGrant: (e) => {
      const G = g.current, c = ult.current;
      G.x0 = e.nativeEvent.pageX; G.modo = ''; G.rap = false; clearTimeout(G.tRap);
      // segurar parado 0,5 s = 2× enquanto o dedo estiver na tela (filmes/episódios)
      if (!c.live && !c.travado && c.dur > 0) G.tRap = setTimeout(() => { if (G.modo) return; G.rap = true; player.playbackRate = 2; setRapido(true); }, 500);
    },
    onPanResponderTerminate: () => soltarRapido(),
    onPanResponderMove: (_, st) => {
      const c = ult.current, G = g.current;
      if (c.travado || G.rap) return;
      if (Math.abs(st.dx) > 10 || Math.abs(st.dy) > 10) clearTimeout(G.tRap);
      if (G.modo === 'busca') {
        // largura da tela = 3 min; arrastar devagar dá precisão de segundos
        G.alvo = Math.max(0, Math.min(Math.max(0, c.dur - 3), G.v0 + (st.dx / c.larg) * 180));
        setBusca2({ de: G.v0, para: G.alvo });
        return;
      }
      if (!G.modo) {
        if (!c.live && c.dur > 0 && Math.abs(st.dx) >= 18 && Math.abs(st.dx) > Math.abs(st.dy) * 1.5) {
          G.modo = 'busca'; G.v0 = player.currentTime || 0; G.alvo = G.v0; setBusca2({ de: G.v0, para: G.v0 });
          return;
        }
        if (c.pc) return; // PC: sem brilho; volume pela roda do mouse/setas
        if (Math.abs(st.dy) < 14 || Math.abs(st.dy) < Math.abs(st.dx) * 1.5) return;
        G.modo = G.x0 < c.larg / 2 ? 'brilho' : 'volume';
        G.v0 = G.modo === 'brilho' ? brilho.current : Platform.OS === 'web' ? (player.muted ? 0 : player.volume) : volSistema.current;
        clearTimeout(G.t3);
      }
      const v = Math.max(0, Math.min(1, G.v0 - st.dy / (c.alt * 0.7)));
      if (G.modo === 'brilho') { brilho.current = v; Brightness.setBrightnessAsync(Math.max(0.02, v)).catch(() => {}); }
      else if (Platform.OS === 'web') { player.volume = v; player.muted = v === 0; }
      else { volSistema.current = v; player.volume = 1; player.muted = false; setVolume(v, { type: 'music', showUI: false }).catch(() => {}); }
      setGesto({ tipo: G.modo, v });
    },
    onPanResponderRelease: (_, st) => {
      const c = ult.current, G = g.current;
      clearTimeout(G.tRap);
      if (G.rap) { soltarRapido(); return; }
      if (c.travado) {
        // bloqueada: um toque só mostra o cadeado por 3 s
        if (Math.abs(st.dx) < 14 && Math.abs(st.dy) < 14) { setCadeado(true); clearTimeout(G.tc); G.tc = setTimeout(() => setCadeado(false), 3000); }
        return;
      }
      if (G.modo === 'busca') { G.modo = ''; dica('arrastar'); player.currentTime = G.alvo; setPos(G.alvo); setBusca2(null); return; }
      if (G.modo) { G.modo = ''; G.t3 = setTimeout(() => setGesto(null), 700); return; }
      if (Math.abs(st.dx) > 14 || Math.abs(st.dy) > 14) return;
      // PC: clique = pausar (canal: mostra os controles); duplo clique = tela cheia
      if (c.pc) {
        const ag = Date.now();
        clearTimeout(G.timer);
        if (ag - G.ultimoToque < 300) { G.ultimoToque = 0; c.alternarTelaCheia(); return; }
        G.ultimoToque = ag;
        G.timer = setTimeout(() => { const u = ult.current; if (u.live) u.alternarUi(); else { u.pausar(); } }, 260);
        return;
      }
      const lado = G.x0 < c.larg / 2 ? 'esq' : 'dir';
      const agora = Date.now();
      // já num toque duplo: cada toque a mais no mesmo lado soma 10 s (até 0,7 s entre toques)
      const emSerie = G.serie > 0 && agora - G.tSerie < 700 && lado === G.lado;
      if (!c.live && (emSerie || (agora - G.ultimoToque < 300 && lado === G.lado))) {
        clearTimeout(G.timer); G.ultimoToque = 0;
        G.serie = emSerie ? G.serie + 1 : 1; G.tSerie = agora;
        c.pular(lado === 'esq' ? -10 : 10, true);
        setToqueSoma(G.serie * 10);
        setToque2(lado as 'esq' | 'dir'); clearTimeout(G.t2); G.t2 = setTimeout(() => { setToque2(''); G.serie = 0; }, 800);
        return;
      }
      G.ultimoToque = agora; G.lado = lado;
      if (c.live) { c.alternarUi(); return; }
      clearTimeout(G.timer);
      G.timer = setTimeout(() => ult.current.alternarUi(), 300);
    },
  })).current;

  // PC / navegador: teclado e mouse
  // volume do app (PC): só o som do NexoTV, não o do Windows; lembrado para a próxima vez
  const definirVolume = (v: number, mudo = v === 0) => {
    v = Math.max(0, Math.min(1, v));
    player.volume = v; player.muted = mudo;
    setVolApp({ v, mudo });
    if (ehPC) { try { localStorage.setItem('pc_volume', JSON.stringify({ v, mudo })); } catch { /* ok */ } }
  };
  const mudarVolume = (d: number) => {
    const v = Math.max(0, Math.min(1, (player.muted ? 0 : player.volume) + d));
    definirVolume(v);
    setGesto({ tipo: 'volume', v }); clearTimeout(g.current.t3); g.current.t3 = setTimeout(() => setGesto(null), 900);
  };
  const alternarMudo = () => definirVolume(volApp.mudo && volApp.v === 0 ? 0.5 : volApp.v, !volApp.mudo);
  const atalhos = useRef<any>({});
  atalhos.current = { mudarVolume, alternarMudo, trocarCanal, abrirJanelinha, temPulo: !!pulo, fazerPulo, ignorarPulo, alternarDiag: () => setDiag((d) => (d ? null : ['Medindo…'])), abrirProx: () => { if (faixa?.tipo === 'episode' && proxima()) setFaixa(avancar(1)); } };
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let ultMov = 0;
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA')) return;
      const c = ult.current, a = atalhos.current, k = e.key;
      if (c.travado || noMpvRef.current) return;
      if (k === ' ' || k === 'k' || k === 'K') { e.preventDefault(); if (c.live) c.alternarUi(); else c.pausar(); }
      else if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); if (c.live) a.trocarCanal(k === 'ArrowRight' ? 1 : -1); else c.pular(k === 'ArrowRight' ? 10 : -10); }
      else if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); a.mudarVolume(k === 'ArrowUp' ? 0.1 : -0.1); }
      else if (k === 'PageUp' || k === 'PageDown') { e.preventDefault(); if (c.live) a.trocarCanal(k === 'PageDown' ? 1 : -1); }
      else if (k === 'f' || k === 'F') c.alternarTelaCheia();
      else if (k === 'm' || k === 'M') a.alternarMudo();
      else if (k === 'n' || k === 'N') a.abrirProx();
      else if (k === 'i' || k === 'I') a.alternarDiag();
      else if ((k === 'p' || k === 'P') && ehPC) a.abrirJanelinha();
      else if ((k === 's' || k === 'S') && a.temPulo) { e.preventDefault(); a.fazerPulo(); }
      else if (k === 'Escape' && a.temPulo && !c.painel) { e.preventDefault(); a.ignorarPulo(); }
      else if (k === 'Escape') { e.preventDefault(); if (c.painel) c.setPainel(''); else if (c.telaCheia) c.alternarTelaCheia(); else c.sair(); }
    };
    const mover = () => { const t = Date.now(); if (t - ultMov > 250) { ultMov = t; if (!ult.current.travado) ult.current.mostrarUi(); } };
    const roda = (e: WheelEvent) => { if (ult.current.painel || noMpvRef.current) return; // painel aberto: a roda rola a lista
      atalhos.current.mudarVolume(e.deltaY < 0 ? 0.05 : -0.05); };
    window.addEventListener('keydown', tecla);
    window.addEventListener('mousemove', mover);
    window.addEventListener('wheel', roda, { passive: true });
    const tira = pc ? pc.aoMudarTelaCheia(setTelaCheia) : (() => { const f = () => setTelaCheia(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); })();
    return () => { window.removeEventListener('keydown', tecla); window.removeEventListener('mousemove', mover); window.removeEventListener('wheel', roda); tira(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const diagLigado = !!diag;
  useEffect(() => {
    if (!diagLigado) return;
    let vivo = true, n = 0;
    const v: any = videoDaTela();
    const conta = () => { n++; if (vivo && v?.requestVideoFrameCallback) v.requestVideoFrameCallback(conta); };
    if (v?.requestVideoFrameCallback) v.requestVideoFrameCallback(conta);
    let gpu = '';
    pc?.gpu().then(async (g) => { const m = (await pc?.modoVideo?.().catch(() => '')) || ''; gpu = `Placa: ${g.placa || '?'} · decodificação ${g.decodificacao} · composição ${g.composicao}${m ? ` · modo ${m}` : ''}`; }).catch(() => {});
    let q0 = v?.getVideoPlaybackQuality?.();
    const t = setInterval(() => {
      if (!v) return setDiag(['Sem vídeo na tela']);
      const q = v.getVideoPlaybackQuality?.();
      const perd = q && q0 ? `${q.droppedVideoFrames - q0.droppedVideoFrames} de ${q.totalVideoFrames - q0.totalVideoFrames}` : '?';
      setDiag([`${n} quadros/s · perdidos ${perd}`, `Vídeo ${v.videoWidth}×${v.videoHeight} · som ${v.webkitAudioDecodedByteCount > 0 ? 'ok' : 'sem som'}`, gpu].filter(Boolean));
      n = 0; q0 = q;
    }, 1000);
    return () => { vivo = false; clearInterval(t); };
  }, [diagLigado, faixa?.url]);

  const epg = live && lista && faixa ? epgDe(lista, faixa.item.id, 4, () => setTick((t) => t + 1)) : null;
  const { agora, proximo } = agoraEProximo(epg);
  const frac = dur > 0 ? Math.min(1, pos / dur) : 0;

  // prévia ao arrastar a barra: só o tempo do ponto (miniatura abriria 2ª conexão com o servidor)
  const largBarra = useRef(300);
  const previa = arrasto != null && dur > 0 && !live ? (
    <View pointerEvents="none" style={[s.previa, { left: Math.max(84, Math.min(largBarra.current - 84, arrasto * largBarra.current)) }]}>
      <Text style={s.previaTxt}>{tempo(arrasto * dur)}</Text>
    </View>
  ) : null;
  const prox = proxima();

  return (
    <View style={[s.tela, ehPC && !ui && !painel ? ({ cursor: 'none' } as any) : null]}>
      <StatusBar hidden />
      <VideoView
        ref={video} player={player} style={[StyleSheet.absoluteFill, CHEIO]} contentFit={AJUSTES[ajuste].fit} nativeControls={false}
        allowsPictureInPicture startsPictureInPictureAutomatically
        onPictureInPictureStart={() => { setPip(true); setPainel(''); setUi(false); }}
        onPictureInPictureStop={() => setPip(false)}
      />
      {pip ? null : <View style={StyleSheet.absoluteFill} {...pan.panHandlers} />}

      {gesto && !pip ? (
        <View style={[s.gesto, gesto.tipo === 'brilho' ? { left: 36 } : { right: 36 }]} pointerEvents="none">
          <Ionicons name={gesto.tipo === 'brilho' ? 'sunny' : gesto.v === 0 ? 'volume-mute' : gesto.v < 0.5 ? 'volume-low' : 'volume-high'} size={20} color="#FFF" />
          <View style={s.gestoTrilho}><View style={[s.gestoBarra, { height: `${Math.round(gesto.v * 100)}%` }]} /></View>
          <Text style={s.gestoTxt}>{Math.round(gesto.v * 100)}</Text>
        </View>
      ) : null}
      {busca2 && !pip ? (
        <View style={s.centro} pointerEvents="none">
          <View style={s.buscaBox}>
            <Text style={s.buscaDelta}>{busca2.para >= busca2.de ? '+' : '−'}{tempo(Math.abs(busca2.para - busca2.de))}</Text>
            <Text style={s.buscaAlvo}>{tempo(busca2.para)}{dur > 0 ? ` / ${tempo(dur)}` : ''}</Text>
          </View>
        </View>
      ) : null}
      {travado && cadeado && !pip ? (
        <Pressable onPress={() => { setTravado(false); setCadeado(false); mostrarUi(); avisar('Tela desbloqueada'); }} style={s.cadeado} testID="desbloquear">
          <Ionicons name="lock-closed" size={20} color="#0B0B0C" />
          <Text style={s.cadeadoTxt}>Toque para desbloquear</Text>
        </Pressable>
      ) : null}
      {dicaSinc && legExt && !pip && !painel && !travado ? (
        <View style={[s.dica, ui && { top: 84 }]}>
          <Text style={s.dicaTit}>A legenda ficou fora?</Text>
          <Text style={s.dicaSub}>Toque na fala que acabou de ouvir: com 2 pontos ela acerta até o fim.</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Pressable style={[s.cardBtn, { backgroundColor: '#FFF' }]} onPress={() => { setDicaSinc(false); setPainel('sinc'); mostrarUi(true); }}><Text style={[s.cardBtnTxt, { color: '#0B0B0C' }]}>Sincronizar</Text></Pressable>
            <Pressable style={s.cardBtn} onPress={() => setDicaSinc(false)}><Text style={s.cardBtnTxt}>Está certa</Text></Pressable>
          </View>
        </View>
      ) : null}
      {dicaMpv && !noMpv && !painel ? (
        <View style={[s.dica, ui && { top: 84 }]}>
          <Text style={s.dicaTit}>{dicaMpv === 'som' ? 'Sem som?' : dicaMpv === 'imagem' ? 'Sem imagem?' : 'Tentar no player completo?'}</Text>
          <Text style={s.dicaSub}>{dicaMpv === 'erro' ? 'O player completo toca formatos que este não abre.' : 'Este vídeo usa um formato que o player embutido não toca. O player completo toca.'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Pressable style={[s.cardBtn, { backgroundColor: '#FFF' }]} onPress={() => abrirNoMpv(dicaMpv === 'som' ? 'sem som no embutido' : dicaMpv === 'imagem' ? 'sem imagem no embutido' : 'erro no embutido')} testID="abrir-mpv"><Text style={[s.cardBtnTxt, { color: '#0B0B0C' }]}>Player completo</Text></Pressable>
            <Pressable style={s.cardBtn} onPress={() => setDicaMpv('')}><Text style={s.cardBtnTxt}>Fechar</Text></Pressable>
          </View>
        </View>
      ) : null}
      {pip && ehPC ? (
        <View style={[StyleSheet.absoluteFill, s.centro, { backgroundColor: '#000', gap: 8 }]}>
          <Ionicons name="tablet-landscape-outline" size={30} color={COR.roxoClaro} />
          <Text style={s.dicaTit}>Tocando na janelinha</Text>
          <Text style={s.dicaSub}>Ela fica por cima dos outros programas. Pode minimizar o NexoTV.</Text>
          <Pressable style={s.voltarPip} onPress={() => { if (typeof document !== 'undefined') document.exitPictureInPicture?.().catch(() => {}); }} testID="voltar-janelinha">
            <Text style={[s.cardBtnTxt, { color: '#0B0B0C' }]}>Voltar para cá</Text>
          </Pressable>
        </View>
      ) : null}
      {noMpv ? (
        <View style={[StyleSheet.absoluteFill, s.centro, { backgroundColor: '#000', gap: 8 }]}>
          <Ionicons name="tv-outline" size={34} color={COR.roxoClaro} />
          <Text style={s.dicaTit}>Tocando no player completo</Text>
          <Text style={s.dicaSub}>Feche a janela do player (ou aperte Q) para voltar. O NexoTV guarda onde você parou.</Text>
        </View>
      ) : null}
      {diag ? (
        <View pointerEvents="none" style={s.diag}>
          {diag.map((l, i) => <Text key={i} style={s.diagTxt}>{l}</Text>)}
        </View>
      ) : null}
      {rapido && !pip ? (
        <View pointerEvents="none" style={s.rapido}>
          <Text style={s.rapidoTxt}>2×</Text>
          <Ionicons name="play-forward" size={14} color="#FFF" />
        </View>
      ) : null}
      {toque2 && !pip ? (
        <View pointerEvents="none" style={[s.toque2, toque2 === 'esq' ? { left: 0, borderTopRightRadius: 400, borderBottomRightRadius: 400 } : { right: 0, borderTopLeftRadius: 400, borderBottomLeftRadius: 400 }]}>
          <Ionicons name={toque2 === 'esq' ? 'play-back' : 'play-forward'} size={26} color="#FFF" />
          <Text style={s.toque2Txt}>{toque2 === 'esq' ? `− ${toqueSoma} s` : `+ ${toqueSoma} s`}</Text>
        </View>
      ) : null}

      {fala && !pip && painel !== 'sinc' ? (
        <View pointerEvents="none" style={[s.legenda, { bottom: ui ? 118 : 26 }]}>
          <Text style={[s.legendaTxt, { fontSize: larg > 700 ? 19 : 16 }]}>{fala}</Text>
        </View>
      ) : null}

      {carregando && !msg ? <View style={s.centro} pointerEvents="none"><ActivityIndicator size="large" color="#FFF" /></View> : null}
      {msg ? <View style={[s.centro, { justifyContent: 'flex-start', paddingTop: 72 }]} pointerEvents="none"><Text style={s.msg}>{msg}</Text></View> : null}
      {aviso ? <View style={s.centro} pointerEvents="none"><Text style={s.aviso}>{aviso}</Text></View> : null}

      {ui && !pip && !travado && !noMpv && painel !== 'sinc' ? (
        <>
          <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.7)', 'transparent']} style={[s.grad, { top: 0 }]} />
          <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(0,0,0,0.85)']} style={[s.grad, { bottom: 0, height: 150 }]} />

          <View style={s.topo}>
            <Pressable onPress={sair} hitSlop={12} style={s.redondo}><Ionicons name="chevron-back" size={22} color="#FFF" /></Pressable>
            <View style={{ flex: 1 }}>
              <Text style={s.titulo} numberOfLines={1}>{live && faixa?.item.num ? `${faixa.item.num} · ` : ''}{faixa?.titulo}</Text>
              {faixa?.sub ? <Text style={s.sub} numberOfLines={1}>{faixa.sub}</Text> : null}
            </View>
            {live ? <View style={s.aoVivo}><Text style={s.aoVivoTxt}>AO VIVO</Text></View> : null}
            <View style={s.icones}>
              {ehPC ? (
                <Pressable accessibilityLabel="Tela cheia" testID="tela-cheia" hitSlop={6} onPress={alternarTelaCheia} style={s.redondo}>
                  <Ionicons name={telaCheia ? 'contract' : 'expand'} size={18} color="#FFF" />
                </Pressable>
              ) : null}
              {ehPC ? null : <Pressable accessibilityLabel="Bloquear tela" testID="bloquear" hitSlop={6} onPress={() => { setTravado(true); setUi(false); setPainel(''); setCadeado(true); setTimeout(() => setCadeado(false), 2500); avisar('Tela bloqueada'); }} style={s.redondo}>
                <Ionicons name="lock-open-outline" size={18} color="#FFF" />
              </Pressable>}
              <Pressable accessibilityLabel="Minimizar" testID="minimizar" hitSlop={6} onPress={minimizar} style={s.redondo}>
                <Ionicons name="chevron-down" size={20} color="#FFF" />
              </Pressable>
              {Platform.OS !== 'web' || ehPC ? (
                <Pressable accessibilityLabel="Janelinha" testID="janelinha" hitSlop={6} style={s.redondo} onPress={abrirJanelinha}>
                  <Ionicons name="tablet-landscape-outline" size={18} color="#FFF" />
                </Pressable>
              ) : null}
              {live ? (
                <Pressable hitSlop={6} style={s.redondo} accessibilityLabel="Favoritar" onPress={async () => { if (lista && faixa) { const on = await alternarFavorito(lista.id, faixa.item); setFav(on); avisar(on ? 'Favoritado' : 'Removido dos favoritos'); } }}>
                  <Ionicons name={fav ? 'star' : 'star-outline'} size={18} color={fav ? COR.amarelo : '#FFF'} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={s.meio} pointerEvents="box-none">
            <Pressable hitSlop={14} onPress={() => (live ? trocarCanal(-1) : pular(-10))} style={s.lado}>
              <Ionicons name={live ? 'play-skip-back' : 'refresh'} size={28} color="#FFF" style={!live ? { transform: [{ scaleX: -1 }] } : undefined} />
              {!live ? <Text style={s.ladoTxt}>10 s</Text> : null}
            </Pressable>
            <Pressable onPress={pausar} style={s.play}><Ionicons name={tocando ? 'pause' : 'play'} size={30} color="#0B0B0C" /></Pressable>
            <Pressable hitSlop={14} onPress={() => (live ? trocarCanal(1) : pular(10))} style={s.lado}>
              <Ionicons name={live ? 'play-skip-forward' : 'refresh'} size={28} color="#FFF" />
              {!live ? <Text style={s.ladoTxt}>10 s</Text> : null}
            </Pressable>
          </View>

          <View style={s.base}>
            {live ? (
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  {agora ? <Text style={s.agora} numberOfLines={1}>Agora · {agora.titulo}</Text> : <Text style={s.agora}> </Text>}
                  {proximo ? <Text style={s.prox} numberOfLines={1}>A seguir · {hm(proximo.inicio)} · {proximo.titulo}</Text> : null}
                </View>
                {ehPC ? <VolumePC v={volApp.v} mudo={volApp.mudo} onMudar={(v) => { definirVolume(v); mostrarUi(); }} onMudo={alternarMudo} /> : null}
                <Pilula icone="list" txt="Canais" onPress={() => { setPainel('lista'); mostrarUi(true); }} />
                <Pilula icone="expand" txt="Tela" onPress={trocarAjuste} />
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={s.tempo}>{tempo(arrasto != null ? arrasto * dur : pos)}</Text>
                  <Text style={s.restam}>{dur > 0 ? restamTxt(dur - (arrasto != null ? arrasto * dur : pos)) : ''}</Text>
                </View>
                <View onLayout={(e) => { largBarra.current = e.nativeEvent.layout.width || 300; }}>
                  {previa}
                  <Barra fracao={frac} onArrastando={(f) => { setArrasto(f); mostrarUi(f != null); }} onSoltar={(f) => { if (dur > 0) { dica('barra'); player.currentTime = f * dur; setPos(f * dur); } mostrarUi(); }} />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pilula icone="expand" txt="Tela" onPress={trocarAjuste} />
                    <Pilula icone="speedometer-outline" txt={`${String(vel).replace('.', ',')}×`} onPress={() => { setPainel('vel'); mostrarUi(true); }} />
                    <Pilula icone="text" txt="Legendas" onPress={() => { setPainel('legendas'); mostrarUi(true); }} />
                    {faixa?.tipo === 'episode' ? <Pilula icone="list" txt="Episódios" onPress={() => { setPainel('lista'); mostrarUi(true); }} /> : null}
                    {ehPC ? <VolumePC v={volApp.v} mudo={volApp.mudo} onMudar={(v) => { definirVolume(v); mostrarUi(); }} onMudo={alternarMudo} /> : null}
                  </View>
                  {faixa?.tipo === 'episode' && prox ? <Pilula icone="play-skip-forward" txt="Próximo episódio" direita onPress={() => setFaixa(avancar(1))} /> : null}
                </View>
              </>
            )}
          </View>
        </>
      ) : null}

      {pulo ? (
        <View style={[s.pularAb, ui && { bottom: 96 }]}>
          <Pressable onPress={fazerPulo} style={s.pularAbBtn} testID="pular-abertura">
            <Ionicons name="play-skip-forward" size={14} color="#0B0B0C" />
            <Text style={s.pularAbTxt}>{pulo.tipo === 'resumo' ? 'Pular resumo' : 'Pular abertura'}</Text>
            {ehPC ? <Text style={s.pularAbTecla}>S</Text> : null}
          </Pressable>
          <View style={s.pularAbDiv} />
          <Pressable onPress={ignorarPulo} hitSlop={{ top: 8, bottom: 8, right: 8 }} style={s.pularAbX} accessibilityLabel="Ignorar (marca errada)" testID="ignorar-abertura">
            <Ionicons name="close" size={15} color="rgba(11,11,12,0.45)" />
          </Pressable>
        </View>
      ) : null}
      {avisoPulo && !pip ? (
        <View style={[s.avisoPulo, ui && { bottom: 96 }]}>
          <Text style={s.avisoPuloTxt}>{avisoPulo === 'resumo' ? 'Pular resumo' : 'Pular abertura'} oculto neste episódio</Text>
          <Pressable onPress={desfazerIgnorar} hitSlop={8}><Text style={s.avisoPuloBtn}>Desfazer</Text></Pressable>
        </View>
      ) : null}
      {cardProx === 'mostrar' && prox && !painel && !pip ? (
        <View style={s.card}>
          <Text style={s.cardRot}>PRÓXIMO EPISÓDIO</Text>
          <Text style={s.cardTit} numberOfLines={1}>{prox.sub}</Text>
          <Text style={s.cardSub}>{autoProx ? `Começa em ${contagem(dur - pos)}` : 'Créditos a seguir'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Pressable style={[s.cardBtn, { backgroundColor: '#FFF' }]} onPress={() => { logInfo('proximo', `Assistir agora (faltavam ${Math.round(dur - pos)} s)`); if (lista && faixa) terminou(faixa); setFaixa(avancar(1)); }}><Text style={[s.cardBtnTxt, { color: '#0B0B0C' }]}>Assistir agora</Text></Pressable>
            <Pressable style={s.cardBtn} onPress={() => setCardProx('fechado')}><Text style={s.cardBtnTxt}>Ver créditos</Text></Pressable>
          </View>
        </View>
      ) : null}


      {painel === 'legendas' ? (
        <View style={s.veu}>
          {/* fundo que fecha: irmão do painel (dentro de um Pressable a lista rolava com dificuldade) */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPainel('')} />
          <View style={[s.painel, s.lgPainel, { right: 0, width: Math.min(360, larg * 0.5) }]}>
            <View style={s.lgTopo}>
              <Text style={s.painelTit}>Legendas</Text>
              <Pressable onPress={() => setPainel('')} hitSlop={10} style={s.lgFechar} accessibilityLabel="Fechar"><Ionicons name="close" size={18} color="#FFF" /></Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
              {/* idioma: desligada, as do próprio vídeo e a da internet */}
              <Text style={s.painelRot}>IDIOMA</Text>
              <Opcao txt="Desligada" on={!legExt && !player.subtitleTrack} onPress={() => legendaEmbutida(null)} />
              {((player.availableSubtitleTracks || []) as any[]).map((t, i) => (
                <Opcao key={i} txt={t.label || t.language || `Legenda ${i + 1}`} on={!legExt && player.subtitleTrack?.id === t.id && player.subtitleTrack?.label === t.label} onPress={() => legendaEmbutida(t)} />
              ))}
              {legExt ? (
                <View style={[s.opcao, s.lgAtiva]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.opcaoTxt, { color: '#FFF', fontFamily: FONTE.textoForte }]}>Português · internet</Text>
                    <Text style={s.lgVersao} numberOfLines={1}>{legExt.nome}</Text>
                  </View>
                  <Ionicons name="checkmark" size={16} color="#FFF" />
                </View>
              ) : guardada ? (
                <Pressable style={[s.opcao, s.lgReligar]} onPress={religar} testID="religar-legenda">
                  <View style={{ flex: 1 }}>
                    <Text style={[s.opcaoTxt, { color: '#FFF' }]}>Português · internet</Text>
                    <Text style={s.lgVersao} numberOfLines={1}>Ligar de novo · sincronizada{guardada.atraso ? ` (${guardada.atraso > 0 ? '+' : '−'}${Math.abs(guardada.atraso).toFixed(1).replace('.', ',')} s)` : ''}</Text>
                  </View>
                  <Ionicons name="refresh" size={15} color={COR.roxoClaro} />
                </Pressable>
              ) : busca.st === '' ? (
                <Pressable style={s.buscarBtn} onPress={ativarAuto} testID="ativar-legenda">
                  <Ionicons name="sparkles" size={15} color="#FFF" />
                  <Text style={s.buscarTxt}>Português da internet</Text>
                </Pressable>
              ) : null}

              {/* sincronia: prévia ao vivo + ajuste fino + sincronizar pela fala */}
              {legExt ? (
                <>
                  <Text style={s.painelRot}>SINCRONIA</Text>
                  <View style={s.lgCard}>
                    <Text style={s.lgAgoraRot}>AGORA NA LEGENDA</Text>
                    <Text style={[s.lgAgora, !fala && { color: COR.apagado }]} numberOfLines={2}>{fala ? fala.replace(/\n/g, ' ') : 'sem fala neste momento'}</Text>
                    <View style={s.lgPasso}>
                      {[-0.5, -0.1].map((d) => (
                        <Pressable key={d} style={({ pressed }) => [s.lgPassoBtn, pressed && s.sincBtnOn]} onPress={() => ajustarAtraso(d)} testID={`sinc${d}`}><Text style={s.lgPassoTxt}>{d === -0.5 ? '−0,5' : '−0,1'}</Text></Pressable>
                      ))}
                      <Animated.View style={[s.lgValor, { transform: [{ scale: pulso.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }] }]}>
                        <Text style={[s.sincVal, atraso !== 0 && { color: COR.roxoClaro }]} testID="sinc-valor">{atraso === 0 ? '0,0 s' : `${atraso > 0 ? '+' : '−'}${Math.abs(atraso).toFixed(1).replace('.', ',')} s`}</Text>
                        <Text style={s.sincSub}>{atraso === 0 ? 'sem ajuste' : 'ajuste da legenda'}</Text>
                      </Animated.View>
                      {[0.1, 0.5].map((d) => (
                        <Pressable key={d} style={({ pressed }) => [s.lgPassoBtn, pressed && s.sincBtnOn]} onPress={() => ajustarAtraso(d)} testID={`sinc+${d}`}><Text style={s.lgPassoTxt}>{d === 0.1 ? '+0,1' : '+0,5'}</Text></Pressable>
                      ))}
                    </View>
                    <Text style={s.lgDica}>Aparece cedo demais? <Text style={{ color: '#FFF' }}>+</Text>   ·   tarde demais? <Text style={{ color: '#FFF' }}>−</Text></Text>
                    <View style={s.lgAcoes}>
                      <Pressable style={[s.buscarBtn, { flex: 1, marginTop: 0 }]} onPress={() => setPainel('sinc')} testID="abrir-sinc">
                        <Ionicons name="pulse" size={15} color="#FFF" />
                        <Text style={s.buscarTxt}>Sincronizar pela fala</Text>
                      </Pressable>
                      {atraso !== 0 || escala !== 1 ? (
                        <Pressable style={s.lgZerar} onPress={() => ajustarAtraso(null)} testID="sinc-zerar" accessibilityLabel="Voltar ao original"><Ionicons name="refresh" size={16} color="#FFF" /></Pressable>
                      ) : null}
                    </View>
                    <View style={s.lgChips}>
                      <View style={[s.lgChip, escala !== 1 && { backgroundColor: 'rgba(124,92,255,0.18)' }]}>
                        <Ionicons name="speedometer-outline" size={12} color={escala !== 1 ? COR.roxoClaro : COR.mudo} />
                        <Text style={[s.lgChipTxt, escala !== 1 && { color: COR.roxoClaro }]}>{escala === 1 ? 'Velocidade original' : `Velocidade corrigida · ${nomeRazao(escala)}`}</Text>
                      </View>
                    </View>
                  </View>
                </>
              ) : null}

              {/* versões */}
              {busca.st === 'buscando' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}><ActivityIndicator color="#FFF" /><Text style={s.painelVazio}>{busca.passo || 'Procurando…'}</Text></View>
              ) : busca.st === 'erro' ? (
                <>
                  <Text style={s.painelVazio}>{busca.erro}</Text>
                  <Pressable style={s.buscarBtn} onPress={procurarLegendas}><Text style={s.buscarTxt}>Tentar de novo</Text></Pressable>
                </>
              ) : busca.st === 'ok' && !busca.itens.length ? (
                <>
                  <Text style={s.painelVazio}>Nenhuma legenda em português para este {faixa?.tipo === 'episode' ? 'episódio' : 'filme'}.</Text>
                  {busca.diag ? <Text style={[s.painelVazio, { fontSize: 9.5, opacity: 0.7 }]} selectable>{busca.diag}</Text> : null}
                  <Pressable style={s.buscarBtn} onPress={procurarLegendas}><Text style={s.buscarTxt}>Buscar de novo</Text></Pressable>
                </>
              ) : busca.st === 'ok' ? (
                <>
                  <Text style={s.painelRot}>VERSÕES · {busca.itens.length}</Text>
                  {busca.itens.map((o) => (
                    <Pressable key={o.id} onPress={() => usarLegenda(o)} disabled={!!busca.baixando} style={[s.legOp, legExt?.id === o.id && { borderColor: COR.roxo }]}>
                      <View style={{ flex: 1 }}>
                        <View style={s.legChips}>
                          <Text style={[s.legChip, o.lang === 'pt-BR' ? s.legChipBr : null]}>{o.lang === 'pt-BR' ? 'PT-BR' : 'PT'}</Text>
                          <Text style={s.legChip}>{o.id.startsWith('os:') ? 'OpenSubtitles' : 'SubDL'}</Text>
                          {o.exato ? <Text style={[s.legChip, s.legChipBr]}>Feita para este arquivo</Text> : null}
                          {o.pacote ? <Text style={s.legChip}>Temporada completa</Text> : null}
                        </View>
                        <Text style={s.legOpTxt} numberOfLines={2}>{o.nome}</Text>
                      </View>
                      {busca.baixando === o.id ? <ActivityIndicator color="#FFF" size="small" /> : legExt?.id === o.id ? <Ionicons name="checkmark" size={16} color="#FFF" /> : null}
                    </Pressable>
                  ))}
                </>
              ) : (
                <Pressable onPress={procurarLegendas} style={s.lgLink} hitSlop={6} testID="ver-versoes">
                  <Ionicons name="list" size={14} color={COR.roxoClaro} />
                  <Text style={s.lgLinkTxt}>{legExt ? 'Trocar de versão' : 'Escolher a versão'}</Text>
                  <Ionicons name="chevron-forward" size={14} color={COR.roxoClaro} />
                </Pressable>
              )}
            </ScrollView>
          </View>
        </View>
      ) : null}

      {painel === 'vel' ? (
        <View style={s.veu}>
          {/* fundo que fecha: irmão do painel (dentro de um Pressable a lista rolava com dificuldade) */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPainel('')} />
          <View style={[s.painel, { right: 0, width: 260 }]}>
            <Text style={s.painelTit}>Velocidade</Text>
            <ScrollView contentContainerStyle={{ paddingTop: 6, paddingBottom: 30 }}>
              {VELS.map((n) => <Opcao key={n} txt={n === 1 ? 'Normal' : `${String(n).replace('.', ',')}×`} on={vel === n} onPress={() => escolherVel(n)} />)}
            </ScrollView>
          </View>
        </View>
      ) : null}
      {painel === 'sinc' && legExt ? (
        <JanelaSinc player={player} cues={legExt.cues} pts={pontos.current} atraso={atraso} escala={escala} largura={Math.min(640, larg - 32)} linhas={alt < 480 ? 3 : 5} onEscolher={sincronizarCom} onFechar={() => setPainel('legendas')} />
      ) : null}

      {painel === 'lista' ? (
        <View style={s.veu}>
          {/* fundo que fecha: irmão do painel (dentro de um Pressable a lista rolava com dificuldade) */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPainel('')} />
          <View style={[s.painel, { left: 0, width: live ? 310 : Math.min(460, larg * 0.48) }]}>
            <Text style={s.painelRot}>{live ? `${(faixa?.sub || 'CANAIS').toUpperCase()} · ${todas().length}` : `TEMPORADA ${faixa?.temporada} · ${todas().length} EPISÓDIOS`}</Text>
            <FlatList
              data={todas()}
              keyExtractor={(f, i) => f.url + i}
              initialScrollIndex={Math.max(0, indice() - 2)}
              getItemLayout={(_, i) => (live ? { length: 47, offset: 47 * i, index: i } : { length: 92, offset: 92 * i, index: i })}
              contentContainerStyle={{ gap: 5, paddingTop: 10, paddingBottom: 30 }}
              renderItem={({ item: f, index: i }) => {
                const on = i === indice();
                // episódios: como na tela da série (imagem, nome, duração e sinopse)
                if (!live) {
                  const nome = (f.sub || '').split(' · ').slice(2).join(' · ') || f.sub || '';
                  return (
                    <Pressable onPress={() => ir(i)} style={[s.epLinha, on && { backgroundColor: COR.roxo }]}>
                      <View style={s.epThumb}>
                        {f.img ? <Image source={imgLeve(f.img, 'cena')} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={f.img} /> : <Ionicons name="play" size={18} color={COR.apagado} />}
                        {on ? <View style={s.epTocando}><Ionicons name="volume-high" size={14} color="#FFF" /></View> : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <Text style={s.epNome} numberOfLines={1}>{f.episodio}. {nome}</Text>
                          {f.dur ? <Text style={[s.epDur, on && { color: '#E6E0FF' }]}>{duracao(f.dur)}</Text> : null}
                        </View>
                        {f.sinopse ? <Text style={[s.epSin, on && { color: '#E6E0FF' }]} numberOfLines={2}>{f.sinopse}</Text> : on ? <Text style={[s.epSin, { color: '#E6E0FF' }]}>Tocando agora</Text> : null}
                      </View>
                    </Pressable>
                  );
                }
                return (
                  <Pressable onPress={() => ir(i)} style={[s.linha, on && { backgroundColor: COR.roxo }]}>
                    <Text style={[s.linhaNum, on && { color: '#E6E0FF' }]}>{live ? f.item.num || i + 1 : f.episodio}</Text>
                    <Text style={s.linhaTxt} numberOfLines={1}>{live ? f.titulo : (f.sub || '').split(' · ').slice(2).join(' · ') || f.sub}</Text>
                    {on ? <Text style={s.linhaTag}>TOCANDO</Text> : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

// PC: volume só do app — clique no alto-falante = mudo; arraste a barrinha
function VolumePC({ v, mudo, onMudar, onMudo }: { v: number; mudo: boolean; onMudar: (v: number) => void; onMudo: () => void }) {
  const nivel = mudo ? 0 : v;
  return (
    <View style={[s.pilula, { paddingRight: 14, gap: 8 }]}>
      <Pressable onPress={onMudo} hitSlop={8} accessibilityLabel={mudo ? 'Ligar o som' : 'Tirar o som'} testID="volume-mudo">
        <Ionicons name={nivel === 0 ? 'volume-mute' : nivel < 0.5 ? 'volume-low' : 'volume-high'} size={16} color="#FFF" />
      </Pressable>
      <View style={{ width: 92 }} testID="volume-barra">
        <Barra fracao={nivel} onArrastando={(f) => { if (f != null) onMudar(f); }} onSoltar={onMudar} />
      </View>
      <Text style={[s.pilulaTxt, { width: 26, textAlign: 'right' }]}>{Math.round(nivel * 100)}</Text>
    </View>
  );
}
function Pilula({ icone, txt, onPress, direita }: { icone: keyof typeof Ionicons.glyphMap; txt: string; onPress: () => void; direita?: boolean }) {
  return (
    <Pressable onPress={onPress} style={s.pilula}>
      {!direita ? <Ionicons name={icone} size={14} color="#FFF" /> : null}
      <Text style={s.pilulaTxt}>{txt}</Text>
      {direita ? <Ionicons name={icone} size={14} color="#FFF" /> : null}
    </Pressable>
  );
}
/** Sincronizar pela fala: faixa sobre o vídeo com as falas de 2 min antes até 1 min depois, aberta na de agora.
 * A lista não anda sozinha (dá para rolar para trás quando a legenda está muito atrasada); só o destaque acompanha. */
const ALT_FALA = 50;
function JanelaSinc({ player, cues, pts, atraso, escala, largura, linhas: n, onEscolher, onFechar }: { player: any; cues: Cue[]; pts: [number, number][]; atraso: number; escala: number; largura: number; linhas: number; onEscolher: (c: number) => void; onFechar: () => void }) {
  const agoraT = () => tempoLegenda(player.currentTime || 0, pts, escala, atraso);
  const [t, setT] = useState(agoraT);
  useEffect(() => { const id = setInterval(() => setT(agoraT()), 250); return () => clearInterval(id); }, [player, pts, atraso, escala]); // eslint-disable-line react-hooks/exhaustive-deps
  // janela fixa ao abrir
  const [faixa] = useState(() => {
    const t0 = agoraT();
    let ini = cues.findIndex((x) => x[1] >= t0 - 120); if (ini < 0) ini = Math.max(0, cues.length - 1);
    let fim = cues.findIndex((x) => x[0] > t0 + 60); if (fim < 0) fim = cues.length;
    let atual = cues.findIndex((x) => x[1] >= t0); if (atual < 0) atual = cues.length - 1;
    return { ini, itens: cues.slice(ini, Math.max(ini + 1, fim)), foco: Math.max(0, atual - ini - Math.floor(n / 2)) };
  });
  const atualIdx = cues.findIndex((x) => x[0] <= t && x[1] >= t);
  return (
    <View style={[s.jsCaixa, { width: largura, marginLeft: -largura / 2 }]} testID="janela-sinc">
      <View style={s.jsTopo}>
        <Ionicons name="pulse" size={15} color={COR.roxoClaro} />
        <Text style={s.jsTit}>Toque na fala no instante em que ela começar</Text>
        <Pressable onPress={onFechar} hitSlop={10} style={s.lgFechar} accessibilityLabel="Fechar"><Ionicons name="close" size={16} color="#FFF" /></Pressable>
      </View>
      <FlatList
        data={faixa.itens}
        style={{ height: ALT_FALA * n }}
        keyExtractor={(_, k) => String(faixa.ini + k)}
        initialScrollIndex={Math.min(faixa.foco, Math.max(0, faixa.itens.length - n))}
        getItemLayout={(_, k) => ({ length: ALT_FALA, offset: ALT_FALA * k, index: k })}
        showsVerticalScrollIndicator
        renderItem={({ item: c, index: k }) => {
          const agora = faixa.ini + k === atualIdx;
          return (
            <Pressable onPress={() => onEscolher(c[0])} style={({ pressed }) => [s.jsLinha, agora && s.jsLinhaAgora, pressed && { backgroundColor: COR.roxo }]}>
              <Text style={[s.jsTxt, agora && { color: '#FFF' }]} numberOfLines={1}>{c[2].replace(/\n/g, ' ')}</Text>
              {agora ? <Text style={s.jsSelo}>na legenda agora</Text> : null}
            </Pressable>
          );
        }}
      />
      {n > 3 ? <Text style={s.jsDica}>Não achou a fala? Role a lista. O ajuste vale daqui para a frente.</Text> : null}
    </View>
  );
}

/** contagem do card do próximo episódio: 1:42 ou 42 s */
function contagem(seg: number) {
  const t = Math.max(0, Math.ceil(seg));
  return t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : `${t} s`;
}
/** nome da correção de velocidade da legenda (quadros por segundo) */
function nomeRazao(a: number) {
  const r: [number, string][] = [[23.976 / 25, '23,976 → 25 q/s'], [25 / 23.976, '25 → 23,976 q/s'], [24 / 25, '24 → 25 q/s'], [25 / 24, '25 → 24 q/s'], [23.976 / 24, '23,976 → 24 q/s'], [24 / 23.976, '24 → 23,976 q/s']];
  const m = r.find(([x]) => Math.abs(x - a) < 0.0005);
  return m ? m[1] : `${a.toFixed(3).replace('.', ',')}×`;
}

function Opcao({ txt, on, onPress }: { txt: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.opcao, on && { backgroundColor: COR.roxo }]}>
      <Text style={[s.opcaoTxt, on && { color: '#FFF', fontFamily: FONTE.textoForte }]}>{txt}</Text>
      {on ? <Ionicons name="checkmark" size={16} color="#FFF" /> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  pularAb: { position: 'absolute', right: 22, bottom: 24, height: 38, borderRadius: 12, flexDirection: 'row', alignItems: 'stretch', backgroundColor: 'rgba(255,255,255,0.95)', overflow: 'hidden' },
  pularAbBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 14, paddingRight: 12 },
  pularAbTecla: { fontFamily: FONTE.texto, fontSize: 11, color: 'rgba(11,11,12,0.4)', marginLeft: 2 },
  pularAbDiv: { width: StyleSheet.hairlineWidth * 2, backgroundColor: 'rgba(0,0,0,0.15)', marginVertical: 0 },
  pularAbX: { width: 34, alignItems: 'center', justifyContent: 'center' },
  avisoPulo: { position: 'absolute', right: 22, bottom: 24, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: 'rgba(20,20,24,0.92)', borderWidth: 1, borderColor: 'rgba(139,92,246,0.35)' },
  avisoPuloTxt: { fontFamily: FONTE.texto, fontSize: 12.5, color: '#EEE' },
  avisoPuloBtn: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: COR.roxoClaro },
  pularAbTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: '#0B0B0C' },
  tela: { flex: 1, backgroundColor: '#000' },
  icones: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  buscaBox: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.62)', alignItems: 'center', gap: 2 },
  buscaDelta: { fontFamily: FONTE.titulo, fontSize: 24, color: '#FFF' },
  buscaAlvo: { fontFamily: FONTE.texto, fontSize: 13, color: 'rgba(255,255,255,0.8)' },
  previa: { position: 'absolute', bottom: 58, width: 168, marginLeft: -84, alignItems: 'center', gap: 6 },
  previaTxt: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF', backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' },
  diag: { position: 'absolute', left: 16, top: 70, padding: 10, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.75)', gap: 2 },
  diagTxt: { fontFamily: FONTE.texto, fontSize: 11.5, color: '#FFF' },
  epLinha: { height: 87, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 7, borderRadius: 12, backgroundColor: COR.superficie2 },
  epThumb: { width: 128, height: 72, borderRadius: 9, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  epTocando: { position: 'absolute', left: 6, bottom: 6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COR.roxo },
  epNome: { flex: 1, fontFamily: FONTE.titulo, fontSize: 12.5, color: '#FFF' },
  epDur: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  epSin: { fontFamily: FONTE.texto, fontSize: 11, color: '#AEB4C2', lineHeight: 15, marginTop: 3 },
  rapido: { position: 'absolute', top: 18, alignSelf: 'center', height: 34, borderRadius: 17, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.6)' },
  rapidoTxt: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF' },
  cadeado: { position: 'absolute', alignSelf: 'center', bottom: 28, height: 42, borderRadius: 21, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.95)' },
  cadeadoTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: '#0B0B0C' },
  dica: { position: 'absolute', right: 22, top: 22, width: 290, padding: 14, borderRadius: 16, backgroundColor: 'rgba(16,16,22,0.94)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  dicaTit: { fontFamily: FONTE.titulo, fontSize: 14, color: '#FFF' },
  dicaSub: { fontFamily: FONTE.texto, fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 3, lineHeight: 16 },
  gesto: { position: 'absolute', top: '50%', marginTop: -75, width: 60, paddingVertical: 12, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', gap: 8 },
  gestoTrilho: { width: 6, height: 90, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', justifyContent: 'flex-end', overflow: 'hidden' },
  gestoBarra: { width: 6, borderRadius: 3, backgroundColor: '#FFF' },
  gestoTxt: { fontFamily: FONTE.titulo, fontSize: 11, color: '#FFF' },
  toque2: { position: 'absolute', top: 0, bottom: 0, width: '32%', backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center', gap: 4 },
  toque2Txt: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF' },
  centro: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 30 },
  msg: { fontFamily: FONTE.titulo, fontSize: 15, color: '#FFF', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.6)', padding: 14, borderRadius: RAIO.md, overflow: 'hidden' },
  aviso: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: RAIO.pilula, overflow: 'hidden', marginTop: 120 },
  grad: { position: 'absolute', left: 0, right: 0, height: 110 },
  topo: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingTop: 14 },
  redondo: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  titulo: { fontFamily: FONTE.titulo, fontSize: 16, color: '#FFF' },
  sub: { fontFamily: FONTE.texto, fontSize: 11, color: COR.texto2 },
  aoVivo: { backgroundColor: COR.aoVivo, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 },
  aoVivoTxt: { fontFamily: FONTE.titulo, fontSize: 10, color: '#FFF' },
  meio: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 56 },
  lado: { alignItems: 'center', gap: 2 },
  ladoTxt: { fontFamily: FONTE.textoForte, fontSize: 9, color: '#FFF' },
  play: { width: 62, height: 62, borderRadius: 31, backgroundColor: 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center' },
  base: { position: 'absolute', left: 22, right: 22, bottom: 12 },
  tempo: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF' },
  restam: { fontFamily: FONTE.texto, fontSize: 12, color: COR.texto2 },
  agora: { fontFamily: FONTE.textoForte, fontSize: 12, color: '#FFF' },
  prox: { fontFamily: FONTE.texto, fontSize: 11, color: COR.texto2, marginTop: 2 },
  pilula: { height: 32, borderRadius: RAIO.pilula, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.14)' },
  pilulaTxt: { fontFamily: FONTE.textoForte, fontSize: 11.5, color: '#FFF' },
  card: { position: 'absolute', right: 22, bottom: 70, width: 300, backgroundColor: 'rgba(15,17,24,0.96)', borderRadius: RAIO.lg, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', padding: 14 },
  cardRot: { fontFamily: FONTE.titulo, fontSize: 10, color: COR.roxoClaro, letterSpacing: 0.6 },
  cardTit: { fontFamily: FONTE.titulo, fontSize: 13.5, color: '#FFF', marginTop: 2 },
  cardSub: { fontFamily: FONTE.texto, fontSize: 11, color: COR.mudo },
  voltarPip: { height: 38, paddingHorizontal: 18, marginTop: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF' },
  cardBtn: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  cardBtnTxt: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF' },
  lgPainel: { paddingTop: 14 },
  lgTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  lgFechar: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  lgAtiva: { height: 52, backgroundColor: COR.roxo },
  lgReligar: { height: 52, borderWidth: 1, borderColor: 'rgba(155,133,255,0.45)' },
  lgVersao: { fontFamily: FONTE.texto, fontSize: 10.5, color: 'rgba(255,255,255,0.72)', marginTop: 2 },
  lgCard: { marginTop: 6, padding: 12, borderRadius: 14, backgroundColor: COR.superficie2, gap: 10 },
  lgAgoraRot: { fontFamily: FONTE.titulo, fontSize: 9, letterSpacing: 0.6, color: COR.mudo },
  lgAgora: { fontFamily: FONTE.textoForte, fontSize: 13, lineHeight: 18, color: '#FFF', marginTop: -6, minHeight: 36 },
  lgPasso: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  lgPassoBtn: { width: 46, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  lgPassoTxt: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF', fontVariant: ['tabular-nums'] },
  lgValor: { flex: 1, alignItems: 'center' },
  lgDica: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, textAlign: 'center', marginTop: -2 },
  lgAcoes: { flexDirection: 'row', gap: 8 },
  lgZerar: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  lgChips: { flexDirection: 'row' },
  lgChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.06)' },
  lgChipTxt: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  lgLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, alignSelf: 'flex-start' },
  lgLinkTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: COR.roxoClaro },
  jsCaixa: { position: 'absolute', left: '50%', bottom: 16, padding: 12, borderRadius: 16, backgroundColor: 'rgba(12,13,19,0.88)', gap: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  jsTopo: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  jsTit: { flex: 1, fontFamily: FONTE.titulo, fontSize: 12.5, color: '#FFF' },
  jsLinha: { height: ALT_FALA - 6, marginBottom: 6, borderRadius: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.05)', borderLeftWidth: 3, borderLeftColor: 'transparent' },
  jsLinhaAgora: { backgroundColor: 'rgba(124,92,255,0.16)', borderLeftColor: COR.roxo },
  jsTxt: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 13, color: '#C9CED9' },
  jsSelo: { fontFamily: FONTE.texto, fontSize: 10, color: COR.roxoClaro },
  jsDica: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 2 },
  veu: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)' },
  painel: { position: 'absolute', top: 0, bottom: 0, width: 300, backgroundColor: 'rgba(15,17,24,0.97)', paddingHorizontal: 16, paddingTop: 16 },
  painelTit: { fontFamily: FONTE.titulo, fontSize: 16, color: '#FFF' },
  painelRot: { fontFamily: FONTE.titulo, fontSize: 10, color: COR.roxoClaro, letterSpacing: 0.6, marginTop: 12 },
  painelVazio: { fontFamily: FONTE.texto, fontSize: 11.5, color: COR.mudo, marginTop: 6 },
  opcao: { height: 38, borderRadius: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COR.superficie2, marginTop: 6 },
  opcaoTxt: { fontFamily: FONTE.texto, fontSize: 12.5, color: '#C9CED9' },
  legenda: { position: 'absolute', left: 40, right: 40, alignItems: 'center' },
  legendaTxt: { fontFamily: FONTE.textoForte, color: '#FFF', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 6, overflow: 'hidden', textShadowColor: '#000', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
  sinc: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  sincBtn: { height: 34, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COR.superficie2 },
  sincBtnTxt: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF' },
  sincVal: { fontFamily: FONTE.titulo, fontSize: 15, color: '#FFF', fontVariant: ['tabular-nums'] },
  sincSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 1 },
  sincBtnOn: { backgroundColor: COR.roxo, transform: [{ scale: 0.94 }] },
  buscarBtn: { height: 40, borderRadius: 11, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COR.roxo },
  buscarTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: '#FFF' },
  legOp: { minHeight: 48, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 8, marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COR.superficie2, borderWidth: 1, borderColor: 'transparent' },
  legChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 4 },
  legChip: { fontFamily: FONTE.textoForte, fontSize: 10, color: '#D6D9E2', backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  legChipBr: { color: '#FFF', backgroundColor: COR.roxo },
  legOpTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: '#FFF' },
  falaLinha: { height: 52, marginBottom: 6, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COR.superficie2 },
  falaTempo: { width: 44, fontFamily: FONTE.titulo, fontSize: 10, color: COR.apagado },
  falaTxt: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 12, color: '#FFF' },
  linha: { height: 42, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COR.superficie2 },
  linhaNum: { width: 26, fontFamily: FONTE.titulo, fontSize: 10.5, color: COR.apagado, textAlign: 'center' },
  linhaTxt: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 12, color: '#FFF' },
  linhaTag: { fontFamily: FONTE.titulo, fontSize: 8.5, color: '#FFF', backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
});
