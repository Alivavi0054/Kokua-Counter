"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const empty = { email: "", password: "", displayName: "" };

/** Eatery admin: create a staff login that can only scan passes at this eatery. */
export function EateryStaffForm() {
  const router = useRouter();
  const [form, setForm] = useState(empty);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setResult(null);
    const response = await fetch("/api/eatery/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { error?: string; message?: string } | undefined;
    setPending(false);
    if (!response?.ok) {
      setResult({ ok: false, text: payload?.error ?? "Could not create the staff login." });
      return;
    }
    setForm(empty);
    setResult({ ok: true, text: payload?.message ?? "Staff login created." });
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add a staff login</CardTitle>
        <CardDescription>Staff logins can scan meal passes at your counter. They can&apos;t see payouts, reports or other staff.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="staff-name">Name</Label>
              <Input id="staff-name" value={form.displayName} minLength={2} maxLength={120} required
                onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="staff-email">Email</Label>
              <Input id="staff-email" type="email" autoComplete="off" value={form.email} required
                onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="staff-password">Temporary password</Label>
              <Input id="staff-password" type="password" autoComplete="new-password" minLength={8} value={form.password} required
                onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} />
            </div>
          </div>
          {result ? <Alert variant={result.ok ? "success" : "destructive"}>{result.text}</Alert> : null}
          <Button type="submit" disabled={pending}><UserPlus aria-hidden="true" />{pending ? "Creating…" : "Create staff login"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
