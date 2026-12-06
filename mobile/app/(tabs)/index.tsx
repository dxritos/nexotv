// Início (deitado): saudação + frase que muda, busca, data/hora e o (i) da lista;
// cards com as artes da TV e "Continuar assistindo".
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import * as Network from 'expo-network';
import { ActivityIndicator, Alert, FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cartaz } from '@/components/ui';
import { depois, posicoes, recentes, removerRecente, type Item, type Posicao, type Recente } from '@/lib/armazem';
import { useDownloads } from '@/lib/downloads';
import { useVitrine } from '@/lib/vitrine';
import { semAdulto } from '@/lib/semAdulto';
import { chaveEp, chaveFilme, migrarHistorico, posicoesG, recentesG, removerRecenteG, type RecenteG } from '@/lib/historico';
import { marcasDaLista, useDisponiveis } from '@/lib/disponivel';
import { migrarMarcas } from '@/lib/historico';
import { urlDe } from '@/lib/xtream';
import { useTotais } from '@/lib/contagem';
import { useApp } from '@/lib/contexto';
import { tocar } from '@/lib/fila';
import { restam } from '@/lib/formato';
import { dataCurta, frase, hora, saudacao } from '@/lib/frases';
import { status } from '@/lib/site';
import { conta, contaDa } from '@/lib/xtream';
import { COR, FONTE, RAIO } from '@/lib/tema';

type Conta = { exp: number; ativas: number; max: number; ok: boolean } | null;
const n = (x?: number) => (x == null ? '…' : x.toLocaleString('pt-BR'));

export default function Inicio() {
  const { lista, listas, escolher } = useApp();
  const { width } = useWindowDimensions();
  const ins = useSafeAreaInsets(); // câmera/bordas do celular deitado
  const [rec, setRec] = useState<RecenteG[]>([]);
  const [posG, setPosG] = useState<Record<string, Posicao>>({});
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
  const { fileiras, estado: estadoVitrine } = useVitrine(lista, rec);
  // títulos vistos em outra lista: acha o mesmo na lista atual (ou mostra como indisponível)
  const achados = useDisponiveis(lista, rec);
  const daqui = (r: RecenteG) => r.origem === lista?.id;
  const continuar = rec.filter((r) => daqui(r) || achados[r.base]);
  const indisponiveis = rec.filter((r) => !daqui(r) && achados[r.base] === null);
  const progresso = (r: RecenteG) => (daqui(r) ? pos[r.url] : undefined) || posG[r.item.tipo === 'series' ? chaveEp(r.titulo, r.temporada, r.episodio) : chaveFilme(r.titulo)];

  useEffect(() => { const t = setInterval(() => { setAgora(new Date()); setTxt(frase()); }, 30000); return () => clearInterval(t); }, []);
  useFocusEffect(useCallback(() => {
    status('home', null);
    setTxt(frase());
    if (!lista) return;
    migrarHistorico(listas).then(() => { recentesG().then((r) => semAdulto(r, listas, (x) => ({ item: x.item, titulo: x.titulo, lista: x.origem }))).then(setRec); posicoesG().then(setPosG); });
    posicoes(lista.id).then(setPos);
    migrarMarcas(listas).then(() => depois(lista.id)).then((d) => marcasDaLista(lista, 'g_depois', d, ['vod', 'series'], (it) => semAdulto(it, listas, (x) => ({ item: x, lista: lista.id })).then(setDep)));
    conta(lista).then((c) => { setCt(c); setCtErro(false); }).catch(() => { setCt(null); setCtErro(true); });
    if (Platform.OS !== 'web') Network.getNetworkStateAsync().then((n) => setOffline(n.isConnected === false || n.isInternetReachable === false)).catch(() => {});
  }, [lista, listas]));

  const remover = (r: RecenteG) => {
    const ir = async () => { if (lista) await removerRecente(lista.id, r); setRec(await semAdulto(await removerRecenteG(r.base), listas, (x) => ({ item: x.item, titulo: x.titulo, lista: x.origem }))); };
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

  // grade: o card de TV ao vivo um pouco mais largo; fileira de baixo com 5 cartões
  const area = width - ins.left - ins.right - 68 - 40;
  const gap = 14;
  const wLive = Math.round((area - gap * 2) * 0.36);
  const wOutro = Math.floor((area - gap * 2 - wLive) / 2);
  const wRec = Math.floor((area - gap * 4) / 5);
  // altura acompanha a largura: em tela larga (PC/tablet) a arte não fica cortada numa faixa fina
  const [rolou, setRolou] = useState(false);
  const hCard = Math.round(Math.max(112, Math.min(220, wOutro / 2.3)));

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
      <Image source={require('../../assets/glow_purple.png')} style={s.brilho} pointerEvents="none" />
      <View style={s.topo}>
        <View style={{ flex: 1 }}>
          <Text style={s.ola}>{saudacao()}</Text>
          <Text style={s.frase} numberOfLines={1}>{txt}</Text>
        </View>
        <Pressable onPress={() => router.push('/busca')} style={[s.pilula, { width: 200 }]}>
          <Ionicons name="search" size={15} color={COR.mudo} />
          <Text style={s.pilulaTxt}>Buscar em tudo</Text>
        </Pressable>
        <View style={s.pilula}>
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
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false} scrollEventThrottle={64} onScroll={(e) => { const r = e.nativeEvent.contentOffset.y > 4; if (r !== rolou) setRolou(r); }}>
      <View style={[s.cards, { gap, height: hCard }]}>
        <CardSecao img={require('../../assets/wcard_live.png')} titulo="TV ao vivo" sub={tot.live == null ? 'Ver canais' : `${n(tot.live)} canais`} h={hCard} w={wLive} grande onPress={() => router.push('/(tabs)/aovivo')} />
        <CardSecao img={require('../../assets/wcard_vod.png')} titulo="Filmes" sub={tot.vod == null ? 'Ver categorias' : `${n(tot.vod)} títulos`} h={hCard} w={wOutro} onPress={() => router.push('/(tabs)/filmes')} />
        <CardSecao img={require('../../assets/wcard_series.png')} titulo="Séries" sub={tot.series == null ? 'Ver categorias' : `${n(tot.series)} séries`} h={hCard} w={wOutro} onPress={() => router.push('/(tabs)/series')} />
      </View>

      {continuar.length ? (
        <>
          <Text style={s.secao}>Continuar assistindo</Text>
          <FlatList horizontal showsHorizontalScrollIndicator={false} data={continuar} keyExtractor={(r) => r.base}
            contentContainerStyle={{ gap, paddingHorizontal: 20 }}
            renderItem={({ item: r }) => {
              const p = progresso(r);
              const tag = r.item.tipo === 'live' ? 'AO VIVO' : r.item.tipo === 'vod' ? 'Filme' : `T${r.temporada} · E${r.episodio}`;
              return (
                <Pressable onPress={() => abrir(r)} onLongPress={() => remover(r)} delayLongPress={450} style={{ width: wRec }}>
                  <View style={[s.thumb, { height: Math.round(wRec * 0.52) }]}>
                    {r.item.img ? <Image source={r.item.img} style={StyleSheet.absoluteFill} contentFit={r.item.tipo === 'live' ? 'contain' : 'cover'} /> : null}
                    <View style={[s.tag, r.item.tipo === 'live' && { backgroundColor: COR.aoVivo }]}><Text style={s.tagTxt}>{tag}</Text></View>
                    {p && p.dur ? <View style={s.trilho}><View style={[s.barra, { width: `${(p.pos / p.dur) * 100}%` }]} /></View> : null}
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
          <FlatList horizontal showsHorizontalScrollIndicator={false} data={indisponiveis} keyExtractor={(r) => 'x' + r.base}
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

      {dep.length ? <Fileira titulo="Assistir depois" itens={dep} onPress={abrirItem} /> : null}
      {fileiras.map((f) => <Fileira key={f.id} titulo={f.titulo} itens={f.itens} onPress={abrirItem} />)}
      {estadoVitrine === 'montando' ? (
        <View style={s.dica}><ActivityIndicator size="small" color={COR.roxoClaro} /><Text style={s.dicaTxt}>Montando sugestões para você… na primeira vez leva alguns minutos.</Text></View>
      ) : estadoVitrine === 'semWifi' && !fileiras.length ? (
        <View style={s.dica}><Ionicons name="wifi" size={14} color={COR.mudo} /><Text style={s.dicaTxt}>Conecte no Wi-Fi para ver sugestões (lançamentos e mais bem avaliados).</Text></View>
      ) : null}
      </ScrollView>
      {/* esmaece o topo só depois de rolar: parado, a faixa escura cortava o brilho roxo e o topo dos cards */}
      {rolou ? <LinearGradient pointerEvents="none" colors={['rgba(8,9,13,0.95)', 'rgba(8,9,13,0)']} style={s.esmaece} /> : null}
      </View>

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

function CardSecao({ img, titulo, sub, w, h, grande, onPress }: { img: any; titulo: string; sub: string; w: number; h: number; grande?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: w, height: h }, pressed && { transform: [{ scale: 0.98 }] }]}>
      {/* arte deitada (tools/gen_card_largo.py): o desenho fica à direita; em card mais estreito corta o fundo da esquerda */}
      <Image source={img} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="right" />
      <LinearGradient colors={['transparent', 'rgba(8,9,13,0.88)']} locations={[0.4, 1]} style={StyleSheet.absoluteFill} />
      <View style={{ position: 'absolute', left: 16, bottom: 12 }}>
        <Text style={[s.cardTit, grande && { fontSize: 17 }]}>{titulo}</Text>
        <Text style={s.cardSub}>{sub}</Text>
      </View>
    </Pressable>
  );
}

function Fileira({ titulo, itens, onPress }: { titulo: string; itens: Item[]; onPress: (it: Item) => void }) {
  return (
    <>
      <Text style={s.secao} numberOfLines={1}>{titulo}</Text>
      <FlatList horizontal showsHorizontalScrollIndicator={false} data={itens} keyExtractor={(x) => x.tipo + x.id}
        contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }} initialNumToRender={8}
        renderItem={({ item }) => <Cartaz img={item.img} nome={item.nome} largura={92} onPress={() => onPress(item)} />} />
    </>
  );
}

const s = StyleSheet.create({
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
  brilho: { position: 'absolute', right: -380, top: -520, width: 1000, height: 1000, opacity: 0.55 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 14 },
  ola: { fontFamily: FONTE.titulo, fontSize: 20, color: COR.texto },
  frase: { fontFamily: FONTE.texto, fontSize: 12, color: COR.mudo, marginTop: 1 },
  pilula: { height: 32, borderRadius: RAIO.pilula, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  pilulaTxt: { fontFamily: FONTE.texto, fontSize: 12.5, color: COR.mudo },
  hora: { fontFamily: FONTE.titulo, fontSize: 14, color: COR.texto },
  info: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  cards: { flexDirection: 'row', paddingHorizontal: 20, marginTop: 16, height: 112 },
  card: { height: 112, borderRadius: 18, overflow: 'hidden', backgroundColor: COR.superficie },
  cardTit: { fontFamily: FONTE.titulo, fontSize: 16, color: '#FFF' },
  cardSub: { fontFamily: FONTE.texto, fontSize: 11, color: COR.texto2 },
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
