import { Platform } from 'react-native';
import Blob from 'react-native-blob-util';
import { importDocuments, importExternalUri } from '../services/fileService';
import { unfoldNative } from '../services/nativeBridge';
import { dbRepo } from '../storage/database';
import { SECURITY_LIMITS } from '../document-engine/security/fileSecurity';

const source = { uri: 'content://provider/document/42' };
const copy = {
  path: '/private/import_45.pdf',
  name: 'R?sum? 100%.pdf',
  type: 'application/pdf',
  size: 123,
};
const original = Platform.OS;
beforeEach(() => {
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: 'android',
  });
  jest.spyOn(unfoldNative, 'importContent').mockResolvedValue(copy);
  jest.spyOn(dbRepo, 'upsertDocument').mockImplementation(() => {});
});
afterEach(() => {
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: original,
  });
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test('shared content uses the provider name and a private filesystem path', async () => {
  const doc = await importExternalUri(source.uri);
  expect(doc).toMatchObject({
    name: copy.name,
    localPath: copy.path,
    formatId: 'pdf',
    sizeBytes: 123,
  });
  expect(unfoldNative.importContent).toHaveBeenCalledWith(
    source.uri,
    SECURITY_LIMITS.MAX_DOCUMENT_BYTES,
  );
  expect(dbRepo.upsertDocument).toHaveBeenCalledTimes(1);
  expect(Blob.fs.unlink).not.toHaveBeenCalled();
});
test('rejects oversized files before copying, even in mixed selections', async () => {
  const result = await importDocuments([
    { ...source, size: SECURITY_LIMITS.MAX_DOCUMENT_BYTES + 1 },
    source,
  ]);
  expect(result.errors).toHaveLength(1);
  expect(result.imported).toHaveLength(1);
  expect(unfoldNative.importContent).toHaveBeenCalledTimes(1);
});
test('reopening a file reuses the saved reading position and only removes the temporary copy', async () => {
  const existing = await importExternalUri(source.uri);
  if (!existing) throw new Error('Missing fixture');
  existing.localPath = '/private/saved.pdf';
  existing.lastPage = 9;
  jest.spyOn(dbRepo, 'findDuplicateBySha256').mockReturnValue(existing);
  expect(await importExternalUri(source.uri)).toBe(existing);
  expect(Blob.fs.unlink).toHaveBeenCalledWith(copy.path);
  expect(dbRepo.upsertDocument).toHaveBeenCalledTimes(1);
});
test('reports revoked access and continues importing readable files', async () => {
  jest
    .mocked(unfoldNative.importContent)
    .mockRejectedValueOnce(new Error('Access revoked'));
  const result = await importDocuments([source, source]);
  expect(result.errors).toEqual(['Access revoked']);
  expect(result.imported).toHaveLength(1);
});
test('registration failure cleans up the private copy', async () => {
  jest.mocked(dbRepo.upsertDocument).mockImplementation(() => {
    throw new Error('Disk full');
  });
  await expect(importExternalUri(source.uri)).rejects.toThrow('Disk full');
  expect(Blob.fs.unlink).toHaveBeenCalledWith(copy.path);
});
