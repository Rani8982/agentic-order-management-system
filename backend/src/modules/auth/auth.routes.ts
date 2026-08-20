import { Router } from 'express';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { authLimiter } from '../../middleware/rateLimit';
import { loginSchema, registerSchema } from './auth.schema';
import * as controller from './auth.controller';

export const authRouter = Router();

/** POST /api/auth/register — create a customer account and return a JWT. */
authRouter.post('/register', authLimiter, validate({ body: registerSchema }), controller.register);

/** POST /api/auth/login — exchange credentials for a JWT. */
authRouter.post('/login', authLimiter, validate({ body: loginSchema }), controller.login);

/** GET /api/auth/me — the current user, derived from the bearer token. */
authRouter.get('/me', requireAuth, controller.me);
