"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { TopNav } from "@/components/top-nav";
import { GenieChat } from "@/components/chat/genie-chat";
import { CartPanel } from "@/components/cart/cart-panel";
import { authClient } from "@/lib/auth-client";
import type { CartView } from "@/server/domain/types";
import { ShieldCheck, ArrowRight } from "lucide-react";

export default function HomePage() {
  const { data: session, isPending } = authClient.useSession();
  const [cart, setCart] = useState<CartView | null>(null);
  const [cartLoading, setCartLoading] = useState(false);

  const loadCart = useCallback(async () => {
    setCartLoading(true);
    try {
      const res = await fetch("/api/cart");
      if (res.ok) {
        setCart((await res.json()) as CartView);
      }
    } finally {
      setCartLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.user) {
      void loadCart();
    }
  }, [session?.user, loadCart]);

  return (
    <div className="min-h-screen bg-[#090d14]">
      <TopNav userEmail={session?.user?.email} />

      <main className="mx-auto max-w-7xl px-4 py-4">
        {!isPending && !session?.user ? (
          <div className="mx-auto mt-10 max-w-2xl rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold text-white">Twiggy Genie</h1>
            <p className="mt-2 text-sm text-slate-400">
              Safety-guarded food-ordering assistant and Streamable HTTP MCP
              server. Allergen, diet, IST open-hours, ₹2,000 high-value, and
              prompt-injection guards are enforced in code.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/auth"
                className="flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400"
              >
                Sign up / Sign in <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/profile"
                className="rounded-xl border border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                MCP Setup
              </Link>
            </div>
            <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950 p-4 text-left text-xs text-slate-300">
              <div className="mb-1 font-semibold text-slate-200">
                Evaluator quick token (MCP / REST)
              </div>
              <pre className="overflow-x-auto font-mono text-[11px] text-amber-300">{`POST /api/eval/token
{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}

MCP endpoint: /mcp (Authorization: Bearer <token>)`}</pre>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <GenieChat onTurnComplete={loadCart} />
            <CartPanel
              cart={cart}
              loading={cartLoading}
              onCartUpdated={loadCart}
            />
          </div>
        )}
      </main>
    </div>
  );
}
