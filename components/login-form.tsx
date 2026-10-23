"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock, Mail } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Notice = { tone: "info" | "destructive"; text: string };

export function LoginForm() {
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "";
  const errorParam = searchParams.get("error");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(
    errorParam === "unauthorized"
      ? { tone: "destructive", text: "That account cannot open this page." }
      : errorParam === "domain"
        ? { tone: "destructive", text: "Student sign-in currently works with @hawaii.edu school emails. More Hawaiʻi schools are being added, so ask your school to register with Kōkua Counter." }
        : null,
  );
  const [pending, setPending] = useState(false);

  async function signInWithPassword(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setNotice(null);

    if (!email.trim() || !password) {
      setPending(false);
      setNotice({ tone: "destructive", text: "Email and password are required." });
      return;
    }

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, next }),
      });
      const payload = (await response.json()) as { error?: string; redirect?: string };

      if (!response.ok) {
        setPending(false);
        setNotice({ tone: "destructive", text: payload.error ?? "Could not sign in. Please try again." });
        return;
      }

      window.location.href = payload.redirect ?? "/";
    } catch {
      setPending(false);
      setNotice({ tone: "destructive", text: "Network error. Check your internet connection and try again." });
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="font-display text-2xl font-extrabold">Sign in to your account</h2>
        <p className="text-sm text-muted-foreground">Students, eatery staff, and administrators all sign in here.</p>
      </div>
      <form onSubmit={signInWithPassword} className="space-y-5" noValidate>
        {notice ? <Alert variant={notice.tone}>{notice.text}</Alert> : null}
        <div className="space-y-2">
          <Label htmlFor="login-email">Email address</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="login-email"
              type="email"
              inputMode="email"
              placeholder="you@yourschool.edu"
              required
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              disabled={pending}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="pl-10"
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="login-password">Password</Label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="login-password"
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              required
              autoComplete="current-password"
              disabled={pending}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="pl-10 pr-20"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-pressed={showPassword}
              className="absolute inset-y-1 right-1 flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-primary hover:bg-secondary"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </div>
  );
}
