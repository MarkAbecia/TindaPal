import { Image } from 'expo-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, ErrorText, Text } from '@/components/ui';
import { type Bucket, MAX_SIDE, pickPhoto, uploadPhoto } from '@/lib/photos';

/** Take or choose a photo; it is shrunk and uploaded at once (needs internet) and the stored
 * path goes to `onChange` (null: removed). `preview` shows what is saved now. */
export function PhotoField({
  label,
  bucket,
  storeId,
  preview,
  onChange,
}: {
  label: string;
  bucket: Bucket;
  storeId: string;
  preview: string | null;
  onChange: (path: string | null) => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const [local, setLocal] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState<'camera' | 'library' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = local ?? (removed ? null : preview);

  const take = async (source: 'camera' | 'library') => {
    setError(null);
    setBusy(source);
    try {
      const uri = await pickPhoto(source, MAX_SIDE[bucket]);
      if (!uri) return;
      await onChange(await uploadPhoto(bucket, storeId, uri));
      setLocal(uri);
    } catch (e) {
      setError((e as Error).message === 'no_permission' ? 'photos.noPermission' : 'photos.uploadFailed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View className="gap-2">
      <Text weight="semibold" className="text-base">
        {label}
      </Text>
      {shown && (
        <Image
          source={{ uri: shown }}
          accessibilityLabel={label}
          contentFit={bucket === 'receipts' ? 'contain' : 'cover'}
          style={{ width: '100%', aspectRatio: bucket === 'receipts' ? 3 / 4 : 1, borderRadius: 16 }}
        />
      )}
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Button
            variant="secondary"
            icon="camera-outline"
            label={t('photos.camera')}
            busy={busy === 'camera'}
            disabled={!!busy}
            onPress={() => take('camera')}
          />
        </View>
        <View className="flex-1">
          <Button
            variant="secondary"
            icon="images-outline"
            label={t('photos.library')}
            busy={busy === 'library'}
            disabled={!!busy}
            onPress={() => take('library')}
          />
        </View>
      </View>
      {shown && (
        <Button
          variant="secondary"
          icon="trash-outline"
          label={t('photos.remove')}
          disabled={!!busy}
          onPress={async () => {
            setError(null);
            try {
              await onChange(null);
              setLocal(null);
              setRemoved(true);
            } catch {
              setError('common.error');
            }
          }}
        />
      )}
      {error && <ErrorText>{t(error)}</ErrorText>}
    </View>
  );
}
