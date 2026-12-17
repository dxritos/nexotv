// Início (deitado): saudação + frase que muda, busca, data/hora e o (i) da lista;
// destaque da semana, "Continuar assistindo" e as fileiras (Top 10 da semana numerado).
import ListaH from '@/components/ListaH';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Network from 'expo-network';
import { Alert, Animated, FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cartaz, Cinza, notaTxt } from '@/components/ui';
import { alternarDepois, alternarFavorito, depois, ehFavorito, naListaDepois, posicoes, recentes, removerRecente, type Item, type Posicao, type Recente } from '@/lib/armazem';
import { useDownloads } from '@/lib/downloads';
import { useVitrine, type Destaque as TDestaque } from '@/lib/vitrine';
import { semAdulto } from '@/lib/semAdulto';
import { chaveEp, chaveFilme, migrarHistorico, posicoesG, recentesG, removerRecenteG, vistosG, type RecenteG } from '@/lib/historico';
import { marcasDaLista, useDisponiveis } from '@/lib/disponivel';
import { migrarMarcas } from '@/lib/historico';
import { urlDe } from '@/lib/xtream';
import { telasEmUso } from '@/lib/telas';
import { useTotais } from '@/lib/contagem';
import { useApp } from '@/lib/contexto';
import { tocar } from '@/lib/fila';
import { duracao, imgLeve, restam } from '@/lib/formato';
import { dataCurta, frase, hora, saudacao } from '@/lib/frases';
import { status } from '@/lib/site';
import { conta, contaDa } from '@/lib/xtream';
import { COR, FONTE, RAIO, tom } from '@/lib/tema';

type Conta = { exp: number; ativas: number; max: number; ok: boolean } | null;
const n = (x?: number) => (x == null ? '…' : x.toLocaleString('pt-BR'));

export default function Inicio() {
  const { lista, listas, escolher } = useApp();
  const { width, height: alt } = useWindowDimensions();
  const rolagem = useRef(new Animated.Value(0)).current;
  const [topoH, setTopoH] = useState(62);
  const [verTudo, setVerTudo] = useState<{ titulo: string; itens: Item[]; selos?: Record<string, string> } | null>(null);
  const ins = useSafeAreaInsets(); // câmera/bordas do celular deitado
  const [rec, setRec] = useState<RecenteG[]>([]);
  const [posG, setPosG] = useState<Record<string, Posicao>>({});
  const [visG, setVisG] = useState<Record<string, 1>>({});
  const [pos, setPos] = useState<Record<string, Posicao>>({});
  const [ct, setCt] = useState<Conta>(null);
  const [agora, setAgora] = useState(new Date());
  const [txt, setTxt] = useState(frase());
  const [info, setInfo] = useState(false);
  const tot = useTotais(lista, info);
  const [dep, setDep] = useState<Item[]>([]);
  const [ctErro, setCtErro] = useState(false);
  const [offline, setOffline] = useState(false);
  const { itens: downs } = useDownloads();
  const prontos = downs.filter((d) => d.estado === 'pronto').length;
  const { fileiras, estado: estadoVitrine, destaque } = useVitrine(lista, rec);
  // sugestões ainda chegando: banner e fileiras cinza no lugar
  const montando = !!lista && (estadoVitrine === '' || estadoVitrine === 'montando') && !fileiras.length;
  // títulos vistos em outra lista: acha o mesmo na lista atual (ou mostra como indisponível)
  const achados = useDisponiveis(lista, rec);
  const daqui = (r: RecenteG) => r.origem === lista?.id;
  const progresso = (r: RecenteG) => (daqui(r) ? pos[r.url] : undefined) || posG[r.item.tipo === 'series' ? chaveEp(r.titulo, r.temporada, r.episodio) : chaveFilme(r.titulo)];
  // filme visto até os créditos (antes de sair sozinho do histórico): não aparece; revendo pela metade, volta
  const terminado = (r: RecenteG) => {
    if (r.item.tipo !== 'vod' || !visG[chaveFilme(r.titulo)]) return false;
    const p = progresso(r);
    return !p || !p.dur || p.dur - p.pos <= Math.max(180, p.dur * 0.05);
  };
  const continuar = rec.filter((r) => (daqui(r) || achados[r.base]) && !terminado(r));
  const indisponiveis = rec.filter((r) => !daqui(r) && achados[r.base] === null && !terminado(r));

  useEffect(() => { const t = setInterval(() => { setAgora(new Date()); setTxt(frase()); }, 30000); return () => clearInterval(t); }, []);
  useFocusEffect(useCallback(() => {
    status('home', null);
    setTxt(frase());
    if (!lista) return;
    migrarHistorico(listas).then(() => { recentesG().then((r) => semAdulto(r, listas, (x) => ({ item: x.item, titulo: x.titulo, lista: x.origem }), true)).then(setRec); posicoesG().then(setPosG); vistosG().then(setVisG); });
    posicoes(lista.id).then(setPos);
    migrarMarcas(listas).then(() => depois(lista.id)).then((d) => marcasDaLista(lista, 'g_depois', d, ['vod', 'series'], (it) => semAdulto(it, listas, (x) => ({ item: x, lista: lista.id }), true).then(setDep))); // Início: nunca adulto
    // Conexões: telas abertas pelo NexoTV agora (o "em uso" do provedor costuma ficar em 0 ou desatualizado)
    Promise.all([conta(lista), telasEmUso(lista)]).then(([c, t]) => { setCt(c && t ? { ...c, ativas: t.uso, max: t.max || c.max } : c); setCtErro(false); }).catch(() => { setCt(null); setCtErro(true); });
    if (Platform.OS !== 'web') Network.getNetworkStateAsync().then((n) => setOffline(n.isConnected === false || n.isInternetReachable === false)).catch(() => {});
  }, [lista, listas]));

  const remover = (r: RecenteG) => {
    const ir = async () => { if (lista) await removerRecente(lista.id, r); setRec(await semAdulto(await removerRecenteG(r.base), listas, (x) => ({ item: x.item, titulo: x.titulo, lista: x.origem }), true)); };
    if (Platform.OS === 'web') return ir();
    Alert.alert('Tirar do "Continuar assistindo"?', r.titulo, [{ text: 'Cancelar', style: 'cancel' }, { text: 'Tirar', style: 'destructive', onPress: ir }]);
  };
  const abrirItem = (it: Item) => router.push({ pathname: it.tipo === 'vod' ? '/filme/[id]' : '/serie/[id]', params: { id: it.id, nome: it.nome, img: it.img, ext: it.ext || '' } });
  // aviso no topo: sem internet (com atalho para os downloads) ou problema na lista
  const aviso = offline
    ? { icone: 'cloud-offline-outline' as const, cor: COR.amarelo, txt: prontos ? `Sem internet. Você tem ${prontos} ${prontos === 1 ? 'download pronto' : 'downloads prontos'} para assistir.` : 'Sem internet. Confira o Wi-Fi ou os dados móveis.', acao: prontos ? 'Abrir downloads' : '' }
    : ct && !ct.ok ? { icone: 'alert-circle-outline' as const, cor: '#FF6B6B', txt: 'A lista está inativa no servidor. Fale com quem te vendeu a lista.', acao: '' }
    : ct?.exp && ct.exp * 1000 < Date.now() ? { icone: 'alert-circle-outline' as const, cor: '#FF6B6B', txt: `A lista venceu em ${new Date(ct.exp * 1000).toLocaleDateString('pt-BR')}. Renove com quem te vendeu.`, acao: '' }
    : ctErro ? { icone: 'warning-outline' as const, cor: COR.amarelo, txt: 'O servidor da lista não respondeu agora. Canais e filmes podem não abrir.', acao: 'Trocar de lista' }
    : null;

  const dias = ct?.exp ? Math.floor((ct.exp * 1000 - Date.now()) / 86400e3) : null;
  const corExp = dias == null ? COR.texto2 : dias <= 2 ? '#FF6B6B' : dias <= 7 ? COR.amarelo : COR.texto2;
  const fundoExp = dias == null ? COR.superficie : dias <= 2 ? 'rgba(255,77,109,0.14)' : dias <= 7 ? 'rgba(255,197,51,0.12)' : COR.superficie;

  // fileira do "Continuar assistindo" com 5 cartões (os atalhos TV/Filmes/Séries ficam só no menu lateral)
  const area = width - ins.left - ins.right - 68 - 40;
  const gap = 14;
  const wRec = Math.floor((area - gap * 4) / 5);
  const [rolou, setRolou] = useState(false);
  // cabeçalho: transparente no topo; escuro sólido assim que rola (transição de 0,2 s)
  const escuro = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(escuro, { toValue: rolou ? 1 : 0, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start(); }, [rolou, escuro]);
  const [sobre, setSobre] = useState(''); // card do Continuar com o mouse/foco em cima (mostra o ×)
  // passar do card para o × conta como "saiu do card": espera um instante antes de esconder
  const tX = useRef<any>(null);
  const mostrarX = (b: string) => { clearTimeout(tX.current); setSobre(b); };
  const esconderX = (b: string) => { clearTimeout(tX.current); tX.current = setTimeout(() => setSobre((x) => (x === b ? '' : x)), 180); };

  const abrir = (r: RecenteG) => {
    const a = !daqui(r) ? achados[r.base] : undefined;
    if (a && lista) {
      const it = a.item;
      if (it.tipo === 'series') return router.push({ pathname: '/serie/[id]', params: { id: it.id, nome: it.nome, img: it.img, tocar: '1', t: r.temporada || '', e: r.episodio || '' } });
      if (it.tipo === 'live') return router.push({ pathname: '/(tabs)/aovivo', params: { canal: it.id, cat: it.cat || '' } });
      tocar([{ url: urlDe(lista, it), titulo: it.nome, tipo: 'vod', item: it, img: it.img }], 0);
      return router.push('/player');
    }
    abrirAqui(r);
  };
  const abrirAqui = (r: Recente) => {
    if (r.item.tipo === 'series' && r.serieId) return router.push({ pathname: '/serie/[id]', params: { id: r.serieId, nome: r.titulo, img: r.item.img, tocar: '1', t: r.temporada || '', e: r.episodio || '' } });
    if (r.item.tipo === 'live') return router.push({ pathname: '/(tabs)/aovivo', params: { canal: r.item.id, cat: r.item.cat || '' } });
    tocar([{ url: r.url, titulo: r.titulo, sub: r.sub, tipo: 'vod', item: r.item, img: r.item.img }], 0);
    router.push('/player');
  };

  return (
    <SafeAreaView edges={['top', 'right']} style={s.tela}>
      {destaque ? null : <Image source={require('../../assets/glow_purple.png')} style={s.brilho} pointerEvents="none" />}
      {/* imagem do destaque ocupando o topo (atrás da busca), sobe junto com a rolagem */}
      {destaque ? (
        <Animated.View pointerEvents="none" style={[s.fundoTopo, { opacity: escuro.interpolate({ inputRange: [0, 1], outputRange: [1, 0.25] }), height: Math.round(Math.min(alt * 0.82, 360)), transform: [{ translateY: Animated.multiply(rolagem, -1) }] }]}>
          {destaque.fundo ? <Image source={imgLeve(destaque.fundo, 'fundo')} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="right top" transition={250} />
            : <LinearGradient colors={[tom(destaque.cor, 0.2), tom(destaque.cor, 0.7)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
          <LinearGradient colors={[COR.fundo, 'rgba(8,9,13,0.9)', 'rgba(8,9,13,0.5)', 'rgba(8,9,13,0)']} locations={[0, 0.25, 0.5, 0.75]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['rgba(8,9,13,0.7)', 'rgba(8,9,13,0)', 'rgba(8,9,13,0)', COR.fundo]} locations={[0, 0.3, 0.6, 1]} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : null}
      <View style={s.topo} onLayout={(e) => setTopoH(e.nativeEvent.layout.height)}>
        <Animated.View pointerEvents="none" style={[s.topoFundo, { opacity: escuro }]} />
        <View style={{ flex: 1 }}>
          <Text style={s.ola}>{saudacao()}</Text>
          <Text style={s.frase} numberOfLines={1}>{txt}</Text>
        </View>
        <Pressable onPress={() => router.push('/busca')} style={[s.pilula, { width: 200 }, destaque && s.vidro]}>
          <Ionicons name="search" size={15} color={COR.mudo} />
          <Text style={s.pilulaTxt}>Buscar em tudo</Text>
        </Pressable>
        <View style={[s.pilula, destaque && s.vidro]}>
          <Text style={s.pilulaTxt}>{dataCurta(agora)}</Text>
          <Text style={s.hora}>{hora(agora)}</Text>
        </View>
        <Pressable testID="info-lista" accessibilityLabel="Informações da lista" onPress={() => setInfo(true)} style={[s.info, { borderColor: corExp + '66', backgroundColor: fundoExp }]} hitSlop={8}>
          <Ionicons name="information-circle-outline" size={20} color={corExp} />
        </Pressable>
      </View>

      {aviso ? (
        <View style={[s.aviso, { borderColor: aviso.cor + '55' }]}>
          <Ionicons name={aviso.icone} size={16} color={aviso.cor} />
          <Text style={s.avisoTxt} numberOfLines={1}>{aviso.txt}</Text>
          {aviso.acao ? <Pressable onPress={() => router.push(aviso.acao === 'Abrir downloads' ? '/(tabs)/downloads' : '/(tabs)/ajustes')} style={s.avisoBtn}><Text style={s.avisoBtnTxt}>{aviso.acao}</Text></Pressable> : null}
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
      <Animated.ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false} scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: rolagem } } }], { useNativeDriver: Platform.OS !== 'web', listener: (e: any) => { const r = e.nativeEvent.contentOffset.y > 4; if (r !== rolou) setRolou(r); } })}>

      {/* destaque: filme em alta na semana que existe na lista; "Continuar assistindo" logo abaixo */}
      {destaque && lista ? <Destaque d={destaque} lista={lista.id} altura={Math.max(190, Math.round(Math.min(alt * 0.82, 360)) - topoH - 34)} onAssistir={() => { const it = destaque.item; tocar([{ url: urlDe(lista, it), titulo: it.nome, tipo: 'vod', item: it, img: it.img }], 0); router.push('/player'); }} onDetalhes={() => abrirItem(destaque.item)} /> : montando ? <DestaqueCinza /> : null}

      {continuar.length ? (
        <>
          <Text style={s.secao}>Continuar assistindo</Text>
          <ListaH data={continuar} keyExtractor={(r) => r.base}
            contentContainerStyle={{ gap, paddingHorizontal: 20 }}
            renderItem={({ item: r }) => {
              const p = progresso(r);
              const tag = r.item.tipo === 'live' ? 'AO VIVO' : r.item.tipo === 'vod' ? 'Filme' : `T${r.temporada} · E${r.episodio}`;
              return (
                <Pressable onPress={() => abrir(r)} onLongPress={() => remover(r)} delayLongPress={450} style={{ width: wRec }}
                  onHoverIn={() => mostrarX(r.base)} onHoverOut={() => esconderX(r.base)}
                  onFocus={() => mostrarX(r.base)} onBlur={() => esconderX(r.base)}>
                  <View style={[s.thumb, { height: Math.round(wRec * 0.52) }]}>
                    {r.item.img ? <Image source={r.item.img} style={StyleSheet.absoluteFill} contentFit={r.item.tipo === 'live' ? 'contain' : 'cover'} /> : null}
                    <View style={[s.tag, r.item.tipo === 'live' && { backgroundColor: COR.aoVivo }]}><Text style={s.tagTxt}>{tag}</Text></View>
                    {p && p.dur ? <View style={s.trilho}><View style={[s.barra, { width: `${(p.pos / p.dur) * 100}%` }]} /></View> : null}
                    {/* PC: tirar do "Continuar assistindo" (no celular é o toque longo) */}
                    {Platform.OS === 'web' && sobre === r.base ? (
                      <Pressable onPress={() => remover(r)} onHoverIn={() => mostrarX(r.base)} onHoverOut={() => esconderX(r.base)} style={s.tirar} accessibilityLabel="Tirar do Continuar assistindo" {...({ dataSet: { semTeclado: '1' } } as any)}>
                        <Ionicons name="close" size={16} color="#FFF" />
                      </Pressable>
                    ) : null}
                  </View>
                  <Text style={s.recTit} numberOfLines={1}>{r.titulo}</Text>
                  <Text style={s.recSub} numberOfLines={1}>{r.item.tipo === 'live' ? 'Canal ao vivo' : p && p.dur ? restam(p.pos, p.dur) : r.item.tipo === 'series' ? 'Próximo episódio' : 'Assistir de novo'}</Text>
                </Pressable>
              );
            }} />
        </>
      ) : null}

      {indisponiveis.length ? (
        <>
          <Text style={s.secao}>Indisponíveis nesta lista <Text style={s.secaoSub}>· seu progresso continua salvo</Text></Text>
          <ListaH data={indisponiveis} keyExtractor={(r) => 'x' + r.base}
            contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}
            renderItem={({ item: r }) => {
              const existe = listas.some((l) => l.id === r.origem);
              const tocarIndisp = () => {
                const ir = () => { escolher(r.origem); setTimeout(() => abrirAqui(r), 400); };
                if (Platform.OS === 'web') return existe ? ir() : remover(r);
                Alert.alert(r.titulo, existe ? `Não existe na lista atual. Você assistiu na lista "${r.nomeLista}".` : 'Não existe na lista atual, e a lista onde você assistiu foi removida.', [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Tirar do histórico', style: 'destructive', onPress: async () => { if (lista) await removerRecente(lista.id, r); setRec(await removerRecenteG(r.base)); } },
                  ...(existe ? [{ text: `Abrir na lista "${r.nomeLista}"`, onPress: ir }] : []),
                ]);
              };
              return (
                <Pressable onPress={tocarIndisp} style={{ width: 92 }}>
                  <View style={s.indispCapa}>
                    {r.item.img ? <Image source={r.item.img} style={[StyleSheet.absoluteFill, { opacity: 0.45 }]} contentFit="cover" /> : <Ionicons name={r.item.tipo === 'live' ? 'tv-outline' : r.item.tipo === 'series' ? 'albums-outline' : 'film-outline'} size={22} color={COR.apagado} />}
                    <View style={s.indispSelo}><Ionicons name="cloud-offline-outline" size={12} color="#FFF" /></View>
                  </View>
                  <Text style={s.recTit} numberOfLines={1}>{r.titulo}</Text>
                  <Text style={s.recSub} numberOfLines={1}>Na lista {r.nomeLista}</Text>
                </Pressable>
              );
            }} />
        </>
      ) : null}

      {dep.length ? <Fileira titulo="Assistir depois" itens={dep} onPress={abrirItem} onVerTudo={() => setVerTudo({ titulo: 'Assistir depois', itens: dep })} /> : null}
      {fileiras.map((f) => (f.top ? <Top10 key={f.id} titulo={f.titulo} itens={f.itens} onPress={abrirItem} /> : <Fileira key={f.id} titulo={f.titulo} itens={f.itens} selos={f.selos} onPress={abrirItem} onVerTudo={() => setVerTudo({ titulo: f.titulo, itens: f.itens, selos: f.selos })} />))}
      {montando ? <FileirasCinza aviso={estadoVitrine === 'montando'} /> : estadoVitrine === 'semWifi' && !fileiras.length ? (
        <View style={s.dica}><Ionicons name="wifi" size={14} color={COR.mudo} /><Text style={s.dicaTxt}>Conecte no Wi-Fi para ver sugestões (lançamentos e mais bem avaliados).</Text></View>
      ) : null}
      </Animated.ScrollView>
      {/* esmaece o topo só depois de rolar: parado, a faixa escura cortava o brilho roxo */}
      {rolou ? <LinearGradient pointerEvents="none" colors={['rgba(8,9,13,0.95)', 'rgba(8,9,13,0)']} style={s.esmaece} /> : null}
      </View>

      <Modal visible={!!verTudo} transparent animationType="fade" onRequestClose={() => setVerTudo(null)} supportedOrientations={['landscape']}>
        <View style={s.tudo}>
          <View style={s.tudoTopo}>
            <Pressable onPress={() => setVerTudo(null)} style={s.tudoVoltar} hitSlop={10} accessibilityLabel="Voltar"><Ionicons name="chevron-back" size={20} color="#FFF" /></Pressable>
            <Text style={s.tudoTit} numberOfLines={1}>{verTudo?.titulo} <Text style={s.secaoSub}>· {verTudo?.itens.length} títulos</Text></Text>
          </View>
          {verTudo ? (
            <FlatList data={verTudo.itens} key={Math.floor((width - 40) / 102)} numColumns={Math.max(3, Math.floor((width - 40) / 102))} keyExtractor={(x) => 'vt' + x.tipo + x.id}
              contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, gap: 12 }} columnWrapperStyle={{ gap: 10 }}
              renderItem={({ item }) => <Cartaz img={item.img} nome={item.nome} largura={92} onPress={() => { setVerTudo(null); abrirItem(item); }} nota={item.nota} adicionado={item.adicionado} serie={item.tipo === 'series'} selo={verTudo.selos?.[String(item.id)]} />} />
          ) : null}
        </View>
      </Modal>

      <Modal visible={info} transparent animationType="fade" onRequestClose={() => setInfo(false)} supportedOrientations={['landscape']}>
        <Pressable style={s.veu} onPress={() => setInfo(false)}>
          <Pressable style={s.pop} onPress={() => {}}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.popRot}>LISTA ATUAL</Text>
                <Text style={s.popTit} numberOfLines={1}>{lista?.name}</Text>
              </View>
              {ct ? <View style={[s.estado, !ct.ok && { backgroundColor: 'rgba(255,77,109,0.16)' }]}><Text style={[s.estadoTxt, !ct.ok && { color: '#FF6B6B' }]}>● {ct.ok ? 'Ativa' : 'Inativa'}</Text></View> : null}
            </View>
            <View style={s.gradeInfo}>
              <Campo k="Vence em" v={ct?.exp ? new Date(ct.exp * 1000).toLocaleDateString('pt-BR') : ct ? 'Sem vencimento' : '…'} cor={corExp} />
              <Campo k="Faltam" v={dias == null ? '—' : dias <= 0 ? 'Vence hoje' : dias === 1 ? '1 dia' : `${dias} dias`} cor={corExp} />
              <Campo k="Servidor" v={servidor(lista)} />
              <Campo k="Usuário" v={contaDa(lista)?.user || '—'} />
              <Campo k="Conexões" v={ct ? `${ct.ativas} de ${ct.max || '∞'}` : '…'} />
              <Campo k="Tipo" v={lista?.type === 'xtream' ? 'Xtream Codes' : contaDa(lista) ? 'M3U (Xtream)' : 'M3U'} />
            </View>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
              {[[tot.live, 'canais'], [tot.vod, 'filmes'], [tot.series, 'séries']].map(([v, t]) => (
                <View key={t as string} style={s.num}><Text style={s.numV}>{n(v as number)}</Text><Text style={s.numT}>{t as string}</Text></View>
              ))}
            </View>
            <Pressable style={s.trocar} onPress={() => { setInfo(false); router.push('/(tabs)/ajustes'); }}><Text style={s.trocarTxt}>Trocar de lista</Text></Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function servidor(l: any) {
  try { return new URL(l?.type === 'xtream' ? l.dns : l?.url).host; } catch { return '—'; }
}

function Campo({ k, v, cor }: { k: string; v: string; cor?: string }) {
  return <View style={{ width: '50%', marginTop: 10 }}><Text style={s.campoK}>{k}</Text><Text style={[s.campoV, cor ? { color: cor } : null]} numberOfLines={1}>{v}</Text></View>;
}

function Fileira({ titulo, itens, selos, onPress, onVerTudo }: { titulo: string; itens: Item[]; selos?: Record<string, string>; onPress: (it: Item) => void; onVerTudo?: () => void }) {
  return (
    <>
      <View style={s.secaoLinha}>
        <Text style={[s.secao, s.secaoNaLinha]} numberOfLines={1}>{titulo}  <Text style={s.secaoSub}>{itens.length} títulos</Text></Text>
        {onVerTudo && itens.length > 6 ? <Pressable onPress={onVerTudo} hitSlop={8} style={s.verTudo}><Text style={s.verTudoTxt}>Ver tudo</Text><Ionicons name="chevron-forward" size={13} color={COR.texto2} /></Pressable> : null}
      </View>
      <ListaH data={itens} keyExtractor={(x) => x.tipo + x.id}
        contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }} initialNumToRender={8}
        renderItem={({ item }) => <Cartaz img={item.img} nome={item.nome} largura={92} onPress={() => onPress(item)} nota={item.nota} adicionado={item.adicionado} serie={item.tipo === 'series'} selo={selos?.[String(item.id)]} />} />
    </>
  );
}

// carregando: mesmo formato do banner e das fileiras, em cinza
function DestaqueCinza() {
  return (
    <View style={[s.dest, { height: 196, marginTop: 14, borderRadius: 16, overflow: 'hidden', maxWidth: undefined, backgroundColor: COR.superficie }]}>
      <View style={s.destIn}>
        <Cinza largura={120} altura={9} />
        <Cinza largura="80%" altura={20} style={{ marginTop: 8 }} />
        <Cinza largura="45%" altura={10} style={{ marginTop: 8 }} />
        <Cinza largura="95%" altura={10} style={{ marginTop: 12 }} />
        <Cinza largura="85%" altura={10} style={{ marginTop: 6 }} />
        <View style={s.destBotoes}><Cinza largura={96} altura={32} raio={10} /><Cinza largura={96} altura={32} raio={10} /></View>
      </View>
    </View>
  );
}
function FileirasCinza({ aviso }: { aviso: boolean }) {
  return (
    <View>
      {aviso ? <Text style={s.dicaCinza}>Montando sugestões para você… na primeira vez leva alguns minutos.</Text> : null}
      {[0, 1].map((f) => (
        <View key={f}>
          <Cinza largura={150} altura={12} style={{ marginLeft: 20, marginTop: 18, marginBottom: 10 }} />
          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, overflow: 'hidden' }}>
            {Array.from({ length: 12 }, (_, i) => (
              <View key={i}>
                <Cinza largura={92} altura={138} raio={10} />
                <Cinza largura={68} altura={9} raio={5} style={{ marginTop: 7 }} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

// Top 10 da semana: número grande atrás de cada pôster
function Top10({ titulo, itens, onPress }: { titulo: string; itens: Item[]; onPress: (it: Item) => void }) {
  return (
    <>
      <Text style={s.secao} numberOfLines={1}>{titulo}</Text>
      <ListaH data={itens} keyExtractor={(x) => 'top' + x.tipo + x.id}
        contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }} initialNumToRender={6}
        renderItem={({ item, index }) => (
          <View style={s.topItem}>
            <Text style={[s.topNum, index === 9 && { width: 92, letterSpacing: -10 }]}>{index + 1}</Text>
            <Cartaz img={item.img} nome={item.nome} largura={92} onPress={() => onPress(item)} nota={item.nota} adicionado={item.adicionado} serie={item.tipo === 'series'} />
          </View>
        )} />
    </>
  );
}

// Destaque do topo: a imagem fica na camada de trás da tela (ocupa o topo inteiro); aqui só o texto e os botões
function Destaque({ d, lista, altura, onAssistir, onDetalhes }: { d: TDestaque; lista: number; altura: number; onAssistir: () => void; onDetalhes: () => void }) {
  const linha = [d.ano, d.duracao ? duracao(d.duracao) : '', d.genero].filter(Boolean).join('  ·  ');
  const nt = notaTxt(d.nota);
  const [fav, setFav] = useState(false);
  const [dep, setDep] = useState(false);
  useEffect(() => { ehFavorito(lista, d.item).then(setFav); naListaDepois(lista, d.item).then(setDep); }, [lista, d.item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={[s.dest, { height: altura }]}>
      <View style={s.destPil}><Text style={s.destRot}>{d.novo ? 'NOVO NA LISTA ESTA SEMANA' : 'EM ALTA NA SEMANA'}</Text></View>
      <Text style={s.destTit} numberOfLines={1}>{d.item.nome.replace(/\s*\(\d{4}\)\s*$/, '')}</Text>
      <View style={s.destMeta}>
        {nt ? <Text style={s.destNota}>★ {nt}</Text> : null}
        {linha ? <Text style={s.destLinha} numberOfLines={1}>{linha}</Text> : null}
      </View>
      {d.sinopse ? <Text style={s.destSin} numberOfLines={2}>{d.sinopse}</Text> : null}
      <View style={s.destBotoes}>
        <Pressable onPress={onAssistir} style={({ pressed }) => [s.destBtn, { backgroundColor: '#FFF', borderColor: '#FFF' }, pressed && { opacity: 0.8 }]}>
          <Ionicons name="play" size={14} color="#0B0B0C" /><Text style={[s.destBtnTxt, { color: '#0B0B0C' }]}>Assistir</Text>
        </Pressable>
        <Pressable onPress={onDetalhes} style={({ pressed }) => [s.destBtn, pressed && { opacity: 0.8 }]}>
          <Ionicons name="information-circle-outline" size={16} color="#FFF" /><Text style={s.destBtnTxt}>Detalhes</Text>
        </Pressable>
        <Pressable onPress={async () => setFav(await alternarFavorito(lista, d.item))} style={({ pressed }) => [s.destBtn, s.destRedondo, pressed && { opacity: 0.8 }]} accessibilityLabel={fav ? 'Tirar dos favoritos' : 'Favoritar'}>
          <Ionicons name={fav ? 'star' : 'star-outline'} size={14} color={fav ? COR.amarelo : '#FFF'} />
        </Pressable>
        <Pressable onPress={async () => setDep(await alternarDepois(lista, d.item))} style={({ pressed }) => [s.destBtn, pressed && { opacity: 0.8 }]}>
          <Ionicons name={dep ? 'checkmark' : 'add'} size={16} color="#FFF" /><Text style={s.destBtnTxt}>Assistir depois</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  dest: { marginHorizontal: 20, justifyContent: 'center', maxWidth: 470 },
  destIn: { position: 'absolute', left: 18, top: 16, bottom: 14, width: '55%', justifyContent: 'center' },
  destPil: { alignSelf: 'flex-start', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(155,133,255,0.55)', backgroundColor: 'rgba(124,92,255,0.16)', paddingHorizontal: 10, paddingVertical: 3 },
  destRot: { fontFamily: FONTE.titulo, fontSize: 9.5, color: '#C9BBFF', letterSpacing: 0.8 },
  destTit: { fontFamily: FONTE.titulo, fontSize: 26, lineHeight: 32, color: COR.texto, marginTop: 6, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 12, textShadowOffset: { width: 0, height: 2 } },
  destRedondo: { width: 32, paddingHorizontal: 0, justifyContent: 'center' },
  fundoTopo: { position: 'absolute', left: 0, right: 0, top: 0 },
  vidro: { backgroundColor: 'rgba(8,9,13,0.55)', borderColor: 'rgba(255,255,255,0.16)' },
  secaoLinha: { flexDirection: 'row', alignItems: 'center', paddingRight: 20 },
  secaoNaLinha: { flex: 1 },
  verTudo: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 8 },
  verTudoTxt: { fontFamily: FONTE.texto, fontSize: 11.5, color: COR.texto2 },
  tudo: { flex: 1, backgroundColor: COR.fundo },
  tudoTopo: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  tudoVoltar: { width: 34, height: 34, borderRadius: 17, backgroundColor: COR.superficie2, alignItems: 'center', justifyContent: 'center' },
  tudoTit: { flex: 1, fontFamily: FONTE.titulo, fontSize: 16, color: COR.texto },
  destMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 3 },
  destNota: { fontFamily: FONTE.titulo, fontSize: 11.5, color: COR.amarelo },
  destLinha: { fontFamily: FONTE.texto, fontSize: 11, color: COR.texto2, flexShrink: 1 },
  destSin: { fontFamily: FONTE.texto, fontSize: 11.5, color: '#C4CADA', lineHeight: 16, marginTop: 6 },
  destBotoes: { flexDirection: 'row', gap: 8, marginTop: 11 },
  destBtn: { height: 32, borderRadius: 999, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  destBtnTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: '#FFF' },
  topItem: { flexDirection: 'row', alignItems: 'flex-end' },
  topNum: { fontFamily: FONTE.titulo, fontSize: 96, lineHeight: 104, color: COR.fundo, width: 60, textAlign: 'center', marginRight: -12, marginBottom: 6, letterSpacing: -6,
    textShadowColor: 'rgba(170,176,196,0.9)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 2 },
  dica: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 16 },
  dicaTxt: { fontFamily: FONTE.texto, fontSize: 11.5, color: COR.mudo },
  esmaece: { position: 'absolute', top: 0, left: 0, right: 0, height: 16 },
  secaoSub: { fontFamily: FONTE.texto, fontSize: 11, color: COR.mudo },
  indispCapa: { width: 92, height: 138, borderRadius: 10, overflow: 'hidden', backgroundColor: COR.superficie2, alignItems: 'center', justifyContent: 'center' },
  indispSelo: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  aviso: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 10, paddingLeft: 12, paddingRight: 6, height: 36, borderRadius: 12, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.04)' },
  avisoTxt: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 11.5, color: COR.texto },
  avisoBtn: { height: 26, borderRadius: 9, paddingHorizontal: 10, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  avisoBtnTxt: { fontFamily: FONTE.titulo, fontSize: 11, color: '#FFF' },
  tela: { flex: 1, backgroundColor: COR.fundo },
  tirar: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8,9,13,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  brilho: { position: 'absolute', right: -380, top: -520, width: 1000, height: 1000, opacity: 0.55 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8, zIndex: 2 },
  topoFundo: { position: 'absolute', left: 0, right: 0, top: -60, bottom: 0, backgroundColor: 'rgba(8,9,13,0.94)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  ola: { fontFamily: FONTE.titulo, fontSize: 20, color: COR.texto },
  frase: { fontFamily: FONTE.texto, fontSize: 12, color: COR.mudo, marginTop: 1 },
  pilula: { height: 32, borderRadius: RAIO.pilula, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  pilulaTxt: { fontFamily: FONTE.texto, fontSize: 12.5, color: COR.mudo },
  hora: { fontFamily: FONTE.titulo, fontSize: 14, color: COR.texto },
  info: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dicaCinza: { fontFamily: FONTE.texto, fontSize: 11.5, color: COR.mudo, paddingHorizontal: 20, marginTop: 14 },
  secao: { fontFamily: FONTE.titulo, fontSize: 13.5, color: COR.texto, paddingHorizontal: 20, marginTop: 16, marginBottom: 8 },
  thumb: { borderRadius: 12, overflow: 'hidden', backgroundColor: COR.superficie2 },
  tag: { position: 'absolute', top: 6, left: 6, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 2 },
  tagTxt: { fontFamily: FONTE.titulo, fontSize: 10, color: '#FFF' },
  trilho: { position: 'absolute', left: 8, right: 8, bottom: 6, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  barra: { height: 3, backgroundColor: COR.vermelho },
  recTit: { fontFamily: FONTE.titulo, fontSize: 11.5, color: COR.texto, marginTop: 5 },
  recSub: { fontFamily: FONTE.texto, fontSize: 10, color: COR.mudo },
  veu: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  pop: { position: 'absolute', right: 20, top: 56, width: 310, backgroundColor: COR.superficie, borderRadius: RAIO.lg, borderWidth: 1, borderColor: COR.borda, padding: 16 },
  popRot: { fontFamily: FONTE.titulo, fontSize: 10, color: COR.roxoClaro, letterSpacing: 0.6 },
  popTit: { fontFamily: FONTE.titulo, fontSize: 15, color: COR.texto, marginTop: 2 },
  estado: { backgroundColor: 'rgba(43,182,115,0.16)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  estadoTxt: { fontFamily: FONTE.titulo, fontSize: 10, color: '#59D499' },
  gradeInfo: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  campoK: { fontFamily: FONTE.texto, fontSize: 10, color: COR.mudo },
  campoV: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: COR.texto },
  num: { flex: 1, paddingVertical: 7, borderRadius: 10, backgroundColor: COR.superficie2, alignItems: 'center' },
  numV: { fontFamily: FONTE.titulo, fontSize: 13, color: COR.texto },
  numT: { fontFamily: FONTE.texto, fontSize: 9.5, color: COR.mudo },
  trocar: { marginTop: 12, height: 36, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  trocarTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: '#FFF' },
});
