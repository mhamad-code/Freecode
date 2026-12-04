/**
 * Integration registry: the real API each service exposes to a browser, plus
 * the CORS evidence gathered on 2026-12-02 from this VM (curl with an Origin
 * header). A service is only "ready" when the browser can call it directly and
 * the credential can safely live in the tab; everything else says why not.
 */
export type IntegrationState = 'ready' | 'soon' | 'proxy' | 'reconnect';

export interface IntegrationField {
  key: string;
  label: string;
  /** i18n key for the visible label; `label` stays as the English fallback. */
  labelKey?: string;
  placeholder?: string;
  helper?: string;
  value?: string;
}

export interface IntegrationSpec {
  id: string;
  /** `ready` can be connected now, `soon` needs an OAuth app, `proxy` needs a server. */
  basis: Exclude<IntegrationState, 'reconnect'>;
  reason: string;
  docs?: string;
  /** What the CORS probe saw. Empty when the service cannot be called from a browser. */
  cors?: { allowed: boolean; checked: string; observed: string };
  fields?: IntegrationField[];
  /** A real request with the user's credential; resolves with the account label. */
  probe?: (values: Record<string, string>, fetchImpl?: typeof fetch) => Promise<string>;
}

const CHECKED = '2026-12-02';

async function jsonOrThrow(res: Response, what: string): Promise<unknown> {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let detail = body.slice(0, 200);
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      if (typeof parsed.error === 'string') detail = parsed.error;
      else if (typeof parsed.message === 'string') detail = parsed.message;
      else if (typeof parsed.error === 'object' && parsed.error !== null) {
        const nested = parsed.error as Record<string, unknown>;
        if (typeof nested.message === 'string') detail = nested.message;
      }
    } catch {
      // keep the raw text
    }
    throw new Error(`${what} failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}`);
  }
  return res.json();
}

function tokenField(key = 'token', labelKey = 'integration.field.token'): IntegrationField {
  return {
    key,
    label: labelKey,
    labelKey,
    placeholder: '…',
    helper: 'Kept in this tab only (sessionStorage). It is never written to your profile, backups or a URL.',
  };
}

const githubToken = (values: Record<string, string>) => values.token?.trim() ?? '';

export const INTEGRATION_SPECS: Record<string, IntegrationSpec> = {
  github: {
    id: 'github',
    basis: 'ready',
    reason: 'Verified against api.github.com before the token is kept.',
    docs: 'https://github.com/settings/tokens',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin: * (HTTP 401 without a token)' },
    fields: [tokenField('token', 'integration.field.pat')],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://api.github.com/user', {
        headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${githubToken(values)}` },
      });
      const json = (await jsonOrThrow(res, 'GitHub')) as { login?: string };
      return json.login ?? 'GitHub account';
    },
  },
  notion: {
    id: 'notion',
    basis: 'ready',
    reason: 'The Notion API allows browser requests with an integration token.',
    docs: 'https://www.notion.so/my-integrations',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin: * (HTTP 401 without a token)' },
    fields: [
      tokenField(),
      { key: 'version', label: 'API version', labelKey: 'integration.field.apiVersion', value: '2022-06-28' },
    ],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://api.notion.com/v1/users/me', {
        headers: {
          authorization: `Bearer ${values.token?.trim() ?? ''}`,
          'notion-version': values.version?.trim() || '2022-06-28',
          accept: 'application/json',
        },
      });
      const json = (await jsonOrThrow(res, 'Notion')) as {
        name?: string;
        bot?: { owner?: { user?: { name?: string }; workspace_name?: string }; workspace_name?: string };
      };
      const label =
        json.bot?.owner?.user?.name ??
        json.bot?.workspace_name ??
        json.bot?.owner?.workspace_name ??
        json.name;
      return label || 'Notion integration';
    },
  },
  linear: {
    id: 'linear',
    basis: 'ready',
    reason: 'The Linear GraphQL API answers browser requests with a personal API key.',
    docs: 'https://linear.app/settings/api',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin echoes the app origin (HTTP 400 without a body)' },
    fields: [tokenField('token', 'integration.field.apiKey')],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://api.linear.app/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: values.token?.trim() ?? '' },
        body: JSON.stringify({ query: '{ viewer { name email } }' }),
      });
      const json = (await jsonOrThrow(res, 'Linear')) as {
        data?: { viewer?: { name?: string; email?: string } };
        errors?: { message?: string }[];
      };
      if (json.errors?.length) throw new Error(`Linear: ${json.errors[0]?.message ?? 'request rejected'}`);
      return json.data?.viewer?.name ?? json.data?.viewer?.email ?? 'Linear account';
    },
  },
  vercel: {
    id: 'vercel',
    basis: 'ready',
    reason: 'The Vercel API allows browser requests with a personal access token.',
    docs: 'https://vercel.com/account/tokens',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin: * (HTTP 403 without a token)' },
    fields: [tokenField()],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://api.vercel.com/v2/user', {
        headers: { authorization: `Bearer ${values.token?.trim() ?? ''}` },
      });
      const json = (await jsonOrThrow(res, 'Vercel')) as { user?: { username?: string; email?: string } };
      return json.user?.username ?? json.user?.email ?? 'Vercel account';
    },
  },
  figma: {
    id: 'figma',
    basis: 'ready',
    reason: 'Figma personal access tokens work from the browser.',
    docs: 'https://www.figma.com/developers/api#access-tokens',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin: * (HTTP 401 without a token)' },
    fields: [tokenField('token', 'integration.field.pat')],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://api.figma.com/v1/me', {
        headers: { 'x-figma-token': values.token?.trim() ?? '' },
      });
      const json = (await jsonOrThrow(res, 'Figma')) as { email?: string; handle?: string };
      return json.email ?? json.handle ?? 'Figma account';
    },
  },
  sentry: {
    id: 'sentry',
    basis: 'ready',
    reason: 'Sentry allows browser requests with a user auth token.',
    docs: 'https://sentry.io/settings/account/api/auth-tokens/',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin echoes the app origin (HTTP 401 without a token)' },
    fields: [tokenField('token', 'User auth token')],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://sentry.io/api/0/users/me/', {
        headers: { authorization: `Bearer ${values.token?.trim() ?? ''}` },
      });
      const json = (await jsonOrThrow(res, 'Sentry')) as { email?: string; name?: string };
      return json.email ?? json.name ?? 'Sentry account';
    },
  },
  posthog: {
    id: 'posthog',
    basis: 'ready',
    reason: 'PostHog personal API keys work from the browser.',
    docs: 'https://app.posthog.com/settings/user-api-keys',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin: * (HTTP 401 without a key)' },
    fields: [tokenField('token', 'integration.field.apiKey')],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://app.posthog.com/api/users/@me/', {
        headers: { authorization: `Bearer ${values.token?.trim() ?? ''}` },
      });
      const json = (await jsonOrThrow(res, 'PostHog')) as { email?: string; first_name?: string };
      return json.email ?? json.first_name ?? 'PostHog account';
    },
  },
  slack: {
    id: 'slack',
    basis: 'ready',
    reason: 'The Slack Web API allows browser requests; a bot or user token is checked with auth.test.',
    docs: 'https://api.slack.com/apps',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin: * (auth.test answered HTTP 200)' },
    fields: [tokenField('token', 'Bot or user token (xoxb-… / xoxp-…)')],
    probe: async (values, fetchImpl = fetch) => {
      const res = await fetchImpl('https://slack.com/api/auth.test', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${values.token?.trim() ?? ''}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: '',
      });
      const json = (await jsonOrThrow(res, 'Slack')) as { ok?: boolean; error?: string; team?: string; user?: string };
      if (!json.ok) throw new Error(`Slack rejected the token: ${json.error ?? 'unknown error'}`);
      return [json.user, json.team].filter(Boolean).join(' @ ') || 'Slack workspace';
    },
  },
  gmail: {
    id: 'gmail',
    basis: 'soon',
    reason: 'Google APIs allow browser CORS, but Gmail needs an OAuth client that is not configured in this build.',
    docs: 'https://console.cloud.google.com/apis/credentials',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin echoes the app origin (gmail.googleapis.com, HTTP 401)' },
  },
  gcal: {
    id: 'gcal',
    basis: 'soon',
    reason: 'Google APIs allow browser CORS, but Calendar needs an OAuth client that is not configured in this build.',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin echoes the app origin (www.googleapis.com, HTTP 401)' },
  },
  gdrive: {
    id: 'gdrive',
    basis: 'soon',
    reason: 'Google APIs allow browser CORS, but Drive needs an OAuth client that is not configured in this build.',
    cors: { allowed: true, checked: CHECKED, observed: 'access-control-allow-origin echoes the app origin (www.googleapis.com, HTTP 401)' },
  },
  supabase: {
    id: 'supabase',
    basis: 'proxy',
    reason: 'The Supabase management API sent no Access-Control-Allow-Origin, so the browser cannot call it without a proxy.',
    docs: 'https://supabase.com/dashboard/account/tokens',
  },
  stripe: {
    id: 'stripe',
    basis: 'proxy',
    reason: 'Stripe allows CORS but requires a secret key, which must never be placed in a browser. Use a server proxy.',
    docs: 'https://stripe.com/docs/keys',
  },
  asana: {
    id: 'asana',
    basis: 'proxy',
    reason: 'Asana answered with a redirect and no CORS header; its REST API needs a proxy (or OAuth through a server).',
    docs: 'https://developers.asana.com/docs',
  },
  jira: {
    id: 'jira',
    basis: 'proxy',
    reason: 'Atlassian Cloud REST does not advertise CORS for direct browser calls; use an OAuth proxy on api.atlassian.com.',
    docs: 'https://developer.atlassian.com/cloud/jira/platform/',
  },
  zapier: {
    id: 'zapier',
    basis: 'proxy',
    reason: 'Zapier webhooks and the Zapier API do not advertise CORS; a proxy is required.',
    docs: 'https://zapier.com/apps',
  },
};

export function integrationSpec(id: string): IntegrationSpec | undefined {
  return INTEGRATION_SPECS[id];
}

/** Ready / Needs a proxy / Soon, from the registry's verified evidence. */
export function integrationBasis(id: string): Exclude<IntegrationState, 'reconnect'> {
  return INTEGRATION_SPECS[id]?.basis ?? 'soon';
}

/** A connected token integration loses its token when the tab closes. */
export const TOKEN_PREFIX = 'fc.integration.token.';

export function saveIntegrationToken(id: string, token: string): void {
  try {
    if (token) sessionStorage.setItem(`${TOKEN_PREFIX}${id}`, token);
    else sessionStorage.removeItem(`${TOKEN_PREFIX}${id}`);
  } catch {
    // session storage unavailable
  }
}

export function hasIntegrationToken(id: string): boolean {
  try {
    return Boolean(sessionStorage.getItem(`${TOKEN_PREFIX}${id}`));
  } catch {
    return false;
  }
}

export async function testIntegration(
  id: string,
  values: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const spec = INTEGRATION_SPECS[id];
  if (!spec) throw new Error('This integration is not in the registry.');
  if (!spec.probe) throw new Error(`This integration cannot be connected from the browser: ${spec.reason}`);
  return spec.probe(values, fetchImpl);
}
