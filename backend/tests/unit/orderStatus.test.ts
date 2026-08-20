import { OrderStatus } from '@prisma/client';
import {
  ORDER_STATUS_TRANSITIONS,
  assertTransition,
  canTransition,
  isCancellable,
  isTerminal,
  nextStatuses,
  shouldRestock,
} from '../../src/modules/orders/orderStatus';
import { InvalidStatusTransitionError } from '../../src/lib/errors';

const ALL_STATUSES = Object.values(OrderStatus);

describe('order status machine', () => {
  it('defines a transition list for every status in the schema', () => {
    for (const status of ALL_STATUSES) {
      expect(ORDER_STATUS_TRANSITIONS[status]).toBeDefined();
    }
  });

  describe('the happy path', () => {
    const happyPath: [OrderStatus, OrderStatus][] = [
      ['PENDING', 'CONFIRMED'],
      ['CONFIRMED', 'PACKED'],
      ['PACKED', 'SHIPPED'],
      ['SHIPPED', 'DELIVERED'],
    ];

    it.each(happyPath)('allows %s -> %s', (from, to) => {
      expect(canTransition(from, to)).toBe(true);
    });
  });

  describe('illegal moves', () => {
    const illegal: [OrderStatus, OrderStatus][] = [
      ['PENDING', 'SHIPPED'],
      ['PENDING', 'DELIVERED'],
      ['CONFIRMED', 'DELIVERED'],
      ['DELIVERED', 'CANCELLED'],
      ['CANCELLED', 'CONFIRMED'],
      ['SHIPPED', 'PACKED'],
    ];

    it.each(illegal)('rejects %s -> %s', (from, to) => {
      expect(canTransition(from, to)).toBe(false);
      expect(() => assertTransition(from, to)).toThrow(InvalidStatusTransitionError);
    });

    it('never allows a status to transition to itself', () => {
      for (const status of ALL_STATUSES) {
        expect(canTransition(status, status)).toBe(false);
      }
    });
  });

  describe('cancellation', () => {
    it('can be cancelled before it ships', () => {
      expect(isCancellable('PENDING')).toBe(true);
      expect(isCancellable('CONFIRMED')).toBe(true);
      expect(isCancellable('PACKED')).toBe(true);
    });

    it('cannot be cancelled once shipped — that becomes a return', () => {
      expect(isCancellable('SHIPPED')).toBe(false);
      expect(isCancellable('DELIVERED')).toBe(false);
      expect(isCancellable('CANCELLED')).toBe(false);
    });

    it('restocks only when cancelling from a live status', () => {
      expect(shouldRestock('PENDING', 'CANCELLED')).toBe(true);
      expect(shouldRestock('PACKED', 'CANCELLED')).toBe(true);
      // Already terminal: the stock was returned the first time.
      expect(shouldRestock('CANCELLED', 'CANCELLED')).toBe(false);
      expect(shouldRestock('PENDING', 'CONFIRMED')).toBe(false);
    });
  });

  describe('terminal states', () => {
    it('marks DELIVERED and CANCELLED as terminal', () => {
      expect(isTerminal('DELIVERED')).toBe(true);
      expect(isTerminal('CANCELLED')).toBe(true);
    });

    it('leaves terminal states with nowhere to go', () => {
      expect(nextStatuses('DELIVERED')).toHaveLength(0);
      expect(nextStatuses('CANCELLED')).toHaveLength(0);
    });

    it('keeps every non-terminal status reachable onward', () => {
      for (const status of ALL_STATUSES) {
        if (isTerminal(status)) continue;
        expect(nextStatuses(status).length).toBeGreaterThan(0);
      }
    });
  });

  it('exposes a frozen transition table', () => {
    expect(Object.isFrozen(ORDER_STATUS_TRANSITIONS)).toBe(true);
  });
});
