import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Red de seguridad en la raíz: si un fallo de render escapa de cualquier vista, muestra un aviso
 * recuperable en lugar de dejar la ventana en blanco.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Error de render en Pulse:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas p-6 text-center text-sm text-ink"
      >
        <div className="max-w-md space-y-2 rounded-lg border border-line bg-panel p-5">
          <h1 className="text-base font-semibold text-ink">Algo ha fallado en la interfaz</h1>
          <p className="text-xs text-muted">
            Puedes volver a intentarlo sin cerrar la aplicación o recargar la ventana si el error se
            repite.
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="min-h-8 cursor-pointer rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-canvas hover:brightness-110"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-8 cursor-pointer rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-soft hover:border-line-strong hover:text-ink"
            >
              Recargar
            </button>
          </div>
        </div>
      </div>
    );
  }
}
