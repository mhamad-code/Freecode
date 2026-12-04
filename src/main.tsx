import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import { applyLayerTokens } from './lib/layers';
import { hydrateStore, startPersistence } from './lib/persist';
import { hydrateSkills } from './lib/skills';
import { useStore } from './store';
import { loadRememberedGithubToken } from './lib/githubAuth';
import { loadNotifications, syncNotificationChrome } from './lib/notifications';
import './styles/index.css';

applyLayerTokens();

/** Keeps the browser UI colour in step with the active theme token. */
function syncThemeColor(): void {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (value) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', value);
}

async function boot(): Promise<void> {
  // The saved profile is applied before the first render so a reload shows the
  // same chats and files instead of an empty workspace.
  await hydrateStore();
  // Installed skills come from IndexedDB (migrating the old localStorage list).
  try {
    const skills = await hydrateSkills();
    if (skills.length) useStore.getState().setSkills(skills);
  } catch {
    // No IndexedDB: the built-in list already shown stays.
  }
  // A token the user asked to remember is restored before the UI asks for it.
  await loadRememberedGithubToken();
  // The notification centre is local-only and survives reloads.
  const notifications = await loadNotifications();
  useStore.getState().hydrateNotifications(notifications);
  syncNotificationChrome(notifications.filter((n) => !n.read).length);
  startPersistence();
  syncThemeColor();
  // Catalogs of the keyless providers load on their own, so a fresh profile
  // shows real models instead of "0 models" until a button is pressed.
  void import('./lib/freeCatalog')
    .then((mod) => mod.refreshFreeCatalogs())
    .catch(() => undefined);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }
}

void boot();
