import { evaluateToolCall } from '../../src/agent/guardrails';
import { AGENT_TOOLS, toAnthropicTools } from '../../src/agent/tools';

describe('agent guardrails', () => {
  describe('tool allowlisting', () => {
    it('rejects a tool that is not in the registry', () => {
      const decision = evaluateToolCall('drop_database', {});
      expect(decision.action).toBe('reject');
      if (decision.action === 'reject') {
        expect(decision.reason).toMatch(/unknown tool/i);
      }
    });

    it('rejects a near-miss on a real tool name', () => {
      expect(evaluateToolCall('search_product', { query: 'x' }).action).toBe('reject');
    });
  });

  describe('argument validation', () => {
    it('rejects arguments that do not match the schema', () => {
      const decision = evaluateToolCall('check_stock', { skus: 'not-an-array' });
      expect(decision.action).toBe('reject');
    });

    it('rejects a quantity outside the allowed range', () => {
      const decision = evaluateToolCall('place_order', {
        items: [{ sku: 'PC-SHMP-001', quantity: 9999 }],
      });
      expect(decision.action).toBe('reject');
      if (decision.action === 'reject') {
        expect(decision.reason).toMatch(/quantity/i);
      }
    });

    it('reports the offending field so the model can correct itself', () => {
      const decision = evaluateToolCall('cancel_order', {});
      expect(decision.action).toBe('reject');
      if (decision.action === 'reject') {
        expect(decision.reason).toContain('orderRef');
      }
    });

    it('applies schema defaults to valid input', () => {
      const decision = evaluateToolCall('search_products', { query: 'shampoo' });
      expect(decision.action).toBe('execute');
      if (decision.action === 'execute') {
        expect(decision.input).toMatchObject({ query: 'shampoo', limit: 5, inStockOnly: true });
      }
    });
  });

  describe('the confirmation gate', () => {
    it('holds place_order for confirmation instead of running it', () => {
      const decision = evaluateToolCall('place_order', {
        items: [{ sku: 'PC-SHMP-001', quantity: 2 }],
      });

      expect(decision.action).toBe('confirm');
      if (decision.action === 'confirm') {
        expect(decision.summary).toContain('2 × PC-SHMP-001');
      }
    });

    it('holds cancel_order for confirmation', () => {
      const decision = evaluateToolCall('cancel_order', { orderRef: 'SC-260820-ABC123' });
      expect(decision.action).toBe('confirm');
    });

    it('executes once the customer has approved', () => {
      const decision = evaluateToolCall(
        'place_order',
        { items: [{ sku: 'PC-SHMP-001', quantity: 2 }] },
        { confirmed: true },
      );
      expect(decision.action).toBe('execute');
    });

    it('still validates arguments even when confirmed', () => {
      const decision = evaluateToolCall('place_order', { items: [] }, { confirmed: true });
      expect(decision.action).toBe('reject');
    });

    it('never gates read-only tools', () => {
      for (const tool of AGENT_TOOLS.filter((t) => !t.requiresConfirmation)) {
        expect(tool.requiresConfirmation).toBe(false);
      }
      expect(evaluateToolCall('search_products', {}).action).toBe('execute');
    });

    it('gates exactly the two state-changing tools', () => {
      const gated = AGENT_TOOLS.filter((tool) => tool.requiresConfirmation).map((t) => t.name);
      expect(gated.sort()).toEqual(['cancel_order', 'place_order']);
    });
  });

  describe('the schema sent to the model', () => {
    it('describes every registered tool', () => {
      expect(toAnthropicTools()).toHaveLength(AGENT_TOOLS.length);
    });

    it('emits object schemas without a $schema key', () => {
      for (const tool of toAnthropicTools()) {
        expect(tool.input_schema.type).toBe('object');
        expect(tool.input_schema).not.toHaveProperty('$schema');
        expect(tool.description && tool.description.length).toBeGreaterThan(20);
      }
    });

    it('keeps tool order stable so the cached prefix does not shift', () => {
      expect(toAnthropicTools().map((t) => t.name)).toEqual(toAnthropicTools().map((t) => t.name));
    });
  });
});
