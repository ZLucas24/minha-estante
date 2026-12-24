import { banco, pc, proteger } from './banco.js';
import { h, avisar, aplicarTema, lembrar } from './tela.js';
import { mostrarEstante, importar } from './estante.js';
import { mostrarMural } from './mural.js';
import { mostrarHistorico } from './historico.js';
import { abrirLeitor } from './leitor.js';
import { comecar, explicar } from './sincronia.js';

const app = document.getElementById('app');
aplicarTema(lembrar('tema', 'sepia'));
let sair = null, vez = 0;

async function rota(mesmaTela = false) {
  const minha = ++vez;
  const [nome, id, pagina] = location.hash.slice(1).split('/');
  sair?.();
  sair = null;
  // Cada tela desenha na própria caixa: se a pessoa já saiu dela, a caixa não aparece.
  const caixa = h('div', { class: nome === 'livro' ? 'vista leitura' : 'vista' });
  try {
    if (nome === 'livro') {
      app.replaceChildren(h('p', { class: 'espera' }, 'Abrindo o livro…'));
      const fechar = await abrirLeitor(caixa, id, Number(pagina) || null);
      if (minha !== vez) return fechar();
      sair = fechar;
    } else if (nome === 'mural') await mostrarMural(caixa);
    else if (nome === 'historico') await mostrarHistorico(caixa);
    else await mostrarEstante(caixa);
    if (minha !== vez) return;
    app.replaceChildren(caixa);
    if (mesmaTela !== true) scrollTo(0, 0);
    caixa.dispatchEvent(new Event('pronta'));
  } catch (e) {
    if (minha !== vez) return;
    console.error(e?.name, e?.message);
    if (nome === 'livro') {
      avisar(e?.motivo ? explicar(e) : /ENOENT/.test(e?.message) ? 'Não encontrei o PDF deste livro na pasta Livros da sua estante.' : 'Não consegui abrir este livro.');
      location.hash = 'estante';
    } else app.replaceChildren(h('p', { class: 'espera' }, pc ? 'Não consegui ler a pasta da sua estante. Feche o programa e abra de novo.' : 'Este navegador não deixou guardar os livros. Abra fora do modo anônimo, no Chrome, Edge ou Firefox.'));
  }
}
addEventListener('hashchange', () => rota());

addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  if (await importar([...e.dataTransfer.files])) location.hash === '#estante' ? rota() : (location.hash = 'estante');
});
addEventListener('estante-mudou', () => rota());
// Chegou algo de outro aparelho: redesenha a tela, menos se a pessoa está escrevendo. O leitor cuida de si.
let esperandoTela;
addEventListener('sincronizou', function redesenhar() {
  clearTimeout(esperandoTela);
  if (location.hash.startsWith('#livro/')) return;
  const ocupada = document.querySelector('dialog[open]') || document.activeElement?.matches('input,textarea,select');
  esperandoTela = setTimeout(ocupada ? redesenhar : () => { if (!location.hash.startsWith('#livro/')) rota(true); }, ocupada ? 3000 : 200);
});
proteger();
// No programa, espera a tela gravar o que estava sendo escrito antes de fechar.
pc?.aoFechar(async () => { document.activeElement?.blur?.(); await new Promise((ok) => setTimeout(ok, 50)); });
pc?.inicio().then(({ aviso }) => aviso && avisar(aviso));
comecar();
rota();
if (globalThis.CLIENTE_WEB !== undefined && !pc && location.protocol.startsWith('http')) navigator.serviceWorker?.register('sw.js').catch(() => {});
