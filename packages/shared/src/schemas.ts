import { z } from 'zod';

export const email = z.string().trim().toLowerCase().max(254).email();
export const emailCode = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');
// invite codes avoid look-alike characters (no 0/O, 1/I/L)
export const INVITE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const inviteCode = z
  .string()
  .trim()
  .toUpperCase()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(new RegExp(`^[${INVITE_ALPHABET}]{10}$`), 'Invite codes are 10 letters and numbers'));
export const spaceName = z.string().trim().min(1).max(40);
export const role = z.enum(['guardian', 'adult', 'child']);

export const startSignIn = z.object({ email });
export const verifySignIn = z.object({ email, code: emailCode, device: z.string().trim().max(80).optional() });
export const createSpace = z.object({ name: spaceName });
export const createInvite = z.object({ role, uses: z.number().int().min(1).max(20).default(1) });
export const acceptInvite = z.object({ code: inviteCode });

export type Space = { id: string; name: string; role: 'owner' | 'guardian' | 'adult' | 'child'; members: number };
export type Me = { id: string; email: string; displayName: string | null; avatar: string | null };
export type ApiError = { error: { code: string; message: string } };

export const AVATAR_PATTERN = /^(pal|hobby):[a-z0-9-]{1,32}$/;
export const updateMe = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    avatar: z.string().regex(AVATAR_PATTERN).nullable().optional(),
  })
  .refine((v) => v.displayName !== undefined || v.avatar !== undefined, 'Nothing to change');

export type Member = { id: string; displayName: string | null; avatar: string | null; role: Space['role'] };
