import bcrypt from 'bcryptjs';
import type { Role, User } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { signToken } from '../../lib/jwt';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../lib/errors';
import type { LoginInput, RegisterInput } from './auth.schema';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: Date;
}

export interface AuthResult {
  user: PublicUser;
  token: string;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export async function register(input: RegisterInput): Promise<AuthResult> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError('An account with that email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      passwordHash,
      // Roles are never self-assigned; admins are created by the seed script
      // or promoted directly in the database.
      role: 'CUSTOMER',
    },
  });

  return {
    user: toPublicUser(user),
    token: signToken({ sub: user.id, email: user.email, role: user.role }),
  };
}

export async function login(input: LoginInput): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });

  // Always run a comparison, even when the user does not exist, so response
  // time does not reveal whether an email is registered.
  const hash =
    user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidiu';
  const passwordMatches = await bcrypt.compare(input.password, hash);

  if (!user || !passwordMatches) {
    throw new UnauthorizedError('Invalid email or password');
  }

  return {
    user: toPublicUser(user),
    token: signToken({ sub: user.id, email: user.email, role: user.role }),
  };
}

export async function getUserById(id: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) {
    throw new NotFoundError('User');
  }
  return toPublicUser(user);
}
