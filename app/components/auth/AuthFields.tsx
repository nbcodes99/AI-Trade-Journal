"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, Check, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <motion.p
          id={id}
          role="alert"
          initial={{ opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.18 }}
          className="flex items-center gap-1.5 overflow-hidden text-xs font-medium text-destructive"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

export function Field({
  id,
  label,
  icon: Icon,
  error,
  right,
  hint,
  children,
}: {
  id: string;
  label: string;
  icon: LucideIcon;
  error?: string;
  right?: ReactNode;
  hint?: ReactNode;
  children: (props: { className: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
        {right}
      </div>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        {children({
          className: `h-11 pl-10 ${error ? "border-destructive focus-visible:ring-destructive/30" : ""}`,
          "aria-invalid": !!error,
          "aria-describedby": error ? `${id}-error` : undefined,
        })}
      </div>
      <FieldError id={`${id}-error`} message={error} />
      {hint}
    </div>
  );
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  placeholder = "Enter your password",
  error,
  ariaDescribedBy,
  onCapsChange,
  trailing,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  placeholder?: string;
  error?: boolean;
  ariaDescribedBy?: string;
  onCapsChange?: (on: boolean) => void;
  trailing?: ReactNode;
}) {
  const [show, setShow] = useState(false);
  return (
    <>
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={error}
        aria-describedby={ariaDescribedBy}
        onChange={(e) => onChange(e.target.value)}
        onKeyUp={(e) => onCapsChange?.(e.getModifierState("CapsLock"))}
        onBlur={() => onCapsChange?.(false)}
        className={`h-11 pl-10 ${trailing ? "pr-20" : "pr-11"} ${error ? "border-destructive focus-visible:ring-destructive/30" : ""}`}
      />
      <div className="absolute right-1.5 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1">
        {trailing}
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={show ? "off" : "on"}
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
              transition={{ duration: 0.12 }}
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>
    </>
  );
}

export const strengthOf = (pw: string) => {
  if (!pw) return { score: 0, label: "" };
  if (pw.length < 6) return { score: 1, label: "Too short" };
  const passed = [pw.length >= 8, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
  const score = passed === 0 ? 1 : passed === 1 ? 2 : passed === 2 ? 3 : 4;
  return { score, label: ["", "Weak", "Fair", "Good", "Strong"][score] };
};

const BAR = ["", "bg-destructive", "bg-amber-500", "bg-primary/70", "bg-primary"];

export function StrengthMeter({ password }: { password: string }) {
  const { score, label } = strengthOf(password);
  if (!password) return null;
  return (
    <div className="flex items-center gap-3 pt-1" aria-live="polite">
      <div className="flex flex-1 gap-1.5" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <motion.div
              className={`h-full rounded-full ${BAR[score]}`}
              initial={false}
              animate={{ width: i <= score ? "100%" : "0%" }}
              transition={{ duration: 0.25 }}
            />
          </div>
        ))}
      </div>
      <span className="w-16 text-right text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  );
}

export function SubmitButton({
  loading,
  success,
  idle,
  busy,
  done,
}: {
  loading: boolean;
  success: boolean;
  idle: string;
  busy: string;
  done: string;
}) {
  return (
    <Button type="submit" disabled={loading || success} className="h-11 w-full cursor-pointer font-semibold">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={success ? "done" : loading ? "busy" : "idle"}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.15 }}
          className="flex items-center gap-2"
        >
          {success ? (
            <>
              <Check className="h-4 w-4" />
              {done}
            </>
          ) : loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {busy}
            </>
          ) : (
            idle
          )}
        </motion.span>
      </AnimatePresence>
    </Button>
  );
}

export function FormNotice({ tone, children }: { tone: "error" | "success"; children?: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {children && (
        <motion.div
          role={tone === "error" ? "alert" : "status"}
          initial={{ opacity: 0, height: 0, y: -6 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.2 }}
          className="overflow-hidden"
        >
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${
              tone === "error"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-primary/30 bg-primary/10 text-foreground"
            }`}
          >
            {tone === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            )}
            <span>{children}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function CapsHint({ on }: { on: boolean }) {
  return (
    <AnimatePresence initial={false}>
      {on && (
        <motion.p
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="overflow-hidden text-xs font-medium text-amber-600 dark:text-amber-400"
        >
          Caps Lock is on
        </motion.p>
      )}
    </AnimatePresence>
  );
}
