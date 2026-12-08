// Peças visuais reaproveitadas (mesmo estilo da TV: escuro, roxo, arredondado).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View, type DimensionValue, type ViewStyle } from 'react-native';
import { imgLeve } from '@/lib/formato';
import { COR, ESPACO, FONTE, RAIO } from '@/lib/tema';

export function Titulo({ children, style }: { children: ReactNode; style?: any }) {
  return <Text style={[s.titulo, style]} numberOfLines={2}>{children}</Text>;
}
export function Rotulo({ children, cor = COR.roxoClaro }: { children: ReactNode; cor?: string }) {
  return <Text style={[s.rotulo, { color: cor }]}>{children}</Text>;
}
export function Mudo({ children, linhas, style }: { children: ReactNode; linhas?: number; style?: any }) {
  return <Text style={[s.mudo, style]} numberOfLines={linhas}>{children}</Text>;
}

export function Botao({ texto, icone, onPress, claro, style }: { texto: string; icone?: keyof typeof Ionicons.glyphMap; onPress: () => void; claro?: boolean; style?: ViewStyle }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.botao, claro ? s.botaoClaro : s.botaoEscuro, pressed && { opacity: 0.8 }, style]}>
      {icone ? <Ionicons name={icone} size={20} color={claro ? '#0B0B0C' : '#FFF'} /> : null}
      <Text style={[s.botaoTxt, { color: claro ? '#0B0B0C' : '#FFF' }]}>{texto}</Text>
    </Pressable>
  );
}

export function Carregando({ texto }: { texto?: string }) {
  return (
    <View style={s.centro}>
      <ActivityIndicator color={COR.roxoClaro} size="large" />
      {texto ? <Mudo style={{ marginTop: ESPACO.md, textAlign: 'center' }}>{texto}</Mudo> : null}
    </View>
  );
}
// ---------- Carregando com cards cinza (no formato final, trocados pelo conteúdo quando chega) ----------
// Um brilho só para todos os blocos da tela (uma animação, não uma por bloco)
const brilho = new Animated.Value(0);
let usosBrilho = 0;
let animBrilho: Animated.CompositeAnimation | null = null;
function useBrilho() {
  useEffect(() => {
    if (!usosBrilho++) {
      brilho.setValue(0);
      animBrilho = Animated.loop(Animated.timing(brilho, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web', isInteraction: false }));
      animBrilho.start();
    }
    return () => { if (!--usosBrilho) { animBrilho?.stop(); animBrilho = null; } };
  }, []);
  return brilho;
}
/** bloco cinza com brilho passando */
export function Cinza({ largura, altura, raio = 6, style }: { largura: DimensionValue; altura: number; raio?: number; style?: ViewStyle }) {
  const b = useBrilho();
  const w = typeof largura === 'number' ? largura : 300;
  return (
    <View style={[{ width: largura, height: altura, borderRadius: raio, backgroundColor: COR.superficie2, overflow: 'hidden' }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: b.interpolate({ inputRange: [0, 1], outputRange: [-w, w] }) }] }]}>
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}
/** grade de pôsteres cinza (mesmo tamanho e espaço do Cartaz na grade) */
export function GradeCinza({ largura, colunas, linhas = 3 }: { largura: number; colunas: number; linhas?: number }) {
  return (
    <View style={{ flex: 1, overflow: 'hidden', marginRight: -10, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' }}>
      {Array.from({ length: colunas * linhas }, (_, i) => (
        <View key={i} style={{ width: `${100 / colunas}%`, paddingRight: 10, paddingBottom: 12 }}>
          <Cinza largura={largura} altura={largura * 1.5} raio={10} />
          <Cinza largura={largura * 0.75} altura={9} raio={5} style={{ marginTop: 7 }} />
        </View>
      ))}
    </View>
  );
}
export function Vazio({ icone = 'film-outline', texto, acao }: { icone?: keyof typeof Ionicons.glyphMap; texto: string; acao?: ReactNode }) {
  return (
    <View style={s.centro}>
      <Ionicons name={icone} size={44} color={COR.apagado} />
      <Mudo style={{ marginTop: ESPACO.md, textAlign: 'center', maxWidth: 300 }}>{texto}</Mudo>
      {acao}
    </View>
  );
}

export function Busca({ valor, onChange, placeholder }: { valor: string; onChange: (t: string) => void; placeholder: string }) {
  return (
    <View style={s.busca}>
      <Ionicons name="search" size={18} color={COR.mudo} />
      <TextInput value={valor} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={COR.mudo} style={s.buscaTxt} returnKeyType="search" autoCorrect={false} />
      {valor ? <Pressable onPress={() => onChange('')} hitSlop={10}><Ionicons name="close-circle" size={18} color={COR.mudo} /></Pressable> : null}
    </View>
  );
}

export type Chip = { id: string; nome: string; icone?: keyof typeof Ionicons.glyphMap };
export function Chips({ itens, ativo, onPress }: { itens: Chip[]; ativo: string; onPress: (id: string) => void }) {
  return (
    <FlatList
      horizontal showsHorizontalScrollIndicator={false} data={itens} keyExtractor={(c) => c.id}
      contentContainerStyle={{ paddingHorizontal: ESPACO.lg, gap: ESPACO.sm }} style={{ flexGrow: 0 }}
      renderItem={({ item }) => {
        const on = item.id === ativo;
        return (
          <Pressable onPress={() => onPress(item.id)} style={[s.chip, on && s.chipOn]}>
            {item.icone ? <Ionicons name={item.icone} size={15} color={on ? '#FFF' : COR.texto2} /> : null}
            <Text style={[s.chipTxt, on && { color: '#FFF' }]} numberOfLines={1}>{item.nome}</Text>
          </Pressable>
        );
      }}
    />
  );
}

/** entrou na lista (ou ganhou episódio) nos últimos 7 dias; aceita data em segundos ou milissegundos */
export const ehNovo = (adicionado?: number) => !!adicionado && Date.now() - (adicionado > 1e12 ? adicionado : adicionado * 1000) < 7 * 86400000;
/** nota de 0 a 10 com uma casa ("7,8"); fora disso, nada */
export const notaTxt = (n?: number) => (n && n > 0 && n <= 10 ? (Math.round(n * 10) / 10).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '');

// Pôster 2:3 com selos (novo, nota, favorito, assistido, progresso)
export const Cartaz = memo(function Cartaz({ img, nome, largura, onPress, visto, progresso, favorito, nota, adicionado, serie, selo }: { img: string; nome: string; largura: number; onPress: () => void; visto?: boolean; progresso?: number; favorito?: boolean; nota?: number; adicionado?: number; serie?: boolean; selo?: string }) {
  const alt = largura * 1.5;
  const nt = visto ? '' : notaTxt(nota);
  const novo = !visto && ehNovo(adicionado);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ width: largura }, pressed && { opacity: 0.75 }]}>
      <View style={[s.cartaz, { width: largura, height: alt }]}>
        {img ? <Image source={imgLeve(img)} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={img} cachePolicy="memory-disk" /> : <Ionicons name="film-outline" size={28} color={COR.apagado} />}
        {visto ? <View style={s.vistoMask}><Text style={s.vistoTxt}>Assistido</Text></View> : null}
        {/* filme novo: faixa no canto de cima; série com episódio novo: faixa embaixo (não briga com a nota) */}
        {novo && !serie ? <View style={s.novo}><Text style={s.novoTxt}>NOVO</Text></View> : null}
        {selo ? <View style={s.epNovo}><Text style={s.novoTxt} numberOfLines={1}>{selo}</Text></View>
          : novo && serie ? <View style={s.epNovo}><Text style={s.novoTxt} numberOfLines={1}>EPISÓDIO NOVO</Text></View> : null}
        {favorito || nt ? (
          <View style={s.selos}>
            {favorito ? <Ionicons name="star" size={15} color={COR.amarelo} /> : null}
            {nt ? <View style={s.nota}><Text style={s.notaEst}>★</Text><Text style={s.notaTxt}>{nt}</Text></View> : null}
          </View>
        ) : null}
        {!visto && progresso ? (
          <View style={s.trilho}><View style={[s.barra, { width: `${Math.min(100, progresso * 100)}%` }]} /></View>
        ) : null}
      </View>
      <Text style={s.cartazNome} numberOfLines={1}>{nome}</Text>
    </Pressable>
  );
}, (a, b) => a.img === b.img && a.nome === b.nome && a.largura === b.largura && a.visto === b.visto && a.progresso === b.progresso && a.favorito === b.favorito && a.nota === b.nota && a.adicionado === b.adicionado && a.serie === b.serie && a.selo === b.selo);

export function Vinheta({ altura = 120, style }: { altura?: number; style?: ViewStyle }) {
  return <LinearGradient pointerEvents="none" colors={['rgba(8,9,13,0)', 'rgba(8,9,13,0.85)']} style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: altura }, style]} />;
}

export function Logo({ altura = 30 }: { altura?: number }) {
  return <Image source={require('../assets/logo.png')} style={{ height: altura, width: altura * 2.97 }} contentFit="contain" />;
}

const s = StyleSheet.create({
  titulo: { fontFamily: FONTE.titulo, fontSize: 26, color: COR.texto, lineHeight: 32 },
  rotulo: { fontFamily: FONTE.titulo, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' },
  mudo: { fontFamily: FONTE.texto, fontSize: 14, color: COR.mudo, lineHeight: 20 },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: ESPACO.xxl },
  botao: { height: 50, borderRadius: RAIO.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ESPACO.sm, paddingHorizontal: ESPACO.xl },
  botaoClaro: { backgroundColor: '#FFF' },
  botaoEscuro: { backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  botaoTxt: { fontFamily: FONTE.titulo, fontSize: 16 },
  busca: { marginHorizontal: ESPACO.lg, height: 46, borderRadius: RAIO.md, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', paddingHorizontal: ESPACO.md, gap: ESPACO.sm },
  buscaTxt: { flex: 1, color: COR.texto, fontFamily: FONTE.texto, fontSize: 15 },
  chip: { height: 36, borderRadius: RAIO.pilula, paddingHorizontal: ESPACO.lg, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 220 },
  chipOn: { backgroundColor: COR.roxo, borderColor: COR.roxoClaro },
  chipTxt: { fontFamily: FONTE.textoForte, fontSize: 14, color: COR.texto2 },
  cartaz: { borderRadius: 10, overflow: 'hidden', backgroundColor: COR.superficie2, alignItems: 'center', justifyContent: 'center' },
  cartazNome: { fontFamily: FONTE.texto, fontSize: 11, color: COR.texto2, marginTop: 5 },
  vistoMask: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  vistoTxt: { fontFamily: FONTE.titulo, color: '#FFF', fontSize: 12 },
  selos: { position: 'absolute', top: 6, right: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  nota: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: 'rgba(8,9,13,0.72)', borderRadius: 7, paddingHorizontal: 5, paddingVertical: 1.5 },
  notaEst: { fontFamily: FONTE.titulo, fontSize: 9.5, color: COR.amarelo },
  notaTxt: { fontFamily: FONTE.titulo, fontSize: 10, color: '#FFF' },
  novo: { position: 'absolute', top: 8, left: 0, backgroundColor: COR.vermelho, borderTopRightRadius: 6, borderBottomRightRadius: 6, paddingLeft: 6, paddingRight: 7, paddingVertical: 1.5 },
  epNovo: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: COR.vermelho, alignItems: 'center', paddingVertical: 2.5 },
  novoTxt: { fontFamily: FONTE.titulo, fontSize: 9.5, color: '#FFF', letterSpacing: 0.3 },
  trilho: { position: 'absolute', left: 8, right: 8, bottom: 8, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  barra: { height: 4, backgroundColor: COR.vermelho },
});
