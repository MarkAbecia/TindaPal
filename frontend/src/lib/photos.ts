import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { uuid } from '@/features/sales/cart';
import { supabase } from '@/lib/supabase';

export type Bucket = 'product-photos' | 'receipts';

/** Longest side kept: a product tile needs little; a receipt must stay readable. */
export const MAX_SIDE: Record<Bucket, number> = { 'product-photos': 512, receipts: 1280 };

/** Camera or gallery → a shrunk JPEG on the phone, or null if the user backed out.
 * Throws 'no_permission' when the camera/photos were refused. */
export async function pickPhoto(source: 'camera' | 'library', maxSide: number): Promise<string | null> {
  const perm =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('no_permission');
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const res =
    source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled) return null;
  const { uri, width, height } = res.assets[0];
  const resize = width >= height ? { width: Math.min(width, maxSide) } : { height: Math.min(height, maxSide) };
  const image = await ImageManipulator.manipulate(uri).resize(resize).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 })).uri;
}

/** Uploads to '<store>/<random>.jpg' (the folder the storage policies check) and returns the path. */
export async function uploadPhoto(bucket: Bucket, storeId: string, uri: string): Promise<string> {
  const path = `${storeId}/${uuid()}.jpg`;
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: 'image/jpeg' });
  if (error) throw error;
  return path;
}

/** Best effort: a file left behind only costs storage. */
export async function removePhoto(bucket: Bucket, path: string) {
  await supabase.storage.from(bucket).remove([path]);
}

export const productPhotoUrl = (path: string) => supabase.storage.from('product-photos').getPublicUrl(path).data.publicUrl;

/** Receipts are private: a link that works for an hour. */
export async function receiptUrl(path: string) {
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}
