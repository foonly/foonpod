import React, { useEffect, useState } from 'react';
import { Headphones, Loader2 } from 'lucide-react';
import { FoonpodClient } from '../api/client';
import type { AuthSession } from '../types';

function parseInviteFromHash(): string {
  const clean = window.location.hash.replace(/^#\/?/, '').trim();
  if (clean.startsWith('invite/')) {
    return decodeURIComponent(clean.slice('invite/'.length)).trim();
  }
  return '';
}

export function AuthView({ onAuthenticated }: { onAuthenticated: (session: AuthSession) => void }) {
  const initialInvite = parseInviteFromHash();
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [deviceName, setDeviceName] = useState('Web Browser');
  const [inviteCode, setInviteCode] = useState(initialInvite);
  const [mode, setMode] = useState<'login' | 'register'>(initialInvite ? 'register' : 'login');
  const [allowRegister, setAllowRegister] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const client = new FoonpodClient(serverUrl);
    client
      .authStatus()
      .then((status) => {
        setNeedsSetup(status.needs_setup);
        setAllowRegister(status.allow_registration);
        if (status.needs_setup) setMode('register');
      })
      .catch(() => {
        // Server URL may not be reachable yet
      });
  }, [serverUrl]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = new FoonpodClient(serverUrl);
      const res =
        mode === 'register'
          ? await client.register(username, password, deviceName, inviteCode.trim())
          : await client.login(username, password, deviceName);
      onAuthenticated({
        token: res.token,
        deviceId: res.device_id,
        user: res.user,
        serverUrl: serverUrl.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-xl dark:border-zinc-800 dark:bg-zinc-900/80 dark:shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Headphones className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-white">
              Foonpod
            </h1>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {needsSetup ? 'Create your admin account to get started' : 'Sign in to sync your podcasts'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Server URL (leave empty for current host)
            </label>
            <input
              type="text"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://podcasts.example.com"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Username
            </label>
            <input
              type="text"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Device Name
            </label>
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {mode === 'register' && !needsSetup && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Invite Code {allowRegister ? '(optional)' : ''}
              </label>
              <input
                type="text"
                required={!allowRegister}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="XXXX-XXXX-XXXX"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm uppercase text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-600"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'register' ? 'Create Account & Sign In' : 'Sign In'}
          </button>
        </form>

        {!needsSetup && (
          <div className="mt-4 text-center text-xs text-zinc-600 dark:text-zinc-400">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => setMode('register')}
                className="text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {allowRegister ? 'Need an account? Register' : 'Have an invite code? Create account'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMode('login')}
                className="text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Already have an account? Sign in
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
