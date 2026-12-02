import { useState } from 'react';
import {
  ChevronDown,
  Clock,
  KeyRound,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStore } from '../store';
import { useI18n } from '../lib/i18n';
import { Badge, Btn, Dialog, Input, PageTitle, Switch } from './ui';
import type { McpServer } from '../lib/types';

type Policy = 'ask' | 'allow' | 'auto' | 'block';

const SERVER_POLICIES: { value: 'ask' | 'auto' | 'block'; key: string }[] = [
  { value: 'ask', key: 'mcp.policyAsk' },
  { value: 'auto', key: 'mcp.policyAuto' },
  { value: 'block', key: 'mcp.policyBlock' },
];

const TOOL_POLICIES: { value: 'ask' | 'allow' | 'block'; key: string }[] = [
  { value: 'ask', key: 'mcp.toolAsk' },
  { value: 'allow', key: 'mcp.toolAllow' },
  { value: 'block', key: 'mcp.toolBlock' },
];

function PolicyRow({
  value,
  options,
  onChange,
  label,
}: {
  value: Policy;
  options: { value: Policy; key: string }[];
  onChange: (value: Policy) => void;
  label: string;
}) {
  const { t } = useI18n();
  return (
    <label className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
      <span>{label}</span>
      <select
        className="chip h-8 text-[12.5px]"
        value={value}
        aria-label={`${label} policy`}
        onChange={(event) => onChange(event.target.value as Policy)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {t(option.key)}
          </option>
        ))}
      </select>
    </label>
  );
}

function statusOf(server: McpServer): { dot: string; key: string } {
  if (server.status === 'disabled') return { dot: 'var(--faint)', key: 'mcp.statusDisabled' };
  if (server.status === 'connecting') return { dot: 'var(--warning)', key: 'mcp.statusTesting' };
  if (server.status === 'error') return { dot: 'var(--danger)', key: 'mcp.statusError' };
  return { dot: 'var(--success)', key: 'mcp.statusConnected' };
}

export default function McpSettings() {
  const { t } = useI18n();
  const servers = useStore((s) => s.mcp);
  const toggle = useStore((s) => s.toggleMcp);
  const toggleTool = useStore((s) => s.toggleMcpTool);
  const addServer = useStore((s) => s.addMcpServer);
  const removeServer = useStore((s) => s.removeMcpServer);
  const testMcp = useStore((s) => s.testMcp);
  const setPolicy = useStore((s) => s.setMcpPolicy);
  const setToolPolicy = useStore((s) => s.setMcpToolPolicy);
  const importMcp = useStore((s) => s.importMcp);
  const toast = useStore((s) => s.toast);

  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'add' | 'import' | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [transport, setTransport] = useState<'http' | 'sse'>('http');
  const [headerName, setHeaderName] = useState('Authorization');
  const [headerValue, setHeaderValue] = useState('');
  const [policy, setNewPolicy] = useState<'ask' | 'auto' | 'block'>('ask');
  const [json, setJson] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<McpServer | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const close = () => {
    setDialog(null);
    setName('');
    setUrl('');
    setTransport('http');
    setHeaderName('Authorization');
    setHeaderValue('');
    setNewPolicy('ask');
    setJson('');
    setError(null);
  };

  const submitAdd = () => {
    if (!/^https?:\/\//i.test(url.trim())) {
      setError(t('mcp.urlInvalid'));
      return;
    }
    addServer({ name, url, transport, headerName, headerValue, policy });
    toast(t('mcp.added', { name: name.trim() || 'MCP server' }));
    setOpen(null);
    close();
  };

  const submitImport = () => {
    try {
      const result = importMcp(json);
      if (!result.added) {
        setError(t('mcp.importNone'));
        return;
      }
      const skipped = result.skipped.map((entry) => `${entry.name}: ${entry.reason}`).join(' · ');
      const message = skipped
        ? t('mcp.importSkipped', { added: String(result.added), skipped })
        : t('mcp.importOk', { added: String(result.added) });
      // A toast disappears; skipped entries stay visible next to the list so a
      // stdio server is never silently dropped.
      setNotice(message);
      toast(message);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const test = async (server: McpServer) => {
    setBusy(server.id);
    const result = await testMcp(server.id);
    setBusy(null);
    if (result.ok) toast(t('mcp.testOk', { ms: String(result.latencyMs), tools: String(result.tools ?? 0) }));
    else toast(t('mcp.testFailed', { reason: result.error ?? '' }));
  };

  return (
    <div className="max-w-[760px]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <PageTitle>{t('settings.mcp')}</PageTitle>
        <div className="flex gap-2 mb-4">
          <Btn variant="inverse" size="sm" onClick={() => setDialog('add')}>
            <Plus size={15} /> {t('common.add')}
          </Btn>
          <Btn variant="outline" size="sm" onClick={() => setDialog('import')}>
            <Upload size={15} /> {t('mcp.importJson')}
          </Btn>
        </div>
      </div>

      <p className="text-[13px] text-[var(--muted)] leading-relaxed mb-4">{t('mcp.intro')}</p>

      {notice ? (
        <div className="card p-3 mb-4 text-[13px] leading-relaxed" role="status">
          {notice}
        </div>
      ) : null}

      {!servers.length ? (
        <div className="card p-5 text-[14px] text-[var(--muted)]">{t('mcp.empty')}</div>
      ) : null}

      <div className="flex flex-col gap-3">
        {servers.map((server) => {
          const status = statusOf(server);
          return (
            <div key={server.id} className="card p-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="w-9 h-9 rounded-[10px] grid place-items-center" style={{ background: 'var(--elevated)', border: '1px solid var(--line)' }}>
                  <Plug size={17} />
                </div>
                <button type="button" className="flex-1 text-start min-w-0" onClick={() => setOpen(open === server.id ? null : server.id)}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15.5px] font-semibold truncate">{server.name}</span>
                    <Badge>{server.transport}</Badge>
                    <span className="w-2 h-2 rounded-full" style={{ background: status.dot }} />
                    <span className="text-[12px] text-[var(--faint)]">{t(status.key)}</span>
                    {server.latencyMs !== undefined ? (
                      <span className="text-[12px] text-[var(--faint)] flex items-center gap-0.5">
                        <Clock size={11} /> {server.latencyMs} ms
                      </span>
                    ) : null}
                    <span className="text-[12px] text-[var(--faint)]">
                      {t('mcp.toolCount', { count: String(server.tools.length) })}
                    </span>
                  </div>
                </button>
                <Switch checked={server.status !== 'disabled'} onChange={() => toggle(server.id)} label={server.name} />
                <ChevronDown
                  size={16}
                  className="text-[var(--muted)] cursor-pointer"
                  style={{ transform: open === server.id ? undefined : 'rotate(-90deg)' }}
                  onClick={() => setOpen(open === server.id ? null : server.id)}
                />
              </div>

              {open === server.id ? (
                <div className="mt-3 pt-3 border-t border-[var(--line)]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <code className="code-chip truncate flex-1 min-w-[180px]" dir="ltr">{server.command}</code>
                    <Btn size="sm" variant="outline" disabled={busy === server.id} onClick={() => void test(server)}>
                      {busy === server.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                      {t('mcp.test')}
                    </Btn>
                  </div>

                  <div className="mt-2 flex items-center gap-2 flex-wrap text-[12.5px] text-[var(--muted)]">
                    <KeyRound size={13} />
                    <span>{t('mcp.headerNote', { header: server.headerName || 'Authorization' })}</span>
                  </div>

                  {server.lastError ? (
                    <p className="mt-2 text-[12.5px] leading-relaxed" style={{ color: 'var(--danger)' }} dir="ltr">
                      {server.lastError}
                    </p>
                  ) : null}

                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <PolicyRow
                      label={t('mcp.serverPolicy')}
                      value={server.policy}
                      options={SERVER_POLICIES}
                      onChange={(value) => setPolicy(server.id, value as 'ask' | 'auto' | 'block')}
                    />
                    <Btn size="sm" variant="ghost" className="ms-auto" style={{ color: 'var(--danger)' }} onClick={() => setRemoving(server)}>
                      <Trash2 size={14} /> {t('common.remove')}
                    </Btn>
                  </div>

                  <div className="mt-3 flex flex-col gap-2">
                    {server.tools.length ? null : (
                      <p className="text-[13px] text-[var(--muted)]">{t('mcp.noTools')}</p>
                    )}
                    {server.tools.map((tool) => (
                      <div key={tool.name} className="px-2.5 py-2 rounded-lg" style={{ background: 'var(--panel)', border: '1px solid var(--line)' }}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[13px] flex-1 min-w-[140px] truncate" dir="ltr">{tool.name}</span>
                          <Switch checked={tool.enabled} onChange={() => toggleTool(server.id, tool.name)} label={tool.name} />
                        </div>
                        {tool.description ? (
                          <p className="text-[12px] text-[var(--muted)] mt-1 line-clamp-2">{tool.description}</p>
                        ) : null}
                        <div className="mt-1.5">
                          <PolicyRow
                            label={t('mcp.toolPolicy')}
                            value={(tool.policy ?? (server.policy === 'block' ? 'block' : server.policy === 'auto' ? 'allow' : 'ask')) as Policy}
                            options={TOOL_POLICIES}
                            onChange={(value) => setToolPolicy(server.id, tool.name, value as 'ask' | 'allow' | 'block')}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <Dialog
        open={dialog === 'add'}
        onClose={close}
        title={t('mcp.addTitle')}
        width={520}
        footer={
          <>
            <Btn variant="ghost" onClick={close}>{t('common.cancel')}</Btn>
            <Btn variant="primary" disabled={!url.trim()} onClick={submitAdd}>{t('common.add')}</Btn>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div>
            <label className="text-[13.5px] text-[var(--muted)]" htmlFor="mcp-name">{t('mcp.name')}</label>
            <Input id="mcp-name" value={name} onValueChange={setName} placeholder="files" className="mt-1" />
          </div>
          <div>
            <label className="text-[13.5px] text-[var(--muted)]" htmlFor="mcp-url">{t('mcp.url')}</label>
            <Input id="mcp-url" value={url} onValueChange={setUrl} placeholder="https://mcp.example.com/mcp" className="mt-1 font-mono" />
          </div>
          <div>
            <span className="text-[13.5px] text-[var(--muted)]">{t('mcp.transport')}</span>
            <div className="flex gap-2 mt-1">
              {(['http', 'sse'] as const).map((value) => (
                <Btn
                  key={value}
                  size="sm"
                  variant={transport === value ? 'primary' : 'outline'}
                  onClick={() => setTransport(value)}
                >
                  {value === 'http' ? t('mcp.transportHttp') : t('mcp.transportSse')}
                </Btn>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[13.5px] text-[var(--muted)]" htmlFor="mcp-header-name">{t('mcp.headerName')}</label>
              <Input id="mcp-header-name" value={headerName} onValueChange={setHeaderName} placeholder="Authorization" className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-[13.5px] text-[var(--muted)]" htmlFor="mcp-header-value">{t('mcp.headerValue')}</label>
              <Input id="mcp-header-value" value={headerValue} onValueChange={setHeaderValue} type="password" placeholder="Bearer …" className="mt-1 font-mono" />
            </div>
          </div>
          <p className="text-[12px] text-[var(--muted)]">{t('mcp.headerHint')}</p>
          <div>
            <span className="text-[13.5px] text-[var(--muted)]">{t('mcp.serverPolicy')}</span>
            <div className="flex gap-2 mt-1 flex-wrap">
              {SERVER_POLICIES.map((option) => (
                <Btn
                  key={option.value}
                  size="sm"
                  variant={policy === option.value ? 'primary' : 'outline'}
                  onClick={() => setNewPolicy(option.value)}
                >
                  {t(option.key)}
                </Btn>
              ))}
            </div>
          </div>
          <p className="text-[12px] text-[var(--muted)]">{t('mcp.stdioNote')}</p>
          {error ? <p className="text-[13px]" style={{ color: 'var(--danger)' }}>{error}</p> : null}
        </div>
      </Dialog>

      <Dialog
        open={dialog === 'import'}
        onClose={close}
        title={t('mcp.importTitle')}
        width={560}
        footer={
          <>
            <Btn variant="ghost" onClick={close}>{t('common.cancel')}</Btn>
            <Btn variant="primary" disabled={!json.trim()} onClick={submitImport}>{t('mcp.import')}</Btn>
          </>
        }
      >
        <p className="text-[13px] text-[var(--muted)] leading-relaxed">{t('mcp.importHint')}</p>
        <textarea
          className="area mt-2 font-mono text-[12.5px]"
          rows={10}
          dir="ltr"
          value={json}
          onChange={(event) => setJson(event.target.value)}
          placeholder={'{\n  "mcpServers": {\n    "files": { "url": "https://example.com/mcp" }\n  }\n}'}
        />
        {error ? <p className="text-[13px] mt-2" style={{ color: 'var(--danger)' }}>{error}</p> : null}
      </Dialog>

      <Dialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('mcp.removeTitle')}
        footer={
          <>
            <Btn variant="ghost" onClick={() => setRemoving(null)}>{t('common.cancel')}</Btn>
            <Btn
              variant="danger"
              onClick={() => {
                if (removing) {
                  removeServer(removing.id);
                  toast(t('mcp.removed', { name: removing.name }));
                }
                setRemoving(null);
              }}
            >
              {t('common.remove')}
            </Btn>
          </>
        }
      >
        <p className="text-[14px] text-[var(--muted)] leading-relaxed">{t('mcp.removeBody', { name: removing?.name ?? '' })}</p>
      </Dialog>
    </div>
  );
}
