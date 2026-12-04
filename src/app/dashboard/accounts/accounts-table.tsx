"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { setAccountActive } from "@/lib/actions/accounts";
import { ACCOUNT_KINDS, branchName, labelOf } from "@/lib/constants";
import { formatPKR } from "@/lib/format";
import type { Account } from "@/lib/types";
import { toastResult } from "@/components/app/toast-result";
import { BrandBadge } from "@/components/app/brand";
import { WhatsAppButton } from "@/components/app/whatsapp-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountDialog } from "./account-dialog";

export type AccountRow = Account & { owner: string | null; openOrders: number; ordersTotal: number; balance: number; hasOrders: boolean };

export function AccountsTable({
  rows,
  canEdit,
  isSuperAdmin,
  showBranch,
  showBrand,
  agentName,
}: {
  rows: AccountRow[];
  canEdit: boolean;
  isSuperAdmin: boolean;
  showBranch: boolean;
  showBrand: boolean;
  agentName: string;
}) {
  const [query, setQuery] = useState("");
  const [pending, startTransition] = useTransition();
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((a) =>
      [a.name, a.contact_person, a.phone, a.city, a.ntn].some((v) => v?.toLowerCase().includes(q))
    );
  }, [rows, query]);

  return (
    <div className="space-y-3">
      <div className="relative max-w-xs">
        <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, city, NTN" className="pl-8" />
      </div>
      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              {showBrand && <TableHead>Company</TableHead>}
              {showBranch && <TableHead>Branch</TableHead>}
              <TableHead>Contact</TableHead>
              <TableHead className="text-right">Credit</TableHead>
              <TableHead className="text-right">Orders</TableHead>
              <TableHead className="text-right">Balance due</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Active</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                  {rows.length ? "No accounts match." : "No accounts yet. Add your dealers and installers."}
                </TableCell>
              </TableRow>
            )}
            {list.map((a) => {
              const overLimit = a.credit_limit_pkr > 0 && a.balance > a.credit_limit_pkr;
              return (
                <TableRow key={a.id} className={a.is_active ? undefined : "opacity-60"}>
                  <TableCell>
                    <Link href={`/dashboard/orders?account=${a.id}`} className="font-medium hover:underline">
                      {a.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {labelOf(ACCOUNT_KINDS, a.kind)}
                      {a.city ? ` · ${a.city}` : ""}
                      {a.ntn ? ` · NTN ${a.ntn}` : ""}
                      {a.lead_id ? " · from a lead" : ""}
                    </div>
                  </TableCell>
                  {showBrand && <TableCell><BrandBadge brand={a.brand} /></TableCell>}
                  {showBranch && <TableCell>{branchName(a.branch_id)}</TableCell>}
                  <TableCell>
                    <div className="flex items-center gap-1 text-sm">
                      {a.contact_person ?? "—"}
                      {a.phone && (
                        <WhatsAppButton compact phone={a.phone} context="account" vars={{ name: a.contact_person ?? a.name, agent: agentName, brand: a.brand }} />
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">{a.phone ?? ""}</div>
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {a.credit_days ? `${a.credit_days} days` : "Cash"}
                    {a.credit_limit_pkr > 0 && <div className="text-muted-foreground">limit {formatPKR(a.credit_limit_pkr)}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatPKR(a.ordersTotal)}
                    {a.openOrders > 0 && <div className="text-xs text-muted-foreground">{a.openOrders} open</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {a.balance > 0 ? (
                      <Badge className={overLimit ? "bg-primary text-primary-foreground" : "bg-amber-100 text-amber-800"}>
                        {formatPKR(a.balance)}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{a.owner ?? "—"}</TableCell>
                  <TableCell>
                    <Switch
                      checked={a.is_active}
                      disabled={!canEdit || pending}
                      onCheckedChange={(v) => startTransition(async () => toastResult(await setAccountActive(a.id, v)))}
                      aria-label={`${a.name} active`}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    {canEdit && <AccountDialog account={a} isSuperAdmin={isSuperAdmin} defaultBranchId={a.branch_id} hasOrders={a.hasOrders} />}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
