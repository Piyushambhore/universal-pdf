/* eslint-env node */
/* global AbortSignal, atob, btoa, crypto, DOMException, MessageChannel, structuredClone, TextEncoder, TextDecoder, ReadableStream, Response, performance */
// Run the shipped classic scripts without Node module globals, like the offline viewer.
const { PDFDocument } = require('@cantoo/pdf-lib');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const c = vm.createContext({
  console,
  AbortSignal,
  atob,
  btoa,
  crypto,
  fetch,
  DOMException,
  Blob,
  queueMicrotask,
  MessageChannel,
  setTimeout,
  clearTimeout,
  structuredClone,
  DOMMatrix: class {},
  TextEncoder,
  TextDecoder,
  ReadableStream,
  URL,
  URLSearchParams,
  AbortController,
  Response,
  performance,
  document: {
    createElement: () => ({}),
    currentScript: { src: 'file:///android_asset/pdfjs/pdf.legacy.js' },
    baseURI: 'file:///android_asset/pdfjs/',
  },
  navigator: { userAgent: 'Android', platform: 'Linux' },
});
c.window = c;
c.self = c;
(async () => {
  for (const f of ['pdf.worker', 'pdf']) {
    vm.runInContext(
      fs.readFileSync(
        'android/app/src/main/assets/pdfjs/' + f + '.legacy.js',
        'utf8',
      ),
      c,
    );
  }
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Offline viewer test');
  c.bytes = [...(await pdf.save())];
  const d = await vm.runInContext(
    'pdfjsLib.getDocument({data:new Uint8Array(bytes),isEvalSupported:false}).promise',
    c,
  );
  assert.equal(d.numPages, 1);
  const content = await (await d.getPage(1)).getTextContent();
  assert.equal(content.items.map(i => i.str).join(''), 'Offline viewer test');
  await d.destroy();
  console.log('Offline PDF.js smoke test passed');
})().catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
