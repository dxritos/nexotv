// Tira conteúdo adulto do histórico (Continuar assistindo, Assistir depois e sugestões) quando ele está oculto.
// Vale também para o que foi visto antes de ligar a opção: confere o nome e a categoria de cada item.
import type { Item, Lista, Tipo } from './armazem';
import { esconderAdulto } from './pin';
import { adulto, categorias } from './xtream';

async function categoriasAdultas(l: Lista, tipo: Tipo): Promise<Set<string>> {
  try { return new Set((await categorias(l, tipo)).filter((c) => adulto(c.nome)).map((c) => c.id)); } catch { return new Set(); }
}

/** filtra uma lista de itens; `listaDe` diz de qual lista veio cada um (para achar a categoria) */
/** sempre = filtra mesmo com "Ocultar categorias adultas" desligado (o "Continuar assistindo" nunca mostra adulto) */
export async function semAdulto<T>(arr: T[], listas: Lista[], pegar: (x: T) => { item: Item; titulo?: string; lista?: number }, sempre = false): Promise<T[]> {
  if (!arr.length || (!sempre && !(await esconderAdulto()))) return arr;
  const cache = new Map<string, Promise<Set<string>>>();
  const cats = (lid: number, tipo: Tipo) => {
    const k = `${lid}_${tipo}`;
    if (!cache.has(k)) { const l = listas.find((x) => x.id === lid); cache.set(k, l ? categoriasAdultas(l, tipo) : Promise.resolve(new Set())); }
    return cache.get(k)!;
  };
  const ok = await Promise.all(arr.map(async (x) => {
    const { item, titulo, lista } = pegar(x);
    if (adulto(item.nome) || (titulo && adulto(titulo))) return false;
    if (item.cat) {
      // lista conhecida: confere nela; desconhecida (veio de outro aparelho): confere em todas daqui
      const ids = lista != null && listas.some((l) => l.id === lista) ? [lista] : listas.map((l) => l.id);
      for (const id of ids) if ((await cats(id, item.tipo)).has(item.cat)) return false;
    }
    return true;
  }));
  return arr.filter((_, i) => ok[i]);
}
