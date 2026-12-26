import ReactNativeBlobUtil from 'react-native-blob-util';

const CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < len ? bytes[i + 1] : 0;
    const b3 = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (b1 << 16) | (b2 << 8) | b3;
    out += CHARS[(triple >> 18) & 0x3f];
    out += CHARS[(triple >> 12) & 0x3f];
    out += i + 1 < len ? CHARS[(triple >> 6) & 0x3f] : '=';
    out += i + 2 < len ? CHARS[triple & 0x3f] : '=';
  }
  return out;
}

export function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  if (len === 0) {
    return new Uint8Array(0);
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outLen = Math.floor((len * 3) / 4) - pad;
  const out = new Uint8Array(outLen);

  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = CHARS.indexOf(clean[i]);
    const c2 = CHARS.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? 0 : CHARS.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? 0 : CHARS.indexOf(clean[i + 3]);
    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (p < outLen) {
      out[p++] = (triple >> 16) & 0xff;
    }
    if (p < outLen) {
      out[p++] = (triple >> 8) & 0xff;
    }
    if (p < outLen) {
      out[p++] = triple & 0xff;
    }
  }
  return out;
}

export async function readFileAsUint8(localPath: string): Promise<Uint8Array> {
  const cleanPath = localPath.replace(/^file:\/\//, '');
  const b64 = await ReactNativeBlobUtil.fs.readFile(cleanPath, 'base64');
  return base64ToUint8(b64);
}

export async function writeUint8ToFile(
  localPath: string,
  bytes: Uint8Array,
): Promise<void> {
  const cleanPath = localPath.replace(/^file:\/\//, '');
  const b64 = uint8ToBase64(bytes);
  await ReactNativeBlobUtil.fs.writeFile(cleanPath, b64, 'base64');
}
