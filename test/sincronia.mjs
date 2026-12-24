// Computador (programa de verdade) e tablet (site instalável no Chrome) trocando a estante por um Google de mentira.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { googleDeMentira } from './google-de-mentira.mjs';
const { _electron, chromium } = createRequire(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/')('playwright');
const dir = mkdtempSync(`${tmpdir()}/sinc-`), pasta = `${dir}/Minha Estante`;
execFileSync('python3', ['test/amostras.py', dir]);
const google = await googleDeMentira(), erros = [];
const passo = async (nome, fn) => { try { await fn(); console.log('ok  ', nome); } catch (e) { console.log('FALHOU', nome, '\n', e.message.slice(0, 700)); process.exitCode = 1; await t?.screenshot({ path: `${dir}/falha.png` }).catch(() => {}); await p?.screenshot({ path: `${dir}/falha-pc.png` }).catch(() => {}); } };
const estante = () => JSON.parse(readFileSync(`${pasta}/estante.json`, 'utf8'));
const ate = async (f, ms = 15000) => { const fim = Date.now() + ms; let r; while (!(r = await f())) { if (Date.now() > fim) throw new Error(`demorou: ${f}`); await new Promise((ok) => setTimeout(ok, 100)); } return r; };
let app, p, t, tablet;

const abrirPc = async () => {
  app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: ['--no-sandbox', `--user-data-dir=${dir}/perfil`, '.'], env: { ...process.env, LEITOR_PASTA: pasta, LEITOR_GOOGLE: google.endereco } });
  p = await app.firstWindow(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => erros.push(`pc ${e.message}`));
};
// O site, servido como no endereço público.
const tipos = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
let noAr = true;
const web = http.createServer((req, res) => {
  const arq = `dist/site${new URL(req.url, 'http://x').pathname}`.replace(/\/$/, '/index.html');
  if (!noAr) return req.socket.destroy();
  if (!existsSync(arq)) { res.writeHead(404).end(); return; }
  let c = readFileSync(arq); if (arq.endsWith('index.html')) c = c.toString().replace(/globalThis\.CLIENTE_WEB="[^"]*"/, 'globalThis.CLIENTE_WEB="cliente-teste"');
  res.writeHead(200, { 'Content-Type': tipos[arq.split('.').pop()] }).end(c);
});
await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
const site = `http://localhost:${web.address().port}/`;
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const cors = (req) => ({ 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'location' });
const novoAparelho = async (opcoes) => {
  const ctx = await b.newContext({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, ...opcoes });
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,revoke(){},initTokenClient:(c)=>({requestAccessToken(){window.pedidos=(window.pedidos||0)+1;window.gesto=navigator.userActivation.isActive;setTimeout(()=>c.callback({access_token:'token-site',expires_in:window.vence??3600}),50)}})}}}` }));
  await ctx.route('https://www.googleapis.com/**', async (r) => {
    const q = r.request();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors() });
    if (q.url().includes('/about')) return r.fulfill({ headers: cors(), contentType: 'application/json', body: '{"user":{"emailAddress":"teste@exemplo.com"}}' });
    if (q.headers().authorization !== 'Bearer token-site') return r.fulfill({ status: 401, headers: cors(), body: '{}' });
    const x = google.drive.responder(q.url(), q.method(), q.postDataBuffer() ?? Buffer.alloc(0));
    return r.fulfill({ status: x.status, headers: { ...cors(), ...(x.sessao && { location: x.sessao }) }, body: x.corpo });
  });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  pg.on('pageerror', (e) => erros.push(`site ${e.message}`)); pg.on('console', (m) => m.type() === 'error' && !/ERR_INTERNET|ERR_FAILED|Failed to load/.test(m.text()) && erros.push(`site ${m.text()}`));
  await pg.goto(site);
  return { ctx, pg };
};
const sincPc = () => p.evaluate(() => dispatchEvent(new Event('online')));

await passo('o computador entra no Google e envia livro, capa e anotações', async () => {
  await abrirPc();
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('button:has-text("Adicionar PDF")')]); await fc.setFiles([`${dir}/dom.pdf`, `${dir}/escaneado_antigo.pdf`]);
  await p.waitForSelector('.vaga >> nth=1');
  await p.click('text=Ler em outros aparelhos'); await p.click('dialog >> text=Entrar com o Google');
  await p.waitForSelector('.sincronia >> text=Sincronizado', { timeout: 15000 });
  assert.equal(google.drive.vivos('livro').length, 2); assert.equal(google.drive.vivos('capa').length, 2);
  assert.ok(google.tokens[0].code === 'certo' && google.tokens[0].code_verifier.length >= 43);
  assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes('token-pc'), 'a tela não vê a autorização');
  await p.click('[aria-label="Ler Dom Casmurro"]'); await p.waitForSelector('.pagina canvas');
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.waitForSelector('.pagina[data-n="4"] canvas');
  await p.click('text=Novo post-it'); await p.keyboard.type('Escrito no computador'); await p.click('text=Voltar à estante');
  await ate(() => google.drive.vivos('estado').some((f) => f.corpo.includes('Escrito no computador')));
});
await passo('o tablet entra e recebe tudo, na página certa', async () => {
  ({ ctx: tablet, pg: t } = await novoAparelho({ viewport: { width: 800, height: 1280 } }));
  await t.waitForSelector('.vazia'); await t.tap('text=Ler em outros aparelhos'); await t.screenshot({ path: `${dir}/t0-convite.png` }); await t.tap('dialog >> text=Entrar com o Google');
  await t.waitForSelector('.vaga >> nth=1'); await t.waitForSelector('.sincronia >> text=Sincronizado', { timeout: 15000 });
  assert.equal(await t.evaluate(() => window.gesto), true, 'a janela do Google abre a partir do toque');
  await t.waitForSelector('.livro img'); await t.screenshot({ path: `${dir}/t1-estante.png` });
  await t.tap('text=Continuar lendo'); await t.waitForSelector('.pagina[data-n="4"] canvas');
  await t.waitForTimeout(600); await t.screenshot({ path: `${dir}/t2-leitura.png` }); await t.touchscreen.tap(700, 1100);
  await t.waitForSelector('.pagina[data-n="5"] .postit'); assert.equal(await t.inputValue('.postit textarea'), 'Escrito no computador');
});
const deslizar = async (de, para) => { const c = await tablet.newCDPSession(t), e = (type, x) => c.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y: 600 }] : [] }); await e('touchStart', de); for (let i = 1; i <= 5; i++) await e('touchMove', de + ((para - de) * i) / 5); await e('touchEnd'); };
const verControles = async () => { await t.touchscreen.tap(t.viewportSize().width / 2, t.viewportSize().height * 0.6); await t.waitForSelector('.controles'); await t.waitForTimeout(250); };
await passo('o que o tablet lê e anota aparece no computador aberto', async () => {
  await deslizar(600, 200); await t.waitForSelector('.pagina[data-n="6"] canvas'); await deslizar(200, 600); await t.waitForSelector('.pagina[data-n="5"] canvas');
  await t.touchscreen.tap(700, 1100); await t.waitForSelector('.pagina[data-n="6"] canvas');
  await verControles(); await t.screenshot({ path: `${dir}/t4-controles.png` }); await t.tap('text=Marcar página'); await t.waitForSelector('.fita');
  await ate(() => google.drive.vivos('estado').some((f) => f.corpo.includes('"marcador"')));
  const noTablet = await t.evaluate(() => Number(location.hash.split('/')[2]));
  await sincPc(); await ate(() => estante().marcas.length === 2);
  assert.equal(estante().livros.find((l) => l.titulo === 'Dom Casmurro').pagina, noTablet);
  await p.waitForSelector(`.continuar >> text=página ${noTablet}`);
});
await passo('com o livro aberto nos dois, oferece ir para a página do outro', async () => {
  await p.click('text=Continuar lendo'); await p.waitForSelector('.pagina canvas'); await p.keyboard.press('End'); await p.waitForTimeout(300);
  await ate(() => google.drive.vivos('estado').some((f) => /"terminado":true/.test(f.corpo)) || estante().livros.some((l) => l.terminado), 15000);
  await sincPc(); await p.waitForTimeout(1500);
  await t.evaluate(() => dispatchEvent(new Event('online'))); await t.waitForSelector('.aviso:has-text("em outro aparelho")');
  await t.screenshot({ path: `${dir}/t3-aviso.png` }); await t.tap('.aviso button');
  await t.waitForFunction(() => Number(location.hash.split('/')[2]) >= 8);
});
await passo('sem internet: abre, lê e anota; ao voltar, envia', async () => {
  await t.evaluate(() => navigator.serviceWorker.ready); await t.waitForTimeout(500);
  noAr = false; await tablet.setOffline(true);
  await t.goto(site); await t.waitForSelector('.vaga >> nth=1');
  await t.tap('[aria-label="Ler Dom Casmurro"]'); await t.waitForSelector('.pagina canvas');
  await verControles(); await t.tap('text=Novo post-it'); await t.keyboard.type('Escrito no avião'); await t.touchscreen.tap(400, 1200); await verControles(); await t.tap('text=Voltar à estante'); await t.waitForSelector('.vaga');
  noAr = true; await tablet.setOffline(false);
  await ate(() => google.drive.vivos('estado').some((f) => f.corpo.includes('Escrito no avião')));
  await sincPc(); await ate(() => estante().marcas.some((m) => m.texto === 'Escrito no avião'));
});
await passo('autorização vencida vira um toque, sem perder nada', async () => {
  await t.evaluate(() => { const c = JSON.parse(localStorage.getItem('leitor.google')); localStorage.setItem('leitor.google', JSON.stringify({ ...c, venceEm: 1 })); });
  await t.reload(); await t.waitForSelector('.vaga'); await t.tap('text=Toque para sincronizar'); await t.waitForSelector('.sincronia >> text=Sincronizado', { timeout: 15000 });
});
await passo('remover no tablet remove no computador e na pasta do Drive', async () => {
  await t.tap('[aria-label="Opções de escaneado antigo"]'); await t.selectOption('dialog select', 'remover'); await t.tap('dialog >> text=Salvar'); await t.tap('dialog >> text="Remover"');
  await ate(() => google.drive.vivos('livro').length === 1);
  await sincPc(); await ate(() => estante().livros.length === 1); assert.ok(!existsSync(`${pasta}/Livros/escaneado antigo.pdf`));
});
await passo('o computador lembra da conta ao reabrir', async () => {
  const fim = app.waitForEvent('close'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await fim;
  await abrirPc(); await p.waitForSelector('.sincronia >> text=Sincronizado', { timeout: 15000 });
  await p.screenshot({ path: `${dir}/pc.png` });
});
await passo('celular: telas estreitas', async () => {
  const { pg } = await novoAparelho({ viewport: { width: 390, height: 800 } }); t = pg;
  await t.tap('text=Ler em outros aparelhos'); await t.tap('dialog >> text=Entrar com o Google'); await t.waitForSelector('.vaga img'); await t.waitForSelector('.sincronia >> text=Sincronizado');
  await t.screenshot({ path: `${dir}/c1-estante.png` }); await t.tap('.livro'); await t.waitForSelector('.pagina canvas'); await t.waitForTimeout(600); await t.screenshot({ path: `${dir}/c2-leitura.png` }); await verControles(); await t.screenshot({ path: `${dir}/c5-controles.png` });
  await t.tap('.base >> text=Buscar'); await t.fill('#busca', 'jabuticaba'); await t.keyboard.press('Enter'); await t.tap('.lista button >> nth=0'); await t.waitForSelector('.painel', { state: 'hidden' }); await t.waitForFunction(() => CSS.highlights.get('busca')?.size > 0); await verControles();
  assert.ok(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await t.tap('text=Voltar à estante'); await t.tap('nav >> text=Mural'); await t.waitForSelector('.nota-mural'); await t.screenshot({ path: `${dir}/c3-mural.png` });
  await t.tap('nav >> text=Histórico'); await t.waitForSelector('.dia'); await t.screenshot({ path: `${dir}/c4-historico.png` });
});
await passo('nenhum erro nas telas', async () => assert.deepEqual(erros, []));
console.log('fotos em', dir);
await app.close().catch(() => {}); await b.close(); web.close(); google.fechar(); process.exit();
