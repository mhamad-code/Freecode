import { ExternalLink, Scale } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { PageTitle, SectionTitle } from '../components/ui';

const LICENSES: { name: string; license: string; use: string }[] = [
  { name: 'React', license: 'MIT', use: 'UI runtime' },
  { name: 'Vite', license: 'MIT', use: 'Build tool' },
  { name: 'TypeScript', license: 'Apache-2.0', use: 'Language and type checker' },
  { name: 'Tailwind CSS', license: 'MIT', use: 'Styling' },
  { name: 'Zustand', license: 'MIT', use: 'State store' },
  { name: 'CodeMirror 6', license: 'MIT', use: 'Code editor' },
  { name: 'xterm.js', license: 'MIT', use: 'Terminal renderer' },
  { name: '@webcontainer/api', license: 'MIT', use: 'In-browser Node runtime' },
  { name: 'lucide-react', license: 'ISC', use: 'Interface icons' },
  { name: 'simple-icons', license: 'CC0-1.0', use: 'Service brand marks' },
  { name: 'fflate', license: 'MIT', use: 'ZIP archive for .freecode backups' },
  { name: 'idb', license: 'ISC', use: 'IndexedDB wrapper' },
  { name: 'zod', license: 'MIT', use: 'Schema validation' },
  { name: 'diff', license: 'BSD-3-Clause', use: 'Unified diff' },
  { name: 'date-fns', license: 'MIT', use: 'Date formatting' },
];

export default function About() {
  const { t } = useI18n();

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden">
      <div className="px-4 pb-10 max-w-[760px]">
        <PageTitle>{t('about.title')}</PageTitle>
        <p className="text-[14px] text-[var(--muted)] leading-relaxed">{t('about.intro')}</p>

        <div className="card p-4 mt-4">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-[17px] font-semibold">Freecode</span>
            <span className="text-[12.5px] text-[var(--faint)] font-mono" dir="ltr">0.1.0 · build F8</span>
          </div>
          <p className="text-[13.5px] text-[var(--muted)] mt-1 leading-relaxed">{t('about.build')}</p>
        </div>

        <div className="mt-6">
          <SectionTitle icon={<Scale size={18} />} title={t('about.licenses')} />
          <div className="card mt-2 overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[var(--muted)] text-[11.5px] uppercase tracking-wide">
                  <th className="text-start p-2.5 font-medium">{t('about.package')}</th>
                  <th className="text-start p-2.5 font-medium">{t('about.license')}</th>
                  <th className="text-start p-2.5 font-medium">{t('about.usedFor')}</th>
                </tr>
              </thead>
              <tbody>
                {LICENSES.map((entry) => (
                  <tr key={entry.name} className="border-t border-[var(--line)]">
                    <td className="p-2.5 font-mono" dir="ltr">{entry.name}</td>
                    <td className="p-2.5 whitespace-nowrap">{entry.license}</td>
                    <td className="p-2.5 text-[var(--muted)]">{entry.use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[12.5px] text-[var(--muted)] mt-2 leading-relaxed">{t('about.licensesNote')}</p>
        </div>

        <div className="mt-6">
          <SectionTitle title={t('about.ownLicense')} />
          <p className="text-[13.5px] text-[var(--muted)] leading-relaxed mt-2">{t('about.ownLicenseBody')}</p>
        </div>

        <div className="mt-6">
          <SectionTitle title={t('about.thirdParty')} />
          <p className="text-[13.5px] text-[var(--muted)] leading-relaxed mt-2">{t('about.thirdPartyBody')}</p>
          <a
            className="inline-flex items-center gap-1.5 text-[13.5px] mt-2"
            href="https://github.com/mhamad-code/Freecode"
            target="_blank"
            rel="noreferrer noopener"
          >
            https://github.com/mhamad-code/Freecode <ExternalLink size={13} />
          </a>
        </div>
      </div>
    </div>
  );
}
