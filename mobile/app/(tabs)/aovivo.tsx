// Ao vivo (como na TV): categorias | canais com o programa de agora | miniplayer com a programação.
// Toque escolhe o canal (toca no mini); toque de novo ou no vídeo abre em tela cheia. Segure para favoritar.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { CHEIO } from '@/lib/pc';
import { controleHls, usaHlsJs, videoDoRef } from '@/lib/hlspc';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Categorias from '@/components/Categorias';
import { Cinza, Vazio, Vinheta } from '@/components/ui';
import { alternarFavorito, favoritos, recentes, type Item } from '@/lib/armazem';
import { agoraEProximo, epgDe, hm } from '@/lib/epg';
import { fecharMini } from '@/lib/mini';
import { marcasDaLista } from '@/lib/disponivel';
import { alternarLembrete, useLembretes } from '@/lib/lembretes';
import { tocar } from '@/lib/fila';
import { useCatalogo } from '@/lib/useCatalogo';
import { avisoLimite, urlDe } from '@/lib/xtream';
import { aoPerderTela, pegarTela, soltarTela } from '@/lib/telas';
import { semAdulto } from '@/lib/semAdulto';
import { COR, FONTE, RAIO } from '@/lib/tema';

export default function AoVivo() {
  const prm = useLocalSearchParams<{ canal?: string; cat?: string }>();
  const { lista, cats, todos, carregando, erro } = useCatalogo('live');
  const [catSel, setCat] = useState('todos');
  const cat = useDeferredValue(catSel); // marca a categoria na hora; a lista troca logo depois sem travar
  const [favs, setFavs] = useState<Set<string>>(new Set());
  const [vistos, setVistos] = useState<string[]>([]);
  const [sel, setSel] = useState<Item | null>(null);
  const [, setTickReal] = useState(0);
  // a programação chega canal por canal: junta as chegadas e redesenha no máximo 2x por segundo
  const tickPend = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setTick = useCallback((_f?: (t: number) => number) => {
    if (tickPend.current) return;
    tickPend.current = setTimeout(() => { tickPend.current = null; setTickReal((t) => t + 1); }, 500);
  }, []);
  useEffect(() => () => { if (tickPend.current) clearTimeout(tickPend.current); }, []);
  // a barrinha de progresso de cada canal anda sozinha (redesenha a cada 1 min com a tela aberta)
  useEffect(() => { const t = setInterval(() => { if (foco.current) setTickReal((x) => x + 1); }, 60000); return () => clearInterval(t); }, []);
  const [carregandoMini, setCarregandoMini] = useState(false);
  const [erroMini, setErroMini] = useState('');
  const listaRef = useRef<FlatList<Item>>(null);
  const lembretes = useLembretes();
  const [avisoLembrete, setAvisoLembrete] = useState('');
  const foco = useRef(true);

  const player = useVideoPlayer(null, (p) => { p.muted = false; });
  // PC: .m3u8 pelo hls.js (o leitor do Chromium travava no Windows)
  const vref = useRef<any>(null);
  const hls = useRef(controleHls()).current;
  useEffect(() => () => hls.soltar(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const tocarMini = (url: string | null) => {
    hls.soltar();
    // telas simultâneas: a prévia também ocupa uma tela da conta
    if (!url) soltarTela('aovivo');
    else pegarTela(lista, 'Ao vivo', 'aovivo').then((m) => { if (m && foco.current) { hls.soltar(); player.replace(null); setErroMini(m); } });
    if (url && usaHlsJs(url)) { player.replace(null); hls.ligar(() => videoDoRef(vref), url, () => setErroMini('Este canal está fora do ar agora.')); return; }
    player.replace(url);
    if (url) player.play();
  };

  useFocusEffect(useCallback(() => {
    foco.current = true;
    if (!lista) return;
    favoritos(lista.id, 'live').then((f) => marcasDaLista(lista, 'g_favs', f, ['live'], (it) => setFavs(new Set(it.map((x) => x.id)))));
    recentes(lista.id).then((r) => semAdulto(r.filter((x) => x.item.tipo === 'live'), [lista], (x) => ({ item: x.item, titulo: x.titulo, lista: lista.id }))).then((r) => setVistos(r.map((x) => x.item.id)));
    if (sel) tocarMini(urlDe(lista, sel));
    return () => { foco.current = false; player.pause(); tocarMini(null); };
  }, [lista, sel?.id])); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => aoPerderTela((m) => { if (foco.current) { hls.soltar(); player.replace(null); setErroMini(m); } }, 'aovivo'), [player]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const a = player.addListener('statusChange', ({ status: s }) => {
      setCarregandoMini(s === 'loading');
      setErroMini(s === 'error' ? 'Este canal está fora do ar agora.' : '');
      if (s === 'error') avisoLimite(lista).then((a) => { if (a) setErroMini(a); });
    });
    return () => a.remove();
  }, [player, lista]);

  // veio da Início / lembrete: abre a categoria do canal e seleciona
  useEffect(() => {
    if (!prm.canal || !todos.length) return;
    const it = todos.find((x) => x.id === prm.canal);
    if (!it) return;
    setCat(it.cat || 'todos');
    escolher(it);
  }, [prm.canal, todos.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const nomeCat = useMemo(() => new Map(cats.map((c) => [c.id, c.nome])), [cats]);
  const contagem = useMemo(() => { const m = new Map<string, number>(); todos.forEach((x) => m.set(x.cat || '', (m.get(x.cat || '') || 0) + 1)); return m; }, [todos]);
  const listaCats = useMemo(() => [
    { id: 'todos', nome: 'Todos os canais', total: todos.length },
    { id: 'fav', nome: 'Favoritos', total: favs.size },
    { id: 'vistos', nome: 'Assistidos', total: vistos.length },
    ...cats.map((c) => ({ id: c.id, nome: c.nome, bloqueada: c.bloqueada, total: c.bloqueada ? undefined : contagem.get(c.id) || 0 })),
  ], [cats, todos.length, favs.size, vistos.length, contagem]);

  const canais = useMemo(() => {
    if (cat === 'fav') return todos.filter((x) => favs.has(x.id));
    if (cat === 'vistos') { const m = new Map(todos.map((x) => [x.id, x])); return vistos.map((id) => m.get(id)).filter(Boolean) as Item[]; }
    if (cat !== 'todos') return todos.filter((x) => x.cat === cat);
    return todos;
  }, [todos, cat, favs, vistos]);

  function escolher(it: Item) {
    fecharMini(); // não toca dois vídeos ao mesmo tempo
    if (!lista) return;
    if (sel?.id === it.id) return telaCheia(it);
    setSel(it);
    setErroMini('');
    tocarMini(urlDe(lista, it));
  }
  function telaCheia(it: Item) {
    if (!lista) return;
    const i = Math.max(0, canais.findIndex((x) => x.id === it.id));
    player.pause();
    tocarMini(null);
    tocar(canais.map((c) => ({ url: urlDe(lista, c), titulo: c.nome, sub: nomeCat.get(c.cat || ''), tipo: 'live' as const, item: c, img: c.img })), i);
    router.push('/player');
  }
  async function favoritar(it: Item) {
    if (!lista) return;
    const on = await alternarFavorito(lista.id, it);
    setFavs((f) => { const n = new Set(f); if (on) n.add(it.id); else n.delete(it.id); return n; });
  }

  const epgSel = sel && lista ? epgDe(lista, sel.id, 4, () => setTick((t) => t + 1)) : null;
  const { agora, proximo } = agoraEProximo(epgSel);
  const prog = agora ? Math.min(1, (Date.now() / 1000 - agora.inicio) / (agora.fim - agora.inicio)) : 0;
  const tituloCat = listaCats.find((c) => c.id === catSel)?.nome || '';

  return (
    <SafeAreaView edges={['top', 'right']} style={{ flex: 1, backgroundColor: COR.fundo, flexDirection: 'row' }}>
      <Categorias cats={listaCats} ativa={catSel} onEscolher={(id) => { setCat(id); listaRef.current?.scrollToOffset({ offset: 0, animated: false }); }} largura={196} />

      <View style={s.colCanais}>
        <View style={s.cab}><Text style={s.cabTit} numberOfLines={1}>{tituloCat}</Text><Text style={s.cabSub}>{cat !== catSel ? '…' : `${canais.length.toLocaleString('pt-BR')} canais`}</Text></View>
        {carregando ? <CanaisCinza />
          : erro ? <Vazio icone="cloud-offline-outline" texto={erro} />
          : !canais.length ? <Vazio icone="tv-outline" texto={cat === 'fav' ? 'Nenhum favorito. Segure um canal para favoritar.' : cat === 'vistos' ? 'Os canais que você assistir aparecem aqui.' : 'Nenhum canal nesta categoria.'} />
          : (
            <FlatList
              ref={listaRef}
              data={canais}
              keyExtractor={(x) => x.id}
              contentContainerStyle={{ paddingBottom: 40, gap: 5 }}
              initialNumToRender={14}
              windowSize={7}
              getItemLayout={(_, i) => ({ length: 47, offset: 47 * i, index: i })}
              renderItem={({ item, index }) => {
                const on = sel?.id === item.id;
                const ep = lista ? epgDe(lista, item.id, 2, () => setTick((t) => t + 1)) : null;
                const ag = agoraEProximo(ep).agora;
                const conteudo = (
                  <>
                    <Text style={[s.num, on && { color: '#E6E0FF' }]}>{item.num || index + 1}</Text>
                    <View style={s.logo}>{item.img ? <Image source={item.img} style={{ width: 38, height: 24 }} contentFit="contain" recyclingKey={item.img} /> : <Ionicons name="tv-outline" size={14} color={COR.apagado} />}</View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.nome} numberOfLines={1}>{item.nome}</Text>
                      <Text style={[s.prog, on && { color: '#E6E0FF' }]} numberOfLines={1}>{ag ? ag.titulo : cat === 'todos' || cat === 'fav' || cat === 'vistos' ? nomeCat.get(item.cat || '') || '' : ''}</Text>
                      {/* quanto já passou do programa de agora (branca no canal escolhido) */}
                      {ag ? <View style={[s.progTrilho, on && { backgroundColor: 'rgba(255,255,255,0.28)' }]}><View style={[s.progBarra, on && { backgroundColor: '#FFF' }, { width: `${Math.max(0, Math.min(100, ((Date.now() / 1000 - ag.inicio) / Math.max(1, ag.fim - ag.inicio)) * 100))}%` }]} /></View> : null}
                    </View>
                    {favs.has(item.id) ? <Ionicons name="star" size={13} color={COR.amarelo} /> : null}
                  </>
                );
                return (
                  <Pressable onPress={() => escolher(item)} onLongPress={() => favoritar(item)} delayLongPress={450}>
                    {on ? <LinearGradient colors={['#8F73FF', '#5E3FE6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.canal, { borderColor: '#B5A3FF' }]}>{conteudo}</LinearGradient>
                      : <View style={s.canal}>{conteudo}</View>}
                  </Pressable>
                );
              }}
            />
          )}
        <Vinheta altura={50} />
      </View>

      <View style={s.colMini}>
        <Pressable onPress={() => sel && telaCheia(sel)} style={s.mini}>
          {sel ? <VideoView ref={vref} player={player} style={[StyleSheet.absoluteFill, CHEIO]} contentFit="contain" nativeControls={false} /> : (
            <View style={s.miniVazio}><Ionicons name="tv-outline" size={28} color={COR.apagado} /><Text style={s.miniVazioTxt}>Escolha um canal</Text></View>
          )}
          {sel ? <View style={s.aoVivo}><Text style={s.aoVivoTxt}>AO VIVO</Text></View> : null}
          {sel && carregandoMini && !erroMini ? <View style={s.centro}><ActivityIndicator color="#FFF" /></View> : null}
          {erroMini ? <View style={s.centro}><Text style={s.erroMini}>{erroMini}</Text></View> : null}
          {sel ? <View style={s.expandir}><Ionicons name="expand" size={15} color="#FFF" /></View> : null}
        </Pressable>
        {sel ? (
          <View style={{ marginTop: 10 }}>
            <Text style={s.selNome} numberOfLines={1}>{sel.nome}</Text>
            <Text style={s.selSub} numberOfLines={1}>Canal {sel.num || ''}{nomeCat.get(sel.cat || '') ? ` · ${nomeCat.get(sel.cat || '')}` : ''}</Text>
            {agora ? (
              <>
                <Text style={s.agora} numberOfLines={1}>Agora · {hm(agora.inicio)} – {hm(agora.fim)} · {agora.titulo}</Text>
                <View style={s.trilho}><View style={[s.barra, { width: `${prog * 100}%` }]} /></View>
              </>
            ) : epgSel ? <Text style={s.semEpg}>Programação indisponível para este canal.</Text> : null}
            {proximo ? (
              <View style={s.seguirLinha}>
                <Text style={[s.proximo, { flex: 1, marginTop: 0 }]} numberOfLines={1}>A seguir · {hm(proximo.inicio)} · {proximo.titulo}</Text>
                <Pressable hitSlop={8} accessibilityLabel="Lembrar quando começar" onPress={async () => {
                  const r = await alternarLembrete({ canal: sel.id, cat: sel.cat, nomeCanal: sel.nome, titulo: proximo.titulo, inicio: proximo.inicio });
                  setAvisoLembrete(r === true ? `Vou te avisar às ${hm(proximo.inicio - 120)}` : r === false ? 'Lembrete cancelado' : r);
                  setTimeout(() => setAvisoLembrete(''), 3000);
                }} style={[s.sino, lembretes.tem(sel.id, proximo.inicio) && s.sinoOn]}>
                  <Ionicons name={lembretes.tem(sel.id, proximo.inicio) ? 'notifications' : 'notifications-outline'} size={14} color={lembretes.tem(sel.id, proximo.inicio) ? '#FFF' : COR.texto2} />
                </Pressable>
              </View>
            ) : null}
            {avisoLembrete ? <Text style={s.avisoLembrete}>{avisoLembrete}</Text> : null}
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  seguirLinha: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  sino: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  sinoOn: { backgroundColor: COR.roxo },
  avisoLembrete: { fontFamily: FONTE.textoForte, fontSize: 10.5, color: COR.roxoClaro, marginTop: 4 },
  colCanais: { flex: 1.1, paddingHorizontal: 10, paddingTop: 12 },
  cab: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8, paddingHorizontal: 2 },
  cabTit: { flex: 1, fontFamily: FONTE.titulo, fontSize: 15, color: COR.texto },
  cabSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  canal: { height: 42, borderRadius: 12, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, gap: 8 },
  num: { width: 26, fontFamily: FONTE.titulo, fontSize: 10, color: COR.apagado, textAlign: 'center' },
  logo: { width: 42, height: 28, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  nome: { fontFamily: FONTE.textoForte, fontSize: 12, color: COR.texto },
  prog: { fontFamily: FONTE.texto, fontSize: 10, color: COR.mudo },
  progTrilho: { height: 2.5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)', marginTop: 3, marginRight: 4, overflow: 'hidden' },
  progBarra: { height: 2.5, borderRadius: 2, backgroundColor: COR.aoVivo },
  colMini: { flex: 1, paddingTop: 12, paddingRight: 16, paddingLeft: 4 },
  mini: { aspectRatio: 16 / 9, width: '100%', borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' },
  miniVazio: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COR.superficie },
  miniVazioTxt: { fontFamily: FONTE.texto, fontSize: 12, color: COR.mudo },
  aoVivo: { position: 'absolute', top: 8, left: 8, backgroundColor: COR.aoVivo, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 2 },
  aoVivoTxt: { fontFamily: FONTE.titulo, fontSize: 10, color: '#FFF' },
  centro: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 12 },
  erroMini: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF', textAlign: 'center' },
  expandir: { position: 'absolute', right: 8, bottom: 8, width: 26, height: 26, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  selNome: { fontFamily: FONTE.titulo, fontSize: 15, color: COR.texto },
  selSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  agora: { fontFamily: FONTE.textoForte, fontSize: 11.5, color: COR.texto, marginTop: 10 },
  trilho: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 6, overflow: 'hidden' },
  barra: { height: 4, backgroundColor: COR.aoVivo },
  proximo: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 6 },
  semEpg: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 10 },
});

// carregando: linhas cinza no formato dos canais (número, logo, nome e programa)
function CanaisCinza() {
  return (
    <View style={{ flex: 1, gap: 5, overflow: 'hidden' }}>
      {Array.from({ length: 9 }, (_, i) => (
        <View key={i} style={s.canal}>
          <View style={{ width: 26, alignItems: 'center' }}><Cinza largura={12} altura={8} raio={4} /></View>
          <Cinza largura={42} altura={28} raio={6} />
          <View style={{ flex: 1 }}>
            <Cinza largura={`${50 + ((i * 17) % 30)}%`} altura={9} raio={5} />
            <Cinza largura={`${30 + ((i * 11) % 25)}%`} altura={7} raio={4} style={{ marginTop: 6 }} />
          </View>
        </View>
      ))}
    </View>
  );
}
