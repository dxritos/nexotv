// Busca geral: filmes, séries e canais de uma vez, com abas para filtrar.
import ListaH from '@/components/ListaH';
import { esconderAdulto } from '@/lib/pin';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cartaz } from '@/components/ui';
import { lerPrefs, type Item } from '@/lib/armazem';
import { useApp } from '@/lib/contexto';
import { tocar } from '@/lib/fila';
import { adulto, catalogoCompleto, categorias, itens, urlDe } from '@/lib/xtream';
import { COR, FONTE, RAIO } from '@/lib/tema';

type Aba = 'tudo' | 'vod' | 'series' | 'live';
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function Busca() {
  const { lista } = useApp();
  const { width } = useWindowDimensions();
  const ins = useSafeAreaInsets(); // câmera/bordas do celular deitado
  const [q, setQ] = useState('');
  const [aba, setAba] = useState<Aba>('tudo');
  const [base, setBase] = useState<{ live: Item[]; vod: Item[]; series: Item[] }>({ live: [], vod: [], series: [] });

  useEffect(() => {
    if (!lista) return;
    (async () => {
      const ocultar = await esconderAdulto();
      for (const k of ['live', 'vod', 'series'] as const) {
        try {
          const cs = await categorias(lista, k);
          const ruins = ocultar ? new Set(cs.filter((c) => adulto(c.nome)).map((c) => c.id)) : new Set<string>();
          // filmes/séries montados por categoria (não trava); canais vêm numa lista só (menor)
          const todosK = k === 'live' ? await itens(lista, k) : await catalogoCompleto(lista, k, cs.filter((c) => !ruins.has(c.id)));
          const permitidas = new Set(cs.map((c) => c.id)); // categorias bloqueadas no painel já saíram de cs
          const x = todosK.filter((i) => (!i.cat || permitidas.has(i.cat)) && (!ocultar || (!adulto(i.nome) && !(i.cat && ruins.has(i.cat)))));
          setBase((b) => ({ ...b, [k]: x.map((i) => ({ ...i, n: norm(i.nome) }) as any) }));
        } catch { /* sem catálogo */ }
      }
    })();
  }, [lista]);

  const res = useMemo(() => {
    const t = norm(q.trim());
    if (t.length < 2) return { live: [], vod: [], series: [] } as typeof base;
    const f = (a: any[]) => a.filter((i) => i.n.includes(t)).slice(0, 60);
    return { live: f(base.live), vod: f(base.vod), series: f(base.series) };
  }, [q, base]);
  const total = res.live.length + res.vod.length + res.series.length;
  const largura = 92;

  const abrir = (it: Item) => {
    if (it.tipo === 'live' && lista) { tocar([{ url: urlDe(lista, it), titulo: it.nome, tipo: 'live', item: it, img: it.img }], 0); return router.push('/player'); }
    router.push({ pathname: it.tipo === 'vod' ? '/filme/[id]' : '/serie/[id]', params: { id: it.id, nome: it.nome, img: it.img, ext: it.ext || '' } });
  };
  const linha = (titulo: string, dados: Item[]) => dados.length ? (
    <View style={{ marginTop: 14 }}>
      <Text style={s.secao}>{titulo} <Text style={s.cont}>{dados.length}</Text></Text>
      <ListaH data={dados} keyExtractor={(x) => x.tipo + x.id} contentContainerStyle={{ gap: 10 }}
        renderItem={({ item }) => <Cartaz img={item.img} nome={item.nome} largura={largura} onPress={() => abrir(item)} nota={item.nota} adicionado={item.adicionado} serie={item.tipo === 'series'} />} />
    </View>
  ) : null;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: COR.fundo, paddingHorizontal: 20, paddingTop: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={() => router.back()} style={s.voltar} hitSlop={10}><Ionicons name="chevron-back" size={20} color="#FFF" /></Pressable>
        <View style={s.campo}>
          <Ionicons name="search" size={16} color={COR.mudo} />
          <TextInput autoFocus value={q} onChangeText={setQ} placeholder="Buscar filmes, séries e canais" placeholderTextColor={COR.mudo} style={s.campoTxt} returnKeyType="search" />
          {q ? <Pressable onPress={() => setQ('')} hitSlop={8}><Ionicons name="close-circle" size={16} color={COR.mudo} /></Pressable> : null}
        </View>
      </View>
      {q.trim().length >= 2 ? (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
          {([['tudo', `Tudo · ${total}`], ['vod', `Filmes · ${res.vod.length}`], ['series', `Séries · ${res.series.length}`], ['live', `Canais · ${res.live.length}`]] as [Aba, string][]).map(([id, n]) => (
            <Pressable key={id} onPress={() => setAba(id)} style={[s.chip, aba === id && s.chipOn]}><Text style={[s.chipTxt, aba === id && { color: '#FFF' }]}>{n}</Text></Pressable>
          ))}
        </View>
      ) : null}
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
        {q.trim().length < 2 ? <Text style={s.dica}>Digite pelo menos 2 letras.</Text>
          : !total ? <Text style={s.dica}>Nada encontrado para "{q}".</Text>
          : (
            <>
              {(aba === 'tudo' || aba === 'vod') && linha('Filmes', res.vod)}
              {(aba === 'tudo' || aba === 'series') && linha('Séries', res.series)}
              {(aba === 'tudo' || aba === 'live') && res.live.length ? (
                <View style={{ marginTop: 14 }}>
                  <Text style={s.secao}>Canais <Text style={s.cont}>{res.live.length}</Text></Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {res.live.map((c) => (
                      <Pressable key={c.id} onPress={() => abrir(c)} style={[s.canal, { width: (width - ins.left - ins.right - 40 - 16) / 3 }]}>
                        <View style={s.logo}>{c.img ? <Image source={c.img} style={{ width: 34, height: 22 }} contentFit="contain" /> : null}</View>
                        <Text style={s.canalTxt} numberOfLines={1}>{c.nome}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  voltar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COR.superficie, alignItems: 'center', justifyContent: 'center' },
  campo: { flex: 1, height: 40, borderRadius: 12, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.roxo, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 },
  campoTxt: { flex: 1, color: COR.texto, fontFamily: FONTE.texto, fontSize: 14, paddingVertical: 0 },
  chip: { height: 30, borderRadius: RAIO.pilula, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda },
  chipOn: { backgroundColor: COR.roxo, borderColor: COR.roxoClaro },
  chipTxt: { fontFamily: FONTE.textoForte, fontSize: 12, color: COR.texto2 },
  secao: { fontFamily: FONTE.titulo, fontSize: 13, color: COR.texto, marginBottom: 8 },
  cont: { fontFamily: FONTE.texto, fontSize: 11, color: COR.mudo },
  dica: { fontFamily: FONTE.texto, fontSize: 13, color: COR.mudo, marginTop: 30, textAlign: 'center' },
  canal: { height: 40, borderRadius: 10, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 8 },
  logo: { width: 38, height: 26, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  canalTxt: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 11.5, color: COR.texto },
});
