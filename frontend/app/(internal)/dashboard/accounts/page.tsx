import type { Metadata } from "next";

import AccountsPage from "@/components/dashboard/accounts/accounts-page";

export const metadata: Metadata = { title: "Accounts" };

export default function DashboardAccountsPage() {
  return <AccountsPage />;
}
