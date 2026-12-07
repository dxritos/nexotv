// PC / navegador: visual de app (sem seleção de texto, sem contorno amarelo, barra de rolagem fina) e
// navegação pelas setas + Enter em todas as telas, como na TV. O player tem os atalhos dele (app/player.tsx).
const CSS = `
* { -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
input, textarea, [data-selecionavel="1"], [data-selecionavel="1"] * { -webkit-user-select: text; user-select: text; }
:focus { outline: none; }
:focus-visible { outline: 2px solid #FFFFFF !important; outline-offset: -2px; } /* por dentro: listas cortavam a borda */
input:focus-visible, textarea:focus-visible { outline: none !important; }
::selection { background: rgba(124, 92, 255, 0.55); color: #FFFFFF; }
::-webkit-scrollbar { width: 8px; height: 8px; background: transparent; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16); border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.32); border: 2px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
`;

const FOCAVEIS = '[tabindex="0"], button:not([disabled]), a[href], input, textarea';
type Dir = 'cima' | 'baixo' | 'esquerda' | 'direita';
const DIRS: Record<string, Dir> = { ArrowUp: 'cima', ArrowDown: 'baixo', ArrowLeft: 'esquerda', ArrowRight: 'direita' };

function candidatos(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(FOCAVEIS)).filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return false; // telas de trás da pilha ficam com tamanho 0
    if (el.closest('[data-sem-teclado]')) return false; // setas de rolar fileira (só mouse)
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.pointerEvents !== 'none';
  });
}

function focar(el: HTMLElement | null | undefined) {
  if (!el) return;
  // item sem canto arredondado (linha de lista): a borda de foco ganha canto, como o resto do app
  if (getComputedStyle(el).borderTopLeftRadius === '0px') el.style.borderRadius = '10px';
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // sem animação: a próxima seta mede a posição certa
}

/** 1º toque nas setas: o primeiro item do conteúdo (fora do menu lateral), de cima para baixo */
function primeiro(lista: HTMLElement[]) {
  const vis = lista.filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; });
  const conteudo = vis.filter((el) => el.getBoundingClientRect().left > 90 && el.tagName !== 'INPUT');
  const ord = (conteudo.length ? conteudo : vis).sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.round(ra.top - rb.top) || ra.left - rb.left; });
  return ord[0];
}

function proximo(atual: HTMLElement, dir: Dir, lista: HTMLElement[]) {
  const a = atual.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  const horiz = dir === 'esquerda' || dir === 'direita';
  type C = { el: HTMLElement; frente: number; desvio: number };
  const cands: C[] = [];
  for (const el of lista) {
    if (el === atual || el.contains(atual) || atual.contains(el)) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    if (horiz) {
      // esquerda/direita: só na mesma fileira (precisa cruzar a altura do item atual); no fim da fileira, para
      const cruza = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) * 0.3;
      if (!cruza) continue;
      if (dir === 'direita' ? bx <= ax + 1 : bx >= ax - 1) continue;
      cands.push({ el, frente: dir === 'direita' ? Math.max(0, b.left - a.right) : Math.max(0, a.left - b.right), desvio: Math.abs(by - ay) });
    } else {
      // cima/baixo: só o que está de fato acima/abaixo (o menu lateral, ao lado, não conta)
      const folga = Math.min(a.height, b.height) * 0.3;
      if (dir === 'baixo' ? b.top < a.bottom - folga : b.bottom > a.top + folga) continue;
      cands.push({ el, frente: dir === 'baixo' ? Math.max(0, b.top - a.bottom) : Math.max(0, a.top - b.bottom), desvio: Math.abs(bx - ax) });
    }
  }
  if (!cands.length) return null;
  if (horiz) return cands.sort((x, y) => x.frente - y.frente || x.desvio - y.desvio)[0].el;
  // cima/baixo: primeiro o que está na mesma coluna (cruza a largura do atual); dele, a fileira mais próxima
  // e o mais alinhado. Sem ninguém na coluna: o mais perto contando o desvio para o lado.
  const naColuna = cands.filter((c) => { const b = c.el.getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4; });
  if (naColuna.length) {
    const perto = Math.min(...naColuna.map((c) => c.frente));
    return naColuna.filter((c) => c.frente <= perto + 24).sort((x, y) => x.desvio - y.desvio)[0].el;
  }
  return cands.sort((x, y) => x.frente + x.desvio * 0.6 - (y.frente + y.desvio * 0.6))[0].el;
}

/** os botões do app (Pressable) respondem ao toque, não ao click(): simula apertar e soltar no centro */
function apertar(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  el.dispatchEvent(new PointerEvent('pointerdown', o));
  el.dispatchEvent(new MouseEvent('mousedown', o));
  el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0 }));
}

let ligado = false;
export function ligarPC() {
  if (ligado || typeof document === 'undefined') return () => {};
  ligado = true;
  const st = document.createElement('style');
  st.id = 'nexo-pc';
  st.textContent = CSS;
  document.head.appendChild(st);

  const tecla = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (location.pathname.startsWith('/player')) return; // o player tem os atalhos dele
    const atual = document.activeElement as HTMLElement | null;
    const digitando = !!atual && (atual.tagName === 'INPUT' || atual.tagName === 'TEXTAREA');
    const dir = DIRS[e.key];
    if (dir) {
      if (digitando && (dir === 'esquerda' || dir === 'direita')) return; // move o cursor do texto
      const lista = candidatos();
      const prox = !atual || atual === document.body || !lista.includes(atual) ? primeiro(lista) : proximo(atual, dir, lista);
      if (prox) { e.preventDefault(); focar(prox); }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && atual && atual !== document.body && !digitando && atual.getAttribute('tabindex') === '0') {
      e.preventDefault();
      apertar(atual);
    }
  };
  window.addEventListener('keydown', tecla);
  return () => { window.removeEventListener('keydown', tecla); st.remove(); ligado = false; };
}
