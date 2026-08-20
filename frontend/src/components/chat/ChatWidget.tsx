import { useEffect, useRef, useState } from 'react';
import { agentApi } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import type { AgentReply, AgentStep, PendingAction } from '../../api/types';
import { Button } from '../ui/Button';
import { ToolTrace } from './ToolTrace';
import { ConfirmationCard } from './ConfirmationCard';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  steps?: AgentStep[];
  degraded?: boolean;
}

const SUGGESTIONS = [
  'Do you have any shampoo?',
  'Order 2 bottles of shampoo and check my last order status',
  'What should I buy?',
];

let messageCounter = 0;
const nextId = () => `msg_${(messageCounter += 1)}`;

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [provider, setProvider] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Surface which brain is answering — the offline mock or the real model.
  useEffect(() => {
    if (!open || provider) return;

    agentApi
      .capabilities()
      .then((caps) => setProvider(caps.provider))
      .catch(() => setProvider(null));
  }, [open, provider]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, busy]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function applyReply(reply: AgentReply) {
    setConversationId(reply.conversationId);
    setPending(reply.status === 'confirmation_required' ? (reply.pendingAction ?? null) : null);

    setMessages((current) => [
      ...current,
      {
        id: nextId(),
        role: 'assistant',
        text: reply.message,
        steps: reply.steps,
        degraded: reply.degraded,
      },
    ]);
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    setMessages((current) => [...current, { id: nextId(), role: 'user', text: trimmed }]);
    setInput('');
    setBusy(true);
    setError(null);

    try {
      applyReply(await agentApi.chat({ conversationId, message: trimmed }));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'The assistant is unavailable right now. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Answers the confirmation gate. Nothing has been executed until this runs. */
  async function resolvePending(approved: boolean) {
    if (!pending || !conversationId || busy) return;

    setBusy(true);
    setError(null);
    setPending(null);

    setMessages((current) => [
      ...current,
      {
        id: nextId(),
        role: 'user',
        text: approved ? `Yes — ${pending.summary.toLowerCase()}` : 'No, cancel that',
      },
    ]);

    try {
      applyReply(
        await agentApi.chat({
          conversationId,
          confirm: { toolUseId: pending.toolUseId, approved },
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete that action.');
    } finally {
      setBusy(false);
    }
  }

  function startOver() {
    setMessages([]);
    setConversationId(undefined);
    setPending(null);
    setError(null);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open the SmartCart assistant"
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-brand-600 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-brand-600/30 transition hover:bg-brand-700"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          className="size-5"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        Ask the assistant
      </button>
    );
  }

  return (
    <section
      aria-label="SmartCart assistant"
      className="fixed bottom-5 right-5 z-40 flex h-[min(34rem,calc(100vh-3rem))] w-[min(26rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
    >
      <header className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <span className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            className="size-4"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">SmartCart assistant</p>
          {provider && (
            <p className="text-[11px] text-slate-500">
              {provider === 'mock'
                ? 'Offline demo mode — scripted, no API key needed'
                : 'Powered by Claude'}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={startOver}
          className="rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-200"
        >
          New chat
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close assistant"
          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-200 hover:text-slate-600"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="size-5">
            <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
          </svg>
        </button>
      </header>

      <div ref={scrollRef} className="scrollbar-slim flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              I can search the catalog, place an order, check or cancel an order, and suggest
              products. Try one of these:
            </p>
            <div className="flex flex-col gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void send(suggestion)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 transition hover:border-brand-300 hover:bg-brand-50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) =>
          message.role === 'user' ? (
            <div key={message.id} className="flex justify-end">
              <p className="max-w-[85%] animate-fade-in-up whitespace-pre-wrap rounded-2xl rounded-br-sm bg-brand-600 px-3.5 py-2 text-sm text-white">
                {message.text}
              </p>
            </div>
          ) : (
            <div key={message.id} className="animate-fade-in-up space-y-2">
              {message.steps && message.steps.length > 0 && <ToolTrace steps={message.steps} />}
              <p className="max-w-[92%] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2 text-sm text-slate-800">
                {message.text}
              </p>
              {message.degraded && (
                <p className="text-[11px] text-amber-700">
                  The model was unreachable — this is a fallback reply.
                </p>
              )}
            </div>
          ),
        )}

        {pending && (
          <ConfirmationCard
            action={pending}
            busy={busy}
            onApprove={() => void resolvePending(true)}
            onDecline={() => void resolvePending(false)}
          />
        )}

        {busy && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="size-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
            Thinking…
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}
      </div>

      <form
        className="flex items-center gap-2 border-t border-slate-200 px-3 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send(input);
        }}
      >
        <label htmlFor="agent-input" className="sr-only">
          Message the assistant
        </label>
        <input
          id="agent-input"
          ref={inputRef}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={pending ? 'Answer the question above first…' : 'Ask me anything…'}
          disabled={busy || Boolean(pending)}
          maxLength={2000}
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50"
        />
        <Button type="submit" size="sm" disabled={busy || Boolean(pending) || !input.trim()}>
          Send
        </Button>
      </form>
    </section>
  );
}
