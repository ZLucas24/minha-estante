// Entrada na conta Google. No programa, quem cuida disso é o processo principal
// (desktop/conta.cjs) e a tela nunca vê a autorização. No site, é a janela do Google.
import { pc } from './banco.js';
import { guardar, lembrar } from './tela.js';
import { ErroNuvem } from './nuvem.js';

const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const CLIENTE = globalThis.CLIENTE_WEB ?? '';
const noSite = !pc && Boolean(CLIENTE) && globalThis.isSecureContext && location.protocol.startsWith('http');

let chave = null, biblioteca = null;
try { chave = JSON.parse(lembrar('google', 'null')); } catch { /* começa sem conta */ }
const guardarChave = (c) => { chave = c; guardar('google', JSON.stringify(c)); };

/** Carrega antes do toque: a janela do Google só abre se vier direto do toque da pessoa. */
export function preparar() {
  if (!noSite || !navigator.onLine) return null;
  return (biblioteca ??= new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = ok;
    s.onerror = () => { biblioteca = null; s.remove(); erro(new ErroNuvem('sem-internet')); };
    document.head.append(s);
  }));
}

const site = {
  situacao: async () => ({ pode: noSite, ligada: Boolean(chave), pronta: Boolean(chave?.token) && chave.venceEm > Date.now() + 60000 }),
  async entrar() {
    if (!globalThis.google?.accounts) await preparar();
    if (!globalThis.google?.accounts) throw new ErroNuvem('sem-internet');
    const r = await new Promise((ok, erro) => {
      google.accounts.oauth2.initTokenClient({
        client_id: CLIENTE, scope: ESCOPO, login_hint: chave?.email, callback: ok,
        error_callback: (e) => erro(new ErroNuvem(e.type === 'popup_closed' ? 'desistiu' : 'janela')),
      }).requestAccessToken({ prompt: '' });
    });
    if (!r.access_token) throw new ErroNuvem('desistiu');
    if (!google.accounts.oauth2.hasGrantedAllScopes(r, ESCOPO)) throw new ErroNuvem('sem-permissao');
    guardarChave({ ...chave, token: r.access_token, venceEm: Date.now() + r.expires_in * 1000 });
    if (!chave.email) {
      const quem = await site.pedir('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then(async (x) => JSON.parse(await x.corpo.text())).catch(() => null);
      if (quem?.user) guardarChave({ ...chave, email: quem.user.emailAddress });
    }
  },
  async sair() { globalThis.google?.accounts?.oauth2.revoke(chave?.token); guardarChave(null); },
  async pedir(url, { metodo = 'GET', tipo, corpo } = {}) {
    if (!chave?.token || chave.venceEm < Date.now()) throw new ErroNuvem('entrar');
    const r = await fetch(url, { method: metodo, body: corpo, headers: { Authorization: `Bearer ${chave.token}`, ...(tipo && { 'Content-Type': tipo }) } });
    if (r.status === 401) guardarChave({ ...chave, token: null });
    return { status: r.status, corpo: await r.blob(), sessao: r.headers.get('location') };
  },
};

const programa = {
  situacao: () => pc.conta('situacao'),
  entrar: async () => { const erro = await pc.conta('entrar'); if (erro) throw new ErroNuvem(erro); },
  sair: () => pc.conta('sair'),
  async pedir(url, { metodo = 'GET', tipo, corpo } = {}) {
    const r = await pc.pedir({ url, metodo, tipo, corpo: corpo instanceof Blob ? new Uint8Array(await corpo.arrayBuffer()) : corpo });
    if (r.motivo) throw new ErroNuvem(r.motivo);
    return { ...r, corpo: new Blob([r.corpo]) };
  },
};
export const conta = pc ? programa : site;
