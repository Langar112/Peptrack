import React, { useEffect, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { registerDialogHandler, type DialogRequest } from '@/lib/confirm';

/** In-app confirm/alert dialog used on web (see lib/confirm.ts). */
export function DialogHost() {
  const colors = useColors();
  const [req, setReq] = useState<DialogRequest | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    registerDialogHandler(setReq);
    return () => registerDialogHandler(null);
  }, []);

  if (!req) return null;
  const close = (ok: boolean) => { req.resolve(ok); setReq(null); };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => close(false)}>
      <View style={s.backdrop}>
        <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[s.title, { color: colors.foreground }]}>{req.title}</Text>
          <Text style={[s.msg, { color: colors.mutedForeground }]}>{req.message}</Text>
          <View style={s.row}>
            {req.cancellable ? (
              <TouchableOpacity style={[s.btn, { borderColor: colors.border, borderWidth: 1 }]} onPress={() => close(false)}>
                <Text style={[s.btnText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[s.btn, { backgroundColor: req.destructive ? colors.destructive : colors.primary }]}
              onPress={() => close(true)}
            >
              <Text style={[s.btnText, { color: '#FFFFFF' }]}>{req.cancellable ? req.confirmLabel ?? 'OK' : 'OK'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, borderRadius: 16, borderWidth: 1, padding: 20 },
  title: { fontSize: 17, fontFamily: 'Inter_700Bold' },
  msg: { fontSize: 14, fontFamily: 'Inter_400Regular', lineHeight: 20, marginTop: 8 },
  row: { flexDirection: 'row', gap: 10, marginTop: 20 },
  btn: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 10, minHeight: 44 },
  btnText: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
});
