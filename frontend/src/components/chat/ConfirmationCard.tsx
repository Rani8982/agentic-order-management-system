import type { PendingAction } from '../../api/types';
import { Button } from '../ui/Button';

interface ConfirmationCardProps {
  action: PendingAction;
  busy: boolean;
  onApprove: () => void;
  onDecline: () => void;
}

/**
 * The human-in-the-loop gate.
 *
 * The model has *asked* to run a state-changing tool; nothing has happened
 * yet. The server is holding the tool call unexecuted until this returns an
 * answer, so declining genuinely means no order is placed.
 */
export function ConfirmationCard({ action, busy, onApprove, onDecline }: ConfirmationCardProps) {
  const lines = extractLines(action);

  return (
    <div className="animate-fade-in-up rounded-xl border border-amber-300 bg-amber-50 p-3.5">
      <div className="flex items-center gap-2">
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          className="size-4 shrink-0 text-amber-600"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
            clipRule="evenodd"
          />
        </svg>
        <p className="text-sm font-semibold text-amber-900">Confirm before I continue</p>
      </div>

      <p className="mt-1.5 text-sm text-amber-900">{action.summary}</p>

      {lines.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-amber-800">
          {lines.map((line) => (
            <li key={line}>• {line}</li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex gap-2">
        <Button size="sm" loading={busy} onClick={onApprove}>
          Yes, go ahead
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={onDecline}>
          No, cancel
        </Button>
      </div>

      <p className="mt-2 text-[11px] text-amber-700">
        Nothing has been {action.tool === 'cancel_order' ? 'cancelled' : 'ordered'} yet.
      </p>
    </div>
  );
}

/** Pulls a readable line list out of the pending tool's arguments. */
function extractLines(action: PendingAction): string[] {
  const input = action.input as {
    items?: { sku?: string; quantity?: number }[];
    orderRef?: string;
  };

  if (Array.isArray(input?.items)) {
    return input.items.map((item) => `${item.quantity ?? 1} × ${item.sku ?? 'unknown item'}`);
  }

  if (input?.orderRef) return [`Order ${input.orderRef}`];

  return [];
}
