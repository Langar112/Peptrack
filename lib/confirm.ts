import { Alert, Platform } from 'react-native';

/**
 * Cross-platform dialogs. Native uses the system Alert. Web uses an in-app
 * dialog (components/DialogHost) because browser alert/confirm are blocked in
 * sandboxed previews and Alert buttons don't work on web.
 */
export type DialogRequest = {
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** false = info dialog with a single OK button */
  cancellable: boolean;
  resolve: (ok: boolean) => void;
};

let webHandler: ((req: DialogRequest) => void) | null = null;
export function registerDialogHandler(fn: ((req: DialogRequest) => void) | null) {
  webHandler = fn;
}

export function confirm(title: string, message: string, confirmLabel = 'OK', destructive = false): Promise<boolean> {
  if (Platform.OS === 'web') {
    return new Promise((resolve) => {
      if (webHandler) webHandler({ title, message, confirmLabel, destructive, cancellable: true, resolve });
      else resolve(Boolean((globalThis as any).confirm?.(`${title}\n\n${message}`)));
    });
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function notify(title: string, message: string) {
  if (Platform.OS === 'web') {
    if (webHandler) webHandler({ title, message, cancellable: false, resolve: () => {} });
    else (globalThis as any).alert?.(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}
