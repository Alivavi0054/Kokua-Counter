import { UserActiveToggle } from "@/components/admin-user-toggle";
import { Badge } from "@/components/ui/badge";
import { TableShell } from "@/components/ui/table-shell";
import { ROLE_LABELS, isUserRole } from "@/lib/auth/roles";

type AdminUserRow = {
  id: string;
  role: string;
  display_name: string;
  is_active: boolean;
  eatery_id: string | null;
};

export function AdminUsersTable({
  users,
  currentUserId,
  eateryNames,
}: {
  users: AdminUserRow[];
  currentUserId: string;
  eateryNames: Record<string, string>;
}) {
  return (
    <TableShell minWidth="42rem">
            <thead className="bg-muted/70 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Eatery</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {users.map((user) => (
                <tr key={user.id}>
                  <td className="px-4 py-3 font-medium text-foreground">{user.display_name}</td>
                  <td className="px-4 py-3"><Badge variant={user.role === "admin" ? "default" : "secondary"}>{isUserRole(user.role) ? ROLE_LABELS[user.role] : user.role}</Badge></td>
                  <td className="px-4 py-3 text-muted-foreground">{user.eatery_id ? eateryNames[user.eatery_id] ?? "Unknown eatery" : "—"}</td>
                  <td className="px-4 py-3">
                    <Badge variant={user.is_active ? "success" : "outline"}>
                      {user.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {user.id === currentUserId ? (
                      <span className="text-xs text-muted-foreground">This is you</span>
                    ) : (
                      <UserActiveToggle userId={user.id} isActive={user.is_active} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
        </TableShell>
  );
}
