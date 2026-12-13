// Série estilo Netflix: nota com estrela, temporadas em chips e episódios em cards com imagem,
// "Assistido" sobre a imagem, barra de progresso e "Restam X min". Completa imagens/sinopses com o TMDB.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Sinopse from '@/components/Sinopse';
import Trailer from '@/components/Trailer';
import { garantirPermissao } from '@/lib/lembretes';
import { chaveEp, chaveSerie, definirVistosG, posicoesG, recentesG, restaurarPosicoesG, vistosG } from '@/lib/historico';
import { baixar, pct, removerVarios, useDownload, useDownloads } from '@/lib/downloads';
import type { Faixa } from '@/lib/fila';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Carregando, Vazio, Vinheta } from '@/components/ui';
import { alternarDepois, alternarFavorito, definirVistos, depois, ehFavorito, favoritos, naListaDepois, posicoes, restaurarPosicoes, vistos, type Item, type Posicao } from '@/lib/armazem';
import { useApp } from '@/lib/contexto';
import { tocar } from '@/lib/fila';
import { duracao, imgLeve, nota, restam } from '@/lib/formato';
import { meta, metaTemporada } from '@/lib/site';
import { serie, type Episodio, type InfoSerie } from '@/lib/xtream';
import { COR, ESPACO, FONTE, RAIO } from '@/lib/tema';

// junta o progresso/assistidos desta lista com o do mesmo episódio visto em outra lista
async function progressoMesclado(listaId: number, nome: string, x: InfoSerie | null) {
  const [po, vi, gp, gv] = await Promise.all([posicoes(listaId), vistos(listaId), posicoesG(), vistosG()]);
  if (x) for (const t of x.temporadas) for (const e of t.eps) {
    const k = chaveEp(nome, t.num, e.num);
    if (!po[e.url] && gp[k]) po[e.url] = gp[k];
    if (!vi[e.url] && gv[k]) vi[e.url] = 1;
  }
  return { po, vi };
}

export default function Serie() {
  const p = useLocalSearchParams<{ id: string; nome: string; img: string; tocar?: string; t?: string; e?: string }>();
  const { lista } = useApp();
  const item: Item = { id: p.id, tipo: 'series', nome: p.nome, img: p.img };
  const [info, setInfo] = useState<InfoSerie | null>(null);
  const [erro, setErro] = useState('');
  const [temp, setTemp] = useState('');
  const [tm, setTm] = useState<{ nota?: number; fundo?: string; ano?: string; genero?: string; sinopse?: string; trailer?: string }>({});
  const [pos, setPos] = useState<Record<string, Posicao>>({});
  const [vis, setVis] = useState<Record<string, 1>>({});
  const [fav, setFav] = useState(false);
  const [naLista, setNaLista] = useState(false);
  const [verTrailer, setVerTrailer] = useState(false);
  const [completados, setCompletados] = useState<Record<string, true>>({});
  const [gaveta, setGaveta] = useState(false);
  // seleção: segurar um episódio (ou botão direito no notebook) liga; tocar nos outros marca/desmarca
  const [sel, setSel] = useState<string[] | null>(null);
  const { itens: dls, suportado } = useDownloads();
  const [aviso, setAviso] = useState<{ txt: string; desfazer?: () => void } | null>(null);
  const tAviso = useRef<any>(null);
  const infoRef = useRef<InfoSerie | null>(null);
  const jaTocou = useRef(false);
  const [ultEp, setUltEp] = useState<{ t?: string; e?: string }>({}); // último episódio assistido (de qualquer lista)
  const { width: larg, height: alt } = useWindowDimensions();
  // tela infinita (Redmi Note 13 Pro etc.): a câmera fica na lateral em pé deitado; mantém ~50 dp da borda dos dois lados
  const ins = useSafeAreaInsets();
  const folgaE = Math.max(28, 52 - ins.left), folgaD = Math.max(12, 44 - ins.right);
  useEffect(() => { infoRef.current = info; }, [info]);

  useEffect(() => {
    if (!lista) return;
    serie(lista, p.id).then(async (x) => {
      setInfo(x);
      const { po, vi } = await progressoMesclado(lista.id, p.nome, x);
      setPos(po); setVis(vi);
      const r = (await recentesG()).find((y) => y.base === chaveSerie(p.nome));
      const ult = p.t && p.e ? { t: p.t, e: p.e } : { t: r?.temporada, e: r?.episodio };
      setUltEp(ult);
      const alvo = epDoRecente(x, ult.t, ult.e, vi) || proximoAssistir(x, po, vi);
      setTemp(alvo.temp);
      // abre o episódio sozinho só uma vez (a lista recarrega e roda isto de novo: abria dois players)
      if (p.tocar === '1' && !jaTocou.current) { jaTocou.current = true; abrirEp(x, alvo.temp, alvo.idx); }
    }).catch((e) => setErro(e.message));
    meta('tv', p.nome).then((t) => t.found && setTm({ nota: t.rating, fundo: t.backdrop, ano: t.year, genero: t.genres, sinopse: t.overview, trailer: t.trailer }));
  }, [lista, p.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useFocusEffect(useCallback(() => {
    if (!lista) return;
    progressoMesclado(lista.id, p.nome, infoRef.current).then(({ po, vi }) => { setPos(po); setVis(vi); });
    ehFavorito(lista.id, item).then(setFav);
    naListaDepois(lista.id, item).then(setNaLista);
  }, [lista, p.id]));

  // episódios sem imagem/sinopse: completa a temporada com o TMDB (uma vez por temporada)
  useEffect(() => {
    if (!info || !temp || completados[temp]) return;
    const t = info.temporadas.find((x) => x.num === temp);
    if (!t || t.eps.every((e) => e.img && e.sinopse)) return;
    setCompletados((c) => ({ ...c, [temp]: true }));
    metaTemporada(p.nome, temp).then((r) => {
      if (!r.found || !r.episodes) return;
      const porNum = new Map(r.episodes.map((e) => [String(e.n), e]));
      setInfo((i) => i && ({ ...i, temporadas: i.temporadas.map((x) => x.num !== temp ? x : ({
        ...x, eps: x.eps.map((e) => { const m = porNum.get(e.num); return m ? { ...e, img: e.img || m.still, sinopse: e.sinopse || m.overview, dur: e.dur || m.runtime * 60 } : e; }),
      })) }));
    });
  }, [info, temp]); // eslint-disable-line react-hooks/exhaustive-deps

  const t = useMemo(() => info?.temporadas.find((x) => x.num === temp), [info, temp]);
  const vistosNaTemp = t ? t.eps.filter((e) => vis[e.url]).length : 0;

  // último episódio da série = último da maior temporada
  const ultimoEp = (num: string, e: Episodio) => {
    const tps = info?.temporadas || [];
    if (!tps.length) return false;
    const ult = tps.reduce((a, b) => (Number(b.num) > Number(a.num) ? b : a));
    return ult.num === num && ult.eps.length > 0 && ult.eps[ult.eps.length - 1].url === e.url;
  };
  const faixaEp = (num: string, e: Episodio): Faixa => ({ url: e.url, titulo: p.nome, sub: `T${num} · E${e.num} · ${e.nome}`, tipo: 'episode', item, serieId: p.id, temporada: num, episodio: e.num, img: e.img || p.img, sinopse: e.sinopse, dur: e.dur, ultimoDaSerie: ultimoEp(num, e) });
  function abrirEp(x: InfoSerie, num: string, idx: number) {
    const tp = x.temporadas.find((y) => y.num === num);
    if (!tp) return;
    tocar(tp.eps.map((e) => faixaEp(num, e)), idx);
    router.push('/player');
  }
  const recarregar = async () => { if (lista) { const { po, vi } = await progressoMesclado(lista.id, p.nome, infoRef.current); setPos(po); setVis(vi); } };
  const avisar = (txt: string, desfazer?: () => void) => { clearTimeout(tAviso.current); setAviso({ txt, desfazer }); tAviso.current = setTimeout(() => setAviso(null), 5000); };
  // marca/desmarca episódios desta temporada (nesta lista e no histórico geral); "Desfazer" volta como estava
  async function marcarEps(eps: Episodio[], on: boolean) {
    if (!lista) return;
    const alvo = eps.filter((e) => !!vis[e.url] !== on);
    if (!alvo.length) return;
    const urls = alvo.map((e) => e.url), chaves = alvo.map((e) => chaveEp(p.nome, temp, e.num));
    const [po, gp] = await Promise.all([posicoes(lista.id), posicoesG()]);
    const antes = Object.fromEntries(urls.filter((u) => po[u]).map((u) => [u, po[u]]));
    const antesG = Object.fromEntries(chaves.filter((c) => gp[c]).map((c) => [c, gp[c]]));
    await Promise.all([definirVistos(lista.id, urls, on), definirVistosG(chaves, on)]);
    await recarregar();
    const n = alvo.length;
    avisar(on ? (n === 1 ? 'Marcado como assistido' : `${n} episódios marcados como assistidos`) : (n === 1 ? 'Marcado como não assistido' : `${n} episódios marcados como não assistidos`), async () => {
      await Promise.all([definirVistos(lista.id, urls, !on), definirVistosG(chaves, !on)]);
      if (on) await Promise.all([restaurarPosicoes(lista.id, antes), restaurarPosicoesG(antesG)]);
      setAviso(null); recarregar();
    });
  }
  useEffect(() => { setSel(null); }, [temp]);
  useEffect(() => {
    if (!sel) return;
    const h = BackHandler.addEventListener('hardwareBackPress', () => { setSel(null); return true; });
    return () => h.remove();
  }, [sel]);
  const alternarSel = (url: string) => setSel((l) => (l ? (l.includes(url) ? l.filter((x) => x !== url) : [...l, url]) : [url]));
  const epsSel = t && sel ? t.eps.filter((e) => sel.includes(e.url)) : [];
  const dlDe = (u: string) => dls.find((d) => d.url === u);
  const selNaoVistos = epsSel.filter((e) => !vis[e.url]), selVistos = epsSel.filter((e) => vis[e.url]);
  const selSemDl = epsSel.filter((e) => !dlDe(e.url)), selComDl = epsSel.filter((e) => dlDe(e.url));
  function acaoSel(f: () => void) { f(); setSel(null); }
  function apagarSel() {
    const ids = selComDl.map((e) => dlDe(e.url)!.id);
    const ir = () => acaoSel(() => { removerVarios(ids); avisar(ids.length === 1 ? 'Download apagado' : `${ids.length} downloads apagados`); });
    if (Platform.OS === 'web') return ir();
    Alert.alert(ids.length === 1 ? 'Apagar o download?' : `Apagar ${ids.length} downloads?`, 'Os arquivos saem do aparelho. Dá para baixar de novo depois.', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Apagar', style: 'destructive', onPress: ir }]);
  }
  function baixarTemporada() {
    if (!lista || !t) return;
    const ir = () => baixar(t.eps.map((e) => faixaEp(temp, e)), lista.id);
    if (Platform.OS === 'web') return ir();
    Alert.alert(`Baixar a temporada ${temp}?`, `${t.eps.length} episódios entram na fila e baixam um por vez.`, [{ text: 'Cancelar', style: 'cancel' }, { text: 'Baixar', onPress: ir }]);
  }

  const meta1 = [tm.ano || info?.ano, info?.genero || tm.genero, info ? `${info.temporadas.length} ${info.temporadas.length === 1 ? 'temporada' : 'temporadas'}` : ''].filter(Boolean).join('  ·  ');
  const alvo = info ? epDoRecente(info, ultEp.t, ultEp.e, vis) || proximoAssistir(info, pos, vis) : null;
  const alvoPos = alvoEp0(info, alvo, pos);
  const alvoEp = alvo && info ? info.temporadas.find((x) => x.num === alvo.temp)?.eps[alvo.idx] : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: COR.fundo }}>
      {tm.fundo || info?.fundo || p.img ? <Image source={imgLeve(tm.fundo || info?.fundo || p.img, 'fundo')} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <LinearGradient colors={[COR.fundo, 'rgba(8,9,13,0.78)', 'rgba(8,9,13,0.5)']} locations={[0.3, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['transparent', COR.fundo]} locations={[0.5, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, flexDirection: 'row' }}>
        <Pressable onPress={() => router.back()} style={[s.voltar, { left: Math.max(16, 40 - ins.left) }]} hitSlop={12}><Ionicons name="chevron-back" size={22} color="#FFF" /></Pressable>

        <ScrollView style={[s.colInfo, { width: Math.min(460, Math.max(360, larg * 0.43)) }]} contentContainerStyle={[s.colInfoDentro, { paddingLeft: folgaE }]} showsVerticalScrollIndicator={false}>
          <Text style={s.rot}>SÉRIE</Text>
          <Text style={s.tit} numberOfLines={3}>{p.nome}</Text>
          <View style={s.meta}>
            {tm.nota ? <View style={s.nota}><Ionicons name="star" size={13} color={COR.amarelo} /><Text style={s.notaTxt}>{nota(tm.nota)}</Text></View> : null}
            <Text style={s.metaTxt} numberOfLines={2}>{meta1}</Text>
          </View>
          {info?.sinopse || tm.sinopse ? <Sinopse texto={(info?.sinopse || tm.sinopse)!} linhas={alt >= 420 ? 6 : 5} porLinha={60} estilo={s.sinopse} /> : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            {info && alvo && alvoEp ? (
              <Pressable onPress={() => abrirEp(info, alvo.temp, alvo.idx)} style={[s.btn, { backgroundColor: '#FFF', borderColor: '#FFF' }]}>
                <Ionicons name="play" size={13} color="#0B0B0C" /><Text style={[s.btnTxt, { color: '#0B0B0C' }]}>{alvoPos ? 'Continuar' : 'Assistir'} T{alvo.temp} · E{alvoEp.num}</Text>
              </Pressable>
            ) : null}
            <View style={{ flex: 1 }} />
            <Pressable onPress={async () => { if (!lista) return; const on = await alternarFavorito(lista.id, item); setFav(on); if (on) garantirPermissao(); }} style={[s.btn, s.btnIcone]} accessibilityLabel={fav ? 'Tirar dos favoritos' : 'Favoritar'}>
              <Ionicons name={fav ? 'star' : 'star-outline'} size={15} color={fav ? COR.amarelo : '#FFF'} />
            </Pressable>
            <Pressable onPress={async () => lista && setNaLista(await alternarDepois(lista.id, item))} style={[s.btn, s.btnIcone]} accessibilityLabel={naLista ? 'Tirar de Assistir depois' : 'Assistir depois'}>
              <Ionicons name={naLista ? 'checkmark' : 'add'} size={19} color="#FFF" />
            </Pressable>
            {info?.trailer || tm.trailer ? (
              <Pressable onPress={() => setVerTrailer(true)} style={[s.btn, s.btnIcone]} accessibilityLabel="Trailer">
                <Ionicons name="logo-youtube" size={15} color="#FFF" />
              </Pressable>
            ) : null}
          </View>
          {info ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              <Pressable onPress={() => setGaveta(true)} style={[s.seletor, { flex: 1, marginTop: 0 }]}>
                <Text style={s.seletorTxt}>Temporada {temp} <Text style={s.seletorSub}>· {t?.eps.length || 0} episódios</Text></Text>
                <Ionicons name="chevron-down" size={16} color="#FFF" />
              </Pressable>
              <Pressable onPress={baixarTemporada} style={[s.seletor, { marginTop: 0, width: 38, paddingHorizontal: 0, justifyContent: 'center' }]} accessibilityLabel="Baixar temporada">
                <Ionicons name="arrow-down-circle-outline" size={19} color="#FFF" />
              </Pressable>
            </View>
          ) : null}
        </ScrollView>

        <View style={{ flex: 1 }}>
          {erro ? <Vazio icone="cloud-offline-outline" texto={erro} />
            : !info ? <Carregando />
            : (
              <FlatList
                data={t?.eps || []}
                keyExtractor={(e) => e.id}
                ListHeaderComponent={<Text style={s.epRot}>{sel ? 'TOQUE NOS EPISÓDIOS PARA SELECIONAR' : `EPISÓDIOS${vistosNaTemp ? `  ·  ${vistosNaTemp} de ${t?.eps.length} assistidos` : ''}`}</Text>}
                contentContainerStyle={{ paddingTop: 14, paddingBottom: sel ? 90 : 50, paddingRight: folgaD }}
                extraData={[vis, sel]}
                renderItem={({ item: e, index }) => <CardEp ep={e} visto={!!vis[e.url]} pos={pos[e.url]} selecao={sel ? sel.includes(e.url) : null} onPress={() => (sel ? alternarSel(e.url) : abrirEp(info, temp, index))} onSegurar={() => alternarSel(e.url)} />}
              />
            )}
          <Vinheta altura={60} />
        </View>
      </SafeAreaView>

      <Modal visible={gaveta} transparent animationType="fade" onRequestClose={() => setGaveta(false)} supportedOrientations={['landscape']}>
        <Pressable style={s.veu} onPress={() => setGaveta(false)}>
          <Pressable style={s.gaveta} onPress={() => {}}>
            <Text style={s.gavTit}>Temporadas</Text>
            <Text style={s.gavSub} numberOfLines={1}>{p.nome} · {info?.temporadas.length} temporadas</Text>
            <FlatList
              data={info?.temporadas || []}
              keyExtractor={(x) => x.num}
              contentContainerStyle={{ gap: 5, paddingTop: 12, paddingBottom: 30 }}
              renderItem={({ item: tp }) => {
                const v = tp.eps.filter((e) => vis[e.url]).length;
                const on = tp.num === temp;
                const conteudo = (
                  <>
                    <Text style={s.gavItemTxt}>Temporada {tp.num}</Text>
                    <Text style={[s.gavItemSub, { color: on ? '#E6E0FF' : v === tp.eps.length ? '#59D499' : COR.mudo }]}>{v === tp.eps.length ? 'Assistida' : v ? `${v} de ${tp.eps.length}` : `${tp.eps.length} episódios`}</Text>
                  </>
                );
                return (
                  <Pressable onPress={() => { setTemp(tp.num); setGaveta(false); }}>
                    {on ? <LinearGradient colors={['#8F73FF', '#5E3FE6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.gavItem}>{conteudo}</LinearGradient> : <View style={[s.gavItem, { backgroundColor: COR.superficie2 }]}>{conteudo}</View>}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
      {sel ? (
        <View style={s.barraSel} pointerEvents="box-none">
          <View style={s.barraSelIn}>
            <Pressable onPress={() => setSel(null)} hitSlop={8} style={s.selFechar} accessibilityLabel="Sair da seleção"><Ionicons name="close" size={18} color="#FFF" /></Pressable>
            <Text style={s.selQtd}>{sel.length} {sel.length === 1 ? 'selecionado' : 'selecionados'}</Text>
            <Pressable onPress={() => setSel(t && sel.length < t.eps.length ? t.eps.map((e) => e.url) : [])} style={s.selBtn}><Text style={s.selBtnTxt}>{t && sel.length < t.eps.length ? 'Todos' : 'Nenhum'}</Text></Pressable>
            <View style={{ flex: 1 }} />
            {selNaoVistos.length ? <Pressable onPress={() => acaoSel(() => marcarEps(selNaoVistos, true))} style={s.selBtn}><Ionicons name="checkmark" size={15} color="#FFF" /><Text style={s.selBtnTxt}>Assistido</Text></Pressable> : null}
            {selVistos.length ? <Pressable onPress={() => acaoSel(() => marcarEps(selVistos, false))} style={s.selBtn}><Ionicons name="eye-off-outline" size={15} color="#FFF" /><Text style={s.selBtnTxt}>Não assistido</Text></Pressable> : null}
            {suportado && selSemDl.length && lista ? <Pressable onPress={() => acaoSel(() => { baixar(selSemDl.map((e) => faixaEp(temp, e)), lista.id); avisar(selSemDl.length === 1 ? 'Episódio na fila de downloads' : `${selSemDl.length} episódios na fila de downloads`); })} style={s.selBtn}><Ionicons name="arrow-down" size={15} color="#FFF" /><Text style={s.selBtnTxt}>Baixar</Text></Pressable> : null}
            {suportado && selComDl.length ? <Pressable onPress={apagarSel} style={s.selBtn}><Ionicons name="trash-outline" size={15} color="#FF8B8F" /><Text style={[s.selBtnTxt, { color: '#FF8B8F' }]}>Apagar download</Text></Pressable> : null}
          </View>
        </View>
      ) : null}
      {aviso ? (
        <View style={s.aviso} pointerEvents="box-none">
          <View style={s.avisoIn}>
            <Ionicons name="checkmark" size={14} color="#0B0B0C" />
            <Text style={s.avisoTxt}>{aviso.txt}</Text>
            {aviso.desfazer ? <Pressable onPress={aviso.desfazer} hitSlop={10}><Text style={s.avisoBtn}>Desfazer</Text></Pressable> : null}
          </View>
        </View>
      ) : null}
      <Trailer url={info?.trailer || tm.trailer} titulo={p.nome} aberto={verTrailer} onFechar={() => setVerTrailer(false)} />
    </View>
  );
}

function CardEp({ ep, visto, pos, selecao, onPress, onSegurar }: { ep: Episodio; visto: boolean; pos?: Posicao; selecao: boolean | null; onPress: () => void; onSegurar: () => void }) {
  const começado = !visto && pos && pos.pos > 0 && pos.dur > 0;
  const { d } = useDownload(ep.url);
  const dl = !d ? '' : d.estado === 'pronto' ? 'Baixado' : d.estado === 'baixando' ? `Baixando ${pct(d)}%` : d.estado === 'fila' ? 'Na fila para baixar' : d.estado === 'pausado' ? 'Download pausado' : 'Download falhou';
  // notebook: botão direito faz o mesmo que "segurar" (começa a seleção)
  const direito = Platform.OS === 'web' ? { onContextMenu: (ev: any) => { ev.preventDefault?.(); onSegurar(); } } : {};
  return (
    <Pressable onPress={onPress} onLongPress={onSegurar} delayLongPress={380} {...(direito as any)}
      style={({ pressed }) => [s.ep, selecao && { backgroundColor: 'rgba(124,92,255,0.14)' }, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
      <View style={s.thumb}>
        {ep.img ? <Image source={imgLeve(ep.img, 'cena')} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={ep.img} /> : <Ionicons name="play" size={22} color={COR.apagado} />}
        {visto ? <View style={s.vistoMask}><Text style={s.vistoTxt}>Assistido</Text></View> : null}
        {selecao !== null ? <View style={[s.caixa, selecao && s.caixaOn]}>{selecao ? <Ionicons name="checkmark" size={13} color="#FFF" /> : null}</View> : null}
        {começado ? <View style={s.trilho}><View style={[s.barra, { width: `${(pos!.pos / pos!.dur) * 100}%` }]} /></View> : null}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[s.epTit, visto && { color: COR.mudo }]} numberOfLines={2}>{ep.num}. {ep.nome}</Text>
          {começado ? <Text style={s.epDur}>{restam(pos!.pos, pos!.dur)}</Text> : ep.dur ? <Text style={s.epDur}>{duracao(ep.dur)}</Text> : null}
        </View>
        {ep.sinopse ? <Text style={[s.epSin, visto && { color: COR.apagado }]} numberOfLines={2}>{ep.sinopse}</Text> : null}
        {dl ? <View style={s.dl}><Ionicons name={d?.estado === 'erro' ? 'alert-circle-outline' : 'arrow-down'} size={11} color={d?.estado === 'erro' ? '#FF8B8F' : COR.roxoClaro} /><Text style={[s.dlTxt, d?.estado === 'erro' && { color: '#FF8B8F' }]}>{dl}</Text></View> : null}
      </View>
    </Pressable>
  );
}

function alvoEp0(x: InfoSerie | null, a: { temp: string; idx: number } | null, po: Record<string, Posicao>) {
  const u = a && x ? x.temporadas.find((t) => t.num === a.temp)?.eps[a.idx]?.url : undefined;
  return !!(u && po[u]);
}

// "Continuar assistindo": o episódio que a pessoa assistia por último (se já terminou, o seguinte)
function epDoRecente(x: InfoSerie, t?: string, e?: string, vi: Record<string, 1> = {}) {
  if (!t || !e) return null;
  const ti = x.temporadas.findIndex((s) => Number(s.num) === Number(t));
  if (ti < 0) return null;
  const idx = x.temporadas[ti].eps.findIndex((ep) => Number(ep.num) === Number(e));
  if (idx < 0) return null;
  if (!vi[x.temporadas[ti].eps[idx].url]) return { temp: x.temporadas[ti].num, idx };
  if (idx + 1 < x.temporadas[ti].eps.length) return { temp: x.temporadas[ti].num, idx: idx + 1 };
  if (ti + 1 < x.temporadas.length && x.temporadas[ti + 1].eps.length) return { temp: x.temporadas[ti + 1].num, idx: 0 };
  return { temp: x.temporadas[ti].num, idx };
}

// Abre no episódio começado; senão no seguinte ao último visto
function proximoAssistir(x: InfoSerie, po: Record<string, Posicao>, vi: Record<string, 1>) {
  let ultimo: { temp: string; idx: number } | null = null;
  for (const t of x.temporadas) for (let i = 0; i < t.eps.length; i++) {
    const u = t.eps[i].url;
    if (po[u] && !vi[u]) return { temp: t.num, idx: i };
    if (vi[u]) ultimo = { temp: t.num, idx: i };
  }
  if (!ultimo) return { temp: x.temporadas[0]?.num || '', idx: 0 };
  const ti = x.temporadas.findIndex((t) => t.num === ultimo!.temp);
  if (ultimo.idx + 1 < x.temporadas[ti].eps.length) return { temp: ultimo.temp, idx: ultimo.idx + 1 };
  if (ti + 1 < x.temporadas.length) return { temp: x.temporadas[ti + 1].num, idx: 0 };
  return ultimo;
}

const s = StyleSheet.create({
  voltar: { position: 'absolute', top: 12, left: 16, zIndex: 2, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  colInfo: { flexGrow: 0 },
  // centralizado na altura: sem o vão vazio embaixo; com a sinopse aberta, rola
  colInfoDentro: { flexGrow: 1, justifyContent: 'center', paddingLeft: 28, paddingRight: 20, paddingTop: 58, paddingBottom: 20 },
  rot: { fontFamily: FONTE.titulo, fontSize: 11, color: COR.roxoClaro, letterSpacing: 0.6 },
  tit: { fontFamily: FONTE.titulo, fontSize: 24, color: COR.texto, lineHeight: 29, marginTop: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  nota: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  notaTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: COR.amarelo },
  metaTxt: { flex: 1, fontFamily: FONTE.texto, fontSize: 12, color: COR.texto2 },
  sinopse: { fontFamily: FONTE.texto, fontSize: 12.5, color: '#C9CED9', lineHeight: 19, marginTop: 10 },
  btn: { height: 38, borderRadius: 11, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  btnIcone: { width: 38, paddingHorizontal: 0, justifyContent: 'center' },
  btnTxt: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF' },
  seletor: { marginTop: 14, height: 42, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda },
  seletorTxt: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF' },
  seletorSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  epRot: { fontFamily: FONTE.titulo, fontSize: 10, color: COR.apagado, letterSpacing: 0.6, marginBottom: 6, marginLeft: 8 },
  ep: { flexDirection: 'row', gap: 12, padding: 7, borderRadius: 12 },
  thumb: { width: 118, height: 66, borderRadius: 10, overflow: 'hidden', backgroundColor: COR.superficie2, alignItems: 'center', justifyContent: 'center' },
  vistoMask: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  vistoTxt: { fontFamily: FONTE.titulo, color: '#FFF', fontSize: 11 },
  caixa: { position: 'absolute', right: 5, bottom: 5, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(8,9,13,0.6)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center' },
  caixaOn: { backgroundColor: COR.roxo, borderColor: COR.roxo },
  barraSel: { position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center' },
  barraSelIn: { flexDirection: 'row', alignItems: 'center', gap: 6, width: '94%', maxWidth: 900, height: 48, paddingHorizontal: 8, borderRadius: 14, backgroundColor: '#161924', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, elevation: 12 },
  selFechar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  selQtd: { fontFamily: FONTE.titulo, fontSize: 13, color: '#FFF', marginRight: 4 },
  selBtn: { height: 34, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.08)' },
  selBtnTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: '#FFF' },
  dl: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  dlTxt: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  aviso: { position: 'absolute', left: 0, right: 0, bottom: 18, alignItems: 'center' },
  avisoIn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF', borderRadius: 999, paddingHorizontal: 14, height: 36 },
  avisoTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: '#0B0B0C' },
  avisoBtn: { fontFamily: FONTE.titulo, fontSize: 12, color: COR.roxo, marginLeft: 6 },
  trilho: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  barra: { height: 3, backgroundColor: COR.roxo },
  epTit: { flex: 1, fontFamily: FONTE.titulo, fontSize: 12.5, color: COR.texto, lineHeight: 17 },
  epDur: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  epSin: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, lineHeight: 15, marginTop: 2 },
  veu: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  gaveta: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 300, backgroundColor: '#0F1118', borderTopRightRadius: 18, borderBottomRightRadius: 18, borderRightWidth: 1, borderRightColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 14, paddingTop: 18 },
  gavTit: { fontFamily: FONTE.titulo, fontSize: 16, color: '#FFF' },
  gavSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  gavItem: { height: 40, borderRadius: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gavItemTxt: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: '#FFF' },
  gavItemSub: { fontFamily: FONTE.texto, fontSize: 10.5 },
});
