/**
 * The API address comes from the environment: apps/mobile/.env locally (see
 * .env.example), eas.json per build profile. Left empty, a development build
 * uses the API on the machine that serves its JavaScript.
 */
const EAS_PROJECT_ID = "2d1ea1fe-ab15-4ad1-b3d9-940b5430523f";
const VARIANTS = {
  development: { name: "Omari Dev", suffix: ".dev" },
  preview: { name: "Omari Preview", suffix: ".preview" },
  production: { name: "Omari", suffix: "" },
};
// Each variant has its own identifier, so a test build installs beside the
// real app and can never be mistaken for it (design 3.4).
const variant = VARIANTS[process.env.APP_VARIANT] ?? VARIANTS.development;
const id = `app.omari.merchant${variant.suffix}`;

export default () => ({
  name: variant.name,
  slug: "omari",
  // The Expo account the builds are made under until the client has its own
  // (build plan 9.0); the project moves with a transfer, not a rebuild.
  owner: "manuru",
  version: "0.1.0",
  // An update reaches only builds whose native parts it was made for: the
  // fingerprint covers the native packages, this file and the icons.
  runtimeVersion: { policy: "fingerprint" },
  updates: {
    url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
    // The app opens at once on what it has; an update waits for the next
    // opening, or for the person to press Update (src/ui/ota.tsx).
    fallbackToCacheTimeout: 0,
  },
  orientation: "portrait",
  scheme: "omari",
  userInterfaceStyle: "light",
  icon: "./assets/icon.png",
  ios: { bundleIdentifier: id, supportsTablet: false },
  android: {
    package: id,
    adaptiveIcon: {
      backgroundColor: "#FFFFFF",
      foregroundImage: "./assets/adaptive-icon.png",
      monochromeImage: "./assets/monochrome-icon.png",
    },
    // Sales and customer records stay off device backups. A restored
    // database would also arrive without its SecureStore key.
    allowBackup: false,
    predictiveBackGestureEnabled: false,
    permissions: [
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
    ],
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        backgroundColor: "#FFFFFF",
        image: "./assets/splash-icon.png",
        imageWidth: 160,
      },
    ],
    ["expo-sqlite", { useSQLCipher: true }],
    "expo-secure-store",
    [
      "expo-image-picker",
      {
        cameraPermission:
          "Omari uses the camera to photograph your Ghana Card, your face and your business documents when you apply.",
        photosPermission:
          "Omari lets you choose a photo of a document you have already taken.",
        // Photos only: no video is ever recorded.
        microphonePermission: false,
      },
    ],
    [
      "expo-location",
      {
        // Asked once, when the owner presses "Use my current location" for a branch.
        locationWhenInUsePermission:
          "Omari uses your location once, when you ask it to, to pin where your branch is.",
        isAndroidBackgroundLocationEnabled: false,
        isIosBackgroundLocationEnabled: false,
      },
    ],
    "expo-document-picker",
    [
      "expo-camera",
      {
        cameraPermission:
          "Omari uses the camera to scan the barcodes of what you sell.",
        // Barcodes only: no video or sound is ever recorded.
        recordAudioAndroid: false,
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          minSdkVersion: 24,
          // Phones in the market are ARM; dropping x86 roughly halves the APK.
          // The development build keeps x86_64 too, so it also runs on an
          // emulator on a developer's machine.
          buildArchs:
            variant.suffix === ".dev"
              ? ["armeabi-v7a", "arm64-v8a", "x86_64"]
              : ["armeabi-v7a", "arm64-v8a"],
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          // The local API is plain http on the LAN; release builds use https.
          usesCleartextTraffic: variant.suffix === ".dev",
        },
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  // Names the Expo project the cloud builds belong to. Not a secret.
  extra: { eas: { projectId: EAS_PROJECT_ID } },
});
