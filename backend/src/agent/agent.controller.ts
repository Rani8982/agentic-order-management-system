import type { Request, Response } from 'express';
import { validated } from '../middleware/validate';
import { serialize } from '../lib/serialize';
import { UnauthorizedError } from '../lib/errors';
import * as agentService from './agentService';
import { AGENT_TOOLS } from './tools';
import { getProvider } from './provider';
import type { ChatInput } from './agent.schema';

function userFrom(req: Request) {
  if (!req.user) throw new UnauthorizedError();
  return { id: req.user.id, role: req.user.role };
}

export async function chat(req: Request, res: Response): Promise<void> {
  const { body } = validated<{ body: ChatInput }>(req);

  const reply = await agentService.chat({
    user: userFrom(req),
    conversationId: body.conversationId,
    message: body.message,
    confirm: body.confirm,
  });

  res.status(200).json(serialize(reply));
}

export async function listConversations(req: Request, res: Response): Promise<void> {
  const data = await agentService.listConversations(userFrom(req).id);
  res.status(200).json(serialize({ data }));
}

export async function getConversation(req: Request, res: Response): Promise<void> {
  const { params } = validated<{ params: { id: string } }>(req);
  const conversation = await agentService.getConversation(userFrom(req).id, params.id);
  res.status(200).json(serialize({ data: conversation }));
}

export async function deleteConversation(req: Request, res: Response): Promise<void> {
  const { params } = validated<{ params: { id: string } }>(req);
  await agentService.deleteConversation(userFrom(req).id, params.id);
  res.status(204).send();
}

/** Introspection: what the agent can do and which provider is live. */
export async function capabilities(_req: Request, res: Response): Promise<void> {
  res.status(200).json({
    provider: getProvider().name,
    tools: AGENT_TOOLS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      requiresConfirmation: tool.requiresConfirmation,
    })),
  });
}
