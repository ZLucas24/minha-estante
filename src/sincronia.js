// Quando sincronizar, e o que contar para a pessoa.
import { banco } from './banco.js';
import { conta, preparar } from './conta.js';
import { criarNuvem } from './nuvem.js';
import { h, botao, avisar, perguntar, guardar, lembrar, novoId } from './tela.js';

const aparelho = lembrar('aparelho', '') || novoId();
guardar('aparelho', aparelho);
const nuvem = criarNuvem({ pedir: (...a) => conta.pedir(...a), banco, aparelho });

const MOTIVOS = {
  'sem-internet': 'Sem internet. O que você fizer agora vai quando ela voltar.',
  'drive-cheio': 'Seu Google Drive está sem espaço. Libere espaço para os livros novos chegarem aos outros aparelhos.',
  atualizar: 'Outro aparelho usa uma versão mais nova do leitor. Atualize este para sincronizar.',
  'sem-permissao': 'Faltou permitir o acesso ao Google Drive. Tente de novo e marque a permissão na janela do Google.',
  janela: 'O navegador não abriu a janela do Google. Libere as janelas deste site e tente de novo.',
  desistiu: 'A entrada no Google não foi concluída.',
  'ainda-nao-enviado': 'Este livro ainda não chegou ao Google Drive. Abra a Minha Estante no aparelho onde ele está.',
  'arquivo-diferente': 'O PDF que está no Google Drive não é o mesmo da sua estante. Ele não foi aberto.',
};
export const explicar = (e) => MOTIVOS[e?.motivo] ?? 'Não consegui falar com o Google Drive. Vou tentar de novo.';

let atual = null, situacao = { pode: false }, texto = '', alerta = null, repetir = false, depois = null, falhas = 0;
const mostradores = new Set();
const pintar = () => { for (const m of mostradores) m.isConnected || !m.dataset.visto ? desenhar(m) : mostradores.delete(m); };
const mudou = () => dispatchEvent(new Event('sincronizou'));

async function rodada() {
  situacao = await conta.situacao();
  if (!situacao.pronta) { texto = ''; return; }
  await nuvem.sincronizar((t) => { texto = t; pintar(); }, mudou);
  alerta = null;
  falhas = 0;
  const conexao = navigator.connection;
  if (conexao?.type === 'cellular' || conexao?.saveData) { // no plano de dados, cada livro vem quando for aberto
    const n = (await nuvem.faltam()).length;
    texto = n ? `${n} ${n === 1 ? 'livro espera' : 'livros esperam'} o Wi-Fi` : '';
    return;
  }
  const faltam = await nuvem.faltam();
  for (const [i, l] of faltam.entries()) {
    texto = `Trazendo livro ${i + 1} de ${faltam.length}`; pintar();
    await trazer(l);
  }
  texto = '';
}

/** Uma rodada por vez; se pedirem outra no meio, ela vem em seguida. */
export function sincronizar() {
  clearTimeout(depois);
  if (atual) { repetir = true; return atual; }
  atual = rodada().catch(async (e) => {
    if (!e.motivo) console.error(e?.name, e?.message);
    texto = '';
    situacao = await conta.situacao().catch(() => situacao);
    alerta = e.motivo === 'entrar' ? null : explicar(e);
    falhas++;
  }).finally(() => {
    atual = null;
    pintar();
    // Olha de novo de minuto em minuto; com problema, vai espaçando até meia hora.
    if (repetir) { repetir = false; agendar(500); } else agendar(Math.min(60000 * 2 ** falhas, 1800000));
  });
  pintar();
  return atual;
}
function agendar(ms) { clearTimeout(depois); depois = setTimeout(() => (document.hidden ? agendar(60000) : sincronizar()), ms); }

const chegando = new Map();
const trazer = (livro) => {
  if (!chegando.has(livro.id)) chegando.set(livro.id, nuvem.trazer(livro).finally(() => chegando.delete(livro.id)));
  return chegando.get(livro.id);
};
/** PDF para leitura: o daqui ou, se ainda não chegou, o do Drive. */
export async function pdfDoLivro(livro) {
  const aqui = await banco.buscar('arquivos', livro.id);
  return aqui?.blob ?? trazer(livro);
}
/** Antes de abrir um livro, dá um instante para chegar a página lida em outro aparelho. */
export const esperarNovidades = () => atual && Promise.race([atual, new Promise((ok) => setTimeout(ok, 2500))]);

async function entrar() {
  try { await conta.entrar(); } catch (e) { situacao = await conta.situacao(); pintar(); return avisar(explicar(e)); }
  situacao = await conta.situacao();
  await sincronizar();
}
async function convidar() {
  const r = await perguntar({
    titulo: 'Ler em outros aparelhos', ok: 'Entrar com o Google',
    texto: 'Seus livros, a página em que você parou e suas anotações ficam numa pasta chamada Minha Estante, no seu Google Drive. Entre com a mesma conta em cada aparelho. O leitor só enxerga os arquivos que ele mesmo criou.',
  });
  if (r) await entrar();
}
async function opcoes() {
  const r = await perguntar({
    titulo: 'Sincronização', ok: 'Continuar', texto: alerta ?? 'Sua estante está ligada ao seu Google Drive, na pasta Minha Estante.',
    campos: [{ nome: 'acao', rotulo: 'O que você quer fazer?', tipo: 'lista', opcoes: [['agora', 'Sincronizar agora'], ['sair', 'Desligar neste aparelho']] }],
  });
  if (r?.acao === 'agora') await sincronizar();
  else if (r) { await conta.sair(); situacao = await conta.situacao(); alerta = null; pintar(); avisar('Sincronização desligada. Os livros continuam neste aparelho.'); }
}

function desenhar(m) {
  if (m.isConnected) m.dataset.visto = '1';
  if (!situacao.pode) return m.replaceChildren();
  // Direto no clique: o navegador só deixa abrir a janela do Google assim.
  const b = !situacao.ligada ? botao('Ler em outros aparelhos', convidar)
    : !situacao.pronta ? botao('Toque para sincronizar', entrar, { class: 'chamada' })
    : botao(texto || (alerta ? 'Não sincronizou' : 'Sincronizado'), opcoes, { class: 'discreto' });
  m.replaceChildren(b);
}
export function mostrador() {
  const m = h('div', { class: 'sincronia' });
  mostradores.add(m);
  desenhar(m);
  return m;
}

export async function comecar() {
  situacao = await conta.situacao();
  pintar();
  if (!situacao.pode) return;
  preparar()?.catch(() => {});
  addEventListener('online', () => { preparar()?.catch(() => {}); falhas = 0; sincronizar(); });
  addEventListener('guardou', () => { if (situacao.pronta) atual ? (repetir = true) : agendar(4000); });
  // Ao sair do app, manda logo o que falta; ao voltar, busca o que mudou.
  document.addEventListener('visibilitychange', () => { if (situacao.ligada) sincronizar(); });
  if (situacao.ligada) sincronizar();
}
