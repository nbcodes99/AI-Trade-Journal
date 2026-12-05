"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AnimatePresence,
  motion,
  useAnimation,
  useReducedMotion,
} from "framer-motion";
import { Check, Lock, Mail, User } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/supabaseClient";
import { AuthShell } from "../components/auth/AuthShell";
import {
  CapsHint,
  Field,
  FormNotice,
  PasswordInput,
  StrengthMeter,
  SubmitButton,
} from "../components/auth/AuthFields";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Errors = {
  fullName?: string;
  email?: string;
  password?: string;
  confirm?: string;
};

export default function Signup() {
  const reduce = useReducedMotion();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [caps, setCaps] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [exists, setExists] = useState(false);
  const controls = useAnimation();
  const bump = () => {
    if (!reduce)
      controls.start({
        x: [0, -8, 8, -5, 5, 0],
        transition: { duration: 0.4 },
      });
  };

  const clear = (k: keyof Errors) =>
    errors[k] && setErrors((x) => ({ ...x, [k]: undefined }));
  const matches = confirmPassword.length > 0 && confirmPassword === password;

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || success) return;
    const next: Errors = {};
    if (!fullName.trim()) next.fullName = "Enter your name";
    if (!email.trim()) next.email = "Enter your email";
    else if (!EMAIL_RE.test(email.trim()))
      next.email = "That email does not look right";
    if (!password) next.password = "Choose a password";
    else if (password.length < 6) next.password = "Use at least 6 characters";
    if (!confirmPassword) next.confirm = "Confirm your password";
    else if (confirmPassword !== password)
      next.confirm = "Passwords do not match";
    setErrors(next);
    setFormError("");
    setExists(false);
    if (Object.keys(next).length) {
      bump();
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: fullName.trim() },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setLoading(false);
    if (error) {
      if (/already registered|already exists/i.test(error.message)) {
        setExists(true);
        setFormError("An account with this email already exists.");
      } else {
        setFormError(error.message);
      }
      bump();
      return;
    }
    setSuccess(true);
    toast.success("Account created!");
    setTimeout(() => {
      window.location.href = window.location.origin + "/dashboard";
    }, 700);
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Start trading smarter."
      footer={
        <>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <motion.form
        onSubmit={handleSignup}
        noValidate
        animate={controls}
        className="space-y-4"
      >
        <FormNotice tone="error">
          {formError && (
            <>
              {formError}
              {exists && (
                <>
                  {" "}
                  <Link
                    href="/login"
                    className="font-semibold underline underline-offset-2"
                  >
                    Sign in instead
                  </Link>
                </>
              )}
            </>
          )}
        </FormNotice>

        <Field
          id="fullName"
          label="Full name"
          icon={User}
          error={errors.fullName}
        >
          {(p) => (
            <Input
              {...p}
              id="fullName"
              type="text"
              autoComplete="name"
              autoFocus
              placeholder="John Doe"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                clear("fullName");
              }}
            />
          )}
        </Field>

        <Field id="email" label="Email" icon={Mail} error={errors.email}>
          {(p) => (
            <Input
              {...p}
              id="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clear("email");
              }}
            />
          )}
        </Field>

        <Field
          id="password"
          label="Password"
          icon={Lock}
          error={errors.password}
          hint={
            <>
              <StrengthMeter password={password} />
              <CapsHint on={caps} />
            </>
          }
        >
          {(p) => (
            <PasswordInput
              id="password"
              placeholder="Create a password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                clear("password");
              }}
              autoComplete="new-password"
              error={p["aria-invalid"]}
              ariaDescribedBy={p["aria-describedby"]}
              onCapsChange={setCaps}
            />
          )}
        </Field>

        <Field
          id="confirmPassword"
          label="Confirm password"
          icon={Lock}
          error={errors.confirm}
        >
          {(p) => (
            <PasswordInput
              id="confirmPassword"
              placeholder="Repeat your password"
              value={confirmPassword}
              onChange={(v) => {
                setConfirmPassword(v);
                clear("confirm");
              }}
              autoComplete="new-password"
              error={p["aria-invalid"]}
              ariaDescribedBy={p["aria-describedby"]}
              onCapsChange={setCaps}
              trailing={
                <AnimatePresence initial={false}>
                  {matches && (
                    <motion.span
                      key="match"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      aria-label="Passwords match"
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-primary"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </motion.span>
                  )}
                </AnimatePresence>
              }
            />
          )}
        </Field>

        <SubmitButton
          loading={loading}
          success={success}
          idle="Create account"
          busy="Creating account"
          done="Account created"
        />
      </motion.form>
    </AuthShell>
  );
}
