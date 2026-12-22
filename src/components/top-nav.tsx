"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Sparkles, ShoppingBag, User, LogIn, LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export function TopNav({ userEmail }: { userEmail?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();

  const navItem = (href: string, label: string, Icon: typeof Sparkles) => {
    const active = pathname === href;
    return (
      <Link
        href={href}
        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
          active
            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
            : "text-slate-300 hover:bg-slate-800 hover:text-white border border-transparent"
        }`}
      >
        <Icon className="h-4 w-4" />
        <span>{label}</span>
      </Link>
    );
  };

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/auth");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d14]/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 font-semibold text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-600 text-slate-950 font-bold">
              T
            </span>
            <span>Twiggy Genie</span>
          </Link>
          <nav className="hidden sm:flex items-center gap-1">
            {navItem("/", "Chat", Sparkles)}
            {navItem("/orders", "Orders", ShoppingBag)}
            {navItem("/profile", "Profile & MCP", User)}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {userEmail ? (
            <>
              <span className="hidden md:inline text-xs text-slate-400">
                {userEmail}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </>
          ) : (
            <Link
              href="/auth"
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
