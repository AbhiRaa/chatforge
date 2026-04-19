import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/use-auth.js';
import { AuthLayout } from '../components/AuthLayout.js';
import { Alert } from '../components/ui/index.js';

export function LoginPage() {
  const { login, register, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) {
    navigate('/', { replace: true });
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isRegister) {
        await register(email, password, name, tenantSlug);
      } else {
        await login(email, password, tenantSlug);
      }
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title={isRegister ? 'Create your account' : 'Welcome back — sign in to ChatForge'}
      subtitle={
        isRegister
          ? 'Set up your admin account for an existing tenant.'
          : 'Manage your chatbot, knowledge base, and integrations.'
      }
      footer={
        <>
          {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button
            type="button"
            onClick={() => {
              setIsRegister(!isRegister);
              setError('');
            }}
            className="text-fg hover:underline font-medium"
          >
            {isRegister ? 'Sign in' : 'Create account'}
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-4">
          <Alert variant="error">{error}</Alert>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="text-[12.5px] text-fg-muted">Workspace</label>
          <input
            className="input mt-1"
            type="text"
            value={tenantSlug}
            onChange={(e) => setTenantSlug(e.target.value)}
            placeholder="e.g. surgical-shoppe"
            autoComplete="organization"
            required
          />
        </div>

        {isRegister && (
          <div>
            <label className="text-[12.5px] text-fg-muted">Name</label>
            <input
              className="input mt-1"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              required
            />
          </div>
        )}

        <div>
          <label className="text-[12.5px] text-fg-muted">Email</label>
          <input
            className="input mt-1"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>

        <div>
          <label className="text-[12.5px] text-fg-muted flex items-center justify-between">
            Password
            {!isRegister && (
              <Link
                to="/forgot-password"
                className="text-fg hover:underline text-[11.5px]"
              >
                Forgot?
              </Link>
            )}
          </label>
          <input
            className="input mt-1"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Min. 8 characters"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            required
            minLength={8}
          />
        </div>

        <button
          type="submit"
          className="btn btn-primary w-full justify-center h-10"
          disabled={loading}
        >
          {loading ? 'Signing in…' : isRegister ? 'Create account' : 'Sign in →'}
        </button>

        <div className="flex items-center gap-2 my-3">
          <div className="flex-1 h-px bg-line" />
          <span className="text-[11px] mono text-fg-subtle">or</span>
          <div className="flex-1 h-px bg-line" />
        </div>

        <button
          type="button"
          className="btn btn-ghost w-full justify-center h-10"
          disabled
          title="SSO coming soon"
        >
          Continue with SSO
        </button>
      </form>
    </AuthLayout>
  );
}
