import test from 'node:test';
import assert from 'node:assert/strict';
import { juntar, semRemovidos, paraComum, mudancas, reviver } from '../src/juntar.js';
const livro = (id, x = {}) => ({ id, impressao: id, titulo: id, autor: '', total: 9, terminado: false, proporcao: 1, pagina: 1, criadoEm: 1, em: 1, lidoEm: null, ...x });
const vale = (...e) => semRemovidos(juntar(e));

test('a página lida por último vence sem desfazer o título editado em outro aparelho', () => {
  const [l] = juntar([{ livros: [livro('a', { pagina: 80, lidoEm: 50 })] }, { livros: [livro('a', { titulo: 'Novo', em: 60, pagina: 40, lidoEm: 20 })] }]).livros;
  assert.deepEqual([l.pagina, l.titulo, l.lidoEm], [80, 'Novo', 50]);
});
test('apagado não volta, a não ser que tenha sido editado depois', () => {
  const m = { id: 'm', livroId: null, em: 5 }, r = { removidos: [{ id: 'm', em: 6 }] };
  assert.equal(vale({ marcas: [m] }, r).marcas.length, 0);
  assert.equal(vale({ marcas: [{ ...m, em: 7 }] }, r).marcas.length, 1);
});
test('remover o livro leva marcas e histórico; colocar o PDF de novo começa do zero', () => {
  const e = { livros: [livro('a')], marcas: [{ id: 'm', livroId: 'a', em: 3 }], leituras: [{ id: 'd|a', dia: 'd', livroId: 'a', de: 1, ate: 2, em: 3 }] };
  const r = vale(e, { removidos: [{ id: 'a', em: 9 }] });
  assert.deepEqual([r.livros, r.marcas, r.leituras], [[], [], []]);
  const volta = vale(e, { removidos: [{ id: 'a', em: 9 }], livros: [livro('a', { criadoEm: 10 })] });
  assert.deepEqual([volta.livros.length, volta.marcas.length], [1, 0]);
  const lido = vale({ livros: [livro('a', { pagina: 8, lidoEm: 4 })] }, { removidos: [{ id: 'a', em: 9 }], livros: [livro('a', { criadoEm: 10 })] });
  assert.equal(lido.livros[0].pagina, 1);
});
test('o mesmo PDF com ids diferentes é um livro só, e o aparelho mantém o seu id e os seus campos', () => {
  const pc = { livros: [livro('p', { impressao: 'x', arquivo: 'X.pdf' })], marcas: [{ id: 'm1', livroId: 'p', em: 1 }], leituras: [{ id: 'd|p', dia: 'd', livroId: 'p', de: 1, ate: 5, terminou: false, em: 1 }] };
  const tab = { livros: [livro('t', { impressao: 'x', pagina: 9, lidoEm: 9 })], marcas: [{ id: 'm2', livroId: 't', em: 1 }, { id: 's', livroId: '', em: 1 }], leituras: [{ id: 'd|t', dia: 'd', livroId: 't', de: 4, ate: 9, terminou: true, em: 2 }] };
  const r = mudancas(pc, [paraComum(tab)]);
  assert.deepEqual(r.salvar.livros.map((l) => [l.id, l.pagina, l.arquivo, l.impressao]), [['p', 9, 'X.pdf', 'x']]);
  assert.deepEqual(r.salvar.marcas.map((m) => [m.id, m.livroId]), [['m2', 'p'], ['s', '']]);
  assert.deepEqual(r.salvar.leituras.map((l) => [l.id, l.de, l.ate, l.terminou]), [['d|p', 1, 9, true]]);
  assert.deepEqual(Object.values(r.apagar).flat(), []);
  assert.ok(!('arquivo' in paraComum(pc).livros[0]), 'caminho do computador não sai dele');
});
test('juntar de novo o que já se sabe não muda nada', () => {
  const e = { livros: [{ ...livro('a'), capa: undefined }], marcas: [{ id: 'm', livroId: 'a', em: 1 }], leituras: [], removidos: [] };
  assert.equal(mudancas(e, [paraComum(e)]).mudou, false);
});
test('restaurar uma cópia traz de volta o que foi removido', () => {
  const c = paraComum({ livros: [livro('a')], marcas: [{ id: 'm', livroId: 'a', em: 1 }, { id: 'n', livroId: null, em: 1 }] }), removidos = [{ id: 'a', em: 5 }, { id: 'n', em: 5 }];
  const r = vale(reviver(c, removidos, 9), { removidos });
  assert.deepEqual([r.livros.length, r.marcas.length], [1, 2]);
});
test('ordem, agrupamento e repetição não mudam o resultado (3000 casos sorteados)', () => {
  let s = 7; const n = (k) => (s = (s * 1103515245 + 12345) % 2147483648) % k;
  const sorteio = (k, f) => Array.from({ length: 5 }, (_, i) => i).filter(() => n(3) < k).map(f);
  const estado = () => {
    const livros = sorteio(2, (i) => { const criadoEm = n(20) + (n(3) ? 0 : 60); return livro(`l${i}`, { criadoEm, pagina: 1 + n(9), lidoEm: n(2) ? criadoEm + n(6) : null, em: criadoEm + n(6), titulo: `t${n(3)}` }); });
    return {
      livros, marcas: livros.map((l, i) => ({ id: `m${n(3)}${i}`, livroId: l.id, texto: `x${n(4)}`, em: l.criadoEm + n(9) })),
      leituras: livros.map((l) => ({ id: `d|${l.id}`, dia: 'd', livroId: l.id, de: n(5), ate: 5 + n(5), terminou: !n(2), em: l.criadoEm + n(9) })),
      // Livros removidos entre 40 e 50: os criados antes saem, os de 60 em diante foram colocados de novo.
      removidos: sorteio(1, (i) => (n(2) ? { id: `l${i}`, em: 40 + n(10) } : { id: `m1${i}`, em: n(80) })),
    };
  };
  for (let i = 0; i < 3000; i++) {
    const [a, b, c] = [estado(), estado(), estado()], r = juntar([a, b, c]), v = semRemovidos(r);
    assert.deepEqual(juntar([c, a, b]), r); assert.deepEqual(juntar([a, juntar([b, c])]), r); assert.deepEqual(juntar([r, a, r]), r);
    // Cada aparelho guarda só o que vale: mesmo assim todos chegam ao mesmo lugar.
    const w = vale(semRemovidos(juntar([a, b])), c);
    assert.deepEqual([w.livros, w.marcas, w.leituras.map((x) => x.id)], [v.livros, v.marcas, v.leituras.map((x) => x.id)]);
  }
});
