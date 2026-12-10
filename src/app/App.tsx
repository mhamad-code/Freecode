import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { applyTheme } from '../themes/registry';
import { Drawer, CommandPalette, Rail, TopBar } from '../components/Shell';
import { ToastHost, useMedia } from '../components/ui';
import { syncNotificationChrome } from '../lib/notifications';
import Workspace from '../pages/Workspace';
import Settings from '../pages/Settings';
import Integrations from '../pages/Integrations';
import Connect from '../pages/Connect';
import Sites from '../pages/Sites';
import Support from '../pages/Support';
import Chats from '../pages/Chats';
import Privacy from '../pages/Privacy';
import About from '../pages/About';
import { projectPath } from '../lib/projects';

function useApplyTheme() {
  const themeId = useStore((s) => s.themeId);
  const reduce = useStore((s) => s.settings.reduceMotion);
  const accent = useStore((s) => s.settings.accent);
  useEffect(() => {
    const resolve = () => {
      if (themeId === 'auto') return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      return themeId;
    };
    applyTheme(resolve(), reduce);
    const root = document.documentElement;
    if (accent) {
      root.style.setProperty('--accent', accent);
      root.style.removeProperty('--accent-ink');
      root.style.setProperty('--accent-ink', '#0b0b0c');
    }
    if (themeId !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme(mq.matches ? 'light' : 'dark', reduce);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themeId, reduce, accent]);
}

function useLanguage() {
  const lang = useStore((s) => s.lang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

/** Compact (default) or Comfortable: one attribute drives the whole scale. */
function useInterfaceSize() {
  const size = useStore((s) => s.settings.interfaceSize);
  useEffect(() => {
    document.documentElement.dataset.density = size === 'comfortable' ? 'comfortable' : 'compact';
  }, [size]);
}

function useNotificationChrome() {
  const unread = useStore((s) => s.notifications.filter((n) => !n.read).length);
  useEffect(() => {
    syncNotificationChrome(unread);
  }, [unread]);
}

function useShortcuts() {
  const store = useStore.getState;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement;
      const typing = /input|textarea|select/i.test(target.tagName) || target.isContentEditable;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        store().setPalette(!store().paletteOpen);
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        store().setDrawer(!store().drawerOpen);
      } else if (mod && e.key.toLowerCase() === 'e' && e.shiftKey) {
        e.preventDefault();
        store().openTool('files');
      } else if (mod && e.key === ',') {
        e.preventDefault();
        window.location.hash = '';
        window.history.pushState({}, '', '/settings/general');
        window.dispatchEvent(new PopStateEvent('popstate'));
      } else if (mod && e.key === '`') {
        e.preventDefault();
        store().setDockOpen(!store().dockOpen);
      } else if (mod && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        store().closeSession(store().activeSessionId);
      } else if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        (document.querySelector('textarea[aria-label]') as HTMLTextAreaElement | null)?.focus();
      } else if (e.altKey && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        const modes = ['build', 'plan', 'mission', 'skills'] as const;
        store().setSessionMode(modes[Number(e.key) - 1]);
      } else if (e.key === '?' && !typing) {
        window.location.assign('/settings/keyboard');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [store]);
}

function Chrome({ children }: { children: React.ReactNode }) {
  const isGlass = useStore((s) => {
    const id = s.themeId;
    return ['alpine', 'dune', 'tide', 'blossom', 'ember'].includes(id);
  });
  const isWide = useMedia('(min-width: 1024px)');
  const pathname = useLocation().pathname;
  return (
    <div
      className="h-[100dvh] flex flex-col overflow-hidden"
      style={{ background: 'var(--bg)', backgroundImage: 'var(--bg-image)', backgroundAttachment: 'fixed' }}
    >
      <TopBar />
      <div className="flex-1 min-h-0 flex">
        <Rail />
        <main
          className="relative flex-1 min-w-0 overflow-hidden flex flex-col"
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--r-2xl)',
            marginInlineEnd: isWide ? 8 : 6,
            marginBottom: 8,
            backdropFilter: isGlass ? 'blur(var(--glass-blur))' : undefined,
            WebkitBackdropFilter: isGlass ? 'blur(var(--glass-blur))' : undefined,
          }}
        >
          <div key={pathname} className="route-in flex-1 min-h-0 flex flex-col">
            {children}
          </div>
          {/* The drawer lives inside the panel: the rail and the session tabs stay visible. */}
          <Drawer />
        </main>
      </div>
      <CommandPalette />
      <ToastHost />
    </div>
  );
}

function SettingsRoute() {
  const location = useLocation();
  const tab = location.pathname.replace('/settings/', '') || 'general';
  return <Settings tab={tab} />;
}

/** Shown for the moment a project takes to load; never the old project. */
function BootScreen() {
  const { t } = useI18n();
  return (
    <div className="h-full grid place-items-center gap-3" role="status" aria-live="polite">
      <div className="flex items-center gap-2 text-[15px] text-[var(--muted)]">
        <span className="spinner accent" />
        {t('project.loading')}
      </div>
    </div>
  );
}

/** `/` keeps working: it sends the user to the last project (or a new one). */
function ProjectGate() {
  const navigate = useNavigate();
  const projectId = useStore((s) => s.projectId);
  const loadedProjectId = useStore((s) => s.loadedProjectId);
  const newProject = useStore((s) => s.newProject);
  useEffect(() => {
    let alive = true;
    if (loadedProjectId) {
      navigate(projectPath(loadedProjectId), { replace: true });
      return () => {
        alive = false;
      };
    }
    if (projectId) {
      navigate(projectPath(projectId), { replace: true });
      return () => {
        alive = false;
      };
    }
    void newProject().then((id) => {
      if (alive) navigate(projectPath(id), { replace: true });
    });
    return () => {
      alive = false;
    };
  }, [loadedProjectId, projectId, navigate, newProject]);
  return <BootScreen />;
}

/** One project at `/p/:projectId`; a change in the URL swaps all its state. */
function ProjectView() {
  const params = useParams();
  const routeId = params.projectId ?? '';
  const projectId = useStore((s) => s.projectId);
  const loadedProjectId = useStore((s) => s.loadedProjectId);
  const openProject = useStore((s) => s.openProject);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    void openProject(routeId).then((ok) => {
      if (alive && !ok) setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [routeId, openProject]);

  if (failed) return <Navigate to="/" replace />;
  if (loadedProjectId !== routeId || projectId !== routeId) return <BootScreen />;
  return <Workspace />;
}

function Inner() {
  const navigate = useNavigate();
  return (
    <Routes>
      <Route path="/" element={<ProjectGate />} />
      <Route path="/p/:projectId" element={<ProjectView />} />
      <Route path="/settings" element={<Navigate to="/settings/general" replace />} />
      <Route path="/settings/*" element={<SettingsRoute />} />
      <Route path="/chats" element={<Chats />} />
      <Route path="/integrations" element={<Integrations />} />
      <Route path="/sites" element={<Sites />} />
      <Route path="/support" element={<Support />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/about" element={<About />} />
      <Route path="*" element={<Navigate to="/" replace />} />
      <Route
        path="/connect/:service"
        element={
          <Connect
            onDone={(id) => {
              navigate('/integrations');
              void id;
            }}
          />
        }
      />
    </Routes>
  );
}

export default function App() {
  useApplyTheme();
  useLanguage();
  useInterfaceSize();
  useNotificationChrome();
  useShortcuts();
  const lang = useI18n().lang;
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/connect/:service"
          element={
            <Connect
              onDone={() => {
                window.location.assign('/integrations');
              }}
            />
          }
        />
        <Route
          path="*"
          element={
            <Chrome>
              <Inner />
            </Chrome>
          }
        />
      </Routes>
      <span className="hidden" lang={lang} />
    </BrowserRouter>
  );
}
