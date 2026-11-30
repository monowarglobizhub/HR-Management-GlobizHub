"use client";

import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

type ToastKind = "success" | "error" | "info";
type Toast = { id: number; title: string; description?: string; kind: ToastKind };

/**
 * Accepts BOTH call styles so no call site can ever crash the tree:
 *  1. toast("Saved") / toast("Failed", "error")           — legacy string API
 *  2. toast({ title, description?, variant? })             — sonner/shadcn style
 *     variant: "destructive" | "error" | "warning" → red, "info" → blue, else green
 */
type ToastInput =
  | string
  | {
      title?: string;
      description?: string;
      message?: string;
      variant?: string;
      kind?: ToastKind;
    };

type ToastContextValue = { toast: (input: ToastInput, kind?: ToastKind) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}

function normalize(input: ToastInput, fallback: ToastKind): Toast | null {
  const idSource = typeof input === "string" ? input : input.title ?? input.message ?? input.description;
  if (idSource === undefined || idSource === null) return null;
  const title = String(idSource);

  let kind: ToastKind = fallback;
  let description: string | undefined;

  if (typeof input !== "string") {
    const variant = String(input.variant ?? "").toLowerCase();
    if (["error", "destructive", "warning", "warn"].includes(variant)) kind = "error";
    else if (variant === "info") kind = "info";
    else if (input.kind) kind = input.kind;
    const descSource = input.description ?? input.message;
    if (descSource !== undefined && descSource !== null && String(descSource) !== title) {
      description = String(descSource);
    }
  }
  return { id: 0, title, description, kind };
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput, kind: ToastKind = "success") => {
      const normalized = normalize(input, kind);
      if (!normalized) return;
      const id = ++idRef.current;
      setToasts((current) => [...current.slice(-4), { ...normalized, id }]);
      window.setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );

  // Keeps existing feedback useful while screens progressively migrate from alert()
  useEffect(() => {
    const nativeAlert = window.alert;
    window.alert = (message?: string) => {
      const text = String(message ?? "");
      toast(text, /failed|error|unable|invalid|not found/i.test(text) ? "error" : "success");
    };
    return () => { window.alert = nativeAlert; };
  }, [toast]);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {/* Top-center solid floating pill (No truncation, crystal-clear readability) */}
      <div
        className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2 pointer-events-none w-full max-w-2xl px-4"
        aria-live="polite"
        aria-atomic="true"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-2xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-slate-200 dark:border-zinc-700 shadow-[0_10px_30px_rgba(0,0,0,0.15)] text-foreground animate-in fade-in-0 slide-in-from-top-3 duration-200 max-w-full"
          >
            {item.kind === "error" ? (
              <AlertCircle className="size-5 shrink-0 text-rose-500 mt-0.5" />
            ) : item.kind === "info" ? (
              <Info className="size-5 shrink-0 text-sky-500 mt-0.5" />
            ) : (
              <CheckCircle2 className="size-5 shrink-0 text-emerald-500 mt-0.5" />
            )}
            <div className="text-left leading-snug flex-1 min-w-0">
              <p className="text-[13px] font-semibold tracking-tight whitespace-normal break-words">
                {item.title}
              </p>
              {item.description && (
                <p className="text-[12px] font-medium text-muted-foreground mt-0.5 whitespace-normal break-words">
                  {item.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-md transition-colors shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
