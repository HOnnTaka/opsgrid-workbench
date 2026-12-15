import React, { useState, useCallback } from "react";
import {
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Home,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Bug,
} from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from 'react-router-dom';

export interface DashboardErrorFallbackProps {
  error?: Error | unknown;
  resetErrorBoundary?: () => void;
  title?: string;
  subtitle?: string;
  isRoot?: boolean;
}

export const DashboardErrorFallback: React.FC<DashboardErrorFallbackProps> = ({
  error,
  resetErrorBoundary,
  title = "页面渲染遇到异常",
  subtitle = "看板系统在执行界面渲染或数据运算时遇到未捕获错误。你可以点击下方按钮重试或刷新页面。",
  isRoot = false,
}) => {
  const navigate = useNavigate();
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  const errorMessage =
    error instanceof Error
      ? error.message || String(error)
      : typeof error === "string"
        ? error
        : "未知运行时异常";

  const errorStack = error instanceof Error ? error.stack : undefined;

  const handleCopy = useCallback(() => {
    const fullLog = `[Dashboard Error] ${new Date().toISOString()}\nMessage: ${errorMessage}\nStack: ${errorStack || "No stack trace available"}`;
    navigator.clipboard
      .writeText(fullLog)
      .then(() => {
        setCopied(true);
        toast.success("错误日志已复制到剪贴板");
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        toast.error("复制失败，请手动选取复制");
      });
  }, [errorMessage, errorStack]);

  const handleReload = useCallback(() => {
    window.location.reload();
  }, []);

  const handleGoHome = useCallback(() => {
    navigate("/");
  }, []);

  return (
    <div
      className={`${
        isRoot
          ? "glass-modal-backdrop fixed inset-0 z-[1200] min-h-screen w-full bg-background/80 backdrop-blur-sm"
          : "w-full h-full min-h-[460px] bg-background/60"
      } flex items-center justify-center p-4 sm:p-6 text-foreground transition-colors`}
      role="alert"
      aria-live="assertive"
    >
      <div className="glass-modal-panel relative w-full max-w-xl rounded-2xl border border-destructive/30 bg-card/95 p-6 sm:p-8 shadow-2xl backdrop-blur-xl transition-all">
        {/* 顶部警告装饰微光 */}
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-destructive/80 via-destructive to-destructive/80 rounded-t-2xl" />

        {/* 标题与图标 */}
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-destructive/15 text-destructive border border-destructive/25 flex items-center justify-center shrink-0 shadow-sm">
            <AlertTriangle size={24} className="stroke-[2.2]" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {title}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1 leading-relaxed">
              {subtitle}
            </p>
          </div>
        </div>

        {/* 错误概要 */}
        <div className="mt-5 p-3.5 rounded-xl bg-destructive/5 border border-destructive/20 flex items-start gap-2.5">
          <Bug size={16} className="text-destructive shrink-0 mt-0.5" />
          <div className="text-xs font-mono text-destructive font-medium break-all select-text leading-relaxed">
            {errorMessage}
          </div>
        </div>

        {/* 交互操作栏 */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {resetErrorBoundary && (
            <button
              type="button"
              onClick={resetErrorBoundary}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold flex items-center gap-2 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
            >
              <RotateCcw size={15} />
              <span>重试当前操作</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleReload}
            className="px-4 py-2.5 rounded-xl border border-border hover:bg-secondary/70 bg-secondary/30 text-foreground text-sm font-medium flex items-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>刷新页面</span>
          </button>

          <button
            type="button"
            onClick={handleGoHome}
            className="px-4 py-2.5 rounded-xl border border-border hover:bg-secondary/70 bg-secondary/30 text-foreground text-sm font-medium flex items-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Home size={14} />
            <span>返回库销看板</span>
          </button>
        </div>

        {/* 技术详情折叠区域 */}
        <div className="mt-6 pt-5 border-t border-border/60">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>{showDetails ? "收起技术调用栈" : "查看技术调用栈 (Stack Trace)"}</span>
              {showDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showDetails && (
              <button
                type="button"
                onClick={handleCopy}
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors cursor-pointer"
                title="复制错误信息与堆栈"
              >
                {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                <span>{copied ? "已复制" : "复制堆栈"}</span>
              </button>
            )}
          </div>

          {showDetails && (
            <div className="mt-3">
              <pre className="max-h-48 overflow-auto p-3.5 rounded-xl bg-black/40 text-[11px] font-mono text-muted-foreground border border-border/50 whitespace-pre-wrap leading-relaxed select-text">
                {errorStack || errorMessage}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DashboardErrorFallback;
