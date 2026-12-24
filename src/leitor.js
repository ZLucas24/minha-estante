import { banco } from './banco.js';
import { h, botao, botaoIcone, icone, avisar, perguntar, novoId, guardar, lembrar, seletorTema, temaAtual } from './tela.js';
import { CORES, limitar, paginasVisiveis, proximaPagina, paginaAnterior, registrarLeitura, diaLocal, acharTrechos } from './logica.js';
import { pdfDoLivro, esperarNovidades } from './sincronia.js';
import { abrirPdf, desenhar, lerSumario, textoDaPagina, TextLayer } from './pdf.js';

const TEMPO_DE_LEITURA = 3000; // só conta como lida a página que ficou aberta por 3 s
const MAX_PIXELS = 16e6;

export async function abrirLeitor(caixa, livroId, paginaPedida) {
  await esperarNovidades();
  let livro = await banco.buscar('livros', livroId);
  if (!livro) throw new Error('livro não encontrado');
  const doc = await abrirPdf(await pdfDoLivro(livro));
  const total = doc.numPages;
  let marcas = await banco.doLivro('marcas', livroId);
  let pagina = limitar(paginaPedida ?? livro.pagina, 1, total);
  let zoom = 1, dupla = lembrar('dupla', '1') === '1', comNotas = lembrar('postits', '1') === '1';
  let termo = '', trabalho = null, relogio = null, aberto = true, painelAtual = null, andou = false;
  const textos = new Map();
  const eventos = new AbortController();
  const ouvir = (alvo, nome, fn, extra) => alvo.addEventListener(nome, fn, { signal: eventos.signal, ...extra });

  const palco = h('div', { class: 'palco', tabindex: '0', 'aria-label': 'Página do livro' });
  const painel = h('aside', { class: 'painel', hidden: true });
  // No celular e no tablet a página ocupa a tela toda, e os controles aparecem por cima quando chamados.
  const toque = matchMedia('(pointer:coarse)').matches;
  const deitado = () => toque && palco.clientHeight < 500; // celular deitado: letra grande, rolando para baixo
  const estreita = () => (toque ? deitado() || palco.clientWidth < palco.clientHeight : palco.clientWidth < 760);
  const controles = (ver) => { if (toque) caixa.classList.toggle('controles', ver); };
  const emDupla = () => dupla && !estreita();
  const visiveis = () => paginasVisiveis(pagina, total, emDupla());

  // --- marcas ---
  const salvarMarca = async (m) => {
    m.em = Date.now();
    marcas = [...marcas.filter((x) => x.id !== m.id), m];
    await banco.salvar('marcas', m);
    if (painelAtual === 'marcas') mostrarMarcas();
  };
  const apagarMarca = async (m, nome) => {
    marcas = marcas.filter((x) => x.id !== m.id);
    await banco.apagar('marcas', m.id);
    depois();
    avisar(`${nome} apagad${nome === 'Observação' ? 'a' : 'o'}.`, { texto: 'Desfazer', fazer: async () => { await salvarMarca(m); depois(); } });
  };
  const nova = (tipo, dados) => ({ id: novoId(), livroId, tipo, criadoEm: Date.now(), ...dados });
  const depois = () => {
    palco.querySelectorAll('.pagina').forEach(pintarMarcas);
    atualizarBarra();
    if (painelAtual === 'marcas') mostrarMarcas();
  };
  const marcador = (n) => marcas.find((m) => m.tipo === 'marcador' && m.pagina === n);
  const paginaAlvo = () => visiveis().at(-1);

  async function alternarMarcador() {
    const existentes = visiveis().map(marcador).filter(Boolean);
    if (existentes.length) for (const m of existentes) await apagarMarca(m, 'Marcador');
    else { await salvarMarca(nova('marcador', { pagina: paginaAlvo() })); depois(); }
  }

  function selecao() {
    const s = getSelection();
    if (!s?.rangeCount || s.isCollapsed) return null;
    const faixa = s.getRangeAt(0);
    const no = faixa.startContainer.nodeType === 1 ? faixa.startContainer : faixa.startContainer.parentElement;
    const el = no?.closest('.pagina');
    if (!el || !palco.contains(el)) return null;
    const b = el.getBoundingClientRect();
    const faixas = [...faixa.getClientRects()]
      .filter((r) => r.width > 1 && r.height > 1 && r.height < b.height * 0.2 && r.left < b.right && r.right > b.left)
      .map((r) => [(r.left - b.left) / b.width, (r.top - b.top) / b.height, r.width / b.width, r.height / b.height]);
    return { pagina: Number(el.dataset.n), trecho: s.toString().replace(/\s+/g, ' ').trim().slice(0, 600), faixas };
  }

  async function observar(existente) {
    const s = existente ?? selecao();
    const campos = [{ nome: 'texto', rotulo: 'Sua observação', tipo: 'texto-longo', valor: existente?.texto }];
    if (!s) campos.push({ nome: 'sobre', rotulo: 'Sobre', tipo: 'lista', opcoes: [['pagina', `A página ${paginaAlvo()}`], ['livro', 'O livro inteiro']] });
    const r = await perguntar({
      titulo: existente ? 'Editar observação' : 'Nova observação', campos,
      texto: s?.trecho ? `“${s.trecho.slice(0, 180)}${s.trecho.length > 180 ? '…' : ''}”` : s ? null : 'Para comentar um trecho, selecione o texto antes de clicar em Observação.',
    });
    if (!r?.texto) return;
    if (existente) await salvarMarca({ ...existente, texto: r.texto });
    else await salvarMarca(nova('observacao', { texto: r.texto, pagina: s?.pagina ?? (r.sobre === 'livro' ? null : paginaAlvo()), trecho: s?.trecho ?? '', faixas: s?.faixas ?? [] }));
    getSelection()?.removeAllRanges();
    depois();
  }

  async function novoPostit() {
    controles(false);
    if (!comNotas) alternarNotas();
    const n = paginaAlvo();
    const quantos = marcas.filter((m) => m.tipo === 'postit' && m.pagina === n).length;
    const m = nova('postit', { pagina: n, texto: '', cor: 'amarelo', x: 0.5 - (quantos % 4) * 0.06, y: 0.12 + (quantos % 5) * 0.09 });
    // Mostra e dá o foco na hora; quem já começa a digitar não perde letras.
    marcas.push(m);
    const camada = palco.querySelector(`.pagina[data-n="${n}"] .marcas`);
    if (camada) desenharPostit(m, camada).focus();
    await salvarMarca(m);
  }

  function desenharPostit(m, camada) {
    const area = h('textarea', { 'aria-label': 'Texto do post-it', placeholder: 'Escreva aqui', rows: 3, valor: m.texto });
    const crescer = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };
    let espera;
    const salvarTexto = () => { clearTimeout(espera); if (area.value !== m.texto) { m.texto = area.value; return salvarMarca(m); } };
    area.addEventListener('input', () => { crescer(); clearTimeout(espera); espera = setTimeout(salvarTexto, 400); });
    area.addEventListener('blur', salvarTexto);
    const alca = h('button', { type: 'button', class: 'alca', 'aria-label': 'Mover post-it: arraste ou use as setas', title: 'Arraste para mover' });
    const el = h('div', { class: 'postit', 'data-m': m.id, estilo: { background: CORES[m.cor] } }, alca, area,
      h('div', { class: 'pe' }, Object.entries(CORES).map(([nome, cor]) => h('button', { type: 'button', class: 'cor', 'aria-label': `Cor ${nome}`, title: nome, estilo: { background: cor }, onclick: () => { m.cor = nome; el.style.background = cor; salvarMarca(m); } })),
        botaoIcone('fechar', 'Apagar post-it', async () => { await salvarTexto(); await apagarMarca(m, 'Post-it'); })));
    const posicionar = () => {
      m.x = limitar(m.x, 0, Math.max(0, 1 - el.offsetWidth / (camada.clientWidth || 1)));
      m.y = limitar(m.y, 0, Math.max(0, 1 - el.offsetHeight / (camada.clientHeight || 1)));
      el.style.left = `${m.x * 100}%`;
      el.style.top = `${m.y * 100}%`;
    };
    alca.addEventListener('pointerdown', (e) => {
      const x0 = e.clientX, y0 = e.clientY, mx = m.x, my = m.y;
      alca.setPointerCapture(e.pointerId);
      const mover = (ev) => {
        m.x = mx + (ev.clientX - x0) / camada.clientWidth;
        m.y = my + (ev.clientY - y0) / camada.clientHeight;
        posicionar();
      };
      const soltar = () => { alca.removeEventListener('pointermove', mover); salvarMarca(m); };
      alca.addEventListener('pointermove', mover);
      alca.addEventListener('lostpointercapture', soltar, { once: true });
    });
    alca.addEventListener('keydown', (e) => {
      const passo = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
      if (!passo) return;
      e.preventDefault();
      m.x += passo[0]; m.y += passo[1];
      posicionar();
      salvarMarca(m);
    });
    camada.append(el);
    crescer();
    el.style.left = `${m.x * 100}%`;
    el.style.top = `${m.y * 100}%`;
    return area;
  }

  function pintarMarcas(el) {
    const n = Number(el.dataset.n), camada = el.querySelector('.marcas');
    const minhas = marcas.filter((m) => m.pagina === n);
    camada.replaceChildren();
    for (const m of minhas.filter((x) => x.tipo === 'observacao')) {
      for (const [x, y, l, a] of m.faixas ?? []) camada.append(h('div', { class: 'grifo', estilo: { left: `${x * 100}%`, top: `${y * 100}%`, width: `${l * 100}%`, height: `${a * 100}%` } }));
    }
    if (marcador(n)) camada.append(h('div', { class: 'fita', role: 'img', 'aria-label': 'Página marcada' }));
    if (comNotas) minhas.filter((x) => x.tipo === 'postit').forEach((m) => desenharPostit(m, camada));
  }

  // --- páginas ---
  /** Com `manter`, redesenha nítido sem sair do ponto que está na tela. */
  async function mostrar({ manter = false } = {}) {
    trabalho?.abort();
    const meu = (trabalho = new AbortController());
    const ns = visiveis();
    atualizarBarra();
    contarLeitura(ns);
    try {
      const pags = await Promise.all(ns.map((n) => doc.getPage(n)));
      const bases = pags.map((p) => p.getViewport({ scale: 1 }));
      // A caixa inteira, sem descontar barras de rolagem, para a medida não mudar com o zoom.
      const { width, height } = palco.getBoundingClientRect();
      const larguraLivre = toque ? width : width - 52, alturaLivre = deitado() ? Infinity : toque ? height : height - 60;
      const escala = zoom * Math.min(alturaLivre / Math.max(...bases.map((b) => b.height)), larguraLivre / bases.reduce((s, b) => s + b.width, 0));
      const prontas = await Promise.all(pags.map(async (p, i) => {
        const l = bases[i].width * escala, a = bases[i].height * escala;
        const nitidez = Math.min(Math.max(devicePixelRatio || 1, 1.5), Math.sqrt(MAX_PIXELS / (l * a)));
        const canvas = await desenhar(p, escala * nitidez, temaAtual(), meu.signal);
        const texto = h('div', { class: 'textLayer' });
        const el = h('div', { class: 'pagina', 'data-n': ns[i], estilo: { width: `${l}px`, height: `${a}px`, '--scale-factor': String(escala) } }, canvas, texto, h('div', { class: 'marcas' }));
        const vp = p.getViewport({ scale: escala });
        return { el, texto: () => new TextLayer({ textContentSource: p.streamTextContent(), container: texto, viewport: vp }).render() };
      }));
      if (meu.signal.aborted) return;
      const { scrollTop: topo, scrollLeft: esquerda } = palco;
      palco.replaceChildren(h('div', { class: `aberto ${ns.length === 2 ? 'duplo' : ''}` }, prontas.map((p) => p.el)));
      palco.classList.toggle('solto', palco.scrollWidth > palco.clientWidth + 2); // ampliada, o dedo arrasta a página
      palco.scrollTop = manter ? topo : 0;
      palco.scrollLeft = manter ? esquerda : (palco.scrollWidth - palco.clientWidth) / 2;
      prontas.forEach((p) => pintarMarcas(p.el));
      await Promise.all(prontas.map((p) => p.texto()));
      if (!meu.signal.aborted) realcarBusca();
    } catch (e) {
      if (meu.signal.aborted || e?.name === 'RenderingCancelledException') return;
      console.error(e?.name, e?.message);
      palco.replaceChildren(h('p', { class: 'espera' }, 'Esta página não pôde ser mostrada. Tente a próxima.'));
    }
  }

  const salvarLivro = async (mudancas) => {
    // Lê de novo: o título pode ter mudado em outra aba.
    const atual = await banco.buscar('livros', livroId);
    if (atual) await banco.salvar('livros', (livro = { ...atual, ...mudancas }));
  };
  function contarLeitura(ns) {
    clearTimeout(relogio);
    relogio = setTimeout(async () => {
      if (!aberto) return;
      if (document.hidden) return contarLeitura(ns);
      const dia = diaLocal(), agora = Date.now();
      const antes = await banco.buscar('leituras', `${dia}|${livroId}`);
      await banco.salvar('leituras', registrarLeitura(antes, { livroId, dia, paginas: ns, total, agora }));
      // Só abrir o livro onde ele já estava não vale como leitura mais recente que a de outro aparelho.
      const acabou = ns.at(-1) >= total && !livro.terminado;
      if (andou || !livro.lidoEm || acabou) await salvarLivro({ lidoEm: agora, pagina: ns[0], ...(acabou && { terminado: true, em: agora }) });
    }, TEMPO_DE_LEITURA);
  }

  function irPara(n) {
    const antes = visiveis().join();
    andou = true;
    pagina = limitar(Math.round(n) || 1, 1, total);
    history.replaceState(null, '', `#livro/${livroId}/${pagina}`);
    if (visiveis().join() === antes) { atualizarBarra(); realcarBusca(); } else mostrar();
    // Guarda o lugar na hora, mesmo que a leitura ainda não conte para o histórico.
    salvarLivro({ pagina: visiveis()[0], lidoEm: Date.now() });
  }
  const avancar = () => { if (visiveis().at(-1) < total) irPara(proximaPagina(pagina, total, emDupla())); };
  const voltar = () => { if (visiveis()[0] > 1) irPara(paginaAnterior(pagina, total, emDupla())); };

  // --- zoom ---
  let nitidezDepois, ancora = null, pinca = null;
  /**
   * Estica a página na hora e redesenha nítido no fim do gesto. O pedaço da página que
   * estava em (x, y) no começo do gesto segue o cursor, ou o meio dos dois dedos.
   */
  function mudarZoom(z, x, y, dedos = false) {
    const novo = limitar(z, 0.5, 4), aberta = palco.querySelector('.aberto');
    if (!aberta) return;
    const caixaPalco = palco.getBoundingClientRect();
    x ??= caixaPalco.left + caixaPalco.width / 2;
    y ??= caixaPalco.top + caixaPalco.height / 2;
    if (!ancora || (!dedos && Math.hypot(ancora.x - x, ancora.y - y) > 3)) {
      const r = aberta.getBoundingClientRect();
      ancora = { x, y, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height };
    }
    if (novo !== zoom) {
      trabalho?.abort();
      const fator = novo / zoom;
      for (const p of aberta.children) {
        p.style.width = `${parseFloat(p.style.width) * fator}px`;
        p.style.height = `${parseFloat(p.style.height) * fator}px`;
        p.style.setProperty('--scale-factor', String(Number(p.style.getPropertyValue('--scale-factor')) * fator));
      }
      zoom = novo;
      atualizarBarra();
      clearTimeout(nitidezDepois);
      nitidezDepois = setTimeout(() => { if (!pinca) ancora = null; mostrar({ manter: true }); }, 180);
    }
    const r = aberta.getBoundingClientRect();
    palco.scrollLeft += r.left + ancora.fx * r.width - x;
    palco.scrollTop += r.top + ancora.fy * r.height - y;
  }

  // --- busca ---
  function realcarBusca() {
    if (!globalThis.Highlight || !CSS.highlights) return;
    CSS.highlights.delete('busca');
    if (!termo) return;
    const faixas = [];
    for (const camada of palco.querySelectorAll('.textLayer')) {
      const nos = [];
      let texto = '';
      const w = document.createTreeWalker(camada, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { nos.push([texto.length, w.currentNode]); texto += w.currentNode.data; }
      const achar = (pos) => { let k = nos.length - 1; while (k > 0 && nos[k][0] > pos) k--; return [nos[k][1], pos - nos[k][0]]; };
      let pos = 0;
      for (const t of acharTrechos(texto, termo, 0)) {
        pos = texto.indexOf(t.termo, pos);
        if (pos < 0) break;
        const f = document.createRange();
        f.setStart(...achar(pos));
        const [no, dentro] = achar(pos + t.termo.length - 1);
        f.setEnd(no, dentro + 1);
        faixas.push(f);
        pos += t.termo.length;
      }
    }
    CSS.highlights.set('busca', new Highlight(...faixas));
  }

  let buscaAtual = 0;
  function mostrarBusca() {
    const campo = h('input', { id: 'busca', type: 'search', valor: termo, autocomplete: 'off' });
    const estado = h('p', { class: 'nota', role: 'status' }), lista = h('ul', { class: 'lista' });
    const procurar = async () => {
      const minha = ++buscaAtual;
      termo = campo.value.trim();
      lista.replaceChildren();
      realcarBusca();
      if (termo.length < 2) { estado.textContent = termo ? 'Digite pelo menos duas letras.' : ''; return; }
      let achados = 0, comTexto = false;
      for (let n = 1; n <= total && achados < 300; n++) {
        if (!textos.has(n)) textos.set(n, await textoDaPagina(doc, n));
        if (minha !== buscaAtual || !aberto) return;
        const texto = textos.get(n);
        comTexto ||= texto.trim().length > 0;
        for (const t of acharTrechos(texto, termo)) {
          achados++;
          lista.append(h('li', {}, h('button', { type: 'button', onclick: () => irDoPainel(n) }, h('strong', {}, `Página ${n}`), h('span', {}, t.antes, h('mark', {}, t.termo), t.depois))));
        }
        if (n % 20 === 0) estado.textContent = `Procurando, página ${n} de ${total}…`;
      }
      estado.textContent = !comTexto ? 'Este PDF é escaneado e não tem texto para buscar.'
        : achados >= 300 ? 'Mostrando os primeiros 300 resultados.' : achados === 1 ? '1 resultado' : `${achados} resultados`;
    };
    abrirPainel('busca', 'Buscar no livro', h('form', { onsubmit: (e) => { e.preventDefault(); procurar(); } }, h('label', { for: 'busca' }, 'Palavra ou frase'), h('div', { class: 'grupo' }, campo, h('button', { class: 'cheio' }, 'Buscar'))), estado, lista);
    campo.focus();
    if (termo) procurar();
  }

  let sumario;
  async function mostrarSumario() {
    const lista = h('ul', { class: 'lista sumario' });
    abrirPainel('sumario', 'Sumário', lista);
    sumario ??= await lerSumario(doc);
    if (!sumario.length) return lista.replaceWith(h('p', { class: 'nota' }, 'Este PDF não traz um sumário. Use marcadores para guardar o começo dos capítulos.'));
    lista.append(...sumario.map((s) => h('li', {}, h('button', { type: 'button', disabled: !s.pagina, estilo: { 'padding-left': `${s.nivel * 18 + 4}px` }, onclick: () => irDoPainel(s.pagina) }, h('span', {}, s.titulo), s.pagina && h('span', { class: 'num' }, s.pagina)))));
  }

  function mostrarMarcas() {
    const ordem = [...marcas].sort((a, b) => (a.pagina ?? 0) - (b.pagina ?? 0) || a.criadoEm - b.criadoEm);
    const nomes = { marcador: 'Marcador', observacao: 'Observação', postit: 'Post-it' };
    abrirPainel('marcas', 'Marcas deste livro', ordem.length ? h('ul', { class: 'lista marcas-lista' }, ordem.map((m) => h('li', {},
      h('div', { class: 'linha' }, m.tipo === 'postit' && h('span', { class: 'quadradinho', estilo: { background: CORES[m.cor] } }), h('strong', {}, nomes[m.tipo]),
        m.pagina ? botao(`Página ${m.pagina}`, () => irDoPainel(m.pagina), { class: 'link' }) : h('span', { class: 'num' }, m.tipo === 'postit' ? 'Só no Mural' : 'Livro inteiro')),
      m.trecho && h('blockquote', {}, m.trecho), m.texto && h('p', {}, m.texto),
      h('div', { class: 'linha' }, m.tipo === 'observacao' && botao('Editar', () => observar(m), { class: 'link' }), botao('Apagar', () => apagarMarca(m, nomes[m.tipo]), { class: 'link' })))))
      : h('p', { class: 'nota' }, 'Marcadores, observações e post-its deste livro aparecem aqui.'));
  }

  function abrirPainel(nome, titulo, ...conteudo) {
    const mudouTamanho = painel.hidden;
    painelAtual = nome;
    controles(false);
    painel.hidden = false;
    painel.replaceChildren(h('div', { class: 'linha' }, h('h2', {}, titulo), botaoIcone('fechar', 'Fechar painel', fecharPainel)), ...conteudo);
    atualizarBarra();
    if (mudouTamanho) mostrar();
  }
  /** Onde o painel cobre a página, ele sai da frente ao escolher um item. */
  function irDoPainel(n) {
    if (getComputedStyle(painel).position === 'fixed') fecharPainel(true);
    irPara(n);
  }
  function fecharPainel(manterBusca) {
    if (painel.hidden) return;
    painel.hidden = true;
    if (painelAtual === 'busca' && manterBusca !== true) { buscaAtual++; termo = ''; }
    painelAtual = null;
    mostrar();
  }
  const alternarPainel = (nome, abrir) => () => (painelAtual === nome ? fecharPainel() : abrir());

  // --- barras ---
  const campoPagina = h('input', { id: 'pagina', type: 'number', min: 1, max: total, 'aria-label': 'Ir para a página' });
  campoPagina.addEventListener('change', () => {
    irPara(Number(campoPagina.value));
    palco.focus({ preventScroll: true }); // devolve as setas e os atalhos à leitura
  });
  const bNotas = botao('', () => alternarNotas());
  const bMarcar = botao('', alternarMarcador), bDupla = botao('', () => { dupla = !dupla; guardar('dupla', dupla ? '1' : '0'); mostrar(); });
  const bZoom = botao('', () => mudarZoom(1), { title: 'Voltar a caber na tela' });
  const paineis = { sumario: botao('Sumário', alternarPainel('sumario', mostrarSumario)), busca: botao('Buscar', alternarPainel('busca', mostrarBusca)), marcas: botao('Marcas', alternarPainel('marcas', mostrarMarcas)) };
  // Sem isto, clicar em Observação desfaria a seleção do texto.
  const bObs = botao('Observação', () => observar(), { onmousedown: (e) => e.preventDefault() });
  const bAnt = h('button', { type: 'button', class: 'virar', 'aria-label': 'Página anterior', onclick: voltar }, icone('anterior'));
  const bProx = h('button', { type: 'button', class: 'virar', 'aria-label': 'Próxima página', onclick: avancar }, icone('proxima'));

  function alternarNotas() {
    comNotas = !comNotas;
    guardar('postits', comNotas ? '1' : '0');
    depois();
  }
  function atualizarBarra() {
    const v = visiveis();
    campoPagina.value = pagina;
    bNotas.textContent = comNotas ? 'Esconder post-its' : 'Mostrar post-its';
    bMarcar.textContent = v.some(marcador) ? 'Desmarcar página' : 'Marcar página';
    bDupla.textContent = dupla ? 'Uma página' : 'Duas páginas';
    bDupla.hidden = estreita();
    bZoom.textContent = toque ? 'Caber na tela' : `${Math.round(zoom * 100)}%`;
    bZoom.hidden = toque && zoom === 1;
    bAnt.disabled = v[0] <= 1;
    bProx.disabled = v.at(-1) >= total;
    for (const [k, b] of Object.entries(paineis)) b.setAttribute('aria-pressed', String(k === painelAtual));
  }
  const telaCheia = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => avisar('O navegador não liberou a tela cheia.'));

  caixa.classList.toggle('toque', toque);
  caixa.append(
    h('header', { class: 'topo' }, h('div', { class: 'grupo' }, h('a', { href: '#estante' }, 'Voltar à estante'), h('h1', {}, livro.titulo)), h('div', { class: 'grupo' }, seletorTema(() => mostrar({ manter: true })), bNotas, botao('Tela cheia', telaCheia))),
    h('div', { class: 'corpo' }, bAnt, palco, bProx, painel),
    h('footer', { class: 'base' },
      h('div', { class: 'grupo' }, botao('Novo post-it', novoPostit, { class: 'cheio' }), bMarcar, bObs),
      h('div', { class: 'grupo' }, !toque && botaoIcone('menos', 'Diminuir', () => mudarZoom(zoom - 0.25)), bZoom, !toque && botaoIcone('mais', 'Aumentar', () => mudarZoom(zoom + 0.25)), bDupla),
      h('div', { class: 'grupo' }, paineis.sumario, paineis.busca, paineis.marcas, h('span', { class: 'conta' }, 'p. ', campoPagina, ` de ${total}`))));

  ouvir(window, 'keydown', (e) => {
    if (e.target.closest?.('input,textarea,select,dialog,.alca') || document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey) {
      const atalho = { f: mostrarBusca, '+': () => mudarZoom(zoom + 0.25), '=': () => mudarZoom(zoom + 0.25), '-': () => mudarZoom(zoom - 0.25), 0: () => mudarZoom(1) }[e.key.toLowerCase()];
      if (atalho) { e.preventDefault(); atalho(); }
      return;
    }
    const fazer = {
      ArrowRight: avancar, PageDown: avancar, ArrowLeft: voltar, PageUp: voltar, Home: () => irPara(1), End: () => irPara(total),
      '+': () => mudarZoom(zoom + 0.25), '=': () => mudarZoom(zoom + 0.25), '-': () => mudarZoom(zoom - 0.25), 0: () => mudarZoom(1), Escape: fecharPainel,
    }[e.key];
    if (fazer) { e.preventDefault(); fazer(); }
  });
  // Ctrl com a roda do mouse. A pinça no touchpad chega aqui também, em passos bem menores.
  ouvir(caixa, 'wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (!palco.contains(e.target)) return;
    const passo = e.deltaMode ? Math.sign(e.deltaY) * 100 : limitar(e.deltaY, -100, 100);
    mudarZoom(zoom * Math.exp(-passo * (Math.abs(passo) < 50 ? 0.01 : 0.0012)), e.clientX, e.clientY);
  }, { passive: false });

  // Pinça com dois dedos na tela.
  const doisDedos = ([a, b]) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) });
  const aoTocar = (e) => { ancora = null; pinca = e.touches.length === 2 ? { d: doisDedos(e.touches).d, zoom } : null; };
  ouvir(palco, 'touchstart', aoTocar, { passive: true });

  // Um dedo: deslizar ou tocar nos lados vira a página; tocar no meio mostra ou esconde os controles.
  const cabeNaLargura = () => palco.scrollWidth <= palco.clientWidth + 2;
  let inicio = null;
  ouvir(palco, 'touchstart', (e) => { inicio = e.touches.length === 1 && !e.target.closest('.postit') ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null; }, { passive: true });
  ouvir(palco, 'touchend', (e) => {
    if (!inicio || e.touches.length || selecao()) return;
    const { clientX, clientY } = e.changedTouches[0], dx = clientX - inicio.x, dy = clientY - inicio.y, tempo = e.timeStamp - inicio.t;
    if (Math.hypot(dx, dy) < 10 && tempo < 350) { // pelo dedo, e não pelo clique: o Chrome engole o clique logo depois de um deslizar
      if (document.activeElement?.closest('.postit')) return document.activeElement.blur(); // tocar fora termina o post-it
      const lado = clientX / innerWidth;
      if (lado > 0.25 && lado < 0.75) return controles(!caixa.classList.contains('controles'));
      controles(false);
      return lado < 0.5 ? voltar() : avancar();
    }
    if (!cabeNaLargura() || Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 2 || tempo > 700) return;
    controles(false);
    dx < 0 ? avancar() : voltar();
  }, { passive: true });
  // Selecionou um trecho: os controles vêm, com o botão Observação.
  if (toque) ouvir(document, 'selectionchange', () => { if (selecao()) controles(true); });
  if (toque && !lembrar('dica-toque', '')) { guardar('dica-toque', '1'); const dica = avisar('Toque nos lados para virar a página e no meio para ver os controles.'); ouvir(palco, 'touchend', () => dica.remove(), { passive: true, once: true }); }
  ouvir(palco, 'touchmove', (e) => {
    if (!pinca || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const t = doisDedos(e.touches);
    mudarZoom(pinca.zoom * (t.d / pinca.d), t.x, t.y, true);
  }, { passive: false });
  ouvir(palco, 'touchend', aoTocar);
  ouvir(palco, 'touchcancel', () => { pinca = null; });
  ouvir(palco, 'gesturestart', (e) => e.preventDefault()); // Safari
  // Chegou algo de outro aparelho enquanto este livro está aberto.
  ouvir(globalThis, 'sincronizou', async () => {
    const novo = await banco.buscar('livros', livroId);
    if (!aberto) return;
    if (!novo) { avisar('Este livro foi removido em outro aparelho.'); location.hash = 'estante'; return; }
    const longe = (novo.lidoEm ?? 0) > (livro.lidoEm ?? 0) && !visiveis().includes(novo.pagina);
    livro = novo;
    if (longe) avisar(`Você parou na página ${novo.pagina} em outro aparelho.`, { texto: 'Ir para lá', fazer: () => irPara(novo.pagina) });
    if (document.activeElement?.closest('.postit')) return; // não mexe no post-it que está sendo escrito
    marcas = await banco.doLivro('marcas', livroId);
    if (aberto) depois();
  });
  let ajuste, tamanho = '';
  const observador = new ResizeObserver(() => {
    const agora = `${palco.clientWidth}x${palco.clientHeight}`;
    if (agora === tamanho || !palco.clientWidth) return;
    const primeira = !tamanho;
    tamanho = agora;
    clearTimeout(ajuste);
    ajuste = setTimeout(() => mostrar(), primeira ? 0 : 150);
  });
  observador.observe(palco);
  ouvir(caixa, 'pronta', () => palco.focus({ preventScroll: true }));
  document.title = livro.titulo;

  return () => {
    // Um post-it em edição ainda não salvo é gravado ao perder o foco.
    document.activeElement?.blur?.();
    aberto = false;
    clearTimeout(relogio);
    clearTimeout(ajuste);
    clearTimeout(nitidezDepois);
    trabalho?.abort();
    observador.disconnect();
    eventos.abort();
    globalThis.CSS?.highlights?.delete('busca');
    document.title = 'Minha estante';
    doc.loadingTask.destroy();
  };
}
