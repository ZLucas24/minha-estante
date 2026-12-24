// Onde a estante fica guardada. Na página, no IndexedDB do navegador; no programa de
// Windows, numa pasta do computador (desktop/armazem.cjs).
import { COLECOES, mudancas } from './juntar.js';

const LOJAS = [...COLECOES, 'arquivos'];
let aberto;

const esperar = (pedido) => new Promise((ok, erro) => {
  pedido.onsuccess = () => ok(pedido.result);
  pedido.onerror = () => erro(pedido.error);
});

function abrir() {
  return (aberto ??= new Promise((ok, erro) => {
    const p = indexedDB.open('leitor-de-livros', 2);
    p.onupgradeneeded = () => {
      for (const nome of LOJAS.filter((n) => !p.result.objectStoreNames.contains(n))) {
        const loja = p.result.createObjectStore(nome, { keyPath: 'id' });
        if (nome === 'marcas' || nome === 'leituras') loja.createIndex('livroId', 'livroId');
      }
    };
    p.onsuccess = () => {
      p.result.onversionchange = () => p.result.close();
      ok(p.result);
    };
    p.onerror = () => erro(p.error);
  }));
}

/** Executa várias gravações de uma vez: ou todas valem, ou nenhuma. */
async function gravar(lojas, fazer) {
  const t = (await abrir()).transaction(lojas, 'readwrite');
  const fim = new Promise((ok, erro) => {
    t.oncomplete = ok;
    t.onerror = t.onabort = () => erro(t.error);
  });
  const r = fazer((nome) => t.objectStore(nome));
  await fim;
  return r;
}
const ler = async (nome, fazer) => esperar(fazer((await abrir()).transaction(nome).objectStore(nome)));

const listar = (nome) => ler(nome, (l) => l.getAll());
const buscar = (nome, id) => ler(nome, (l) => l.get(id));
const doLivro = (nome, id) => ler(nome, (l) => l.index('livroId').getAll(id));
const salvar = (nome, item) => gravar([nome], (l) => { l(nome).put(item); });
/** A remoção fica anotada, para os outros aparelhos também removerem. */
const apagar = (nome, id) => gravar([nome, 'removidos'], (l) => { l(nome).delete(id); l('removidos').put({ id, em: Date.now() }); });

const salvarLivro = (livro, blob) => gravar(['livros', 'arquivos'], (l) => {
  l('livros').put(livro);
  l('arquivos').put({ id: livro.id, blob });
});

async function apagarLivro(id) {
  const [livro, marcas, leituras] = await Promise.all([buscar('livros', id), doLivro('marcas', id), doLivro('leituras', id)]);
  if (!livro) return;
  await gravar(LOJAS, (l) => {
    l('livros').delete(id);
    l('arquivos').delete(id);
    marcas.forEach((m) => l('marcas').delete(m.id));
    leituras.forEach((r) => l('leituras').delete(r.id));
    l('removidos').put({ id: livro.impressao, em: Date.now() });
  });
}

/** Junta o que veio de outros aparelhos, numa operação só. Devolve se algo mudou. */
const aplicar = (remotos) => gravar(LOJAS, (l) => new Promise((ok, erro) => {
  const local = {};
  for (const c of COLECOES) {
    l(c).getAll().onsuccess = (e) => {
      local[c] = e.target.result;
      if (Object.keys(local).length < COLECOES.length) return;
      try {
        const m = mudancas(local, remotos);
        for (const k of COLECOES) { m.salvar[k].forEach((x) => l(k).put(x)); m.apagar[k].forEach((id) => l(k).delete(id)); }
        m.apagar.livros.forEach((id) => l('arquivos').delete(id));
        ok(m.mudou);
      } catch (x) { erro(x); }
    };
  }
}));

/** PDF ou capa de um livro que veio de outro aparelho. */
const receber = (id, { pdf, capa }) => gravar(['livros', 'arquivos'], (l) => {
  l('livros').get(id).onsuccess = ({ target: { result: livro } }) => {
    if (!livro) return;
    if (capa) l('livros').put({ ...livro, capa });
    if (pdf) l('arquivos').put({ id, blob: pdf });
  };
});
const comPdf = async () => new Set(await ler('arquivos', (l) => l.getAllKeys()));

const noNavegador = { listar, buscar, doLivro, salvar, apagar, salvarLivro, apagarLivro, aplicar, receber, comPdf };

// --- programa de Windows ---
export const pc = globalThis.estante ?? null;
const capas = new Map();
const comCapa = async (livro) => {
  if (!livro) return livro;
  if (!capas.has(livro.id)) {
    const capa = await pc.capa(livro.id);
    if (!capa) return livro;
    capas.set(livro.id, new Blob([capa], { type: 'image/jpeg' }));
  }
  return { ...livro, capa: capas.get(livro.id) };
};
const semCapa = ({ capa, ...livro }) => livro;
const bytes = async (blob) => blob && new Uint8Array(await blob.arrayBuffer());
const naPasta = {
  listar: async (nome) => { const l = await pc.listar(nome); return nome === 'livros' ? Promise.all(l.map(comCapa)) : l; },
  buscar: async (nome, id) => {
    if (nome === 'arquivos') { const pdf = await pc.pdf(id); return pdf ? { id, blob: new Blob([pdf], { type: 'application/pdf' }) } : undefined; }
    const x = await pc.buscar(nome, id);
    return nome === 'livros' ? comCapa(x) : x;
  },
  doLivro: async (nome, id) => (await pc.listar(nome)).filter((x) => x.livroId === id),
  salvar: (nome, item) => pc.salvar(nome, nome === 'livros' ? semCapa(item) : item),
  apagar: (nome, id) => pc.apagar(nome, id),
  salvarLivro: async (livro, blob) => pc.salvarLivro(semCapa(livro), await bytes(blob), await bytes(livro.capa)),
  apagarLivro: (id) => { capas.delete(id); return pc.apagarLivro(id); },
  aplicar: (remotos) => pc.aplicar(remotos),
  receber: async (id, { pdf, capa }) => pc.receber(id, { pdf: await bytes(pdf), capa: await bytes(capa) }),
  comPdf: async () => new Set((await pc.listar('livros')).filter((l) => l.arquivo).map((l) => l.id)),
};
export const banco = pc ? naPasta : noNavegador;
// Avisa a sincronização de que há algo novo para mandar.
for (const nome of ['salvar', 'apagar', 'salvarLivro', 'apagarLivro']) {
  const fazer = banco[nome];
  banco[nome] = async (...a) => { const r = await fazer(...a); dispatchEvent(new Event('guardou')); return r; };
}
/** Pede ao navegador para não descartar os livros quando o disco encher. */
export const proteger = () => !pc && navigator.storage?.persist?.().catch(() => false);
