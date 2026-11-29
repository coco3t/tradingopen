import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  name?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary:${this.props.name || 'Section'}]`, error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const sectionName = this.props.name || 'Component';
      return (
        <div className="flex flex-col items-center justify-center w-full h-full min-h-[120px] p-4 bg-trading-surface border border-trading-border text-trading-text text-xs select-text">
          <div className="max-w-md w-full bg-trading-bg border border-trading-border rounded p-4 space-y-2.5 shadow-lg">
            <div className="font-bold text-trading-red text-sm">
              {sectionName} encountered an error
            </div>
            <div className="font-mono text-[11px] text-trading-textMuted break-words">
              {this.state.error?.message || 'Unexpected rendering error'}
            </div>
            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-3 py-1 rounded bg-trading-blue hover:bg-trading-blueHover text-white font-semibold transition"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="px-3 py-1 rounded bg-trading-surface hover:bg-trading-surfaceHover border border-trading-border text-trading-text transition"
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
