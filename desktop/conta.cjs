// Conta Google do programa: entra pelo navegador da pessoa, guarda a autorização cifrada
// pelo Windows e faz os pedidos ao Drive. A tela nunca recebe a autorização.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');

const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const PERMITIDOS = ['https://www.googleapis.com/drive/v3/files', 'https://www.googleapis.com/upload/drive/v3/files'];
const PAGINA = (t) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Minha Estante</title><body style="font:20px/1.5 sans-serif;background:#e3d1ae;color:#33241a;display:grid;place-items:center;height:90vh"><p>${t}</p></body></html>`;
const url64 = (b) => b.toString('base64url');

class Conta {
  constructor({ arquivo, cofre, abrirNavegador, cliente, segredo, buscar = fetch, demora = 300000 }) {
    Object.assign(this, { arquivo, cofre, abrirNavegador, cliente, segredo, buscar, demora, renovacao: null, token: null, venceEm: 0 });
  }
  async abrir() {
    try { this.renovacao = this.cofre.decryptString(await fs.readFile(this.arquivo)); } catch { this.renovacao = null; }
    return this;
  }
  situacao() { return { pode: Boolean(this.cliente), ligada: Boolean(this.renovacao), pronta: Boolean(this.renovacao) }; }

  async pedirToken(dados) {
    const r = await this.buscar('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({ client_id: this.cliente, ...(this.segredo && { client_secret: this.segredo }), ...dados }), signal: AbortSignal.timeout(30000),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { this.token = j.access_token; this.venceEm = Date.now() + (j.expires_in - 60) * 1000; }
    return { ok: r.ok, ...j };
  }

  /** Devolve null se deu certo, ou o motivo. */
  async entrar() {
    this.cancelar?.();
    const verificador = url64(crypto.randomBytes(48)), estado = url64(crypto.randomBytes(24));
    const servidor = http.createServer();
    await new Promise((ok, erro) => servidor.once('error', erro).listen(0, '127.0.0.1', ok));
    const volta = `http://127.0.0.1:${servidor.address().port}`;
    let prazo;
    try {
      const resposta = new Promise((ok) => {
        this.cancelar = () => ok(null);
        prazo = setTimeout(() => ok(null), this.demora);
        servidor.on('request', (req, res) => {
          const u = new URL(req.url, volta);
          if (req.method !== 'GET' || u.pathname !== '/' || u.searchParams.get('state') !== estado) { res.writeHead(404).end(); return; }
          const certo = u.searchParams.has('code');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(PAGINA(certo ? 'Pronto. Pode fechar esta aba e voltar para a Minha Estante.' : 'A entrada não foi concluída. Volte para a Minha Estante e tente de novo.'));
          ok(u.searchParams);
        });
      });
      await this.abrirNavegador(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: this.cliente, redirect_uri: volta, response_type: 'code', scope: ESCOPO, state: estado, access_type: 'offline', prompt: 'consent',
        code_challenge: url64(crypto.createHash('sha256').update(verificador).digest()), code_challenge_method: 'S256',
      })}`);
      const p = await resposta;
      if (!p?.get('code')) return 'desistiu';
      const r = await this.pedirToken({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: volta, code_verifier: verificador });
      if (!r.ok || !r.refresh_token) return 'desistiu';
      if (!(r.scope ?? ESCOPO).split(' ').includes(ESCOPO)) return 'sem-permissao';
      this.renovacao = r.refresh_token;
      if (this.cofre.isEncryptionAvailable()) await fs.writeFile(this.arquivo, this.cofre.encryptString(this.renovacao));
      return null;
    } catch { return 'sem-internet'; } finally { clearTimeout(prazo); this.cancelar = null; servidor.close(); }
  }

  async esquecer() { this.renovacao = this.token = null; await fs.rm(this.arquivo, { force: true }); }
  async sair() {
    const antiga = this.renovacao;
    await this.esquecer();
    if (antiga) await this.buscar('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: antiga }) }).catch(() => {});
  }

  async renovar() {
    const r = await this.pedirToken({ grant_type: 'refresh_token', refresh_token: this.renovacao });
    if (r.error === 'invalid_grant') await this.esquecer(); // a pessoa retirou a autorização
    return r.ok;
  }

  async pedir({ url, metodo, tipo, corpo }) {
    if (!PERMITIDOS.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`)) || !['GET', 'POST', 'PATCH', 'PUT'].includes(metodo)) throw new Error('pedido recusado');
    if (!this.renovacao) return { motivo: 'entrar' };
    try {
      for (let vez = 0; ; vez++) {
        if (this.venceEm < Date.now() && !(await (this.renovando ??= this.renovar().finally(() => { this.renovando = null; })))) return { motivo: this.renovacao ? 'sem-internet' : 'entrar' };
        const r = await this.buscar(url, { method: metodo, body: corpo, headers: { Authorization: `Bearer ${this.token}`, ...(tipo && { 'Content-Type': tipo }) } });
        if (r.status === 401 && !vez) { this.venceEm = 0; continue; }
        return { status: r.status, corpo: new Uint8Array(await r.arrayBuffer()), sessao: r.headers.get('location') };
      }
    } catch { return { motivo: 'sem-internet' }; }
  }
}
module.exports = { Conta };
