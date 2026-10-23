"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Owner admin: the most meals per day an eatery admin may set for their eatery. */
export function AdminEateryCeilingForm({ eateryId, ceiling, eateryName }: { eateryId: string; ceiling: number; eateryName: string }) {
  const router = useRouter();
  const [value, setValue] = useState(String(ceiling));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = /^\d{1,5}$/.test(value.trim()) ? Number(value.trim()) : null;
  const valid = parsed !== null && parsed <= 10_000;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || parsed === ceiling) return;
    setPending(true);
    setError(null);
    const response = await fetch(`/api/admin/eateries/${eateryId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ meal_limit_ceiling: parsed }),
    }).catch(() => null);
    setPending(false);
    if (!response?.ok) {
      const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
      setError(payload?.error ?? "Could not save.");
      return;
    }
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex items-center justify-end gap-1">
      <Input
        aria-label={`Daily meal ceiling for ${eateryName}`}
        inputMode="numeric"
        className="h-8 w-20 text-right text-sm"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={!valid}
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending || !valid || parsed === ceiling}>{pending ? "…" : "Set"}</Button>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </form>
  );
}
