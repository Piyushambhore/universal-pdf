const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build');
const outDirs = [
  path.join(root, 'android', 'app', 'src', 'main', 'assets', 'pdfjs'),
  path.join(root, 'ios', 'Unfold', 'pdfjs'),
];

function transformEsmToGlobal(source, globalName) {
  const exportIdx = source.lastIndexOf('export{');
  if (exportIdx === -1) {
    throw new Error(`Could not find trailing export{} in bundle for ${globalName}`);
  }
  // Classic scripts cannot parse import.meta, even inside an unreachable branch.
  const body = source.slice(0, exportIdx).replace(/import\.meta\.url/g, '__unfoldScriptUrl');
  const tail = source.slice(exportIdx);
  const match = tail.match(/^export\{([^}]+)\};?\s*$/);
  if (!match) {
    throw new Error(`Unexpected export tail format: ${tail.slice(0, 120)}`);
  }
  const pairs = match[1].split(',').map(item => {
    const parts = item.trim().split(/\s+as\s+/);
    if (parts.length === 2) {
      return `${parts[1].trim()}:${parts[0].trim()}`;
    }
    const id = parts[0].trim();
    return `${id}:${id}`;
  });
  return `(function(){const __unfoldScriptUrl = document.currentScript?.src || document.baseURI;\n${body}\nglobalThis.${globalName}={${pairs.join(',')}};\n})();\n`;
}

const pdfSource = fs.readFileSync(path.join(srcDir, 'pdf.min.mjs'), 'utf8');
const workerSource = fs.readFileSync(path.join(srcDir, 'pdf.worker.min.mjs'), 'utf8');

const pdfClassic = transformEsmToGlobal(pdfSource, 'pdfjsLib');
const workerClassic = transformEsmToGlobal(workerSource, 'pdfjsWorker');

const {Script} = require('node:vm');
new Script(pdfClassic);
new Script(workerClassic);
for (const dir of outDirs) {
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'pdf.legacy.js'), pdfClassic, 'utf8');
  fs.writeFileSync(path.join(dir, 'pdf.worker.legacy.js'), workerClassic, 'utf8');
}

console.log('Prepared classic PDF.js offline assets in:', outDirs);
