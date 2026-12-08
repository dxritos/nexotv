// Telas simultâneas: o NexoTV conta as próprias telas no site (o "em uso" do provedor costuma ficar em 0 ou desatualizado).
// O player pega uma vaga ao começar, renova a cada 30 s e solta ao fechar. Sem resposta do site: deixa assistir.
import { aparelho, type Lista } from './armazem';
import { SITE } from './site';

const sid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; // uma vaga por app aberto
let atual: { pid: number; t: string; dono: string } | null = null; // dono: quem pegou a vaga (player/mini ou prévia do Ao vivo)
let relogio: ReturnType<typeof setInterval> | null = null;
const ouvintes = new Set<{ dono: string; f: (msg: string) => void }>();

async function pedir(op: 'abrir' | 'manter' | 'fechar', pid = 0, t = ''): Promise<{ ok: boolean; error?: string }> {
  const a = await aparelho();
  try {
    const r = await fetch(`${SITE}/api/tela`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, sid: `${a.mac}-${sid}`, op, pid, t }) });
    const j = await r.json().catch(() => ({}));
    return r.ok && j && j.ok === false ? { ok: false, error: String(j.error || 'Limite de telas atingido.') } : { ok: true };
  } catch { return { ok: true }; } // sem internet/site fora: não bloqueia
}

/** pega uma vaga para assistir; devolve a mensagem de limite atingido (ou null se pode assistir) */
export async function pegarTela(l: Lista | null | undefined, titulo: string, dono = 'player'): Promise<string | null> {
  if (!l) return null;
  atual = { pid: l.id, t: titulo, dono };
  const r = await pedir('abrir', l.id, titulo);
  if (!r.ok) { if (atual?.dono === dono) { pararRelogio(); atual = null; } return r.error || null; }
  if (!relogio) relogio = setInterval(async () => {
    if (!atual) return;
    const x = await pedir('manter', atual.pid, atual.t);
    if (!x.ok && atual) { const d = atual.dono; pararRelogio(); atual = null; ouvintes.forEach((o) => { if (o.dono === d) o.f(x.error || 'Limite de telas atingido.'); }); }
  }, 30000);
  return null;
}

/** parou de assistir: libera a vaga na hora (senão ela vence sozinha em 75 s) */
export function soltarTela(dono = 'player') {
  if (!atual || atual.dono !== dono) return; // outra tela já pegou a vaga (ex.: Ao vivo → tela cheia)
  pararRelogio();
  atual = null;
  pedir('fechar');
}
function pararRelogio() { if (relogio) clearInterval(relogio); relogio = null; }

/** a vaga caiu na renovação (ficou sem internet e outro aparelho ocupou): o player para e mostra o aviso */
export function aoPerderTela(f: (msg: string) => void, dono = 'player') { const o = { dono, f }; ouvintes.add(o); return () => { ouvintes.delete(o); }; }

/** telas em uso pelo NexoTV e limite da conta (Conexões na tela inicial) */
export async function telasEmUso(l: Lista): Promise<{ uso: number; max: number } | null> {
  const a = await aparelho();
  try {
    const r = await fetch(`${SITE}/api/tela?mac=${encodeURIComponent(a.mac)}&key=${a.key}&pid=${l.id}`);
    const j = await r.json();
    return r.ok && !j.semControle ? { uso: Number(j.uso) || 0, max: Number(j.max) || 0 } : null;
  } catch { return null; }
}
