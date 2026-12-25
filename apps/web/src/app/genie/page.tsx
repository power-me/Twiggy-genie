"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Mic,
  MicOff,
  Minus,
  Package,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  API_BASE_URL,
  apiFetch,
  getStoredToken,
  type CartView,
  type OrderPreview,
  type OrderRecord,
} from "@/lib/api";

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

function getTimeBasedSuggestions(): { label: string; prompts: string[] } {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) {
    return {
      label: "Good morning! Breakfast picks",
      prompts: [
        "Find a South Indian breakfast under ₹250",
        "₹200 ke andar dosa order karo",
        "Show me light healthy options",
      ],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      label: "Lunchtime picks",
      prompts: [
        "Find biryani under ₹350 that arrives in 30 mins",
        "₹300 ke andar spicy vegetarian lunch dikhao",
        "Show me Jain-friendly options",
      ],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      label: "Evening snack cravings",
      prompts: [
        "Find street food snacks under ₹200",
        "Desserts under ₹150 with no tree nuts",
        "Halka snack dikhao 25 min mein",
      ],
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      label: "Dinner recommendations",
      prompts: [
        "Find something spicy under ₹300, no peanuts",
        "₹350 ke andar paneer dish dikhao",
        "Light dinner under ₹300",
      ],
    };
  }
  return {
    label: "Late-night cravings",
    prompts: [
      "Fastest open restaurant under ₹300",
      "Spicy food in 25 minutes",
      "Something sweet under ₹200",
    ],
  };
}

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

function renderMessageText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-stone-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="rounded bg-stone-200/80 px-1 py-0.5 font-mono text-[11px] text-stone-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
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
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [timePicks, setTimePicks] = useState<{ label: string; prompts: string[] } | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTimePicks(getTimeBasedSuggestions());
  }, []);

  // Poll live order status when an order is active in chat
  useEffect(() => {
    if (!activeOrder || activeOrder.status === "DELIVERED" || activeOrder.status === "CANCELLED") {
      return;
    }
    const timer = setInterval(() => {
      void apiFetch<OrderRecord>(`/api/orders/${activeOrder.id}`)
        .then((updated) => setActiveOrder(updated))
        .catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [activeOrder]);

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void }; webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void } }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void } }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v_${Date.now()}`,
          role: "assistant",
          content: "Voice input requires a browser supporting the free Web Speech API (Chrome, Edge, or Safari).",
        },
      ]);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const pickDesiHindiVoice = (): SpeechSynthesisVoice | null => {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    // 1. Prefer native Hindi (hi-IN) voices for authentic desi accent
    const preferredNames = [
      "google हिन्दी",
      "google hindi",
      "swara",
      "madhur",
      "lekha",
      "heera",
      "neerja",
      "prabhat",
      "rishi",
      "veena",
      "google english (india)",
    ];
    for (const name of preferredNames) {
      const match = voices.find((v) => v.name.toLowerCase().includes(name));
      if (match) return match;
    }
    return (
      voices.find((v) => v.lang.toLowerCase() === "hi-in") ??
      voices.find((v) => v.lang.toLowerCase().startsWith("hi")) ??
      voices.find((v) => v.lang.toLowerCase() === "en-in") ??
      null
    );
  };

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    // Trigger async voice list loading in Chrome/Safari
    window.speechSynthesis.getVoices();
    const onVoicesChanged = () => {
      window.speechSynthesis.getVoices();
    };
    window.speechSynthesis.addEventListener?.("voiceschanged", onVoicesChanged);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", onVoicesChanged);
    };
  }, []);

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*`#]/g, "").slice(0, 350);
    const utter = new SpeechSynthesisUtterance(clean);
    const desiVoice = pickDesiHindiVoice();
    if (desiVoice) {
      utter.voice = desiVoice;
      utter.lang = desiVoice.lang;
    } else {
      utter.lang = "hi-IN";
    }
    utter.rate = 0.95;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  };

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
            const replyText = String(data);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: replyText } : m))
            );
            speakText(replyText);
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
            setActiveOrder(data as OrderRecord);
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
                <p className="text-xs text-stone-500">English & Hinglish · Voice · MCP guardrails</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSpeakReplies((v) => !v)}
              className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                speakReplies
                  ? "bg-[#fff2ed] text-[#e0460f]"
                  : "bg-stone-100 text-stone-500 hover:bg-stone-200"
              }`}
              title="Toggle free browser voice replies"
            >
              {speakReplies ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{speakReplies ? "Voice On" : "Voice Off"}</span>
            </button>
          </div>

          {timePicks && messages.length <= 2 && (
            <div className="border-b border-stone-100 bg-stone-50/70 px-5 py-2.5">
              <p className="mb-1.5 text-[11px] font-semibold text-stone-500">{timePicks.label}</p>
              <div className="flex flex-wrap gap-1.5">
                {timePicks.prompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => void sendMessage(p)}
                    className="rounded-full border border-orange-200 bg-white px-3 py-1 text-xs text-stone-700 transition hover:bg-[#fff2ed] hover:text-[#e0460f]"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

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
                  {m.content
                    ? m.role === "assistant"
                      ? renderMessageText(m.content)
                      : m.content
                    : streaming
                      ? "Thinking..."
                      : ""}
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
            <button
              type="button"
              onClick={toggleVoiceInput}
              disabled={streaming}
              title={listening ? "Stop voice input" : "Speak in English or Hinglish"}
              className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${
                listening
                  ? "animate-pulse border-red-400 bg-red-50 text-red-600"
                  : "border-stone-300 bg-white text-stone-600 hover:bg-stone-100"
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English or Hinglish (e.g. ₹300 ke andar spicy veg)..."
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

          {activeOrder && (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                  <Package className="h-4 w-4 text-emerald-600" />
                  Live Order Tracking
                </h3>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  {activeOrder.status.replace(/_/g, " ")}
                </span>
              </div>
              <p className="mt-1 text-xs text-emerald-800">
                {activeOrder.restaurant.name} · ETA {activeOrder.estimatedDeliveryTime} mins
              </p>
              <div className="mt-3 grid grid-cols-5 gap-1">
                {ORDER_STEPS.map((step, i) => (
                  <div
                    key={step}
                    className={`h-1.5 rounded-full ${
                      i <= ORDER_STEPS.indexOf(activeOrder.status) ? "bg-emerald-600" : "bg-emerald-200"
                    }`}
                    title={step.replace(/_/g, " ")}
                  />
                ))}
              </div>
              <p className="mt-1.5 font-mono text-[10px] text-emerald-700">ID: {activeOrder.id}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
