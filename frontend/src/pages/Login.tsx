import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../api/client';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Alert, LoadingBlock } from '../components/ui/Feedback';

type Mode = 'signin' | 'signup';

const DEMO_ACCOUNTS = [
  { label: 'Customer', email: 'demo@smartcart.dev', password: 'Demo123!' },
  { label: 'Admin', email: 'admin@smartcart.dev', password: 'Admin123!' },
];

export function Login() {
  const { user, initializing, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const returnTo = (location.state as { from?: string } | null)?.from ?? '/';

  if (initializing) return <LoadingBlock label="Checking your session…" />;
  if (user) return <Navigate to={returnTo} replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    try {
      if (mode === 'signin') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
      navigate(returnTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        // Map the server's field-level details onto the inputs.
        const mapped: Record<string, string> = {};
        for (const issue of err.fieldErrors) {
          mapped[issue.field.replace('body.', '')] = issue.message;
        }
        setFieldErrors(mapped);
        setError(err.fieldErrors.length > 0 ? null : err.message);
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  /** One-click sign-in so a reviewer can get inside the app immediately. */
  async function signInWithDemoAccount(demoEmail: string, demoPassword: string) {
    setSubmitting(true);
    setError(null);

    try {
      await login(demoEmail, demoPassword);
      navigate(returnTo, { replace: true });
    } catch {
      setError('The demo accounts need the seed script — run `npm run db:seed`.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center py-8">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {mode === 'signin' ? 'Welcome back' : 'Create your account'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {mode === 'signin'
            ? 'Sign in to shop, track orders and use the assistant.'
            : 'New accounts start as customers.'}
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {mode === 'signup' && (
            <Input
              label="Name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={fieldErrors.name}
              autoComplete="name"
              required
            />
          )}

          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={fieldErrors.email}
            autoComplete="email"
            required
          />

          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={fieldErrors.password}
            hint={mode === 'signup' ? 'At least 8 characters.' : undefined}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            required
          />

          {error && <Alert tone="error">{error}</Alert>}

          <Button type="submit" className="w-full" loading={submitting}>
            {mode === 'signin' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-slate-600">
          {mode === 'signin' ? "Don't have an account? " : 'Already registered? '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setError(null);
              setFieldErrors({});
            }}
            className="font-medium text-brand-600 underline underline-offset-2"
          >
            {mode === 'signin' ? 'Create one' : 'Sign in'}
          </button>
        </p>
      </div>

      <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Demo accounts
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Seeded by <code className="rounded bg-slate-100 px-1">npm run db:seed</code>.
        </p>

        <div className="mt-3 flex gap-2">
          {DEMO_ACCOUNTS.map((account) => (
            <Button
              key={account.email}
              variant="secondary"
              size="sm"
              disabled={submitting}
              onClick={() => void signInWithDemoAccount(account.email, account.password)}
              className="flex-1"
            >
              {account.label}
            </Button>
          ))}
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-slate-500">
        <Link to="/" className="underline underline-offset-2">
          Browse the catalog without signing in
        </Link>
      </p>
    </div>
  );
}
