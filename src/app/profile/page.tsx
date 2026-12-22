"use client";

import { useCallback, useEffect, useState } from "react";
import { TopNav } from "@/components/top-nav";
import { authClient } from "@/lib/auth-client";
import { KeyRound, Trash2, Copy, Check, Save, Loader2 } from "lucide-react";

const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
];
const DIETS = ["veg", "eggetarian", "jain", "nonveg"] as const;
const KNOWN_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

interface TokenRow {
  id: string;
  name: string;
  tokenPrefix: string;
  revokedAt: string | null;
  createdAt: string;
}

export default function ProfilePage() {
  const { data: session } = authClient.useSession();

  const [city, setCity] = useState("Bengaluru");
  const [addressLabel, setAddressLabel] = useState("City Center");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [customAllergen, setCustomAllergen] = useState("");
  const [defaultBudget, setDefaultBudget] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [tokenName, setTokenName] = useState("MCP Inspector");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadData = useCallback(async () => {
    const [pRes, tRes] = await Promise.all([
      fetch("/api/profile"),
      fetch("/api/tokens"),
    ]);
    if (pRes.ok) {
      const pData = await pRes.json();
      if (pData.profile) {
        setCity(pData.profile.city);
        setAddressLabel(pData.profile.addressLabel);
        setDiet(pData.profile.diet);
        setAllergens(pData.profile.allergens ?? []);
        setDefaultBudget(
          pData.profile.defaultBudget ? String(pData.profile.defaultBudget) : "",
        );
      }
    }
    if (tRes.ok) {
      const tData = await tRes.json();
      setTokens((tData.tokens ?? []) as TokenRow[]);
    }
  }, []);

  useEffect(() => {
    if (session?.user) {
      void loadData();
    }
  }, [session?.user, loadData]);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    const extras = customAllergen
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          addressLabel,
          diet,
          allergens: [...new Set([...allergens, ...extras])],
          defaultBudget: defaultBudget ? Number(defaultBudget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data?.error?.message ?? "Failed to save profile.");
        return;
      }
      setCustomAllergen("");
      setAllergens(data.profile.allergens ?? []);
      setNotice("Profile saved.");
    } finally {
      setSaving(false);
    }
  }

  async function createToken() {
    setNewToken(null);
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: tokenName }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewToken(data.token as string);
      await loadData();
    }
  }

  async function revokeToken(id: string) {
    await fetch("/api/tokens", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadData();
  }

  function copyToken(val: string) {
    void navigator.clipboard.writeText(val);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="min-h-screen bg-[#090d14]">
      <TopNav userEmail={session?.user?.email} />
      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-6 lg:grid-cols-2">
        <form
          onSubmit={saveProfile}
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
        >
          <h1 className="text-lg font-semibold text-white">Safety Profile</h1>
          <p className="text-xs text-slate-400">
            Allergens are hard-blocked with zero override. Default budget warns
            without blocking.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-300">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Diet</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number])}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Delivery Address Label
            </label>
            <input
              value={addressLabel}
              onChange={(e) => setAddressLabel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Soft Default Budget (₹, optional)
            </label>
            <input
              type="number"
              min={1}
              value={defaultBudget}
              onChange={(e) => setDefaultBudget(e.target.value)}
              placeholder="e.g. 400"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <div className="mb-2 text-xs text-slate-300">Blocked Allergens</div>
            <div className="flex flex-wrap gap-2">
              {KNOWN_ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      active
                        ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"
                    }`}
                  >
                    {a}
                  </button>
                );
              })}
            </div>
            <input
              value={customAllergen}
              onChange={(e) => setCustomAllergen(e.target.value)}
              placeholder="Extra allergy terms (comma-separated, e.g. sesame)"
              className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>

          {notice && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={saving || !session?.user}
            className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save Profile
          </button>
        </form>

        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <KeyRound className="h-4 w-4 text-amber-400" />
            Personal MCP Tokens
          </h2>
          <p className="text-xs text-slate-400">
            Tokens are stored hashed (SHA-256) and authenticate Claude, Cursor,
            or MCP Inspector against <code>/mcp</code>.
          </p>

          <div className="flex gap-2">
            <input
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Token label"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="button"
              disabled={!session?.user}
              onClick={() => void createToken()}
              className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              Generate
            </button>
          </div>

          {newToken && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
              <div className="mb-1 font-semibold text-emerald-300">
                Copy now (shown once):
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded bg-slate-950 p-1.5 text-emerald-200">
                  {newToken}
                </code>
                <button
                  type="button"
                  onClick={() => copyToken(newToken)}
                  className="rounded border border-slate-700 p-1.5 text-slate-200 hover:bg-slate-800"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          )}

          <ul className="space-y-2 text-xs">
            {tokens.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
              >
                <div>
                  <div className="font-medium text-slate-100">{t.name}</div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {t.tokenPrefix}…{" "}
                    {t.revokedAt ? (
                      <span className="text-rose-400">(revoked)</span>
                    ) : (
                      <span className="text-emerald-400">(active)</span>
                    )}
                  </div>
                </div>
                {!t.revokedAt && (
                  <button
                    type="button"
                    onClick={() => void revokeToken(t.id)}
                    className="rounded p-1 text-slate-400 hover:text-rose-300"
                    title="Revoke token"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-300">
            <div className="mb-1 font-semibold text-slate-200">
              Cursor / Claude Desktop MCP config
            </div>
            <pre className="overflow-x-auto font-mono text-amber-300">{`{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-app>.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}`}</pre>
          </div>
        </section>
      </main>
    </div>
  );
}
