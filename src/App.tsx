import { lazy, Suspense, useEffect, useState } from "react";
import {
  isLocale,
  LANGUAGE_STORAGE_KEY,
  translations,
  type Locale,
} from "./i18n";

const GameScreen = lazy(() => import("./GameScreen"));

function readSavedSettings(): {
  locale: Locale;
  storageUnavailable: boolean;
} {
  try {
    const savedLocale = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return {
      locale: isLocale(savedLocale) ? savedLocale : "id",
      storageUnavailable: false,
    };
  } catch {
    return { locale: "id", storageUnavailable: true };
  }
}

export default function App() {
  const [initialSettings] = useState(readSavedSettings);
  const [locale, setLocale] = useState<Locale>(initialSettings.locale);
  const [storageUnavailable, setStorageUnavailable] = useState(
    initialSettings.storageUnavailable,
  );
  const [gameOpen, setGameOpen] = useState(false);
  const copy = translations[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `LifeVerse — ${gameOpen ? copy.testTitle : copy.pageTitle}`;
  }, [copy.pageTitle, copy.testTitle, gameOpen, locale]);

  function changeLocale(nextLocale: Locale) {
    setLocale(nextLocale);
    setStorageUnavailable(false);

    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLocale);
    } catch {
      setStorageUnavailable(true);
    }
  }

  if (gameOpen) {
    return (
      <Suspense
        fallback={
          <main className="game-screen game-loading" role="status">
            {copy.characterLoading}
          </main>
        }
      >
        <GameScreen locale={locale} onBack={() => setGameOpen(false)} />
      </Suspense>
    );
  }

  return (
    <main className="settings-page">
      <header className="topbar">
        <div className="brand" aria-label="LifeVerse">
          <span className="brand-mark" aria-hidden="true">
            L
          </span>
          <span className="brand-name">LIFEVERSE</span>
        </div>
        <span className="build-label">{copy.eyebrow}</span>
      </header>

      <div className="settings-layout">
        <aside className="sidebar" aria-label={copy.category}>
          <span className="sidebar-caption">{copy.category}</span>
          <div className="sidebar-item" aria-current="page">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />
              <path d="m19.4 15 .1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .8v.2a1.8 1.8 0 1 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.8l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.8-3H4a1.8 1.8 0 1 1 0-3.6h.2a1.8 1.8 0 0 0 .8-3l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.8V2a1.8 1.8 0 1 1 3.6 0v.2a1.8 1.8 0 0 0 3 .8l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .8 3h.2a1.8 1.8 0 1 1 0 3.6h-.2a1.8 1.8 0 0 0-.8 3Z" />
            </svg>
            <span>{copy.pageTitle}</span>
          </div>
        </aside>

        <section className="content">
          <div className="page-heading">
            <p className="overline">{copy.eyebrow}</p>
            <h1>{copy.pageTitle}</h1>
            <p className="page-description">{copy.pageDescription}</p>
          </div>

          <section className="preference-card" aria-labelledby="language-title">
            <div className="card-heading">
              <div className="language-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3.5 12h17M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
                </svg>
              </div>
              <div>
                <h2 id="language-title">{copy.sectionTitle}</h2>
                <p>{copy.sectionDescription}</p>
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <label htmlFor="game-language">{copy.languageLabel}</label>
                <p id="language-description">{copy.languageDescription}</p>
              </div>
              <div className="select-wrap">
                <select
                  id="game-language"
                  aria-describedby="language-description"
                  value={locale}
                  onChange={(event) => {
                    if (isLocale(event.currentTarget.value)) {
                      changeLocale(event.currentTarget.value);
                    }
                  }}
                >
                  <option value="id">{copy.indonesian}</option>
                  <option value="en">{copy.english}</option>
                </select>
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="m5 7.5 5 5 5-5" />
                </svg>
              </div>
            </div>

            {storageUnavailable && (
              <p className="storage-warning" role="status">
                {copy.storageWarning}
              </p>
            )}
          </section>

          <section className="preview-card" aria-label={copy.previewLabel}>
            <div className="preview-content">
              <p className="preview-label">{copy.previewLabel}</p>
              <h2>{copy.testTitle}</h2>
              <p>{copy.testDescription}</p>
              <button
                className="launch-button"
                onClick={() => setGameOpen(true)}
                type="button"
              >
                {copy.launchTest}
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M4 10h11m-4-4 4 4-4 4" />
                </svg>
              </button>
            </div>
            <div className="preview-orbit orbit-one" aria-hidden="true" />
            <div className="preview-orbit orbit-two" aria-hidden="true" />
            <div className="preview-glow" aria-hidden="true" />
          </section>

          <footer className="page-footer">
            <span className="status-dot" aria-hidden="true" />
            <span>{copy.footer}</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
