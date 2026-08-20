import { prisma } from '../../src/lib/prisma';
import * as providerModule from '../../src/agent/provider';
import { chat, findPendingToolUse, toProviderMessages } from '../../src/agent/agentService';
import { AgentProviderError, NotFoundError } from '../../src/lib/errors';
import { createProduct, createUser, resetDatabase, stockOf } from '../helpers/db';

describe('agent service', () => {
  beforeEach(async () => {
    await resetDatabase();
    providerModule.resetProvider();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('a read-only turn', () => {
    it('runs the tool, answers, and persists the whole trace', async () => {
      const user = await createUser();
      await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', stock: 10 });

      const reply = await chat({
        user: { id: user.id, role: user.role },
        message: 'do you have any shampoo?',
      });

      expect(reply.status).toBe('complete');
      expect(reply.steps.map((s) => s.tool)).toEqual(['search_products']);
      expect(reply.message).toContain('Citrus Shampoo');

      // USER, ASSISTANT(tool_use), TOOL, ASSISTANT(final)
      const rows = await prisma.agentMessage.findMany({
        where: { conversationId: reply.conversationId },
        orderBy: { createdAt: 'asc' },
      });
      expect(rows.map((r) => r.role)).toEqual(['USER', 'ASSISTANT', 'TOOL', 'ASSISTANT']);
    });

    it('titles the conversation from the first message', async () => {
      const user = await createUser();
      await createProduct({ name: 'Coffee' });

      const reply = await chat({
        user: { id: user.id, role: user.role },
        message: 'looking for coffee please',
      });

      const conversation = await prisma.conversation.findUniqueOrThrow({
        where: { id: reply.conversationId },
      });
      expect(conversation.title).toBe('looking for coffee please');
    });

    it('continues an existing conversation', async () => {
      const user = await createUser();
      await createProduct({ name: 'Coffee', stock: 10 });

      const first = await chat({ user: { id: user.id, role: user.role }, message: 'coffee?' });
      const second = await chat({
        user: { id: user.id, role: user.role },
        conversationId: first.conversationId,
        message: 'and tea?',
      });

      expect(second.conversationId).toBe(first.conversationId);
      const count = await prisma.agentMessage.count({
        where: { conversationId: first.conversationId },
      });
      expect(count).toBeGreaterThan(4);
    });

    it("refuses to open someone else's conversation", async () => {
      const owner = await createUser();
      const stranger = await createUser();
      await createProduct({ name: 'Coffee' });

      const reply = await chat({ user: { id: owner.id, role: owner.role }, message: 'coffee?' });

      await expect(
        chat({
          user: { id: stranger.id, role: stranger.role },
          conversationId: reply.conversationId,
          message: 'hello',
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('the confirmation gate', () => {
    it('pauses before placing an order instead of just doing it', async () => {
      const user = await createUser();
      const product = await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', stock: 10 });

      const reply = await chat({
        user: { id: user.id, role: user.role },
        message: 'order 2 bottles of shampoo',
      });

      expect(reply.status).toBe('confirmation_required');
      expect(reply.pendingAction?.tool).toBe('place_order');
      expect(reply.pendingAction?.summary).toContain('2 × PC-SH-1');

      // Nothing has actually happened yet.
      expect(await prisma.order.count()).toBe(0);
      expect(await stockOf(product.id)).toBe(10);
    });

    it('places the order once approved', async () => {
      const user = await createUser();
      const product = await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', stock: 10 });

      const paused = await chat({
        user: { id: user.id, role: user.role },
        message: 'order 2 bottles of shampoo',
      });

      const done = await chat({
        user: { id: user.id, role: user.role },
        conversationId: paused.conversationId,
        confirm: { toolUseId: paused.pendingAction!.toolUseId, approved: true },
      });

      expect(done.status).toBe('complete');
      expect(done.steps[0]?.tool).toBe('place_order');
      expect(await prisma.order.count()).toBe(1);
      expect(await stockOf(product.id)).toBe(8);
    });

    it('does nothing when the customer declines', async () => {
      const user = await createUser();
      const product = await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', stock: 10 });

      const paused = await chat({
        user: { id: user.id, role: user.role },
        message: 'order 2 bottles of shampoo',
      });

      const done = await chat({
        user: { id: user.id, role: user.role },
        conversationId: paused.conversationId,
        confirm: { toolUseId: paused.pendingAction!.toolUseId, approved: false },
      });

      expect(done.status).toBe('complete');
      expect(await prisma.order.count()).toBe(0);
      expect(await stockOf(product.id)).toBe(10);

      const toolRow = await prisma.agentMessage.findFirst({
        where: { conversationId: paused.conversationId, role: 'TOOL', toolName: 'place_order' },
      });
      expect((toolRow?.toolResult as { output?: { declined?: boolean } })?.output?.declined).toBe(
        true,
      );
    });

    it('closes an abandoned confirmation so the transcript stays replayable', async () => {
      const user = await createUser();
      await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', stock: 10 });

      const paused = await chat({
        user: { id: user.id, role: user.role },
        message: 'order 2 bottles of shampoo',
      });

      // The customer ignores the prompt and asks something else entirely.
      await chat({
        user: { id: user.id, role: user.role },
        conversationId: paused.conversationId,
        message: 'actually, what is my order status?',
      });

      const rows = await prisma.agentMessage.findMany({
        where: { conversationId: paused.conversationId },
        orderBy: { createdAt: 'asc' },
      });

      // Every tool_use must have a matching tool_result, or the next API call
      // would be rejected outright.
      expect(findPendingToolUse(rows)).toBeNull();
      expect(await prisma.order.count()).toBe(0);
    });

    it('ignores a confirmation whose id does not match the pending action', async () => {
      const user = await createUser();
      await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', stock: 10 });

      const paused = await chat({
        user: { id: user.id, role: user.role },
        message: 'order 2 bottles of shampoo',
      });

      await chat({
        user: { id: user.id, role: user.role },
        conversationId: paused.conversationId,
        confirm: { toolUseId: 'not-the-right-id', approved: true },
      });

      // A mismatched approval must never be treated as approval.
      expect(await prisma.order.count()).toBe(0);
    });
  });

  describe('resilience', () => {
    it('degrades gracefully when the model provider fails', async () => {
      const user = await createUser();
      await createProduct({ name: 'Coffee' });

      jest.spyOn(providerModule, 'getProvider').mockReturnValue({
        name: 'claude',
        createTurn: async () => {
          throw new AgentProviderError('upstream exploded');
        },
      });

      const reply = await chat({ user: { id: user.id, role: user.role }, message: 'coffee?' });

      expect(reply.degraded).toBe(true);
      expect(reply.status).toBe('complete');
      expect(reply.message).toMatch(/trouble reaching/i);

      // The failure is recorded so the UI history stays coherent.
      const row = await prisma.agentMessage.findFirst({
        where: { conversationId: reply.conversationId, role: 'ASSISTANT' },
      });
      expect(row?.isError).toBe(true);
    });

    it('lets an unexpected error propagate rather than masking it', async () => {
      const user = await createUser();

      jest.spyOn(providerModule, 'getProvider').mockReturnValue({
        name: 'claude',
        createTurn: async () => {
          throw new TypeError('a genuine bug');
        },
      });

      await expect(
        chat({ user: { id: user.id, role: user.role }, message: 'hello' }),
      ).rejects.toThrow(TypeError);
    });

    it('stops at the step limit instead of looping forever', async () => {
      const user = await createUser();
      await createProduct({ name: 'Coffee', sku: 'BV-C-1', stock: 10 });

      let counter = 0;
      jest.spyOn(providerModule, 'getProvider').mockReturnValue({
        name: 'mock',
        createTurn: async () => {
          counter += 1;
          return {
            text: 'searching again',
            content: [
              { type: 'text', text: 'searching again' },
              {
                type: 'tool_use',
                id: `loop_${counter}`,
                name: 'search_products',
                input: { query: 'coffee' },
              },
            ],
            toolCalls: [
              { id: `loop_${counter}`, name: 'search_products', input: { query: 'coffee' } },
            ],
            stopReason: 'tool_use',
          };
        },
      });

      const reply = await chat({ user: { id: user.id, role: user.role }, message: 'coffee?' });

      expect(reply.status).toBe('max_steps_reached');
      expect(reply.steps).toHaveLength(8); // AGENT_MAX_STEPS default
    });

    it('feeds a bad tool call back as an error the model can recover from', async () => {
      const user = await createUser();

      let call = 0;
      jest.spyOn(providerModule, 'getProvider').mockReturnValue({
        name: 'mock',
        createTurn: async () => {
          call += 1;
          if (call === 1) {
            return {
              text: '',
              content: [
                { type: 'tool_use', id: 'bad_1', name: 'check_stock', input: { skus: 'oops' } },
              ],
              toolCalls: [{ id: 'bad_1', name: 'check_stock', input: { skus: 'oops' } }],
              stopReason: 'tool_use',
            };
          }
          return {
            text: 'Sorry, let me try that differently.',
            content: [{ type: 'text', text: 'Sorry, let me try that differently.' }],
            toolCalls: [],
            stopReason: 'end_turn',
          };
        },
      });

      const reply = await chat({ user: { id: user.id, role: user.role }, message: 'stock?' });

      expect(reply.status).toBe('complete');
      expect(reply.steps[0]?.isError).toBe(true);

      const toolRow = await prisma.agentMessage.findFirst({
        where: { conversationId: reply.conversationId, role: 'TOOL' },
      });
      expect(toolRow?.isError).toBe(true);
    });
  });

  describe('transcript reconstruction', () => {
    it('groups consecutive tool results into a single user message', () => {
      const base = {
        id: 'x',
        conversationId: 'c',
        content: '',
        toolCalls: null,
        toolName: null,
        toolResult: null,
        isError: false,
        createdAt: new Date(),
      };

      const messages = toProviderMessages([
        { ...base, role: 'USER', content: 'hi' },
        {
          ...base,
          role: 'ASSISTANT',
          toolCalls: [
            { type: 'tool_use', id: 't1', name: 'search_products', input: {} },
            { type: 'tool_use', id: 't2', name: 'check_stock', input: {} },
          ] as never,
        },
        { ...base, role: 'TOOL', toolResult: { toolUseId: 't1', output: { ok: 1 } } as never },
        { ...base, role: 'TOOL', toolResult: { toolUseId: 't2', output: { ok: 2 } } as never },
        { ...base, role: 'ASSISTANT', content: 'done' },
      ] as never);

      expect(messages).toHaveLength(4);
      expect(messages[2]?.role).toBe('user');
      expect(Array.isArray(messages[2]?.content)).toBe(true);
      // Both results travel together — splitting them teaches the model to
      // stop issuing parallel calls.
      expect(messages[2]?.content).toHaveLength(2);
    });

    it('marks failed tool results with is_error', () => {
      const base = {
        id: 'x',
        conversationId: 'c',
        content: '',
        toolCalls: null,
        toolName: null,
        toolResult: null,
        isError: false,
        createdAt: new Date(),
      };

      const messages = toProviderMessages([
        { ...base, role: 'USER', content: 'hi' },
        {
          ...base,
          role: 'TOOL',
          isError: true,
          toolResult: { toolUseId: 't1', output: { error: 'nope' } } as never,
        },
      ] as never);

      const block = (messages[1]?.content as { is_error?: boolean }[])[0];
      expect(block?.is_error).toBe(true);
    });
  });
});
