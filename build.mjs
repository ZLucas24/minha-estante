// Gera dist/leitor.html (um único arquivo, sem nada carregado da internet) e dist/site (celular e tablet).
import { build } from 'esbuild';
import { cp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const comum = { bundle: true, minify: true, write: false, target: ['chrome115', 'firefox115', 'safari17'], logLevel: 'error' };
const texto = async (opcoes) => (await build({ ...comum, ...opcoes })).outputFiles[0].text;

const worker = await texto({
  entryPoints: ['node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'],
  format: 'iife', define: { 'import.meta.url': '""' }, external: ['module', 'fs', 'path', 'url'],
});
const js = await texto({
  entryPoints: ['src/app.js'], format: 'iife',
  define: { 'import.meta.url': '""' }, external: ['module', 'fs', 'path', 'url', 'canvas'],
  plugins: [{
    name: 'worker-embutido',
    setup(b) {
      b.onResolve({ filter: /^pdf-worker-texto$/ }, () => ({ path: 'w', namespace: 'w' }));
      b.onLoad({ filter: /.*/, namespace: 'w' }, () => ({ contents: worker, loader: 'text' }));
    },
  }],
});
const css = await texto({ entryPoints: ['src/estilo.css'], loader: { '.woff2': 'dataurl' } });
const base = await readFile('src/index.html', 'utf8');
const seguro = js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const montar = (pagina, codigo) => pagina.replace('/*CSS*/', () => css).replace('/*JS*/', () => codigo);
await rm('dist', { recursive: true, force: true });
await mkdir('dist/site', { recursive: true });
await writeFile('dist/leitor.html', montar(base, seguro));

// Site instalável (celular e tablet): a mesma página, mais a entrada no Google e o uso sem internet.
const { web } = JSON.parse(await readFile('google.json', 'utf8'));
const cabeca = `<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icone-192.png"><meta name="theme-color" content="#e3d1ae"><meta name="description" content="Estante virtual e leitor de livros em PDF">\n</head>`;
const troca = (t, de, para) => { if (!t.includes(de)) throw new Error(`não achei ${de}`); return t.replace(de, () => para); };
let site = troca(base, '</head>', cabeca);
site = troca(site, "script-src 'unsafe-inline'", "script-src https://accounts.google.com/gsi/client 'unsafe-inline'");
site = troca(site, 'connect-src blob: data:', "connect-src blob: data: https://www.googleapis.com https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; manifest-src 'self'");
site = troca(site, "style-src 'unsafe-inline'", "style-src 'unsafe-inline' https://accounts.google.com/gsi/style");
site = troca(site, 'img-src blob: data:', "img-src 'self' blob: data:");
site = troca(site, 'worker-src blob:', "worker-src 'self' blob:");
site = montar(site, `globalThis.CLIENTE_WEB=${JSON.stringify(web)};${seguro}`);
await writeFile('dist/site/index.html', site);
const versao = createHash('sha256').update(site).update(await readFile('site/manifest.webmanifest')).digest('hex').slice(0, 12);
await cp('site', 'dist/site', { recursive: true });
await writeFile('dist/site/sw.js', (await readFile('site/sw.js', 'utf8')).replace('/*VERSAO*/', versao));
console.log('dist/leitor.html e dist/site', Math.round(site.length / 1024), 'KB, versão', versao);
