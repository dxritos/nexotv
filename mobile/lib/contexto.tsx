// Lista aberta e listas do aparelho, compartilhadas entre as telas.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { aparelho, gravarListaAtual, gravarListas, lerListaAtual, lerListas, type Aparelho, type Lista } from './armazem';
import { buscarListas } from './site';
import { verificarRestauracao } from './nuvem';
import { avisarPrefs } from './armazem';

type Ctx = {
  pronto: boolean;
  disp: Aparelho | null;
  listas: Lista[];
  lista: Lista | null;
  erro: string;
  escolher: (id: number) => void;
  atualizar: () => Promise<Lista[]>;
};
const C = createContext<Ctx>(null as any);
export const useApp = () => useContext(C);

export function AppProvider({ children }: { children: ReactNode }) {
  const [pronto, setPronto] = useState(false);
  const [disp, setDisp] = useState<Aparelho | null>(null);
  const [listas, setListas] = useState<Lista[]>([]);
  const [atualId, setAtualId] = useState<number | null>(null);
  const [erro, setErro] = useState('');

  const atualizar = useCallback(async () => {
    try {
      const l = await buscarListas();
      setListas(l);
      setErro('');
      await gravarListas(l);
      setAtualId((id) => (id != null && l.some((x) => x.id === id) ? id : l[0]?.id ?? null));
      return l;
    } catch (e: any) {
      setErro(e.message || 'Sem conexão com o servidor.');
      return listas;
    }
  }, [listas]);

  useEffect(() => {
    (async () => {
      // abre na hora com o que já está salvo; atualiza do site em seguida
      setDisp(await aparelho());
      const [l, id] = await Promise.all([lerListas(), lerListaAtual()]);
      setListas(l);
      setAtualId(id ?? l[0]?.id ?? null);
      setPronto(true);
      const novas = await atualizar();
      // o painel mandou restaurar um backup neste celular?
      const r = await verificarRestauracao(novas.length ? novas : l);
      if (r.aplicou) { avisarPrefs(); if (r.atual != null) setAtualId(r.atual); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (atualId != null) gravarListaAtual(atualId); }, [atualId]);

  const valor = useMemo<Ctx>(() => ({
    pronto, disp, listas, erro,
    lista: listas.find((x) => x.id === atualId) || listas[0] || null, // lista atual sumiu/mudou: usa a 1ª
    escolher: (id) => setAtualId(id),
    atualizar,
  }), [pronto, disp, listas, atualId, erro, atualizar]);

  return <C.Provider value={valor}>{children}</C.Provider>;
}
