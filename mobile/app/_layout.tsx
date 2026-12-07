import { Inter_400Regular, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import * as NavigationBar from 'expo-navigation-bar';
import { Platform, Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AvisoAtualizacao from '@/components/AvisoAtualizacao';
import { ligarPC } from '@/lib/teclado';
import { ehPC } from '@/lib/pc';
import { capturarErros, conferirFechamento, enviarErro, resumoErro, antesDeReiniciar } from '@/lib/rastro';
import { SITE } from '@/lib/site';
import MiniPlayer from '@/components/MiniPlayer';
import PinModal from '@/components/PinModal';
import { AppProvider } from '@/lib/contexto';
import { iniciarDownloads } from '@/lib/downloads';
import { prepararNotificacoes } from '@/lib/lembretes';
import { registrarNovidades } from '@/lib/novidades';
import { ligarBackupAutomatico } from '@/lib/nuvem';
import { ligarSincronia } from '@/lib/vinculo';
import { ligarTestador } from '@/lib/testador';
import * as QuickActions from 'expo-quick-actions';
import * as Updates from 'expo-updates';
import { useQuickActionRouting, type RouterAction } from 'expo-quick-actions/router';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { COR } from '@/lib/tema';

SplashScreen.preventAutoHideAsync().catch(() => {});
capturarErros(SITE);

// erro ao desenhar uma tela: em vez de fechar o app, mostra este aviso e manda o erro para o painel
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => { SplashScreen.hideAsync().catch(() => {}); enviarErro(SITE, 'Tela com erro: ' + resumoErro(error)); }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: COR.fundo, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
      <Text style={{ color: COR.texto, fontSize: 17, fontFamily: 'Poppins_600SemiBold' }}>Algo deu errado nesta tela</Text>
      <Text style={{ color: '#9C9C9D', fontSize: 13.5, textAlign: 'center' }}>O erro foi enviado para o painel. Toque para tentar de novo.</Text>
      <Pressable onPress={() => { retry().catch(() => {}); }} style={{ height: 42, paddingHorizontal: 22, borderRadius: 12, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#0B0B0C', fontSize: 14, fontFamily: 'Poppins_600SemiBold' }}>Tentar de novo</Text>
      </Pressable>
    </View>
  );
}

const tema = { ...DarkTheme, colors: { ...DarkTheme.colors, background: COR.fundo, card: COR.fundo, primary: COR.roxo, text: COR.texto, border: COR.borda } };

// atalhos ao segurar o ícone do app (Android)
function Atalhos() {
  useQuickActionRouting();
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    QuickActions.setItems<RouterAction>([
      { id: 'continuar', title: 'Continuar assistindo', icon: 'atalho_continuar', params: { href: '/continuar' } },
      { id: 'aovivo', title: 'TV ao vivo', icon: 'atalho_aovivo', params: { href: '/(tabs)/aovivo' } },
      { id: 'downloads', title: 'Downloads', icon: 'atalho_downloads', params: { href: '/(tabs)/downloads' } },
    ]).catch(() => {});
  }, []);
  return null;
}

export default function Raiz() {
  const [ok] = useFonts({ Inter_400Regular, Inter_600SemiBold, Poppins_600SemiBold });
  useEffect(() => { if (ok) SplashScreen.hideAsync().catch(() => {}); }, [ok]);
  // app deitado e em tela cheia (como na TV): sem barra de status e de navegação; deslizar mostra por um instante
  useEffect(() => {
    if (Platform.OS === 'android') NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    iniciarDownloads();
    conferirFechamento(SITE);
    if (Platform.OS === 'web') {
      // PC/navegador: Esc volta uma tela (o player trata o Esc dele)
      const esc = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || location.pathname.startsWith('/player')) return;
        const t = (e.target as HTMLElement | null)?.tagName;
        if (t === 'INPUT' || t === 'TEXTAREA') { (e.target as HTMLElement).blur(); return; }
        if (router.canGoBack()) router.back();
      };
      window.addEventListener('keydown', esc);
      const desligar = ligarPC(); // visual de app + setas/Enter em todas as telas
      if (ehPC) { ligarBackupAutomatico(); ligarSincronia(); ligarTestador(); } // PC: backup, celular vinculado e testes do painel (canais/telas)
      return () => { window.removeEventListener('keydown', esc); desligar(); };
    }
    prepararNotificacoes();
    registrarNovidades();
    ligarBackupAutomatico();
    ligarSincronia(); // histórico junto com o computador vinculado
    ligarTestador();
    // tocou no lembrete: abre o canal no Ao vivo
    const abrir = (r: Notifications.NotificationResponse | null, quente = false) => {
      const d = r?.notification.request.content.data as { tipo?: string; canal?: string; cat?: string } | undefined;
      if (d?.tipo === 'lembrete' && d.canal) setTimeout(() => router.push({ pathname: '/(tabs)/aovivo', params: { canal: d.canal!, cat: d.cat || '' } }), 600);
      const ds = r?.notification.request.content.data as { tipo?: string; id?: string; nome?: string; img?: string } | undefined;
      // nova versão: se o app já estava aberto, reinicia com ela (aberto do zero já vem com ela)
      if (quente && ds?.tipo === 'atualizacao' && Updates.isEnabled) antesDeReiniciar().then(() => Updates.reloadAsync()).catch(() => {});
      if (ds?.tipo === 'serie' && ds.id) setTimeout(() => router.push({ pathname: '/serie/[id]', params: { id: ds.id!, nome: ds.nome || '', img: ds.img || '' } }), 600);
    };
    Notifications.getLastNotificationResponseAsync().then(abrir).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((r) => abrir(r, true));
    return () => sub.remove();
  }, []);
  if (!ok) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: COR.fundo }}>
      <SafeAreaProvider>
        <AppProvider>
          <ThemeProvider value={tema}>
            <StatusBar style="light" hidden />
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COR.fundo }, animation: 'fade' }}>
              <Stack.Screen name="player" options={{ animation: 'fade' }} />
            </Stack>
            {Platform.OS === 'android' ? <Atalhos /> : null}
            <MiniPlayer />
            <PinModal />
            <AvisoAtualizacao />
          </ThemeProvider>
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
