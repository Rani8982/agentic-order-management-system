import { useState } from 'react';
import type { AgentStep } from '../../api/types';
import { humanizeToolName } from '../../lib/format';

/**
 * Renders the agent's plan → act → observe trace.
 *
 * Showing the actual tool calls (and their raw results on demand) is what
 * makes the agent auditable rather than a black box — you can see exactly
 * which data the answer was built from.
 */
export function ToolTrace({ steps }: { steps: AgentStep[] }) {
  const [expanded, setExpanded] = useState<number | null>(null);

  return (
    <ol className="space-y-1">
      {steps.map((step, index) => {
        const isOpen = expanded === index;

        return (
          <li key={`${step.tool}-${index}`}>
            <button
              type="button"
              onClick={() => setExpanded(isOpen ? null : index)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-left text-[11px] text-slate-600 transition hover:bg-slate-100"
            >
              <span
                aria-hidden="true"
                className={
                  step.isError
                    ? 'size-1.5 shrink-0 rounded-full bg-red-500'
                    : 'size-1.5 shrink-0 rounded-full bg-emerald-500'
                }
              />
              <span className="font-medium text-slate-700">{humanizeToolName(step.tool)}</span>
              {step.isError && <span className="text-red-600">failed</span>}
              <span className="ml-auto tabular-nums text-slate-400">{step.durationMs}ms</span>
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className={`size-3.5 shrink-0 text-slate-400 transition ${isOpen ? 'rotate-180' : ''}`}
              >
                <path d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" />
              </svg>
            </button>

            {isOpen && (
              <div className="mt-1 space-y-2 rounded-lg bg-slate-900 p-2.5">
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Input
                  </p>
                  <pre className="scrollbar-slim overflow-x-auto text-[11px] leading-relaxed text-slate-200">
                    {JSON.stringify(step.input, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Result
                  </p>
                  <pre className="scrollbar-slim max-h-40 overflow-auto text-[11px] leading-relaxed text-slate-200">
                    {JSON.stringify(step.output, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
