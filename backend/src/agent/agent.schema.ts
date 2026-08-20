import { z } from 'zod';

export const chatSchema = z
  .object({
    conversationId: z.uuid('Invalid conversation id').optional(),
    message: z.string().trim().min(1, 'Message cannot be empty').max(2000).optional(),
    /** Answer to a pendingAction returned by a previous reply. */
    confirm: z
      .object({
        toolUseId: z.string().trim().min(1).max(128),
        approved: z.boolean(),
      })
      .optional(),
  })
  .refine((body) => Boolean(body.message) || Boolean(body.confirm), {
    message: 'Provide a message, a confirmation, or both',
  })
  .refine((body) => !body.confirm || Boolean(body.conversationId), {
    message: 'conversationId is required when answering a confirmation',
    path: ['conversationId'],
  });

export const conversationIdParamSchema = z.object({
  id: z.uuid('Invalid conversation id'),
});

export type ChatInput = z.infer<typeof chatSchema>;
