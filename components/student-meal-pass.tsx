"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Check, Clock, MapPin, QrCode, RefreshCw, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { QR_TTL_MINUTES } from "@/lib/public-constants";

type PassStatus = "active" | "redeemed" | "expired" | "cancelled";

type StoredPass = {
  token: string;
  qrId: string;
  expiresAt: string;
};

const SESSION_KEY = "kokua-counter-student-pass";

export function StudentMealPass() {
  const [qrId, setQrId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [status, setStatus] = useState<PassStatus>("active");
  const [eateryName, setEateryName] = useState<string | null>(null);
  const [redeemedAt, setRedeemedAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [requested, setRequested] = useState(false);
  // Replacing an active pass cancels it, which uses up one of the day's passes: ask before doing it.
  const [confirmReplace, setConfirmReplace] = useState(false);

  function persistPass(nextToken: string, nextQrId: string, nextExpiresAt: string) {
    if (typeof window === "undefined") return;
    const payload: StoredPass = {
      token: nextToken,
      qrId: nextQrId,
      expiresAt: nextExpiresAt,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  }

  function clearPersistedPass() {
    if (typeof window === "undefined") return;
    sessionStorage.removeItem(SESSION_KEY);
  }

  async function createPass() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/qr/generate", { method: "POST" });
      const payload = (await response.json()) as {
        token?: string;
        qr_id?: string;
        expires_at?: string;
        error?: string;
      };
      if (!response.ok || !payload.token || !payload.expires_at || !payload.qr_id) {
        setError(payload.error ?? "Could not create a meal pass.");
        return;
      }
      setToken(payload.token);
      setQrId(payload.qr_id);
      setExpiresAt(payload.expires_at);
      setStatus("active");
      setRequested(true);
      persistPass(payload.token, payload.qr_id, payload.expires_at);
    } catch {
      setError("Could not create a meal pass.");
    } finally {
      setLoading(false);
    }
  }

  async function replacePass() {
    setConfirmReplace(false);
    if (!qrId || status !== "active") {
      clearPersistedPass();
      setToken(null);
      setQrId(null);
      setExpiresAt(null);
      setStatus("cancelled");
      setRequested(false);
      await createPass();
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/qr/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qr_id: qrId }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Could not cancel the current pass.");
        return;
      }
      clearPersistedPass();
      setToken(null);
      setQrId(null);
      setExpiresAt(null);
      setStatus("cancelled");
      setRequested(false);
      setEateryName(null);
      setRedeemedAt(null);
      await createPass();
    } catch {
      setError("Could not get a new meal pass.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredPass>;
      if (!parsed.token || !parsed.qrId || !parsed.expiresAt) {
        clearPersistedPass();
        return;
      }
      if (Date.parse(parsed.expiresAt) <= Date.now()) {
        clearPersistedPass();
        return;
      }
      // Restoring from sessionStorage must run after mount: reading it during render would
      // differ between server and client and break hydration. This runs once ([] deps).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setToken(parsed.token);
      setQrId(parsed.qrId);
      setExpiresAt(parsed.expiresAt);
      setStatus("active");
      setRequested(true);
    } catch {
      clearPersistedPass();
    }
  }, []);

  useEffect(() => {
    if (!expiresAt || status !== "active") return;
    const updateCountdown = () => {
      const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
      setRemainingSeconds(seconds);
      if (seconds === 0) setStatus("expired");
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt, status]);

  useEffect(() => {
    if (!qrId || status !== "active") return;
    let cancelled = false;
    const checkStatus = async () => {
      try {
        const response = await fetch(`/api/qr/status?id=${encodeURIComponent(qrId)}`);
        if (!response.ok) return;
        const payload = (await response.json()) as {
          status?: PassStatus;
          eatery_name?: string;
          redeemed_at?: string | null;
        };
        if (!cancelled && payload.status) {
          setStatus(payload.status);
          setEateryName(payload.eatery_name ?? null);
          setRedeemedAt(payload.redeemed_at ?? null);
        }
      } catch {
        // Status polling is best-effort; redemption is still enforced by the server.
      }
    };
    void checkStatus();
    const timer = window.setInterval(checkStatus, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [qrId, status]);

  useEffect(() => {
    if (status === "active" && token && qrId && expiresAt) {
      persistPass(token, qrId, expiresAt);
      return;
    }
    clearPersistedPass();
  }, [token, qrId, expiresAt, status]);

  const countdown = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, "0")}`;
  const expiresAtHawaii = expiresAt
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: "Pacific/Honolulu",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(expiresAt))
    : "";

  if (loading) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-16 text-center" role="status">
          <span className="size-10 animate-spin rounded-full border-4 border-secondary border-t-primary" aria-hidden="true" />
          <p className="font-medium text-muted-foreground">Preparing your meal pass…</p>
        </CardContent>
      </Card>
    );
  }

  if (!requested && !error) {
    return (
      <Card className="overflow-hidden">
        <div className="relative bg-ocean-gradient px-6 py-8 text-white sm:px-8">
          <span className="absolute inset-0 bg-dots opacity-25" aria-hidden="true" />
          <div className="relative flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-sun text-foreground shadow-lg" aria-hidden="true">
              <QrCode className="size-7" />
            </span>
            <div>
              <CardTitle className="text-2xl text-white">Get your meal pass</CardTitle>
              <p className="mt-1 text-sm text-white/85">One meal, on the community.</p>
            </div>
          </div>
        </div>
        <CardContent className="space-y-6 pt-6">
          <p className="text-muted-foreground">Create a single-use QR pass to show at a participating eatery. It stays valid for a short time, so request it when you are ready to order.</p>
          <ul className="grid gap-3 sm:grid-cols-3">
            {[
              { icon: Clock, text: `Valid for ${QR_TTL_MINUTES} minutes` },
              { icon: ShieldCheck, text: "Your name stays private" },
              { icon: MapPin, text: "Any participating eatery" },
            ].map((hint) => (
              <li key={hint.text} className="flex items-center gap-2.5 rounded-xl bg-secondary/70 px-3 py-2.5 text-sm font-medium text-secondary-foreground">
                <hint.icon className="size-4 shrink-0" aria-hidden="true" />
                {hint.text}
              </li>
            ))}
          </ul>
          <Button size="lg" variant="accent" className="h-14 w-full text-base" onClick={() => void createPass()}>
            <QrCode aria-hidden="true" />
            Get meal pass
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (status === "redeemed") {
    return (
      <Card className="overflow-hidden">
        <div className="bg-linear-to-br from-success to-primary px-6 py-10 text-center text-white">
          <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-white text-success shadow-lg" aria-hidden="true">
            <Check className="size-9" strokeWidth={3} />
          </span>
          <CardTitle className="mt-4 text-3xl text-white">Enjoy your meal!</CardTitle>
          <p className="mt-1 text-white/90">Your meal was accepted at {eateryName ?? "a participating eatery"}.</p>
          {redeemedAt ? <p className="mt-1 text-sm text-white/80">{new Date(redeemedAt).toLocaleString("en-US", { timeZone: "Pacific/Honolulu" })}</p> : null}
        </div>
        <CardContent className="flex flex-wrap justify-center gap-3 pt-6">
          <Button onClick={() => void replacePass()}><QrCode aria-hidden="true" />Get a new pass</Button>
          <Button variant="outline" asChild><Link href="/student/history">View history</Link></Button>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader><CardTitle>Meal pass unavailable</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">{error}</Alert>
          <Button variant="outline" asChild><a href="/student">Back to student home</a></Button>
        </CardContent>
      </Card>
    );
  }

  if (status !== "active" || !token || !expiresAt) {
    return (
      <Card>
        <CardContent className="space-y-4 py-10 text-center">
          <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground" aria-hidden="true">
            <Clock className="size-7" />
          </span>
          <Badge variant="outline" className="mx-auto w-fit">Ended</Badge>
          <CardTitle className="text-2xl">Meal pass ended</CardTitle>
          <p className="text-muted-foreground">This pass is no longer active. You can request another one when eligible.</p>
          <Button onClick={() => void replacePass()}><QrCode aria-hidden="true" />Get a new pass</Button>
        </CardContent>
      </Card>
    );
  }

  const fraction = Math.min(remainingSeconds / (QR_TTL_MINUTES * 60), 1);
  const runningLow = remainingSeconds <= 5 * 60;
  const ringColor = runningLow ? "hsl(var(--accent))" : "hsl(var(--primary))";

  return (
    <Card className="mx-auto max-w-md overflow-hidden shadow-lift">
      <div className="relative bg-ocean-gradient px-6 pb-10 pt-6 text-center text-white">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
          <span className="size-1.5 animate-pulse rounded-full bg-sun" aria-hidden="true" />
          Active · One meal · single use
        </p>
        <CardTitle className="mt-3 text-2xl text-white">Show this pass at the counter</CardTitle>
      </div>
      <CardContent className="relative -mt-6 space-y-5 text-center">
        <div className="mx-auto w-full max-w-[304px] rounded-2xl border-4 border-card bg-white p-3 shadow-lift">
          <QRCodeSVG title="Single-use meal pass QR code" value={token} size={280} level="Q" className="mx-auto h-auto w-full max-w-[280px]" />
        </div>
        <div className="relative flex items-center" aria-hidden="true">
          <span className="absolute -left-9 size-6 rounded-full bg-background" />
          <span className="w-full border-t-2 border-dashed" />
          <span className="absolute -right-9 size-6 rounded-full bg-background" />
        </div>
        <div className="flex items-center justify-center gap-5">
          <div
            className="grid size-24 shrink-0 place-items-center rounded-full p-1.5"
            style={{ background: `conic-gradient(${ringColor} ${fraction * 360}deg, hsl(var(--muted)) 0deg)` }}
            role="timer"
            aria-label={`Pass expires in ${countdown}`}
          >
            <div className="grid size-full place-items-center rounded-full bg-card font-mono text-xl font-bold tabular-nums" aria-live="polite">
              {countdown}
            </div>
          </div>
          <div className="text-left">
            <p className="font-semibold">Pass expires at {expiresAtHawaii} Hawaiʻi time.</p>
            <p className={runningLow ? "mt-1 text-sm font-medium text-destructive" : "mt-1 text-sm text-muted-foreground"}>
              {runningLow ? "Running low. Head to the counter soon." : "Ask the eatery team to scan this code."}
            </p>
          </div>
        </div>
        <p className="rounded-xl bg-muted/70 px-3 py-2 text-xs text-muted-foreground">Your active pass is saved for this browser session. Turn up your screen brightness if the scanner has trouble reading it.</p>
        {confirmReplace ? (
          <div className="space-y-3 rounded-2xl border border-warning/40 bg-warning/8 p-4 text-left" role="group" aria-label="Confirm new pass">
            <p className="text-sm font-medium">Replace this pass? Your current pass stops working right away and counts toward today&apos;s pass limit.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="accent" onClick={() => void replacePass()}>Yes, get a new pass</Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmReplace(false)}>Keep this pass</Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirmReplace(true)}><RefreshCw aria-hidden="true" />Get a new pass</Button>
        )}
      </CardContent>
    </Card>
  );
}
