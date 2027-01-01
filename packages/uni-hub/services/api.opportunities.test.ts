import { describe, it, expect, vi, beforeEach } from 'vitest';
import { opportunitiesApi } from './api.opportunities';
import type {
  ApplyOpportunityRequest,
  CreateOpportunityRequest,
  UpdateOpportunityRequest,
} from '@core/types/opportunities';
import type { OpportunityTag } from '@core/constants/tags';
import { countFailedAttempts, REQUEST_FAILURES } from '@uni-hub/utils/test-requests';

describe('OpportunitiesApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe.each(REQUEST_FAILURES)('after $failure', ({ respond }) => {
    it.each<[string, () => Promise<unknown>]>([
      ['createOpportunity', () => opportunitiesApi.createOpportunity({} as never)],
      ['updateOpportunity', () => opportunitiesApi.updateOpportunity('id', {})],
      ['deleteOpportunity', () => opportunitiesApi.deleteOpportunity('id')],
      ['changeStatus', () => opportunitiesApi.changeStatus('id', 'READY_FOR_REVIEW')],
      ['changeLifecycle', () => opportunitiesApi.changeLifecycle('id', 'ACTIVE')],
      ['moderate', () => opportunitiesApi.moderate('id', 'APPROVE')],
      ['apply', () => opportunitiesApi.apply('id', {} as never)],
      ['withdrawApplication', () => opportunitiesApi.withdrawApplication('id')],
      [
        'updateApplicationStatus',
        () => opportunitiesApi.updateApplicationStatus('id', {} as never),
      ],
      ['setFavorite (add)', () => opportunitiesApi.setFavorite('id', true)],
      ['setFavorite (remove)', () => opportunitiesApi.setFavorite('id', false)],
    ])('should send %s once', async (_name, send) => {
      expect(await countFailedAttempts(send, respond)).toBe(1);
    });
  });

  it.each<{ tags: OpportunityTag[]; expected: string[] }>([
    { tags: ['IT'], expected: ['IT'] },
    { tags: ['IT', 'REMOTE'], expected: ['IT', 'REMOTE'] },
    { tags: [], expected: [] },
  ])('should serialize tags as repeated parameters: $tags', async ({ tags, expected }) => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    } as Response);

    await opportunitiesApi.getOpportunities({ tags, paymentType: 'PAID', isRecruiting: true });

    const requestedUrl = new URL(
      String(vi.mocked(global.fetch).mock.calls[0][0]),
      'http://localhost',
    );

    expect(requestedUrl.searchParams.getAll('tags')).toEqual(expected);
    expect(requestedUrl.searchParams.get('paymentType')).toBe('PAID');
    expect(requestedUrl.searchParams.get('isRecruiting')).toBe('true');
  });

  it('getOpportunities should request /opportunities with serialized query string', async () => {
    const mockData = [{ id: '1', title: 'Test Opp' }];

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const res = await opportunitiesApi.getOpportunities({
      status: 'PUBLISHED',
      paymentType: 'PAID',
    });

    expect(res.data).toEqual(mockData);
    const fetchMock = vi.mocked(global.fetch);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(
      '/opportunities?status=PUBLISHED&paymentType=PAID',
    );
  });

  it('getOpportunity should request /opportunities/:id', async () => {
    const mockData = { id: '1', title: 'Test Opp' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const res = await opportunitiesApi.getOpportunity('1');

    expect(res.data).toEqual(mockData);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/opportunities/1');
  });

  it('createOpportunity should send POST to /opportunities', async () => {
    const mockData = { id: '1', title: 'New Opp' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const dto: CreateOpportunityRequest = {
      title: 'New Opp',
      description: 'Desc',
      ownerContactInfo: 'test@example.com',
      paymentType: 'PAID',
    };

    const res = await opportunitiesApi.createOpportunity(dto);

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities');
    expect(call[1]?.method).toBe('POST');
    expect(call[1]?.body).toBe(JSON.stringify(dto));
  });

  it('updateOpportunity should send PUT to /opportunities/:id', async () => {
    const mockData = { id: '1', title: 'Updated Opp' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const dto: UpdateOpportunityRequest = { title: 'Updated Opp' };
    const res = await opportunitiesApi.updateOpportunity('1', dto);

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/1');
    expect(call[1]?.method).toBe('PUT');
    expect(call[1]?.body).toBe(JSON.stringify(dto));
  });

  it('changeStatus should send POST to /opportunities/:id/status', async () => {
    const mockData = { id: '1', title: 'Opp' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const res = await opportunitiesApi.changeStatus('1', 'READY_FOR_REVIEW');

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/1/status');
    expect(call[1]?.method).toBe('POST');
    expect(call[1]?.body).toBe(JSON.stringify({ status: 'READY_FOR_REVIEW' }));
  });

  it('changeLifecycle should send PUT to /opportunities/:id/lifecycle', async () => {
    const mockData = { id: '1' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const res = await opportunitiesApi.changeLifecycle('1', 'ACTIVE');

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/1/lifecycle');
    expect(call[1]?.method).toBe('PUT');
    expect(call[1]?.body).toBe(JSON.stringify({ lifecycleState: 'ACTIVE' }));
  });

  it('apply should send POST to /opportunities/:id/apply', async () => {
    const mockData = { id: 'app1' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const dto: ApplyOpportunityRequest = {
      applicantName: 'Test Student',
      contactInfo: 'test@student.karazin.ua',
    };

    const res = await opportunitiesApi.apply('1', dto);

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/1/apply');
    expect(call[1]?.method).toBe('POST');
    expect(call[1]?.body).toBe(JSON.stringify(dto));
  });

  it('moderate should send POST to /opportunities/:id/moderate', async () => {
    const mockData = { id: '1' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const res = await opportunitiesApi.moderate('1', 'APPROVE', 'Looks good');

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/1/moderate');
    expect(call[1]?.method).toBe('POST');
    expect(call[1]?.body).toBe(JSON.stringify({ action: 'APPROVE', comment: 'Looks good' }));
  });

  it('updateApplicationStatus should send the reviewed reapply count', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'app1' }),
    } as Response);

    await opportunitiesApi.updateApplicationStatus('app1', {
      status: 'ACCEPTED',
      reapplyCount: 2,
    });

    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/applications/app1/status');
    expect(call[1]?.method).toBe('PUT');
    expect(call[1]?.body).toBe(JSON.stringify({ status: 'ACCEPTED', reapplyCount: 2 }));
  });

  it('withdrawApplication should send PUT to withdraw endpoint', async () => {
    const mockData = { id: 'app1' };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockData,
    } as Response);

    const res = await opportunitiesApi.withdrawApplication('app1');

    expect(res.data).toEqual(mockData);
    const call = vi.mocked(global.fetch).mock.calls[0];

    expect(call[0]).toContain('/opportunities/my/applications/app1/withdraw');
    expect(call[1]?.method).toBe('PUT');
  });

  it('various getters should query their respective endpoints', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    } as Response);

    await opportunitiesApi.getMyOpportunities();
    await opportunitiesApi.getOpportunityApplications('1');
    await opportunitiesApi.getMyApplications();

    const fetchMock = vi.mocked(global.fetch);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toContain('/opportunities/my');
    expect(fetchMock.mock.calls[1][0]).toContain('/opportunities/1/applications');
    expect(fetchMock.mock.calls[2][0]).toContain('/opportunities/my/applications');
  });
});
