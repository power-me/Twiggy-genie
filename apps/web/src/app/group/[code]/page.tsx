"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Check, Copy, Plus, Users } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { API_BASE_URL } from "@/lib/api";

interface GroupDish {
  id: string;
  name: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
}

interface GroupOrderView {
  shareCode: string;
  title: string;
  status: string;
  totalAmount: number;
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    isOpen: boolean;
    dishes: GroupDish[];
  } | null;
  items: Array<{
    id: string;
    contributorName: string;
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }>;
}

export default function GroupOrderPage() {
  const { code } = useParams<{ code: string }>();
  const [group, setGroup] = useState<GroupOrderView | null>(null);
  const [name, setName] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/group-orders/${code}`);
      if (!res.ok) throw new Error("Group order not found.");
      setGroup((await res.json()) as GroupOrderView);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load group order.");
    }
  }, [code]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 8000);
    return () => clearInterval(t);
  }, [load]);

  const addDish = async (dishId: string) => {
    if (!name.trim()) {
      setError("Enter your name first so everyone knows who added this dish.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/group-orders/${code}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contributorName: name.trim(), dishId, quantity: 1 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Could not add dish.");
      setGroup(data as GroupOrderView);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add dish.");
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <Navbar authenticated={false} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {!group ? (
          <p className="text-sm text-stone-500">{error ?? "Loading group order..."}</p>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#ff5a1f]">
                  <Users className="h-4 w-4" /> Shared Group Order
                </div>
                <h1 className="mt-1 text-2xl font-bold text-stone-900">{group.title}</h1>
                <p className="text-sm text-stone-500">
                  {group.restaurant?.name} · {group.restaurant?.city} · {group.items.length} items · ₹{Math.round(group.totalAmount)}
                </p>
              </div>
              <button
                onClick={() => void copyLink()}
                className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Link Copied!" : "Copy Share Link"}
              </button>
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
              <label className="mb-1.5 block text-xs font-semibold text-stone-600">Your Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya"
                className="w-full max-w-xs rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-[#ff5a1f]"
              />
              {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
            </div>

            <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
              <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
                <h2 className="mb-3 font-bold text-stone-900">Menu</h2>
                <div className="space-y-2.5">
                  {group.restaurant?.dishes.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 p-3"
                    >
                      <div>
                        <p className="text-sm font-medium text-stone-900">{d.name}</p>
                        <p className="text-xs text-stone-500">
                          ₹{d.price} · {d.vegType}
                          {d.jainFriendly ? " · Jain" : ""} · Spice {d.spiceLevel}/5
                        </p>
                      </div>
                      <button
                        disabled={busy}
                        onClick={() => void addDish(d.id)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#ff5a1f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e0460f] disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
                <h2 className="mb-3 font-bold text-stone-900">Shared Cart</h2>
                {group.items.length === 0 ? (
                  <p className="text-sm text-stone-400">No items added yet.</p>
                ) : (
                  <div className="space-y-2">
                    {group.items.map((item) => (
                      <div key={item.id} className="flex justify-between rounded-xl bg-stone-50 px-3 py-2 text-xs">
                        <div>
                          <p className="font-semibold text-stone-900">
                            {item.quantity}x {item.dishName}
                          </p>
                          <p className="text-stone-500">Added by {item.contributorName}</p>
                        </div>
                        <span className="font-semibold text-stone-900">₹{Math.round(item.subtotal)}</span>
                      </div>
                    ))}
                    <div className="border-t border-stone-100 pt-2 flex justify-between text-sm font-bold text-stone-900">
                      <span>Total</span>
                      <span>₹{Math.round(group.totalAmount)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
