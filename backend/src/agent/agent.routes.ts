import { Router } from 'express';
import { validate } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';
import { agentLimiter } from '../middleware/rateLimit';
import { chatSchema, conversationIdParamSchema } from './agent.schema';
import * as controller from './agent.controller';

export const agentRouter = Router();

agentRouter.use(requireAuth);

/** GET /api/agent/capabilities — tool surface and active provider. */
agentRouter.get('/capabilities', controller.capabilities);

/**
 * POST /api/agent/chat — one customer turn.
 * Rate limited separately: each call can fan out into several LLM requests.
 */
agentRouter.post('/chat', agentLimiter, validate({ body: chatSchema }), controller.chat);

/** GET /api/agent/conversations */
agentRouter.get('/conversations', controller.listConversations);

/** GET /api/agent/conversations/:id — full transcript, including tool steps. */
agentRouter.get(
  '/conversations/:id',
  validate({ params: conversationIdParamSchema }),
  controller.getConversation,
);

/** DELETE /api/agent/conversations/:id */
agentRouter.delete(
  '/conversations/:id',
  validate({ params: conversationIdParamSchema }),
  controller.deleteConversation,
);
