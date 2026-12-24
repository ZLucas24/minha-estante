import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mod from '../desktop/armazem.cjs';
const { Armazem, nomeDeArquivo } = mod;
const nova = () => fs.mkdtemp(path.join(os.tmpdir(), 'estante-'));
const b = (t) => new TextEncoder().encode(t);

test('nomes de arquivo valem no Windows', () => {
  assert.equal(nomeDeArquivo('Vida: a/b? "x"'), 'Vida a b x');
  assert.equal(nomeDeArquivo('CON'), 'Livro CON');
  assert.equal(nomeDeArquivo('...'), 'Livro');
  assert.equal(nomeDeArquivo('Fim. '), 'Fim');
});
test('guarda, reabre e não mistura livros de mesmo título', async () => {
  const p = await nova(), a = await new Armazem(p).abrir();
  await Promise.all(['a', 'b'].map((id) => a.salvarLivro({ id, titulo: 'Iracema' }, b(`pdf ${id}`), b('capa'))));
  await a.salvar('livros', { id: 'a', titulo: 'Outro nome', arquivo: '../../fora.pdf' });
  await a.salvar('marcas', { id: 'm', livroId: 'a', texto: 'olá' });
  const c = await new Armazem(p).abrir();
  assert.equal((await c.pdf('a')).toString(), 'pdf a');
  assert.equal((await c.pdf('b')).toString(), 'pdf b');
  assert.deepEqual((await fs.readdir(path.join(p, 'Livros'))).sort(), ['Iracema (2).pdf', 'Iracema.pdf']);
  assert.equal(c.buscar('marcas', 'm').texto, 'olá');
});
test('remover leva marcas junto e descarta só aquele PDF', async () => {
  const p = await nova(), a = await new Armazem(p).abrir();
  for (const id of ['a', 'b']) { await a.salvarLivro({ id, titulo: id }, b(id), b('c')); await a.salvar('marcas', { id: `m${id}`, livroId: id }); }
  await a.apagarLivro('a');
  assert.deepEqual(await fs.readdir(path.join(p, 'Livros')), ['b.pdf']);
  assert.deepEqual(a.listar('marcas').map((m) => m.id), ['mb']);
});
test('arquivo estragado: recupera a cópia e preserva o original', async () => {
  const p = await nova(), a = await new Armazem(p).abrir();
  await a.salvar('marcas', { id: 'm' });
  await fs.writeFile(path.join(p, 'estante.json'), '{"livros": [');
  const c = await new Armazem(p).abrir();
  assert.equal(c.listar('marcas').length, 1);
  assert.match(c.aviso, /Recuperei/);
  assert.ok((await fs.readdir(p)).some((n) => n.startsWith('estante-com-problema')));
});
test('versão mais nova não é sobrescrita', async () => {
  const p = await nova();
  await fs.writeFile(path.join(p, 'estante.json'), '{"versao":99,"livros":[],"marcas":[],"leituras":[]}');
  await assert.rejects(new Armazem(p).abrir(), /mais nova/);
  assert.match(await fs.readFile(path.join(p, 'estante.json'), 'utf8'), /99/);
});
test('guarda só 14 cópias diárias; muitas gravações juntas chegam ao disco', async () => {
  const p = await nova(); let dia = new Date(2026, 0, 1);
  const a = await new Armazem(p, { hoje: () => dia }).abrir();
  for (let i = 0; i < 20; i++) { dia = new Date(2026, 0, 1 + i); await a.salvar('marcas', { id: String(i) }); }
  assert.equal((await fs.readdir(path.join(p, 'Cópias'))).length, 14);
  await Promise.all(Array.from({ length: 50 }, (_, i) => a.salvar('marcas', { id: `x${i}` })));
  assert.equal((await new Armazem(p).abrir()).listar('marcas').length, 70);
});
