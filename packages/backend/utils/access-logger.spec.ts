import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { createAccessLogger, redactCalendarFeedValue } from './access-logger';

describe('HTTP access log', () => {
  it('redacts calendar subscription tokens across normal, double-slash, and encoded paths', async () => {
    const app = express();
    const write = jest.fn();

    app.use(createAccessLogger(false, { write }));
    app.get('/timetable/calendar/feed/:token', (_request, response) =>
      response.sendStatus(200),
    );
    app.get('/timetable/groups', (_request, response) =>
      response.sendStatus(200),
    );

    await request(app)
      .get('/Timetable/Calendar/Feed/test-subscription-token')
      .expect(200);
    await request(app)
      .get('//timetable/calendar/feed/double-slash-token')
      .expect(404);
    await request(app)
      .get('/timetable/calendar/feed%2Fencoded-token')
      .expect(404);
    await request(app)
      .get('/timetable/calendar/%66eed/percent-encoded-segment-token?v=1')
      .expect(404);
    await request(app).get('/timetable/groups').expect(200);

    const logs = write.mock.calls.map(([line]) => line).join('');

    expect(logs).toContain('/timetable/groups');
    expect(logs).toContain('/Timetable/Calendar/Feed/[REDACTED]');
    expect(logs).toContain('//timetable/calendar/feed/[REDACTED]');
    expect(logs).toContain('/timetable/calendar/feed%2F[REDACTED]');
    expect(logs).toContain('/timetable/calendar/feed/[REDACTED]?v=1');
    expect(logs).not.toContain('test-subscription-token');
    expect(logs).not.toContain('double-slash-token');
    expect(logs).not.toContain('encoded-token');
    expect(logs).not.toContain('percent-encoded-segment-token');
  });

  it('logs combined forensic fields and redacts referrer in production mode', async () => {
    const app = express();
    const write = jest.fn();

    app.use(createAccessLogger(true, { write }));
    app.get('/timetable/groups', (_request, response) =>
      response.status(200).send('ok'),
    );

    await request(app)
      .get('/timetable/groups')
      .set(
        'Referer',
        'https://universe.karazin.ua/timetable/calendar/%66eed/secret-ref-token?share=1',
      )
      .set('User-Agent', 'UniVerseTestAgent/1.0')
      .expect(200);

    await request(app)
      .get('/timetable/groups')
      .set('User-Agent', 'UniVerseTestAgent/1.0')
      .expect(200);

    const lines = write.mock.calls.map(([line]) => String(line));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(
      /^.+ - - \[.+\] "GET \/timetable\/groups HTTP\/1\.\d" 200 2 "https:\/\/universe\.karazin\.ua\/timetable\/calendar\/feed\/\[REDACTED\]\?share=1" "UniVerseTestAgent\/1\.0"/,
    );
    expect(lines[0]).not.toContain('secret-ref-token');
    expect(lines[1]).toContain('"-" "UniVerseTestAgent/1.0"');
  });

  it('uses concise dev format without forensic referrer or user-agent fields when isProduction is false', async () => {
    const app = express();
    const write = jest.fn();

    app.use(createAccessLogger(false, { write }));
    app.get('/timetable/groups', (_request, response) =>
      response.status(200).send('ok'),
    );

    await request(app)
      .get('/timetable/groups')
      .set('Referer', 'https://universe.karazin.ua/timetable/groups')
      .set('User-Agent', 'DevAgent/1.0')
      .expect(200);

    const line = String(write.mock.calls[0]?.[0]);

    expect(line).toMatch(/^GET \/timetable\/groups 200 .+ ms - 2/);
    expect(line).not.toContain('DevAgent/1.0');
    expect(line).not.toContain('https://universe.karazin.ua');
  });

  it('handles empty, undefined, and malformed percent-encoded URLs safely without throwing', () => {
    expect(redactCalendarFeedValue(undefined)).toBeUndefined();
    expect(redactCalendarFeedValue('')).toBe('');
    expect(redactCalendarFeedValue('/%ZZ/not-a-feed')).toBe('/%ZZ/not-a-feed');
    expect(redactCalendarFeedValue('/timetable/calendar/%66eed/%ZZtoken')).toBe(
      '/timetable/calendar/feed/[REDACTED]',
    );

    const write = jest.fn();
    const middleware = createAccessLogger(false, { write });
    const mockRequest = {
      method: 'GET',
      headers: {},
      socket: {},
    } as unknown as Request;
    const mockResponse = {
      statusCode: 200,
      headersSent: true,
      getHeader: jest.fn(),
      once: jest.fn(),
      on: jest.fn(),
    } as unknown as Response;
    const next = jest.fn();

    expect(() => middleware(mockRequest, mockResponse, next)).not.toThrow();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('redacts tokens inside query params or fragments and neutralizes CRLF/quote log injection', () => {
    const googleReferer =
      'https://calendar.google.com/calendar/r?cid=https%3A%2F%2Funiverse.karazin.ua%2Ftimetable%2Fcalendar%2Ffeed%2Fquery-secret-123&hl=uk';
    const redirectedUrl =
      '/auth/login?redirect=/timetable/calendar/feed/redirect-secret-456#section';
    const injectedReferer =
      'https://evil.example/%22%0a127.0.0.1%20-%20-%20/timetable/calendar/%66eed/injected-token';

    const redactedGoogle = redactCalendarFeedValue(googleReferer);
    const redactedRedirect = redactCalendarFeedValue(redirectedUrl);
    const redactedInjected = redactCalendarFeedValue(injectedReferer);

    expect(redactedGoogle).toBe(
      'https://calendar.google.com/calendar/r?cid=https://universe.karazin.ua/timetable/calendar/feed/[REDACTED]&hl=uk',
    );
    expect(redactedGoogle).not.toContain('query-secret-123');

    expect(redactedRedirect).toBe(
      '/auth/login?redirect=/timetable/calendar/feed/[REDACTED]#section',
    );
    expect(redactedRedirect).not.toContain('redirect-secret-456');

    expect(redactedInjected).toBe(
      'https://evil.example/%22%0a127.0.0.1 - - /timetable/calendar/feed/[REDACTED]',
    );
    expect(redactedInjected).not.toContain('\n');
    expect(redactedInjected).not.toContain('"');
    expect(redactedInjected).not.toContain('injected-token');
  });

  it('redacts every token when one URL mixes raw and encoded feed paths', () => {
    const redacted = redactCalendarFeedValue(
      '/redirect?first=/timetable/calendar/feed/first-secret&second=%2Ftimetable%2Fcalendar%2Ffeed%2Fsecond-secret&third=%252Ftimetable%252Fcalendar%252Ffeed%252Fthird-secret',
    );

    expect(redacted).not.toContain('first-secret');
    expect(redacted).not.toContain('second-secret');
    expect(redacted).not.toContain('third-secret');
  });
});
