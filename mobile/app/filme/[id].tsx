// Filme (deitado): imagem de fundo, capa à esquerda e as informações ao lado (TMDB completa o que faltar).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Sinopse from '@/components/Sinopse';
import { SafeAreaView } from 'react-native-safe-area-context';
import { alternarDepois, alternarFavorito, depois, ehFavorito, favoritos, naListaDepois, guardarPosicao, posicoes, type Item } from '@/lib/armazem';
import BotaoBaixar from '@/components/BotaoBaixar';
import Trailer from '@/components/Trailer';
import { chaveFilme, posicoesG, salvarPosicaoG } from '@/lib/historico';
import { useApp } from '@/lib/contexto';
import { tocar } from '@/lib/fila';
import { duracao, imgLeve, nota, restam } from '@/lib/formato';
import { meta } from '@/lib/site';
import { filme, urlDe, type InfoFilme } from '@/lib/xtream';
import { COR, FONTE, RAIO } from '@/lib/tema';

export default function Filme() {
  const p = useLocalSearchParams<{ id: string; nome: string; img: string; ext: string }>();
  const { lista } = useApp();
  const item: Item = { id: p.id, tipo: 'vod', nome: p.nome, img: p.img, ext: p.ext || undefined };
  const [info, setInfo] = useState<Partial<InfoFilme>>({});
  const [fav, setFav] = useState(false);
  const [naLista, setNaLista] = useState(false);
  const [verTrailer, setVerTrailer] = useState(false);
  const [cor, setCor] = useState(''); // cor principal da capa (vem do site junto com os dados do TMDB)
  const [pos, setPos] = useState({ pos: 0, dur: 0 });
  const url = lista ? urlDe(lista, item) : '';

  useEffect(() => {
    if (!lista) return;
    (async () => {
      const x = (await filme(lista, p.id)) || ({} as InfoFilme);
      setInfo(x);
      // o site sempre manda a cor da capa; o resto do TMDB só completa o que a lista não tem
      const t = await meta('movie', p.nome);
      if (t.found && t.cor) setCor(t.cor);
      if (!x.sinopse || !x.nota || !x.fundo || !x.trailer) {
        if (t.found) setInfo((a) => ({ ...a, sinopse: a.sinopse || t.overview, nota: a.nota || t.rating, ano: a.ano || t.year, duracao: a.duracao || (t.runtime ? t.runtime * 60 : 0), genero: a.genero || t.genres, fundo: a.fundo || t.backdrop, capa: a.capa || t.poster, trailer: a.trailer || t.trailer || '' }));
      }
    })();
  }, [lista, p.id, p.nome]);

  useFocusEffect(useCallback(() => {
    if (!lista) return;
    ehFavorito(lista.id, item).then(setFav);
    naListaDepois(lista.id, item).then(setNaLista);
    Promise.all([posicoes(lista.id), posicoesG()]).then(([m, g]) => setPos(m[url] || g[chaveFilme(p.nome)] || { pos: 0, dur: 0 }));
  }, [lista, p.id, url]));

  const assistir = async (doInicio: boolean) => {
    if (!lista) return;
    if (doInicio) { await guardarPosicao(lista.id, url, 0, 0); await salvarPosicaoG(chaveFilme(p.nome), 0, 0); }
    tocar([{ url, titulo: p.nome, tipo: 'vod', item, img: p.img }], 0);
    router.push('/player');
  };
  const capa = p.img || info.capa;
  const linha = [info.ano, duracao(info.duracao || 0), info.genero].filter(Boolean).join('   ·   ');

  return (
    <View style={{ flex: 1, backgroundColor: COR.fundo }}>
      {cor && !info.fundo ? (
        // sem imagem de fundo: gradiente da cor da capa que escurece até o preto
        <LinearGradient colors={[tom(cor, 0.6), tom(cor, 0.3), tom(cor, 0.1)]} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      ) : (
        <>
          {info.fundo || capa ? <Image source={imgLeve(info.fundo || capa, 'fundo')} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={info.fundo ? 0 : 18} /> : null}
          <LinearGradient colors={[COR.fundo, 'rgba(8,9,13,0.75)', 'rgba(8,9,13,0.35)']} locations={[0.35, 0.65, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          {/* com imagem de fundo: só um leve tom da cor da capa por cima */}
          {cor ? <LinearGradient colors={[tom(cor, 0.3), tom(cor, 0)]} start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 0.7 }} style={StyleSheet.absoluteFill} /> : null}
        </>
      )}
      <LinearGradient colors={['transparent', COR.fundo]} locations={[0.6, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, flexDirection: 'row' }}>
        <Pressable onPress={() => router.back()} style={s.voltar} hitSlop={12}><Ionicons name="chevron-back" size={22} color="#FFF" /></Pressable>
        <View style={s.capa}>{capa ? <Image source={capa} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name="film-outline" size={30} color={COR.apagado} />}</View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 36, paddingRight: 30, paddingBottom: 30 }}>
          <Text style={s.rot}>FILME</Text>
          <Text style={s.tit}>{p.nome}</Text>
          <View style={s.meta}>
            {info.nota ? <View style={s.nota}><Ionicons name="star" size={14} color={COR.amarelo} /><Text style={s.notaTxt}>{nota(info.nota)}</Text></View> : null}
            <Text style={s.metaTxt}>{linha}</Text>
          </View>
          {info.sinopse ? <Sinopse texto={info.sinopse} linhas={4} estilo={s.sinopse} porLinha={70} /> : null}
          {info.direcao || info.elenco ? <Text style={s.cred} numberOfLines={1}>{[info.direcao && `Direção: ${info.direcao}`, info.elenco && `Elenco: ${info.elenco}`].filter(Boolean).join('   ·   ')}</Text> : null}
          <View style={s.botoes}>
            <Pressable onPress={() => assistir(false)} style={[s.btn, s.btnClaro]}>
              <Ionicons name="play" size={15} color="#0B0B0C" />
              <Text style={[s.btnTxt, { color: '#0B0B0C' }]}>{pos.pos > 0 ? `Continuar · ${restam(pos.pos, pos.dur)}` : 'Assistir'}</Text>
            </Pressable>
            {pos.pos > 0 ? <Pressable onPress={() => assistir(true)} style={s.btn}><Text style={s.btnTxt}>Do início</Text></Pressable> : null}
            {lista && url ? <BotaoBaixar lista={lista.id} faixa={{ url, titulo: p.nome, tipo: 'vod', item, img: p.img || info.capa }} onAssistir={() => assistir(false)} /> : null}
            <Pressable onPress={async () => lista && setFav(await alternarFavorito(lista.id, item))} style={[s.btn, { width: 42, paddingHorizontal: 0 }]} accessibilityLabel={fav ? 'Tirar dos favoritos' : 'Favoritar'}>
              <Ionicons name={fav ? 'star' : 'star-outline'} size={18} color={fav ? COR.amarelo : '#FFF'} />
            </Pressable>
            <Pressable onPress={async () => lista && setNaLista(await alternarDepois(lista.id, item))} style={[s.btn, { width: 42, paddingHorizontal: 0 }]} accessibilityLabel={naLista ? 'Tirar de Assistir depois' : 'Assistir depois'}>
              <Ionicons name={naLista ? 'checkmark' : 'add'} size={20} color="#FFF" />
            </Pressable>
            {info.trailer ? (
              <Pressable onPress={() => setVerTrailer(true)} style={[s.btn, { width: 42, paddingHorizontal: 0 }]} accessibilityLabel="Trailer">
                <Ionicons name="logo-youtube" size={18} color="#FFF" />
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
      <Trailer url={info.trailer} titulo={p.nome} aberto={verTrailer} onFechar={() => setVerTrailer(false)} />
    </View>
  );
}

/** cor da capa com transparência; clareada demais (amarelo, branco) é escurecida para o texto branco continuar legível */
function tom(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const k = Math.min(1, 190 / Math.max(1, ...c));
  return `rgba(${c.map((v) => Math.round(v * k)).join(',')},${a})`;
}

const s = StyleSheet.create({
  voltar: { position: 'absolute', top: 12, left: 16, zIndex: 2, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  capa: { width: 150, height: 225, borderRadius: 14, overflow: 'hidden', backgroundColor: COR.superficie2, marginLeft: 70, marginTop: 40, marginRight: 24, alignItems: 'center', justifyContent: 'center' },
  rot: { fontFamily: FONTE.titulo, fontSize: 11, color: COR.roxoClaro, letterSpacing: 0.6 },
  tit: { fontFamily: FONTE.titulo, fontSize: 25, color: COR.texto, lineHeight: 30, marginTop: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 8, flexWrap: 'wrap' },
  nota: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  notaTxt: { fontFamily: FONTE.titulo, fontSize: 13, color: COR.amarelo },
  metaTxt: { fontFamily: FONTE.texto, fontSize: 12, color: COR.texto2 },
  sinopse: { fontFamily: FONTE.texto, fontSize: 12.5, color: '#C9CED9', lineHeight: 19, marginTop: 12 },
  cred: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 8 },
  botoes: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { height: 42, borderRadius: 12, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  btnClaro: { backgroundColor: '#FFF', borderColor: '#FFF' },
  btnTxt: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF' },
});
