import { banco, pc } from './banco.js';
import { h, botao, botaoIcone, avisar, perguntar, novoId, guardar, lembrar } from './tela.js';
import { cabecalho } from './cabecalho.js';
import { situacao, tituloDoArquivo, semAcento, empacotar, desempacotar, diaLocal } from './logica.js';
import { abrirPdf, fazerCapa } from './pdf.js';
import { paraComum, reviver } from './juntar.js';
import { impressao } from './impressao.js';

const capas = new Map();
/** Endereço da capa, ou null enquanto ela não chegou de outro aparelho. */
export function enderecoCapa(livro) {
  if (!livro.capa) return null;
  if (!capas.has(livro.id)) capas.set(livro.id, URL.createObjectURL(livro.capa));
  return capas.get(livro.id);
}

/** Coloca PDFs na estante. Devolve quantos entraram. */
export async function importar(arquivos) {
  const pdfs = arquivos.filter((a) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name));
  if (!pdfs.length) { avisar('Escolha arquivos PDF.'); return 0; }
  const existentes = new Set((await banco.listar('livros')).map((l) => l.impressao));
  let novos = 0;
  const problemas = [];
  for (const [i, arquivo] of pdfs.entries()) {
    avisar(`Colocando na estante: ${arquivo.name} (${i + 1} de ${pdfs.length})`);
    let doc;
    try {
      const marca = await impressao(arquivo);
      if (existentes.has(marca)) { problemas.push(`${arquivo.name} já está na estante.`); continue; }
      doc = await abrirPdf(arquivo);
      const { info } = await doc.getMetadata();
      const agora = Date.now();
      await banco.salvarLivro({
        id: novoId(), impressao: marca, titulo: tituloDoArquivo(arquivo.name, info?.Title), autor: (info?.Author ?? '').trim(),
        total: doc.numPages, pagina: 1, terminado: false, lidoEm: null, criadoEm: agora, em: agora, ...(await fazerCapa(doc)),
      }, new Blob([arquivo], { type: 'application/pdf' }));
      existentes.add(marca);
      novos++;
    } catch (e) {
      console.error(e?.name, e?.message);
      problemas.push(e?.name === 'QuotaExceededError' || /ENOSPC/.test(e?.message) ? `Não há espaço para ${arquivo.name}.` : `Não consegui abrir ${arquivo.name}.`);
    } finally { doc?.loadingTask.destroy(); }
  }
  avisar([novos && (novos === 1 ? '1 livro entrou na estante.' : `${novos} livros entraram na estante.`), ...problemas].filter(Boolean).join(' '));
  return novos;
}

const mudou = () => dispatchEvent(new Event('estante-mudou'));

function escolherArquivos(aceitar, varios, usar) {
  const el = h('input', { type: 'file', accept: aceitar, multiple: varios, hidden: true });
  el.addEventListener('change', async () => { const a = [...el.files]; el.remove(); if (a.length) await usar(a); });
  el.addEventListener('cancel', () => el.remove());
  document.body.append(el);
  el.click();
}
const adicionar = () => escolherArquivos('application/pdf,.pdf', true, async (a) => { if (await importar(a)) mudou(); });

async function fazerCopia() {
  const [livros, arquivos, marcas, leituras] = await Promise.all(['livros', 'arquivos', 'marcas', 'leituras'].map(banco.listar));
  const semCapa = livros.map(({ capa, ...l }) => l);
  const capasBlob = livros.filter((l) => l.capa).map((l) => ({ id: `capa:${l.id}`, blob: l.capa }));
  const url = URL.createObjectURL(empacotar({ livros: semCapa, marcas, leituras }, [...arquivos, ...capasBlob]));
  h('a', { href: url, download: `minha-estante-${diaLocal()}.leitor` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  avisar('Cópia feita. Guarde o arquivo em outro lugar, como um pendrive ou a nuvem.');
}

async function restaurar([arquivo]) {
  let copia;
  try { copia = await desempacotar(arquivo); } catch {
    return avisar('Este arquivo não é uma cópia da estante, ou está incompleto.');
  }
  // Uma cópia é o estado de outro aparelho: junta do mesmo jeito que a sincronização.
  await banco.aplicar([reviver(paraComum(copia.dados), await banco.listar('removidos'), Date.now())]);
  const blobs = new Map(copia.arquivos.map((a) => [a.id, a.blob])), temPdf = await banco.comPdf();
  const daqui = new Map((await banco.listar('livros')).map((l) => [l.impressao, l]));
  for (const { id, impressao: marca } of copia.dados.livros) { // um por vez, para não carregar a estante inteira na memória
    const livro = daqui.get(marca), capa = blobs.get(`capa:${id}`);
    if (!temPdf.has(livro.id) || !livro.capa) await banco.receber(livro.id, { pdf: temPdf.has(livro.id) ? undefined : blobs.get(id), capa: livro.capa || !capa ? undefined : new Blob([capa], { type: 'image/jpeg' }) });
  }
  dispatchEvent(new Event('guardou'));
  avisar('Estante restaurada.');
  mudou();
}

async function pastaDaEstante() {
  const { pasta } = await pc.inicio();
  const r = await perguntar({
    titulo: 'Seus livros e anotações', ok: 'Continuar',
    texto: `Tudo fica guardado em ${pasta}. Para ter uma cópia, copie essa pasta para um pendrive ou para a nuvem.`,
    campos: [{ nome: 'acao', rotulo: 'O que você quer fazer?', tipo: 'lista', opcoes: [['abrir', 'Abrir a pasta'], ['restaurar', 'Trazer a cópia feita no navegador']] }],
  });
  if (r?.acao === 'abrir') await pc.abrirPasta();
  else if (r) escolherArquivos('.leitor', false, restaurar);
}

async function copia() {
  const r = await perguntar({
    titulo: 'Cópia de segurança', ok: 'Continuar',
    texto: 'Uma cópia guarda os livros e as anotações num arquivo só. Se os dados deste navegador forem limpos, é ela que traz tudo de volta.',
    campos: [{ nome: 'acao', rotulo: 'O que você quer fazer?', tipo: 'lista', opcoes: [['fazer', 'Fazer uma cópia agora'], ['restaurar', 'Restaurar uma cópia']] }],
  });
  if (r?.acao === 'fazer') await fazerCopia();
  else if (r) escolherArquivos('.leitor', false, restaurar);
}

const peCopia = () => !pc && h('p', { class: 'pe-estante' }, botao('Cópia de segurança', copia));

async function opcoesDoLivro(livro) {
  const r = await perguntar({
    titulo: 'Editar livro',
    campos: [
      { nome: 'titulo', rotulo: 'Título', valor: livro.titulo }, { nome: 'autor', rotulo: 'Autor', valor: livro.autor },
      { nome: 'estado', rotulo: 'Situação', tipo: 'lista', valor: livro.terminado ? 'lido' : 'lendo', opcoes: [['lendo', 'Na fila ou em leitura'], ['lido', 'Lido'], ['remover', 'Remover da estante']] },
    ],
  });
  if (!r) return;
  if (r.estado === 'remover') {
    const certeza = await perguntar({
      titulo: `Remover “${livro.titulo}”?`, ok: 'Remover', perigo: true,
      texto: `O livro sai da estante com suas marcas, post-its e histórico. ${pc ? 'A cópia do PDF vai para a Lixeira, e o' : 'O'} arquivo original não muda. Se a estante estiver sincronizada, ele sai dos outros aparelhos também.`,
    });
    if (!certeza) return;
    await banco.apagarLivro(livro.id);
  } else await banco.salvar('livros', { ...livro, titulo: r.titulo || livro.titulo, autor: r.autor, terminado: r.estado === 'lido', em: Date.now() });
  mudou();
}

const ORDENS = {
  recente: ['Lidos há pouco', (a, b) => (b.lidoEm ?? 0) - (a.lidoEm ?? 0) || b.criadoEm - a.criadoEm],
  titulo: ['Título', (a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR')],
  autor: ['Autor', (a, b) => (a.autor || '~').localeCompare(b.autor || '~', 'pt-BR') || a.titulo.localeCompare(b.titulo, 'pt-BR')],
};

function livroNaEstante(livro, i) {
  const largura = Math.round(172 + ((i * 37) % 5) * 6); // alturas um pouco diferentes, como numa estante
  return h('li', { class: 'vaga' },
    h('div', { class: 'em-pe' },
      h('a', { class: 'livro', href: `#livro/${livro.id}`, estilo: { width: `${largura}px`, 'aspect-ratio': String(livro.proporcao) }, 'aria-label': `Ler ${livro.titulo}`, title: livro.titulo },
        livro.capa ? h('img', { src: enderecoCapa(livro), alt: '' }) : h('span', { class: 'sem-capa' }, livro.titulo))),
    h('div', { class: 'tabua' },
      h('div', { class: 'etiqueta' }, h('strong', {}, livro.titulo), h('span', {}, situacao(livro))),
      botaoIcone('opcoes', `Opções de ${livro.titulo}`, () => opcoesDoLivro(livro))));
}

export async function mostrarEstante(caixa) {
  const livros = await banco.listar('livros');
  caixa.append(cabecalho('estante', [pc && botao('Minha pasta', pastaDaEstante), botao('Adicionar PDF', adicionar, { class: 'cheio' })]));
  if (!livros.length) {
    caixa.append(h('main', { class: 'miolo' }, h('h1', {}, 'Minha estante'),
      h('div', { class: 'vazia' }, h('div', { class: 'convite' }, h('p', {}, 'Sua estante está vazia. Arraste seus PDFs para cá ou escolha os arquivos.'), botao('Escolher PDFs', adicionar, { class: 'cheio' })), h('div', { class: 'tabua so' })),
      h('p', { class: 'nota' }, pc ? 'Os livros que você adicionar são copiados para a pasta Minha Estante, em Documentos.' : 'Os livros ficam guardados neste aparelho.'), peCopia()));
    return;
  }
  const lista = h('ul', { class: 'prateleiras' });
  const filtro = h('input', { id: 'filtro', type: 'search', placeholder: 'Título ou autor', 'aria-label': 'Procurar na estante' });
  const ordem = h('select', { id: 'ordem', 'aria-label': 'Ordenar por' }, Object.entries(ORDENS).map(([k, [nome]]) => h('option', { value: k, selected: k === lembrar('ordem', 'recente') }, nome)));
  // A tábua segue até a parede, e uma prateleira vazia espera os próximos livros.
  const completar = () => {
    lista.querySelectorAll('.sobra').forEach((s) => s.remove());
    const n = lista.querySelectorAll('.vaga').length;
    const colunas = getComputedStyle(lista).gridTemplateColumns.split(' ').length;
    if (!n || !lista.isConnected) return;
    const faltam = (colunas - (n % colunas)) % colunas;
    if (faltam) lista.append(h('li', { class: 'sobra', 'aria-hidden': 'true', estilo: { 'grid-column': `span ${faltam}` } }, h('div', { class: 'tabua' })));
    if (n <= colunas) lista.append(h('li', { class: 'sobra inteira', 'aria-hidden': 'true' }, h('div', { class: 'tabua' })));
  };
  let larguraVista = 0;
  new ResizeObserver(([e]) => { if (e.contentRect.width !== larguraVista) { larguraVista = e.contentRect.width; completar(); } }).observe(lista);
  const pintar = () => {
    const q = semAcento(filtro.value.trim());
    const vistos = livros.filter((l) => semAcento(`${l.titulo} ${l.autor}`).includes(q)).sort(ORDENS[ordem.value][1]);
    lista.replaceChildren(...(vistos.length ? vistos.map(livroNaEstante) : [h('li', { class: 'nada' }, 'Nenhum livro com esse nome.')]));
    completar();
  };
  filtro.addEventListener('input', pintar);
  ordem.addEventListener('change', () => { guardar('ordem', ordem.value); pintar(); });
  pintar();
  const atual = livros.filter((l) => l.lidoEm && !l.terminado).sort(ORDENS.recente[1])[0];
  caixa.append(h('main', { class: 'miolo' },
    h('div', { class: 'titulo' }, h('h1', {}, 'Minha estante'), h('div', { class: 'grupo' }, filtro, ordem)),
    atual && h('p', { class: 'continuar' }, h('a', { class: 'cheio', href: `#livro/${atual.id}` }, 'Continuar lendo'), h('span', {}, h('strong', {}, atual.titulo), `, página ${atual.pagina}`)),
    lista, peCopia()));
}
