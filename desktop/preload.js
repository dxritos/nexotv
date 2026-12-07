// Ponte mínima entre as telas e o Windows: tela cheia e o player completo (mpv). Nada mais é exposto.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexo', {
  desktop: true,
  telaCheia: (ligar) => ipcRenderer.invoke('tela-cheia', ligar),
  aoMudarTelaCheia: (cb) => { const f = (_e, v) => cb(!!v); ipcRenderer.on('tela-cheia', f); return () => ipcRenderer.removeListener('tela-cheia', f); },
  mpvDisponivel: () => ipcRenderer.invoke('mpv-disponivel'),
  mpv: (o) => ipcRenderer.invoke('mpv', o),
  versao: () => ipcRenderer.invoke('versao'),
  // downloads (desktop/baixar.js)
  dlPasta: () => ipcRenderer.invoke('dl-pasta'),
  dlIniciar: (o) => ipcRenderer.invoke('dl-iniciar', o),
  dlPausar: (id) => ipcRenderer.invoke('dl-pausar', id),
  dlCancelar: (id, destino) => ipcRenderer.invoke('dl-cancelar', id, destino),
  dlExiste: (destino) => ipcRenderer.invoke('dl-existe', destino),
  dlEspaco: () => ipcRenderer.invoke('dl-espaco'),
  aoEventoDownload: (cb) => { const f = (_e, ev) => cb(ev); ipcRenderer.on('dl-evento', f); return () => ipcRenderer.removeListener('dl-evento', f); },
  gpu: () => ipcRenderer.invoke('gpu'),
  modoVideo: () => ipcRenderer.invoke('modo-video'),
  definirModoVideo: (m) => ipcRenderer.invoke('definir-modo-video', m),
  atualizacaoPendente: () => ipcRenderer.invoke('atualizacao-pendente'),
  procurarAtualizacao: () => ipcRenderer.invoke('procurar-atualizacao'),
  aoAtualizacaoPronta: (cb) => { const f = () => cb(); ipcRenderer.on('atualizacao-pronta', f); return () => ipcRenderer.removeListener('atualizacao-pronta', f); },
  aplicarAtualizacao: () => ipcRenderer.invoke('aplicar-atualizacao'),
});
