"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { motion, useAnimation, useReducedMotion } from "framer-motion";
import { Lock, Mail } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/supabaseClient";
import { AuthShell } from "../components/auth/AuthShell";
import {
  CapsHint,
  Field,
  FormNotice,
  PasswordInput,
  SubmitButton,
} from "../components/auth/AuthFields";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const friendly = (message: string) => {
  if (/invalid login credentials/i.test(message))
    return "Incorrect email or password.";
  if (/email not confirmed/i.test(message))
    return "Confirm your email first. Check your inbox for the link.";
  return message;
};

export default function Login() {
  const reduce = useReducedMotion();
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [caps, setCaps] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>(
    {},
  );
  const [formError, setFormError] = useState("");
  const [resetSentTo, setResetSentTo] = useState("");
  const controls = useAnimation();
  const bump = () => {
    if (!reduce)
      controls.start({
        x: [0, -8, 8, -5, 5, 0],
        transition: { duration: 0.4 },
      });
  };

  const fail = (message: string) => {
    setFormError(message);
    bump();
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || success) return;
    const next: { email?: string; password?: string } = {};
    if (!email.trim()) next.email = "Enter your email";
    else if (!EMAIL_RE.test(email.trim()))
      next.email = "That email does not look right";
    if (!password) next.password = "Enter your password";
    setErrors(next);
    setFormError("");
    setResetSentTo("");
    if (next.email || next.password) {
      bump();
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      setLoading(false);
      fail(friendly(error.message));
      return;
    }
    setLoading(false);
    setSuccess(true);
    toast.success("Signed in successfully!");
    setTimeout(() => {
      window.location.href = window.location.origin + "/dashboard";
    }, 600);
  };

  const handleForgot = async () => {
    setFormError("");
    setResetSentTo("");
    if (!email.trim() || !EMAIL_RE.test(email.trim())) {
      setErrors({ email: "Enter your email first, then tap Forgot password" });
      emailRef.current?.focus();
      return;
    }
    setErrors({});
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin + "/login",
    });
    setLoading(false);
    if (error) {
      fail(error.message);
      return;
    }
    setResetSentTo(email.trim());
    toast.success("Password reset email sent! Check your inbox.");
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to pick up where you left off."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link
            href="/signup"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Sign up free
          </Link>
        </>
      }
    >
      <motion.form
        onSubmit={handleLogin}
        noValidate
        animate={controls}
        className="space-y-4"
      >
        <FormNotice tone="error">{formError}</FormNotice>
        <FormNotice tone="success">
          {resetSentTo ? `We sent a reset link to ${resetSentTo}.` : ""}
        </FormNotice>

        <Field id="email" label="Email" icon={Mail} error={errors.email}>
          {(p) => (
            <Input
              {...p}
              ref={emailRef}
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              placeholder="name@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email)
                  setErrors((x) => ({ ...x, email: undefined }));
              }}
            />
          )}
        </Field>

        <Field
          id="password"
          label="Password"
          icon={Lock}
          error={errors.password}
          right={
            <button
              type="button"
              onClick={handleForgot}
              disabled={loading}
              className="text-xs font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50"
            >
              Forgot password?
            </button>
          }
          hint={<CapsHint on={caps} />}
        >
          {(p) => (
            <PasswordInput
              id="password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                if (errors.password)
                  setErrors((x) => ({ ...x, password: undefined }));
              }}
              autoComplete="current-password"
              error={p["aria-invalid"]}
              ariaDescribedBy={p["aria-describedby"]}
              onCapsChange={setCaps}
            />
          )}
        </Field>

        <SubmitButton
          loading={loading}
          success={success}
          idle="Sign in"
          busy="Signing in"
          done="Signed in"
        />
      </motion.form>
    </AuthShell>
  );
}
