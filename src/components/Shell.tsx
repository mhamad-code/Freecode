import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Archive,
  ChevronDown,
  Command as CommandIcon,
  Download,
  Folder,
  LayoutPanelLeft,
  PanelRightOpen,
  Pencil,
  Pin,
  Plus,
  Rocket,
  Settings,
  Settings2,
  SquarePen,
  SquareTerminal,
  FolderOpen,
  X,
  MessageCircle,
  Palette,
  Files,
  ListTree,
} from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { buildFilesZip, downloadArchive } from '../lib/archive';
import { Btn, IBtn, Kbd, Menu, MenuItem, Segmented } from './ui';
import { downloadChat } from '../lib/chatExport';
import { projectPath } from '../lib/projects';

/* ------------------------------- top bar ------------------------------- */
export function TopBar() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.activeSessionId);
  const setActive = useStore((s) => s.setActiveSession);
  const close = useStore((s) => s.closeSession);
  const newSession = useStore((s) => s.newSession);
  const rename = useStore((s) => s.renameSession);
  const duplicate = useStore((s) => s.duplicateSession);
  const togglePin = useStore((s) => s.togglePinSession);
  const toggleArchive = useStore((s) => s.toggleArchiveSession);
  const setProject = useStore((s) => s.setSessionProject);
  const toast = useStore((s) => s.toast);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const projectId = useStore((s) => s.projectId);
  const projectList = useStore((s) => s.projects);
  const newProject = useStore((s) => s.newProject);
  const navigateHome = () => navigate(projectPath(useStore.getState().projectId) || '/');
  const activeSession = sessions.find((s) => s.id === activeId);
  const projects = Array.from(new Set(sessions.map((s) => s.project).filter(Boolean)));
  const currentProject = projectList.find((p) => p.id === projectId);

  /** One chat as a Markdown file: readable outside Freecode, no secrets. */
  const exportChat = (s: Parameters<typeof downloadChat>[0]) => {
    toast(t('sessionmenu.exported', { name: downloadChat(s) }));
  };

  return (
    <div className="flex items-stretch gap-1.5 ps-2 pe-2 shrink-0" style={{ height: 56, paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="flex items-center">
        <Segmented
          ariaLabel="Mode"
          value={mode}
          onChange={(v) => {
            setMode(v);
            navigate('/');
          }}
          options={[
            { value: 'code', label: t('mode.code') },
            { value: 'chat', label: t('mode.chat') },
          ]}
        />
      </div>
      <Menu
        width={250}
        trigger={
          <button
            type="button"
            className="chip h-8 gap-1.5 max-w-[190px] text-[13.5px]"
            aria-label={t('project.switch')}
          >
            <Folder size={15} className="flex-none" />
            <span className="truncate" dir="auto">
              {currentProject?.name ?? t('project.switch')}
            </span>
            <ChevronDown size={13} className="flex-none" />
          </button>
        }
      >
        <div className="drawer-group-label ps-2.5">{t('project.switch')}</div>
        {projectList.map((project) => (
          <MenuItem
            key={project.id}
            icon={project.id === projectId ? <Folder size={14} /> : undefined}
            onClick={() => navigate(projectPath(project.id))}
          >
            <span dir="auto">{project.name}</span>
          </MenuItem>
        ))}
        <div className="my-1 h-px" style={{ background: 'var(--line)' }} />
        <MenuItem
          icon={<Plus size={15} />}
          onClick={() => {
            void newProject().then((id) => navigate(projectPath(id)));
          }}
        >
          {t('project.new')}
        </MenuItem>
      </Menu>
      <div className="ftabs">
        {sessions.map((s) => {
          const active = s.id === activeId;
          return (
            <div
              key={s.id}
              role="tab"
              aria-selected={active}
              data-active={active}
              className="ftab group"
              onClick={() => {
                setActive(s.id);
                navigateHome();
              }}
              onDoubleClick={() => {
                setRenaming(s.id);
                setDraft(s.title);
              }}
              onAuxClick={(e) => e.button === 1 && close(s.id)}
            >
              {renaming === s.id ? (
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => {
                    rename(s.id, draft);
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      rename(s.id, draft);
                      setRenaming(null);
                    }
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  className="flex-1 min-w-0 bg-transparent outline-none text-[14px]"
                  dir="auto"
                />
              ) : (
                <span className="flex-1 truncate" dir="auto">
                  {s.title === 'New chat' ? t('tab.newChat') : s.title}
                </span>
              )}
              <span
                className={clsx('w-2 h-2 rounded-full flex-none', s.status === 'running' && 'animate-pulseDot')}
                style={{
                  background:
                    s.status === 'running'
                      ? 'var(--accent)'
                      : s.status === 'waiting'
                        ? 'var(--warning)'
                        : s.status === 'error'
                          ? 'var(--danger)'
                          : 'color-mix(in srgb, var(--accent) 65%, transparent)',
                }}
                aria-label={s.status}
              />
              <button
                type="button"
                aria-label={t('tab.close')}
                className="close"
                onClick={(e) => {
                  e.stopPropagation();
                  close(s.id);
                }}
              >
                <X size={13} />
              </button>
              {active ? (
                <span onClick={(e) => e.stopPropagation()}>
                  <Menu
                    width={236}
                    trigger={
                      <button
                        type="button"
                        className="close"
                        aria-label={t('sessionmenu.label')}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <ChevronDown size={14} />
                      </button>
                    }
                  >
                    <MenuItem
                      icon={<Pencil size={15} />}
                      onClick={() => {
                        setRenaming(activeId);
                        setDraft(activeSession?.title ?? '');
                      }}
                    >
                      {t('sessionmenu.rename')}
                    </MenuItem>
                    <MenuItem icon={<Files size={15} />} onClick={() => duplicate(activeId)}>
                      {t('sessionmenu.duplicate')}
                    </MenuItem>
                    <MenuItem icon={<Pin size={15} />} onClick={() => togglePin(activeId)}>
                      {activeSession?.pinned ? t('sessionmenu.unpin') : t('sessionmenu.pin')}
                    </MenuItem>
                    <div className="drawer-group-label ps-2.5">{t('sessionmenu.move')}</div>
                    <MenuItem onClick={() => setProject(activeId, '')}>{t('sessionmenu.noProject')}</MenuItem>
                    {projects.map((p) => (
                      <MenuItem key={p} onClick={() => setProject(activeId, p)}>
                        <span dir="auto">{p}</span>
                      </MenuItem>
                    ))}
                    <div className="my-1 h-px" style={{ background: 'var(--line)' }} />
                    <MenuItem
                      icon={<Archive size={15} />}
                      onClick={() => {
                        toggleArchive(activeId);
                        toast(t('sessionmenu.archived'));
                      }}
                    >
                      {activeSession?.archived ? t('sessionmenu.unarchive') : t('sessionmenu.archive')}
                    </MenuItem>
                    <MenuItem icon={<Download size={15} />} onClick={() => activeSession && exportChat(activeSession)}>
                      {t('sessionmenu.export')}
                    </MenuItem>
                    <MenuItem
                      icon={<X size={15} />}
                      danger
                      onClick={() => {
                        close(activeId);
                      }}
                    >
                      {t('sessionmenu.delete')}
                    </MenuItem>
                  </Menu>
                </span>
              ) : null}
            </div>
          );
        })}
        <button
          type="button"
          aria-label={t('tab.newChat')}
          onClick={() => {
            newSession();
            navigateHome();
          }}
          className="mb-1 ms-1 grid place-items-center w-8 h-8 rounded-[9px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)] flex-none"
        >
          <Plus size={20} />
        </button>
      </div>
    </div>
  );
}

/* Rail and the in-panel drawer live in Navigation.tsx. */
export { Rail, Drawer } from './Navigation';

/* ------------------------------- panel toolbar ------------------------------- */
export function PanelToolbar({ showPublish = true }: { showPublish?: boolean }) {
  const { t } = useI18n();
  const setDrawer = useStore((s) => s.setDrawer);
  const openTool = useStore((s) => s.openTool);
  const toolOpen = useStore((s) => s.toolOpen);
  const setToolOpen = useStore((s) => s.setToolOpen);
  const dockOpen = useStore((s) => s.dockOpen);
  const setDockOpen = useStore((s) => s.setDockOpen);
  const activeTool = useStore((s) => s.toolTabs.find((x) => x.id === s.activeToolId));
  const session = useStore((s) => s.sessions.find((x) => x.id === s.activeSessionId));
  const running = session?.status === 'running';
  const toast = useStore((s) => s.toast);

  return (
    <div
      className="flex items-center gap-1 px-3 h-11 shrink-0"
      style={{ background: 'color-mix(in srgb, var(--panel) 82%, transparent)', backdropFilter: 'blur(10px)' }}
    >
      <IBtn label={t('toolbar.drawer')} onClick={() => setDrawer(true)}>
        <PanelRightOpen size={19} className="flip" />
      </IBtn>
      <div className="ms-auto flex items-center gap-0.5">
        <IBtn label={t('toolbar.activity')} active={toolOpen && activeTool?.kind === 'overview'} onClick={() => openTool('overview')}>
          <ListTree size={19} />
        </IBtn>
        <IBtn label={t('toolbar.terminal')} active={dockOpen} onClick={() => setDockOpen(!dockOpen)}>
          <SquareTerminal size={19} />
        </IBtn>
        <IBtn label={t('toolbar.files')} active={toolOpen && activeTool?.kind === 'files'} onClick={() => openTool('files')}>
          <FolderOpen size={19} />
        </IBtn>
        <IBtn label={t('toolbar.layout')} active={toolOpen} onClick={() => setToolOpen(!toolOpen)}>
          <LayoutPanelLeft size={19} />
        </IBtn>
        {showPublish ? (
          <Menu
            width={250}
            trigger={
              <Btn
                variant="primary"
                size="sm"
                disabled={running}
                title={running ? t('toolbar.wait') : undefined}
                className="ms-1.5 h-8 px-2.5 gap-1.5 text-[14.5px]"
              >
                <Rocket size={16} />
                <span>{t('toolbar.publish')}</span>
                <ChevronDown size={14} />
              </Btn>
            }
          >
            <MenuItem
              icon={<Files size={16} />}
              onClick={() => {
                const files = useStore.getState().fileContents;
                downloadArchive('freecode-project.zip', buildFilesZip(files));
                toast(t('toolbar.zipReady'));
              }}
            >
              {t('toolbar.downloadProject')}
            </MenuItem>
            <MenuItem disabled reason={t('toolbar.buildUnavailable')} icon={<Files size={16} />}>
              {t('toolbar.downloadBuild')}
            </MenuItem>
            <MenuItem disabled reason={t('toolbar.githubUnavailable')} icon={<ArrowUpRight size={16} />}>
              {t('toolbar.push')}
            </MenuItem>
            <MenuItem disabled reason={t('toolbar.deployUnavailable')} icon={<Settings2 size={16} />}>
              {t('toolbar.deploySoon')}
            </MenuItem>
          </Menu>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------- command palette ------------------------------- */
type PaletteItem = { id: string; group: string; label: string; icon: ReactNode; shortcut?: string; run: () => void };

export function CommandPalette() {
  const { t } = useI18n();
  const open = useStore((s) => s.paletteOpen);
  const setPalette = useStore((s) => s.setPalette);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const navigate = useNavigate();
  const openTool = useStore((s) => s.openTool);
  const setDockOpen = useStore((s) => s.setDockOpen);
  const dockOpen = useStore((s) => s.dockOpen);
  const sessions = useStore((s) => s.sessions);
  const setActive = useStore((s) => s.setActiveSession);
  const newSession = useStore((s) => s.newSession);
  const setTheme = useStore((s) => s.setTheme);
  const projectFiles = useStore((s) => s.files);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setIdx(0);
    setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  const items: PaletteItem[] = useMemo(() => {
    const actions: PaletteItem[] = [
      { id: 'a1', group: t('palette.actions'), label: t('drawer.newChat'), icon: <SquarePen size={17} />, shortcut: '⌘⇧O', run: () => newSession() },
      { id: 'a2', group: t('palette.actions'), label: t('toolbar.terminal'), icon: <SquareTerminal size={17} />, shortcut: '⌃`', run: () => setDockOpen(!dockOpen) },
      { id: 'a3', group: t('palette.actions'), label: t('toolbar.files'), icon: <Folder size={17} />, shortcut: '⌘⇧E', run: () => openTool('files') },
      { id: 'a4', group: t('palette.actions'), label: t('toolbar.activity'), icon: <ListTree size={17} />, run: () => openTool('overview') },
      { id: 'a5', group: t('palette.actions'), label: t('nav.settings'), icon: <Settings size={17} />, shortcut: '⌘,', run: () => navigate('/settings/general') },
      { id: 'a6', group: t('palette.actions'), label: 'Ember theme', icon: <Palette size={17} />, run: () => setTheme('ember') },
    ];
    const sess: PaletteItem[] = sessions.map((s) => ({
      id: `s-${s.id}`,
      group: t('palette.sessions'),
      label: s.title,
      icon: <MessageCircle size={17} />,
      run: () => { setActive(s.id); navigate(projectPath(useStore.getState().projectId) || '/'); },
    }));
    const flatten = (nodes: typeof projectFiles): string[] =>
      nodes.flatMap((node) => (node.type === 'dir' ? flatten(node.children ?? []) : [node.path]));
    const files: PaletteItem[] = flatten(projectFiles)
      .slice(0, 100)
      .map((f) => ({
        id: `f-${f}`,
        group: t('palette.files'),
        label: f,
        icon: <Files size={17} />,
        run: () => { openTool('editor', f); navigate(projectPath(useStore.getState().projectId) || '/'); },
      }));
    const settings: PaletteItem[] = ['general', 'appearance', 'usage', 'skills', 'project', 'keyboard'].map((s) => ({
      id: `st-${s}`,
      group: t('palette.settings'),
      label: t(`settings.${s}`),
      icon: <Settings size={17} />,
      run: () => navigate(`/settings/${s}`),
    }));
    return [...actions, ...sess, ...files, ...settings];
  }, [dockOpen, navigate, newSession, openTool, projectFiles, sessions, setActive, setDockOpen, setTheme, t]);

  const filtered = items.filter((i) => i.label.toLowerCase().includes(q.replace(/^[>@#/]/, '').toLowerCase()));
  useEffect(() => setIdx(0), [q]);

  if (!open) return null;
  return (
    <div className="z-dialog fixed inset-0 flex items-start justify-center pt-[12vh] px-4">
      <div className="absolute inset-0" style={{ background: 'var(--scrim)', backdropFilter: 'blur(2px)' }} onClick={() => setPalette(false)} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.placeholder')}
        className="popover-surface relative w-full animate-popIn overflow-hidden"
        style={{ maxWidth: 560, borderRadius: 18 }}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--line)]">
          <CommandIcon size={18} className="text-[var(--faint)]" />
          <input
            ref={inputRef}
            value={q}
            placeholder={t('palette.placeholder')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
              if (e.key === 'Enter') { filtered[idx]?.run(); setPalette(false); }
              if (e.key === 'Escape') setPalette(false);
            }}
            className="flex-1 bg-transparent outline-none text-[16.5px]"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="p-6 text-center">
              <div className="text-[15.5px]">{t('palette.noResults', { q })}</div>
              <div className="text-[13.5px] text-[var(--muted)] mt-1">{t('palette.tip')}</div>
            </div>
          ) : (
            filtered.map((item, i) => {
              const showGroup = i === 0 || filtered[i - 1].group !== item.group;
              return (
                <div key={item.id}>
                  {showGroup ? <div className="px-2.5 pt-2 pb-1 text-[11.5px] uppercase tracking-wide text-[var(--faint)]">{item.group}</div> : null}
                  <button
                    type="button"
                    onMouseEnter={() => setIdx(i)}
                    onClick={() => { item.run(); setPalette(false); }}
                    className="w-full flex items-center gap-2.5 h-10 px-2.5 rounded-[9px] text-[15px] text-start"
                    style={{
                      background: i === idx ? 'var(--elevated)' : undefined,
                      borderInlineStart: i === idx ? '2px solid var(--accent)' : '2px solid transparent',
                    }}
                  >
                    <span className="text-[var(--muted)] flex none">{item.icon}</span>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
