// Quando uma atualização (EAS Update) termina de baixar em segundo plano, oferece reiniciar na hora.
import { antesDeReiniciar } from '@/lib/rastro';
import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { pc } from '@/lib/pc';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { COR, FONTE, RAIO } from '@/lib/tema';

function Aviso() {
  const { isUpdatePending } = Updates.useUpdates();
  const [fechado, setFechado] = useState(false);
  if (!isUpdatePending || fechado) return null;
  return (
    <View style={s.caixa} pointerEvents="box-none">
      <View style={s.aviso}>
        <Ionicons name="sparkles" size={16} color={COR.roxoClaro} />
        <Text style={s.txt}>Nova versão do app pronta</Text>
        <Pressable onPress={() => antesDeReiniciar().then(() => Updates.reloadAsync()).catch(() => {})} style={s.btn}><Text style={s.btnTxt}>Reiniciar</Text></Pressable>
        <Pressable onPress={() => setFechado(true)} hitSlop={10}><Ionicons name="close" size={16} color={COR.mudo} /></Pressable>
      </View>
    </View>
  );
}

// PC: telas novas baixadas do site em segundo plano (desktop/atualizar.js)
function AvisoPC() {
  const [pronta, setPronta] = useState(false);
  const [fechado, setFechado] = useState(false);
  const rota = usePathname();
  useEffect(() => {
    pc?.atualizacaoPendente?.().then((v) => v && setPronta(true)).catch(() => {});
    return pc?.aoAtualizacaoPronta?.(() => setPronta(true));
  }, []);
  if (!pronta || fechado || rota.startsWith('/player')) return null; // não atrapalha quem está assistindo
  return (
    <View style={s.caixa} pointerEvents="box-none">
      <View style={s.aviso}>
        <Ionicons name="sparkles" size={16} color={COR.roxoClaro} />
        <Text style={s.txt}>Nova versão do app pronta</Text>
        <Pressable onPress={() => pc?.aplicarAtualizacao?.()} style={s.btn}><Text style={s.btnTxt}>Atualizar agora</Text></Pressable>
        <Pressable onPress={() => setFechado(true)} hitSlop={10}><Ionicons name="close" size={16} color={COR.mudo} /></Pressable>
      </View>
    </View>
  );
}

export default function AvisoAtualizacao() {
  if (pc?.aoAtualizacaoPronta) return <AvisoPC />;
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return null;
  return <Aviso />;
}

const s = StyleSheet.create({
  caixa: { position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center' },
  aviso: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 12, height: 44, borderRadius: RAIO.pilula, backgroundColor: '#161925', borderWidth: 1, borderColor: 'rgba(155,133,255,0.35)' },
  txt: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: '#FFF' },
  btn: { height: 30, paddingHorizontal: 14, borderRadius: RAIO.pilula, backgroundColor: COR.roxo, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { fontFamily: FONTE.titulo, fontSize: 12, color: '#FFF' },
});
