import Link from "next/link";
import { ArrowRight, Lock, ShieldCheck, Sparkles, Terminal, Utensils } from "lucide-react";
import { Navbar } from "@/components/Navbar";

export default function LandingPage() {
  const examples = [
    "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.",
    "Find a light Jain dinner under ₹400 in Mumbai.",
    "Show me desserts under ₹150 with no tree nuts.",
  ];

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <Navbar authenticated={false} />

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-16 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-[#fff2ed] px-4 py-1.5 text-xs font-semibold text-[#e0460f]">
            <Sparkles className="h-3.5 w-3.5" />
            Powered by Model Context Protocol (MCP)
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight text-stone-900 sm:text-6xl">
            Order food safely with <span className="text-[#ff5a1f]">Twiggy Genie</span>
          </h1>
          <p className="mt-5 text-lg text-stone-600">
            Talk naturally to order from 120 restaurants and 3,000 dishes—inside our web app or
            directly from Claude, Cursor, and MCP-compatible assistants. Every allergen, diet,
            budget, and confirmation check is enforced in backend code.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/auth?mode=register"
              className="inline-flex items-center gap-2 rounded-full bg-[#ff5a1f] px-7 py-3.5 text-base font-semibold text-white shadow-md transition hover:bg-[#e0460f]"
            >
              Start Ordering <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/auth?mode=login"
              className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-7 py-3.5 text-base font-semibold text-stone-800 transition hover:bg-stone-50"
            >
              Sign In
            </Link>
          </div>
        </div>

        <div className="mx-auto mt-12 max-w-3xl rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-400">
            Try asking Genie
          </p>
          <div className="grid gap-2.5">
            {examples.map((prompt) => (
              <Link
                key={prompt}
                href={`/genie?prompt=${encodeURIComponent(prompt)}`}
                className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 px-4 py-3 text-sm text-stone-700 transition hover:border-orange-200 hover:bg-[#fff2ed]"
              >
                <span>&ldquo;{prompt}&rdquo;</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#ff5a1f]" />
              </Link>
            ))}
          </div>
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: ShieldCheck,
              title: "Code-Level Guardrails",
              desc: "Strict veg, Jain, eggetarian & allergen enforcement plus fail-closed metadata checks.",
            },
            {
              icon: Lock,
              title: "Secure Confirmation",
              desc: "Single-use, expiring, user-specific confirmation IDs bound to exact cart snapshots.",
            },
            {
              icon: Terminal,
              title: "Remote MCP Server",
              desc: "Streamable HTTP endpoint with Bearer auth exposing all 8 standard ordering tools.",
            },
            {
              icon: Utensils,
              title: "Live Order Tracking",
              desc: "Deterministic ETA calculation and lifecycle simulator from Placed to Delivered.",
            },
          ].map((feat) => (
            <div
              key={feat.title}
              className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
            >
              <feat.icon className="mb-3 h-6 w-6 text-[#ff5a1f]" />
              <h3 className="font-semibold text-stone-900">{feat.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{feat.desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
