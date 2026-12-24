// Junta o que cada aparelho sabe da estante. Ordem e repetição não mudam o resultado,
// então cada aparelho manda o seu estado quando tiver internet, sem combinar com os outros.
//
// Neste formato comum, o livro é identificado pela impressão do PDF, igual em todo aparelho.
// Dentro de cada aparelho ele tem um id próprio; paraComum e paraLocal fazem a troca.

export const COLECOES = ['livros', 'marcas', 'leituras', 'removidos'];
const texto = (x) => JSON.stringify(x, Object.keys(x).sort());
/** O mais recente; em empate, um critério fixo, para todos os aparelhos escolherem igual. */
const maisNovo = (a, b, quando = 'em') => ((a[quando] ?? 0) - (b[quando] ?? 0) || (texto(a) > texto(b) ? 1 : -1)) > 0 ? a : b;

const FICHA = ['id', 'impressao', 'titulo', 'autor', 'total', 'terminado', 'proporcao', 'em'];
const recorte = (x, campos) => Object.fromEntries(campos.map((c) => [c, x[c] ?? null]));
/** Título e situação valem pela última edição; a página, pela última leitura. */
const juntarLivro = (a, b) => ({
  ...maisNovo(recorte(a, FICHA), recorte(b, FICHA)), ...maisNovo(recorte(a, ['pagina', 'lidoEm']), recorte(b, ['pagina', 'lidoEm']), 'lidoEm'),
  criadoEm: Math.max(a.criadoEm, b.criadoEm),
});
const juntarLeitura = (a, b) => ({
  ...a, de: Math.min(a.de, b.de), ate: Math.max(a.ate, b.ate), terminou: Boolean(a.terminou || b.terminou), em: Math.max(a.em ?? 0, b.em ?? 0),
});
const COMO = { livros: juntarLivro, marcas: maisNovo, leituras: juntarLeitura, removidos: maisNovo };

export function juntar(estados) {
  return Object.fromEntries(COLECOES.map((c) => {
    const m = new Map();
    for (const x of estados.flatMap((e) => e[c] ?? [])) m.set(x.id, m.has(x.id) ? COMO[c](m.get(x.id), x) : x);
    return [c, [...m.values()].sort((a, b) => (a.id < b.id ? -1 : 1))];
  }));
}

/** Tira o que foi removido. Remover um livro leva marcas e histórico feitos até ali; colocar o PDF de novo começa do zero. */
export function semRemovidos(e) {
  const quando = new Map(e.removidos.map((r) => [r.id, r.em]));
  const depois = (id, t) => (t ?? 0) > (quando.get(id) ?? -1);
  const livros = e.livros.filter((l) => depois(l.id, l.criadoEm)).map((l) => (l.lidoEm && !depois(l.id, l.lidoEm) ? { ...l, pagina: 1, lidoEm: null } : l));
  const ficam = new Set(livros.map((l) => l.id));
  const vale = (x) => depois(x.id, x.em) && (!x.livroId || (ficam.has(x.livroId) && depois(x.livroId, x.em)));
  return { ...e, livros, marcas: e.marcas.filter(vale), leituras: e.leituras.filter(vale) };
}

const comLivro = (x, trocar) => {
  const livroId = x.livroId ? trocar(x.livroId) : x.livroId;
  return { ...x, livroId, ...(x.dia ? { id: `${x.dia}|${livroId}` } : {}) };
};
export function paraComum({ livros = [], marcas = [], leituras = [], removidos = [] }) {
  const m = new Map(livros.map((l) => [l.id, l.impressao]));
  const conhecido = (x) => !x.livroId || m.has(x.livroId), trocar = (id) => m.get(id);
  return {
    livros: livros.map((l) => ({ ...recorte(l, [...FICHA, 'pagina', 'lidoEm', 'criadoEm']), id: l.impressao, pagina: l.pagina ?? 1, criadoEm: l.criadoEm ?? 0 })),
    marcas: marcas.filter(conhecido).map((x) => comLivro(x, trocar)), leituras: leituras.filter(conhecido).map((x) => comLivro(x, trocar)), removidos,
  };
}

/** O que gravar e apagar neste aparelho depois de juntar `remotos` ao que ele tem. */
export function mudancas(local, remotos) {
  const unido = juntar([paraComum(local), ...remotos]), vale = semRemovidos(unido);
  const daqui = new Map(local.livros.map((l) => [l.impressao, l]));
  const trocar = (impressao) => daqui.get(impressao)?.id ?? impressao.slice(0, 32);
  const novo = {
    livros: vale.livros.map((l) => ({ ...daqui.get(l.id), ...l, id: trocar(l.id) })),
    marcas: vale.marcas.map((x) => comLivro(x, trocar)), leituras: vale.leituras.map((x) => comLivro(x, trocar)), removidos: unido.removidos,
  };
  const salvar = {}, apagar = {};
  for (const c of COLECOES) {
    const antes = new Map((local[c] ?? []).map((x) => [x.id, texto(x)])), ficam = new Set(novo[c].map((x) => x.id));
    salvar[c] = novo[c].filter((x) => antes.get(x.id) !== texto(x));
    apagar[c] = [...antes.keys()].filter((id) => !ficam.has(id));
  }
  return { salvar, apagar, mudou: ['livros', 'marcas', 'leituras'].some((c) => salvar[c].length || apagar[c].length) };
}

/** Ao restaurar uma cópia, o que tinha sido removido volta de propósito. */
export function reviver(copia, removidos, agora) {
  const quando = new Map(removidos.map((r) => [r.id, r.em]));
  const morto = (id, t) => (t ?? 0) <= (quando.get(id) ?? -1);
  const acordar = (x) => (morto(x.id, x.em) || (x.livroId && morto(x.livroId, x.em)) ? { ...x, em: agora } : x);
  return { livros: copia.livros.map((l) => (morto(l.id, l.criadoEm) ? { ...l, criadoEm: agora } : l)), marcas: copia.marcas.map(acordar), leituras: copia.leituras.map(acordar), removidos: [] };
}
