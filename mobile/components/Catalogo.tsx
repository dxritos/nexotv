// Filmes / Séries (deitado): categorias na lateral | busca, ordem e grade de pôsteres.
import { semAdulto } from '@/lib/semAdulto';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Categorias from '@/components/Categorias';
import { Cartaz, GradeCinza, Vazio, Vinheta } from '@/components/ui';
import { depois, favoritos, gravarPreferencia, posicoes, preferencia, recentes, vistos, type Item, type Posicao } from '@/lib/armazem';
import { useCatalogoLeve } from '@/lib/useCatalogo';
import { marcasDaLista } from '@/lib/disponivel';
import { chaveFilme, posicoesG, vistosG } from '@/lib/historico';
import { urlDe } from '@/lib/xtream';
import { COR, FONTE, RAIO } from '@/lib/tema';

type Ordem = 'padrao' | 'az' | 'novos' | 'nota';
const ORDENS: { id: Ordem; nome: string }[] = [{ id: 'padrao', nome: 'Padrão' }, { id: 'az', nome: 'A–Z' }, { id: 'novos', nome: 'Mais recentes' }, { id: 'nota', nome: 'Melhor nota' }];
const CAT_W = 196;
// sem acento e minúsculo ("dragão" acha "Dragao"); guardado para não recalcular a cada letra
const normCache = new Map<string, string>();
const norm = (t: string) => { let n = normCache.get(t); if (n == null) { n = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); normCache.set(t, n); } return n; };

export default function Catalogo({ tipo }: { tipo: 'vod' | 'series' }) {
  const { lista, cats, todos, carregando, carregandoTodos, progresso, erro, pedirTodos, daCategoria } = useCatalogoLeve(tipo);
  const [area, setArea] = useState(0); // largura real da grade (medida na tela: desconta câmera/bordas)
  // categoria marcada na hora; a grade troca logo em seguida sem travar o toque
  const [catSel, setCatSel] = useState('');
  const cat = useDeferredValue(catSel);
  const [q, setQ] = useState('');
  const qBusca = useDeferredValue(q); // digitar fica fluido mesmo com milhares de títulos
  const [ordem, setOrdem] = useState<Ordem>('padrao');
  const [favItens, setFavItens] = useState<Item[]>([]);
  const favs = useMemo(() => new Set(favItens.map((x) => x.id)), [favItens]);
  const [contItens, setContItens] = useState<Item[]>([]);
  const [depoisItens, setDepoisItens] = useState<Item[]>([]);
  const [catItens, setCatItens] = useState<{ cat: string; itens: Item[] } | null>(null);
  const [carregandoCat, setCarregandoCat] = useState(false);
  const [pos, setPos] = useState<Record<string, Posicao>>({});
  const [vis, setVis] = useState<Record<string, 1>>({});
  const [posG, setPosG] = useState<Record<string, Posicao>>({});
  const [visG, setVisG] = useState<Record<string, 1>>({});
  const grade = useRef<FlashListRef<Item>>(null);
  const unidade = tipo === 'vod' ? 'filmes' : 'séries';

  useFocusEffect(useCallback(() => {
    if (!lista) return;
    preferencia<Ordem>(`ordem_${tipo}`, 'padrao').then(setOrdem);
    // desta lista + os marcados em outras listas que existem nesta (achados pelo nome)
    favoritos(lista.id, tipo).then((f) => marcasDaLista(lista, 'g_favs', f, [tipo], setFavItens));
    depois(lista.id).then((d) => marcasDaLista(lista, 'g_depois', d.filter((x) => x.tipo === tipo), [tipo], setDepoisItens));
    // "Continuar assistindo" nunca mostra adulto (mesmo com "Ocultar categorias adultas" desligado)
    recentes(lista.id).then((r) => semAdulto(r.filter((x) => x.item.tipo === tipo), [lista], (x) => ({ item: x.item, titulo: x.titulo, lista: lista.id }), true)).then((r) => setContItens(r.map((x) => x.item)));
    if (tipo === 'vod') { posicoes(lista.id).then(setPos); vistos(lista.id).then(setVis); posicoesG().then(setPosG); vistosG().then(setVisG); }
  }, [lista, tipo]));

  // abre na última categoria usada (ou em Todos, se o catálogo inteiro já está guardado; senão na 1ª categoria)
  useEffect(() => {
    if (catSel || carregando || !cats.length) return;
    preferencia<string>(`cat_${tipo}`, '').then((c) => setCatSel(c && (c === 'todos' || c === 'fav' || c === 'cont' || c === 'depois' || cats.some((x) => x.id === c)) ? c : todos ? 'todos' : cats[0].id));
  }, [catSel, carregando, cats, todos, tipo]);
  const escolher = (id: string) => { setCatSel(id); gravarPreferencia(`cat_${tipo}`, id); grade.current?.scrollToOffset({ offset: 0, animated: false }); };

  // "Todos" (ou buscar em Todos) precisa do catálogo inteiro: baixa uma vez e guarda
  useEffect(() => { if (cat === 'todos' && !todos) pedirTodos(); }, [cat, todos, pedirTodos]);
  // uma categoria sem o catálogo inteiro: pede só ela ao servidor (rápido)
  useEffect(() => {
    if (!cat || cat === 'todos' || cat === 'fav' || cat === 'cont' || cat === 'depois' || todos) return;
    if (catItens?.cat === cat) return;
    let vivo = true;
    setCarregandoCat(true);
    daCategoria(cat).then((it) => { if (vivo) setCatItens({ cat, itens: it }); }).catch(() => { if (vivo) setCatItens({ cat, itens: [] }); }).finally(() => { if (vivo) setCarregandoCat(false); });
    return () => { vivo = false; };
  }, [cat, todos, daCategoria]); // eslint-disable-line react-hooks/exhaustive-deps

  const contagem = useMemo(() => { const m = new Map<string, number>(); (todos || []).forEach((x) => m.set(x.cat || '', (m.get(x.cat || '') || 0) + 1)); return m; }, [todos]);
  const listaCats = useMemo(() => [
    { id: 'todos', nome: tipo === 'vod' ? 'Todos os filmes' : 'Todas as séries', total: todos ? todos.length : undefined },
    { id: 'fav', nome: 'Favoritos', total: favItens.length },
    { id: 'cont', nome: 'Continuar assistindo', total: contItens.length },
    { id: 'depois', nome: 'Assistir depois', total: depoisItens.length },
    ...cats.map((c) => ({ id: c.id, nome: c.nome, bloqueada: c.bloqueada, total: c.bloqueada ? undefined : todos ? contagem.get(c.id) || 0 : undefined })),
  ], [cats, todos, favItens.length, contItens.length, depoisItens.length, contagem, tipo]);

  // índice por categoria (montado uma vez): trocar de categoria não percorre o catálogo inteiro
  const porCat = useMemo(() => { const m = new Map<string, Item[]>(); for (const x of todos || []) { const k = x.cat || ''; const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); } return m; }, [todos]);
  const itensVis = useMemo(() => {
    let r: Item[];
    if (cat === 'fav') r = favItens;
    else if (cat === 'cont') r = contItens;
    else if (cat === 'depois') r = depoisItens;
    else if (cat === 'todos') r = todos || [];
    else r = todos ? porCat.get(cat) || [] : catItens?.cat === cat ? catItens.itens : [];
    const t = norm(qBusca.trim());
    if (t) r = r.filter((x) => norm(x.nome).includes(t));
    // A–Z rápido: compara o nome já sem acento/minúsculo (localeCompare é muito lento no Android com milhares de itens)
    if (ordem === 'az') r = r.map((x) => [norm(x.nome), x] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((p) => p[1]);
    if (ordem === 'novos') r = [...r].sort((a, b) => (b.adicionado || 0) - (a.adicionado || 0));
    if (ordem === 'nota') r = [...r].sort((a, b) => (b.nota || 0) - (a.nota || 0));
    return r;
  }, [todos, porCat, cat, catItens, qBusca, ordem, favItens, contItens, depoisItens]);
  const esperando = carregando || !cat || (cat === 'todos' && !todos) || (!todos && cat !== 'fav' && cat !== 'cont' && cat !== 'depois' && cat !== 'todos' && catItens?.cat !== cat);

  const colunas = Math.max(3, Math.floor((area + 10) / 96));
  const largura = area ? Math.floor((area + 10) / colunas) - 10 : 0; // cada célula = pôster + 10 de espaço

  const trocarOrdem = () => {
    const nova = ORDENS[(ORDENS.findIndex((o) => o.id === ordem) + 1) % ORDENS.length].id;
    setOrdem(nova);
    gravarPreferencia(`ordem_${tipo}`, nova);
    grade.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const abrir = (it: Item) => router.push({ pathname: tipo === 'vod' ? '/filme/[id]' : '/serie/[id]', params: { id: it.id, nome: it.nome, img: it.img, ext: it.ext || '' } });
  const titulo = listaCats.find((c) => c.id === catSel)?.nome || '';
  const trocando = cat !== catSel || q !== qBusca;
  const renderItem = useCallback(({ item }: { item: Item }) => {
    const u = tipo === 'vod' && lista ? urlDe(lista, item) : '';
    const kg = tipo === 'vod' ? chaveFilme(item.nome) : '';
    const p = u ? pos[u] || posG[kg] : undefined;
    return <View style={{ flex: 1, paddingRight: 10, paddingBottom: 12 }}><Cartaz img={item.img} nome={item.nome} largura={largura} onPress={() => abrir(item)} nota={item.nota} adicionado={item.adicionado} serie={item.tipo === 'series'} favorito={favs.has(item.id)} visto={!!(u && (vis[u] || visG[kg]))} progresso={p && p.dur ? p.pos / p.dur : 0} /></View>;
  }, [tipo, lista, pos, vis, posG, visG, favs, largura]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <SafeAreaView edges={['top', 'right']} style={{ flex: 1, backgroundColor: COR.fundo, flexDirection: 'row' }}>
      <Categorias cats={listaCats} ativa={catSel} onEscolher={escolher} largura={CAT_W} />
      <View style={{ flex: 1, paddingHorizontal: 12, paddingTop: 12 }} onLayout={(e) => setArea(Math.floor(e.nativeEvent.layout.width - 24))}>
        <View style={s.cab}>
          <Text style={s.tit} numberOfLines={1}>{titulo} <Text style={s.sub}>{trocando || esperando ? '' : `${itensVis.length.toLocaleString('pt-BR')} ${itensVis.length === 1 ? (tipo === 'vod' ? 'filme' : 'série') : unidade}`}</Text></Text>
          {trocando || carregandoCat ? <ActivityIndicator size="small" color={COR.roxoClaro} /> : null}
          <View style={s.busca}>
            <Ionicons name="search" size={14} color={COR.mudo} />
            <TextInput value={q} onChangeText={setQ} placeholder={`Buscar em ${titulo}`} placeholderTextColor={COR.mudo} style={s.buscaTxt} />
            {q ? <Pressable onPress={() => setQ('')} hitSlop={8}><Ionicons name="close-circle" size={15} color={COR.mudo} /></Pressable> : null}
          </View>
          <Pressable onPress={trocarOrdem} style={s.ordem}>
            <Ionicons name="swap-vertical" size={14} color={COR.texto2} />
            <Text style={s.ordemTxt}>{ORDENS.find((o) => o.id === ordem)?.nome}</Text>
          </Pressable>
        </View>
        {erro && !itensVis.length ? <Vazio icone="cloud-offline-outline" texto={erro} />
          : esperando ? (
            // cards cinza no formato da grade; em "Todos" mostra também quantas categorias já chegaram
            !area ? null : <View style={{ flex: 1 }}>
              {cat === 'todos' && (carregandoTodos || !todos) ? <Text style={s.juntando} numberOfLines={1}>{`Juntando ${tipo === 'vod' ? 'todos os filmes' : 'todas as séries'}${progresso ? ` · ${progresso.feitas} de ${progresso.total} categorias` : '…'} · pode trocar de categoria enquanto isso`}</Text> : null}
              <GradeCinza largura={largura} colunas={colunas} />
            </View>
          )
          : !area ? null
          : !itensVis.length ? <Vazio texto={q ? `Nada encontrado para "${q}".` : cat === 'fav' ? 'Nenhum favorito ainda. Toque na estrela de um título.' : cat === 'cont' ? 'O que você começar a assistir aparece aqui.' : cat === 'depois' ? 'Toque no + de um título para guardar e assistir depois.' : 'Nada nesta categoria.'} />
          : (
            <View style={{ flex: 1, marginRight: -10 }}>
            <FlashList
              ref={grade}
              key={colunas}
              data={itensVis}
              numColumns={colunas}
              keyExtractor={(x, i) => `${x.id}_${i}`}
              contentContainerStyle={{ paddingBottom: 40 }}
              drawDistance={largura * 3}
              renderItem={renderItem}
            />
            </View>
          )}
        <Vinheta altura={60} />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  cab: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  tit: { flex: 1, fontFamily: FONTE.titulo, fontSize: 16, color: COR.texto },
  sub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  busca: { width: 210, height: 32, borderRadius: RAIO.pilula, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 6 },
  buscaTxt: { flex: 1, color: COR.texto, fontFamily: FONTE.texto, fontSize: 12, paddingVertical: 0 },
  ordem: { height: 32, borderRadius: RAIO.pilula, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12 },
  ordemTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: COR.texto2 },
  juntando: { fontFamily: FONTE.texto, fontSize: 11, color: COR.mudo, marginBottom: 8 },
});
