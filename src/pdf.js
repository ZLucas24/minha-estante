import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import codigoWorker from 'pdf-worker-texto';
import { TEMAS, areasDeImagem, imagemEhPapel, paginaSemPapel } from './logica.js';
import { perguntar } from './tela.js';

// Um só worker para todos os livros: fechar um PDF não pode derrubar o outro.
const worker = new pdfjs.PDFWorker({ port: new Worker(URL.createObjectURL(new Blob([codigoWorker], { type: 'text/javascript' }))) });
export const { TextLayer } = pdfjs;

export async function abrirPdf(blob) {
  const tarefa = pdfjs.getDocument({ data: await blob.arrayBuffer(), worker, isEvalSupported: false, enableXfa: false });
  tarefa.onPassword = async (enviar, motivo) => {
    const r = await perguntar({
      titulo: 'Este PDF tem senha', ok: 'Abrir', campos: [{ nome: 'senha', rotulo: 'Senha', tipo: 'password' }],
      texto: motivo === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'A senha não confere. Tente de novo.' : null,
    });
    if (r) enviar(r.senha); else tarefa.destroy();
  };
  return tarefa.promise;
}

const tela = (l, a) => Object.assign(document.createElement('canvas'), { width: l, height: a });

/** Passa a página para as cores do tema: papel no lugar do branco, tinta no do preto. */
function recolorir(ctx, origem, tema, x, y, l, a) {
  const { papel, tinta, escuro } = TEMAS[tema];
  const rgb = (c) => `rgb(${c.join()})`;
  const base = escuro ? papel : tinta, topo = escuro ? tinta : papel;
  const t = tela(l, a), c = t.getContext('2d');
  // No escuro, inverte a luz e gira o matiz de volta, para o vermelho seguir vermelho.
  if (escuro) c.filter = 'invert(1) hue-rotate(180deg)';
  c.drawImage(origem, x, y, l, a, 0, 0, l, a);
  c.filter = 'none';
  if (escuro && !('filter' in CanvasRenderingContext2D.prototype)) { // Safari antigo
    c.globalCompositeOperation = 'difference';
    c.fillStyle = '#fff';
    c.fillRect(0, 0, l, a);
  }
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = rgb(topo.map((v, i) => v - base[i]));
  c.fillRect(0, 0, l, a);
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = rgb(base);
  c.fillRect(0, 0, l, a);
  ctx.drawImage(t, x, y);
}

function amostra(origem, [x, y, l, a]) {
  const t = tela(32, 32), c = t.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high';
  c.drawImage(origem, x, y, l, a, 0, 0, 32, 32);
  return c.getImageData(0, 0, 32, 32).data;
}

export async function desenhar(pagina, escala, tema, sinal) {
  const vp = pagina.getViewport({ scale: escala });
  const original = tela(Math.floor(vp.width), Math.floor(vp.height));
  const tarefa = pagina.render({ canvasContext: original.getContext('2d'), viewport: vp, background: '#fff' });
  sinal?.addEventListener('abort', () => tarefa.cancel(), { once: true });
  await tarefa.promise;
  if (!tema || paginaSemPapel(amostra(original, [0, 0, original.width, original.height]))) return original;
  const lista = await pagina.getOperatorList();
  const final = tela(original.width, original.height), ctx = final.getContext('2d');
  recolorir(ctx, original, tema, 0, 0, final.width, final.height);
  for (const area of areasDeImagem(lista, pdfjs.OPS, vp.transform, final.width, final.height)) {
    if (imagemEhPapel(amostra(original, area))) continue;
    const [x, y, l, a] = area;
    if (TEMAS[tema].escuro) ctx.filter = 'brightness(.88)';
    ctx.drawImage(original, x, y, l, a, x, y, l, a);
    ctx.filter = 'none';
  }
  return final;
}

export async function fazerCapa(doc) {
  const p = await doc.getPage(1);
  const c = await desenhar(p, 420 / p.getViewport({ scale: 1 }).width, null);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
  return { capa: blob, proporcao: c.width / c.height };
}

/** Texto corrido de uma página, para a busca. */
export async function textoDaPagina(doc, n) {
  const { items } = await (await doc.getPage(n)).getTextContent();
  return items.map((i) => (i.str ?? '') + (i.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ');
}

/** Sumário do PDF, já com o número da página de cada item. */
export async function lerSumario(doc) {
  const saida = [];
  const andar = async (itens, nivel) => {
    for (const item of itens ?? []) {
      let pagina = null;
      try {
        const d = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
        if (d) pagina = typeof d[0] === 'number' ? d[0] + 1 : (await doc.getPageIndex(d[0])) + 1;
      } catch { /* destino quebrado: o item aparece sem link */ }
      saida.push({ titulo: item.title.trim() || 'Sem título', pagina, nivel });
      await andar(item.items, nivel + 1);
    }
  };
  await andar(await doc.getOutline(), 0);
  return saida;
}
