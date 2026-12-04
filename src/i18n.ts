export const translations = {
  id: {
    eyebrow: "LIFEVERSE V1",
    pageTitle: "Pengaturan",
    pageDescription: "Sesuaikan pengalaman bermainmu.",
    category: "UMUM",
    sectionTitle: "Preferensi bahasa",
    sectionDescription:
      "Pilih bahasa yang digunakan di menu dan antarmuka game.",
    languageLabel: "Bahasa game",
    languageDescription:
      "Perubahan diterapkan langsung dan tersimpan di perangkat ini.",
    indonesian: "Bahasa Indonesia",
    english: "English",
    previewLabel: "Pratinjau",
    launchTest: "Jelajahi Yogyakarta",
    testTitle: "Area uji: Yogyakarta",
    testDescription:
      "Jelajahi jalan dan tapak bangunan dari OpenStreetMap dengan elevasi SRTM.",
    returnSettings: "Kembali ke pengaturan",
    desktopHelp:
      "WASD / panah relatif kamera · E interaksi · Shift sprint · seret kamera · scroll zoom",
    touchHelp: "Analog relatif kamera · interaksi dekat pintu · geser putar · cubit zoom",
    openHouseDoor: "Buka pintu",
    enterHouse: "Masuk",
    leaveHouse: "Keluar",
    sprint: "Sprint",
    vehicleAccelerate: "Gas",
    vehicleBrake: "Rem",
    vehicleReverse: "Mundur",
    vehicleLeft: "Kiri",
    vehicleRight: "Kanan",
    characterLoading: "Memuat karakter 3D…",
    characterLoadError: "Model karakter gagal dimuat. Muat ulang halaman untuk mencoba lagi.",
    webglUnsupported: "WebGL tidak tersedia di perangkat atau browser ini.",
    contextLost: "Koneksi grafis terputus. Coba muat ulang halaman.",
    assetCredit: "Karakter manusia oleh Quaternius · CC0",
    mapCredit: "Peta © kontributor OpenStreetMap",
    elevationCredit: "Elevasi SRTM 90m via OpenTopodata",
    storageWarning:
      "Bahasa berubah untuk sesi ini, tetapi tidak dapat disimpan di perangkat.",
    footer: "Fondasi pengaturan LifeVerse",
  },
  en: {
    eyebrow: "LIFEVERSE V1",
    pageTitle: "Settings",
    pageDescription: "Make the experience your own.",
    category: "GENERAL",
    sectionTitle: "Language preferences",
    sectionDescription:
      "Choose the language used throughout the game menus and interface.",
    languageLabel: "Game language",
    languageDescription:
      "Your choice applies immediately and is saved on this device.",
    indonesian: "Bahasa Indonesia",
    english: "English",
    previewLabel: "PREVIEW",
    launchTest: "Explore Yogyakarta",
    testTitle: "Test area: Yogyakarta",
    testDescription:
      "Explore mapped roads and building footprints with SRTM elevation.",
    returnSettings: "Back to settings",
    desktopHelp:
      "WASD / arrows move with camera · E interact · Shift sprint · drag to orbit · scroll to zoom",
    touchHelp: "Camera-relative joystick · interact near doors · drag to orbit · pinch to zoom",
    openHouseDoor: "Open door",
    enterHouse: "Enter",
    leaveHouse: "Exit",
    sprint: "Sprint",
    vehicleAccelerate: "Accelerate",
    vehicleBrake: "Brake",
    vehicleReverse: "Reverse",
    vehicleLeft: "Left",
    vehicleRight: "Right",
    characterLoading: "Loading 3D character…",
    characterLoadError: "The character model failed to load. Reload the page to try again.",
    webglUnsupported: "WebGL is unavailable in this device or browser.",
    contextLost: "The graphics context was lost. Reload the page to try again.",
    assetCredit: "Human character by Quaternius · CC0",
    mapCredit: "Map © OpenStreetMap contributors",
    elevationCredit: "SRTM 90m elevation via OpenTopodata",
    storageWarning:
      "The language changed for this session, but could not be saved on this device.",
    footer: "LifeVerse settings foundation",
  },
} as const;

export type Locale = keyof typeof translations;
export type TranslationKey = keyof (typeof translations)["id"];

export const LANGUAGE_STORAGE_KEY = "lifeverse.settings.language.v1";

export function isLocale(value: string | null): value is Locale {
  return value === "id" || value === "en";
}
