import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Clock, QrCode, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Meal pass history",
  description: "Review your Kōkua Counter meal pass history.",
};

const statusVariant: Record<string, "success" | "info" | "outline"> = {
  redeemed: "success",
  active: "info",
};

const statusLook: Record<string, { icon: LucideIcon; chip: string }> = {
  redeemed: { icon: UtensilsCrossed, chip: "bg-success/12 text-success" },
  active: { icon: QrCode, chip: "bg-info/12 text-info" },
  other: { icon: Clock, chip: "bg-muted text-muted-foreground" },
};

function hawaiiTime(value: string) {
  return new Date(value).toLocaleString("en-US", { timeZone: "Pacific/Honolulu", dateStyle: "medium", timeStyle: "short" });
}

export default async function StudentHistoryPage() {
  const user = await requireRole("student");
  const supabase = await createClient();
  const { data: passes, error } = await supabase
    .from("qr_codes")
    .select("id, status, created_at, expires_at, redeemed_at")
    .eq("student_user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) throw new Error("Could not load meal history.");

  const redeemedCount = passes?.filter((pass) => pass.status === "redeemed").length ?? 0;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        eyebrow="Student"
        title="Meal pass history"
        description={passes?.length ? `${redeemedCount} meal${redeemedCount === 1 ? "" : "s"} enjoyed so far. Times are in Hawaiʻi time.` : undefined}
        actions={<Button asChild variant="outline"><Link href="/student"><ArrowLeft aria-hidden="true" />Back to my pass</Link></Button>}
      />
      {!passes?.length ? (
        <EmptyState title="No passes yet" icon={QrCode}>Your meal pass history will appear here after you request your first pass.</EmptyState>
      ) : (
        <ol className="space-y-3">
          {passes.map((pass) => {
            const look = statusLook[pass.status] ?? statusLook.other;
            return (
              <li key={pass.id} className="flex items-start gap-4 rounded-2xl border bg-card p-4 shadow-soft sm:p-5">
                <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${look.chip}`} aria-hidden="true">
                  <look.icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1 space-y-1 text-sm text-muted-foreground">
                  <p className="font-semibold text-foreground">Requested {hawaiiTime(pass.created_at)}</p>
                  {pass.redeemed_at ? <p>Redeemed {hawaiiTime(pass.redeemed_at)}</p> : null}
                  {pass.status === "active" ? <p>Expires {hawaiiTime(pass.expires_at)}</p> : null}
                </div>
                <Badge variant={statusVariant[pass.status] ?? "outline"} className="shrink-0 capitalize">
                  {pass.status === "redeemed" ? "Meal redeemed" : pass.status}
                </Badge>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
