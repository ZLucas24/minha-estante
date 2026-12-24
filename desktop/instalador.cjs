// Gera o instalador de Windows, também a partir do Linux.
// O empacotador usa o Wine só para extrair o desinstalador; aqui ele usa a leitura
// direta do arquivo, que já existe nele para o macOS, e dispensa o Wine.
const { createRequire } = require('node:module');
const interno = createRequire(require.resolve('electron-builder'));
if (process.platform !== 'win32') {
  const raiz = require('node:path').dirname(interno.resolve('app-builder-lib/package.json'));
  require(`${raiz}/out/util/macosVersion.js`).isMacOsCatalina = () => true;
}
const { build, Platform, Arch } = require('electron-builder');
build({ targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), publish: 'never' })
  .then((a) => console.log(a.join('\n')), (e) => { console.error(e); process.exit(1); });
