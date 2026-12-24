const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Armazem } = require('./armazem.cjs');
const { Conta } = require('./conta.cjs');
const google = { ...require('../google.json'), segredo: require('../google-segredo.json').desktop };

// LEITOR_PASTA serve aos testes, para não mexer na estante de verdade.
const pasta = process.env.LEITOR_PASTA || path.join(app.getPath('documents'), 'Minha Estante');
const tela = path.join(__dirname, '..', 'dist', 'leitor.html');
let janela, armazem, conta;

const lugar = () => path.join(app.getPath('userData'), 'janela.json');
const lerJanela = () => { try { return JSON.parse(fs.readFileSync(lugar(), 'utf8')); } catch { return {}; } };

function abrirJanela() {
  const { largura = 1360, altura = 880, cheia = false } = lerJanela();
  janela = new BrowserWindow({
    width: largura, height: altura, minWidth: 420, minHeight: 520, show: false, backgroundColor: '#e3d1ae', title: 'Minha Estante',
    webPreferences: { preload: path.join(__dirname, 'ponte.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  if (cheia) janela.maximize();
  janela.once('ready-to-show', () => janela.show());
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', (e) => e.preventDefault());
  let liberada = false;
  janela.on('close', (e) => {
    if (liberada) return;
    e.preventDefault();
    if (janela.fechando) return;
    janela.fechando = true;
    const { width, height } = janela.getNormalBounds();
    try { fs.writeFileSync(lugar(), JSON.stringify({ largura: width, altura: height, cheia: janela.isMaximized() })); } catch { /* só preferência */ }
    // Dá à tela a chance de gravar um post-it que ainda está sendo escrito.
    const fim = async () => {
      if (liberada) return;
      liberada = true;
      try { await armazem.terminar(); } catch (erro) { dialog.showErrorBox('Não consegui salvar', `As últimas mudanças podem não ter sido gravadas em ${pasta}.\n\n${erro.message}`); }
      janela.destroy();
    };
    ipcMain.once('pode-fechar', fim);
    setTimeout(fim, 2000);
    janela.webContents.send('fechar');
  });
  janela.loadFile(tela);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (janela?.isMinimized()) janela.restore(); janela?.focus(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_c, tipo, ok) => ok(tipo === 'fullscreen'));
    // A tela não usa a internet: qualquer pedido dela para fora é barrado. Só a sincronização sai, por desktop/conta.cjs.
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, ok) => ok({ cancel: true }));
    try {
      armazem = await new Armazem(pasta, { descartar: (p) => shell.trashItem(p) }).abrir();
    } catch (e) {
      dialog.showErrorBox('Não consegui abrir sua estante', `Pasta: ${pasta}\n\n${e.message}`);
      return app.quit();
    }
    // Só fora do instalador, para os testes: troca o Google por um de mentira.
    const deTeste = !app.isPackaged && process.env.LEITOR_GOOGLE;
    if (deTeste) safeStorage.setUsePlainTextEncryption?.(true); // a máquina de testes não tem o cofre do Windows
    conta = await new Conta({
      arquivo: path.join(app.getPath('userData'), 'google.bin'), cofre: safeStorage, abrirNavegador: (u) => deTeste ? fetch(`${deTeste}/entrar?volta=${encodeURIComponent(u)}`) : shell.openExternal(u),
      cliente: deTeste ? 'teste' : google.desktop, segredo: google.segredo, ...(deTeste && { buscar: (u, o) => fetch(`${deTeste}/?u=${encodeURIComponent(u)}`, o) }),
    }).abrir();
    const acoes = {
      listar: (n) => armazem.listar(n), buscar: (n, id) => armazem.buscar(n, id), salvar: (n, x) => armazem.salvar(n, x), apagar: (n, id) => armazem.apagar(n, id),
      salvarLivro: (l, p, c) => armazem.salvarLivro(l, p, c), apagarLivro: (id) => armazem.apagarLivro(id),
      pdf: (id) => armazem.pdf(id), capa: (id) => armazem.capa(id), abrirPasta: () => shell.openPath(pasta), inicio: () => ({ pasta, aviso: armazem.aviso }),
      aplicar: (r) => armazem.aplicar(r), receber: (id, x) => armazem.receber(id, x),
      conta: async (acao) => { if (!['situacao', 'entrar', 'sair'].includes(acao)) throw new Error('ação recusada'); const r = await conta[acao](); if (acao === 'entrar') janela.focus(); return r; },
      pedir: (p) => conta.pedir(p),
    };
    for (const [nome, fazer] of Object.entries(acoes)) {
      ipcMain.handle(`estante:${nome}`, (e, ...args) => {
        if (e.senderFrame !== janela.webContents.mainFrame) throw new Error('origem recusada');
        return fazer(...args);
      });
    }
    abrirJanela();
  });
}
