import { useMemo, useState } from 'react';
import { ArrowUpRight, Check, KeyRound, Loader2 } from 'lucide-react';
import { Btn, Dialog, Input } from './ui';
import { useI18n } from '../lib/i18n';
import { useStore } from '../store';
import { useCatalog } from '../lib/useCatalog';
import { buildCatalog, flattenCatalog, pickDefaultModel } from '../lib/modelCatalog';
import { PRESETS, customProvider, type Preset } from '../engine/providers/builtin/presets';
import { loadProviders, putProviderKey, saveProviders } from '../lib/providersStore';
import { testProviderConnection } from '../lib/modelProbe';
import { VaultSaveError } from '../storage/vaultDiagnostics';

/** First-class "add your key" path, shown where a chat cannot start. */
export default function ProviderOnboarding({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const providers = useCatalog();
  const toast = useStore((s) => s.toast);
  const setModel = useStore((s) => s.setModel);
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const hasWorking = useMemo(() => {
    const models = flattenCatalog(buildCatalog(providers, false));
    return Boolean(pickDefaultModel(models));
  }, [providers]);
  if (hasWorking) return null;

  const quick = PRESETS.filter((p) =>
    ['openrouter', 'gemini', 'groq', 'anthropic', 'openai'].includes(p.id),
  );

  const choose = (next: Preset | 'custom') => {
    if (next === 'custom') {
      setPreset(null);
      setBaseUrl('');
    } else {
      setPreset(next);
      setBaseUrl(next.baseUrl);
    }
    setKey('');
    setOpen(true);
  };

  const save = async () => {
    const url = baseUrl.trim().replace(/\/$/, '');
    if (!url) {
      toast(t('providers.baseUrlRequired'));
      return;
    }
    setBusy(true);
    try {
      const list = loadProviders();
      let id: string;
      let label: string;
      if (preset) {
        id = preset.id;
        label = preset.label;
      } else {
        id = `custom-${Date.now().toString(36)}`;
        label = url.replace(/^https?:\/\//, '').split('/')[0];
      }
      let config = list.find((p) => p.id === id);
      if (!config) {
        config = preset
          ? { ...customProvider(list.length), id, label, protocol: preset.protocol }
          : { ...customProvider(list.length), id, label };
        config.catalog = preset
          ? { ...config.catalog, path: preset.protocol === 'anthropic' ? '' : '/models', parser: 'openai' }
          : config.catalog;
        config.keys = [{ id: '0', label: preset?.keyLabel ?? 'API key', enabled: true }];
      }
      config = {
        ...config,
        baseUrl: url,
        enabled: true,
        auth: { type: 'bearer' },
      };
      const next = config.kind === 'builtin-free' ? list : [...list.filter((p) => p.id !== id), config];
      saveProviders(next);

      const value = key.trim();
      if (value) {
        try {
          await putProviderKey(id, value);
        } catch (err) {
          const code = err instanceof VaultSaveError ? err.code : 'write';
          toast(t('providers.keyFailedCode', { reason: t(`vault.${code}`) }));
          return;
        }
      }
      const result = await testProviderConnection(id);
      saveProviders(loadProviders());
      if (result.state === 'ok' && result.modelId) {
        // A tested model that supports tools becomes the active one.
        setModel(result.modelId);
        toast(t('providers.readyToChat', { model: result.modelId }));
        setOpen(false);
        setKey('');
      } else if (result.state === 'ok') {
        toast(t('providers.testNoModel'));
      } else {
        toast(t('providers.keySavedUntested'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`card ${compact ? 'p-3' : 'p-3.5'} mt-4 w-full max-w-[460px] text-start`}>
      <div className="flex items-center gap-2">
        <KeyRound size={17} className="text-[var(--accent)]" />
        <span className="text-[14.5px] font-semibold">{t('onboarding.title')}</span>
      </div>
      <p className="text-[12.5px] text-[var(--muted)] mt-1">{t('onboarding.desc')}</p>
      <div className="grid grid-cols-2 gap-1.5 mt-2.5 sm:grid-cols-3">
        {quick.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => choose(p)}
            className="chip h-9 justify-center text-[12.5px] hover:border-[var(--accent)]"
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => choose('custom')}
          className="chip h-9 justify-center text-[12.5px] hover:border-[var(--accent)]"
        >
          {t('onboarding.custom')}
        </button>
      </div>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={preset ? t('providers.addNamed', { name: preset.label }) : t('onboarding.custom')}
        width={480}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Btn>
            <Btn variant="primary" disabled={busy || !baseUrl.trim()} onClick={() => void save()}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {busy ? t('providers.testingConnection') : t('common.save')}
            </Btn>
          </>
        }
      >
        <label className="text-[13px] text-[var(--muted)]">{t('providers.baseUrl')}</label>
        <Input
          value={baseUrl}
          onValueChange={setBaseUrl}
          className="mt-1 font-mono text-[13px]"
          placeholder="https://…/v1"
        />
        <label className="text-[13px] text-[var(--muted)] mt-3 block">{preset?.keyLabel ?? t('providers.apiKey')}</label>
        <Input
          value={key}
          onValueChange={setKey}
          type="password"
          className="mt-1 font-mono"
          placeholder="sk-…"
        />
        {preset?.consoleUrl ? (
          <a
            href={preset.consoleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12.5px] mt-2 text-[var(--accent)] hover:underline"
          >
            {t('onboarding.getKey')}
            <ArrowUpRight size={13} />
          </a>
        ) : null}
        <p className="text-[12px] text-[var(--muted)] mt-2">{t('providers.stored')}</p>
      </Dialog>
    </div>
  );
}
