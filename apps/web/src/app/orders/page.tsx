"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Package, XCircle } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { apiFetch, getStoredToken, type OrderRecord } from "@/lib/api";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const data = await apiFetch<{ orders: OrderRecord[] }>("/api/orders");
      setOrders(data.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load orders");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/auth?mode=login");
      return;
    }
    void loadOrders();
    const timer = setInterval(() => void loadOrders(), 10000);
    return () => clearInterval(timer);
  }, [router, loadOrders]);

  const handleCancel = async (orderId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled by user via tracking page" }),
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order");
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-stone-900">
            <Package className="h-6 w-6 text-[#ff5a1f]" />
            Your Orders
          </h1>
          <button
            onClick={() => void loadOrders()}
            className="rounded-full border border-stone-200 bg-white px-4 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Refresh
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-stone-500">Loading orders...</p>
        ) : orders.length === 0 ? (
          <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center text-stone-500">
            No orders yet. Start chatting with Genie to place your first order!
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const stepIdx = STEPS.indexOf(order.status);
              const cancellable = ["PLACED", "ACCEPTED", "PREPARING"].includes(order.status);

              return (
                <div
                  key={order.id}
                  className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-stone-900">{order.restaurant.name}</h2>
                      <p className="font-mono text-xs text-stone-500">Order ID: {order.id}</p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                          order.status === "CANCELLED"
                            ? "bg-red-100 text-red-700"
                            : order.status === "DELIVERED"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-[#fff2ed] text-[#e0460f]"
                        }`}
                      >
                        {order.status.replace(/_/g, " ")}
                      </span>
                      <p className="mt-1 flex items-center justify-end gap-1 text-xs text-stone-500">
                        <Clock className="h-3 w-3" /> ETA {order.estimatedDeliveryTime} mins
                      </p>
                    </div>
                  </div>

                  {order.status !== "CANCELLED" && (
                    <div className="mt-5 grid grid-cols-5 gap-1.5">
                      {STEPS.map((step, i) => (
                        <div key={step} className="text-center">
                          <div
                            className={`h-1.5 rounded-full ${
                              i <= stepIdx ? "bg-[#ff5a1f]" : "bg-stone-200"
                            }`}
                          />
                          <span className="mt-1 block text-[10px] font-medium text-stone-500">
                            {step.replace(/_/g, " ")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-4 border-t border-stone-100 pt-3 text-sm text-stone-700">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex justify-between py-0.5">
                        <span>
                          {item.quantity}x {item.dishName}
                        </span>
                        <span>₹{Math.round(item.quantity * item.unitPrice)}</span>
                      </div>
                    ))}
                    <div className="mt-2 flex items-center justify-between font-bold text-stone-900">
                      <span>Total</span>
                      <span>₹{Math.round(order.totalAmount)}</span>
                    </div>
                  </div>

                  {cancellable && (
                    <div className="mt-4 flex justify-end">
                      <button
                        onClick={() => void handleCancel(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-red-200 px-3.5 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel Order
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
