import { userRepository, toPublicUser, type PublicUser } from '../repositories/user.repository.ts';
import { hashPassword, verifyPassword } from '../utils/password.ts';
import { signAuthToken } from '../utils/jwt.ts';
import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors.ts';

export const authService = {
  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ user: PublicUser; token: string }> {
    const existing = await userRepository.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await hashPassword(input.password);
    const created = await userRepository.create({
      name: input.name,
      email: input.email,
      passwordHash,
    });

    const token = signAuthToken({
      sub: created.id,
      email: created.email,
      name: created.name,
    });

    return { user: toPublicUser(created), token };
  },

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ user: PublicUser; token: string }> {
    const user = await userRepository.findByEmail(input.email);
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
    });

    return { user: toPublicUser(user), token };
  },

  async getMe(userId: string): Promise<PublicUser> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError('User account not found');
    }
    return toPublicUser(user);
  },

  async updateProfile(
    userId: string,
    input: { name: string; defaultLanguage: string }
  ): Promise<PublicUser> {
    const updated = await userRepository.updateProfile(userId, input);
    return toPublicUser(updated);
  },

  async changePassword(
    userId: string,
    input: { currentPassword: string; newPassword: string }
  ): Promise<void> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError('User account not found');
    }
    const valid = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Current password is incorrect');
    }
    const nextHash = await hashPassword(input.newPassword);
    await userRepository.updatePassword(userId, nextHash);
  },
};
