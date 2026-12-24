// Única passagem entre a tela e o computador: só estas ações, nada mais.
const { contextBridge, ipcRenderer } = require('electron');
const acao = (nome) => (...args) => ipcRenderer.invoke(`estante:${nome}`, ...args);
contextBridge.exposeInMainWorld('estante', {
  ...Object.fromEntries(['listar', 'buscar', 'salvar', 'apagar', 'salvarLivro', 'apagarLivro', 'pdf', 'capa', 'aplicar', 'receber', 'abrirPasta', 'inicio', 'conta', 'pedir'].map((n) => [n, acao(n)])),
  aoFechar: (fazer) => ipcRenderer.on('fechar', async () => { try { await fazer(); } finally { ipcRenderer.send('pode-fechar'); } }),
});
