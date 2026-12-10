import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  BookOpen,
  Bug,
  ChevronDown,
  CircleHelp,
  Flame,
  Folder,
  FolderPlus,
  Gift,
  Grid2x2,
  Home,
  Hourglass,
  Keyboard,
  Languages,
  Layers,
  LayoutPanelTop,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  Pencil,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  UserCircle,
} from 'lucide-react';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { projectPath } from '../lib/projects';
import { THEMES } from '../themes/registry';
import { Btn, Dialog, IBtn, Input, Menu, MenuItem, Segmented, Tip } from './ui';
import { NotificationCenter } from './NotificationCenter';

/* ------------------------------- rail ------------------------------- */
export function Rail() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const setTheme = useStore((s) => s.setTheme);
  const themeId = useStore((s) => s.themeId);
  const lang = useStore((s) => s.lang);
  const setLang = useStore((s) => s.setLang);
  const path = location.pathname;
  const active = (p: string) => path === p || (p !== '/' && path.startsWith(p));

  return (
    <nav
      className="shrink-0 flex flex-col items-center justify-between py-2"
      style={{ width: 'var(--rail-w)' }}
      aria-label={t('nav.home')}
    >
      <div className="flex flex-col items-center gap-1">
        <Tip label={t('nav.home')}>
          <IBtn label={t('nav.home')} active={path === '/'} onClick={() => navigate('/')}>
            <Home size={20} strokeWidth={path === '/' ? 2.2 : 1.7} />
          </IBtn>
        </Tip>
        <Tip label={t('nav.chats')}>
          <IBtn label={t('nav.chats')} active={active('/chats')} onClick={() => navigate('/chats')}>
            <Layers size={20} strokeWidth={active('/chats') ? 2.2 : 1.7} />
          </IBtn>
        </Tip>
        <Tip label={t('nav.sites')}>
          <IBtn label={t('nav.sites')} active={active('/sites')} onClick={() => navigate('/sites')}>
            <LayoutPanelTop size={20} strokeWidth={active('/sites') ? 2.2 : 1.7} />
          </IBtn>
        </Tip>
        <Tip label={t('nav.integrations')}>
          <span className="relative">
            <IBtn label={t('nav.integrations')} active={active('/integrations')} onClick={() => navigate('/integrations')}>
              <Grid2x2 size={20} strokeWidth={active('/integrations') ? 2.2 : 1.7} />
            </IBtn>
          </span>
        </Tip>
        <Tip label={t('drawer.share')}>
          <IBtn label={t('drawer.share')} active={active('/support')} onClick={() => navigate('/support')}>
            <Gift size={20} strokeWidth={active('/support') ? 2.2 : 1.7} />
          </IBtn>
        </Tip>
        <Tip label={t('nav.settings')}>
          <IBtn label={t('nav.settings')} active={active('/settings')} onClick={() => navigate('/settings/general')}>
            <Settings size={20} strokeWidth={active('/settings') ? 2.4 : 1.7} />
          </IBtn>
        </Tip>
      </div>
      <div className="flex flex-col items-center gap-1">
        <NotificationCenter />
        <Menu
          width={240}
          align="start"
          trigger={
            <Tip label={t('nav.help')} side="right">
              <IBtn label={t('nav.help')}>
                <CircleHelp size={19} />
              </IBtn>
            </Tip>
          }
        >
          <MenuItem icon={<BookOpen size={16} />} onClick={() => navigate('/support')}>
            {t('support.title')}
          </MenuItem>
          <MenuItem icon={<Keyboard size={16} />} shortcut="?" onClick={() => navigate('/settings/keyboard')}>
            {t('support.shortcuts')}
          </MenuItem>
          <MenuItem icon={<Bug size={16} />} onClick={() => navigate('/support')}>
            {t('support.reportIssue')}
          </MenuItem>
          <MenuItem icon={<Sparkles size={16} />} onClick={() => navigate('/about')}>
            {t('about.title')}
          </MenuItem>
          <MenuItem icon={<MessageCircle size={16} />} onClick={() => navigate('/privacy')}>
            {t('privacy.title')}
          </MenuItem>
        </Menu>
        <Menu
          width={250}
          align="start"
          trigger={
            <button
              type="button"
              aria-label={t('settings.account')}
              className="grid place-items-center text-[15px] font-semibold"
              style={{
                width: 32,
                height: 32,
                borderRadius: 'var(--r-md)',
                background: 'var(--elevated)',
                border: '1.5px solid var(--line-strong)',
                boxShadow: '0 2px 0 var(--edge)',
              }}
            >
              <UserCircle size={18} />
            </button>
          }
        >
          <MenuItem icon={<UserCircle size={16} />} onClick={() => navigate('/settings/account')}>
            {t('settings.account')}
          </MenuItem>
          <MenuItem icon={<Hourglass size={16} />} onClick={() => navigate('/settings/usage')}>
            {t('settings.usage')}
          </MenuItem>
          <MenuItem icon={<Palette size={16} />} onClick={() => navigate('/settings/appearance')}>
            {t('settings.appearance')}
          </MenuItem>
          <div className="px-2 py-1.5 flex items-center justify-between text-[13px] text-[var(--muted)]">
            <span className="flex items-center gap-2">
              <Languages size={15} /> {t('settings.language')}
            </span>
            <Segmented
              value={lang}
              onChange={(v) => setLang(v)}
              ariaLabel={t('settings.language')}
              options={[
                { value: 'en', label: 'EN' },
                { value: 'ar', label: 'ع' },
              ]}
            />
          </div>
          <div className="px-2 pt-1 pb-2">
            <div className="text-[12px] text-[var(--muted)] mb-1.5">{t('settings.appearance')}</div>
            <div className="grid grid-cols-6 gap-1.5">
              {THEMES.filter((x) => ['dark', 'light', 'ember', 'violet', 'lagoon', 'graphite'].includes(x.id)).map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setTheme(th.id)}
                  aria-label={th.label}
                  className="w-6 h-6 rounded-md"
                  style={{
                    background: th.tokens.bg,
                    border: `1.5px solid ${themeId === th.id ? 'var(--accent)' : 'var(--line-strong)'}`,
                  }}
                />
              ))}
            </div>
          </div>
          <MenuItem icon={<LogOut size={16} />} danger disabled reason={t('account.signOutUnavailable')}>
            {t('account.signOut')}
          </MenuItem>
        </Menu>
      </div>
    </nav>
  );
}

/* ------------------------------- drawer ------------------------------- */
const sameDay = (a: number, b: Date) => {
  const d = new Date(a);
  return d.getFullYear() === b.getFullYear() && d.getMonth() === b.getMonth() && d.getDate() === b.getDate();
};

const statusColor = (status: string) =>
  status === 'running'
    ? 'var(--success)'
    : status === 'waiting'
      ? 'var(--warning)'
      : status === 'error'
        ? 'var(--danger)'
        : 'transparent';

export function Drawer() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const open = useStore((s) => s.drawerOpen);
  const setDrawer = useStore((s) => s.setDrawer);
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.activeSessionId);
  const setActive = useStore((s) => s.setActiveSession);
  const newSession = useStore((s) => s.newSession);
  const toggleArchive = useStore((s) => s.toggleArchiveSession);
  const streak = useStore((s) => s.usage.streak);
  const heat = useStore((s) => s.usage.heat);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const asideRef = useRef<HTMLElement>(null);
  const pressX = useRef(0);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const el = asideRef.current;
    el?.querySelector<HTMLElement>('button, input, [href]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawer(false);
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const focusable = Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), input, [href], [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, setDrawer]);

  const projectList = useStore((s) => s.projects);
  const currentProjectId = useStore((s) => s.projectId);
  const createNewProject = useStore((s) => s.newProject);
  const renameProject = useStore((s) => s.renameProject);
  const visible = sessions.filter((s) => !s.archived);
  const unassigned = visible.filter((s) => !s.project).sort((a, b) => b.updatedAt - a.updatedAt);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const recentGroups = [
    { label: t('drawer.today'), items: unassigned.filter((s) => sameDay(s.updatedAt, today)) },
    { label: t('drawer.yesterday'), items: unassigned.filter((s) => sameDay(s.updatedAt, yesterday)) },
    {
      label: t('drawer.earlier'),
      items: unassigned.filter((s) => !sameDay(s.updatedAt, today) && !sameDay(s.updatedAt, yesterday)),
    },
  ].filter((g) => g.items.length > 0);

  const days = Array.from({ length: 7 }).map((_, i) => {
    const date = new Date(Date.now() - (6 - i) * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    const active = heat.some((c) => c.date === iso && c.minutes > 0);
    return {
      iso,
      active: active || i >= 7 - streak.active,
      today: i === 6,
      label: new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { weekday: 'narrow' }).format(date),
    };
  });

  if (!open) return null;

  const title = (s: { title: string }) => (s.title === 'New chat' ? t('tab.newChat') : s.title);
  const openChat = (id: string) => {
    setActive(id);
    navigate(projectPath(useStore.getState().projectId) || '/');
  };

  const createProject = async () => {
    const name = newName.trim();
    const id = await createNewProject(name || undefined);
    setNewOpen(false);
    setNewName('');
    navigate(projectPath(id));
  };

  const chatRow = (s: (typeof sessions)[number]) => (
    <div key={s.id} className="group flex items-center gap-0.5" style={{ paddingInlineStart: 18 }}>
      <button
        type="button"
        dir="auto"
        onClick={() => openChat(s.id)}
        data-active={s.id === activeId}
        className="drawer-row"
        style={{ height: 36, minHeight: 36 }}
      >
        <MessageCircle size={15} className="text-[var(--muted)] flex-none" />
        <span className="title fade-end">{title(s)}</span>
        <span className="drawer-status chat-status" style={{ background: statusColor(s.status) }} />
      </button>
      <button
        type="button"
        aria-label={t('sessionmenu.archive')}
        onClick={() => toggleArchive(s.id)}
        className="row-action grid place-items-center flex-none rounded-md text-[var(--faint)] hover:text-[var(--text)]"
        style={{ width: 26, height: 26 }}
      >
        <Archive size={14} />
      </button>
    </div>
  );

  return (
    <div className="absolute inset-0" style={{ borderRadius: 'inherit' }}>
      <div className="drawer-scrim" onClick={() => setDrawer(false)} aria-hidden />
      <aside
        ref={asideRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('toolbar.drawer')}
        className="drawer-panel"
        onPointerDown={(e) => {
          pressX.current = e.clientX;
        }}
        onPointerUp={(e) => {
          if (pressX.current - e.clientX > 70) setDrawer(false);
        }}
      >
        <div className="flex items-center gap-2 px-3.5 pt-3.5 pb-2.5 flex-none">
          <span className="text-[19px] font-bold tracking-[-0.01em]">Freecode</span>
          <div className="ms-auto flex items-center gap-0.5">
            <IBtn label={t('drawer.search')} onClick={() => useStore.getState().setPalette(true)}>
              <Search size={18} />
            </IBtn>
            <IBtn label={t('drawer.collapse')} onClick={() => setDrawer(false)}>
              <PanelLeftClose size={18} className="flip" />
            </IBtn>
          </div>
        </div>

        <div className="flex flex-col px-2 flex-none">
          <button
            type="button"
            className="drawer-row"
            onClick={() => {
              newSession();
              navigate('/');
            }}
          >
            <SquarePen size={18} className="text-[var(--muted)]" />
            <span className="title">{t('drawer.newChat')}</span>
          </button>
          <button type="button" className="drawer-row" onClick={() => setNewOpen(true)}>
            <FolderPlus size={18} className="text-[var(--muted)]" />
            <span className="title">{t('drawer.newProject')}</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pt-2">
          <div className="flex items-center gap-1 px-1.5">
            <button
              type="button"
              className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--muted)]"
              onClick={() => setProjectsOpen((v) => !v)}
              aria-expanded={projectsOpen}
            >
              {t('drawer.projects')}
              <ChevronDown size={14} style={{ transform: projectsOpen ? undefined : 'rotate(-90deg)', transition: 'transform .18s' }} />
            </button>
            <div className="ms-auto">
              <IBtn label={t('drawer.newProject')} onClick={() => setNewOpen(true)} style={{ width: 28, height: 28 }}>
                <FolderPlus size={15} />
              </IBtn>
            </div>
          </div>

          {projectsOpen ? (
            <div className="mt-1">
              {projectList.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setNewOpen(true)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] text-[13px] text-[var(--muted)]"
                  style={{ border: '1px dashed var(--line-strong)' }}
                >
                  <FolderPlus size={15} />
                  {t('drawer.emptyProjects')}
                </button>
              ) : (
                projectList.map((project) => {
                  const p = project.name;
                  const chats = visible.filter((s) => s.project === p).sort((a, b) => b.updatedAt - a.updatedAt);
                  const isOpen = !collapsed[project.id];
                  const current = project.id === currentProjectId;
                  return (
                    <div key={project.id} className="mt-0.5">
                      <div className="flex items-center gap-1 rounded-[10px] px-1.5" style={{ minHeight: 36, background: current ? 'var(--hover)' : undefined }}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setCollapsed((c) => ({ ...c, [project.id]: isOpen }))}
                          className="grid place-items-center flex-none w-5 h-9 text-[var(--faint)]"
                          aria-label={isOpen ? t('common.collapse') : t('common.expand')}
                        >
                          <ChevronDown size={13} style={{ transform: isOpen ? undefined : 'rotate(-90deg)', transition: 'transform .18s' }} />
                        </button>
                        <button
                          type="button"
                          onClick={() => { navigate(projectPath(project.id)); setDrawer(false); }}
                          className="flex items-center gap-2 flex-1 min-w-0 h-9 text-start"
                          aria-current={current ? 'page' : undefined}
                        >
                          <Folder size={16} className="text-[var(--muted)] flex-none" />
                          <span className="text-[14px] truncate" dir="auto">{p}</span>
                        </button>
                        <Menu
                          width={200}
                          side="bottom"
                          trigger={
                            <IBtn label={t('ui.more')} style={{ width: 26, height: 26 }}>
                              <MoreHorizontal size={15} />
                            </IBtn>
                          }
                        >
                          <MenuItem
                            icon={<SquarePen size={15} />}
                            onClick={() => {
                              void (async () => {
                                await useStore.getState().openProject(project.id);
                                newSession();
                                navigate(projectPath(project.id));
                              })();
                            }}
                          >
                            {t('drawer.newChat')}
                          </MenuItem>
                          <MenuItem
                            icon={<Pencil size={15} />}
                            onClick={() => {
                              setRenaming(project.id);
                              setRenameDraft(p);
                            }}
                          >
                            {t('sessionmenu.rename')}
                          </MenuItem>
                        </Menu>
                        <IBtn
                          label={t('sessionmenu.rename')}
                          style={{ width: 26, height: 26 }}
                          onClick={() => {
                            setRenaming(project.id);
                            setRenameDraft(p);
                          }}
                        >
                          <Pencil size={14} />
                        </IBtn>
                      </div>
                      {isOpen ? chats.map(chatRow) : null}
                    </div>
                  );
                })
              )}
            </div>
          ) : null}

          <div className="drawer-group-label">{t('drawer.recent')}</div>
          {recentGroups.length === 0 ? (
            <p className="px-2 pb-3 text-[12.5px] text-[var(--muted)]">{t('chats.emptyHint')}</p>
          ) : (
            recentGroups.map((group) => (
              <div key={group.label}>
                <div className="px-1.5 pt-2 pb-0.5 text-[11px] text-[var(--faint)]">{group.label}</div>
                {group.items.map(chatRow)}
              </div>
            ))
          )}
        </div>

        <div className="drawer-footer flex-none">
          <button type="button" className="flex items-center gap-2 text-[14px]" onClick={() => navigate('/support')}>
            <Gift size={17} />
            <span>{t('drawer.share')}</span>
          </button>
          <div className="flex items-center gap-1.5 text-[13px]">
            <Flame size={15} style={{ color: 'var(--cmd)' }} />
            <span className="whitespace-nowrap">{t('drawer.streak', { n: streak.current })}</span>
            <span className="ms-auto flex gap-[3px]">
              {days.map((d) => (
                <span key={d.iso} className="flex flex-col items-center gap-1">
                  <span
                    className="grid place-items-center"
                    style={{
                      width: 13,
                      height: 13,
                      borderRadius: 4,
                      background: d.active ? 'var(--accent)' : 'color-mix(in srgb, var(--elevated) 80%, transparent)',
                      outline: d.today ? '1.5px solid var(--text)' : undefined,
                      outlineOffset: d.today ? 1 : undefined,
                    }}
                  />
                  <span className="text-[9px] text-[var(--faint)]">{d.label}</span>
                </span>
              ))}
            </span>
          </div>
        </div>
      </aside>

      <Dialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title={t('drawer.newProject')}
        width={400}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setNewOpen(false)}>{t('common.cancel')}</Btn>
            <Btn variant="primary" disabled={!newName.trim()} onClick={createProject}>{t('common.create')}</Btn>
          </>
        }
      >
        <label className="text-[13px] text-[var(--muted)]" htmlFor="new-project-name">
          {t('settings.project')}
        </label>
        <Input id="new-project-name" value={newName} onValueChange={setNewName} className="mt-1.5" placeholder={t('chats.project')} />
      </Dialog>

      <Dialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title={t('sessionmenu.rename')}
        width={400}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setRenaming(null)}>{t('common.cancel')}</Btn>
            <Btn
              variant="primary"
              disabled={!renameDraft.trim()}
              onClick={() => {
                const old = renaming;
                const next = renameDraft.trim();
                if (old && next) renameProject(old, next);
                setRenaming(null);
              }}
            >
              {t('common.save')}
            </Btn>
          </>
        }
      >
        <Input value={renameDraft} onValueChange={setRenameDraft} aria-label={t('sessionmenu.rename')} />
      </Dialog>
    </div>
  );
}

