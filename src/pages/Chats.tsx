import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, Download, Layers, Pin, PinOff, Plus, Search, Trash2, X } from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { Badge, Btn, Dialog, EmptyState, IBtn, PageTitle } from '../components/ui';
import { downloadChat } from '../lib/chatExport';
import { projectPath } from '../lib/projects';

type Filter = 'all' | 'pinned' | 'archived' | 'attention';

/** Locale-aware relative time without pulling an English-only string into AR. */
function relativeTime(at: number, lang: 'en' | 'ar'): string {
  const diff = Math.round((at - Date.now()) / 60000);
  const rtf = new Intl.RelativeTimeFormat(lang === 'ar' ? 'ar' : 'en', { numeric: 'auto' });
  if (Math.abs(diff) < 60) return rtf.format(diff, 'minute');
  const hours = Math.round(diff / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return rtf.format(days, 'day');
  return rtf.format(Math.round(days / 30), 'month');
}

/** One list for every chat and project, with search, filters and bulk actions. */
export default function Chats() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.activeSessionId);
  const projectId = useStore((s) => s.projectId);
  const setActive = useStore((s) => s.setActiveSession);
  const newSession = useStore((s) => s.newSession);
  const toggleArchive = useStore((s) => s.toggleArchiveSession);
  const togglePin = useStore((s) => s.togglePinSession);
  const closeSession = useStore((s) => s.closeSession);
  const toast = useStore((s) => s.toast);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions
      .filter((s) => {
        if (filter === 'archived') return s.archived;
        if (s.archived) return false;
        if (filter === 'pinned') return s.pinned;
        if (filter === 'attention') return s.status === 'error' || s.status === 'waiting';
        return true;
      })
      .filter((s) => !q || s.title.toLowerCase().includes(q) || s.project.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
  }, [filter, query, sessions]);

  const projects = useMemo(
    () => Array.from(new Set(sessions.map((s) => s.project).filter(Boolean))),
    [sessions],
  );

  const toggleSelected = (id: string) =>
    setSelected((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));

  const bulkArchive = () => {
    for (const id of selected) toggleArchive(id);
    toast(t('chats.archivedDone', { count: selected.length }));
    setSelected([]);
    setSelecting(false);
  };

  const bulkExport = () => {
    let name = '';
    for (const id of selected) {
      const session = sessions.find((s) => s.id === id);
      if (session) name = downloadChat(session);
    }
    if (name) toast(t('chats.exported', { name }));
    setSelected([]);
    setSelecting(false);
  };

  const bulkDelete = () => {
    for (const id of selected) closeSession(id);
    toast(t('chats.deletedDone', { count: selected.length }));
    setSelected([]);
    setSelecting(false);
    setConfirmOpen(false);
  };

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: t('chats.all') },
    { id: 'pinned', label: t('chats.pinned') },
    { id: 'archived', label: t('chats.archived') },
    { id: 'attention', label: t('chats.attention') },
  ];

  return (
    <div className="h-full overflow-y-auto px-[var(--page-pad)] py-4">
      <div className="mx-auto w-full max-w-[760px]">
        <PageTitle
          actions={
            <div className="flex items-center gap-1.5">
              {selecting ? (
                <Btn size="sm" variant="ghost" onClick={() => { setSelecting(false); setSelected([]); }}>
                  {t('chats.cancelSelect')}
                </Btn>
              ) : (
                <Btn size="sm" variant="outline" onClick={() => setSelecting(true)} disabled={!list.length}>
                  {t('chats.select')}
                </Btn>
              )}
              <Btn size="sm" variant="primary" onClick={() => { newSession(); navigate(projectPath(projectId) || '/'); }}>
                <Plus size={15} />
                {t('drawer.newChat')}
              </Btn>
            </div>
          }
        >
          {t('chats.title')}
        </PageTitle>
        <p className="text-[13px] text-[var(--muted)] mt-0.5 mb-3">{t('chats.subtitle')}</p>

        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="input">
              <Search size={16} className="text-[var(--faint)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('chats.search')}
                aria-label={t('chats.search')}
              />
              {query ? (
                <button type="button" aria-label={t('ui.close')} onClick={() => setQuery('')} className="text-[var(--faint)]">
                  <X size={15} />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="tabrow mt-3">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className="tab"
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {selecting ? (
          <div className="sticky top-0 z-10 mt-3 flex flex-wrap items-center gap-2 rounded-[10px] px-2.5 py-2" style={{ background: 'var(--popover)', border: '1px solid var(--line-strong)' }}>
            <span className="text-[13px] font-medium">{t('chats.selected', { count: selected.length })}</span>
            <button
              type="button"
              className="text-[12.5px] text-[var(--accent)] hover:underline"
              onClick={() => setSelected(selected.length === list.length ? [] : list.map((s) => s.id))}
            >
              {t('chats.selectAll')}
            </button>
            <div className="ms-auto flex items-center gap-1">
              <IBtn label={t('chats.archive')} disabled={!selected.length} onClick={bulkArchive}>
                <Archive size={16} />
              </IBtn>
              <IBtn label={t('chats.export')} disabled={!selected.length} onClick={bulkExport}>
                <Download size={16} />
              </IBtn>
              <IBtn label={t('chats.delete')} disabled={!selected.length} onClick={() => setConfirmOpen(true)}>
                <Trash2 size={16} />
              </IBtn>
            </div>
          </div>
        ) : null}

        <div className="mt-2">
          {list.length === 0 ? (
            <EmptyState
              icon={<Layers size={30} />}
              title={sessions.length ? t('chats.emptyFilter') : t('chats.empty')}
              text={sessions.length ? undefined : t('chats.emptyHint')}
              action={
                sessions.length ? undefined : (
                  <Btn variant="primary" onClick={() => { newSession(); navigate(projectPath(projectId) || '/'); }}>
                    {t('drawer.newChat')}
                  </Btn>
                )
              }
            />
          ) : (
            <div className="stagger flex flex-col">
              {list.map((s) => (
                <div
                  key={s.id}
                  className={clsx('chats-row group', s.id === activeId && 'bg-[var(--hover)]')}
                >
                  {selecting ? (
                    <input
                      type="checkbox"
                      checked={selected.includes(s.id)}
                      onChange={() => toggleSelected(s.id)}
                      aria-label={s.title}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                  ) : null}
                  <button
                    type="button"
                    className="flex-1 min-w-0 text-start"
                    onClick={() => {
                      if (selecting) toggleSelected(s.id);
                      else {
                        setActive(s.id);
                        navigate(projectPath(projectId) || '/');
                      }
                    }}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[14px] font-medium truncate" dir="auto">
                        {s.title === 'New chat' ? t('tab.newChat') : s.title}
                      </span>
                      {s.pinned ? <Badge tone="accent">{t('chats.pinned')}</Badge> : null}
                      {s.archived ? <Badge>{t('chats.archived')}</Badge> : null}
                      {s.status === 'error' || s.status === 'waiting' ? (
                        <Badge tone={s.status === 'error' ? 'danger' : 'warning'}>{t('chats.needsAttention')}</Badge>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-[11.5px] text-[var(--faint)]">
                      {s.project ? <span dir="auto">{s.project}</span> : <span>{t('chats.noProject')}</span>}
                      <span>·</span>
                      <span>{relativeTime(s.updatedAt, lang)}</span>
                    </div>
                  </button>
                  <div className="flex items-center gap-0.5 flex-none">
                    <IBtn
                      label={s.pinned ? t('chats.unpin') : t('chats.pin')}
                      onClick={() => togglePin(s.id)}
                      style={{ width: 28, height: 28 }}
                    >
                      {s.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                    </IBtn>
                    <IBtn
                      label={s.archived ? t('chats.unarchive') : t('chats.archive')}
                      onClick={() => toggleArchive(s.id)}
                      style={{ width: 28, height: 28 }}
                    >
                      {s.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                    </IBtn>
                    <IBtn
                      label={t('chats.export')}
                      onClick={() => toast(t('chats.exported', { name: downloadChat(s) }))}
                      style={{ width: 28, height: 28 }}
                    >
                      <Download size={14} />
                    </IBtn>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {projects.length ? (
          <p className="mt-4 text-[12px] text-[var(--faint)]">
            {t('drawer.projects')}: {projects.join(' · ')}
          </p>
        ) : null}
      </div>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('chats.deleteTitle', { count: selected.length })}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setConfirmOpen(false)}>{t('common.cancel')}</Btn>
            <Btn variant="danger" onClick={bulkDelete}>{t('chats.delete')}</Btn>
          </>
        }
      >
        <p className="text-[14px] text-[var(--muted)]">{t('chats.deleteBody')}</p>
      </Dialog>
    </div>
  );
}
