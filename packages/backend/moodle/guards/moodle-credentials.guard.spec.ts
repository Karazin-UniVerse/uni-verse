import {
  BadRequestException,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { UserService } from '../../user/user.service';
import { MoodleCredentialsGuard } from './moodle-credentials.guard';

describe('MoodleCredentialsGuard', () => {
  let guard: MoodleCredentialsGuard;
  let mockUserService: { findById: jest.Mock };

  const createContext = (user?: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    mockUserService = {
      findById: jest.fn(),
    };
    guard = new MoodleCredentialsGuard(
      mockUserService as unknown as UserService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should throw UnauthorizedException when user sub is missing or empty', async () => {
    await expect(guard.canActivate(createContext())).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(
      guard.canActivate(createContext({ sub: 123 })),
    ).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(createContext({ sub: '' }))).rejects.toThrow(
      UnauthorizedException,
    );
    expect(mockUserService.findById).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedException when user no longer exists', async () => {
    mockUserService.findById.mockResolvedValue(null);

    await expect(
      guard.canActivate(createContext({ sub: 'deleted-user' })),
    ).rejects.toThrow(UnauthorizedException);
    expect(mockUserService.findById).toHaveBeenCalledWith('deleted-user');
  });

  it('should throw BadRequestException when user lacks token or moodleId', async () => {
    mockUserService.findById.mockResolvedValueOnce({
      token: null,
      moodleId: null,
    });

    await expect(
      guard.canActivate(createContext({ sub: 'user-1' })),
    ).rejects.toThrow(BadRequestException);

    mockUserService.findById.mockResolvedValueOnce({
      token: 'db-moodle-token',
      moodleId: null,
    });

    await expect(
      guard.canActivate(createContext({ sub: 'user-1' })),
    ).rejects.toThrow(BadRequestException);
    expect(mockUserService.findById).toHaveBeenCalledWith('user-1');
  });

  it('should resolve moodleToken and moodleId from UserService onto request.user', async () => {
    const user: Record<string, unknown> = {
      sub: 'user-1',
      email: 'student@karazin.ua',
      moodleToken: 'spoofed-token',
      moodleId: 'spoofed-id',
    };

    mockUserService.findById.mockResolvedValue({
      token: 'db-moodle-token',
      moodleId: '4021',
    });

    const result = await guard.canActivate(createContext(user));

    expect(result).toBe(true);
    expect(mockUserService.findById).toHaveBeenCalledWith('user-1');
    expect(user.moodleToken).toBe('db-moodle-token');
    expect(user.moodleId).toBe('4021');
  });
});
