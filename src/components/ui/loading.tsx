"use client";

import { cn } from "@/lib/utils";

type LoadingVariant = "page" | "block" | "inline" | "spinner";

type LoadingProps = {
  /** Optional label next to / under the mark */
  label?: string;
  /**
   * page — centered on the full screen
   * block — centered in the parent area (list / panel)
   * inline — compact row (header selectors)
   * spinner — icon-only (buttons)
   */
  variant?: LoadingVariant;
  className?: string;
  /** Size override for the mark (e.g. "size-3.5") */
  sizeClassName?: string;
};

const SIZE: Record<LoadingVariant, string> = {
  page: "size-9",
  block: "size-7",
  inline: "size-4",
  spinner: "size-3.5",
};

/** Unique NPD mark — dual arc + center pulse (used everywhere). */
export function LoadingMark({ className }: { className?: string }) {
  return (
    <span
      className={cn("npd-loader relative inline-flex shrink-0 text-primary", className)}
      aria-hidden
    >
      <svg viewBox="0 0 32 32" fill="none" className="size-full">
        <circle
          cx="16"
          cy="16"
          r="12"
          className="stroke-muted-foreground/20"
          strokeWidth="2.5"
        />
        <circle
          cx="16"
          cy="16"
          r="12"
          className="npd-loader-arc stroke-current"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="22 54"
        />
        <circle
          cx="16"
          cy="16"
          r="7"
          className="npd-loader-arc-reverse stroke-current opacity-45"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="12 32"
        />
        <circle cx="16" cy="16" r="2.6" className="npd-loader-pulse fill-current" />
      </svg>
    </span>
  );
}

/**
 * Single loading UI for the whole app.
 * page/block always center their content.
 */
export function Loading({
  label,
  variant = "block",
  className,
  sizeClassName,
}: LoadingProps) {
  const mark = <LoadingMark className={cn(SIZE[variant], sizeClassName)} />;

  const content = (
    <>
      <div
        className={cn(
          "flex items-center justify-center rounded-2xl border border-border/60 bg-card shadow-sm",
          variant === "page" && "size-16",
          variant === "block" && "size-14",
          variant === "inline" && "size-auto border-0 bg-transparent p-0 shadow-none"
        )}
      >
        {mark}
      </div>
      {label ? (
        <span
          className={cn(
            "font-khmer text-center tracking-tight",
            variant === "page" && "text-sm font-medium text-foreground",
            variant === "block" && "text-[13px]",
            variant === "inline" && "text-[12px]"
          )}
        >
          {label}
        </span>
      ) : null}
    </>
  );

  if (variant === "spinner") {
    return (
      <span
        className={cn("inline-flex items-center gap-1.5", className)}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        {mark}
        {label ? (
          <span className="font-khmer text-[13px] leading-none">{label}</span>
        ) : null}
      </span>
    );
  }

  // Full screen — always dead-center of the viewport
  if (variant === "page") {
    return (
      <div
        className={cn(
          "fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background/75 backdrop-blur-[2px] text-muted-foreground",
          className
        )}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        {content}
      </div>
    );
  }

  // Block — fill parent and center (list / panel)
  if (variant === "block") {
    return (
      <div
        className={cn(
          "flex h-full min-h-0 w-full flex-1 flex-col items-center justify-center gap-3 text-muted-foreground",
          className
        )}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        {content}
      </div>
    );
  }

  // Inline — centered within its slot
  return (
    <div
      className={cn(
        "flex w-full flex-row items-center justify-center gap-2 px-1 py-1.5 text-muted-foreground",
        className
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {content}
    </div>
  );
}

export default Loading;
