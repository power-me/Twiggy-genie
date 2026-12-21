"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  API_BASE_URL,
  apiFetch,
  getStoredToken,
  type CartView,
  type OrderPreview,
} from "@/lib/api";

interface ToolTrace {
  toolName: string;
  status: "running" | "success" | "error";
  inputSummary: Record<string, unknown>;
  outputSummary?: unknown;
  error?: string;
  durationMs?: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTrace[];
  preview?: OrderPreview | null;
}

export default function GenieChatPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! I'm Twiggy Genie. Tell me what you're craving—spice level, budget, or ETA—and I'll find safe options respecting your diet and allergen profile.",
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [cart, setCart] = useState<CartView | null>(null);
  const [activePreview, setActivePreview] = useState<OrderPreview | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadCart = useCallback(async () => {
    try {
      const data = await apiFetch<CartView>("/api/cart");
      setCart(data);
    } catch {
      // handled on auth check
    }
  }, []);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/auth?mode=login");
      return;
    }
    const qp = new URLSearchParams(window.location.search).get("prompt");
    if (qp) setInput(qp);
    void loadCart();
  }, [router, loadCart]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || streaming) return;
    setInput("");
    setStreaming(true);

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: "user", content: text };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolCalls: [],
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const token = getStoredToken();
      const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.content }));
      const res = await fetch(`${API_BASE_URL}/api/agent/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          message: text,
          history,
          ...(activePreview ? { confirmationId: activePreview.confirmationId } : {}),
          ...(highValueAck ? { highValueConfirmed: true } : {}),
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Chat request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const eventLine = chunk.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) continue;
          const event = eventLine.slice(6).trim();
          const data = JSON.parse(dataLine.slice(5).trim());

          if (event === "text") {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: String(data) } : m))
            );
          } else if (event === "tool_call") {
            const trace = data as ToolTrace;
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const existing = m.toolCalls ?? [];
                const idx = existing.findIndex(
                  (t) => t.toolName === trace.toolName && t.status === "running"
                );
                const next =
                  idx >= 0
                    ? existing.map((t, i) => (i === idx ? trace : t))
                    : [...existing, trace];
                return { ...m, toolCalls: next };
              })
            );
          } else if (event === "preview") {
            const prevObj = data as OrderPreview;
            setActivePreview(prevObj);
            setHighValueAck(false);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, preview: prevObj } : m))
            );
          } else if (event === "order") {
            setActivePreview(null);
            setHighValueAck(false);
          }
        }
      }
      await loadCart();
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: err instanceof Error ? err.message : "Something went wrong." }
            : m
        )
      );
    } finally {
      setStreaming(false);
    }
  };

  const handleQtyChange = async (dishId: string, quantity: number) => {
    setCartBusy(true);
    try {
      const updated = await apiFetch<CartView>(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });
      setCart(updated);
      setActivePreview(null);
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    setCartBusy(true);
    try {
      const preview = await apiFetch<OrderPreview>("/api/orders/preview", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setActivePreview(preview);
      setHighValueAck(false);
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmPlaceOrder = async () => {
    if (!activePreview) return;
    if (activePreview.requiresHighValueConfirmation && !highValueAck) return;
    await sendMessage("Yes, confirm order");
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#fafaf9]">
      <Navbar />

      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 py-5 lg:grid-cols-[1fr_360px] sm:px-6">
        {/* Chat Panel */}
        <section className="flex h-[calc(100vh-110px)] flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#fff2ed] text-[#ff5a1f]">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <h1 className="text-sm font-bold text-stone-900">Genie AI Assistant</h1>
                <p className="text-xs text-stone-500">Uses MCP commerce tools with live guardrails</p>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[#ff5a1f] text-white"
                      : "bg-stone-100 text-stone-800"
                  }`}
                >
                  {m.content || (streaming ? "Thinking..." : "")}
                </div>

                {m.toolCalls && m.toolCalls.length > 0 && (
                  <div className="mt-2 w-full max-w-[85%] space-y-1.5">
                    {m.toolCalls.map((t, idx) => (
                      <div
                        key={`${t.toolName}-${idx}`}
                        className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600"
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 font-mono font-semibold text-stone-800">
                            <Wrench className="h-3 w-3 text-[#ff5a1f]" />
                            {t.toolName}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              t.status === "success"
                                ? "bg-emerald-100 text-emerald-700"
                                : t.status === "error"
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {t.status}
                            {t.durationMs !== undefined ? ` · ${t.durationMs}ms` : ""}
                          </span>
                        </div>
                        {t.error && <p className="mt-1 text-red-600">{t.error}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex items-center gap-2 border-t border-stone-100 p-3.5"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask for something spicy under ₹300, no peanuts..."
              className="flex-1 rounded-full border border-stone-300 bg-stone-50 px-4 py-2.5 text-sm outline-none focus:border-[#ff5a1f] focus:bg-white"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ff5a1f] text-white shadow-sm transition hover:bg-[#e0460f] disabled:opacity-50"
            >
              {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        </section>

        {/* Live Cart & Confirmation Panel */}
        <aside className="flex flex-col gap-4">
          <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-bold text-stone-900">
                <ShoppingBag className="h-4 w-4 text-[#ff5a1f]" />
                Live Cart
              </h2>
              {cart?.estimatedDeliveryMinutes && (
                <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                  <Clock className="h-3 w-3" /> {cart.estimatedDeliveryMinutes} mins
                </span>
              )}
            </div>

            {cart?.constraints && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium capitalize text-stone-700">
                  <ShieldCheck className="h-3 w-3 text-emerald-600" />
                  {cart.constraints.userDiet}
                </span>
                {cart.constraints.userAllergens.map((a) => (
                  <span
                    key={a}
                    className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800"
                  >
                    No {a}
                  </span>
                ))}
              </div>
            )}

            {!cart || cart.items.length === 0 ? (
              <p className="mt-6 text-center text-sm text-stone-400">Your cart is empty.</p>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-xs font-semibold text-stone-500">{cart.restaurant?.name}</p>
                {cart.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-stone-900">{item.name}</p>
                      <p className="text-xs text-stone-500">₹{item.unitPrice} each</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        disabled={cartBusy}
                        onClick={() => void handleQtyChange(item.dishId, item.quantity - 1)}
                        className="rounded-full border border-stone-200 bg-white p-1 text-stone-600 hover:bg-stone-100"
                      >
                        {item.quantity === 1 ? <Trash2 className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                      </button>
                      <span className="w-5 text-center text-xs font-semibold">{item.quantity}</span>
                      <button
                        disabled={cartBusy}
                        onClick={() => void handleQtyChange(item.dishId, item.quantity + 1)}
                        className="rounded-full border border-stone-200 bg-white p-1 text-stone-600 hover:bg-stone-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}

                <div className="border-t border-stone-100 pt-3">
                  <div className="flex justify-between text-sm font-bold text-stone-900">
                    <span>Total</span>
                    <span>₹{Math.round(cart.totalAmount)}</span>
                  </div>
                  <button
                    disabled={cartBusy}
                    onClick={() => void handlePreviewOrder()}
                    className="mt-3 w-full rounded-full bg-stone-900 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-60"
                  >
                    Preview Order
                  </button>
                </div>
              </div>
            )}
          </div>

          {activePreview && (
            <div className="rounded-3xl border border-orange-200 bg-[#fff2ed] p-5 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-[#e0460f]">
                <CheckCircle2 className="h-4 w-4" />
                Order Confirmation Required
              </div>
              <p className="mt-1.5 text-xs text-stone-700">
                {activePreview.restaurant.name} · ₹{Math.round(activePreview.totalAmount)} · ETA{" "}
                {activePreview.estimatedDeliveryMinutes} mins
              </p>
              <p className="mt-1 font-mono text-[10px] text-stone-500">
                Ref: {activePreview.confirmationId.slice(0, 18)}…
              </p>

              {activePreview.requiresHighValueConfirmation && (
                <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={highValueAck}
                    onChange={(e) => setHighValueAck(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                    {activePreview.highValueMessage}
                  </span>
                </label>
              )}

              <button
                onClick={() => void handleConfirmPlaceOrder()}
                disabled={
                  streaming || (activePreview.requiresHighValueConfirmation && !highValueAck)
                }
                className="mt-3 w-full rounded-full bg-[#ff5a1f] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#e0460f] disabled:opacity-50"
              >
                Confirm & Place Order
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
