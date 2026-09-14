import React from "react";
import { Button } from "../ui/button";
import { createTranslator, isAppLanguage } from "../../lib/i18n";

function getFallbackT() {
  try {
    const lang = localStorage.getItem("gvmt-language") ?? "zh-CN";
    return createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  } catch {
    return createTranslator("zh-CN");
  }
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** 传入后由调用方渲染局部错误 UI（不传则沿用整屏兜底） */
  fallback?: (error: Error, reset: () => void) => React.ReactNode;
  /** 任一值变化时自动清除错误状态，重新挂载子树 */
  resetKeys?: readonly unknown[];
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

function keysChanged(prev: readonly unknown[] = [], next: readonly unknown[] = []) {
  return prev.length !== next.length || prev.some((key, index) => !Object.is(key, next[index]));
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && keysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.reset();
    }
  }

  reset = () => {
    this.setState({ hasError: false, error: null });
  };

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback(this.state.error ?? new Error("Unknown error"), this.reset);
      }

      const t = getFallbackT();
      return (
        <main className="error-boundary">
          <section className="error-boundary-content">
            <h1>{t("error.title")}</h1>
            <p>{t("error.description")}</p>
            {this.state.error && (
              <pre className="error-boundary-detail">{this.state.error.message}</pre>
            )}
            <Button variant="default" onClick={this.handleReload}>
              {t("error.reload")}
            </Button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
