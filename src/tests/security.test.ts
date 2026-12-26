import {zipSync} from 'fflate';
import {
  SECURITY_LIMITS,
  checkXmlForXxe,
  isSafeArchivePath,
  redactSensitiveLog,
  safeUnzipBuffer,
  sanitizeHtmlOrSvg,
  validateFileSize,
} from '../document-engine/security/fileSecurity';

describe('Document Security & Hardening', () => {
  test('blocks archive directory traversal paths', () => {
    expect(isSafeArchivePath('docs/report.pdf')).toBe(true);
    expect(isSafeArchivePath('../evil.sh')).toBe(false);
    expect(isSafeArchivePath('foo/../../bar.txt')).toBe(false);
    expect(isSafeArchivePath('/etc/passwd')).toBe(false);
    expect(isSafeArchivePath('C:\\Windows\\system32\\cmd.exe')).toBe(false);
    expect(isSafeArchivePath('bad\0name.txt')).toBe(false);
  });

  test('rejects ZIP archives exceeding uncompressed limits (ZIP bomb protection)', () => {
    // 2.5 MB of zeros compresses to a few KB (>100:1 ratio)
    const zeroPayload = new Uint8Array(2 * 1024 * 1024);
    const bombZip = zipSync({'bomb.bin': zeroPayload}, {level: 9});
    const res = safeUnzipBuffer(bombZip);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.check.code).toBe('ZIP_BOMB_RATIO');
    }
  });

  test('rejects ZIP archives exceeding custom uncompressed ceiling', () => {
    const data = new Uint8Array(4096);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = (i * 31) % 256;
    }
    const zip = zipSync({'data.bin': data});
    const res = safeUnzipBuffer(zip, {maxUncompressedBytes: 1024});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.check.code).toBe('ZIP_BOMB_UNCOMPRESSED_SIZE');
    }
  });

  test('detects and blocks XXE entity declarations in XML', () => {
    const evilXml = `<?xml version="1.0"?>
      <!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
      <root>&xxe;</root>`;
    const check = checkXmlForXxe(evilXml);
    expect(check.safe).toBe(false);
    expect(check.code).toBe('XXE_DETECTED');
  });

  test('sanitizes malicious scripts, event handlers, and external URLs from HTML and SVG', () => {
    const dirtyHtml =
      '<div><h1>Hello</h1><script>alert(1)</script><img src="x" onerror="steal()"><a href="javascript:evil()">Click</a><iframe src="https://evil.com"></iframe></div>';
    const res = sanitizeHtmlOrSvg(dirtyHtml, 'html');
    expect(res.sanitized).not.toContain('<script');
    expect(res.sanitized).not.toContain('onerror');
    expect(res.sanitized).not.toContain('javascript:');
    expect(res.sanitized).not.toContain('<iframe');
    expect(res.strippedElements).toBeGreaterThanOrEqual(4);

    const dirtySvg =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch("http://evil")</script><circle cx="10" cy="10" r="5"/></svg>';
    const svgRes = sanitizeHtmlOrSvg(dirtySvg, 'svg');
    expect(svgRes.sanitized).not.toContain('onload');
    expect(svgRes.sanitized).not.toContain('<script');
    expect(svgRes.sanitized).toContain('<circle');
  });

  test('enforces file size bounds and redacts secrets in logs', () => {
    expect(validateFileSize(1024).safe).toBe(true);
    expect(validateFileSize(SECURITY_LIMITS.MAX_DOCUMENT_BYTES + 1).safe).toBe(
      false,
    );
    expect(redactSensitiveLog('unlock failed password=MySecret123 pin=9999')).toBe(
      'unlock failed password=[REDACTED] pin=[REDACTED]',
    );
  });
});
