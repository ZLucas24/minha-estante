// Regras do leitor que não dependem da tela.

export const CORES = { amarelo: '#f3d56c', rosa: '#f2aaa6', azul: '#a5cde3', verde: '#bfd896' };

export const limitar = (n, min, max) => Math.min(max, Math.max(min, n));

/** Páginas visíveis juntas. Em página dupla a capa fica sozinha: 1, 2-3, 4-5… */
export function paginasVisiveis(pagina, total, dupla) {
  const p = limitar(Math.round(pagina) || 1, 1, total);
  if (!dupla || p === 1) return [p];
  const esquerda = p % 2 === 0 ? p : p - 1;
  return esquerda + 1 <= total ? [esquerda, esquerda + 1] : [esquerda];
}

export function proximaPagina(pagina, total, dupla) {
  const v = paginasVisiveis(pagina, total, dupla);
  return Math.min(total, v[v.length - 1] + 1);
}

export function paginaAnterior(pagina, total, dupla) {
  const primeira = paginasVisiveis(pagina, total, dupla)[0];
  return primeira <= 1 ? 1 : paginasVisiveis(primeira - 1, total, dupla)[0];
}

/** Dia local como AAAA-MM-DD. */
export function diaLocal(data = new Date()) {
  const d = (n) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${d(data.getMonth() + 1)}-${d(data.getDate())}`;
}

export function rotuloDia(dia, hoje = new Date()) {
  if (dia === diaLocal(hoje)) return 'Hoje';
  const ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  if (dia === diaLocal(ontem)) return 'Ontem';
  const [a, m, d] = dia.split('-').map(Number);
  const opcoes = { weekday: 'long', day: 'numeric', month: 'long' };
  if (a !== hoje.getFullYear()) opcoes.year = 'numeric';
  const t = new Intl.DateTimeFormat('pt-BR', opcoes).format(new Date(a, m - 1, d));
  return t[0].toUpperCase() + t.slice(1);
}

/** Junta uma leitura ao registro do dia daquele livro. */
export function registrarLeitura(registro, { livroId, dia, paginas, total, agora }) {
  const menor = Math.min(...paginas), maior = Math.max(...paginas);
  const r = registro ?? { id: `${dia}|${livroId}`, livroId, dia, de: menor, ate: maior, terminou: false };
  return { ...r, de: Math.min(r.de, menor), ate: Math.max(r.ate, maior), terminou: r.terminou || maior >= total, em: agora };
}

export function textoLeitura(r) {
  const trecho = r.de === r.ate ? `leu a página ${r.ate}` : `leu da página ${r.de} a ${r.ate}`;
  return r.terminou ? `${trecho} e terminou o livro` : trecho;
}

export function situacao(livro) {
  if (livro.terminado) return 'Lido';
  if (!livro.lidoEm) return 'Não começou';
  return `p. ${livro.pagina} de ${livro.total}`;
}

/** Título legível a partir dos metadados ou, se forem ruins, do nome do arquivo. */
export function tituloDoArquivo(nome, meta) {
  const m = (meta ?? '').trim();
  const ruim = !m || /^(untitled|sem t[ií]tulo|microsoft word|document\d*$)/i.test(m) || /\.(pdf|docx?|indd|qxd|p65|tex|rtf)$/i.test(m);
  if (!ruim) return m;
  return nome.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Livro sem título';
}

export const semAcento = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Trechos em que o termo aparece, sem diferenciar acentos. */
export function acharTrechos(texto, termo, margem = 48) {
  // Um caractere por posição, para os índices valerem no texto original.
  const plano = Array.from({ length: texto.length }, (_, i) => semAcento(texto[i])[0] ?? texto[i]).join('');
  const alvo = Array.from({ length: termo.length }, (_, i) => semAcento(termo[i])[0] ?? '').join('');
  const achados = [];
  if (!alvo.trim()) return achados;
  for (let i = plano.indexOf(alvo); i !== -1; i = plano.indexOf(alvo, i + alvo.length)) {
    const fim = i + alvo.length;
    achados.push({
      antes: (i > margem ? '…' : '') + texto.slice(Math.max(0, i - margem), i),
      termo: texto.slice(i, fim),
      depois: texto.slice(fim, fim + margem) + (fim + margem < texto.length ? '…' : ''),
    });
  }
  return achados;
}

export const TEMAS = {
  sepia: { papel: [243, 230, 202], tinta: [54, 40, 27], escuro: false },
  cinza: { papel: [44, 45, 47], tinta: [217, 212, 202], escuro: true },
  preto: { papel: [15, 13, 12], tinta: [201, 192, 178], escuro: true },
};

/**
 * Decide se uma imagem deve ganhar as cores do tema (página escaneada, esquema em
 * fundo branco) ou ficar como é (foto, capa). Recebe pixels RGBA reduzidos.
 */
export function imagemEhPapel(rgba) {
  let claros = 0, saturacao = 0;
  const n = rgba.length / 4;
  if (!n) return false;
  for (let i = 0; i < rgba.length; i += 4) {
    const max = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]), min = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (max > 185 && max - min < 70) claros++;
    saturacao += max ? (max - min) / max : 0;
  }
  return claros / n > 0.55 && saturacao / n < 0.3;
}

/** Capa ou ilustração que toma a página toda: quase nada de papel claro à vista. */
export function paginaSemPapel(rgba) {
  let claros = 0;
  for (let i = 0; i < rgba.length; i += 4) if (Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) > 170) claros++;
  return claros / (rgba.length / 4) < 0.15;
}

const multiplicar = (a, b) => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];

/** Retângulos [x, y, l, a] das imagens da página, em pixels da tela. */
export function areasDeImagem(lista, OPS, inicial, largura, altura) {
  const imagens = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject]);
  let m = inicial;
  const pilha = [], areas = [];
  lista.fnArray.forEach((fn, i) => {
    const args = lista.argsArray[i];
    if (fn === OPS.save) pilha.push(m);
    else if (fn === OPS.restore) m = pilha.pop() ?? inicial;
    else if (fn === OPS.transform) m = multiplicar(m, args);
    else if (fn === OPS.paintFormXObjectBegin) { pilha.push(m); if (args?.[0]) m = multiplicar(m, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) m = pilha.pop() ?? inicial;
    else if (imagens.has(fn)) {
      const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]];
      const ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
      const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
      const x1 = Math.min(largura, Math.ceil(Math.max(...xs))), y1 = Math.min(altura, Math.ceil(Math.max(...ys)));
      if (x1 - x0 > 3 && y1 - y0 > 3) areas.push([x0, y0, x1 - x0, y1 - y0]);
    }
  });
  return areas;
}

const MARCA = 'LEITOR01';

/** Cópia de segurança: marca, tamanho do índice, índice em JSON e os PDFs em sequência. */
export function empacotar(dados, arquivos) {
  const indice = { ...dados, arquivos: arquivos.map((a) => ({ id: a.id, tamanho: a.blob.size })) };
  const json = new TextEncoder().encode(JSON.stringify(indice));
  const cab = new Uint8Array(12);
  cab.set(new TextEncoder().encode(MARCA));
  new DataView(cab.buffer).setUint32(8, json.length);
  return new Blob([cab, json, ...arquivos.map((a) => a.blob)], { type: 'application/octet-stream' });
}

export async function desempacotar(blob) {
  const cab = await blob.slice(0, 12).arrayBuffer();
  if (cab.byteLength < 12 || new TextDecoder().decode(cab.slice(0, 8)) !== MARCA) throw new Error('formato');
  const fim = 12 + new DataView(cab).getUint32(8);
  const { arquivos, ...dados } = JSON.parse(await blob.slice(12, fim).text());
  let pos = fim;
  const lidos = arquivos.map(({ id, tamanho }) => {
    const b = blob.slice(pos, pos + tamanho, 'application/pdf');
    pos += tamanho;
    return { id, blob: b };
  });
  if (pos !== blob.size) throw new Error('incompleto');
  return { dados, arquivos: lidos };
}
