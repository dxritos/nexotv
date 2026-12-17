// Início: destaque (filme em alta na semana que existe na lista), fileiras de adicionados recentemente, Top 10 da semana
// (ou mais bem avaliados) e "Porque você assistiu X" (TMDB).
// O catálogo é montado aos poucos em segundo plano (sem travar) e só no Wi-Fi, para não gastar dados móveis.
import * as Network from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { InteractionManager, Platform } from 'react-native';
import { lerPrefs, type Item, type Lista, type Recente } from './armazem';
import { listaTmdb, meta } from './site';
import { adulto, catalogoCompleto, categorias, completoNaMemoria, serie as infoSerie } from './xtream';
import { chaveEp, vistosG } from './historico';
// REGRA: nada adulto na Início, nunca (com ou sem "Ocultar categorias adultas"): confere nome E categoria de cada título
import { listaLeve } from './rastro';

export type Fileira = { id: string; titulo: string; itens: Item[]; top?: boolean; selos?: Record<string, string> }; // top: Top 10 numerado; selos: texto na faixa do pôster (id → "T2 · E5")
/** banner do topo da Início */
export type Destaque = { item: Item; novo?: boolean; sinopse: string; nota: number; ano: string; duracao: number; genero: string; fundo: string; cor: string };
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

async function podeBaixar() {
  if (Platform.OS === 'web') return true;
  try { const n = await Network.getNetworkStateAsync(); return n.type === Network.NetworkStateType.WIFI || n.type === Network.NetworkStateType.ETHERNET; } catch { return false; }
}

export type EstadoVitrine = '' | 'montando' | 'pronto' | 'semWifi';
export function useVitrine(lista: Lista | null, rec: Recente[]) {
  const [fileiras, setFileiras] = useState<Fileira[]>([]);
  const [destaque, setDestaque] = useState<Destaque | null>(null);
  const [estado, setEstado] = useState<EstadoVitrine>('');
  const estadoRef = useRef<EstadoVitrine>('');
  estadoRef.current = estado;
  const ultimo = rec.find((r) => r.item.tipo === 'vod' || r.item.tipo === 'series');
  // conectou no Wi-Fi com o app aberto: monta as sugestões na hora
  const [rede, setRede] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Network.addNetworkStateListener((n) => { if (estadoRef.current === 'semWifi' && (n.type === Network.NetworkStateType.WIFI || n.type === Network.NetworkStateType.ETHERNET)) setRede((x) => x + 1); });
    return () => sub.remove();
  }, []);
  const chaveUltimo = ultimo ? `${ultimo.item.tipo}:${ultimo.serieId || ultimo.item.id}` : '';
  // séries que a pessoa assistiu nesta lista (para a fileira "Novos episódios")
  const seriesVistas = [...new Set(rec.filter((r) => r.item.tipo === 'series' && (r as Recente & { origem?: number }).origem === lista?.id).map((r) => String(r.serieId || r.item.id)))].slice(0, 12);
  const chaveSeries = seriesVistas.join(',');

  useEffect(() => {
    if (!lista) return;
    let vivo = true;
    const t = setTimeout(() => InteractionManager.runAfterInteractions(async () => {
      try {
        // lista que já fez o app fechar por falta de memória: Início sem as fileiras do catálogo
        if (await listaLeve(lista.id)) { if (vivo) { setFileiras([]); setEstado('pronto'); } return; }
        const temNaMemoria = !!(completoNaMemoria(lista, 'vod') && completoNaMemoria(lista, 'series'));
        if (!temNaMemoria && !(await podeBaixar())) { if (vivo) setEstado('semWifi'); return; }
        if (vivo && !temNaMemoria) setEstado('montando');
        const pegar = async (tipo: 'vod' | 'series') => {
          const m = completoNaMemoria(lista, tipo);
          if (m) return m;
          const cs = (await categorias(lista, tipo)).filter((c) => !adulto(c.nome));
          return catalogoCompleto(lista, tipo, cs, undefined, 30000);
        };
        const vod = await pegar('vod');
        if (!vivo) return;
        const series = await pegar('series');
        if (!vivo) return;
        // o catálogo guardado na memória pode ter vindo da aba Filmes/Séries com tudo liberado (PIN): filtra de novo aqui
        const permitidas = async (tipo: 'vod' | 'series') => new Set((await categorias(lista, tipo)).filter((c) => !adulto(c.nome)).map((c) => String(c.id)));
        const catV = await permitidas('vod'), catS = await permitidas('series');
        if (!vivo) return;
        const ok = (x: Item) => {
          if (!x.img || adulto(x.nome)) return false;
          if (!x.cat) return true;
          if (adulto(String(x.cat))) return false; // M3U: a categoria é o nome do grupo
          const perm = x.tipo === 'series' ? catS : catV;
          return !perm.size || perm.has(String(x.cat));
        };
        const todos = [...vod, ...series].filter(ok);
        const out: Fileira[] = [];
        // índice por nome: para achar na lista os títulos das listas do TMDB
        const porNome = new Map<string, Item>();
        for (const x of todos) { const k = norm(x.nome); if (k && !porNome.has(k)) porNome.set(k, x); }
        const doTmdb = async (nomes: ('top_movie' | 'top_tv' | 'novos_movie' | 'novos_tv' | 'semana_movie' | 'semana_tv' | 'br_movie' | 'br_tv')[]) => {
          const listas = await Promise.all(nomes.map((n) => listaTmdb(n)));
          const achados: Item[] = [];
          // intercala filmes e séries, na ordem do TMDB
          for (let i = 0; i < Math.max(...listas.map((l) => l.length), 0); i++) for (const l of listas) {
            const t = l[i]; if (!t) continue;
            const hit = t.map((n) => porNome.get(norm(n))).find(Boolean);
            if (hit && !achados.some((a) => a.id === hit.id && a.tipo === hit.tipo)) achados.push(hit);
          }
          return achados.slice(0, 20);
        };
        // o servidor da lista traz data/nota? usa; senão, as listas do TMDB
        let novos = todos.filter((x) => x.adicionado).sort((a, b) => (b.adicionado || 0) - (a.adicionado || 0)).slice(0, 20);
        if (novos.length < 5) novos = await doTmdb(['novos_movie', 'novos_tv']);
        if (novos.length >= 5) out.push({ id: 'novos', titulo: 'Adicionados recentemente', itens: novos });
        // Novos episódios: séries que a pessoa assistiu com episódio que entrou nesta semana (e que ela ainda não viu)
        if (seriesVistas.length) {
          const semanaEp = Date.now() / 1000 - 7 * 86400;
          const vistos = await vistosG();
          const porId = new Map(series.filter(ok).map((x) => [String(x.id), x]));
          const achadas: { it: Item; selo: string; em: number }[] = [];
          await Promise.all(seriesVistas.map(async (sid) => {
            const it = porId.get(sid);
            if (!it) return;
            // o servidor diz quando a série mudou: sem mudança na semana, nem consulta os episódios
            if (it.adicionado && it.adicionado < semanaEp) return;
            try {
              const inf = await infoSerie(lista, sid);
              const t = inf.temporadas.reduce<(typeof inf.temporadas)[number] | null>((a, b) => (!a || Number(b.num) > Number(a.num) ? b : a), null);
              const ep = t && t.eps[t.eps.length - 1];
              if (!t || !ep) return;
              const quando = ep.adicionado || it.adicionado || 0;
              if (quando < semanaEp || vistos[chaveEp(it.nome, t.num, ep.num)]) return;
              achadas.push({ it, selo: `T${t.num} · E${ep.num}`, em: quando });
            } catch { /* série sem informações agora */ }
          }));
          achadas.sort((a, b) => b.em - a.em);
          if (achadas.length) out.unshift({ id: 'novoseps', titulo: 'Novos episódios', itens: achadas.map((a) => a.it), selos: Object.fromEntries(achadas.map((a) => [String(a.it.id), a.selo])) });
          if (!vivo) return;
        }
        // Top 10 Filmes / Top 10 Séries: os mais populares nos streamings do Brasil (TMDB) que existem na lista; muda sozinho
        const [topF, topS] = await Promise.all([doTmdb(['br_movie']), doTmdb(['br_tv'])]);
        if (topF.length >= 5) out.push({ id: 'top10f', titulo: 'Top 10 Filmes no Brasil', itens: topF.slice(0, 10), top: true });
        if (topS.length >= 5) out.push({ id: 'top10s', titulo: 'Top 10 Séries no Brasil', itens: topS.slice(0, 10), top: true });
        if (topF.length < 5 && topS.length < 5) {
          // poucos achados na lista: fica a fileira de mais bem avaliados, como antes
          let melhores = todos.filter((x) => (x.nota || 0) >= 7 && (x.nota || 0) <= 10).sort((a, b) => (b.nota || 0) - (a.nota || 0)).slice(0, 20);
          if (melhores.length < 5) melhores = await doTmdb(['top_movie', 'top_tv']);
          if (melhores.length >= 5) out.push({ id: 'melhores', titulo: 'Mais bem avaliados', itens: melhores });
        }
        // destaque: filme conhecido que chegou na lista nesta semana. A nota do servidor da lista não serve
        // (curta desconhecida aparecia com 10,0): vale o que está em alta no TMDB (semana, cinemas, streamings do Brasil)
        // e, no fim, os novos da semana — sempre conferidos no TMDB: 100+ votos e 60+ min (nada de curta).
        const semana = Date.now() / 1000 - 7 * 86400;
        const daSemana = vod.filter((x) => ok(x) && (x.adicionado || 0) >= semana);
        const idsSemana = new Set(daSemana.map((x) => x.id));
        const emAlta = (await doTmdb(['semana_movie', 'novos_movie', 'br_movie'])).filter((x) => x.tipo === 'vod');
        const cands: Item[] = [];
        for (const x of [...emAlta.filter((y) => idsSemana.has(y.id)), ...emAlta, ...daSemana.sort((a, b) => (b.adicionado || 0) - (a.adicionado || 0))]) if (!cands.some((c) => c.id === x.id)) cands.push(x);
        let dest: Destaque | null = null;
        for (const it of cands.slice(0, 8)) {
          if (!vivo) return;
          const m = await meta('movie', it.nome);
          if (!m.found || !(m.backdrop || m.cor)) continue;
          if (m.runtime && m.runtime < 60) continue; // curta
          if (m.votes !== undefined && m.votes < 100) continue; // nota de poucos votos
          dest = { item: it, novo: idsSemana.has(it.id), sinopse: m.overview || '', nota: m.rating || 0, ano: m.year || '', duracao: (m.runtime || 0) * 60, genero: m.genres || '', fundo: m.backdrop || '', cor: m.cor || '' };
          break;
        }
        if (vivo) setDestaque(dest);
        if (ultimo) {
          const m = await meta(ultimo.item.tipo === 'vod' ? 'movie' : 'tv', ultimo.titulo);
          const base = ultimo.item.tipo === 'vod' ? vod : series;
          if (m.found && m.recs?.length) {
            const porNome = new Map<string, Item>();
            for (const x of base) if (ok(x)) { const k = norm(x.nome); if (k && !porNome.has(k)) porNome.set(k, x); }
            const achados: Item[] = [];
            for (const nomes of m.recs) {
              const hit = nomes.map((n) => porNome.get(norm(n))).find(Boolean);
              if (hit && hit.id !== ultimo.item.id && !achados.some((a) => a.id === hit.id)) achados.push(hit);
            }
            if (achados.length >= 3) out.push({ id: 'porque', titulo: `Porque você assistiu ${ultimo.titulo.replace(/\s*\(\d{4}\)\s*$/, '')}`, itens: achados.slice(0, 15) });
          }
        }
        if (vivo) { setFileiras(out); setEstado('pronto'); }
      } catch { if (vivo) setEstado('pronto'); }
    }), 1500);
    return () => { vivo = false; clearTimeout(t); };
  }, [lista, chaveUltimo, chaveSeries, rede]); // eslint-disable-line react-hooks/exhaustive-deps

  return { fileiras, estado, destaque };
}
