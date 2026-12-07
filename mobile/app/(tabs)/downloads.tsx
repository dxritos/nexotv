// Downloads no estilo Netflix (deitado): à esquerda os títulos baixados (séries agrupadas),
// à direita a fila de downloads ou os episódios da série escolhida; embaixo, o espaço do celular.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconeBaixar, Simbolo, textoEstado } from '@/components/BotaoBaixar';
import Anel from '@/components/Anel';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useApp } from '@/lib/contexto';
import { baixar, definirSoWifi, espaco, removerVarios, tamanho, useDownloads, type Download } from '@/lib/downloads';
import { tocar } from '@/lib/fila';
import { COR, FONTE, RAIO } from '@/lib/tema';
import { ehPC } from '@/lib/pc';

type Grupo = { chave: string; titulo: string; img: string; serieId?: string; itens: Download[] };

const confirmar = (titulo: string, msg: string, ok: () => void) => {
  if (Platform.OS === 'web') return ok();
  Alert.alert(titulo, msg, [{ text: 'Cancelar', style: 'cancel' }, { text: 'Apagar', style: 'destructive', onPress: ok }]);
};
const ordemEp = (a: Download, b: Download) => Number(a.temporada) - Number(b.temporada) || Number(a.episodio) - Number(b.episodio);

export default function Downloads() {
  const { itens, soWifi, semWifi, fila, usado } = useDownloads();
  const [disco, setDisco] = useState({ livre: 0, total: 0 });
  const { lista } = useApp();
  // veio de outro celular: oferece baixar de novo o que estava baixado lá
  const [doAntigo, setDoAntigo] = useState<any[]>([]);
  useEffect(() => { AsyncStorage.getItem('downloads_para_baixar').then((v) => { try { setDoAntigo(JSON.parse(v || '[]')); } catch { setDoAntigo([]); } }); }, []);
  const baixarDoAntigo = async () => { if (lista) baixar(doAntigo, lista.id); await AsyncStorage.removeItem('downloads_para_baixar'); setDoAntigo([]); };
  const dispensar = async () => { await AsyncStorage.removeItem('downloads_para_baixar'); setDoAntigo([]); };
  const [sel, setSel] = useState<string>('');
  useEffect(() => { espaco().then(setDisco); }, [itens.length]);

  const grupos = useMemo<Grupo[]>(() => {
    const m = new Map<string, Grupo>();
    for (const d of [...itens].sort((a, b) => b.criado - a.criado)) {
      const chave = d.serieId ? `s${d.serieId}` : d.id;
      if (!m.has(chave)) m.set(chave, { chave, titulo: d.titulo, img: d.item.img || d.img || '', serieId: d.serieId, itens: [] });
      m.get(chave)!.itens.push(d);
    }
    return [...m.values()];
  }, [itens]);
  const grupoSel = grupos.find((g) => g.chave === sel && g.serieId);
  const ativo = itens.find((d) => d.estado === 'baixando');
  const pendentes = [...(ativo ? [ativo] : []), ...fila, ...itens.filter((d) => d.estado === 'pausado' || d.estado === 'erro')];

  function assistir(d: Download) {
    if (d.tipo === 'episode') {
      const eps = itens.filter((x) => x.estado === 'pronto' && x.serieId === d.serieId).sort(ordemEp);
      tocar(eps, Math.max(0, eps.findIndex((x) => x.id === d.id)));
    } else tocar([d], 0);
    router.push('/player');
  }

  return (
    <SafeAreaView edges={['top', 'right']} style={{ flex: 1, backgroundColor: COR.fundo }}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {/* ---------- títulos ---------- */}
        <View style={{ flex: 1.05, paddingLeft: 20, paddingTop: 14 }}>
          <View style={s.topo}>
            <Text style={s.titulo}>Downloads</Text>
            {/* no computador não tem plano de dados: sem a opção "Só no Wi-Fi" */}
            {ehPC ? null : (
              <Pressable onPress={() => definirSoWifi(!soWifi)} style={s.pilula}>
              <Ionicons name="wifi" size={14} color={soWifi ? COR.roxoClaro : COR.mudo} />
              <Text style={s.pilulaTxt}>Só no Wi-Fi</Text>
              <View style={[s.chave, soWifi && { backgroundColor: COR.roxo }]}><View style={[s.bola, soWifi && { alignSelf: 'flex-end' }]} /></View>
            </Pressable>
            )}
          </View>

          {doAntigo.length ? (
            <View style={s.antigo}>
              <Ionicons name="phone-portrait-outline" size={18} color={COR.roxoClaro} />
              <Text style={s.antigoTxt} numberOfLines={2}>{doAntigo.length} {doAntigo.length === 1 ? 'título estava baixado' : 'títulos estavam baixados'} no seu celular antigo.</Text>
              <Pressable onPress={baixarDoAntigo} style={s.antigoBtn}><Text style={s.antigoBtnTxt}>Baixar de novo</Text></Pressable>
              <Pressable onPress={dispensar} hitSlop={8}><Ionicons name="close" size={16} color={COR.mudo} /></Pressable>
            </View>
          ) : null}
          {!itens.length ? (
            <View style={s.vazio}>
              <View style={s.vazioIcone}><Ionicons name="arrow-down" size={30} color={COR.roxoClaro} /></View>
              <Text style={s.vazioTit}>Assista sem internet</Text>
              <Text style={s.vazioTxt}>Baixe filmes e episódios para ver no avião, na estrada ou onde o sinal não chega.</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <Pressable onPress={() => router.navigate('/(tabs)/filmes')} style={s.btnClaro}><Text style={s.btnClaroTxt}>Ver filmes</Text></Pressable>
                <Pressable onPress={() => router.navigate('/(tabs)/series')} style={s.btnEscuro}><Text style={s.btnEscuroTxt}>Ver séries</Text></Pressable>
              </View>
            </View>
          ) : (
            <ScrollView contentContainerStyle={{ paddingBottom: 16, paddingRight: 8 }}>
              {grupos.map((g) => <LinhaGrupo key={g.chave} g={g} on={g.chave === sel} semWifi={semWifi} posFila={fila} onPress={() => (g.serieId ? setSel(sel === g.chave ? '' : g.chave) : g.itens[0].estado === 'pronto' ? assistir(g.itens[0]) : setSel(''))} onAssistir={assistir} />)}
            </ScrollView>
          )}
          <Armazenamento usado={usado} {...disco} />
        </View>

        {/* ---------- fila / episódios ---------- */}
        <View style={s.painel}>
          {grupoSel ? (
            <>
              <View style={s.painelTopo}>
                <Pressable onPress={() => setSel('')} hitSlop={10} style={s.voltar}><Ionicons name="chevron-back" size={18} color="#FFF" /></Pressable>
                <View style={{ flex: 1 }}>
                  <Text style={s.painelTit} numberOfLines={1}>{grupoSel.titulo}</Text>
                  <Text style={s.painelSub}>{grupoSel.itens.length} {grupoSel.itens.length === 1 ? 'episódio' : 'episódios'}  ·  {tamanho(grupoSel.itens.reduce((a, d) => a + (d.bytes || 0), 0))}</Text>
                </View>
                <Pressable onPress={() => confirmar(`Apagar ${grupoSel.titulo}?`, 'Todos os episódios baixados desta série saem do celular.', () => { removerVarios(grupoSel.itens.map((d) => d.id)); setSel(''); })} hitSlop={10}>
                  <Ionicons name="trash-outline" size={18} color={COR.mudo} />
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
                {[...grupoSel.itens].sort(ordemEp).map((d) => <LinhaEp key={d.id} d={d} onAssistir={() => assistir(d)} />)}
                <Pressable onPress={() => router.push({ pathname: '/serie/[id]', params: { id: grupoSel.serieId!, nome: grupoSel.titulo, img: grupoSel.img } })} style={s.mais}>
                  <Ionicons name="add" size={18} color={COR.roxoClaro} /><Text style={s.maisTxt}>Baixar mais episódios</Text>
                </Pressable>
              </ScrollView>
            </>
          ) : (
            <>
              <View style={s.painelTopo}>
                <View style={{ flex: 1 }}>
                  <Text style={s.painelTit}>Fila de downloads</Text>
                  <Text style={s.painelSub}>{pendentes.length ? (semWifi && !ativo ? 'Esperando Wi-Fi para continuar' : 'Um por vez · o próximo começa sozinho') : itens.length ? 'Tudo baixado' : 'Vazia'}</Text>
                </View>
              </View>
              {pendentes.length ? (
                <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
                  {pendentes.map((d, i) => <LinhaEp key={d.id} d={d} ordem={d.estado === 'fila' ? fila.indexOf(d) + 1 + (ativo ? 1 : 0) : undefined} titulo onAssistir={() => assistir(d)} primeira={i === 0} />)}
                  <Text style={s.dica}>{ehPC ? 'Continua com o app minimizado. Se fechar, retoma de onde parou quando abrir de novo. Se a lista tiver limite de conexões, evite assistir em outro aparelho enquanto baixa.' : 'Continua com o app minimizado ou fechado; o progresso aparece na notificação. Se a lista tiver limite de conexões, evite assistir em outro aparelho enquanto baixa.'}</Text>
                </ScrollView>
              ) : (
                <View style={s.painelVazio}>
                  <Ionicons name="checkmark-done-circle-outline" size={34} color={COR.apagado} />
                  <Text style={s.painelVazioTxt}>Nada na fila. Os downloads aparecem aqui enquanto baixam.</Text>
                </View>
              )}
            </>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

function LinhaGrupo({ g, on, semWifi, posFila, onPress, onAssistir }: { g: Grupo; on: boolean; semWifi: boolean; posFila: Download[]; onPress: () => void; onAssistir: (d: Download) => void }) {
  const serie = !!g.serieId;
  const d0 = g.itens[0];
  const bytes = g.itens.reduce((a, d) => a + (d.bytes || 0), 0);
  const prontos = g.itens.filter((d) => d.estado === 'pronto').length;
  const baixando = g.itens.find((d) => d.estado === 'baixando');
  const meta = serie
    ? `${g.itens.length} ${g.itens.length === 1 ? 'episódio' : 'episódios'}${prontos < g.itens.length ? ` · ${prontos} prontos` : ''}  ·  ${tamanho(bytes)}`
    : d0.estado === 'pronto' ? `Filme  ·  ${tamanho(bytes)}` : textoEstado(d0, posFila.indexOf(d0) + 1, semWifi);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.grupo, on && s.grupoOn, pressed && { opacity: 0.85 }]}>
      <View style={s.capa}>
        {g.img ? <Image source={g.img} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name={serie ? 'albums-outline' : 'film-outline'} size={18} color={COR.apagado} />}
        {!serie && d0.estado === 'pronto' ? <View style={s.capaPlay}><Ionicons name="play" size={13} color="#FFF" /></View> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.grupoTit} numberOfLines={1}>{g.titulo}</Text>
        <Text style={[s.grupoMeta, !serie && d0.estado !== 'pronto' && { color: COR.roxoClaro }]} numberOfLines={1}>{meta}</Text>
      </View>
      {serie ? (
        baixando ? <Anel p={baixando.total ? baixando.bytes / baixando.total : 0} tam={22} cor={COR.roxoClaro} /> : <Ionicons name={on ? 'chevron-forward-circle' : 'chevron-forward'} size={20} color={on ? COR.roxoClaro : COR.mudo} />
      ) : (
        <IconeBaixar faixa={d0} lista={d0.lista} onAssistir={() => onAssistir(d0)} />
      )}
    </Pressable>
  );
}

function LinhaEp({ d, onAssistir, ordem, titulo, primeira }: { d: Download; onAssistir: () => void; ordem?: number; titulo?: boolean; primeira?: boolean }) {
  const img = d.img || d.item.img;
  const nomeEp = d.tipo === 'episode' ? (d.sub || '').split(' · ').slice(2).join(' · ') : '';
  const linha1 = titulo ? d.titulo : d.tipo === 'episode' ? `${d.episodio}. ${nomeEp || 'Episódio'}` : d.titulo;
  const linha2 = titulo && d.tipo === 'episode' ? `T${d.temporada} · E${d.episodio}${nomeEp ? ` · ${nomeEp}` : ''}` : '';
  const info = d.estado === 'pronto' ? tamanho(d.bytes) : d.estado === 'erro' ? d.erro || 'Falhou' : d.estado === 'baixando' ? (d.total ? `${tamanho(d.bytes)} de ${tamanho(d.total)}` : 'Começando…') : d.estado === 'pausado' ? 'Pausado' : 'Na fila';
  return (
    <Pressable onPress={d.estado === 'pronto' ? onAssistir : undefined} style={({ pressed }) => [s.ep, primeira && { marginTop: 0 }, pressed && d.estado === 'pronto' && { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
      {ordem ? <Text style={s.ordem}>{ordem}</Text> : null}
      <View style={s.thumb}>
        {img ? <Image source={img} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name={d.tipo === 'episode' ? 'albums-outline' : 'film-outline'} size={16} color={COR.apagado} />}
        {d.estado === 'pronto' ? <View style={s.capaPlay}><Ionicons name="play" size={12} color="#FFF" /></View> : null}
        {d.estado === 'baixando' && d.total ? <View style={s.trilho}><View style={[s.barra, { width: `${(d.bytes / d.total) * 100}%` }]} /></View> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.epTit} numberOfLines={1}>{linha1}</Text>
        {linha2 ? <Text style={s.epSub} numberOfLines={1}>{linha2}</Text> : null}
        <Text style={[s.epInfo, d.estado === 'baixando' && { color: COR.roxoClaro }, d.estado === 'erro' && { color: '#FF8A8A' }]} numberOfLines={1}>{info}</Text>
      </View>
      <IconeBaixar faixa={d} lista={d.lista} onAssistir={onAssistir} />
    </Pressable>
  );
}

function Armazenamento({ usado, livre, total }: { usado: number; livre: number; total: number }) {
  if (!total) return <View style={{ height: 14 }} />;
  const outros = Math.max(0, total - livre - usado);
  const f = (b: number) => `${(b / total) * 100}%` as const;
  return (
    <View style={s.disco}>
      <View style={s.discoBarra}>
        <View style={{ width: f(outros), backgroundColor: '#5A5F6E' }} />
        <View style={{ width: f(Math.max(usado, total * 0.004)), backgroundColor: COR.roxo }} />
      </View>
      <View style={s.discoLegenda}>
        <Leg cor="#5A5F6E" txt={`Usado · ${tamanho(outros)}`} />
        <Leg cor={COR.roxo} txt={`NexoTV · ${tamanho(usado)}`} />
        <Leg cor="#2A2D38" txt={`Livre · ${tamanho(livre)}`} />
      </View>
    </View>
  );
}
const Leg = ({ cor, txt }: { cor: string; txt: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cor }} /><Text style={s.legTxt}>{txt}</Text></View>
);

const s = StyleSheet.create({
  antigo: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, paddingLeft: 12, borderRadius: 14, backgroundColor: 'rgba(124,92,255,0.12)', borderWidth: 1, borderColor: 'rgba(155,133,255,0.3)', marginBottom: 8, marginRight: 8 },
  antigoTxt: { flex: 1, fontFamily: FONTE.textoForte, fontSize: 12, color: COR.texto },
  antigoBtn: { height: 30, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: COR.roxo },
  antigoBtnTxt: { fontFamily: FONTE.titulo, fontSize: 11.5, color: '#FFF' },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, paddingRight: 8 },
  titulo: { fontFamily: FONTE.titulo, fontSize: 20, color: COR.texto },
  pilula: { height: 32, borderRadius: RAIO.pilula, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda },
  pilulaTxt: { fontFamily: FONTE.textoForte, fontSize: 11.5, color: COR.texto },
  chave: { width: 30, height: 17, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.15)', padding: 2, justifyContent: 'center' },
  bola: { width: 13, height: 13, borderRadius: 7, backgroundColor: '#FFF' },
  grupo: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 7, paddingRight: 4, borderRadius: 14, marginBottom: 4 },
  grupoOn: { backgroundColor: 'rgba(124,92,255,0.14)' },
  capa: { width: 44, height: 64, borderRadius: 8, overflow: 'hidden', backgroundColor: COR.superficie2, alignItems: 'center', justifyContent: 'center' },
  capaPlay: { width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  grupoTit: { fontFamily: FONTE.titulo, fontSize: 13.5, color: COR.texto },
  grupoMeta: { fontFamily: FONTE.texto, fontSize: 11, color: COR.mudo, marginTop: 2 },
  painel: { flex: 1, margin: 12, marginLeft: 4, borderRadius: RAIO.lg, backgroundColor: COR.superficie, borderWidth: 1, borderColor: COR.borda, paddingHorizontal: 12, paddingTop: 12, overflow: 'hidden' },
  painelTopo: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 10, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: COR.borda },
  voltar: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  painelTit: { fontFamily: FONTE.titulo, fontSize: 15, color: COR.texto },
  painelSub: { fontFamily: FONTE.texto, fontSize: 11, color: COR.mudo },
  painelVazio: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingBottom: 30 },
  painelVazioTxt: { fontFamily: FONTE.texto, fontSize: 11.5, color: COR.mudo, textAlign: 'center', maxWidth: 240 },
  ep: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 12, marginTop: 2 },
  ordem: { width: 16, fontFamily: FONTE.titulo, fontSize: 12, color: COR.apagado, textAlign: 'center' },
  thumb: { width: 92, height: 52, borderRadius: 9, overflow: 'hidden', backgroundColor: COR.superficie2, alignItems: 'center', justifyContent: 'center' },
  trilho: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  barra: { height: 3, backgroundColor: COR.roxoClaro },
  epTit: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: COR.texto },
  epSub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.texto2 },
  epInfo: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo, marginTop: 1 },
  mais: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, marginLeft: 4, paddingVertical: 6 },
  maisTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: COR.roxoClaro },
  dica: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.apagado, marginTop: 10, marginHorizontal: 4, lineHeight: 15 },
  vazio: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingRight: 8, paddingBottom: 20 },
  vazioIcone: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(124,92,255,0.14)', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  vazioTit: { fontFamily: FONTE.titulo, fontSize: 16, color: COR.texto },
  vazioTxt: { fontFamily: FONTE.texto, fontSize: 12, color: COR.mudo, textAlign: 'center', maxWidth: 320, lineHeight: 18 },
  btnClaro: { height: 38, borderRadius: 11, paddingHorizontal: 16, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  btnClaroTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: '#0B0B0C' },
  btnEscuro: { height: 38, borderRadius: 11, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  btnEscuroTxt: { fontFamily: FONTE.titulo, fontSize: 12.5, color: '#FFF' },
  disco: { paddingRight: 8, paddingBottom: 10, paddingTop: 6 },
  discoBarra: { height: 6, borderRadius: 3, backgroundColor: '#2A2D38', flexDirection: 'row', overflow: 'hidden' },
  discoLegenda: { flexDirection: 'row', gap: 14, marginTop: 6 },
  legTxt: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
});
