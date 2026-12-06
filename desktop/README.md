# NexoTV para Windows

App Electron com as mesmas telas do app do celular (`mobile/`, export web do Expo).

- **Vídeo:** o próprio Chromium toca HLS, mp4 e mkv. O que ele não toca (`.ts`, som AC3/DTS, HEVC) abre no **mpv**, que vai junto no instalador. Ao fechar o mpv, o app guarda onde parou.
- **Atalhos no player:** espaço pausa · ←/→ 10 s (no canal: troca de canal) · ↑/↓ volume · roda do mouse volume · F ou duplo clique tela cheia · M mudo · N próximo episódio · Esc volta.
- **Janela:** F11 tela cheia · Ctrl + / Ctrl − / Ctrl 0 tamanho das letras.

## Gerar o instalador
GitHub → Actions → **App PC (Windows)** → Run workflow. O `.exe` sai em *Artifacts*.

## Rodar no próprio PC (desenvolvimento)
```
cd desktop
npm install
npm run web      # gera as telas em desktop/web
npm start
```
