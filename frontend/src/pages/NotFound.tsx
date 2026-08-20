import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <p className="text-6xl font-bold text-brand-600">404</p>
      <h1 className="mt-4 text-xl font-semibold text-slate-900">We couldn&apos;t find that page</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-600">
        The link may be out of date, or the page may have moved.
      </p>
      <Link
        to="/"
        className="mt-6 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700"
      >
        Back to the catalog
      </Link>
    </div>
  );
}
