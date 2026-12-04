import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, LayoutGrid, ArrowRight } from 'lucide-react';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { Btn, Chip, Dialog, PageTitle, useTilt } from '../components/ui';
import type { SiteTemplateDef } from '../lib/templates';

export default function Sites() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useStore((s) => s.toast);
  const newSession = useStore((s) => s.newSession);
  const applyTemplate = useStore((s) => s.applyTemplate);
  const [create, setCreate] = useState(false);
  const [describe, setDescribe] = useState('');
  const [templates, setTemplates] = useState<SiteTemplateDef[]>([]);
  const tilt = useTilt();

  // The five template documents are a separate chunk until this page opens.
  useEffect(() => {
    let alive = true;
    void import('../lib/templates').then((module) => {
      if (alive) setTemplates(module.SITE_TEMPLATES);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden">
      <div className="px-4 pb-10 max-w-[760px]">
        <PageTitle
          actions={
            <Btn variant="primary" onClick={() => setCreate(true)}>
              <Plus size={17} />
              {t('sites.create')}
            </Btn>
          }
        >
          {t('sites.title')}
        </PageTitle>

        <button
          type="button"
          onClick={() => {
            newSession();
            toast(t('sites.createdBlank'));
          }}
          className="w-full mt-2 flex flex-col items-center gap-3 px-6 py-7 group transition-colors"
          style={{ border: '1.5px dashed var(--line-strong)', borderRadius: 16 }}
        >
          <span className="w-[70px] h-[70px] rounded-full grid place-items-center" style={{ background: 'var(--elevated)' }}>
            <Plus size={26} className="transition-transform group-hover:rotate-90" />
          </span>
          <span className="text-[20px] font-semibold">{t('sites.startScratch')}</span>
          <span className="text-[15px] text-[var(--muted)]">{t('sites.startScratchSub')}</span>
        </button>

        <div className="mt-6">
          <div className="flex items-center gap-2">
            <LayoutGrid size={18} className="text-[var(--muted)]" />
            <h2 className="text-[16.5px] font-semibold">{t('sites.templates')}</h2>
          </div>
          <p className="text-[13px] text-[var(--muted)] mt-1">{t('sites.templateHint')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            {templates.map((template) => (
              <div
                key={template.id}
                className="card p-3 flex flex-col gap-2"
                {...tilt}
                style={{ transition: 'transform 180ms var(--ease-out)' }}
              >
                <div
                  className="h-20 rounded-lg relative overflow-hidden"
                  style={{
                    background: `linear-gradient(135deg, color-mix(in srgb, ${template.accent} 22%, var(--panel)), var(--panel))`,
                    border: '1px solid var(--line)',
                  }}
                  aria-hidden
                >
                  <span className="absolute inset-x-3 top-3 h-2 rounded-full" style={{ background: template.accent, opacity: 0.7 }} />
                  <span className="absolute inset-x-3 top-7 h-1.5 w-2/3 rounded-full" style={{ background: 'var(--line-strong)' }} />
                  <span className="absolute inset-x-3 top-10 h-1.5 w-1/2 rounded-full" style={{ background: 'var(--line)' }} />
                </div>
                <div className="flex-1">
                  <div className="text-[15px] font-semibold">{t(`template.${template.id}.name`)}</div>
                  <p className="text-[12.5px] text-[var(--muted)] mt-0.5 leading-relaxed">{t(`template.${template.id}.desc`)}</p>
                  <div className="text-[11.5px] text-[var(--faint)] mt-1.5">
                    {t('sites.fileCount', { count: String(Object.keys(template.files).length) })}
                  </div>
                </div>
                <Btn
                  size="sm"
                  variant="inverse"
                  onClick={() => {
                    const applied = applyTemplate(template);
                    if (!applied) return;
                    navigate('/');
                    toast(t('sites.applied', { name: applied }));
                  }}
                >
                  {t('sites.useTemplate')} <ArrowRight size={14} />
                </Btn>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={create} onClose={() => setCreate(false)} title={t('sites.createTitle')} width={480} sheet>
        <label className="text-[13.5px] text-[var(--muted)]">{t('sites.describe')}</label>
        <textarea
          className="area mt-1"
          rows={4}
          value={describe}
          onChange={(e) => setDescribe(e.target.value)}
          placeholder={t('sites.describePlaceholder')}
        />
        <div className="flex flex-wrap gap-2 mt-3">
          {[t('sites.landing'), t('sites.stores'), t('sites.dashboards'), t('sites.portfolios'), t('sites.docs')].map((k) => (
            <Chip key={k} className="h-7 text-[12.5px]" onClick={() => setDescribe((v) => (v ? `${v} ${k}` : k))}>
              {k}
            </Chip>
          ))}
        </div>
        <div className="flex justify-end mt-4">
          <Btn
            variant="primary"
            disabled={!describe.trim()}
            onClick={() => {
              setCreate(false);
              newSession();
              useStore.getState().send(describe.trim());
              setDescribe('');
            }}
          >
            {t('sites.createWithAgent')}
          </Btn>
        </div>
      </Dialog>
    </div>
  );
}
