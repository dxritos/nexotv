// Fileira horizontal (cartazes, continuar assistindo…). No PC/navegador ganha setas para rolar com o mouse.
import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, View, type FlatListProps } from 'react-native';

const web = Platform.OS === 'web';
// as setas são só para o mouse: a navegação por teclado (lib/teclado.ts) pula elas
const SEM_TECLADO = { dataSet: { semTeclado: '1' }, tabIndex: -1 } as any;

export default function ListaH<T>(props: Omit<FlatListProps<T>, 'horizontal'>) {
  const ref = useRef<FlatList<T>>(null);
  const [x, setX] = useState(0);
  const [larg, setLarg] = useState(0);
  const [cont, setCont] = useState(0);
  const ir = (d: number) => ref.current?.scrollToOffset({ offset: Math.max(0, Math.min(cont - larg, x + d * larg * 0.8)), animated: true });
  return (
    <View onLayout={(e) => setLarg(e.nativeEvent.layout.width)}>
      <FlatList
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        {...props}
        onScroll={(e) => { setX(e.nativeEvent.contentOffset.x); props.onScroll?.(e); }}
        onContentSizeChange={(w, h) => { setCont(w); props.onContentSizeChange?.(w, h); }}
      />
      {web && x > 4 ? (
        <Pressable focusable={false} {...SEM_TECLADO} onPress={() => ir(-1)} style={[s.seta, { left: 4 }]} accessibilityLabel="Rolar para a esquerda">
          <Ionicons name="chevron-back" size={22} color="#FFF" />
        </Pressable>
      ) : null}
      {web && cont - larg - x > 4 ? (
        <Pressable focusable={false} {...SEM_TECLADO} onPress={() => ir(1)} style={[s.seta, { right: 4 }]} accessibilityLabel="Rolar para a direita">
          <Ionicons name="chevron-forward" size={22} color="#FFF" />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  // na altura das imagens (o título fica embaixo)
  seta: { position: 'absolute', top: '38%', marginTop: -20, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8,9,13,0.78)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
});
