"use client";

import { TopNav } from "@/components/top-nav";
import { OrdersPanel } from "@/components/tracking/orders-panel";
import { authClient } from "@/lib/auth-client";

export default function OrdersPage() {
  const { data: session } = authClient.useSession();

  return (
    <div className="min-h-screen bg-[#090d14]">
      <TopNav userEmail={session?.user?.email} />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <OrdersPanel />
      </main>
    </div>
  );
}
