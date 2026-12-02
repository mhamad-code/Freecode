import { Check, Copy, Github, LifeBuoy, Mail, Share2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { useStore } from '../store';
import { Btn, PageTitle, SectionTitle } from '../components/ui';
import { useState } from 'react';

const REPO = 'https://github.com/mhamad-code/Freecode';

export default function Support() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useStore((s) => s.toast);
  const [copied, setCopied] = useState(false);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const shareText = encodeURIComponent(t('support.shareText'));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(origin);
      setCopied(true);
      toast(t('share.linkCopied'));
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast(t('support.copyFailed'));
    }
  };

  const links = [
    { label: 'X', href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(origin)}&text=${shareText}` },
    { label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(origin)}` },
    { label: 'Email', href: `mailto:?subject=Freecode&body=${shareText}%20${encodeURIComponent(origin)}` },
  ];

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden">
      <div className="px-4 pb-10 max-w-[720px]">
        <PageTitle>{t('support.title')}</PageTitle>

        <SectionTitle icon={<Share2 size={18} />} title={t('support.share')} />
        <div className="card p-4 mt-2">
          <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">{t('support.shareBody')}</p>
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <Btn variant="primary" onClick={() => void copy()}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? t('support.copied') : t('share.copyLink')}
            </Btn>
            {links.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noreferrer noopener"
                className="chip h-9 px-3 text-[13px] no-underline"
              >
                {link.label}
              </a>
            ))}
          </div>
          <p className="text-[12px] text-[var(--faint)] mt-3" dir="ltr">{origin}</p>
        </div>

        <div className="mt-6">
          <SectionTitle icon={<LifeBuoy size={18} />} title={t('support.help')} />
          <div className="card mt-2 divide-y divide-[var(--line)]">
            <a
              href={`${REPO}/issues`}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-3 p-3.5 no-underline text-[15px]"
            >
              <Github size={18} className="text-[var(--muted)]" />
              <span className="flex-1">{t('support.reportIssue')}</span>
              <span className="text-[12.5px] text-[var(--faint)]">{t('support.opensGithub')}</span>
            </a>
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-3 p-3.5 no-underline text-[15px]"
            >
              <Github size={18} className="text-[var(--muted)]" />
              <span className="flex-1">{t('support.source')}</span>
              <span className="text-[12.5px] text-[var(--faint)]" dir="ltr">GitHub</span>
            </a>
            <a
              href="mailto:hello@freecode.dev"
              className="flex items-center gap-3 p-3.5 no-underline text-[15px]"
            >
              <Mail size={18} className="text-[var(--muted)]" />
              <span className="flex-1">{t('support.email')}</span>
              <span className="text-[12.5px] text-[var(--faint)]" dir="ltr">hello@freecode.dev</span>
            </a>
            <button
              type="button"
              className="flex items-center gap-3 p-3.5 text-start text-[15px] w-full"
              onClick={() => navigate('/settings/keyboard')}
            >
              <span className="w-[18px] h-[18px] rounded grid place-items-center text-[11px] text-[var(--muted)] border border-[var(--line)]">?</span>
              <span className="flex-1">{t('support.shortcuts')}</span>
            </button>
          </div>
        </div>

        <div className="mt-6">
          <SectionTitle title={t('support.legal')} />
          <div className="card mt-2 flex flex-wrap gap-2 p-3">
            <Btn variant="inverse" onClick={() => navigate('/privacy')}>{t('privacy.title')}</Btn>
            <Btn variant="inverse" onClick={() => navigate('/about')}>{t('about.title')}</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
