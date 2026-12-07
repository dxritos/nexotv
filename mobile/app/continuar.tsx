// Atalho "Continuar assistindo" (segurar o ícone do app): abre direto o último título, na lista atual.
import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Carregando } from '@/components/ui';
import { useApp } from '@/lib/contexto';
import { tocar } from '@/lib/fila';
import { chaveCanal, chaveFilme, chaveSerie, recentesG } from '@/lib/historico';
import { completoNaMemoria, urlDe } from '@/lib/xtream';
import { COR } from '@/lib/tema';
import { semAdulto } from '@/lib/semAdulto';

export default function Continuar() {
  const { pronto, lista, listas } = useApp();
  useEffect(() => {
    if (!pronto) return;
    (async () => {
      const rec = await semAdulto(await recentesG(), listas, (x) => ({ item: x.item, titulo: x.titulo, lista: x.origem }), true);
      const r = rec.find((x) => x.origem === lista?.id) || rec[0];
      if (!r || !lista) return router.replace('/(tabs)');
      if (r.origem !== lista.id) {
        // visto em outra lista: tenta achar pelo nome no que já está carregado
        const tipo = r.item.tipo;
        const it = (completoNaMemoria(lista, tipo) || []).find((x) => (tipo === 'live' ? chaveCanal(x.nome) : tipo === 'vod' ? chaveFilme(x.nome) : chaveSerie(x.nome)) === r.base);
        if (!it) return router.replace('/(tabs)');
        if (tipo === 'series') return router.replace({ pathname: '/serie/[id]', params: { id: it.id, nome: it.nome, img: it.img, tocar: '1', t: r.temporada || '', e: r.episodio || '' } });
        if (tipo === 'live') return router.replace({ pathname: '/(tabs)/aovivo', params: { canal: it.id, cat: it.cat || '' } });
        tocar([{ url: urlDe(lista, it), titulo: it.nome, tipo: 'vod', item: it, img: it.img }], 0);
        return router.replace('/player');
      }
      if (r.item.tipo === 'series' && r.serieId) return router.replace({ pathname: '/serie/[id]', params: { id: r.serieId, nome: r.titulo, img: r.item.img, tocar: '1', t: r.temporada || '', e: r.episodio || '' } });
      if (r.item.tipo === 'live') return router.replace({ pathname: '/(tabs)/aovivo', params: { canal: r.item.id, cat: r.item.cat || '' } });
      tocar([{ url: r.url, titulo: r.titulo, sub: r.sub, tipo: 'vod', item: r.item, img: r.item.img }], 0);
      router.replace('/player');
    })();
  }, [pronto, lista?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={{ flex: 1, backgroundColor: COR.fundo }}><Carregando texto="Abrindo onde você parou…" /></View>;
}
