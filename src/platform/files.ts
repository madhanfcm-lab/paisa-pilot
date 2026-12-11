import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './runtime';

export type SaveOutcome = 'saved' | 'shared' | 'cancelled';

/**
 * Save a text file for the user.
 * Browser: normal download. Android: write to the app cache and open the system share sheet, where the user
 * picks the destination (Files, Drive, email…). The result only means the sheet was shown, not where it went.
 */
export async function saveTextFile(name: string, text: string, mime: string): Promise<SaveOutcome> {
  if (!isNative()) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'saved';
  }
  const written = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: name, files: [written.uri], dialogTitle: 'Save or share file' });
    return 'shared';
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) return 'cancelled';
    throw e;
  } finally {
    // the share sheet has its own copy of the grant; remove our temp file shortly afterwards
    setTimeout(() => void Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => undefined), 60_000);
  }
}

/** Read a user-chosen file as text (works for both <input type=file> in browser and WebView). */
export function readFileText(file: File, maxBytes: number): Promise<string> {
  if (file.size > maxBytes) return Promise.reject(new Error(`File is too large (limit ${Math.round(maxBytes / 1024 / 1024)} MB)`));
  return file.text();
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Save binary data (for example a PDF). Same behaviour as saveTextFile: download in the browser, share sheet on Android. */
export async function saveBinaryFile(name: string, bytes: Uint8Array, mime: string): Promise<SaveOutcome> {
  if (!isNative()) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'saved';
  }
  const written = await Filesystem.writeFile({ path: name, data: bytesToBase64(bytes), directory: Directory.Cache });
  try {
    await Share.share({ title: name, files: [written.uri], dialogTitle: 'Save or share file' });
    return 'shared';
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) return 'cancelled';
    throw e;
  } finally {
    setTimeout(() => void Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => undefined), 60_000);
  }
}
