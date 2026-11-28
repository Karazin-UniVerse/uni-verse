const mockVerifyIdToken = jest.fn();

jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({
    verifyIdToken: mockVerifyIdToken,
  })),
}));

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
}));

import { AuthService } from './auth.service';
import { JWT_ALGORITHM } from '../constants/auth';
import { JwtService } from '@nestjs/jwt';
import { UserService } from '../user/user.service';
import { GetCreds } from '../utils/get-creds';
import { RegisterDto, LoginDto, GoogleAuthDto, LinkMoodleDto } from './dto';
import { User, Role } from '@universe/database';
import { AUTH_ERROR } from '@universe/core/constants/auth';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('AuthService', () => {
  const mockUserService = {
    findByEmail: jest.fn(),
    findByMoodleId: jest.fn(),
    createUser: jest.fn(),
    updateUser: jest.fn(),
    replaceRefreshHash: jest.fn(),
    findById: jest.fn(),
  } as unknown as jest.Mocked<UserService>;

  const mockGetCreds = {
    getToken: jest.fn(),
    getUserId: jest.fn(),
    getBaseUrl: jest.fn(),
  } as unknown as jest.Mocked<GetCreds>;

  const mockJwtService = {
    signAsync: jest.fn(),
    verifyAsync: jest.fn(),
  } as unknown as jest.Mocked<JwtService>;

  let authService: AuthService;
  const OLD_ENV = process.env;

  const sampleUser: User = {
    id: 'user-uuid-1',
    email: 'student@student.karazin.ua',
    name: 'Test Student',
    roles: [Role.OPPORTUNITIES_USER],
    password: 'hashed-password',
    token: 'moodle-token-123',
    moodleId: '5001',
    refreshToken: sha256('valid-rt'),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleSessionUser = {
    id: 'user-uuid-1',
    email: 'student@student.karazin.ua',
    name: 'Test Student',
    roles: [Role.OPPORTUNITIES_USER],
    isLinked: true,
  };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...OLD_ENV };
    jest.clearAllMocks();
    process.env.AT_SECRET = 'valid-production-at-secret';
    process.env.RT_SECRET = 'valid-production-rt-secret';
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';

    authService = new AuthService(
      mockUserService,
      mockGetCreds,
      mockJwtService,
    );
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  describe('register', () => {
    const registerDto: RegisterDto = {
      email: 'student@student.karazin.ua',
      password: 'StrongPassword123!',
    };

    it('should successfully register a new user with moodle tokens', async () => {
      mockUserService.findByEmail.mockResolvedValue(null);
      mockGetCreds.getToken.mockResolvedValue('moodle-tok');
      mockGetCreds.getUserId.mockResolvedValue('5001');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-val');
      mockUserService.createUser.mockResolvedValue(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('new-access-token')
        .mockResolvedValueOnce('new-refresh-token');
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      const result = await authService.register(registerDto);

      expect(result).toEqual({
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
        user: sampleSessionUser,
      });
      expect(mockUserService.findByEmail).toHaveBeenCalledWith(
        registerDto.email,
      );
      expect(mockUserService.createUser).toHaveBeenCalled();
      expect(mockUserService.updateUser).toHaveBeenCalledWith(
        sampleUser.id,
        expect.objectContaining({ refreshToken: sha256('new-refresh-token') }),
      );
    });

    it('should throw BadRequestException if user already exists', async () => {
      mockUserService.findByEmail.mockResolvedValue(sampleUser);

      await expect(authService.register(registerDto)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockGetCreds.getToken).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException if Moodle authentication fails during registration', async () => {
      mockUserService.findByEmail.mockResolvedValue(null);
      mockGetCreds.getToken.mockRejectedValue(
        new Error('Invalid credentials on Moodle'),
      );

      await expect(authService.register(registerDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should handle Prisma P2002 unique constraint collision during user creation', async () => {
      mockUserService.findByEmail.mockResolvedValue(null);
      mockGetCreds.getToken.mockResolvedValue('tok');
      mockGetCreds.getUserId.mockResolvedValue('100');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed');
      mockUserService.createUser.mockRejectedValue({ code: 'P2002' });

      await expect(authService.register(registerDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should rethrow unexpected errors during user creation', async () => {
      mockUserService.findByEmail.mockResolvedValue(null);
      mockGetCreds.getToken.mockResolvedValue('tok');
      mockGetCreds.getUserId.mockResolvedValue('100');
      mockUserService.createUser.mockRejectedValue(
        new Error('Database connection failed'),
      );

      await expect(authService.register(registerDto)).rejects.toThrow(
        'Database connection failed',
      );
    });
  });

  describe('login', () => {
    const loginDto: LoginDto = {
      email: 'student@student.karazin.ua',
      password: 'StrongPassword123!',
    };

    it('should throw ForbiddenException if Moodle credentials fail', async () => {
      mockGetCreds.getToken.mockRejectedValue(new Error('Moodle login error'));

      await expect(authService.login(loginDto)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should throw ForbiddenException with default message if Moodle throws non-Error', async () => {
      mockGetCreds.getToken.mockRejectedValue('string rejection');

      await expect(authService.login(loginDto)).rejects.toThrow(
        'Invalid Moodle credentials',
      );
    });

    it('should login an existing user and update moodle credentials', async () => {
      mockGetCreds.getToken.mockResolvedValue('fresh-moodle-token');
      mockGetCreds.getUserId.mockResolvedValue('5001');
      mockUserService.findByMoodleId.mockResolvedValue(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('at-123')
        .mockResolvedValueOnce('rt-123');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-rt');
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      const tokens = await authService.login(loginDto);

      expect(tokens).toEqual({
        access_token: 'at-123',
        refresh_token: 'rt-123',
        user: sampleSessionUser,
      });
      expect(mockUserService.updateUser).toHaveBeenCalledWith(sampleUser.id, {
        token: 'fresh-moodle-token',
        moodleId: '5001',
      });
    });

    it('should create a new local user on first successful Moodle login if not existing in DB', async () => {
      const usernameLoginDto: LoginDto = {
        email: 'melnyk.bogdan',
        password: 'Password123',
      };

      mockGetCreds.getToken.mockResolvedValue('moodle-token-new');
      mockGetCreds.getUserId.mockResolvedValue('6002');
      mockUserService.findByMoodleId.mockResolvedValue(null);
      mockUserService.findByEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('new-user-pw-hash');
      mockUserService.createUser.mockResolvedValue({
        ...sampleUser,
        id: 'new-user-uuid',
        email: 'melnyk.bogdan@student.karazin.ua',
      });
      mockJwtService.signAsync
        .mockResolvedValueOnce('new-at')
        .mockResolvedValueOnce('new-rt');

      const tokens = await authService.login(usernameLoginDto);

      expect(tokens).toHaveProperty('access_token', 'new-at');
      expect(mockUserService.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'melnyk.bogdan@student.karazin.ua',
          token: 'moodle-token-new',
          moodleId: '6002',
        }),
      );
    });

    it('should find user by rawEmail if findByMoodleId returns null', async () => {
      mockGetCreds.getToken.mockResolvedValue('fresh-moodle-token');
      mockGetCreds.getUserId.mockResolvedValue('5001');
      mockUserService.findByMoodleId.mockResolvedValue(null);
      mockUserService.findByEmail.mockResolvedValueOnce(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('at-123')
        .mockResolvedValueOnce('rt-123');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-rt');
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      const tokens = await authService.login(loginDto);

      expect(tokens).toEqual({
        access_token: 'at-123',
        refresh_token: 'rt-123',
        user: sampleSessionUser,
      });
    });

    it('should find user by suffixed email if findByMoodleId and rawEmail return null', async () => {
      const usernameLoginDto: LoginDto = {
        email: 'melnyk.bogdan',
        password: 'Password123',
      };

      mockGetCreds.getToken.mockResolvedValue('fresh-moodle-token');
      mockGetCreds.getUserId.mockResolvedValue('5001');
      mockUserService.findByMoodleId.mockResolvedValue(null);
      mockUserService.findByEmail
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('at-123')
        .mockResolvedValueOnce('rt-123');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-rt');
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      const tokens = await authService.login(usernameLoginDto);

      expect(tokens).toEqual({
        access_token: 'at-123',
        refresh_token: 'rt-123',
        user: sampleSessionUser,
      });
    });
  });

  describe('logout', () => {
    it('should clear refresh token in database for the user', async () => {
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      await authService.logout('user-uuid-1');

      expect(mockUserService.updateUser).toHaveBeenCalledWith('user-uuid-1', {
        refreshToken: null,
      });
    });
  });

  describe('refreshTokens', () => {
    it('should refresh tokens when valid refresh token matches stored hash', async () => {
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('fresh-at')
        .mockResolvedValueOnce('fresh-rt');
      mockUserService.replaceRefreshHash.mockResolvedValue(true);

      const result = await authService.refreshTokens('user-uuid-1', 'valid-rt');

      expect(result).toEqual({
        access_token: 'fresh-at',
        refresh_token: 'fresh-rt',
        user: sampleSessionUser,
      });
      expect(mockUserService.replaceRefreshHash).toHaveBeenCalledWith(
        'user-uuid-1',
        sampleUser.refreshToken,
        sha256('fresh-rt'),
      );
    });

    it('should refresh tokens when user has moodle token present', async () => {
      mockUserService.findById.mockResolvedValue({
        ...sampleUser,
        token: 'existing-moodle-token',
      });
      mockJwtService.signAsync
        .mockResolvedValueOnce('fresh-at')
        .mockResolvedValueOnce('fresh-rt');
      mockUserService.replaceRefreshHash.mockResolvedValue(true);

      const result = await authService.refreshTokens('user-uuid-1', 'valid-rt');

      expect(result).toEqual({
        access_token: 'fresh-at',
        refresh_token: 'fresh-rt',
        user: sampleSessionUser,
      });
    });

    it('should refresh tokens when user does not have moodleId or token', async () => {
      mockUserService.findById.mockResolvedValue({
        ...sampleUser,
        token: null,
        moodleId: null,
      });
      mockJwtService.signAsync
        .mockResolvedValueOnce('fresh-at')
        .mockResolvedValueOnce('fresh-rt');
      mockUserService.replaceRefreshHash.mockResolvedValue(true);

      const result = await authService.refreshTokens('user-uuid-1', 'valid-rt');

      expect(result).toEqual({
        access_token: 'fresh-at',
        refresh_token: 'fresh-rt',
        user: { ...sampleSessionUser, isLinked: false },
      });
    });

    it('denies rotation if the validated hash has since changed', async () => {
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('fresh-at')
        .mockResolvedValueOnce('fresh-rt');
      mockUserService.replaceRefreshHash.mockResolvedValue(false);

      await expect(
        authService.refreshTokens(sampleUser.id, 'valid-rt'),
      ).rejects.toThrow('Access Denied');
    });

    it('should throw ForbiddenException if user not found or has no refresh token', async () => {
      mockUserService.findById.mockResolvedValue(null);

      await expect(
        authService.refreshTokens('non-existent', 'rt'),
      ).rejects.toThrow(ForbiddenException);

      mockUserService.findById.mockResolvedValue({
        ...sampleUser,
        refreshToken: null,
      });

      await expect(
        authService.refreshTokens(sampleUser.id, 'rt'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if refresh token does not match hash', async () => {
      mockUserService.findById.mockResolvedValue(sampleUser);

      await expect(
        authService.refreshTokens(sampleUser.id, 'mismatched-rt'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should reject a rotated refresh token that shares the first 72 bytes with the current one', async () => {
      const sharedPrefix = 'x'.repeat(72);

      mockUserService.findById.mockResolvedValue({
        ...sampleUser,
        refreshToken: sha256(`${sharedPrefix}.current`),
      });

      await expect(
        authService.refreshTokens(sampleUser.id, `${sharedPrefix}.rotated`),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should reject a legacy bcrypt hash so the user signs in again', async () => {
      mockUserService.findById.mockResolvedValue({
        ...sampleUser,
        refreshToken: '$2b$12$legacyBcryptHashValue',
      });

      await expect(
        authService.refreshTokens(sampleUser.id, 'valid-rt'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('loginWithGoogle', () => {
    const googleDto: GoogleAuthDto = {
      idToken: 'valid-google-id-token',
    };

    it('should throw BadRequestException if GOOGLE_CLIENT_ID is not configured', async () => {
      delete process.env.GOOGLE_CLIENT_ID;

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException if token verification fails', async () => {
      mockVerifyIdToken.mockRejectedValue(new Error('Invalid token'));

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException if token payload has no email', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({ name: 'No Email User' }),
      });

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException if email_verified is not true', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'unverified@example.com',
          email_verified: false,
        }),
      });

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should authenticate existing linked user and return isLinked=true', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'student@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          name: 'Test Student',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(sampleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('google-at')
        .mockResolvedValueOnce('google-rt');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-google-rt');
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      const result = await authService.loginWithGoogle(googleDto);

      expect(result).toEqual({
        access_token: 'google-at',
        refresh_token: 'google-rt',
        isLinked: true,
        user: sampleSessionUser,
      });
      expect(mockUserService.findByEmail).toHaveBeenCalledWith(
        'student@student.karazin.ua',
      );
    });

    it('should authenticate existing unlinked user and return isLinked=false', async () => {
      const unlinkedUser: User = {
        ...sampleUser,
        id: 'unlinked-user-1',
        email: 'unlinked@student.karazin.ua',
        token: null,
        moodleId: null,
      };

      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'unlinked@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          name: 'Unlinked Student',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(unlinkedUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('google-at')
        .mockResolvedValueOnce('google-rt');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-google-rt');
      mockUserService.updateUser.mockResolvedValue(unlinkedUser);

      const result = await authService.loginWithGoogle(googleDto);

      expect(result).toEqual({
        access_token: 'google-at',
        refresh_token: 'google-rt',
        isLinked: false,
        user: {
          id: 'unlinked-user-1',
          email: 'unlinked@student.karazin.ua',
          name: 'Test Student',
          roles: [Role.OPPORTUNITIES_USER],
          isLinked: false,
        },
      });
    });

    it('should create new user on first Google login and return isLinked=false', async () => {
      const newGoogleUser: User = {
        ...sampleUser,
        id: 'new-google-user',
        email: 'newuser@student.karazin.ua',
        token: null,
        moodleId: null,
      };

      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'newuser@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          given_name: 'New',
          family_name: 'User',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-random-pw');
      mockUserService.createUser.mockResolvedValue(newGoogleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('new-google-at')
        .mockResolvedValueOnce('new-google-rt');
      mockUserService.updateUser.mockResolvedValue(newGoogleUser);

      const result = await authService.loginWithGoogle(googleDto);

      expect(result).toEqual({
        access_token: 'new-google-at',
        refresh_token: 'new-google-rt',
        isLinked: false,
        user: {
          id: 'new-google-user',
          email: 'newuser@student.karazin.ua',
          name: 'Test Student',
          roles: [Role.OPPORTUNITIES_USER],
          isLinked: false,
        },
      });
      expect(mockUserService.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'newuser@student.karazin.ua',
          name: 'New User',
        }),
      );
    });

    it('should recover from Prisma P2002 race condition by returning existing user', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'raceuser@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          name: 'Race User',
        }),
      });
      mockUserService.findByEmail
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(sampleUser);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-random-pw');
      mockUserService.createUser.mockRejectedValue({ code: 'P2002' });
      mockJwtService.signAsync
        .mockResolvedValueOnce('race-at')
        .mockResolvedValueOnce('race-rt');
      mockUserService.updateUser.mockResolvedValue(sampleUser);

      const result = await authService.loginWithGoogle(googleDto);

      expect(result).toHaveProperty('access_token', 'race-at');
    });

    it('should throw BadRequestException on P2002 if existing user still cannot be found', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'raceuser@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          name: 'Race User',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-random-pw');
      mockUserService.createUser.mockRejectedValue({ code: 'P2002' });

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should rethrow unexpected non-P2002 error from createUser', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'crashuser@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          name: 'Crash User',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-random-pw');
      mockUserService.createUser.mockRejectedValue(
        new Error('Fatal DB failure'),
      );

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        'Fatal DB failure',
      );
    });

    it('should set name to undefined when Google payload has empty given and family names', async () => {
      const newGoogleUser: User = {
        ...sampleUser,
        id: 'noname-user',
        email: 'noname@student.karazin.ua',
        name: null,
      };

      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'noname@student.karazin.ua',
          email_verified: true,
          hd: 'student.karazin.ua',
          given_name: '',
          family_name: '',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-random-pw');
      mockUserService.createUser.mockResolvedValue(newGoogleUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('noname-at')
        .mockResolvedValueOnce('noname-rt');
      mockUserService.updateUser.mockResolvedValue(newGoogleUser);

      await authService.loginWithGoogle(googleDto);

      expect(mockUserService.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'noname@student.karazin.ua',
          name: undefined,
        }),
      );
    });

    it('should throw ForbiddenException if user has non-corporate domain (@gmail.com) and hd is missing', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'personal@gmail.com',
          email_verified: true,
          name: 'Personal User',
        }),
      });

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        new ForbiddenException(AUTH_ERROR.CORPORATE_DOMAIN_REQUIRED),
      );
    });

    it('should throw ForbiddenException if user has non-karazin Workspace domain', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'user@kpi.ua',
          email_verified: true,
          hd: 'kpi.ua',
          name: 'Other University User',
        }),
      });

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        new ForbiddenException(AUTH_ERROR.CORPORATE_DOMAIN_REQUIRED),
      );
    });

    it('should throw ForbiddenException if email domain does not match allowed domains even if hd is forged', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'user@attacker.com',
          email_verified: true,
          hd: 'student.karazin.ua',
          name: 'Attacker User',
        }),
      });

      await expect(authService.loginWithGoogle(googleDto)).rejects.toThrow(
        new ForbiddenException(AUTH_ERROR.CORPORATE_DOMAIN_REQUIRED),
      );
    });

    it('should allow university staff/lecturer with @karazin.ua domain', async () => {
      const lecturerUser: User = {
        ...sampleUser,
        id: 'lecturer-id',
        email: 'lecturer@karazin.ua',
      };

      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'lecturer@karazin.ua',
          email_verified: true,
          hd: 'karazin.ua',
          name: 'Lecturer User',
        }),
      });
      mockUserService.findByEmail.mockResolvedValue(lecturerUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('lecturer-at')
        .mockResolvedValueOnce('lecturer-rt');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-rt');
      mockUserService.updateUser.mockResolvedValue(lecturerUser);

      const result = await authService.loginWithGoogle(googleDto);

      expect(result).toEqual({
        access_token: 'lecturer-at',
        refresh_token: 'lecturer-rt',
        isLinked: true,
        user: {
          ...sampleSessionUser,
          id: 'lecturer-id',
          email: 'lecturer@karazin.ua',
        },
      });
    });
  });

  describe('linkMoodleAccount', () => {
    const linkDto: LinkMoodleDto = {
      username: 'student.login',
      password: 'MoodlePassword123',
    };

    it('should throw BadRequestException if user is not found', async () => {
      mockUserService.findById.mockResolvedValue(null);

      await expect(
        authService.linkMoodleAccount('non-existent-id', linkDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if Moodle authentication fails', async () => {
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockGetCreds.getToken.mockRejectedValue(new Error('Invalid credentials'));

      await expect(
        authService.linkMoodleAccount(sampleUser.id, linkDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ConflictException if Moodle account is already linked to another user', async () => {
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockGetCreds.getToken.mockResolvedValue('linked-moodle-token');
      mockGetCreds.getUserId.mockResolvedValue('7777');
      mockUserService.findByMoodleId.mockResolvedValue({
        ...sampleUser,
        id: 'other-user-uuid',
      });

      await expect(
        authService.linkMoodleAccount(sampleUser.id, linkDto),
      ).rejects.toThrow(
        new ConflictException(AUTH_ERROR.MOODLE_ALREADY_LINKED),
      );
    });

    it('should successfully link moodle account and return isLinked=true with new tokens', async () => {
      const linkedUser: User = {
        ...sampleUser,
        token: 'linked-moodle-token',
        moodleId: '7777',
      };

      mockUserService.findById.mockResolvedValue(sampleUser);
      mockGetCreds.getToken.mockResolvedValue('linked-moodle-token');
      mockGetCreds.getUserId.mockResolvedValue('7777');
      mockUserService.findByMoodleId.mockResolvedValue(null);
      mockUserService.updateUser.mockResolvedValue(linkedUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('updated-at')
        .mockResolvedValueOnce('updated-rt');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-updated-rt');

      const result = await authService.linkMoodleAccount(
        sampleUser.id,
        linkDto,
      );

      expect(result).toEqual({
        access_token: 'updated-at',
        refresh_token: 'updated-rt',
        isLinked: true,
        user: sampleSessionUser,
      });
      expect(mockUserService.updateUser).toHaveBeenCalledWith(sampleUser.id, {
        token: 'linked-moodle-token',
        moodleId: '7777',
        roles: [Role.OPPORTUNITIES_USER, Role.MOODLE_STUDENT],
      });
    });

    it('should allow user to re-link when existingMoodleUser belongs to the same user', async () => {
      const linkedUser: User = {
        ...sampleUser,
        token: 'relinked-token',
        moodleId: '7777',
      };

      mockUserService.findById.mockResolvedValue(sampleUser);
      mockGetCreds.getToken.mockResolvedValue('relinked-token');
      mockGetCreds.getUserId.mockResolvedValue('7777');
      mockUserService.findByMoodleId.mockResolvedValue(sampleUser);
      mockUserService.updateUser.mockResolvedValue(linkedUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('relinked-at')
        .mockResolvedValueOnce('relinked-rt');
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-relinked-rt');

      const result = await authService.linkMoodleAccount(
        sampleUser.id,
        linkDto,
      );

      expect(result).toEqual({
        access_token: 'relinked-at',
        refresh_token: 'relinked-rt',
        isLinked: true,
        user: sampleSessionUser,
      });
    });
  });

  describe('unlinkMoodleAccount', () => {
    it('should throw BadRequestException if user is not found', async () => {
      mockUserService.findById.mockResolvedValue(null);

      await expect(
        authService.unlinkMoodleAccount('non-existent-id'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should successfully unlink Moodle account and return isLinked=false with new tokens', async () => {
      const unlinkedUser: User = {
        ...sampleUser,
        token: null,
        moodleId: null,
      };

      mockUserService.findById.mockResolvedValue(sampleUser);
      mockUserService.updateUser.mockResolvedValue(unlinkedUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('unlinked-at')
        .mockResolvedValueOnce('unlinked-rt');

      const result = await authService.unlinkMoodleAccount(sampleUser.id);

      expect(result).toEqual({
        access_token: 'unlinked-at',
        refresh_token: 'unlinked-rt',
        isLinked: false,
        user: { ...sampleSessionUser, isLinked: false },
      });
      expect(mockUserService.updateUser).toHaveBeenCalledWith(sampleUser.id, {
        token: null,
        moodleId: null,
        refreshToken: sha256('unlinked-rt'),
        roles: [Role.OPPORTUNITIES_USER],
      });
      expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          roles: [Role.OPPORTUNITIES_USER],
        }),
        expect.any(Object),
      );
    });

    it('should preserve MOODLE_STUDENT role on unlink if user previously had it', async () => {
      const studentUser: User = {
        ...sampleUser,
        roles: [Role.OPPORTUNITIES_USER, Role.MOODLE_STUDENT],
      };
      const unlinkedUser: User = {
        ...studentUser,
        token: null,
        moodleId: null,
      };

      mockUserService.findById.mockResolvedValue(studentUser);
      mockUserService.updateUser.mockResolvedValue(unlinkedUser);
      mockJwtService.signAsync
        .mockResolvedValueOnce('unlinked-at')
        .mockResolvedValueOnce('unlinked-rt');

      const result = await authService.unlinkMoodleAccount(studentUser.id);

      expect(result.isLinked).toBe(false);
      expect(mockUserService.updateUser).toHaveBeenCalledWith(studentUser.id, {
        token: null,
        moodleId: null,
        refreshToken: sha256('unlinked-rt'),
        roles: [Role.OPPORTUNITIES_USER, Role.MOODLE_STUDENT],
      });
      expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          roles: [Role.OPPORTUNITIES_USER, Role.MOODLE_STUDENT],
        }),
        expect.any(Object),
      );
    });
  });

  describe('getTokens secrets verification', () => {
    it('should throw Error if JWT secrets are placeholders or missing', async () => {
      // AT_SECRET placeholder
      process.env.AT_SECRET = 'your-access-token-secret-key';
      process.env.RT_SECRET = 'valid-production-rt-secret';

      await expect(
        authService.getTokens({ userId: 'u1', email: 'test@example.com' }),
      ).rejects.toThrow('JWT secrets are not configured securely');

      // AT_SECRET missing
      delete process.env.AT_SECRET;

      await expect(
        authService.getTokens({ userId: 'u1', email: 'test@example.com' }),
      ).rejects.toThrow('JWT secrets are not configured securely');

      // RT_SECRET placeholder
      process.env.AT_SECRET = 'valid-production-at-secret';
      process.env.RT_SECRET = 'your-refresh-token-secret-key';

      await expect(
        authService.getTokens({ userId: 'u1', email: 'test@example.com' }),
      ).rejects.toThrow('JWT secrets are not configured securely');

      // RT_SECRET missing
      delete process.env.RT_SECRET;

      await expect(
        authService.getTokens({ userId: 'u1', email: 'test@example.com' }),
      ).rejects.toThrow('JWT secrets are not configured securely');
    });

    it('should omit moodleToken and moodleId from signed JWT payloads', async () => {
      process.env.AT_SECRET = 'valid-production-at-secret';
      process.env.RT_SECRET = 'valid-production-rt-secret';
      mockJwtService.signAsync
        .mockResolvedValueOnce('at-token')
        .mockResolvedValueOnce('rt-token');

      await authService.getTokens({
        userId: 'u1',
        email: 'test@karazin.ua',
        roles: [Role.MOODLE_STUDENT],
      });

      expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
        1,
        {
          sub: 'u1',
          email: 'test@karazin.ua',
          roles: [Role.MOODLE_STUDENT],
        },
        expect.objectContaining({ algorithm: JWT_ALGORITHM }),
      );
      expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
        2,
        {
          sub: 'u1',
          email: 'test@karazin.ua',
          jti: expect.stringMatching(/^[0-9a-f]{32}$/),
        },
        expect.objectContaining({ algorithm: JWT_ALGORITHM }),
      );
    });

    it('should include a unique jti on each refresh token so same-second rotations differ', async () => {
      process.env.AT_SECRET = 'valid-production-at-secret';
      process.env.RT_SECRET = 'valid-production-rt-secret';
      mockJwtService.signAsync
        .mockResolvedValueOnce('at-1')
        .mockResolvedValueOnce('rt-1')
        .mockResolvedValueOnce('at-2')
        .mockResolvedValueOnce('rt-2');

      await authService.getTokens({ userId: 'u1', email: 'test@karazin.ua' });
      await authService.getTokens({ userId: 'u1', email: 'test@karazin.ua' });

      const firstRtPayload = mockJwtService.signAsync.mock.calls[1][0] as {
        jti?: string;
      };
      const secondRtPayload = mockJwtService.signAsync.mock.calls[3][0] as {
        jti?: string;
      };

      expect(firstRtPayload.jti).toMatch(/^[0-9a-f]{32}$/);
      expect(secondRtPayload.jti).toMatch(/^[0-9a-f]{32}$/);
      expect(firstRtPayload.jti).not.toBe(secondRtPayload.jti);
    });
  });

  describe('getSessionUser', () => {
    it('should return safe session metadata for an existing user', async () => {
      mockUserService.findById.mockResolvedValue(sampleUser);

      const sessionUser = await authService.getSessionUser(sampleUser.id);

      expect(sessionUser).toEqual(sampleSessionUser);
    });

    it('should throw UnauthorizedException when user is not found', async () => {
      mockUserService.findById.mockResolvedValue(null);

      await expect(authService.getSessionUser('missing-id')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('logoutByRefreshToken', () => {
    it('propagates a persistence failure after verification', async () => {
      mockJwtService.verifyAsync.mockResolvedValue({ sub: sampleUser.id });
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockUserService.replaceRefreshHash.mockRejectedValueOnce(
        new Error('write failed'),
      );

      await expect(
        authService.logoutByRefreshToken('valid-rt'),
      ).rejects.toThrow('write failed');
    });

    it('should revoke stored refresh token when cookie token matches DB hash', async () => {
      mockJwtService.verifyAsync.mockResolvedValue({ sub: sampleUser.id });
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockUserService.replaceRefreshHash.mockResolvedValueOnce(true);

      const revoked = await authService.logoutByRefreshToken('valid-rt');

      expect(revoked).toBe(true);
      expect(mockJwtService.verifyAsync).toHaveBeenCalledWith('valid-rt', {
        secret: 'valid-production-rt-secret',
        algorithms: [JWT_ALGORITHM],
      });
      expect(mockUserService.replaceRefreshHash).toHaveBeenCalledWith(
        sampleUser.id,
        sampleUser.refreshToken,
        null,
      );
      expect(mockUserService.updateUser).not.toHaveBeenCalled();
    });

    it('should return false when a concurrent login replaces the refresh hash before logout clears it', async () => {
      mockJwtService.verifyAsync.mockResolvedValue({ sub: sampleUser.id });
      mockUserService.findById.mockResolvedValue(sampleUser);
      mockUserService.replaceRefreshHash.mockResolvedValueOnce(false);

      const revoked = await authService.logoutByRefreshToken('valid-rt');

      expect(revoked).toBe(false);
      expect(mockUserService.replaceRefreshHash).toHaveBeenCalledWith(
        sampleUser.id,
        sampleUser.refreshToken,
        null,
      );
    });

    it('should return false without clearing DB hash when refresh token hash does not match', async () => {
      mockJwtService.verifyAsync.mockResolvedValue({ sub: sampleUser.id });
      mockUserService.findById.mockResolvedValue(sampleUser);

      const revoked = await authService.logoutByRefreshToken('stale-rt');

      expect(revoked).toBe(false);
      expect(mockUserService.replaceRefreshHash).not.toHaveBeenCalled();
    });

    it('should return false when refresh token verification throws', async () => {
      mockJwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));

      const revoked = await authService.logoutByRefreshToken('expired-rt');

      expect(revoked).toBe(false);
      expect(mockUserService.findById).not.toHaveBeenCalled();
    });

    it('should return false when RT_SECRET is missing or uses the default placeholder', async () => {
      delete process.env.RT_SECRET;
      await expect(authService.logoutByRefreshToken('valid-rt')).resolves.toBe(
        false,
      );

      process.env.RT_SECRET = 'your-refresh-token-secret-key';
      await expect(authService.logoutByRefreshToken('valid-rt')).resolves.toBe(
        false,
      );

      expect(mockJwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('should return false when verified refresh token payload has no sub', async () => {
      mockJwtService.verifyAsync.mockResolvedValue({});

      const revoked = await authService.logoutByRefreshToken('rt-without-sub');

      expect(revoked).toBe(false);
      expect(mockUserService.findById).not.toHaveBeenCalled();
    });

    it('should return false when user has no stored refresh token hash', async () => {
      mockJwtService.verifyAsync.mockResolvedValue({ sub: sampleUser.id });
      mockUserService.findById.mockResolvedValue({
        ...sampleUser,
        refreshToken: null,
      });

      const revoked = await authService.logoutByRefreshToken('valid-rt');

      expect(revoked).toBe(false);
      expect(bcrypt.compare).not.toHaveBeenCalled();
    });
  });
});
