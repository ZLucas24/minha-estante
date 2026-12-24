// Pequenas peças de interface. Texto sempre entra como texto, nunca como HTML.
export function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'estilo') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'valor') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat(Infinity).filter((f) => f != null && f !== false));
  return el;
}

export const botao = (texto, aoClicar, props = {}) => h('button', { type: 'button', onclick: aoClicar, ...props }, texto);

const DESENHOS = {
  anterior: 'M15 4l-8 8 8 8', proxima: 'M9 4l8 8-8 8', fechar: 'M5 5l14 14M19 5L5 19',
  menos: 'M5 12h14', mais: 'M5 12h14M12 5v14', opcoes: 'M5 12h.01M12 12h.01M19 12h.01',
};
export function icone(nome) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('icone');
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', DESENHOS[nome]);
  s.append(p);
  return s;
}
export const botaoIcone = (nome, rotulo, aoClicar, props = {}) =>
  h('button', { type: 'button', class: 'so-icone', 'aria-label': rotulo, title: rotulo, onclick: aoClicar, ...props }, icone(nome));

export function avisar(texto, acao) {
  const caixa = document.getElementById('avisos');
  const el = h('div', { class: 'aviso' }, h('span', {}, texto));
  if (acao) el.append(botao(acao.texto, () => { el.remove(); acao.fazer(); }));
  caixa.replaceChildren(el);
  setTimeout(() => el.remove(), acao ? 9000 : 5000);
  return el;
}

/** Janela com campos. Devolve os valores, ou null se a pessoa desistir. */
export function perguntar({ titulo, texto, campos = [], ok = 'Salvar', perigo = false }) {
  return new Promise((resolver) => {
    const entradas = campos.map((c, i) => {
      const id = `campo-${i}`;
      const el = c.tipo === 'texto-longo' ? h('textarea', { id, rows: 5, valor: c.valor ?? '' })
        : c.tipo === 'lista' ? h('select', { id }, c.opcoes.map(([v, t]) => h('option', { value: v, selected: v === c.valor }, t)))
        : h('input', { id, type: c.tipo ?? 'text', valor: c.valor ?? '', autocomplete: 'off' });
      return { nome: c.nome, el, linha: h('div', { class: 'campo' }, h('label', { for: id }, c.rotulo), el) };
    });
    let resposta = null;
    const dlg = h('dialog', { 'aria-labelledby': 'dlg-titulo' },
      h('form', { onsubmit: (e) => {
        e.preventDefault();
        resposta = Object.fromEntries(entradas.map((x) => [x.nome, x.el.value.trim()]));
        dlg.close();
      } },
        h('h2', { id: 'dlg-titulo' }, titulo), texto && h('p', {}, texto), entradas.map((x) => x.linha),
        h('div', { class: 'acoes' }, botao('Cancelar', () => dlg.close()), h('button', { class: perigo ? 'perigo' : 'cheio' }, ok))));
    dlg.addEventListener('close', () => { dlg.remove(); resolver(resposta); });
    document.body.append(dlg);
    dlg.showModal();
    entradas[0]?.el.focus();
  });
}

export const TEMAS_NOMES = [['sepia', 'Sépia'], ['cinza', 'Cinza'], ['preto', 'Preto']];
export const temaAtual = () => document.documentElement.dataset.tema;
export function aplicarTema(tema) {
  const valido = TEMAS_NOMES.some(([k]) => k === tema) ? tema : 'sepia';
  document.documentElement.dataset.tema = valido;
  guardar('tema', valido);
}
export function seletorTema(aoMudar) {
  const caixa = h('div', { class: 'temas', role: 'group', 'aria-label': 'Tema' });
  const pintar = () => [...caixa.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === temaAtual())));
  for (const [k, nome] of TEMAS_NOMES) {
    caixa.append(h('button', { type: 'button', 'data-t': k, onclick: () => { aplicarTema(k); pintar(); aoMudar?.(); } },
      h('span', { class: `bola ${k}`, 'aria-hidden': 'true' }), h('span', { class: 'nome' }, nome)));
  }
  pintar();
  return caixa;
}

export function guardar(chave, valor) { try { localStorage.setItem(`leitor.${chave}`, valor); } catch { /* sem preferências */ } }
export function lembrar(chave, padrao) { try { return localStorage.getItem(`leitor.${chave}`) ?? padrao; } catch { return padrao; } }
export const novoId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
