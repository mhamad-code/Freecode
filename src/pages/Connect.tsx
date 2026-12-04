import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { getViewer, GitHubError } from '../lib/github';
import { isGithubTokenRemembered, rememberGithubToken, setGithubToken } from '../lib/githubAuth';
import { Check, ChevronLeft, ExternalLink, Loader2, X } from 'lucide-react';
import { useStore } from '../store';
import logo from '../assets/brand/logo.png';
import { BrandGlyph } from '../components/ServiceLogo';
import { brandColor } from '../lib/brandLogos';
import {
  INTEGRATION_SPECS,
  saveIntegrationToken,
  testIntegration,
} from '../lib/integrationRegistry';
import { Badge } from '../components/ui';

/** Visual metadata only; the API rules come from the integration registry. */
const META: Record<string, { name: string; monogram: string; color: string; description?: string }> = {
  supabase: { name: 'Supabase', monogram: 'Sb', color: '#3ecf8e' },
  github: { name: 'GitHub', monogram: 'G', color: '#24292f' },
  gmail: { name: 'Gmail', monogram: 'M', color: '#ea4335', description: 'Read, search and draft email on your behalf.' },
  gcal: { name: 'Google Calendar', monogram: '31', color: '#4285f4', description: 'Read your calendars and create events.' },
  gdrive: { name: 'Google Drive', monogram: '▲', color: '#0f9d58', description: 'Access files and folders in your Drive.' },
  slack: { name: 'Slack', monogram: '#', color: '#4a154b', description: 'Read channels and post messages as you.' },
  notion: { name: 'Notion', monogram: 'N', color: '#111111', description: 'Read and write pages in your workspace.' },
  linear: { name: 'Linear', monogram: 'L', color: '#5e6ad2', description: 'Read issues and create or update them.' },
  figma: { name: 'Figma', monogram: 'F', color: '#a259ff', description: 'Read files and export assets.' },
  vercel: { name: 'Vercel', monogram: 'V', color: '#000000', description: 'Read projects and trigger deployments.' },
  stripe: { name: 'Stripe', monogram: 'st', color: '#635bff' },
  sentry: { name: 'Sentry', monogram: 'S', color: '#362d59', description: 'Read issues and stack traces.' },
  posthog: { name: 'PostHog', monogram: 'P', color: '#f54e00', description: 'Query product analytics.' },
  jira: { name: 'Jira', monogram: 'J', color: '#0052cc' },
  asana: { name: 'Asana', monogram: 'A', color: '#f06a6a' },
  zapier: { name: 'Zapier', monogram: 'Z', color: '#ff4f00' },
};

export default function Connect({ onDone }: { onDone: (id?: string) => void }) {
  const { service = 'supabase' } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const cfg = META[service] ?? {
    name: service,
    monogram: service.slice(0, 2).toUpperCase(),
    color: '#444',
  };
  const spec = INTEGRATION_SPECS[service];
  const fields = spec?.fields ?? [];
  const blocked = Boolean(spec && spec.basis !== 'ready');
  const canToken = Boolean(spec?.probe) && !blocked;

  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    fields.forEach((field) => {
      init[field.key] = field.value ?? '';
    });
    return init;
  });
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  const connectIntegration = useStore((s) => s.connectIntegration);
  const [remember, setRemember] = useState(() => isGithubTokenRemembered());

  const required = fields.filter((field) => !field.value);
  const ready = canToken && required.every((field) => values[field.key]?.trim());

  /** GitHub keeps its own flow so the token can be remembered (encrypted). */
  const connectGithub = async () => {
    setState('loading');
    setErrorText('');
    try {
      const viewer = await getViewer((input, init) => fetch(input, init), values.token ?? '');
      setGithubToken(values.token ?? '');
      const stored = await rememberGithubToken(remember ? (values.token ?? '') : '');
      if (!stored && remember) setErrorText(t('github.rememberFailed'));
      saveIntegrationToken('github', values.token ?? '');
      setState('success');
      connectIntegration('github', viewer.login);
      window.setTimeout(() => onDone('github'), 900);
    } catch (error) {
      setState('error');
      setErrorText(
        error instanceof GitHubError
          ? `${error.message} (HTTP ${error.status})`
          : error instanceof Error
            ? error.message
            : 'GitHub could not be reached.',
      );
    }
  };

  /** Every other ready integration is checked with a real API request. */
  const connectToken = async () => {
    setState('loading');
    setErrorText('');
    try {
      const label = await testIntegration(service, values);
      saveIntegrationToken(service, JSON.stringify(values));
      setState('success');
      connectIntegration(service, label);
      window.setTimeout(() => onDone(service), 900);
    } catch (error) {
      setState('error');
      setErrorText(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="connect-root min-h-[100dvh] relative overflow-y-auto" style={{ background: '#fafafa', color: '#111' }}>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,.05) 1px, transparent 1px)', backgroundSize: '24px 24px' }}
        aria-hidden
      />
      <div className="relative min-h-[100dvh] flex flex-col items-center justify-center py-8 px-4">
        <button
          type="button"
          onClick={() => navigate('/integrations')}
          className="mb-4 inline-flex items-center gap-1 text-[13.5px] text-[#6b6b6b] hover:text-[#111]"
        >
          <ChevronLeft size={15} />
          {t('connect.back')}
        </button>

        <div
          className="w-full overflow-hidden relative"
          style={{
            maxWidth: 460,
            background: '#ffffff',
            borderRadius: 16,
            boxShadow: '0 1px 2px rgba(0,0,0,.06), 0 8px 30px rgba(0,0,0,.06)',
            border: '1px solid #efefef',
          }}
        >
          <button
            type="button"
            aria-label="Close"
            onClick={() => navigate('/integrations')}
            className="absolute top-3 right-3 z-10 w-8 h-8 grid place-items-center rounded-full"
            style={{ background: 'rgba(255,255,255,.7)', color: '#6b6b6b' }}
          >
            <X size={17} />
          </button>

          <div
            className="relative flex flex-col items-center justify-center px-6 text-center"
            style={{
              height: 190,
              background: 'linear-gradient(135deg, #e3d2ff 0%, #f1a9bf 45%, #fbc3a0 80%, #ffffff 100%)',
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="grid place-items-center"
                style={{ width: 64, height: 64, borderRadius: 17, background: '#fff', boxShadow: '0 8px 24px rgba(0,0,0,.12)' }}
              >
                <img src={logo} width={40} height={40} alt="Freecode" style={{ borderRadius: 10 }} />
              </span>
              <span className="relative flex flex-col gap-1.5 mx-1" aria-hidden>
                <span className="h-[2px] w-6 rounded-full" style={{ background: '#8b5cf6' }} />
                <span className="h-[2px] w-6 rounded-full" style={{ background: '#fb923c' }} />
              </span>
              <span
                className="grid place-items-center"
                style={{ width: 64, height: 64, borderRadius: 17, background: '#fff', boxShadow: '0 8px 24px rgba(0,0,0,.12)', color: brandColor(service) ?? cfg.color, fontWeight: 700, fontSize: 26 }}
              >
                <BrandGlyph id={service} fallback={cfg.monogram} fallbackColor={cfg.color} size={36} />
              </span>
            </div>
            <h1 className="mt-3 text-[21px] font-bold leading-snug" style={{ color: '#111', maxWidth: 360 }}>
              Freecode wants to connect to your {cfg.name}
            </h1>
          </div>

          {state === 'success' ? (
            <div className="px-6 py-10 flex flex-col items-center text-center">
              <span className="w-14 h-14 rounded-full grid place-items-center" style={{ background: '#e7f5e1', color: '#3f7a2a' }}>
                <Check size={30} />
              </span>
              <div className="text-[20px] font-semibold mt-3">{t('connect.connected')}</div>
              <p className="text-[14px] mt-1" style={{ color: '#777' }}>{t('connect.returning')}</p>
            </div>
          ) : (
            <>
              <div className="px-6 pt-5 pb-4">
                {blocked && spec ? (
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge tone={spec.basis === 'proxy' ? 'warning' : 'neutral'}>
                        {spec.basis === 'proxy' ? t('integrations.needsProxy') : t('integrations.soon')}
                      </Badge>
                    </div>
                    <p className="text-[14.5px] leading-relaxed mt-2" style={{ color: '#4b4b50' }}>
                      {spec.reason}
                    </p>
                    <p className="mt-3 px-3 py-2 rounded-lg text-[13px] leading-relaxed" style={{ background: '#fff7e0', color: '#7a5200', border: '1px solid #f0d9a0' }}>
                      {t('connect.nothingStored')}
                    </p>
                    {spec.docs ? (
                      <a
                        href={spec.docs}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-[13px] mt-3"
                        style={{ color: '#4a3fb5' }}
                      >
                        {t('connect.openDocs')} <ExternalLink size={13} />
                      </a>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    <p className="text-[13.5px] leading-relaxed" style={{ color: '#6b6b6b' }}>
                      {cfg.description ?? spec?.reason}
                    </p>
                    {service === 'github' ? (
                      <p className="text-[12.5px] leading-relaxed" style={{ color: '#6b6b6b' }}>
                        {t('connect.githubNote')}
                      </p>
                    ) : null}
                    {fields.map((field) => (
                      <div key={field.key}>
                        <label htmlFor={field.key} className="text-[14.5px] font-semibold" style={{ color: '#5d5d62' }}>
                          {field.labelKey ? t(field.labelKey) : field.label} {!field.value ? <span style={{ color: '#d33' }}>*</span> : null}
                        </label>
                        {field.helper ? <p className="text-[12.5px] leading-relaxed mt-1" style={{ color: '#7a7a7a' }}>{field.helper}</p> : null}
                        <input
                          id={field.key}
                          type="password"
                          value={values[field.key] ?? ''}
                          onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                          placeholder={field.placeholder}
                          className="mt-1.5 w-full outline-none transition-shadow"
                          style={{ height: 48, borderRadius: 11, background: '#fafafa', border: '1px solid #d9d9de', padding: '0 13px', fontSize: 16, color: '#111' }}
                          dir="ltr"
                        />
                      </div>
                    ))}
                    {service === 'github' ? (
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="mt-0.5" />
                        <span>
                          <span className="text-[14px] font-semibold" style={{ color: '#333' }}>{t('github.remember')}</span>
                          <span className="block text-[12.5px] leading-relaxed" style={{ color: '#7a7a7a' }}>{t('github.rememberHint')}</span>
                        </span>
                      </label>
                    ) : null}
                  </div>
                )}
                {state === 'error' ? (
                  <div className="mt-4 px-3 py-2 rounded-lg text-[13px] leading-relaxed" style={{ background: '#fdecec', color: '#b3261e', border: '1px solid #f5c2c0' }} dir="ltr">
                    {errorText || t('connect.failed')}
                  </div>
                ) : null}
              </div>

              <div className="px-6 py-4" style={{ borderTop: '1px solid #eee' }}>
                {blocked ? (
                  <button
                    type="button"
                    disabled
                    className="w-full inline-flex items-center justify-center font-medium"
                    style={{ height: 48, borderRadius: 11, background: '#eeeeee', color: '#8a8a8a', fontSize: 16 }}
                  >
                    {spec?.basis === 'proxy' ? t('integrations.needsProxy') : t('integrations.soon')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!ready || state === 'loading'}
                    onClick={() => (service === 'github' ? void connectGithub() : void connectToken())}
                    className="w-full inline-flex items-center justify-center gap-2 font-medium transition-transform active:translate-y-px"
                    style={{
                      height: 48,
                      borderRadius: 11,
                      background: ready ? '#6bb34f' : '#b5cfa8',
                      color: ready ? '#12301a' : '#2c3a26',
                      fontSize: 16,
                      cursor: ready ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {state === 'loading' ? <Loader2 size={18} className="animate-spin" /> : null}
                    {state === 'loading' ? t('connect.verifying') : t('connect.verify')}
                  </button>
                )}
                <div className="text-center text-[12.5px] mt-2.5" style={{ color: '#777' }}>
                  {blocked ? t('connect.statesNote') : t('connect.realRequest')}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
