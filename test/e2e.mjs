// Abre dist/leitor.html direto do disco, como a pessoa faria, e usa o app.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const { chromium } = createRequire(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/')('playwright');
const dir = mkdtempSync(`${tmpdir()}/leitor-`), fotos = `${dir}/fotos`; mkdirSync(fotos);
execFileSync('python3', ['test/amostras.py', dir]);
const url = 'file://' + process.cwd() + '/dist/leitor.html';
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true });
const p = await ctx.newPage();
const erros = [];
const vigiar = (pg) => { pg.on('pageerror', (e) => erros.push(`${e.name} ${e.message} ${(e.stack ?? '').slice(0, 500)}`)); pg.on('console', (m) => m.type() === 'error' && !/InvalidPDF/.test(m.text()) && erros.push(m.text())); };
vigiar(p);
const foto = (n) => p.screenshot({ path: `${fotos}/${n}.png` });
const passo = async (nome, fn) => { try { await fn(); console.log('ok  ', nome); } catch (e) { console.log('FALHOU', nome, '\n', e.message.slice(0, 600)); process.exitCode = 1; await foto('falha-' + nome.replace(/\W+/g, '-')).catch(() => {}); } };
const pagina = (n) => p.waitForSelector(`.pagina[data-n="${n}"] canvas`, { timeout: 8000 });
const cor = (fx, fy, n) => p.evaluate(([fx, fy, n]) => { const c = document.querySelector(`.pagina[data-n="${n}"] canvas`); return [...c.getContext('2d').getImageData(c.width * fx, c.height * fy, 1, 1).data].slice(0, 3); }, [fx, fy, n]);
p.setDefaultTimeout(8000);
await p.goto(url);
const importar = async (pg, arquivos) => { const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('button:has-text("PDF")')]); await fc.setFiles(arquivos.map((a) => `${dir}/${a}`)); };

await passo('estante vazia e importação, com arquivo quebrado avisado', async () => {
  await p.waitForSelector('.vazia'); await foto('01-vazia');
  await importar(p, ['dom.pdf', 'escaneado_antigo.pdf', 'quebrado.pdf']);
  await p.waitForSelector('.vaga');
  assert.equal(await p.locator('.vaga').count(), 2);
  assert.match(await p.textContent('#avisos'), /2 livros entraram.*quebrado\.pdf/);
  await foto('02-estante');
});
await passo('livro repetido não entra de novo', async () => {
  await importar(p, ['dom.pdf']);
  await p.waitForSelector('.aviso:has-text("já está na estante")');
  assert.equal(await p.locator('.vaga').count(), 2);
});
await passo('abre, vira a página e aplica os temas na página', async () => {
  await p.click('[aria-label="Ler Dom Casmurro"]'); await pagina(1);
  assert.ok((await cor(0.02, 0.98, 1))[2] < 100, 'capa mantém a cor');
  await p.keyboard.press('ArrowRight'); await pagina(2); await pagina(3);
  assert.deepEqual(await cor(0.02, 0.98, 2), [243, 230, 202]);
  await p.click('[data-t=preto]'); await p.waitForTimeout(700);
  assert.ok((await cor(0.02, 0.98, 2)).every((v) => v < 20));
});
await passo('foto fica como é e esquema branco escurece', async () => {
  await p.keyboard.press('ArrowRight'); await pagina(4); await pagina(5);
  const f = await cor(0.5, 0.75, 4), e = await cor(0.2, 0.6, 5);
  assert.ok(f[2] > 90 && f[2] > f[0], `foto ${f}`); assert.ok(e.every((v) => v < 40), `esquema ${e}`);
  await foto('03-preto');
});
await passo('sumário e busca levam à página certa', async () => {
  await p.click('.base >> text=Sumário'); await p.click('.sumario button:has-text("Capítulo 3")'); await pagina(8);
  await p.click('.base >> text=Buscar'); await p.fill('#busca', 'JABUTICABA'); await p.keyboard.press('Enter');
  await p.click('.lista button:has-text("Página 7")'); await pagina(7); await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => CSS.highlights.get('busca')?.size), 1);
  await foto('04-busca'); await p.click('[aria-label="Fechar painel"]');
});
await passo('post-it, marcador e observação em um trecho', async () => {
  await p.waitForTimeout(600);
  await p.click('text=Novo post-it'); await p.keyboard.type('Reler amanhã');
  const a = await p.locator('.alca').boundingBox();
  await p.mouse.move(a.x + 40, a.y + 8); await p.mouse.down(); await p.mouse.move(a.x + 90, a.y + 160, { steps: 5 }); await p.mouse.up();
  const d = await p.locator('.alca').boundingBox(); assert.ok(d.y - a.y > 100, 'arrastou');
  await p.click('text=Marcar página'); await p.waitForSelector('.fita');
  const l = await p.locator('.pagina[data-n="6"] .textLayer span').nth(2).boundingBox();
  await p.mouse.move(l.x + 3, l.y + 6); await p.mouse.down(); await p.mouse.move(l.x + 180, l.y + 6, { steps: 6 }); await p.mouse.up();
  await p.click('.base >> text=Observação'); await p.fill('dialog textarea', 'Começo do trem'); await p.click('dialog >> text=Salvar');
  await p.waitForSelector('.grifo', { state: 'attached' });
  await p.click('.base >> text=Marcas'); await p.waitForTimeout(700);
  assert.equal(await p.locator('.marcas-lista li').count(), 3);
  await foto('05-marcas');
});
await passo('histórico conta só depois de 3 segundos', async () => {
  await p.waitForTimeout(3300);
  await p.click('text=Voltar à estante'); await p.waitForSelector('.vaga'); await foto('06-estante-preto');
  await p.click('nav >> text=Histórico');
  assert.match(await p.textContent('.dia'), /Hoje.*Dom Casmurro.*página/); await foto('07-historico');
});
await passo('Mural mostra o post-it, aceita um solto e leva à página', async () => {
  await p.click('nav >> text=Mural'); assert.match(await p.textContent('.cortica'), /Reler amanhã.*p\.\s7/);
  await p.click('text=Novo post-it'); await p.fill('dialog textarea', 'Comprar Iracema'); await p.selectOption('dialog select >> nth=0', 'azul'); await p.click('dialog >> text=Salvar');
  await p.waitForSelector('.nota-mural >> nth=1'); await p.click('[data-t=sepia]'); await foto('08-mural');
  await p.click('.nota-mural a'); await pagina(7); await p.waitForSelector('.postit');
});
await passo('continua onde parou depois de recarregar', async () => {
  await p.goto(url); await p.reload(); await p.click('text=Continuar lendo'); await pagina(6);
  assert.equal(await p.inputValue('.postit textarea'), 'Reler amanhã'); await foto('09-sepia');
});
await passo('zoom, uma página e troca para livro escaneado', async () => {
  const antes = (await p.locator('.pagina').first().boundingBox()).height;
  await p.click('[aria-label=Aumentar]'); await p.waitForTimeout(800);
  assert.ok((await p.locator('.pagina').first().boundingBox()).height > antes * 1.2);
  await p.click('text=Uma página'); await p.waitForTimeout(800); assert.equal(await p.locator('.pagina').count(), 1);
  await p.click('text=Duas páginas');
  await p.click('text=Voltar à estante'); await p.click('[aria-label="Ler escaneado antigo"]'); await pagina(1);
  await p.click('[data-t=cinza]'); await p.waitForTimeout(700); assert.ok((await cor(0.03, 0.03, 1)).every((v) => v < 90)); await foto('10-escaneado');
  await p.click('.base >> text=Buscar'); await p.fill('#busca', 'livro'); await p.keyboard.press('Enter'); await p.waitForSelector('text=Este PDF é escaneado');
});
await passo('Ctrl com a roda dá zoom no ponto do mouse', async () => {
  await p.click('text=Voltar à estante'); await p.click('[aria-label="Ler Dom Casmurro"]'); await p.waitForSelector('.pagina canvas'); await p.waitForTimeout(500);
  await p.fill('#pagina', '2'); await p.keyboard.press('Enter'); await pagina(3); await p.waitForTimeout(500);
  const ponto = () => p.evaluate(() => { const r = document.querySelector('.pagina[data-n="3"] .textLayer span:nth-of-type(8)').getBoundingClientRect(); return [r.left, r.top + r.height / 2, r.width]; });
  const [x, y, l] = await ponto(); await p.mouse.move(x, y);
  await p.keyboard.down('Control'); for (let i = 0; i < 6; i++) await p.mouse.wheel(0, -100); await p.keyboard.up('Control');
  await p.waitForTimeout(100); const vivo = await ponto();
  await p.waitForTimeout(900); const fim = await ponto(); await foto('13-zoom');
  assert.ok(vivo[2] / l > 1.8, `ampliou ${vivo[2] / l}`);
  for (const q of [vivo, fim]) assert.ok(Math.abs(q[0] - x) < 6 && Math.abs(q[1] - y) < 6, `ponto saiu do lugar: ${[x, y]} -> ${q}`);
  const c = await p.evaluate(() => { const c = document.querySelector('.pagina canvas'); return c.width / c.clientWidth; }); assert.ok(c >= 1.2, `nitidez ${c}`);
  await p.keyboard.press('Control+0'); await p.waitForTimeout(600); assert.equal(await p.textContent('.base button[title^="Voltar a caber"]'), '100%');
});
await passo('pinça com dois dedos, sem ampliar o resto da tela', async () => {
  const c3 = await b.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const t = await c3.newPage(); vigiar(t); t.setDefaultTimeout(8000); await t.goto(url); await importar(t, ['dom.pdf']);
  await t.tap('.livro'); await t.waitForSelector('.pagina canvas'); await t.waitForTimeout(600);
  const cdp = await c3.newCDPSession(t), largura = () => t.evaluate(() => document.querySelector('.pagina').getBoundingClientRect().width);
  const dedos = (tipo, d) => cdp.send('Input.dispatchTouchEvent', { type: tipo, touchPoints: d ? [{ x: 400 - d, y: 550, id: 0 }, { x: 400 + d, y: 550, id: 1 }] : [] });
  const antes = await largura();
  await dedos('touchStart', 60); for (let d = 70; d <= 120; d += 10) await dedos('touchMove', d); await dedos('touchEnd');
  await t.waitForTimeout(900); const r = (await largura()) / antes; await t.screenshot({ path: `${fotos}/14-pinca.png` });
  assert.ok(r > 1.7 && r < 2.2, `ampliou ${r}`); assert.equal(await t.evaluate(() => visualViewport.scale), 1);
  await dedos('touchStart', 120); for (let d = 110; d >= 60; d -= 10) await dedos('touchMove', d); await dedos('touchEnd');
  await t.waitForTimeout(700); assert.ok(Math.abs((await largura()) / antes - 1) < 0.15);
  await c3.close();
});
await passo('cópia de segurança restaura tudo em outro navegador', async () => {
  await p.click('text=Voltar à estante'); await p.click('text=Cópia de segurança');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('dialog >> text=Continuar')]);
  await dl.saveAs(`${dir}/c.leitor`);
  const p2 = await (await b.newContext()).newPage(); vigiar(p2); p2.setDefaultTimeout(8000);
  await p2.goto(url); await p2.click('text=Cópia de segurança'); await p2.selectOption('dialog select', 'restaurar');
  const [fc] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('dialog >> text=Continuar')]); await fc.setFiles(`${dir}/c.leitor`);
  await p2.waitForSelector('.vaga >> nth=1'); await p2.click('nav >> text=Mural'); await p2.waitForSelector('.nota-mural >> nth=1'); assert.equal(await p2.locator('.nota-mural').count(), 2);
  await p2.click('.nota-mural a'); await p2.waitForSelector('.pagina canvas');
});
await passo('remover livro pede confirmação', async () => {
  await p.click('[aria-label="Opções de escaneado antigo"]'); await p.selectOption('dialog select', 'remover'); await p.click('dialog >> text=Salvar');
  await p.click('dialog >> text="Remover"'); await p.waitForFunction(() => document.querySelectorAll('.vaga').length === 1);
});
await passo('tela estreita sem rolagem lateral', async () => {
  await p.setViewportSize({ width: 400, height: 800 }); await p.waitForTimeout(300);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await foto('11-estreita');
  await p.click('[aria-label="Ler Dom Casmurro"]'); await p.waitForSelector('.pagina canvas'); await foto('12-estreita-leitura');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
await passo('nenhum erro no console', async () => assert.deepEqual(erros, []));
console.log('fotos em', fotos);
await b.close();
