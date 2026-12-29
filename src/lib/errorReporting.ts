/**
 * Observabilidad ligera de errores en cliente.
 * - Registra siempre en consola con contexto estructurado.
 * - Si se configura `VITE_SENTRY_DSN`, envía eventos compatibles con Sentry Envelope API
 *   sin añadir dependencias externas al bundle inicial.
 */

export interface ErrorContext {
  source: string;
  route?: string;
  extra?: Record<string, unknown>;
}

export interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
  projectId: string;
}

export function parseSentryDsn(dsn?: string | null): ParsedSentryDsn | null {
  if (!dsn || !dsn.trim()) return null;
  try {
    const u = new URL(dsn.trim());
    const publicKey = u.username;
    const projectId = u.pathname.replace(/^\/+/, '').split('/')[0];
    if (!publicKey || !projectId) return null;
    return {
      envelopeUrl: `${u.protocol}//${u.host}/api/${projectId}/envelope/`,
      publicKey,
      projectId,
    };
  } catch {
    return null;
  }
}

function buildSentryEnvelope(
  parsed: ParsedSentryDsn,
  error: Error,
  context: ErrorContext,
): string {
  const eventId = (typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}${Math.random().toString(16).slice(2)}`).replace(/-/g, '').slice(0, 32);

  const header = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn: `https://${parsed.publicKey}@${new URL(parsed.envelopeUrl).host}/${parsed.projectId}`,
  });

  const itemHeader = JSON.stringify({ type: 'event' });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'javascript',
    level: 'error',
    environment: import.meta.env.MODE,
    release: 'restrowizard@0.9.0',
    tags: {
      source: context.source,
      route: context.route ?? (typeof window !== 'undefined' ? window.location.pathname : ''),
    },
    extra: context.extra ?? {},
    exception: {
      values: [
        {
          type: error.name || 'Error',
          value: error.message || String(error),
        },
      ],
    },
  });

  return `${header}\n${itemHeader}\n${payload}`;
}

export function reportError(err: unknown, context: ErrorContext): void {
  const error = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err));

  console.error(`[RestroWizard:${context.source}]`, error, context.extra ?? '');

  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  const parsed = parseSentryDsn(dsn);
  if (!parsed || typeof window === 'undefined') return;

  try {
    const body = buildSentryEnvelope(parsed, error, context);
    const url = `${parsed.envelopeUrl}?sentry_key=${encodeURIComponent(parsed.publicKey)}&sentry_version=7`;
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(url, body);
    } else {
      void fetch(url, { method: 'POST', body, keepalive: true }).catch(() => {});
    }
  } catch {
    // Nunca romper la app por fallos de telemetría
  }
}

let handlersInstalled = false;

export function installGlobalErrorHandlers(): void {
  if (handlersInstalled || typeof window === 'undefined') return;
  handlersInstalled = true;

  window.addEventListener('error', (event) => {
    reportError(event.error ?? event.message, {
      source: 'window.onerror',
      extra: { filename: event.filename, lineno: event.lineno, colno: event.colno },
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason, { source: 'window.unhandledrejection' });
  });
}
