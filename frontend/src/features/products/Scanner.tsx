import Ionicons from '@expo/vector-icons/Ionicons';
import { type BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, Text } from '@/components/ui';
import { palette } from '@/lib/theme';

// what sari-sari goods carry (EAN/UPC), plus the code types some suppliers print
const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'] as const;

/** Barcode button: opens the camera (or a field to type the number) and hands back the code. */
export function ScanButton({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('scan.title')}
        onPress={() => setOpen(true)}
        className="h-14 w-14 items-center justify-center rounded-2xl border-2 border-line bg-card active:bg-brand-soft"
      >
        <Ionicons name="barcode-outline" size={30} color={palette.brandInk} />
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        {open && (
          <ScannerSheet
            onClose={() => setOpen(false)}
            onCode={(code) => {
              setOpen(false);
              onCode(code);
            }}
          />
        )}
      </Modal>
    </>
  );
}

function ScannerSheet({ onClose, onCode }: { onClose: () => void; onCode: (code: string) => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [typed, setTyped] = useState('');
  const done = useRef(false); // the camera reports the same code many times a second
  const found = (code: string) => {
    if (done.current || !code.trim()) return;
    done.current = true;
    onCode(code.trim());
  };

  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View className="flex-row items-center justify-between px-4 py-2">
        <Text weight="heading" className="text-2xl">
          {t('scan.title')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onClose}
          className="h-12 w-12 items-center justify-center rounded-full active:bg-brand-soft"
        >
          <Ionicons name="close" size={28} color={palette.fg} />
        </Pressable>
      </View>

      <View className="mx-4 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-fg">
        {permission?.granted ? (
          <CameraView
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
            onBarcodeScanned={(r: BarcodeScanningResult) => found(r.data)}
          />
        ) : (
          <View className="items-center gap-3 p-6">
            <Ionicons name="camera-outline" size={48} color={palette.onBrand} />
            <Text className="text-center text-base text-white">{t('scan.needCamera')}</Text>
            {permission?.canAskAgain !== false && (
              <Button label={t('scan.allowCamera')} onPress={() => void requestPermission()} />
            )}
          </View>
        )}
      </View>

      <View className="gap-3 p-4">
        <Field
          label={t('scan.typeIt')}
          value={typed}
          onChangeText={setTyped}
          keyboardType="number-pad"
          returnKeyType="search"
          onSubmitEditing={() => found(typed)}
        />
        <Button label={t('scan.find')} disabled={!typed.trim()} onPress={() => found(typed)} />
      </View>
    </View>
  );
}
