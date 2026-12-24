import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import armazens from '../desktop/armazem.cjs';
import { criarNuvem } from '../src/nuvem.js';
import { impressao } from '../src/impressao.js';
import { DriveDeMentira } from './drive-de-mentira.mjs';

/** Um aparelho completo, com a pasta de verdade do programa. */
async function aparelho(drive, nome) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'sinc-')), a = await new armazens.Armazem(pasta).abrir();
  const banco = {
    listar: async (c) => structuredClone(c === 'livros' ? await Promise.all(a.listar(c).map(async (l) => ({ ...l, ...(await a.capa(l.id) && { capa: new Blob([await a.capa(l.id)]) }) }))) : a.listar(c)),
    buscar: async (_c, id) => ({ id, blob: new Blob([await a.pdf(id)]) }), aplicar: (r) => a.aplicar(r), comPdf: async () => new Set(a.listar('livros').filter((l) => l.arquivo).map((l) => l.id)),
    receber: async (id, { pdf, capa }) => a.receber(id, { pdf: pdf && new Uint8Array(await pdf.arrayBuffer()), capa: capa && new Uint8Array(await capa.arrayBuffer()) }),
  };
  const estado = { internet: true };
  const pedir = async (url, { metodo = 'GET', corpo } = {}) => {
    if (!estado.internet) throw new TypeError('fetch failed');
    const r = drive.responder(url, metodo, corpo instanceof Blob ? Buffer.from(await corpo.arrayBuffer()) : corpo);
    return { ...r, corpo: new Blob([r.corpo]) };
  };
  const nuvem = criarNuvem({ pedir, banco, aparelho: nome, espera: async () => {} });
  const adicionar = async (id, titulo, texto, mais = {}) => { const pdf = new TextEncoder().encode(texto); await a.salvarLivro({ id, impressao: await impressao(new Blob([pdf])), titulo, autor: '', total: 9, pagina: 1, terminado: false, lidoEm: null, criadoEm: Date.now(), em: Date.now(), proporcao: 0.7, ...mais }, pdf, new TextEncoder().encode('capa')); };
  return { a, nuvem, estado, adicionar, pasta, sinc: () => nuvem.sincronizar(), livros: () => a.listar('livros') };
}
const agora = () => Date.now();

test('livro, página, marcas e PDF chegam ao outro aparelho', async () => {
  const d = new DriveDeMentira(), pc = await aparelho(d, 'pc'), tab = await aparelho(d, 'tab');
  await pc.adicionar('a', 'Dom: Casmurro', 'pdf um', { pagina: 5, lidoEm: agora() });
  await pc.a.salvar('marcas', { id: 'm', livroId: 'a', tipo: 'postit', texto: 'olá', em: agora() });
  await pc.sinc(); await tab.sinc();
  const [l] = tab.livros();
  assert.deepEqual([l.titulo, l.pagina, l.arquivo], ['Dom: Casmurro', 5, undefined]);
  assert.equal(tab.a.listar('marcas')[0].livroId, l.id);
  assert.equal((await tab.a.capa(l.id)).toString(), 'capa');
  assert.deepEqual((await tab.nuvem.faltam()).map((x) => x.id), [l.id]);
  await tab.nuvem.trazer(l);
  assert.equal((await tab.a.pdf(l.id)).toString(), 'pdf um');
  assert.deepEqual(d.vivos('livro').map((f) => f.name), ['Dom Casmurro.pdf']);
  await tab.a.salvar('livros', { ...tab.livros()[0], pagina: 8, lidoEm: agora() + 5 });
  await tab.sinc(); await pc.sinc();
  assert.deepEqual([pc.livros()[0].pagina, pc.livros()[0].id], [8, 'a']);
});
test('sem novidade, não envia nada', async () => {
  const d = new DriveDeMentira(), pc = await aparelho(d, 'pc'), tab = await aparelho(d, 'tab');
  await pc.adicionar('a', 'A', 'x'); await pc.sinc(); await tab.sinc(); await pc.sinc(); await tab.sinc();
  d.pedidos.length = 0;
  await pc.sinc(); await tab.sinc();
  assert.ok(d.pedidos.every((p) => p === 'GET '), d.pedidos.join());
});
test('remover em um aparelho remove no outro e manda o PDF para a lixeira do Drive; colocar de novo funciona', async () => {
  const d = new DriveDeMentira(), pc = await aparelho(d, 'pc'), tab = await aparelho(d, 'tab');
  await pc.adicionar('a', 'A', 'x'); await pc.adicionar('b', 'B', 'y'); await pc.sinc(); await tab.sinc();
  for (const l of await tab.nuvem.faltam()) await tab.nuvem.trazer(l);
  await tab.a.apagarLivro(tab.livros().find((l) => l.titulo === 'A').id);
  await tab.sinc(); await pc.sinc();
  assert.deepEqual(pc.livros().map((l) => l.titulo), ['B']);
  assert.deepEqual(await fs.readdir(path.join(pc.pasta, 'Livros')), ['B.pdf']);
  assert.deepEqual(d.vivos('livro').map((f) => f.name), ['B.pdf']);
  await new Promise((ok) => setTimeout(ok, 3));
  await pc.adicionar('a2', 'A de novo', 'x'); await pc.sinc(); await tab.sinc();
  assert.equal(tab.livros().length, 2); assert.equal(d.vivos('livro').length, 2);
});
test('o que foi feito sem internet nos dois lados se junta depois', async () => {
  const d = new DriveDeMentira(), pc = await aparelho(d, 'pc'), tab = await aparelho(d, 'tab');
  await pc.adicionar('a', 'A', 'x'); await tab.adicionar('t', 'A', 'x'); await tab.adicionar('u', 'U', 'z');
  tab.estado.internet = false;
  await assert.rejects(tab.sinc(), { motivo: 'sem-internet' });
  await pc.a.salvar('marcas', { id: 'm1', livroId: 'a', em: 1e15 }); await tab.a.salvar('marcas', { id: 'm2', livroId: 't', em: 1e15 });
  tab.estado.internet = true;
  await Promise.all([pc.sinc(), tab.sinc()]); await pc.sinc(); await tab.sinc();
  for (const x of [pc, tab]) { assert.equal(x.livros().length, 2); assert.deepEqual(x.a.listar('marcas').map((m) => m.id).sort(), ['m1', 'm2']); }
  assert.equal(pc.a.listar('marcas').every((m) => m.livroId === 'a'), true);
});
test('erros do Google: insiste nos passageiros, para nos definitivos, recusa PDF trocado', async () => {
  const d = new DriveDeMentira(), pc = await aparelho(d, 'pc'), tab = await aparelho(d, 'tab');
  await pc.adicionar('a', 'A', 'x');
  let vezes = 0; d.falhar = () => (vezes++ < 2 ? { status: 503, corpo: Buffer.from('') } : null);
  await pc.sinc(); assert.equal(d.vivos('livro').length, 1);
  const erro = (status, reason) => () => ({ status, corpo: Buffer.from(JSON.stringify({ error: { errors: [{ reason }] } })) });
  d.falhar = erro(401); await assert.rejects(pc.sinc(), { motivo: 'entrar' });
  d.falhar = erro(403, 'storageQuotaExceeded'); await assert.rejects(pc.sinc(), { motivo: 'drive-cheio' });
  d.falhar = null; await tab.sinc();
  d.gravar(d.vivos('livro')[0], 'outra coisa');
  await assert.rejects(tab.nuvem.trazer(tab.livros()[0]), { motivo: 'arquivo-diferente' });
  assert.equal(await tab.a.pdf(tab.livros()[0].id), null);
  const [e] = d.vivos('estado'); d.gravar(e, '{"versao":2}');
  await assert.rejects((await aparelho(d, 'novo')).sinc(), { motivo: 'atualizar' });
});
test('mudança feita durante a sincronização não se perde', async () => {
  const d = new DriveDeMentira(), pc = await aparelho(d, 'pc'), tab = await aparelho(d, 'tab');
  await pc.adicionar('a', 'A', 'x'); await pc.sinc(); await tab.sinc();
  await pc.a.salvar('marcas', { id: 'm', livroId: 'a', em: 5e14 }); await pc.sinc();
  const s = tab.sinc();
  for (let i = 0; i < 20; i++) { await tab.a.salvar('marcas', { id: `n${i}`, livroId: null, em: 5e14 }); }
  await s; await tab.sinc(); await pc.sinc();
  assert.equal(pc.a.listar('marcas').length, 21); assert.equal(tab.a.listar('marcas').length, 21);
});
