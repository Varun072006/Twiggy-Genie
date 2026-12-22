"use client";

import { useState } from "react";
import {
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  ShieldCheck,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import type { CartView, SafetyReceipt } from "@/server/domain/types";

interface PreviewPayload {
  confirmationId: string;
  expiresAt: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
  requiresHighValueAck: boolean;
  safetyReceipt: SafetyReceipt;
  highValuePrompt?: string;
}

interface PlacedOrderPayload {
  orderId: string;
  restaurantName: string;
  total: number;
  etaMinutes: number;
  status: string;
}

export function CartPanel({
  cart,
  loading,
  onCartUpdated,
  onOrderPlaced,
}: {
  cart: CartView | null;
  loading: boolean;
  onCartUpdated: () => Promise<void>;
  onOrderPlaced?: (order: PlacedOrderPayload) => void;
}) {
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [highValueStep2, setHighValueStep2] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrderPayload | null>(null);

  async function updateQty(dishId: string, quantity: number) {
    setBusyDishId(dishId);
    setError(null);
    setPreview(null);
    setHighValueStep2(false);
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to update cart.");
        return;
      }
      await onCartUpdated();
    } finally {
      setBusyDishId(null);
    }
  }

  async function handleClear() {
    setActionLoading(true);
    setError(null);
    setPreview(null);
    setHighValueStep2(false);
    try {
      await fetch("/api/cart", { method: "DELETE" });
      await onCartUpdated();
    } finally {
      setActionLoading(false);
    }
  }

  async function handlePreview() {
    setActionLoading(true);
    setError(null);
    setPlacedOrder(null);
    setHighValueStep2(false);
    try {
      const res = await fetch("/api/orders/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Cannot preview order.");
        return;
      }
      setPreview(data as PreviewPayload);
    } finally {
      setActionLoading(false);
    }
  }

  async function handleConfirmOrder() {
    if (!preview) return;
    if (preview.requiresHighValueAck && !highValueStep2) {
      setHighValueStep2(true);
      return;
    }

    setActionLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/orders/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          highValueAck: preview.requiresHighValueAck ? true : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data?.error?.message
            ? `${data.error.message} ${data.error.hint ?? ""}`
            : "Could not place order.",
        );
        return;
      }
      setPlacedOrder(data as PlacedOrderPayload);
      setPreview(null);
      setHighValueStep2(false);
      await onCartUpdated();
      onOrderPlaced?.(data as PlacedOrderPayload);
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShoppingCart className="h-4 w-4 text-amber-400" />
          Live Cart
          {cart && cart.itemCount > 0 && (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs text-amber-300">
              {cart.itemCount}
            </span>
          )}
        </h2>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            disabled={actionLoading}
            className="text-xs text-slate-400 hover:text-rose-300"
          >
            Clear
          </button>
        )}
      </div>

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {placedOrder && (
        <div className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-100">
          <div className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            Order Placed ({placedOrder.orderId})
          </div>
          <div className="mt-1 text-emerald-200/90">
            {placedOrder.restaurantName} · ₹{placedOrder.total} · ~
            {placedOrder.etaMinutes} min · {placedOrder.status}
          </div>
        </div>
      )}

      {loading && !cart ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading cart…
        </div>
      ) : !cart || cart.items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
          <ShoppingCart className="mb-2 h-6 w-6 text-slate-600" />
          Your cart is empty. Ask Genie for something tasty!
        </div>
      ) : (
        <div className="flex flex-1 flex-col">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-200">
              {cart.restaurantName ?? cart.restaurantId}
            </span>
            {cart.etaMinutes !== null && (
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" /> ~{cart.etaMinutes} min
              </span>
            )}
          </div>

          <ul className="scrollbar-thin max-h-64 space-y-2 overflow-y-auto pr-1">
            {cart.items.map((item) => (
              <li
                key={item.dishId}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-100">
                    {item.dishName}
                  </div>
                  <div className="mt-0.5 text-slate-400">
                    ₹{item.unitPrice} × {item.quantity} = ₹{item.lineTotal}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busyDishId === item.dishId}
                    onClick={() => updateQty(item.dishId, item.quantity - 1)}
                    className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                    aria-label="Decrease quantity"
                  >
                    {item.quantity === 1 ? (
                      <Trash2 className="h-3 w-3 text-rose-400" />
                    ) : (
                      <Minus className="h-3 w-3" />
                    )}
                  </button>
                  <span className="w-5 text-center font-medium text-white">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={busyDishId === item.dishId}
                    onClick={() => updateQty(item.dishId, item.quantity + 1)}
                    className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                    aria-label="Increase quantity"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-3 space-y-1 border-t border-slate-800 pt-3 text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span>₹{cart.subtotal}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Delivery</span>
              <span>{cart.deliveryFee === 0 ? "Free" : `₹${cart.deliveryFee}`}</span>
            </div>
            <div className="flex justify-between pt-1 text-sm font-semibold text-white">
              <span>Total</span>
              <span>₹{cart.total}</span>
            </div>
          </div>

          {cart.warnings.length > 0 && (
            <ul className="mt-3 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
              {cart.warnings.map((w, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          )}

          {preview ? (
            <div className="mt-3 space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                Safety Receipt Ready
              </div>
              <div className="text-[11px] text-emerald-100/90">
                Diet: <strong>{preview.safetyReceipt.diet}</strong> · Allergens
                checked:{" "}
                {preview.safetyReceipt.allergensChecked.join(", ") || "none"} ·
                ETA ~{preview.etaMinutes} min
              </div>
              {preview.requiresHighValueAck && (
                <div className="rounded border border-amber-400/50 bg-amber-500/20 p-2 text-[11px] text-amber-100">
                  {highValueStep2
                    ? `Second confirmation required: click again to place ₹${preview.total} order.`
                    : `Order exceeds ₹2,000 (₹${preview.total}). Two confirmations are required.`}
                </div>
              )}
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleConfirmOrder}
                className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {actionLoading
                  ? "Placing order…"
                  : preview.requiresHighValueAck && !highValueStep2
                    ? `Confirm High-Value Order (₹${preview.total})`
                    : `Place Order (₹${preview.total})`}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={actionLoading}
              onClick={handlePreview}
              className="mt-3 w-full rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
            >
              {actionLoading ? "Validating…" : "Preview Order & Safety Check"}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
