"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Save, User } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { apiFetch, getStoredToken, type UserProfile } from "@/lib/api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGEN_OPTIONS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<Array<{ id: string; preference: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/auth?mode=login");
      return;
    }
    void apiFetch<{
      user: UserProfile;
      preferences: Array<{ id: string; preference: string }>;
    }>("/api/profile").then((res) => {
      setProfile(res.user);
      setPreferences(res.preferences);
    });
  }, [router]);

  const toggleAllergen = (a: string) => {
    if (!profile) return;
    setProfile({
      ...profile,
      allergens: profile.allergens.includes(a)
        ? profile.allergens.filter((x) => x !== a)
        : [...profile.allergens, a],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSaved(false);
    try {
      const res = await apiFetch<{ user: UserProfile }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: profile.name,
          city: profile.city,
          address: profile.address,
          diet: profile.diet,
          allergens: profile.allergens,
          defaultBudget: Number(profile.defaultBudget),
        }),
      });
      setProfile(res.user);
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <Navbar />
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <h1 className="mb-6 flex items-center gap-2 text-2xl font-bold text-stone-900">
          <User className="h-6 w-6 text-[#ff5a1f]" />
          Profile & Safety Preferences
        </h1>

        {!profile ? (
          <p className="text-sm text-stone-500">Loading profile...</p>
        ) : (
          <form
            onSubmit={handleSave}
            className="space-y-5 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">Name</label>
              <input
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#ff5a1f]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">City</label>
                <select
                  value={profile.city}
                  onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-[#ff5a1f]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">Diet</label>
                <select
                  value={profile.diet}
                  onChange={(e) =>
                    setProfile({ ...profile, diet: e.target.value as UserProfile["diet"] })
                  }
                  className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-[#ff5a1f]"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">Delivery Address</label>
              <input
                value={profile.address}
                onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#ff5a1f]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">Default Budget (₹)</label>
              <input
                type="number"
                value={profile.defaultBudget}
                onChange={(e) =>
                  setProfile({ ...profile, defaultBudget: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#ff5a1f]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-stone-600">
                Registered Allergens (enforced strictly in backend)
              </label>
              <div className="flex flex-wrap gap-2">
                {ALLERGEN_OPTIONS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
                      profile.allergens.includes(a)
                        ? "border-[#ff5a1f] bg-[#fff2ed] text-[#e0460f]"
                        : "border-stone-200 bg-stone-50 text-stone-600"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-emerald-700">{saved ? "Profile saved!" : ""}</span>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-full bg-[#ff5a1f] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#e0460f] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        )}

        {preferences.length > 0 && (
          <section className="mt-6 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-stone-900">Preference Memory (from past orders)</h2>
            <ul className="space-y-2 text-xs text-stone-600">
              {preferences.map((p) => (
                <li key={p.id} className="rounded-xl bg-stone-50 px-3 py-2">
                  {p.preference}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
