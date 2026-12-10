import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { analyticsDateRangeError } from '../features/analytics/useAnalyticsFilters';
import AnalyticsPage from './AnalyticsPage';

vi.mock('../store/useAuthStore', () => ({
  useAuthStore: {
    getState: () => ({ token: null, logout: vi.fn() }),
  },
}));

vi.mock('../context/FYContext', () => ({
  useFY: () => ({
    fyList: [{ id: 1, label: 'FY 2026-27', start_date: '2026-04-01', end_date: '2027-03-31' }],
    activeFY: { id: 1, label: 'FY 2026-27', start_date: '2026-04-01', end_date: '2027-03-31' },
  }),
}));

function renderAnalytics(search = '') {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/analytics${search}`]}>
        <AnalyticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('analyticsDateRangeError', () => {
  it('returns the inline alert message only when From is strictly after To', () => {
    expect(analyticsDateRangeError('2026-12-09', '2026-12-01')).toBe(
      '"From" date is after the "To" date. Pick a From date on or before 01-12-2026.',
    );
    expect(analyticsDateRangeError('2026-12-01', '2026-12-01')).toBeNull();
    expect(analyticsDateRangeError('2026-12-01', '2026-12-09')).toBeNull();
    expect(analyticsDateRangeError(undefined, '2026-12-01')).toBeNull();
    expect(analyticsDateRangeError('2026-12-09', undefined)).toBeNull();
  });
});

describe('AnalyticsPage date range validation', () => {
  it('shows the inline alert under filters, marks both date inputs invalid, and hides report panel on a reversed range', () => {
    const html = renderAnalytics('?from=2026-12-09&to=2026-12-01');
    expect(html).toContain('role="alert"');
    expect(html).toContain(
      '&quot;From&quot; date is after the &quot;To&quot; date. Pick a From date on or before 01-12-2026.',
    );
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html).toContain('role="tablist"');
    expect(html).not.toContain('role="tabpanel"');
    expect(html).not.toContain('Unable to load');
  });

  it('allows an equal-date range without error', () => {
    const html = renderAnalytics('?from=2026-12-01&to=2026-12-01');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toContain('role="tabpanel"');
  });

  it('allows a normal range without error', () => {
    const html = renderAnalytics('?from=2026-12-01&to=2026-12-09');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toContain('role="tabpanel"');
  });
});
