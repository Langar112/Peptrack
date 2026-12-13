/**
 * Backup / restore. Data only exists on the phone, so this is the user's
 * safety net for switching phones or reinstalling.
 */
import { Platform } from 'react-native';
import { api } from './api';

const fileName = () => `peptrack-backup-${new Date().toISOString().slice(0, 10)}.json`;

export async function exportBackup(): Promise<void> {
  const json = await api.settings.exportJson();

  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = (globalThis as any).document.createElement('a');
    a.href = url;
    a.download = fileName();
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const file = new File(Paths.cache, fileName());
  if (file.exists) file.delete();
  file.create();
  file.write(json);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save PepTrack backup', UTI: 'public.json' });
}

/** Returns false if the user cancelled the file picker. */
export async function importBackup(): Promise<boolean> {
  const DocumentPicker = await import('expo-document-picker');
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.length) return false;
  const asset = result.assets[0];

  let text: string;
  if (Platform.OS === 'web' && (asset as any).file) {
    text = await (asset as any).file.text();
  } else {
    const { File } = await import('expo-file-system');
    text = await new File(asset.uri).text();
  }
  await api.settings.importJson(text);
  return true;
}
