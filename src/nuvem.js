// Sincroniza a estante com a pasta "Minha Estante" do Google Drive da pessoa.
// Cada aparelho escreve só o próprio arquivo de estado e lê o dos outros, então dois
// aparelhos nunca gravam por cima um do outro. Os PDFs e as capas são guardados uma vez.
import { juntar, paraComum, COLECOES } from './juntar.js';
import { impressao } from './impressao.js';

export const API = 'https://www.googleapis.com/drive/v3/files', ENVIO = 'https://www.googleapis.com/upload/drive/v3/files';
const VERSAO = 1, PASTA = 'application/vnd.google-apps.folder';
export class ErroNuvem extends Error { constructor(motivo) { super(motivo); this.motivo = motivo; } }

const ordenado = (_c, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const nomeLimpo = (t) => t.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Livro';

/**
 * `pedir(url, { metodo, tipo, corpo })` faz o pedido já com a autorização e devolve
 * { status, corpo: Blob, sessao }. Sem internet, deve rejeitar.
 */
export function criarNuvem({ pedir, banco, aparelho, espera = (ms) => new Promise((ok) => setTimeout(ok, ms)) }) {
  const vistos = new Map(); // arquivo de estado -> md5 já juntado
  const indice = new Map(); // "tipo:impressao" -> arquivo no Drive
  let pasta = null, meuTexto = null;

  async function chamar(url, opcoes = {}) {
    for (let vez = 0; ; vez++) {
      let r;
      try { r = await pedir(url, opcoes); } catch (e) { throw e.motivo ? e : new ErroNuvem('sem-internet'); }
      if (r.status < 300) return r;
      const motivo = await r.corpo.text().then((t) => JSON.parse(t).error?.errors?.[0]?.reason).catch(() => null);
      if (r.status === 401) throw new ErroNuvem('entrar');
      if (motivo === 'storageQuotaExceeded') throw new ErroNuvem('drive-cheio');
      const passa = r.status >= 500 || r.status === 429 || /rateLimit/i.test(motivo ?? '');
      if (!passa || vez === 3) throw new ErroNuvem(r.status === 404 ? 'sumiu' : `drive-${r.status}`);
      await espera(1000 * 2 ** vez);
    }
  }
  const emJson = async (r) => JSON.parse(await r.corpo.text());
  const enviarJson = (url, metodo, dados) => chamar(url, { metodo, tipo: 'application/json; charset=UTF-8', corpo: JSON.stringify(dados) });

  async function listar() {
    const todos = [];
    let pagina = '';
    do {
      const q = new URLSearchParams({ q: 'trashed=false', pageSize: '1000', fields: 'nextPageToken,files(id,name,md5Checksum,createdTime,appProperties)', ...(pagina && { pageToken: pagina }) });
      const r = await emJson(await chamar(`${API}?${q}`));
      todos.push(...r.files);
      pagina = r.nextPageToken;
    } while (pagina);
    // Se dois aparelhos criaram a mesma coisa ao mesmo tempo, todos usam a mais antiga.
    return todos.filter((f) => f.appProperties?.tipo).sort((a, b) => (a.createdTime + a.id < b.createdTime + b.id ? -1 : 1));
  }

  async function criar(nome, tipo, propriedades, corpo) {
    const ficha = { name: nome, mimeType: tipo, parents: [pasta], appProperties: propriedades };
    const { sessao } = await enviarJson(`${ENVIO}?uploadType=resumable&fields=id,md5Checksum,appProperties`, 'POST', ficha);
    if (!sessao) { // navegador que não deixa ver o endereço da sessão: manda tudo num pedido só
      const corte = `corte-${crypto.randomUUID()}`;
      const tudo = new Blob([`--${corte}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(ficha)}\r\n--${corte}\r\nContent-Type: ${tipo}\r\n\r\n`, corpo, `\r\n--${corte}--`]);
      return emJson(await chamar(`${ENVIO}?uploadType=multipart&fields=id,md5Checksum,appProperties`, { metodo: 'POST', tipo: `multipart/related; boundary=${corte}`, corpo: tudo }));
    }
    return emJson(await chamar(sessao, { metodo: 'PUT', tipo, corpo }));
  }

  /** Troca os estados entre aparelhos. Devolve se algo mudou aqui. */
  async function trocarEstados(arquivos) {
    const estados = arquivos.filter((f) => f.appProperties.tipo === 'estado'), novos = [];
    for (const f of estados.filter((x) => vistos.get(x.id) !== x.md5Checksum)) {
      let dados;
      try { dados = await emJson(await chamar(`${API}/${f.id}?alt=media`)); } catch (e) { if (e.motivo && e.motivo !== 'sumiu') throw e; continue; }
      if (dados?.versao > VERSAO) throw new ErroNuvem('atualizar');
      if (!COLECOES.every((c) => Array.isArray(dados?.[c]))) continue;
      novos.push([f, dados]);
    }
    const mudou = novos.length ? await banco.aplicar(novos.map(([, d]) => d)) : false;
    novos.forEach(([f]) => vistos.set(f.id, f.md5Checksum));

    const local = Object.fromEntries(await Promise.all(COLECOES.map(async (c) => [c, await banco.listar(c)])));
    const texto = JSON.stringify({ versao: VERSAO, ...juntar([paraComum(local)]) }, ordenado);
    const meu = estados.find((f) => f.appProperties.aparelho === aparelho);
    const naNuvem = novos.find(([f]) => f === meu)?.[1];
    if (naNuvem) meuTexto = JSON.stringify(naNuvem, ordenado);
    if (!meu || texto !== meuTexto) {
      const corpo = new Blob([texto], { type: 'application/json' });
      const f = meu ? await emJson(await chamar(`${ENVIO}/${meu.id}?uploadType=media&fields=id,md5Checksum`, { metodo: 'PATCH', tipo: 'application/json', corpo }))
        : await criar(`anotacoes-${aparelho}.json`, 'application/json', { tipo: 'estado', aparelho }, corpo);
      vistos.set(f.id, f.md5Checksum);
      meuTexto = texto;
    }
    return mudou;
  }

  async function sincronizar(aoAndar = () => {}, aoMudar = () => {}) {
    aoAndar('Sincronizando');
    const arquivos = await listar();
    indice.clear();
    for (const f of arquivos) {
      const { tipo, impressao: marca } = f.appProperties;
      if (marca && !indice.has(`${tipo}:${marca}`)) indice.set(`${tipo}:${marca}`, f);
    }
    pasta = arquivos.find((f) => f.appProperties.tipo === 'pasta')?.id
      ?? (await emJson(await enviarJson(`${API}?fields=id`, 'POST', { name: 'Minha Estante', mimeType: PASTA, appProperties: { tipo: 'pasta' } }))).id;
    if (await trocarEstados(arquivos)) aoMudar();

    const livros = await banco.listar('livros'), temPdf = await banco.comPdf();
    for (const l of livros.filter((x) => !x.capa && indice.has(`capa:${x.impressao}`))) {
      const { corpo } = await chamar(`${API}/${indice.get(`capa:${l.impressao}`).id}?alt=media`);
      await banco.receber(l.id, { capa: new Blob([corpo], { type: 'image/jpeg' }) });
      aoMudar();
    }
    const enviar = livros.filter((l) => (l.capa && !indice.has(`capa:${l.impressao}`)) || (temPdf.has(l.id) && !indice.has(`livro:${l.impressao}`)));
    for (const [i, l] of enviar.entries()) {
      aoAndar(`Enviando livro ${i + 1} de ${enviar.length}`);
      const marca = l.impressao, nome = nomeLimpo(l.titulo);
      if (l.capa && !indice.has(`capa:${marca}`)) indice.set(`capa:${marca}`, await criar(`${nome}.jpg`, 'image/jpeg', { tipo: 'capa', impressao: marca }, l.capa));
      const pdf = temPdf.has(l.id) && !indice.has(`livro:${marca}`) && await banco.buscar('arquivos', l.id).catch(() => null);
      if (pdf) indice.set(`livro:${marca}`, await criar(`${nome}.pdf`, 'application/pdf', { tipo: 'livro', impressao: marca }, pdf.blob));
    }
    // O que foi removido da estante vai para a lixeira do Drive, de onde ainda dá para recuperar por 30 dias.
    const ficam = new Set((await banco.listar('livros')).map((l) => l.impressao)), fora = new Set((await banco.listar('removidos')).map((r) => r.id));
    for (const f of arquivos) {
      const marca = f.appProperties.impressao;
      if (marca && fora.has(marca) && !ficam.has(marca)) await enviarJson(`${API}/${f.id}?fields=id`, 'PATCH', { trashed: true }).catch((e) => { if (e.motivo !== 'sumiu') throw e; });
    }
  }

  /** Traz o PDF de um livro. Só aceita se for exatamente o mesmo arquivo. */
  async function trazer(livro) {
    if (!indice.has(`livro:${livro.impressao}`)) for (const f of await listar()) if (f.appProperties.impressao) indice.set(`${f.appProperties.tipo}:${f.appProperties.impressao}`, f);
    const f = indice.get(`livro:${livro.impressao}`);
    if (!f) throw new ErroNuvem('ainda-nao-enviado');
    const { corpo } = await chamar(`${API}/${f.id}?alt=media`), pdf = new Blob([corpo], { type: 'application/pdf' });
    if (await impressao(pdf) !== livro.impressao) throw new ErroNuvem('arquivo-diferente');
    await banco.receber(livro.id, { pdf });
    return pdf;
  }

  /** Livros da estante que ainda não têm o PDF aqui, mas já estão no Drive. */
  async function faltam() {
    const temPdf = await banco.comPdf();
    return (await banco.listar('livros')).filter((l) => !temPdf.has(l.id) && indice.has(`livro:${l.impressao}`));
  }
  return { sincronizar, trazer, faltam };
}
