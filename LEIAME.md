# Minha Estante, leitor de livros em PDF

`dist/leitor.html` é o app inteiro em um arquivo: abra com dois cliques no Chrome, Edge ou Firefox. Assim, livros e anotações ficam no IndexedDB do navegador, então o arquivo deve continuar na mesma pasta e ser aberto no mesmo navegador. Faça cópias de segurança pelo botão da estante.

- `npm install && npm run build` gera `dist/leitor.html`.
- `npm test` confere as regras; `npm run e2e` usa o app no Chrome (precisa de Playwright e Python com reportlab e Pillow; ajuste `PLAYWRIGHT` e `CHROME` se preciso).
- `src/pdf.js` aplica os temas à página: recolore texto e papel, e preserva fotos.

## Programa de Windows

O mesmo leitor dentro do Electron (`desktop/`). A estante fica em `Documentos/Minha Estante`: PDFs em `Livros`, dados em `estante.json`, uma cópia por dia em `Cópias`. `src/banco.js` escolhe entre o navegador e a pasta.

- `npm run instalador` gera `saida/Instalar Minha Estante.exe` (sem assinatura digital). Funciona no Linux sem Wine.
- `npm run e2e:programa` testa o programa aberto; no Linux sem tela, use `xvfb-run -a`. Aceita uma cópia `.leitor` com seu `dom.pdf` ao lado.
- Ao mudar o formato de `estante.json`, aumente `VERSAO` em `desktop/armazem.cjs` e converta os dados antigos.

## Celular e tablet

`npm run site` gera `docs/`, o site instalável que o GitHub Pages publica. É a mesma página, com um service worker (`site/sw.js`) para abrir sem internet. Os livros nunca passam pelo site: ficam no aparelho e no Google Drive da pessoa.

## Sincronização

Usa a pasta `Minha Estante` do Google Drive da pessoa, com a permissão `drive.file` (só os arquivos que o leitor criou).

- `src/juntar.js`: regras para juntar aparelhos. Título e situação valem pela última edição, a página pela última leitura, e remoções ficam anotadas. O livro é identificado pelo SHA-256 do PDF.
- `src/nuvem.js`: cada aparelho grava só o seu `anotacoes-….json` e lê os dos outros, então ninguém grava por cima de ninguém. PDFs e capas são guardados uma vez.
- `src/sincronia.js`: quando sincronizar e o que mostrar.
- `src/conta.js` (site) e `desktop/conta.cjs` (programa): entrada no Google. No programa, a autorização fica cifrada pelo Windows e a tela não a vê.
- `google.json` tem os identificadores públicos do projeto no Google Cloud (tipos "Aplicativo da Web" e "App para computador"). Vazios, a sincronização não aparece. `google-segredo.json` tem o código que o Google dá ao tipo computador e fica fora do repositório; para compilar, crie com `{"desktop": ""}`.
- `npm run e2e:sincronia` testa o programa e o site trocando dados por um Google de mentira.
