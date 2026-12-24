import { banco } from './banco.js';
import { h } from './tela.js';
import { cabecalho } from './cabecalho.js';
import { rotuloDia, textoLeitura } from './logica.js';
import { enderecoCapa } from './estante.js';

export async function mostrarHistorico(caixa) {
  const [livros, leituras] = await Promise.all([banco.listar('livros'), banco.listar('leituras')]);
  const porId = new Map(livros.map((l) => [l.id, l]));
  const dias = new Map();
  for (const r of leituras.filter((x) => porId.has(x.livroId)).sort((a, b) => b.dia.localeCompare(a.dia) || b.em - a.em)) {
    if (!dias.has(r.dia)) dias.set(r.dia, []);
    dias.get(r.dia).push(r);
  }
  caixa.append(cabecalho('historico'), h('main', { class: 'miolo' }, h('h1', {}, 'Histórico de leitura'),
    dias.size ? [...dias].map(([dia, itens]) => h('section', { class: 'dia' }, h('h2', {}, rotuloDia(dia)),
      h('ul', {}, itens.map((r) => {
        const l = porId.get(r.livroId);
        return h('li', {}, enderecoCapa(l) ? h('img', { src: enderecoCapa(l), alt: '' }) : h('span', { class: 'sem-capa' }), h('a', { href: `#livro/${l.id}/${r.ate}` }, l.titulo), h('span', {}, textoLeitura(r)));
      }))))
      : h('p', { class: 'nota' }, 'O que você ler aparece aqui, dia por dia.')));
}
