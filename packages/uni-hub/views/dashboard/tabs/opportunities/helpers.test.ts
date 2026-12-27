import { describe, expect, it } from 'vitest';
import type { Opportunity } from '@core/types/opportunities';
import type { FormatMessage } from '@uni-hub/i18n/LanguageContext';
import { en } from '@uni-hub/i18n/locales/en';
import { uk } from '@uni-hub/i18n/locales/uk';
import { MAX_APPLICATION_REAPPLIES, OPPORTUNITY_ERROR } from '@core/constants/opportunities';
import {
  calculatePaymentCounts,
  filterOpportunitiesByPayment,
  filterOpportunitiesByRecruiting,
  filterOpportunitiesBySearch,
  filterOpportunitiesByTags,
  getOpportunityErrorMessage,
} from './helpers';

const getTagLabel = (tag: string): string => `label-${tag}`;

const sampleOpportunities: Opportunity[] = [
  {
    id: 'opp-1',
    title: 'Frontend Developer',
    description: 'React, TypeScript project for students',
    ownerContactInfo: 'hr@frontend.ua',
    status: 'PUBLISHED',
    lifecycleState: 'ACTIVE',
    paymentType: 'PAID',
    paymentDetails: '400$ / month',
    ownerId: 'user-1',
    owner: {
      id: 'user-1',
      name: 'Alice Johnson',
      email: 'alice@frontend.ua',
    },
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z',
  },
  {
    id: 'opp-2',
    title: 'Backend Engineer',
    description: 'Node.js and PostgreSQL backend services',
    ownerContactInfo: 'lead@backend.ua',
    status: 'PUBLISHED',
    lifecycleState: 'ACTIVE',
    paymentType: 'UNPAID',
    paymentDetails: null,
    ownerId: 'user-2',
    owner: {
      id: 'user-2',
      name: 'Bob Smith',
      email: 'bob@backend.ua',
    },
    createdAt: '2026-10-02T10:00:00.000Z',
    updatedAt: '2026-10-02T10:00:00.000Z',
  },
  {
    id: 'opp-3',
    title: 'UI/UX Designer',
    description: 'Figma and Design Systems workshop',
    ownerContactInfo: 'design-lead@kpi.ua',
    status: 'PUBLISHED',
    lifecycleState: 'ACTIVE',
    paymentType: 'PAID',
    paymentDetails: '600$ / month',
    ownerId: 'user-3',
    owner: {
      id: 'user-3',
      name: 'Charlie Brown',
      email: 'charlie@kpi.ua',
    },
    createdAt: '2026-10-03T10:00:00.000Z',
    updatedAt: '2026-10-03T10:00:00.000Z',
  },
];

describe('getOpportunityErrorMessage', () => {
  it.each([en, uk])('interpolates the re-apply limit in the localized error', (messages) => {
    const formatMessage: FormatMessage = (key, values) =>
      messages[key].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
        String(values?.[name] ?? placeholder),
      );

    expect(
      getOpportunityErrorMessage(
        new Error(OPPORTUNITY_ERROR.REAPPLY_LIMIT_REACHED),
        formatMessage,
        'fallback',
      ),
    ).toBe(
      messages[OPPORTUNITY_ERROR.REAPPLY_LIMIT_REACHED].replace(
        '{limit}',
        String(MAX_APPLICATION_REAPPLIES),
      ),
    );
    expect(
      getOpportunityErrorMessage(
        new Error(OPPORTUNITY_ERROR.WITHDRAWAL_LIMIT_REACHED),
        formatMessage,
        'fallback',
      ),
    ).toBe(
      messages[OPPORTUNITY_ERROR.WITHDRAWAL_LIMIT_REACHED].replace(
        '{limit}',
        String(MAX_APPLICATION_REAPPLIES),
      ),
    );
    expect(messages[OPPORTUNITY_ERROR.REAPPLY_LIMIT_REACHED]).toContain('{limit}');
    expect(messages[OPPORTUNITY_ERROR.WITHDRAWAL_LIMIT_REACHED]).toContain('{limit}');
    expect(messages['opportunities.confirm.withdraw']).toContain('{limit}');
  });
  it.each([
    [
      'opportunities.errors.alreadyApplied (HTTP 409)',
      'translated:opportunities.errors.alreadyApplied',
    ],
    [
      'opportunities.errors.changesRequired (HTTP 400)',
      'translated:opportunities.errors.changesRequired',
    ],
    [
      'opportunities.errors.reapplyLimitReached (HTTP 400)',
      'translated:opportunities.errors.reapplyLimitReached',
    ],
    [
      'opportunities.errors.withdrawalLimitReached (HTTP 400)',
      'translated:opportunities.errors.withdrawalLimitReached',
    ],
    [
      'opportunities.errors.invalidStatusTransition (HTTP 409)',
      'translated:opportunities.errors.invalidStatusTransition',
    ],
  ])(
    'should translate the domain error %s without exposing transport suffixes',
    (message, expected) => {
      const formatMessage = (key: string) => `translated:${key}`;

      expect(getOpportunityErrorMessage(new Error(message), formatMessage, 'fallback')).toBe(
        expected,
      );
    },
  );

  it('should keep ordinary server errors and use the provided fallback for unknown errors', () => {
    const formatMessage = (key: string) => `translated:${key}`;

    expect(
      getOpportunityErrorMessage(new Error('Server unavailable'), formatMessage, 'fallback'),
    ).toBe('Server unavailable');
    expect(getOpportunityErrorMessage(null, formatMessage, 'fallback')).toBe('fallback');
  });
});

describe('filterOpportunitiesBySearch', () => {
  it('should return all opportunities when search query is empty or whitespace', () => {
    expect(filterOpportunitiesBySearch(sampleOpportunities, '', getTagLabel)).toEqual(
      sampleOpportunities,
    );
    expect(filterOpportunitiesBySearch(sampleOpportunities, '   ', getTagLabel)).toEqual(
      sampleOpportunities,
    );
  });

  it('should filter by title case-insensitively', () => {
    const result = filterOpportunitiesBySearch(sampleOpportunities, 'frontend', getTagLabel);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('opp-1');
  });

  it('should filter by description', () => {
    const result = filterOpportunitiesBySearch(sampleOpportunities, 'PostgreSQL', getTagLabel);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('opp-2');
  });

  it('should filter by owner name and email', () => {
    const byName = filterOpportunitiesBySearch(sampleOpportunities, 'Charlie', getTagLabel);
    const byEmail = filterOpportunitiesBySearch(
      sampleOpportunities,
      'alice@frontend.ua',
      getTagLabel,
    );

    expect(byName).toHaveLength(1);
    expect(byName[0]?.id).toBe('opp-3');
    expect(byEmail).toHaveLength(1);
    expect(byEmail[0]?.id).toBe('opp-1');
  });

  it('should filter by ownerContactInfo', () => {
    const result = filterOpportunitiesBySearch(sampleOpportunities, 'design-lead', getTagLabel);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('opp-3');
  });

  it('should handle opportunities with missing owner email safely', () => {
    const oppWithoutEmail = {
      ...sampleOpportunities[0]!,
      owner: { id: 'user-4', name: 'No Email Owner', email: undefined as unknown as string },
    };
    const result = filterOpportunitiesBySearch([oppWithoutEmail], 'frontend', getTagLabel);

    expect(result).toHaveLength(1);
  });

  it('should filter by localized tag label', () => {
    const list: Opportunity[] = [{ ...sampleOpportunities[1]!, tags: ['LAW'] }];

    expect(filterOpportunitiesBySearch(list, 'label-law', getTagLabel)).toEqual(list);
  });

  it('should return empty array when no opportunity matches', () => {
    const result = filterOpportunitiesBySearch(
      sampleOpportunities,
      'nonexistentquery',
      getTagLabel,
    );

    expect(result).toHaveLength(0);
  });
});

describe('calculatePaymentCounts', () => {
  it('should calculate total, paid, and unpaid counts', () => {
    const counts = calculatePaymentCounts(sampleOpportunities);

    expect(counts).toEqual({
      all: 3,
      paid: 2,
      unpaid: 1,
    });
  });

  it('should return zeros for empty list', () => {
    const counts = calculatePaymentCounts([]);

    expect(counts).toEqual({
      all: 0,
      paid: 0,
      unpaid: 0,
    });
  });
});

describe('filterOpportunitiesByPayment', () => {
  it('should return all opportunities when filter is empty string', () => {
    expect(filterOpportunitiesByPayment(sampleOpportunities, '')).toEqual(sampleOpportunities);
  });

  it('should filter paid opportunities', () => {
    const result = filterOpportunitiesByPayment(sampleOpportunities, 'PAID');

    expect(result).toHaveLength(2);
    expect(result.map((item) => item.id)).toEqual(['opp-1', 'opp-3']);
  });

  it('should filter unpaid opportunities', () => {
    const result = filterOpportunitiesByPayment(sampleOpportunities, 'UNPAID');

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('opp-2');
  });
});

describe('filterOpportunitiesByRecruiting', () => {
  it('should return all opportunities when isRecruiting is false', () => {
    expect(filterOpportunitiesByRecruiting(sampleOpportunities, false)).toEqual(
      sampleOpportunities,
    );
  });

  it('should filter only opportunities with acceptsApplications=true and START or ACTIVE lifecycle', () => {
    const list: Opportunity[] = [
      { ...sampleOpportunities[0]!, acceptsApplications: true, lifecycleState: 'ACTIVE' },
      { ...sampleOpportunities[1]!, acceptsApplications: false, lifecycleState: 'ACTIVE' },
      { ...sampleOpportunities[2]!, acceptsApplications: true, lifecycleState: 'COMPLETED' },
    ];

    const result = filterOpportunitiesByRecruiting(list, true);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('opp-1');
  });
});

describe('filterOpportunitiesByTags', () => {
  it('should return all opportunities when tags list is empty', () => {
    expect(filterOpportunitiesByTags(sampleOpportunities, [])).toEqual(sampleOpportunities);
  });

  it('should filter opportunities having at least one matching tag', () => {
    const list: Opportunity[] = [
      {
        ...sampleOpportunities[0]!,
        tags: ['IT'],
      },
      {
        ...sampleOpportunities[1]!,
        tags: ['LAW'],
      },
      {
        ...sampleOpportunities[2]!,
        tags: ['REMOTE', 'MEDIA_DESIGN'],
      },
    ];

    const result = filterOpportunitiesByTags(list, ['IT', 'MEDIA_DESIGN']);

    expect(result).toHaveLength(2);
    expect(result.map((item) => item.id)).toEqual(['opp-1', 'opp-3']);
  });
});
