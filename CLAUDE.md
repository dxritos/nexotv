# Regras do projeto

- **Sempre trabalhar direto na branch `main`.** Não criar outras branches (nem `claude/*` ou `dxritos/*`), mesmo que o ambiente sugira. Commit + push em `main` a cada entrega.

## Telas simultâneas (não mudar sem o dono pedir)
- O limite de telas que o provedor informa (`max_connections` / `active_cons` do `player_api.php`) **costuma estar errado ou desatualizado** (ex.: plano com 3 telas e o servidor dizendo 2; "em uso" sempre 0).
- **Nunca bloquear, recusar ou desistir de tocar por causa desse número** — nem no site (`/api/tela` só conta, não recusa), nem no celular/PC (`mobile/app/player.tsx`), nem na TV (`PlayerScreen.brs`, `ContentScreen.brs`). Quem corta de verdade quando passa do limite é o próprio provedor.
- O número pode aparecer como **informação** (painel, "Não abriu" depois de todas as tentativas falharem), nunca como trava.

## Plataformas
- Mudar só a plataforma que o dono pediu (TV ≠ celular ≠ PC ≠ site). Se for código compartilhado (o app do PC usa as telas de `mobile/`), avisar antes.
