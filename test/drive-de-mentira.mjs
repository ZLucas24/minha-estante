// Imita a parte do Google Drive que o leitor usa, para testar sem conta nem internet.
import { createHash } from 'node:crypto';
export class DriveDeMentira {
  constructor() { this.arquivos = new Map(); this.sessoes = new Map(); this.n = 0; this.pedidos = []; this.falhar = null; }
  gravar(f, corpo) { f.corpo = Buffer.from(corpo); f.md5Checksum = createHash('md5').update(f.corpo).digest('hex'); return f; }
  novo(ficha) { const f = { id: `f${++this.n}`, createdTime: new Date(1e12 + this.n * 1000).toISOString(), trashed: false, ...ficha }; this.arquivos.set(f.id, f); return f; }
  vivos(tipo) { return [...this.arquivos.values()].filter((f) => !f.trashed && f.appProperties?.tipo === tipo); }
  responder(url, metodo, corpo) {
    const u = new URL(url), id = u.pathname.split('/files/')[1], envio = u.pathname.startsWith('/upload');
    this.pedidos.push(`${metodo} ${envio ? 'envio ' : ''}${id ?? ''}`);
    const falha = this.falhar?.(u, metodo);
    if (falha) return falha;
    const json = (x) => ({ status: 200, corpo: Buffer.from(JSON.stringify(x)) });
    if (u.searchParams.has('sessao')) { const f = this.novo(this.sessoes.get(u.searchParams.get('sessao'))); return json(limpo(this.gravar(f, corpo))); }
    if (envio && metodo === 'POST') { const s = `s${++this.n}`; this.sessoes.set(s, JSON.parse(corpo)); return { status: 200, corpo: Buffer.alloc(0), sessao: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&sessao=${s}` }; }
    if (envio) return json(limpo(this.gravar(this.arquivos.get(id), corpo)));
    if (metodo === 'POST') return json(limpo(this.novo(JSON.parse(corpo))));
    if (!id) { // duas por página, para exercitar a paginação
      const todos = [...this.arquivos.values()].filter((f) => !f.trashed), de = Number(u.searchParams.get('pageToken') ?? 0);
      return json({ files: todos.slice(de, de + 2).map(limpo), ...(de + 2 < todos.length && { nextPageToken: String(de + 2) }) });
    }
    const f = this.arquivos.get(id);
    if (!f || f.trashed) return { status: 404, corpo: Buffer.from('{}') };
    if (metodo === 'PATCH') { Object.assign(f, JSON.parse(corpo)); return json(limpo(f)); }
    return { status: 200, corpo: f.corpo };
  }
}
const limpo = ({ corpo, trashed, ...f }) => f;
