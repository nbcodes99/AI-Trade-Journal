import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  reset: vi.fn(),
  toastOk: vi.fn(),
  toastErr: vi.fn(),
}));

vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: { signInWithPassword: h.signIn, signUp: h.signUp, resetPasswordForEmail: h.reset } },
}));
vi.mock("sonner", () => ({ toast: { success: h.toastOk, error: h.toastErr } }));

import Login from "./src/login/page";
import Signup from "./src/signup/page";
import { strengthOf } from "./src/components/auth/AuthFields";

beforeEach(() => {
  Object.values(h).forEach((f) => f.mockReset());
  h.signIn.mockResolvedValue({ error: null });
  h.signUp.mockResolvedValue({ error: null });
  h.reset.mockResolvedValue({ error: null });
});

describe("login", () => {
  it("shows an error under each empty field and does not call Supabase", async () => {
    const user = userEvent.setup();
    render(<Login />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter your email")).toBeInTheDocument();
    expect(screen.getByText("Enter your password")).toBeInTheDocument();
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it("rejects an email that is not an email", async () => {
    const user = userEvent.setup();
    render(<Login />);
    await user.type(screen.getByLabelText("Email"), "nabil@");
    await user.type(screen.getByLabelText("Password"), "secret1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("That email does not look right")).toBeInTheDocument();
    expect(h.signIn).not.toHaveBeenCalled();
  });

  it("signs in with a trimmed email and confirms with the button", async () => {
    const user = userEvent.setup();
    render(<Login />);
    await user.type(screen.getByLabelText("Email"), "  nabil@example.com ");
    await user.type(screen.getByLabelText("Password"), "secret1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(h.signIn).toHaveBeenCalledWith({ email: "nabil@example.com", password: "secret1" }));
    expect(await screen.findByRole("button", { name: /Signed in/ })).toBeDisabled();
    expect(h.toastOk).toHaveBeenCalledWith("Signed in successfully!");
  });

  it("explains wrong credentials in plain words", async () => {
    h.signIn.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    const user = userEvent.setup();
    render(<Login />);
    await user.type(screen.getByLabelText("Email"), "nabil@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Incorrect email or password.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("clears a field error as soon as the user types", async () => {
    const user = userEvent.setup();
    render(<Login />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText("Enter your email");
    await user.type(screen.getByLabelText("Email"), "n");
    await waitFor(() => expect(screen.queryByText("Enter your email")).toBeNull());
  });

  it("asks for an email before sending a reset link", async () => {
    const user = userEvent.setup();
    render(<Login />);
    await user.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(await screen.findByText(/Enter your email first/)).toBeInTheDocument();
    expect(h.reset).not.toHaveBeenCalled();
  });

  it("sends the reset link and says where it went", async () => {
    const user = userEvent.setup();
    render(<Login />);
    await user.type(screen.getByLabelText("Email"), "nabil@example.com");
    await user.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(h.reset).toHaveBeenCalledWith("nabil@example.com", expect.objectContaining({ redirectTo: expect.stringContaining("/login") }));
    expect(await screen.findByText("We sent a reset link to nabil@example.com.")).toBeInTheDocument();
  });

  it("shows and hides the password", async () => {
    const user = userEvent.setup();
    render(<Login />);
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input).toHaveAttribute("type", "password");
  });
});

describe("signup", () => {
  const fill = async (user: ReturnType<typeof userEvent.setup>, o: Partial<Record<"name" | "email" | "pw" | "confirm", string>> = {}) => {
    await user.type(screen.getByLabelText("Full name"), o.name ?? "Nabil S");
    await user.type(screen.getByLabelText("Email"), o.email ?? "nabil@example.com");
    await user.type(screen.getByLabelText("Password"), o.pw ?? "Glint#2026x");
    await user.type(screen.getByLabelText("Confirm password"), o.confirm ?? o.pw ?? "Glint#2026x");
  };

  it("checks every field before calling Supabase", async () => {
    const user = userEvent.setup();
    render(<Signup />);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    ["Enter your name", "Enter your email", "Choose a password", "Confirm your password"].forEach((t) => expect(screen.getByText(t)).toBeInTheDocument());
    expect(h.signUp).not.toHaveBeenCalled();
  });

  it("rejects a short password and a mismatch", async () => {
    const user = userEvent.setup();
    render(<Signup />);
    await fill(user, { pw: "abc12", confirm: "abc13" });
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Use at least 6 characters")).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match")).toBeInTheDocument();
    expect(h.signUp).not.toHaveBeenCalled();
  });

  it("creates the account with the full name in the metadata", async () => {
    const user = userEvent.setup();
    render(<Signup />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(h.signUp).toHaveBeenCalled());
    expect(h.signUp.mock.calls[0][0]).toMatchObject({
      email: "nabil@example.com",
      password: "Glint#2026x",
      options: { data: { full_name: "Nabil S" } },
    });
    expect(await screen.findByRole("button", { name: /Account created/ })).toBeDisabled();
    expect(h.toastOk).toHaveBeenCalledWith("Account created!");
  });

  it("points an existing user to sign in", async () => {
    h.signUp.mockResolvedValue({ error: { message: "User already registered" } });
    const user = userEvent.setup();
    render(<Signup />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/An account with this email already exists/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in instead" })).toHaveAttribute("href", "/login");
  });

  it("shows the strength meter and a match tick", async () => {
    const user = userEvent.setup();
    render(<Signup />);
    expect(screen.queryByText("Strong")).toBeNull();
    await user.type(screen.getByLabelText("Password"), "Glint#2026x");
    expect(screen.getByText("Strong")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Confirm password"), "Glint#2026x");
    expect(await screen.findByLabelText("Passwords match")).toBeInTheDocument();
  });
});

describe("password strength", () => {
  it("scores from too short up to strong", () => {
    expect(strengthOf("")).toEqual({ score: 0, label: "" });
    expect(strengthOf("abc")).toEqual({ score: 1, label: "Too short" });
    expect(strengthOf("abcdef")).toEqual({ score: 1, label: "Weak" });
    expect(strengthOf("abcdefgh")).toEqual({ score: 2, label: "Fair" });
    expect(strengthOf("abcdefg1")).toEqual({ score: 3, label: "Good" });
    expect(strengthOf("Glint#2026x").label).toBe("Strong");
  });
});
