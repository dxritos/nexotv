// Mini player no canto: o vídeo minimizado continua tocando enquanto você navega pelo app.
// Tocar no vídeo volta para a tela cheia; o X fecha.
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { CHEIO } from '@/lib/pc';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { guardarPosicao } from '@/lib/armazem';
import { useApp } from '@/lib/contexto';
import { arquivoDe } from '@/lib/downloads';
import { tocar } from '@/lib/fila';
import { fecharMini, useMini, type Mini } from '@/lib/mini';
import { aoPerderTela, soltarTela } from '@/lib/telas';
import { chaveFaixa, salvarPosicaoG } from '@/lib/historico';
import { COR, FONTE } from '@/lib/tema';

export default function MiniPlayer() {
  const mini = useMini();
  const caminho = usePathname();
  if (!mini || caminho === '/player') return null;
  return <Janela key={mini.faixas[mini.indice]?.url} mini={mini} />;
}

function Janela({ mini }: { mini: NonNullable<Mini> }) {
  const { lista } = useApp();
  const f = mini.faixas[mini.indice];
  const live = f?.tipo === 'live';
  const [carregando, setCarregando] = useState(true);
  const [tocando, setTocando] = useState(true);
  const [falhou, setFalhou] = useState(false);
  // começa vazio e só conecta um instante depois: dá tempo do player grande soltar a conexão dele
  const player = useVideoPlayer(null, (p) => { p.staysActiveInBackground = true; p.preservesPitch = true; });
  useEffect(() => {
    if (!f) return;
    const t = setTimeout(() => { player.replace({ uri: arquivoDe(f.url) || f.url }); player.play(); }, 600);
    return () => clearTimeout(t);
  }, [player]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let posto = false;
    const st = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        setCarregando(false);
        if (!posto && !live && mini.pos > 0) { player.currentTime = mini.pos; posto = true; }
      } else if (status === 'loading') setCarregando(true);
      else if (status === 'error') { setCarregando(false); setFalhou(true); }
    });
    const pl = player.addListener('playingChange', ({ isPlaying }) => setTocando(isPlaying));
    return () => { st.remove(); pl.remove(); };
  }, [player]); // eslint-disable-line react-hooks/exhaustive-deps

  // a vaga da tela caiu (outro aparelho ocupou o limite): para e avisa
  useEffect(() => aoPerderTela(() => { try { player.pause(); player.replace(null); } catch { /* ok */ } setCarregando(false); setFalhou(true); }), [player]);

  if (!f) return null;
  const salvar = () => { if (lista && !live) { const p = Math.floor(player.currentTime || 0), d = Math.floor(player.duration || 0); guardarPosicao(lista.id, f.url, p, d); salvarPosicaoG(chaveFaixa(f), p, d); } };
  const soltar = () => { player.pause(); try { player.replace(null); } catch { /* ok */ } };
  const expandir = () => { salvar(); soltar(); tocar(mini.faixas, mini.indice); fecharMini(); router.push('/player'); };
  const fechar = () => { salvar(); soltar(); fecharMini(); soltarTela(); };

  return (
    <View style={s.caixa} pointerEvents="box-none">
      <View style={s.janela}>
        <Pressable onPress={expandir} style={s.video} accessibilityLabel="Voltar para tela cheia">
          <VideoView player={player} style={[StyleSheet.absoluteFill, CHEIO]} contentFit="cover" nativeControls={false} />
          {carregando && !falhou ? <View style={s.centro}><ActivityIndicator color="#FFF" /></View> : null}
          {falhou ? <View style={s.centro}><Text style={s.falha}>Não deu para continuar aqui.{'\n'}Toque para abrir em tela cheia.</Text></View> : null}
          {live ? <View style={s.aoVivo}><Text style={s.aoVivoTxt}>AO VIVO</Text></View> : null}
        </Pressable>
        <View style={s.barra}>
          <Text style={s.tit} numberOfLines={1}>{f.titulo}</Text>
          <Pressable onPress={() => (player.playing ? player.pause() : player.play())} hitSlop={8} accessibilityLabel={tocando ? 'Pausar' : 'Tocar'}>
            <Ionicons name={tocando ? 'pause' : 'play'} size={17} color="#FFF" />
          </Pressable>
          <Pressable onPress={expandir} hitSlop={8} accessibilityLabel="Tela cheia"><Ionicons name="expand" size={16} color="#FFF" /></Pressable>
          <Pressable onPress={fechar} hitSlop={8} accessibilityLabel="Fechar"><Ionicons name="close" size={19} color="#FFF" /></Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  caixa: { position: 'absolute', right: 14, bottom: 14 },
  janela: { width: 250, borderRadius: 14, overflow: 'hidden', backgroundColor: '#0F1118', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', elevation: 12, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 14 },
  video: { width: 250, height: 140, backgroundColor: '#000' },
  centro: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  aoVivo: { position: 'absolute', left: 8, top: 8, backgroundColor: COR.aoVivo, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  aoVivoTxt: { fontFamily: FONTE.titulo, fontSize: 9, color: '#FFF' },
  barra: { height: 38, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10 },
  falha: { fontFamily: FONTE.textoForte, fontSize: 11, color: '#FFF', textAlign: 'center', paddingHorizontal: 12 },
  tit: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 11.5, color: '#FFF' },
});
