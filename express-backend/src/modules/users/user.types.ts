import { z } from 'zod';

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: string;
}
export type PublicUser = Omit<User, 'passwordHash'>;

export const registerUserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(128),
});
export type RegisterUserInput = z.infer<typeof registerUserSchema>;

export const toPublicUser = ({ passwordHash: _omit, ...rest }: User): PublicUser => rest;
