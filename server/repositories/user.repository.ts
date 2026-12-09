import { ensureDatabaseSchema, prisma } from '../config/database.ts';
import type { User } from '@prisma/client';

export type PublicUser = Omit<User, 'passwordHash'>;

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _passwordHash, ...rest } = user;
  return rest;
}

export const userRepository = {
  async findByEmail(email: string): Promise<User | null> {
    await ensureDatabaseSchema();
    return prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
  },

  async findById(id: string): Promise<User | null> {
    await ensureDatabaseSchema();
    return prisma.user.findUnique({
      where: { id },
    });
  },

  async create(data: { name: string; email: string; passwordHash: string }): Promise<User> {
    await ensureDatabaseSchema();
    return prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        passwordHash: data.passwordHash,
      },
    });
  },

  async updateProfile(
    id: string,
    data: { name: string; defaultLanguage: string }
  ): Promise<User> {
    await ensureDatabaseSchema();
    return prisma.user.update({
      where: { id },
      data,
    });
  },

  async updatePassword(id: string, passwordHash: string): Promise<User> {
    await ensureDatabaseSchema();
    return prisma.user.update({
      where: { id },
      data: { passwordHash },
    });
  },
};
