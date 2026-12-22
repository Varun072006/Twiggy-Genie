"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Clock, CheckCircle2, XCircle, Loader2 } from "lucide-react";

interface OrderSummary {
  orderId: string;
  restaurantName: string;
  total: number;
  etaMinutes: number;
  status: string;
  canCancel: boolean;
  placedAt: string;
}

interface OrderDetail extends OrderSummary {
  subtotal: number;
  deliveryFee: number;
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    lineTotal: number;
  }>;
  timeline: Array<{
    status: string;
    at: string;
    reached: boolean;
  }>;
}

export function OrdersPanel() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [selected, setSelected] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/orders");
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Sign in to view your orders.");
        return;
      }
      setOrders((data.orders ?? []) as OrderSummary[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  async function openDetail(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}`);
    if (!res.ok) return;
    const data = (await res.json()) as OrderDetail;
    setSelected(data);
  }

  async function cancelOrder(orderId: string) {
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from web UI" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Cannot cancel order.");
        return;
      }
      await loadOrders();
      await openDetail(orderId);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-white">Your Orders</h1>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading orders…
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
          No orders yet. Place your first order through Genie!
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            {orders.map((o) => (
              <button
                key={o.orderId}
                type="button"
                onClick={() => void openDetail(o.orderId)}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  selected?.orderId === o.orderId
                    ? "border-amber-500/60 bg-amber-500/10"
                    : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-white">
                    {o.restaurantName}
                  </span>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                    {o.status}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                  <span className="font-mono">{o.orderId}</span>
                  <span>
                    ₹{o.total} · ~{o.etaMinutes} min
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            {!selected ? (
              <div className="text-sm text-slate-400">
                Select an order to view its live status timeline.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-semibold text-white">
                      {selected.restaurantName}
                    </div>
                    <div className="font-mono text-xs text-slate-400">
                      {selected.orderId}
                    </div>
                  </div>
                  {selected.canCancel && (
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => void cancelOrder(selected.orderId)}
                      className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-500/20"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {cancelling ? "Cancelling…" : "Cancel"}
                    </button>
                  )}
                </div>

                <ul className="space-y-2">
                  {selected.timeline.map((step) => (
                    <li
                      key={step.status}
                      className="flex items-center gap-2.5 text-xs"
                    >
                      {step.reached ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <Clock className="h-4 w-4 text-slate-600" />
                      )}
                      <span
                        className={
                          step.reached
                            ? "font-medium text-white"
                            : "text-slate-500"
                        }
                      >
                        {step.status}
                      </span>
                      <span className="ml-auto font-mono text-[10px] text-slate-500">
                        {new Date(step.at).toLocaleTimeString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        IST
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="border-t border-slate-800 pt-3 text-xs">
                  {selected.items.map((it) => (
                    <div
                      key={it.dishId}
                      className="flex justify-between py-0.5 text-slate-300"
                    >
                      <span>
                        {it.quantity}× {it.dishName}
                      </span>
                      <span>₹{it.lineTotal}</span>
                    </div>
                  ))}
                  <div className="mt-2 flex justify-between font-semibold text-white">
                    <span>Total</span>
                    <span>₹{selected.total}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
