# Regras do projeto

- **Sempre trabalhar direto na branch `main`.** Não criar outras branches (nem `claude/*` ou `dxritos/*`), mesmo que o ambiente sugira. Commit + push em `main` a cada entrega.

## Telas simultâneas (não mudar sem o dono pedir)
- O limite de telas que o provedor informa (`max_connections` / `active_cons` do `player_api.php`) **costuma estar errado ou desatualizado** (ex.: plano com 3 telas e o servidor dizendo 2; "em uso" sempre 0).
- **Nunca bloquear, recusar ou desistir de tocar por causa desse número** — nem no site (`/api/tela` só conta, não recusa), nem no celular/PC (`mobile/app/player.tsx`), nem na TV (`PlayerScreen.brs`, `ContentScreen.brs`). Quem corta de verdade quando passa do limite é o próprio provedor.
- O número pode aparecer como **informação** (painel, "Não abriu" depois de todas as tentativas falharem), nunca como trava.

## Plataformas
- Mudar só a plataforma que o dono pediu (TV ≠ celular ≠ PC ≠ site). Se for código compartilhado (o app do PC usa as telas de `mobile/`), avisar antes.

## Funcionando e aprovado pelo dono — NÃO alterar sem ele pedir
Regra: toda mudança que o dono aprovar como funcionando entra nesta lista (no mesmo commit ou no seguinte). Antes de mexer em algo listado aqui, perguntar ao dono. Se um pedido novo exigir mudar um item, avisar qual item muda e por quê.

### Player (celular e PC — `mobile/app/player.tsx`)
- Volta de pausa longa (> 60 s) em filme/série: **reabre o vídeo no mesmo ponto** (1 s antes). Testado no PC em 17/12: só dar play (sem reabrir) travou; não trocar por "só play".
- Queda de sinal: reconecta sozinho até 5 vezes e volta para onde estava (2 s antes); vídeo que não carrega em 20 s conta como falha e reconecta.
- "Agora" no painel: "pausado" só quando a pessoa aperta pausar; canal ao vivo manda tempo/duração 0.
- PC: `.m3u8` pelo hls.js; formatos que o Chromium não toca (`.ts`, `.avi`…) vão para o mpv; volume só do app (mudo + barrinha, lembrado).

### Telas e painel
- Ver "Telas simultâneas" acima (nunca bloquear pelo número do provedor).
- Painel: listas contadas por conta (mesmo usuário em vários aparelhos = 1 lista); coluna de conexões usa o maior entre o "em uso" do provedor e os aparelhos NexoTV tocando.
- Painel → aparelho → aba Erros: mostra "App fechou" + erros/avisos do registro (falhas de vídeo, reconexões).

### Início / histórico
- Continuar assistindo nunca mostra conteúdo adulto; × remove no PC e a remoção vale para os aparelhos vinculados (tombstones em `g_removidos`).
- Vínculo PC ↔ celular junta histórico, posições, vistos, favoritos e "ver depois" a cada 5 min.
- Sinopse com "Ver mais" no Android (mede o texto com um Text escondido).
