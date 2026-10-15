"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** The eatery admin's daily meal limit: 0 pauses participation, the owner's ceiling is the maximum. */
export function EateryLimitForm({ current, ceiling }: { current: number; ceiling: number }) {
  const [value, setValue] = useState(String(current));
  // The limit as last saved, so the Pause button follows changes without a reload.
  const [saved, setSaved] = useState(current);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const parsed = /^\d{1,5}$/.test(value.trim()) ? Number(value.trim()) : null;
  const valid = parsed !== null && parsed <= ceiling;

  async function save(limit: number) {
    setPending(true);
    setResult(null);
    const response = await fetch("/api/eatery/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ daily_meal_limit: limit }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { error?: string; message?: string } | undefined;
    setPending(false);
    if (!response?.ok) {
      setResult({ ok: false, text: payload?.error ?? "Could not save the daily limit." });
      return;
    }
    setValue(String(limit));
    setSaved(limit);
    setResult({ ok: true, text: payload?.message ?? "Saved." });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && parsed !== null) void save(parsed);
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="daily-limit">Meals per day</Label>
          <Input
            id="daily-limit"
            inputMode="numeric"
            className="w-32"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={!valid}
            aria-describedby="daily-limit-help"
          />
        </div>
        <Button type="submit" disabled={pending || !valid}>{pending ? "Saving…" : "Save limit"}</Button>
        {saved > 0 ? (
          <Button type="button" variant="outline" disabled={pending} onClick={() => void save(0)}>Pause meals</Button>
        ) : null}
      </div>
      <p id="daily-limit-help" className="text-xs text-muted-foreground">
        From 0 to {ceiling} (the maximum set by the program). 0 pauses Kōkua Counter meals at your counter; students&apos; passes stay valid at other eateries.
      </p>
      {result ? <Alert variant={result.ok ? "success" : "destructive"}>{result.text}</Alert> : null}
    </form>
  );
}
