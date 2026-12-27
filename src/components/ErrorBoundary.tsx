import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = 'Something went wrong while loading this view.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string };
      if (parsed?.error) {
        readable = `Unable to access ${parsed.path || 'data'}: ${parsed.error}`;
      }
    } catch {
      if (error.message) readable = error.message;
    }
    return { hasError: true, message: readable };
  }

  override componentDidCatch(error: Error): void {
    console.error('Application Error:', error);
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[var(--ao-canvas)] text-[var(--ao-ink)] flex items-center justify-center px-6">
          <div className="max-w-md w-full bg-[var(--ao-surface)] border border-[var(--ao-line)] rounded-md p-8 text-center shadow-sm">
            <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-[var(--ao-ink)]">
              Connection Interrupted
            </h1>
            <p className="mt-3 text-sm text-[var(--ao-ink-muted)] leading-relaxed">
              {this.state.message}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2.5 text-xs font-semibold text-[var(--ao-ink)] bg-[var(--ao-surface-elevated)] border border-[var(--ao-line)] rounded-sm hover:opacity-90 transition-opacity cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-[#0F7A4A] rounded-sm hover:bg-[#0B613A] transition-colors cursor-pointer"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
