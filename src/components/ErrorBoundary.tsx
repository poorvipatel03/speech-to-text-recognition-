import React from 'react';
import { Button } from '@/src/components/ui/Button';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected interface error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 dark:bg-zinc-950">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 dark:border-zinc-800 dark:bg-zinc-900">
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-zinc-100">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-zinc-400">
              {this.state.errorMessage}
            </p>
            <div className="mt-6 flex gap-3">
              <Button
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  window.location.href = '/';
                }}
              >
                Reload workspace
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
