// Servidor local que faz o papel do Google nos testes do programa e do site.
import http from 'node:http';
import { DriveDeMentira } from './drive-de-mentira.mjs';
export async function googleDeMentira() {
  const drive = new DriveDeMentira(), tokens = [];
  const lerCorpo = async (req) => { const p = []; for await (const c of req) p.push(c); return Buffer.concat(p); };
  const servidor = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), corpo = await lerCorpo(req);
    if (u.pathname === '/entrar') { // a pessoa entrou no navegador e o Google voltou ao programa
      const ida = new URL(u.searchParams.get('volta')).searchParams;
      await fetch(`${ida.get('redirect_uri')}/?state=errado&code=ruim`);
      await fetch(`${ida.get('redirect_uri')}/?state=${ida.get('state')}&code=certo`);
      return res.end();
    }
    const alvo = u.searchParams.get('u');
    if (alvo === 'https://oauth2.googleapis.com/token') {
      const p = Object.fromEntries(new URLSearchParams(corpo.toString())); tokens.push(p);
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ access_token: 'token-pc', expires_in: 3600, ...(p.code && { refresh_token: 'renova', scope: 'https://www.googleapis.com/auth/drive.file' }) }));
    }
    if (req.headers.authorization !== 'Bearer token-pc') { res.statusCode = 401; return res.end('{}'); }
    const r = drive.responder(alvo, req.method, corpo);
    if (r.sessao) res.setHeader('Location', r.sessao);
    res.statusCode = r.status; res.end(r.corpo);
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  return { drive, tokens, endereco: `http://127.0.0.1:${servidor.address().port}`, fechar: () => servidor.close() };
}
