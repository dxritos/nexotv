// Menu do episódio: segurar a linha (celular) ou botão direito (notebook).
// Opções mudam conforme o estado: começado, assistido, baixado.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { Posicao } from '@/lib/armazem';
import { remover as removerDownload, tamanho, useDownload, useDownloads } from '@/lib/downloads';
import { imgLeve } from '@/lib/formato';
import type { Episodio } from '@/lib/xtream';
import { COR, FONTE } from '@/lib/tema';

export type AlvoMenu = { ep: Episodio; temp: string; idx: number; y: number };
type Acoes = {
  continuar: () => void;
  doInicio: () => void;
  marcar: (on: boolean) => void;
  marcarAte: () => void;
  baixar: () => void;
};

const mmss = (s: number) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };

export default function MenuEpisodio({ alvo, visto, pos, anterioresAbertos, onFechar, acoes }: {
  alvo: AlvoMenu | null; visto: boolean; pos?: Posicao; anterioresAbertos: number; onFechar: () => void; acoes: Acoes;
}) {
  const { height: alt } = useWindowDimensions();
  const { d } = useDownload(alvo?.ep.url || '');
  const { suportado } = useDownloads();
  if (!alvo) return null;
  const { ep, temp } = alvo;
  const comecado = !visto && !!pos && pos.pos > 0;
  const itens: { ic: any; txt: string; f: () => void; perigo?: boolean; sep?: boolean }[] = [];
  if (comecado) itens.push({ ic: 'play', txt: `Continuar de ${mmss(pos!.pos)}`, f: acoes.continuar });
  if (comecado || visto) itens.push({ ic: 'refresh', txt: visto ? 'Assistir de novo' : 'Assistir do início', f: acoes.doInicio });
  if (!comecado && !visto) itens.push({ ic: 'play', txt: 'Assistir', f: acoes.continuar });
  if (visto) itens.push({ ic: 'ellipse-outline', txt: 'Marcar como não assistido', f: () => acoes.marcar(false) });
  else {
    itens.push({ ic: 'checkmark', txt: 'Marcar como assistido', f: () => acoes.marcar(true) });
    if (anterioresAbertos > 0) itens.push({ ic: 'checkmark-done', txt: `Marcar 1 a ${ep.num} como assistidos`, f: acoes.marcarAte });
  }
  if (suportado) {
    if (!d || d.estado === 'erro') itens.push({ ic: 'arrow-down', txt: d ? 'Baixar de novo' : 'Baixar episódio', f: acoes.baixar, sep: true });
    else if (d.estado === 'pronto') itens.push({ ic: 'close', txt: 'Apagar download', f: () => removerDownload(d.id), perigo: true, sep: true });
    else itens.push({ ic: 'close', txt: 'Cancelar download', f: () => removerDownload(d.id), perigo: true, sep: true });
  }
  const sub = visto ? `Assistido${d?.estado === 'pronto' ? ` · baixado${d.total ? ` (${tamanho(d.total)})` : ''}` : ''}`
    : comecado ? `Parou em ${mmss(pos!.pos)}${pos!.dur ? ` de ${Math.round(pos!.dur / 60)} min` : ''}`
    : ep.dur ? `${Math.round(ep.dur / 60)} min` : '';
  const H = 62 + itens.length * 40 + 10;
  const top = Math.max(10, Math.min(alvo.y - 70, alt - H - 10));
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onFechar} supportedOrientations={['landscape']}>
      <Pressable style={s.veu} onPress={onFechar}>
        <View style={[s.menu, { top }]} onStartShouldSetResponder={() => true}>
          <View style={s.cab}>
            <View style={s.th}>{ep.img ? <Image source={imgLeve(ep.img, 'cena')} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}</View>
            <View style={{ flex: 1 }}>
              <Text style={s.cabTit} numberOfLines={1}>T{temp} · E{ep.num} · {ep.nome}</Text>
              {sub ? <Text style={s.cabSub} numberOfLines={1}>{sub}</Text> : null}
            </View>
          </View>
          {itens.map((x) => (
            <View key={x.txt}>
              {x.sep ? <View style={s.sep} /> : null}
              <Pressable onPress={() => { onFechar(); x.f(); }} style={({ pressed, hovered }: any) => [s.op, (pressed || hovered) && { backgroundColor: 'rgba(255,255,255,0.07)' }]}>
                <Ionicons name={x.ic} size={16} color={x.perigo ? '#FF8B8F' : COR.texto2} style={{ width: 20, textAlign: 'center' }} />
                <Text style={[s.opTxt, x.perigo && { color: '#FF8B8F' }]}>{x.txt}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  veu: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  menu: { position: 'absolute', right: 40, width: 270, backgroundColor: '#1B1E2B', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', padding: 6,
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
  cab: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)', marginBottom: 4 },
  th: { width: 52, height: 30, borderRadius: 7, overflow: 'hidden', backgroundColor: COR.superficie2 },
  cabTit: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: COR.texto },
  cabSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 1 },
  op: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 8, borderRadius: 10 },
  opTxt: { fontFamily: FONTE.texto, fontSize: 13, color: COR.texto },
  sep: { height: 1, backgroundColor: 'rgba(255,255,255,0.08)', marginHorizontal: 6, marginVertical: 4 },
});
