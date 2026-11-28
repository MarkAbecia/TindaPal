import type { ExpoConfig } from 'expo/config';

const bundleId = process.env.APP_BUNDLE_ID ?? 'ph.markabecia.tindapal';

const config: ExpoConfig = {
  name: 'TindaPal',
  slug: 'tindapal',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'tindapal',
  // light only for now; dark mode is Phase 4 (tokens live in src/lib/theme.ts)
  userInterfaceStyle: 'light',
  ios: { bundleIdentifier: bundleId },
  android: {
    package: bundleId,
    adaptiveIcon: {
      backgroundColor: '#0F6B5C',
      foregroundImage: './assets/images/adaptive-icon.png',
    },
  },
  web: { output: 'single', favicon: './assets/images/favicon.png' },
  plugins: [
    'expo-router',
    'expo-localization',
    'expo-secure-store',
    [
      'expo-splash-screen',
      { backgroundColor: '#FBF6EC', image: './assets/images/splash-icon.png', imageWidth: 120 },
    ],
    // barcodes and product/receipt photos; no microphone
    [
      'expo-camera',
      {
        cameraPermission: 'TindaPal uses the camera to scan barcodes and take product photos.',
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'TindaPal uses your photos for product pictures and receipts.',
        cameraPermission: 'TindaPal uses the camera to take product photos and receipts.',
        microphonePermission: false,
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
