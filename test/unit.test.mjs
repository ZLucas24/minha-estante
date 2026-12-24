import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/logica.js';

test('página dupla deixa a capa sozinha e respeita o fim', () => {
  assert.deepEqual(L.paginasVisiveis(1, 10, true), [1]);
  assert.deepEqual(L.paginasVisiveis(3, 10, true), [2, 3]);
  assert.deepEqual(L.paginasVisiveis(10, 10, true), [10]);
  assert.deepEqual(L.paginasVisiveis(99, 10, false), [10]);
  assert.equal(L.proximaPagina(1, 10, true), 2);
  assert.equal(L.proximaPagina(2, 10, true), 4);
  assert.equal(L.paginaAnterior(4, 10, true), 2);
  assert.equal(L.paginaAnterior(2, 10, true), 1);
});
test('histórico junta as leituras do dia', () => {
  const base = { livroId: 'a', dia: '2026-12-24', total: 10, agora: 1 };
  let r = L.registrarLeitura(undefined, { ...base, paginas: [4, 5] });
  r = L.registrarLeitura(r, { ...base, paginas: [2, 3] });
  assert.equal(L.textoLeitura(r), 'leu da página 2 a 5');
  r = L.registrarLeitura(r, { ...base, paginas: [10] });
  assert.match(L.textoLeitura(r), /terminou o livro/);
});
test('rótulo do dia', () => {
  const hoje = new Date(2026, 11, 24, 9);
  assert.equal(L.rotuloDia('2026-12-24', hoje), 'Hoje');
  assert.equal(L.rotuloDia('2026-12-23', hoje), 'Ontem');
  assert.equal(L.rotuloDia('2026-12-21', hoje), 'Segunda-feira, 21 de dezembro');
});
test('título vem do metadado bom ou do nome do arquivo', () => {
  assert.equal(L.tituloDoArquivo('x.pdf', 'Dom Casmurro'), 'Dom Casmurro');
  assert.equal(L.tituloDoArquivo('O_Cortico.pdf', 'Microsoft Word - livro.doc'), 'O Cortico');
  assert.equal(L.tituloDoArquivo('.pdf', ''), 'Livro sem título');
});
test('busca ignora acento e devolve o texto original', () => {
  const [a] = L.acharTrechos('Ele usava CHAPÉU preto', 'chapeu');
  assert.equal(a.termo, 'CHAPÉU');
  assert.equal(L.acharTrechos('aaaa', 'aa').length, 2);
  assert.equal(L.acharTrechos('abc', '  ').length, 0);
});
test('cópia de segurança vai e volta; arquivo cortado é recusado', async () => {
  const b = L.empacotar({ livros: [{ id: 'ç' }] }, [{ id: '1', blob: new Blob(['abc']) }, { id: '2', blob: new Blob(['defg']) }]);
  const r = await L.desempacotar(b);
  assert.deepEqual(r.dados, { livros: [{ id: 'ç' }] });
  assert.equal(await r.arquivos[1].blob.text(), 'defg');
  await assert.rejects(L.desempacotar(b.slice(0, b.size - 1)));
  await assert.rejects(L.desempacotar(new Blob(['outro arquivo qualquer'])));
});
test('foto é preservada; papel branco recebe o tema', () => {
  const cheio = (c) => Uint8ClampedArray.from({ length: 400 }, (_, i) => c[i % 4]);
  assert.equal(L.imagemEhPapel(cheio([240, 235, 220, 255])), true);
  assert.equal(L.imagemEhPapel(cheio([40, 90, 200, 255])), false);
  assert.equal(L.paginaSemPapel(cheio([29, 65, 84, 255])), true);
  assert.equal(L.paginaSemPapel(cheio([238, 232, 218, 255])), false);
});
