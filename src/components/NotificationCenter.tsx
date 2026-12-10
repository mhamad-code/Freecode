import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, Bell, Check, CheckCheck, CircleAlert, Clock, Download, Info, ShieldQuestion, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { projectPath } from '../lib/projects';
import { Popover } from './Popover';
import type { AppNotification, NotificationKind } from '../lib/notifications';

const ICONS: Record<NotificationKind, typeof Bell> = {
  finished: Check,
  permission: ShieldQuestion,
  error: CircleAlert,
  cooldown: Clock,
  update: ArrowUpRight,
  backup: Download,
  transfer: Info,
  runtime: AlertTriangle,
};

const TONES: Record<NotificationKind, string> = {
  finished: 'var(--success)',
  permission: 'var(--warning)',
  error: 'var(--danger)',
  cooldown: 'var(--info)',
  update: 'var(--accent)',
  backup: 'var(--muted)',
  transfer: 'var(--success)',
  runtime: 'var(--warning)',
};

const dayStart = (at: number) => {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Local, opaque notification centre: grouped, filterable, keyboard reachable. */
export function NotificationCenter() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const list = useStore((s) => s.notifications);
  const markAll = useStore((s) => s.markAllNotificationsRead);
  const markRead = useStore((s) => s.markNotificationRead);
  const dismiss = useStore((s) => s.dismissNotification);
  const clear = useStore((s) => s.clearNotifications);
  const setActive = useStore((s) => s.setActiveSession);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'attention'>('all');

  const unread = list.filter((n) => !n.read).length;
  const shown = list.filter((n) =>
    filter === 'all' ? true : !n.resolved && (n.kind === 'permission' || n.kind === 'error'),
  );
  const today = dayStart(Date.now());
  const groups = [
    { key: 'notif.today', items: shown.filter((n) => n.at >= today) },
    { key: 'notif.earlier', items: shown.filter((n) => n.at < today) },
  ];

  const relative = (at: number) => {
    const diff = Math.round((at - Date.now()) / 60000);
    const rtf = new Intl.RelativeTimeFormat(lang === 'ar' ? 'ar' : 'en', { numeric: 'auto' });
    if (Math.abs(diff) < 60) return rtf.format(diff, 'minute');
    const hours = Math.round(diff / 60);
    if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
    return rtf.format(Math.round(hours / 24), 'day');
  };

  const activate = (n: AppNotification) => {
    markRead(n.id);
    setOpen(false);
    if (n.sessionId) {
      setActive(n.sessionId);
      navigate(projectPath(useStore.getState().projectId) || '/');
      return;
    }
    if (n.href) navigate(n.href);
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side="top"
      align="start"
      width={340}
      maxWidth={360}
      panelClassName="p-0"
      role="dialog"
      label={t('notif.title')}
      trigger={
        <button type="button" className="relative grid place-items-center ibtn" aria-label={unread ? `${t('notif.title')} · ${t('notif.badge', { count: unread })}` : t('notif.title')}>
          <Bell size={20} />
          {unread ? (
            <span
              className="absolute -top-0.5 -end-0.5 min-w-[16px] h-[16px] px-1 rounded-full grid place-items-center text-[10px] font-bold"
              style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </button>
      }
    >
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--line)] sticky top-0" style={{ background: 'var(--popover)' }}>
        <span className="text-[15.5px] font-semibold flex-1">{t('notif.title')}</span>
        {unread ? <span className="badge badge-accent">{t('notif.badge', { count: unread })}</span> : null}
      </div>
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-[var(--line)]">
        {(['all', 'attention'] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={clsx('chip', filter === f && 'on')}
            style={{ height: 26, fontSize: 'var(--fs-small)' }}
          >
            {t(f === 'all' ? 'notif.all' : 'notif.attention')}
          </button>
        ))}
      </div>
      <div className="max-h-[52vh] overflow-y-auto">
        {shown.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <Bell size={22} className="mx-auto mb-2 text-[var(--faint)]" />
            <div className="text-[14.5px] font-semibold">{t('notif.empty')}</div>
            <p className="text-[12.5px] text-[var(--muted)] mt-1 leading-relaxed">{t('notif.emptyHint')}</p>
          </div>
        ) : (
          groups.map((group) =>
            group.items.length ? (
              <div key={group.key}>
                <div className="px-3 pt-2.5 pb-1 text-[11px] uppercase tracking-wide text-[var(--faint)]">{t(group.key)}</div>
                {group.items.map((n) => {
                  const Icon = ICONS[n.kind] ?? Bell;
                  return (
                    <div key={n.id} className="relative group flex items-start gap-2.5 px-3 py-2.5 border-b border-[var(--line)] last:border-b-0">
                      <span className="mt-0.5 grid place-items-center flex-none" style={{ color: TONES[n.kind] }}>
                        <Icon size={16} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          {!n.read ? <span className="w-1.5 h-1.5 rounded-full flex-none" style={{ background: 'var(--accent)' }} /> : null}
                          <span className="text-[13.5px] font-semibold leading-snug">{t(n.titleKey, n.vars)}</span>
                        </div>
                        {n.bodyKey ? <p className="text-[12.5px] text-[var(--muted)] mt-0.5 leading-snug">{t(n.bodyKey, n.vars)}</p> : null}
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11px] text-[var(--faint)]">{relative(n.at)}</span>
                          {n.resolved ? <span className="text-[11px] text-[var(--success)]">{t('notif.resolved')}</span> : null}
                          {n.actionKey ? (
                            <button type="button" onClick={() => activate(n)} className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline">
                              {t(n.actionKey)}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={t('notif.dismiss')}
                        onClick={() => dismiss(n.id)}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-[var(--faint)] hover:text-[var(--text)] flex-none"
                        style={{ transition: 'opacity 120ms' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null,
          )
        )}
      </div>
      <div className="flex items-center gap-2 px-3 py-2 border-t border-[var(--line)]" style={{ background: 'var(--popover)' }}>
        <button
          type="button"
          disabled={!unread}
          onClick={() => markAll()}
          className="text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-40 flex items-center gap-1.5"
        >
          <CheckCheck size={14} /> {t('notif.markAll')}
        </button>
        <button
          type="button"
          disabled={!list.length}
          onClick={() => clear()}
          className="ms-auto text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--danger)] disabled:opacity-40 flex items-center gap-1.5"
        >
          <Trash2 size={14} /> {t('notif.clearAll')}
        </button>
      </div>
    </Popover>
  );
}
