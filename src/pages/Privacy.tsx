import { ShieldCheck } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { PageTitle } from '../components/ui';

/** Plain-language description of what this build actually stores and sends. */
export default function Privacy() {
  const { t } = useI18n();

  const sections = [
    { title: 'privacy.where', body: 'privacy.whereBody' },
    { title: 'privacy.keys', body: 'privacy.keysBody' },
    { title: 'privacy.network', body: 'privacy.networkBody' },
    { title: 'privacy.log', body: 'privacy.logBody' },
    { title: 'privacy.control', body: 'privacy.controlBody' },
    { title: 'privacy.analytics', body: 'privacy.analyticsBody' },
    { title: 'privacy.limits', body: 'privacy.limitsBody' },
  ];

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden">
      <div className="px-4 pb-10 max-w-[720px]">
        <PageTitle>{t('privacy.title')}</PageTitle>
        <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">{t('privacy.intro')}</p>

        <div className="card p-4 mt-4 flex items-start gap-3">
          <ShieldCheck size={20} className="text-[var(--muted)] flex-none mt-0.5" />
          <p className="text-[13.5px] leading-relaxed">{t('privacy.summary')}</p>
        </div>

        <div className="mt-6 flex flex-col gap-4">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-[16.5px] font-semibold">{t(section.title)}</h2>
              <p className="text-[14px] text-[var(--muted)] leading-relaxed mt-1">{t(section.body)}</p>
            </section>
          ))}
        </div>

        <p className="text-[12.5px] text-[var(--faint)] mt-8">{t('privacy.updated')}</p>
      </div>
    </div>
  );
}
