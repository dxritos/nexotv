// Ajustes (deitado, duas colunas): listas e preferências | aparelho e sobre.
import { antesDeReiniciar } from '@/lib/rastro';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { gravarPrefs, lerPrefs, limparCatalogo, type Prefs } from '@/lib/armazem';
import { esquecerCompletos } from '@/lib/xtream';
import { garantirPermissao } from '@/lib/lembretes';
import { estadoBackup, fazerBackup } from '@/lib/nuvem';
import { bloqueadoPeloPainel, bloquear, criarPin, pedirPin, removerPin, temPin } from '@/lib/pin';
import { router } from 'expo-router';
import { useApp } from '@/lib/contexto';
import { SITE } from '@/lib/site';
import { aoMudarVinculos, desvincular, sincronizar, vincular, vinculados, type Vinculado } from '@/lib/vinculo';
import { definirSempreMpv, ehPC, MODOS_VIDEO, pc, sempreMpv } from '@/lib/pc';
import { COR, FONTE, RAIO } from '@/lib/tema';

export default function Ajustes() {
  const { listas, lista, escolher, atualizar, disp } = useApp();
  const [prefs, setPrefs] = useState<Prefs>({ autoProximo: true, ocultarAdulto: true, audio: 'pt', legenda: 'off', velocidade: 1, avisarEpisodios: true });
  const [msg, setMsg] = useState('');
  useEffect(() => { lerPrefs().then(setPrefs); }, []);
  const aviso = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2500); };
  const [mpvSempre, setMpvSempre] = useState(sempreMpv());
  // aparelhos vinculados (celular ↔ computador): o histórico de um aparece no outro
  const [vincs, setVincs] = useState<Vinculado[]>(vinculados());
  const [formV, setFormV] = useState(false);
  const [vMac, setVMac] = useState(''); const [vKey, setVKey] = useState('');
  const [vOcupado, setVOcupado] = useState(false); const [vErro, setVErro] = useState('');
  useEffect(() => { const t = aoMudarVinculos(setVincs); sincronizar(true).catch(() => {}); return t; }, []);
  const fazerVinculo = async () => {
    setVOcupado(true); setVErro('');
    try { await vincular(vMac, vKey); setFormV(false); setVMac(''); setVKey(''); aviso('Aparelho vinculado. O histórico dos dois vai ficar junto.'); }
    catch (e: any) { setVErro(e?.message || 'Não deu para vincular agora.'); }
    setVOcupado(false);
  };
  const tirarVinculo = async (m: string) => { try { await desvincular(m); aviso('Vínculo desfeito.'); } catch { aviso('Sem conexão com o site.'); } };
  const [modoVid, setModoVid] = useState('');
  const [versaoPC, setVersaoPC] = useState('');
  useEffect(() => {
    if (!pc) return;
    Promise.all([pc.versao().catch(() => ''), fetch('/manifest.json').then((x) => x.json()).catch(() => null)]).then(([v, m]) => {
      const d = m?.gerado ? new Date(m.gerado).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      setVersaoPC(`PC ${v}${d ? ` · telas de ${d}` : ''}`);
    });
  }, []);
  useEffect(() => { pc?.modoVideo?.().then(setModoVid).catch(() => {}); }, []);
  const mudar = async (k: 'autoProximo' | 'ocultarAdulto' | 'avisarEpisodios') => {
    // mostrar conteúdo adulto pede o PIN (se tiver)
    if (k === 'ocultarAdulto' && prefs.ocultarAdulto && !(await pedirPin('PIN para mostrar conteúdo adulto'))) return; const n = { ...prefs, [k]: !prefs[k] }; setPrefs(n); gravarPrefs(n); aviso('Preferência salva.'); };
  const definir = <K extends keyof Prefs>(k: K, v: Prefs[K]) => { const n = { ...prefs, [k]: v }; setPrefs(n); gravarPrefs(n); aviso('Preferência salva.'); };
  const limparCache = async () => { esquecerCompletos(); await limparCatalogo(); aviso('O catálogo será baixado de novo.'); };
  const [buscando, setBuscando] = useState(false);
  const [comPin, setComPin] = useState(false);
  const [travado, setTravado] = useState(false); // bloqueio de conteúdo adulto pelo painel
  useEffect(() => { temPin().then(setComPin); bloqueadoPeloPainel().then(setTravado); }, []);
  const [estado, setEstado] = useState<'ok' | 'pendente' | 'nunca' | ''>('');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { estadoBackup().then(setEstado).catch(() => setEstado('')); }, []);
  const backupAgora = async () => {
    setSalvando(true);
    const r = await fazerBackup(true);
    setSalvando(false);
    if (r.ok) { setEstado('ok'); aviso('Backup salvo no site.'); } else aviso(r.msg || 'Não deu para salvar agora.');
  };
  // PC: as telas vêm do site (desktop/atualizar.js); o motor 1.3+ procura na hora, os anteriores comparam com o site
  const procurarPC = async () => {
    setBuscando(true);
    try {
      if (await pc?.atualizacaoPendente?.()) { aviso('Atualização pronta. Abrindo a versão nova…'); await pc?.aplicarAtualizacao?.(); return; }
      if (pc?.procurarAtualizacao) {
        aviso('Procurando…');
        if ((await pc.procurarAtualizacao()) === 'pronta') { aviso('Atualização baixada. Abrindo a versão nova…'); await pc.aplicarAtualizacao?.(); }
        else aviso('O app já está na versão mais nova.');
      } else {
        const [local, site] = await Promise.all([
          fetch('/manifest.json').then((x) => x.json()).catch(() => ({})),
          fetch(`${SITE}/pc/app/manifest.json`, { cache: 'no-store' }).then((x) => x.json()),
        ]);
        if (!site?.gerado || site.gerado <= (local?.gerado || 0)) aviso('O app já está na versão mais nova.');
        else aviso('Tem versão nova. Feche e abra o app: ela baixa sozinha e avisa quando estiver pronta.');
      }
    } catch { aviso('Sem conexão para procurar atualização.'); }
    finally { setBuscando(false); }
  };
  const procurarAtualizacao = async () => {
    if (pc) return procurarPC();
    if (Platform.OS === 'web' || !Updates.isEnabled) return aviso('Atualizações só funcionam no app instalado.');
    setBuscando(true);
    try {
      const r = await Updates.checkForUpdateAsync();
      if (!r.isAvailable) aviso('O app já está na versão mais nova.');
      else { aviso('Baixando atualização…'); await Updates.fetchUpdateAsync(); await antesDeReiniciar(); await Updates.reloadAsync(); }
    } catch { aviso('Sem conexão para procurar atualização.'); }
    setBuscando(false);
  };
  const quando = Updates.createdAt && !Updates.isEmbeddedLaunch ? ` · atualizado ${Updates.createdAt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : '';
  const copiar = async (t: string, o: string) => { await Clipboard.setStringAsync(t); aviso(`${o} copiado.`); };

  return (
    <SafeAreaView edges={['top', 'right']} style={{ flex: 1, backgroundColor: COR.fundo }}>
      {/* no PC só aqui dá para selecionar texto (ID e senha do aparelho) */}
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 14 }} {...({ dataSet: { selecionavel: '1' } } as any)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={s.titulo}>Ajustes</Text>
          {msg ? <Text style={s.msg}>{msg}</Text> : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 6 }}>
          <View style={{ flex: 1.1 }}>
            <Text style={s.secao}>MINHAS LISTAS</Text>
            <View style={s.grupo}>
              {listas.map((l, i) => (
                <Pressable key={l.id} onPress={() => { escolher(l.id); aviso(`Lista "${l.name}" aberta.`); }} style={[s.linha, i > 0 && s.div]}>
                  <View style={{ flex: 1 }}><Text style={s.nome} numberOfLines={1}>{l.name}</Text><Text style={s.sub}>{l.type === 'xtream' ? 'Xtream' : 'M3U'}</Text></View>
                  {lista?.id === l.id ? <View style={s.check}><Ionicons name="checkmark" size={13} color="#FFF" /></View> : null}
                </Pressable>
              ))}
              <Pressable onPress={async () => { await atualizar(); aviso('Listas atualizadas.'); }} style={[s.linha, listas.length > 0 && s.div]}>
                <Ionicons name="refresh" size={16} color={COR.texto2} /><Text style={[s.nome, { flex: 1 }]}>Atualizar listas do site</Text>
              </Pressable>
            </View>
            <Text style={s.secao}>PREFERÊNCIAS</Text>
            <View style={s.grupo}>
              <Chave txt="Tocar o próximo episódio sozinho" on={prefs.autoProximo} onPress={() => mudar('autoProximo')} />
              {ehPC ? <Chave txt="Abrir vídeos sempre no player completo" on={mpvSempre} onPress={() => { definirSempreMpv(!mpvSempre); setMpvSempre(!mpvSempre); }} div /> : null}
              {pc?.modoVideo ? (
                <View style={[s.linha, s.div, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
                  <View><Text style={s.nome}>Modo de vídeo</Text><Text style={s.sub}>Se o vídeo travar, teste outro modo. O app reinicia ao trocar.</Text></View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {MODOS_VIDEO.map((m) => (
                      <Pressable key={m.id} onPress={() => m.id !== modoVid && pc?.definirModoVideo?.(m.id)} style={[s.modo, m.id === modoVid && s.modoOn]} testID={'modo-' + m.id}>
                        <Text style={[s.modoTxt, m.id === modoVid && { color: '#FFF' }]}>{m.nome}</Text>
                        <Text style={[s.modoSub, m.id === modoVid && { color: '#E6E0FF' }]}>{m.sub}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
              {travado ? null : <Chave txt="Ocultar categorias adultas" on={prefs.ocultarAdulto} onPress={() => mudar('ocultarAdulto')} div />}
              {travado ? null : <View style={[s.linha, s.div]}>
                <Ionicons name={comPin ? 'lock-closed' : 'lock-open-outline'} size={16} color={comPin ? COR.roxoClaro : COR.texto2} />
                <View style={{ flex: 1 }}><Text style={s.nome}>PIN do conteúdo adulto</Text><Text style={s.sub}>{comPin ? 'Categorias adultas abrem só com o PIN' : 'Sem PIN: quem pegar o celular vê tudo'}</Text></View>
                {comPin ? (
                  <>
                    <Pressable onPress={async () => { if (await pedirPin('PIN atual')) { if (await criarPin()) aviso('PIN trocado.'); } }} style={s.opc}><Text style={s.opcTxt}>Trocar</Text></Pressable>
                    <Pressable onPress={async () => { if (await pedirPin('PIN para remover')) { await removerPin(); setComPin(false); aviso('PIN removido.'); } }} style={s.opc}><Text style={s.opcTxt}>Remover</Text></Pressable>
                  </>
                ) : (
                  <Pressable onPress={async () => { if (await criarPin()) { setComPin(true); bloquear(); aviso('PIN criado.'); } }} style={[s.opc, s.opcOn]}><Text style={[s.opcTxt, { color: '#FFF' }]}>Criar PIN</Text></Pressable>
                )}
              </View>}
              <Chave txt="Avisar episódio novo das séries favoritas" on={prefs.avisarEpisodios} onPress={() => { if (!prefs.avisarEpisodios) garantirPermissao(); mudar('avisarEpisodios'); }} div />
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.secao}>ESTE APARELHO</Text>
            <View style={[s.grupo, { padding: 14 }]}>
              <Pressable onPress={() => disp && copiar(disp.mac, 'ID')} style={s.valorLinha}>
                <View style={{ flex: 1 }}><Text style={s.sub}>ID do aparelho</Text><Text style={s.valor}>{disp?.mac}</Text></View><Ionicons name="copy-outline" size={15} color={COR.mudo} />
              </Pressable>
              <Pressable onPress={() => disp && copiar(disp.key, 'Senha')} style={[s.valorLinha, { marginTop: 10 }]}>
                <View style={{ flex: 1 }}><Text style={s.sub}>Senha do aparelho</Text><Text style={s.valor}>{disp ? `${disp.key.slice(0, 3)} ${disp.key.slice(3)}` : ''}</Text></View><Ionicons name="copy-outline" size={15} color={COR.mudo} />
              </Pressable>
              <Pressable onPress={() => Linking.openURL(SITE)} style={[s.valorLinha, { marginTop: 12 }]}>
                <Ionicons name="open-outline" size={16} color={COR.texto2} /><Text style={[s.nome, { flex: 1, marginLeft: 8 }]}>Gerenciar listas no site</Text>
              </Pressable>
            </View>
            <Text style={s.secao}>BACKUP NO SITE</Text>
            <View style={s.grupo}>
              <Pressable onPress={backupAgora} disabled={salvando} style={s.linha}>
                <Ionicons name="cloud-upload-outline" size={16} color={COR.texto2} />
                <View style={{ flex: 1 }}><Text style={s.nome}>{salvando ? 'Salvando…' : 'Fazer backup agora'}</Text><Text style={s.sub}>Histórico, favoritos e preferências</Text></View>
                {salvando ? null : estado === 'ok' ? <Ionicons name="checkmark-circle" size={22} color={COR.verde} accessibilityLabel="Backup em dia" />
                  : estado === 'pendente' ? <Ionicons name="sync-circle" size={22} color={COR.amarelo} accessibilityLabel="Backup desatualizado" />
                  : estado === 'nunca' ? <Ionicons name="close-circle" size={22} color="#FF6B6B" accessibilityLabel="Sem backup" /> : null}
              </Pressable>
              <Pressable onPress={() => router.push({ pathname: '/ativar', params: { trazer: '1' } })} style={[s.linha, s.div]}>
                <Ionicons name="phone-portrait-outline" size={16} color={COR.texto2} />
                <View style={{ flex: 1 }}><Text style={s.nome}>{pc ? 'Trazer de outro aparelho' : 'Trazer de outro celular'}</Text><Text style={s.sub}>Use o ID e a senha do aparelho antigo</Text></View>
              </Pressable>
            </View>
            <Text style={s.secao}>APARELHOS VINCULADOS</Text>
            <View style={s.grupo}>
              {vincs.map((v, i) => (
                <View key={v.mac} style={[s.linha, i > 0 && s.div]}>
                  <Ionicons name={v.kind === 'pc' ? 'desktop-outline' : v.kind === 'celular' ? 'phone-portrait-outline' : 'tv-outline'} size={16} color={COR.roxoClaro} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.nome}>{v.label || ({ celular: 'Celular', pc: 'Computador' } as Record<string, string>)[v.kind] || 'TV'}</Text>
                    <Text style={s.sub}>{v.backupEm ? `Histórico de ${new Date(v.backupEm * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Ainda sem histórico enviado'}</Text>
                  </View>
                  <Pressable onPress={() => tirarVinculo(v.mac)} style={s.vBtn}><Text style={s.vBtnTxt}>Desvincular</Text></Pressable>
                </View>
              ))}
              {formV ? (
                <View style={[s.linha, vincs.length > 0 && s.div, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
                  <Text style={s.sub}>No outro aparelho, abra Ajustes e veja o ID e a senha dele.</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput value={vMac} onChangeText={setVMac} placeholder="ID (02:AB:…)" placeholderTextColor={COR.mudo} autoCapitalize="characters" style={[s.vInput, { flex: 1.4 }]} />
                    <TextInput value={vKey} onChangeText={setVKey} placeholder="Senha" placeholderTextColor={COR.mudo} keyboardType="number-pad" style={[s.vInput, { flex: 1 }]} />
                    <Pressable onPress={fazerVinculo} disabled={vOcupado || !vMac || !vKey} style={[s.vBtn, { backgroundColor: COR.roxo, borderColor: COR.roxo, height: 38 }]}>
                      {vOcupado ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={[s.vBtnTxt, { color: '#FFF' }]}>Vincular</Text>}
                    </Pressable>
                  </View>
                  {vErro ? <Text style={[s.sub, { color: '#FF6B6B' }]}>{vErro}</Text> : null}
                </View>
              ) : (
                <Pressable onPress={() => setFormV(true)} style={[s.linha, vincs.length > 0 && s.div]}>
                  <Ionicons name="link-outline" size={16} color={COR.texto2} />
                  <View style={{ flex: 1 }}><Text style={s.nome}>{pc ? 'Vincular ao celular' : 'Vincular ao computador'}</Text><Text style={s.sub}>Continuar assistindo, onde parou e favoritos ficam iguais nos dois</Text></View>
                </Pressable>
              )}
            </View>
            <Text style={s.secao}>SOBRE</Text>
            <View style={s.grupo}>
              <Pressable onPress={limparCache} style={s.linha}><Ionicons name="cloud-download-outline" size={16} color={COR.texto2} /><Text style={[s.nome, { flex: 1 }]}>Baixar o catálogo de novo</Text></Pressable>
              <Pressable onPress={procurarAtualizacao} disabled={buscando} style={[s.linha, s.div]}><Ionicons name="sparkles-outline" size={16} color={COR.texto2} /><Text style={[s.nome, { flex: 1 }]}>{buscando ? 'Procurando…' : 'Procurar atualização'}</Text></Pressable>
              <View style={[s.linha, s.div]}><Text style={[s.nome, { flex: 1 }]}>Versão</Text><Text style={s.sub}>{pc ? versaoPC : `${Constants.expoConfig?.version}${quando}`}</Text></View>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Escolha({ txt, valor, opcoes, onPress, div }: { txt: string; valor: string; opcoes: [string, string][]; onPress: (v: string) => void; div?: boolean }) {
  return (
    <View style={[s.linha, div && s.div, { flexWrap: 'wrap' }]}>
      <Text style={[s.nome, { width: 62 }]}>{txt}</Text>
      <View style={{ flex: 1, flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {opcoes.map(([v, nome]) => (
          <Pressable key={v} onPress={() => onPress(v)} style={[s.opc, valor === v && s.opcOn]}><Text style={[s.opcTxt, valor === v && { color: '#FFF' }]}>{nome}</Text></Pressable>
        ))}
      </View>
    </View>
  );
}

function Chave({ txt, on, onPress, div }: { txt: string; on: boolean; onPress: () => void; div?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[s.linha, div && s.div]}>
      <Text style={[s.nome, { flex: 1 }]}>{txt}</Text>
      <View style={[s.chave, on && { backgroundColor: COR.roxo }]}><View style={[s.bola, on && { alignSelf: 'flex-end' }]} /></View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  opc: { height: 28, borderRadius: 14, paddingHorizontal: 11, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  opcOn: { backgroundColor: COR.roxo },
  opcTxt: { fontFamily: FONTE.textoForte, fontSize: 11, color: COR.texto2 },
  titulo: { fontFamily: FONTE.titulo, fontSize: 20, color: COR.texto },
  msg: { fontFamily: FONTE.texto, fontSize: 12, color: COR.verde },
  secao: { fontFamily: FONTE.titulo, fontSize: 10, color: COR.apagado, letterSpacing: 0.6, marginTop: 12, marginBottom: 6 },
  grupo: { backgroundColor: COR.superficie, borderRadius: RAIO.md, borderWidth: 1, borderColor: COR.borda, overflow: 'hidden' },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  div: { borderTopWidth: 1, borderTopColor: COR.borda },
  nome: { fontFamily: FONTE.textoForte, fontSize: 12.5, color: COR.texto },
  sub: { fontFamily: FONTE.texto, fontSize: 10.5, color: COR.mudo },
  check: { width: 20, height: 20, borderRadius: 10, backgroundColor: COR.roxo, alignItems: 'center', justifyContent: 'center' },
  valorLinha: { flexDirection: 'row', alignItems: 'center' },
  vBtn: { height: 30, paddingHorizontal: 12, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COR.borda, backgroundColor: COR.superficie2 },
  vBtnTxt: { fontFamily: FONTE.titulo, fontSize: 11.5, color: COR.texto2 },
  vInput: { minWidth: 0, flexBasis: 0, height: 38, borderRadius: 10, paddingHorizontal: 12, backgroundColor: COR.superficie2, borderWidth: 1, borderColor: COR.borda, color: COR.texto, fontFamily: FONTE.titulo, fontSize: 13 },
  modo: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: COR.borda, backgroundColor: COR.superficie2 },
  modoOn: { backgroundColor: COR.roxo, borderColor: COR.roxo },
  modoTxt: { fontFamily: FONTE.titulo, fontSize: 11.5, color: COR.texto2 },
  modoSub: { fontFamily: FONTE.texto, fontSize: 10, color: COR.mudo, marginTop: 1 },
  valor: { fontFamily: FONTE.titulo, fontSize: 16, color: COR.texto, letterSpacing: 0.5 },
  chave: { width: 38, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.15)', padding: 3, justifyContent: 'center' },
  bola: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#FFF' },
});
