"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Package, Sparkles, User } from "lucide-react";
import { setStoredToken } from "@/lib/api";

export function Navbar({ authenticated = true }: { authenticated?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = () => {
    setStoredToken(null);
    router.push("/auth");
  };

  const navLink = (href: string, label: string, Icon: React.ComponentType<{ className?: string }>) => {
    const active = pathname === href;
    return (
      <Link
        href={href}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition ${
          active
            ? "bg-[#fff2ed] text-[#e0460f]"
            : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
        }`}
      >
        <Icon className="h-4 w-4" />
        <span className="hidden sm:inline">{label}</span>
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-bold text-stone-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ff5a1f] text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </span>
          <span className="text-lg tracking-tight">
            Twiggy <span className="text-[#ff5a1f]">Genie</span>
          </span>
        </Link>

        {authenticated ? (
          <nav className="flex items-center gap-1 sm:gap-2">
            {navLink("/genie", "Genie Chat", Sparkles)}
            {navLink("/orders", "Orders", Package)}
            {navLink("/profile", "Profile", User)}
            <button
              onClick={handleLogout}
              className="ml-1 flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-stone-500 transition hover:bg-red-50 hover:text-red-600"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </nav>
        ) : (
          <div className="flex items-center gap-2">
            <Link
              href="/auth?mode=login"
              className="rounded-full px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Log in
            </Link>
            <Link
              href="/auth?mode=register"
              className="rounded-full bg-[#ff5a1f] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#e0460f]"
            >
              Get Started
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
