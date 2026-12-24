import { banco } from './banco.js';
import { h, botao, avisar, perguntar, novoId, guardar, lembrar } from './tela.js';
import { cabecalho } from './cabecalho.js';
import { CORES } from './logica.js';

const NOMES = Object.keys(CORES).map((c) => [c, c[0].toUpperCase() + c.slice(1)]);

export async function mostrarMural(caixa) {
  const livros = (await banco.listar('livros')).sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
  const porId = new Map(livros.map((l) => [l.id, l]));
  let notas = (await banco.listar('marcas')).filter((m) => m.tipo === 'postit');
  const quadro = h('div', { class: 'cortica' });
  const opcoes = livros.map((l) => [l.id, l.titulo]);
  const filtro = h('select', { id: 'filtro-mural', 'aria-label': 'Mostrar post-its de' }, [['', 'Todos os livros'], ['solto', 'Sem livro'], ...opcoes].map(([v, t]) => h('option', { value: v }, t)));
  const lembrado = lembrar('mural', '');
  if ([...filtro.options].some((o) => o.value === lembrado)) filtro.value = lembrado;

  const guardarNota = async (n) => {
    const nova = { ...n, em: Date.now() };
    await banco.salvar('marcas', nova);
    notas = [...notas.filter((x) => x.id !== n.id), nova];
    pintar();
  };
  const editar = async (n) => {
    const nova = !n.id;
    const r = await perguntar({
      titulo: nova ? 'Novo post-it' : 'Editar post-it',
      campos: [{ nome: 'texto', rotulo: 'Texto', tipo: 'texto-longo', valor: n.texto },
        { nome: 'cor', rotulo: 'Cor', tipo: 'lista', valor: n.cor, opcoes: NOMES },
        ...(nova ? [{ nome: 'livroId', rotulo: 'Livro', tipo: 'lista', valor: n.livroId, opcoes: [['', 'Nenhum'], ...opcoes] }] : [])],
    });
    if (!r || (nova && !r.texto)) return;
    await guardarNota({ ...n, ...r, id: n.id ?? novoId() });
  };
  const apagar = async (n) => {
    await banco.apagar('marcas', n.id);
    notas = notas.filter((x) => x.id !== n.id);
    pintar();
    avisar('Post-it apagado.', { texto: 'Desfazer', fazer: () => guardarNota(n) });
  };
  function pintar() {
    const f = filtro.value;
    const vistas = notas.filter((n) => !f || (f === 'solto' ? !n.livroId : n.livroId === f)).sort((a, b) => b.criadoEm - a.criadoEm);
    quadro.replaceChildren(...(vistas.length ? vistas.map((n) => {
      const l = porId.get(n.livroId);
      const giro = (parseInt(n.id.slice(0, 4), 16) % 40) / 10 - 2;
      return h('article', { class: 'nota-mural', estilo: { background: CORES[n.cor], transform: `rotate(${giro}deg)` } },
        h('p', {}, n.texto || 'Post-it em branco'),
        l && (n.pagina ? h('a', { href: `#livro/${l.id}/${n.pagina}` }, `${l.titulo}, p.\u00a0${n.pagina}`) : h('span', { class: 'origem' }, l.titulo)),
        h('div', { class: 'acoes' }, botao('Editar', () => editar(n)), botao('Apagar', () => apagar(n))));
    }) : [h('p', { class: 'nada' }, notas.length ? 'Nenhum post-it neste filtro.' : 'Os post-its que você colar nos livros aparecem aqui.')]));
  }
  filtro.addEventListener('change', () => { guardar('mural', filtro.value); pintar(); });
  pintar();
  caixa.append(cabecalho('mural'), h('main', { class: 'miolo' },
    h('div', { class: 'titulo' }, h('h1', {}, 'Mural'), h('div', { class: 'grupo' }, filtro,
      botao('Novo post-it', () => editar({ tipo: 'postit', texto: '', cor: 'amarelo', pagina: null, criadoEm: Date.now(), livroId: porId.has(filtro.value) ? filtro.value : '' }), { class: 'cheio' }))),
    quadro));
}
