import { secureStorage } from '@/lib/secure-storage';

/** The store-phone token (see backend /v1/devices). Kept only in this phone's keychain. */
const KEY = 'tindapal.device';

export const getDeviceToken = () => secureStorage.getItem(KEY);
export const saveDeviceToken = (token: string) => secureStorage.setItem(KEY, token);
export const forgetDeviceToken = () => secureStorage.removeItem(KEY);
