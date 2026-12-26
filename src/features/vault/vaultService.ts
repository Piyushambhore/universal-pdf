import * as Keychain from 'react-native-keychain';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  EXPORTS_DIR,
  VAULT_DIR,
  ensureAppDirectories,
  registerLocalFile,
} from '../../services/fileService';
import {unfoldNative} from '../../services/nativeBridge';
import {dbRepo} from '../../storage/database';
import type {DocumentRecord} from '../../types/document';

const VAULT_KEYCHAIN_SERVICE = 'com.unfold.viewer.vault';

export async function isVaultPinConfigured(): Promise<boolean> {
  try {
    const creds = await Keychain.getGenericPassword({
      service: VAULT_KEYCHAIN_SERVICE,
    });
    return Boolean(creds && creds.password);
  } catch {
    return false;
  }
}

export async function setupVaultPin(pin: string): Promise<void> {
  if (pin.trim().length < 4) {
    throw new Error('Vault PIN must be at least 4 characters.');
  }
  await Keychain.setGenericPassword('unfold_vault_user', pin, {
    service: VAULT_KEYCHAIN_SERVICE,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function verifyVaultPin(pin: string): Promise<boolean> {
  const creds = await Keychain.getGenericPassword({
    service: VAULT_KEYCHAIN_SERVICE,
  });
  if (!creds) {
    return false;
  }
  return creds.password === pin;
}

export async function getVaultPassphrase(): Promise<string | null> {
  const creds = await Keychain.getGenericPassword({
    service: VAULT_KEYCHAIN_SERVICE,
  });
  return creds ? creds.password : null;
}

export async function moveDocumentToVault(
  doc: DocumentRecord,
): Promise<DocumentRecord> {
  await ensureAppDirectories();
  const passphrase = await getVaultPassphrase();
  if (!passphrase) {
    throw new Error('Configure a Vault PIN before locking documents.');
  }
  const destPath = `${VAULT_DIR}/${doc.id}.ufv`;
  await unfoldNative.vaultEncryptFile(doc.localPath, destPath, passphrase);

  // Remove plaintext original from open documents folder
  const exists = await ReactNativeBlobUtil.fs
    .exists(doc.localPath)
    .catch(() => false);
  if (exists && !doc.localPath.endsWith('.ufv')) {
    await ReactNativeBlobUtil.fs.unlink(doc.localPath).catch(() => {});
  }

  const updated: DocumentRecord = {
    ...doc,
    localPath: destPath,
    isInVault: true,
    updatedAt: Date.now(),
  };
  dbRepo.upsertDocument(updated);
  return updated;
}

export async function decryptVaultDocumentToTemp(
  doc: DocumentRecord,
): Promise<DocumentRecord> {
  await ensureAppDirectories();
  const passphrase = await getVaultPassphrase();
  if (!passphrase) {
    throw new Error('Vault is locked.');
  }
  const tempPath = `${EXPORTS_DIR}/vault_tmp_${doc.id}_${doc.name}`;
  await unfoldNative.vaultDecryptFile(doc.localPath, tempPath, passphrase);
  return {
    ...doc,
    localPath: tempPath,
  };
}

export async function removeDocumentFromVault(
  doc: DocumentRecord,
): Promise<DocumentRecord> {
  const decryptedTemp = await decryptVaultDocumentToTemp(doc);
  const restored = await registerLocalFile(decryptedTemp.localPath, {
    displayName: doc.name,
    mimeType: doc.mimeType,
    isInVault: false,
  });
  await ReactNativeBlobUtil.fs.unlink(doc.localPath).catch(() => {});
  dbRepo.deleteDocument(doc.id);
  dbRepo.upsertDocument(restored);
  return restored;
}

export async function purgeVaultTempPreviews(): Promise<void> {
  const exists = await ReactNativeBlobUtil.fs
    .exists(EXPORTS_DIR)
    .catch(() => false);
  if (!exists) {
    return;
  }
  const files = await ReactNativeBlobUtil.fs.lstat(EXPORTS_DIR).catch(() => []);
  for (const f of files) {
    if (f.filename.startsWith('vault_tmp_')) {
      await ReactNativeBlobUtil.fs.unlink(f.path).catch(() => {});
    }
  }
}
