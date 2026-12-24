// Guarda a estante numa pasta comum do computador:
//   Livros/   os PDFs, com o nome do livro
//   Capas/    imagem da capa de cada livro
//   Cópias/   uma cópia por dia do estante.json (as 14 últimas)
//   estante.json   lista de livros, marcas, histórico e o que foi removido
const fs = require('node:fs/promises');
const path = require('node:path');

const VERSAO = 1, COPIAS = 14;
const COLECOES = ['livros', 'marcas', 'leituras', 'removidos'];
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Antivírus e OneDrive às vezes seguram o arquivo por um instante. */
async function insistir(fazer) {
  for (let i = 0; ; i++) {
    try { return await fazer(); } catch (e) {
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await espera(60 * 2 ** i);
    }
  }
}

/** Grava ao lado e troca no fim: uma queda de energia não deixa arquivo pela metade. */
async function gravarSeguro(destino, dados) {
  const tmp = `${destino}.novo`;
  const f = await fs.open(tmp, 'w');
  try { await f.writeFile(dados); await f.sync(); } finally { await f.close(); }
  await insistir(() => fs.rename(tmp, destino));
}

function nomeDeArquivo(titulo) {
  let n = titulo.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '');
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = `Livro ${n}`.trim();
  return n;
}

class Armazem {
  constructor(pasta, { descartar = (p) => fs.rm(p, { force: true }), hoje = () => new Date() } = {}) {
    Object.assign(this, { pasta, descartar, hoje, dados: null, aviso: null, gravacao: Promise.resolve(), pendente: null });
  }

  em(...partes) { return path.join(this.pasta, ...partes); }

  async abrir() {
    ({ mudancas: this.mudancas } = await import('../src/juntar.js'));
    for (const p of ['Livros', 'Capas', 'Cópias']) await fs.mkdir(this.em(p), { recursive: true });
    let texto = null;
    try { texto = await insistir(() => fs.readFile(this.em('estante.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    this.dados = texto === null ? null : this.interpretar(texto);
    if (!this.dados) {
      const copias = (await fs.readdir(this.em('Cópias'))).filter((n) => /^estante-\d{4}-\d\d-\d\d\.json$/.test(n)).sort().reverse();
      for (const nome of copias) {
        this.dados = this.interpretar(await fs.readFile(this.em('Cópias', nome), 'utf8'));
        if (this.dados) { this.aviso = `O arquivo da estante estava com problema. Recuperei a cópia de ${nome.slice(8, 18).split('-').reverse().join('/')}.`; break; }
      }
      // Nunca sobrescreve o arquivo estragado: guarda ao lado para exame.
      if (texto !== null) await fs.rename(this.em('estante.json'), this.em(`estante-com-problema-${Date.now()}.json`));
    }
    this.dados ??= { versao: VERSAO, livros: [], marcas: [], leituras: [], removidos: [] };
    return this;
  }

  interpretar(texto) {
    let d;
    try { d = JSON.parse(texto); } catch { return null; }
    if (d?.versao > VERSAO) throw new Error('Esta estante foi feita por uma versão mais nova do programa.');
    if (d) d.removidos ??= []; // estantes da 1.0
    return COLECOES.every((c) => Array.isArray(d?.[c])) ? d : null;
  }

  /** Junta pedidos próximos numa gravação só; quem pediu espera o disco confirmar. */
  gravar() {
    this.pendente ??= (this.gravacao = this.gravacao.catch(() => {}).then(async () => {
      this.pendente = null;
      const texto = JSON.stringify(this.dados, null, 1);
      await gravarSeguro(this.em('estante.json'), texto);
      await this.copiaDoDia(texto).catch(() => {});
    }));
    return this.pendente;
  }

  async copiaDoDia(texto) {
    const d = this.hoje(), dd = (n) => String(n).padStart(2, '0');
    const dia = `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
    // Ao longo do dia a cópia acompanha a estante, no máximo a cada 5 minutos.
    if (this.ultimaCopia?.dia === dia && d - this.ultimaCopia.em < 300000) return;
    await gravarSeguro(this.em('Cópias', `estante-${dia}.json`), texto);
    this.ultimaCopia = { dia, em: d };
    const velhas = (await fs.readdir(this.em('Cópias'))).filter((n) => /^estante-\d{4}-\d\d-\d\d\.json$/.test(n)).sort().slice(0, -COPIAS);
    for (const v of velhas) await fs.rm(this.em('Cópias', v), { force: true });
  }

  colecao(nome) {
    if (!COLECOES.includes(nome)) throw new Error('coleção desconhecida');
    return this.dados[nome];
  }
  por(nome, item) {
    const c = this.colecao(nome), i = c.findIndex((x) => x.id === item.id);
    if (i < 0) c.push(item); else c[i] = item;
  }

  listar(nome) { return this.colecao(nome); }
  buscar(nome, id) { return this.colecao(nome).find((x) => x.id === id); }
  salvar(nome, item) {
    if (typeof item?.id !== 'string') throw new Error('item sem id');
    if (nome === 'livros') item = { ...item, arquivo: this.buscar('livros', item.id)?.arquivo ?? item.arquivo };
    this.por(nome, item);
    return this.gravar();
  }
  /** Anota a remoção, para os outros aparelhos também removerem. */
  anotarRemocao(id) { if (id) this.por('removidos', { id, em: Date.now() }); }
  apagar(nome, id) {
    this.dados[nome] = this.colecao(nome).filter((x) => x.id !== id);
    this.anotarRemocao(id);
    return this.gravar();
  }

  /** Junta o que veio de outros aparelhos. Entre ler e trocar os dados não há espera, então nada se perde no meio. */
  async aplicar(remotos) {
    const m = this.mudancas(this.dados, remotos), saem = this.dados.livros.filter((l) => m.apagar.livros.includes(l.id));
    for (const c of COLECOES) {
      const fora = new Set(m.apagar[c]);
      this.dados[c] = this.dados[c].filter((x) => !fora.has(x.id));
      for (const x of m.salvar[c]) this.por(c, x);
    }
    if (m.mudou || m.salvar.removidos.length) await this.gravar();
    for (const l of saem) await this.descartarArquivos(l);
    return m.mudou;
  }

  caminhoCapa(id) {
    if (!/^[\w-]{1,64}$/.test(id)) throw new Error('id inválido');
    return this.em('Capas', `${id}.jpg`);
  }
  capa(id) { return fs.readFile(this.caminhoCapa(id)).catch(() => null); }

  /** Grava o PDF com o nome do livro, sem passar por cima de outro. Devolve o nome usado. */
  async guardarPdf(titulo, pdf) {
    const base = nomeDeArquivo(titulo);
    let nome;
    for (let i = 1; ; i++) {
      nome = i === 1 ? `${base}.pdf` : `${base} (${i}).pdf`;
      try { await (await fs.open(this.em('Livros', nome), 'wx')).close(); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    try { await gravarSeguro(this.em('Livros', nome), pdf); } catch (e) { await this.limpar(nome); throw e; }
    return nome;
  }
  async limpar(nome) { for (const n of [nome, `${nome}.novo`]) await fs.rm(this.em('Livros', n), { force: true }); }

  async salvarLivro(livro, pdf, capa) {
    const destinoCapa = this.caminhoCapa(livro.id), nome = await this.guardarPdf(livro.titulo, pdf);
    try { await gravarSeguro(destinoCapa, capa); } catch (e) { await this.limpar(nome); throw e; }
    this.por('livros', { ...livro, arquivo: nome });
    await this.gravar();
  }

  /** PDF ou capa de um livro que veio de outro aparelho. */
  async receber(id, { pdf, capa }) {
    if (!this.buscar('livros', id)) return;
    if (capa) await gravarSeguro(this.caminhoCapa(id), capa);
    if (!pdf) return;
    const nome = await this.guardarPdf(this.buscar('livros', id).titulo, pdf), livro = this.buscar('livros', id);
    if (!livro || livro.arquivo) return this.limpar(nome); // foi removido, ou já chegou, enquanto gravava
    this.por('livros', { ...livro, arquivo: nome });
    await this.gravar();
  }

  async pdf(id) {
    const livro = this.buscar('livros', id);
    if (!livro?.arquivo) return null;
    return insistir(() => fs.readFile(this.em('Livros', path.basename(livro.arquivo))));
  }

  async descartarArquivos(livro) {
    if (livro.arquivo) await this.descartar(this.em('Livros', path.basename(livro.arquivo))).catch(() => {});
    await fs.rm(this.caminhoCapa(livro.id), { force: true });
  }

  async apagarLivro(id) {
    const livro = this.buscar('livros', id);
    if (!livro) return;
    this.dados.livros = this.dados.livros.filter((l) => l.id !== id);
    for (const c of ['marcas', 'leituras']) this.dados[c] = this.dados[c].filter((x) => x.livroId !== id);
    this.anotarRemocao(livro.impressao);
    await this.gravar();
    await this.descartarArquivos(livro);
  }

  async terminar() { await (this.pendente ?? this.gravacao); }
}

module.exports = { Armazem, nomeDeArquivo };
