"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  LogOut,
  Menu,
  Settings,
  TrendingUp,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/session";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";

const GUEST_LINKS = [
  { label: "Features", href: "/features" },
  { label: "Pricing", href: "/pricing" },
];

const MEMBER_LINKS = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Trades", href: "/trades" },
  { label: "Insights", href: "/insights" },
];

export default function Header() {
  const pathname = usePathname();
  const { session, isLoading } = useAuth();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const links = session ? MEMBER_LINKS : GUEST_LINKS;
  const activeHref =
    links.find((l) => pathname === l.href || pathname?.startsWith(`${l.href}/`))
      ?.href ?? null;
  const pill = hovered ?? activeHref;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
    setMenu(false);
  }, [pathname]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  const solid = scrolled || open;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 border-b transition-all duration-300 p-3 ${
        solid
          ? "border-border/60 bg-background/80 shadow-sm backdrop-blur-xl"
          : "border-transparent bg-transparent"
      }`}
    >
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 md:px-8"
      >
        <Link href="/" className="group flex items-center gap-2.5">
          <motion.span
            whileHover={{ rotate: -8, scale: 1.06 }}
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/30"
          >
            <TrendingUp className="h-4 w-4" strokeWidth={2.6} />
          </motion.span>
          <span className="text-lg font-extrabold tracking-tight text-foreground">
            Glint
          </span>
        </Link>

        <ul
          onMouseLeave={() => setHovered(null)}
          className="hidden items-center gap-1 rounded-full border border-border/60 bg-card/60 p-1 backdrop-blur-md md:flex"
        >
          {links.map((link) => (
            <li key={link.href} onMouseEnter={() => setHovered(link.href)}>
              <Link
                href={link.href}
                className={`relative block rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                  pill === link.href
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {pill === link.href && (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-0 rounded-full bg-primary/10"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative">{link.label}</span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="hidden items-center gap-3 md:flex">
          {isLoading ? (
            <div className="h-9 w-32 animate-pulse rounded-full bg-muted" />
          ) : session ? (
            <>
              <Button
                asChild
                size="sm"
                className="gap-1.5 rounded-full px-4 font-bold"
              >
                <Link href="/dashboard">
                  Open dashboard <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <div ref={menuRef} className="relative">
                <button
                  onClick={() => setMenu((v) => !v)}
                  aria-label="Account menu"
                  aria-expanded={menu}
                  className="overflow-hidden rounded-full border border-border ring-2 ring-transparent transition hover:ring-primary/30"
                >
                  <Image
                    src={
                      session.user?.user_metadata?.avatar_url || "/avatar.jpg"
                    }
                    alt="Profile"
                    width={36}
                    height={36}
                    className="h-9 w-9 object-cover"
                  />
                </button>
                <AnimatePresence>
                  {menu && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.97 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 mt-2 w-48 origin-top-right overflow-hidden rounded-xl border border-border bg-card p-1 shadow-xl"
                    >
                      <Link
                        href="/profile"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        <Settings className="h-4 w-4 text-muted-foreground" />{" "}
                        Settings
                      </Link>
                      <button
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
                      >
                        <LogOut className="h-4 w-4" /> Log out
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
              >
                Log in
              </Link>
              <Button
                asChild
                size="sm"
                className="gap-1.5 rounded-full px-4 font-bold shadow-md shadow-primary/20"
              >
                <Link href="/signup">
                  Get started <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </>
          )}
        </div>

        <button
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card/70 text-foreground backdrop-blur md:hidden"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={open ? "x" : "m"}
              initial={{ rotate: -80, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={{ rotate: 80, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="flex"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </motion.span>
          </AnimatePresence>
        </button>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden border-t border-border/60 md:hidden"
          >
            <ul className="space-y-1 px-5 pb-3 pt-3">
              {links.map((link, i) => {
                const on = activeHref === link.href;
                return (
                  <motion.li
                    key={link.href}
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.05 + i * 0.05 }}
                  >
                    <Link
                      href={link.href}
                      className={`flex items-center justify-between rounded-xl px-4 py-3 text-base font-semibold transition-colors ${
                        on
                          ? "bg-primary/10 text-primary"
                          : "text-foreground hover:bg-muted"
                      }`}
                    >
                      {link.label}
                      <ArrowRight className="h-4 w-4 opacity-50" />
                    </Link>
                  </motion.li>
                );
              })}
            </ul>
            <div className="grid gap-2 border-t border-border/60 px-5 pb-5 pt-4">
              {isLoading ? null : session ? (
                <>
                  <Button asChild className="h-11 w-full gap-2 font-bold">
                    <Link href="/dashboard">
                      Open dashboard <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="h-11 w-full font-semibold"
                  >
                    <Link href="/profile">Settings</Link>
                  </Button>
                  <Button
                    onClick={handleLogout}
                    variant="ghost"
                    className="h-11 w-full gap-2 font-semibold text-destructive hover:text-destructive"
                  >
                    <LogOut className="h-4 w-4" /> Log out
                  </Button>
                </>
              ) : (
                <>
                  <Button asChild className="h-11 w-full gap-2 font-bold">
                    <Link href="/signup">
                      Get started free <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="h-11 w-full font-semibold"
                  >
                    <Link href="/login">Log in</Link>
                  </Button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
