import { describe, expect, it } from 'vitest';
import { parseSentryDsn } from './errorReporting';

describe('errorReporting', () => {
  it('parses a valid Sentry DSN into envelope endpoint and project ID', () => {
    const parsed = parseSentryDsn('https://abc123pub@o12345.ingest.sentry.io/987654');
    expect(parsed).toEqual({
      envelopeUrl: 'https://o12345.ingest.sentry.io/api/987654/envelope/',
      publicKey: 'abc123pub',
      projectId: '987654',
    });
  });

  it('returns null for empty or invalid DSN values', () => {
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn(undefined)).toBeNull();
    expect(parseSentryDsn('not-a-url')).toBeNull();
    expect(parseSentryDsn('https://sentry.io/123')).toBeNull();
  });
});
