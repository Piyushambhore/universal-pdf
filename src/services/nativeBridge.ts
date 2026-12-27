import { NativeModules, Platform } from 'react-native';

export interface FolderEntry {
  id: string;
  uri: string;
  name: string;
  type: string | null;
  folder: boolean;
  size?: number;
}

interface UnfoldNativeInterface {
  listFolder(tree: string, parent: string | null): Promise<FolderEntry[]>;
  importContent(
    uri: string,
    limit: number,
  ): Promise<{
    path: string;
    name: string | null;
    type: string | null;
    size: number;
  }>;
  copyToClipboard(text: String): Promise<boolean>;
  speakText(text: String): Promise<boolean>;
  stopSpeaking(): Promise<boolean>;
  getInitialSharedUri(): Promise<string | null>;
  getPdfPageCount(filePath: string): Promise<number>;
  renderPdfPageToPng(
    filePath: string,
    pageIndex: number,
    targetWidth: number,
    outPath: string,
  ): Promise<{
    path: string;
    width: number;
    height: number;
    pageCount: number;
  }>;
  captureDocumentPhoto(): Promise<string | null>;
  warpPerspectiveImage(
    sourcePath: string,
    outPath: string,
    normalizedCorners: number[],
  ): Promise<string>;
  enhanceScannedImage(
    sourcePath: string,
    outPath: string,
    mode: 'auto' | 'shadow_remove' | 'bw' | 'whiteboard',
  ): Promise<string>;
  recognizeTextFromImage(
    imagePath: string,
    language: 'en' | 'hi' | 'mr',
  ): Promise<{ text: string; blockCount: number }>;
  vaultEncryptFile(
    sourcePath: string,
    destPath: string,
    passphrase: string,
  ): Promise<string>;
  vaultDecryptFile(
    sourcePath: string,
    destPath: string,
    passphrase: string,
  ): Promise<string>;
  isBiometricAvailable(): Promise<boolean>;
  authenticateBiometric(title: string, subtitle: string): Promise<boolean>;
  printPdf(filePath: string, jobName: string): Promise<boolean>;
  printHtml(htmlContent: string, jobName: string): Promise<boolean>;
}

const NativeMod: UnfoldNativeInterface | undefined = NativeModules.UnfoldNative;

export const unfoldNative = {
  async listFolder(tree: string, parent: string | null) {
    if (!NativeMod?.listFolder)
      throw new Error('Update the Android app to browse folders.');
    return NativeMod.listFolder(tree, parent);
  },
  async importContent(uri: string, limit: number) {
    if (!NativeMod?.importContent)
      throw new Error('Update the Android app to import files.');
    return NativeMod.importContent(uri, limit);
  },
  async copyToClipboard(text: string): Promise<boolean> {
    if (!NativeMod?.copyToClipboard) return false;
    return NativeMod.copyToClipboard(text);
  },

  async speakText(text: string): Promise<boolean> {
    if (!NativeMod?.speakText) return false;
    return NativeMod.speakText(text);
  },

  async stopSpeaking(): Promise<boolean> {
    if (!NativeMod?.stopSpeaking) return false;
    return NativeMod.stopSpeaking();
  },

  async getInitialSharedUri(): Promise<string | null> {
    if (!NativeMod?.getInitialSharedUri) return null;
    return NativeMod.getInitialSharedUri();
  },

  async getPdfPageCount(filePath: string): Promise<number | null> {
    if (!NativeMod?.getPdfPageCount) return null;
    try {
      return await NativeMod.getPdfPageCount(filePath);
    } catch {
      return null;
    }
  },

  async renderPdfPageToPng(
    filePath: string,
    pageIndex: number,
    targetWidth: number,
    outPath: string,
  ): Promise<{
    path: string;
    width: number;
    height: number;
    pageCount: number;
  } | null> {
    if (!NativeMod?.renderPdfPageToPng) return null;
    return NativeMod.renderPdfPageToPng(
      filePath,
      pageIndex,
      targetWidth,
      outPath,
    );
  },

  async captureDocumentPhoto(): Promise<string | null> {
    if (!NativeMod?.captureDocumentPhoto) {
      throw new Error(`Camera capture unavailable on ${Platform.OS}.`);
    }
    return NativeMod.captureDocumentPhoto();
  },

  async warpPerspectiveImage(
    sourcePath: string,
    outPath: string,
    normalizedCorners: number[],
  ): Promise<string> {
    if (!NativeMod?.warpPerspectiveImage) {
      throw new Error(`Perspective warp unavailable on ${Platform.OS}.`);
    }
    return NativeMod.warpPerspectiveImage(
      sourcePath,
      outPath,
      normalizedCorners,
    );
  },

  async enhanceScannedImage(
    sourcePath: string,
    outPath: string,
    mode: 'auto' | 'shadow_remove' | 'bw' | 'whiteboard',
  ): Promise<string> {
    if (!NativeMod?.enhanceScannedImage) {
      return sourcePath;
    }
    return NativeMod.enhanceScannedImage(sourcePath, outPath, mode);
  },

  async recognizeTextFromImage(
    imagePath: string,
    language: 'en' | 'hi' | 'mr',
  ): Promise<{ text: string; blockCount: number }> {
    if (!NativeMod?.recognizeTextFromImage) {
      throw new Error(`On-device OCR unavailable on ${Platform.OS}.`);
    }
    return NativeMod.recognizeTextFromImage(imagePath, language);
  },

  async vaultEncryptFile(
    sourcePath: string,
    destPath: string,
    passphrase: string,
  ): Promise<string> {
    if (!NativeMod?.vaultEncryptFile) {
      throw new Error(
        `Native vault encryption module unavailable on ${Platform.OS}.`,
      );
    }
    return NativeMod.vaultEncryptFile(sourcePath, destPath, passphrase);
  },

  async vaultDecryptFile(
    sourcePath: string,
    destPath: string,
    passphrase: string,
  ): Promise<string> {
    if (!NativeMod?.vaultDecryptFile) {
      throw new Error(
        `Native vault decryption module unavailable on ${Platform.OS}.`,
      );
    }
    return NativeMod.vaultDecryptFile(sourcePath, destPath, passphrase);
  },

  async isBiometricAvailable(): Promise<boolean> {
    if (!NativeMod?.isBiometricAvailable) return false;
    return NativeMod.isBiometricAvailable();
  },

  async authenticateBiometric(
    title: string,
    subtitle: string,
  ): Promise<boolean> {
    if (!NativeMod?.authenticateBiometric) return false;
    return NativeMod.authenticateBiometric(title, subtitle);
  },

  async printPdf(filePath: string, jobName: string): Promise<boolean> {
    if (!NativeMod?.printPdf) return false;
    return NativeMod.printPdf(filePath, jobName);
  },

  async printHtml(htmlContent: string, jobName: string): Promise<boolean> {
    if (!NativeMod?.printHtml) return false;
    return NativeMod.printHtml(htmlContent, jobName);
  },
};
