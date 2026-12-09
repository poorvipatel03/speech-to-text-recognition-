import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, ArrowRight, Mic, Globe, ShieldCheck, FileText, Sun, Moon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import { useToast } from '@/src/context/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { Input } from '@/src/components/ui/Input';
import { ApiError } from '@/src/lib/api';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
});

type LoginValues = z.infer<typeof loginSchema>;
type RegisterValues = z.infer<typeof registerSchema>;

export default function LandingAuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const { login, register: registerUser, dbUnavailable, dbMessage } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { toast } = useToast();
  const navigate = useNavigate();

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const registerForm = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '' },
  });

  const handleLoginSubmit = async (values: LoginValues) => {
    setAuthError(null);
    try {
      await login(values.email, values.password);
      toast({ title: 'Signed in', description: 'Welcome back to VoxScript.', variant: 'success' });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Unable to sign in. Please check your credentials and try again.';
      setAuthError(msg);
    }
  };

  const handleRegisterSubmit = async (values: RegisterValues) => {
    setAuthError(null);
    try {
      await registerUser(values.name, values.email, values.password);
      toast({
        title: 'Account created',
        description: 'Your VoxScript workspace is ready.',
        variant: 'success',
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Unable to create account. Please try again.';
      setAuthError(msg);
    }
  };

  const scrollToAuth = (targetMode: 'login' | 'register') => {
    setMode(targetMode);
    setAuthError(null);
    const el = document.getElementById('auth-panel');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Three-Zone Top Bar */}
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-950/90">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-100 whitespace-nowrap shrink-0"
          >
            VoxScript
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-zinc-400">
            <a
              href="#capabilities"
              className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#multilingual"
              className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Code-Switching
            </a>
            <a
              href="#architecture"
              className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#security"
              className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900 cursor-pointer"
              aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <Button size="sm" onClick={() => scrollToAuth('register')}>
              Get started
            </Button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 py-10 sm:px-8 sm:py-16">
        {dbUnavailable && (
          <div className="mb-8 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            {dbMessage ||
              'PostgreSQL database is not configured in this environment. Configure DATABASE_URL to enable sign-in and persistence.'}
          </div>
        )}

        {/* Primary Split: Product Value + Authentication */}
        <section className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-zinc-400">
              <span>Real-time speech-to-text</span>
              <span aria-hidden="true">·</span>
              <span>Hindi &amp; English code-switching</span>
              <span aria-hidden="true">·</span>
              <span>WebSocket PCM streaming</span>
            </div>

            <h1 className="font-display text-balance text-3xl font-semibold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.12] dark:text-zinc-50">
              Natural multilingual dictation built for real-time clarity.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-zinc-400">
              Speak naturally across Hindi and English within the same sentence. VoxScript streams
              microphone audio over authenticated WebSockets, displays interim text as you speak,
              and stores finalized transcripts in PostgreSQL.
            </p>

            {/* Concrete Mechanism Preview */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 text-xs text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
                <span>Sample mixed-language dictation</span>
                <span className="font-mono tabular-nums">16 kHz PCM · Stream</span>
              </div>
              <div className="mt-4 space-y-2.5 text-sm leading-relaxed">
                <p className="text-slate-900 dark:text-zinc-100">
                  “Kal morning 10 baje product review call schedule kar dete hain, and please share
                  the updated architecture deck beforehand.”
                </p>
                <p className="italic text-slate-400 dark:text-zinc-500">
                  Interim stream updates word-by-word before settling into timestamped segments…
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button size="lg" onClick={() => scrollToAuth('register')}>
                Create workspace account
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="lg" onClick={() => scrollToAuth('login')}>
                Sign in
              </Button>
            </div>
          </div>

          {/* Auth Card */}
          <div id="auth-panel" className="lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-zinc-800">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                    {mode === 'login' ? 'Sign in to VoxScript' : 'Create your account'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                    {mode === 'login'
                      ? 'Access your live transcription workspace and saved history.'
                      : 'Start recording and organizing multilingual transcripts.'}
                  </p>
                </div>
              </div>

              {/* Segmented Mode Switcher */}
              <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-950">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setAuthError(null);
                  }}
                  className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setAuthError(null);
                  }}
                  className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {authError}
                </div>
              )}

              {mode === 'login' ? (
                <form
                  onSubmit={loginForm.handleSubmit(handleLoginSubmit)}
                  className="mt-5 space-y-4"
                  noValidate
                >
                  <Input
                    label="Email address"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    error={loginForm.formState.errors.email?.message}
                    {...loginForm.register('email')}
                  />

                  <Input
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    error={loginForm.formState.errors.password?.message}
                    rightAdornment={
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    }
                    {...loginForm.register('password')}
                  />

                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    loading={loginForm.formState.isSubmitting}
                  >
                    Sign in
                  </Button>
                </form>
              ) : (
                <form
                  onSubmit={registerForm.handleSubmit(handleRegisterSubmit)}
                  className="mt-5 space-y-4"
                  noValidate
                >
                  <Input
                    label="Full name"
                    type="text"
                    autoComplete="name"
                    placeholder="Aarav Sharma"
                    error={registerForm.formState.errors.name?.message}
                    {...registerForm.register('name')}
                  />

                  <Input
                    label="Email address"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    error={registerForm.formState.errors.email?.message}
                    {...registerForm.register('email')}
                  />

                  <Input
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    error={registerForm.formState.errors.password?.message}
                    rightAdornment={
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    }
                    {...registerForm.register('password')}
                  />

                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    loading={registerForm.formState.isSubmitting}
                  >
                    Create account
                  </Button>
                </form>
              )}
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section id="capabilities" className="mt-16 border-t border-slate-200 pt-12 dark:border-zinc-800">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
              Engineered for continuous multilingual dictation
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-zinc-400">
              Every stage from microphone capture to database storage is built for low latency and
              predictable recovery.
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            <div id="multilingual" className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <Mic className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                01. Live Audio Streaming
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                Captures 16 kHz mono PCM chunks in-browser and streams immediately over authenticated
                WebSockets with pause and resume controls.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <Globe className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                02. Code-Switching
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                Automatic language detection seamlessly transcribes sentences blending Hindi and
                English alongside other supported languages.
              </p>
            </div>

            <div id="architecture" className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <FileText className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                03. Structured History
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                Saves transcripts and timestamped segments in PostgreSQL with full-text search,
                inline editing, and TXT or SRT export.
              </p>
            </div>

            <div id="security" className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                04. Server-Side Isolation
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                AI credentials stay strictly on the server. User sessions enforce HTTP-only JWT
                authentication, ownership checks, and rate limits.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-xs text-slate-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 sm:flex-row sm:items-center sm:px-8">
          <span className="font-display font-medium text-slate-700 dark:text-zinc-300">
            VoxScript
          </span>
          <span>Real-time multilingual speech-to-text workspace</span>
        </div>
      </footer>
    </div>
  );
}
