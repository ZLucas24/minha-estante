// Abre o programa de verdade (Electron) com uma pasta de teste e confere o que foi para o disco.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, existsSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const { _electron } = createRequire(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/')('playwright');
const dir = mkdtempSync(`${tmpdir()}/programa-`), pasta = `${dir}/Minha Estante`;
execFileSync('python3', ['test/amostras.py', dir]);
const copia = process.argv[2]; // cópia .leitor feita pela versão do navegador
const abrir = async () => {
  const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: ['--no-sandbox', `--user-data-dir=${dir}/perfil`, '.'], env: { ...process.env, LEITOR_PASTA: pasta } });
  const p = await app.firstWindow(); p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => { console.log('ERRO', e.message); process.exitCode = 1; });
  return { app, p };
};
const escolher = async (p, clicar, arquivo) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), clicar()]); await fc.setFiles(arquivo); };
const estante = () => JSON.parse(readFileSync(`${pasta}/estante.json`, 'utf8'));
const fechar = async (app) => { const fim = app.waitForEvent('close'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await fim; };

let { app, p } = await abrir();
await escolher(p, () => p.click('button:has-text("Adicionar PDF")'), copia ? copia.replace('c.leitor', 'dom.pdf') : `${dir}/dom.pdf`);
await p.click('[aria-label="Ler Dom Casmurro"]'); await p.waitForSelector('.pagina canvas');
await p.keyboard.press('ArrowRight'); await p.waitForSelector('.pagina[data-n="3"]');
await p.waitForTimeout(3300);
await p.click('text=Novo post-it'); await p.keyboard.type('Escrito na hora de fechar');
await fechar(app); // sem esperar: o texto precisa chegar ao disco
assert.deepEqual(readdirSync(`${pasta}/Livros`), ['Dom Casmurro.pdf']);
assert.equal(estante().marcas[0].texto, 'Escrito na hora de fechar');
assert.equal(estante().leituras[0].ate, 3);
console.log('ok   grava na pasta, até o post-it escrito ao fechar');

({ app, p } = await abrir());
await p.click('text=Continuar lendo'); await p.waitForSelector('.pagina[data-n="2"] canvas');
assert.equal(await p.inputValue('.postit textarea'), 'Escrito na hora de fechar');
await p.screenshot({ path: `${dir}/programa.png` });
console.log('ok   reabre no mesmo lugar, com o post-it');
assert.equal(await p.evaluate(() => typeof require + typeof process), 'undefinedundefined');
assert.equal(await p.evaluate(() => fetch('https://example.com').then(() => 'saiu', () => 'barrado')), 'barrado');
console.log('ok   a tela não acessa o computador nem a internet');

if (copia) {
  await p.click('text=Voltar à estante'); await p.click('text=Minha pasta'); await p.selectOption('dialog select', 'restaurar');
  await escolher(p, () => p.click('dialog >> text=Continuar'), copia);
  await p.waitForSelector('.aviso:has-text("Estante restaurada")'); await p.waitForSelector('.vaga');
  const e = estante();
  assert.equal(e.livros.length, new Set(e.livros.map((l) => l.impressao)).size, 'sem livro repetido');
  assert.ok(e.livros.length === 2 && e.livros.every((l) => existsSync(`${pasta}/Livros/${l.arquivo}`)));
  assert.ok(e.marcas.some((m) => m.texto === 'Reler amanhã') && e.marcas.every((m) => !m.livroId || e.livros.some((l) => l.id === m.livroId)));
  console.log('ok   traz a cópia do navegador sem repetir livros');
}
renameSync(`${pasta}/Livros/Dom Casmurro.pdf`, `${dir}/movido.pdf`);
await p.evaluate(() => { location.hash = 'estante'; }); await p.click('[aria-label="Ler Dom Casmurro"]');
await p.waitForSelector('.aviso:has-text("Não encontrei o PDF")');
console.log('ok   avisa quando o PDF saiu da pasta');
await fechar(app);
console.log('foto', `${dir}/programa.png`);
