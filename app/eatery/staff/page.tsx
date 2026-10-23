import type { Metadata } from "next";
import { UserActiveToggle } from "@/components/admin-user-toggle";
import { EateryStaffForm } from "@/components/eatery-staff-form";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { TableShell } from "@/components/ui/table-shell";
import { requireRole } from "@/lib/auth/guards";
import { ROLE_LABELS, isUserRole } from "@/lib/auth/roles";
import { listEateryAccounts } from "@/lib/eatery";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Staff logins",
  description: "Create and disable the staff logins that scan meal passes at your eatery.",
};

export default async function EateryStaffPage() {
  const user = await requireRole("eatery_admin");
  if (!user.eateryId) {
    return <Alert variant="warning">This account does not have an eatery yet. Contact the program team.</Alert>;
  }
  const accounts = await listEateryAccounts(user.eateryId);

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Eatery admin" title="Staff logins" description="Staff logins scan meal passes at your counter. Disable a login as soon as someone leaves." />
      <EateryStaffForm />
      <TableShell minWidth="32rem">
        <thead>
          <tr>
            <th className="px-4 py-3 font-medium">Name</th>
            <th className="px-4 py-3 font-medium">Role</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 text-right font-medium">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {accounts.map((account) => (
            <tr key={account.id}>
              <td className="px-4 py-3">
                <span className="flex items-center gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground" aria-hidden="true">
                    {account.display_name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}
                  </span>
                  <span className="font-semibold text-foreground">{account.display_name}</span>
                </span>
              </td>
              <td className="px-4 py-3"><Badge variant={account.role === "eatery_admin" ? "default" : "secondary"}>{isUserRole(account.role) ? ROLE_LABELS[account.role] : account.role}</Badge></td>
              <td className="px-4 py-3"><Badge variant={account.is_active ? "success" : "outline"}>{account.is_active ? "Active" : "Disabled"}</Badge></td>
              <td className="px-4 py-3 text-right">
                {account.id === user.id ? (
                  <span className="text-xs text-muted-foreground">This is you</span>
                ) : account.role === "eatery" ? (
                  <UserActiveToggle userId={account.id} isActive={account.is_active} endpoint="/api/eatery/staff" />
                ) : (
                  <span className="text-xs text-muted-foreground">Managed by the program team</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </TableShell>
    </div>
  );
}
