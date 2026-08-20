import type { OrderStatus } from '@prisma/client';
import { InvalidStatusTransitionError } from '../../lib/errors';

/**
 * The order lifecycle, as a single source of truth.
 *
 *   PENDING ──▶ CONFIRMED ──▶ PACKED ──▶ SHIPPED ──▶ DELIVERED
 *      │            │            │
 *      └────────────┴────────────┴──────▶ CANCELLED
 *
 * Once an order has SHIPPED it can no longer be cancelled — the goods have
 * left the warehouse, so that becomes a returns problem, not a cancellation.
 * DELIVERED and CANCELLED are terminal.
 *
 * This module is intentionally pure (no database, no Prisma client) so the
 * rules can be unit-tested in isolation.
 */
export const ORDER_STATUS_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> =
  Object.freeze({
    PENDING: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['PACKED', 'CANCELLED'],
    PACKED: ['SHIPPED', 'CANCELLED'],
    SHIPPED: ['DELIVERED'],
    DELIVERED: [],
    CANCELLED: [],
  } as const);

/** Statuses from which no further transition is possible. */
export const TERMINAL_STATUSES: readonly OrderStatus[] = ['DELIVERED', 'CANCELLED'];

export function nextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return ORDER_STATUS_TRANSITIONS[from];
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

/** Throws InvalidStatusTransitionError (HTTP 409) when the move is illegal. */
export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidStatusTransitionError(from, to);
  }
}

export function isTerminal(status: OrderStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export function isCancellable(status: OrderStatus): boolean {
  return canTransition(status, 'CANCELLED');
}

/**
 * Cancelling returns reserved units to the shelf; every other transition
 * leaves stock alone. Used by the order service to decide whether to write
 * compensating stock movements.
 */
export function shouldRestock(from: OrderStatus, to: OrderStatus): boolean {
  return to === 'CANCELLED' && !isTerminal(from);
}
