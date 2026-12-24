import { h, seletorTema } from './tela.js';
import { mostrador } from './sincronia.js';

export function cabecalho(atual, extras = []) {
  const itens = [['estante', 'Estante'], ['mural', 'Mural'], ['historico', 'Histórico']];
  return h('header', { class: 'topo' },
    h('nav', { 'aria-label': 'Principal' }, itens.map(([k, t]) => h('a', { href: `#${k}`, 'aria-current': k === atual ? 'page' : null }, t))),
    h('div', { class: 'grupo' }, mostrador(), seletorTema(), extras));
}
