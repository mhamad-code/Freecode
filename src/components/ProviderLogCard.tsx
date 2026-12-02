import { useEffect, useState } from 'react';
import { Eraser, RefreshCw } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { Btn, SectionTitle, SettingCard, Switch } from './ui';
import {
  clearProviderLog,
  readProviderLog,
  requestLogEnabled,
  setRequestLogEnabled,
  type ProviderLogEntry,
} from '../lib/providerLog';

/**
 * The provider request log is opt-in. Rows hold no prompts, headers, keys or
 * response text: only provider, model, outcome, status/code and latency.
 */
export default function ProviderLogCard() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(() => requestLogEnabled());
  const [rows, setRows] = useState<ProviderLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!enabled) {
      setRows([]);
      return;
    }
    setLoading(true);
    setRows(await readProviderLog(25));
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return (
    <div className="mt-6">
      <SectionTitle title={t('providers.logTitle')} />
      <SettingCard>
        <div className="flex items-center gap-3 py-3.5 flex-wrap">
          <div className="flex-1 min-w-[220px]">
            <div className="text-[15.5px]">{t('providers.logEnable')}</div>
            <p className="text-[12.5px] text-[var(--muted)] mt-0.5">{t('providers.logHint')}</p>
          </div>
          <Switch
            checked={enabled}
            label={t('providers.logEnable')}
            onChange={(value) => {
              setEnabled(value);
              setRequestLogEnabled(value);
            }}
          />
        </div>
        {enabled ? (
          <>
            <div className="flex items-center gap-2 py-2">
              <Btn size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
                <RefreshCw size={14} /> {t('providers.logRefresh')}
              </Btn>
              <Btn
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await clearProviderLog();
                  setRows([]);
                }}
              >
                <Eraser size={14} /> {t('providers.logClear')}
              </Btn>
              <span className="text-[12px] text-[var(--faint)] ms-auto">
                {t('providers.logCount', { count: String(rows.length) })}
              </span>
            </div>
            {rows.length ? (
              <div className="flex flex-col gap-1 pb-2">
                {rows.map((row) => (
                  <div key={row.id} className="flex items-center gap-2 text-[12.5px] py-1.5 border-t border-[var(--line)]" dir="ltr">
                    <span className="text-[var(--faint)] w-[64px] shrink-0">
                      {new Date(row.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                    <span className="font-mono truncate flex-1">{row.provider}/{row.model}</span>
                    <span style={{ color: row.outcome === 'ok' ? 'var(--success)' : 'var(--danger)' }}>
                      {row.outcome === 'ok' ? 'ok' : row.code ?? 'error'}
                    </span>
                    <span className="text-[var(--faint)] w-[64px] text-end">{row.latencyMs} ms</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[var(--muted)] py-3">{t('providers.logEmpty')}</p>
            )}
          </>
        ) : null}
      </SettingCard>
    </div>
  );
}
