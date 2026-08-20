import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LoadingBlock } from './ui/Feedback';

interface ProtectedRouteProps {
  /** Restrict to administrators. */
  adminOnly?: boolean;
}

/**
 * Client-side gating only — it hides UI the user cannot use. Every one of
 * these routes is independently enforced by the API, which is what actually
 * protects the data.
 */
export function ProtectedRoute({ adminOnly = false }: ProtectedRouteProps) {
  const { user, initializing, isAdmin } = useAuth();
  const location = useLocation();

  // Wait for the stored token to be validated before deciding.
  if (initializing) return <LoadingBlock label="Checking your session…" />;

  if (!user) {
    // Remember where they were headed so login can send them back.
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (adminOnly && !isAdmin) return <Navigate to="/" replace />;

  return <Outlet />;
}
