import { useState, useEffect } from "react";
import { useUser } from "@clerk/react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { LogOut, Eye, EyeOff, Check } from "lucide-react";
import { useClerk } from "@clerk/react";

// ── Option lists (shared with wardrobe editor) ────────────────────────────────

const STYLE_OPTIONS = [
  "Minimalist", "Classic", "Bohemian", "Streetwear", "Romantic",
  "Preppy", "Edgy", "Sporty", "Business", "Resort",
];

const OCCASION_OPTIONS = [
  "Work / Office", "Casual", "Evening", "Weekend",
  "Outdoor / Active", "Travel", "Formal Events", "Dates",
];

const COLOR_OPTIONS = [
  "black", "white", "grey", "cream", "beige", "brown", "camel", "navy",
  "blue", "light blue", "red", "burgundy", "green", "olive", "khaki",
  "yellow", "orange", "coral", "pink", "lilac", "purple", "teal", "gold",
];

function TagPicker({
  label,
  options,
  selected,
  onChange,
  columns = 3,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (v: string[]) => void;
  columns?: number;
}) {
  const toggle = (opt: string) =>
    onChange(selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt]);

  return (
    <div className="space-y-2">
      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</Label>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {options.map((opt) => {
          const active = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => toggle(opt)}
              className={`py-1.5 px-2 text-[10px] uppercase tracking-wide border transition-colors text-center ${
                active
                  ? "bg-foreground text-background border-foreground"
                  : "bg-card border-border text-muted-foreground hover:border-foreground"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Preferences form ──────────────────────────────────────────────────────────

interface Prefs {
  stylePersonality: string[];
  occasions: string[];
  preferredColors: string[];
  avoidColors: string[];
  fitNotes: string;
}

function PreferencesTab({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useState<Prefs>({
    stylePersonality: [],
    occasions: [],
    preferredColors: [],
    avoidColors: [],
    fitNotes: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/preferences")
      .then((r) => r.json())
      .then((data) => {
        setPrefs({
          stylePersonality: data.stylePersonality ?? [],
          occasions: data.occasions ?? [],
          preferredColors: data.preferredColors ?? [],
          avoidColors: data.avoidColors ?? [],
          fitNotes: data.fitNotes ?? "",
        });
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const set = <K extends keyof Prefs>(key: K, val: Prefs[K]) =>
    setPrefs((p) => ({ ...p, [key]: val }));

  const handleSave = async () => {
    setSaving(true);
    try {
      await fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground animate-pulse">
        Loading preferences…
      </div>
    );
  }

  return (
    <div className="space-y-7 pb-6">
      <p className="text-sm text-muted-foreground leading-relaxed">
        These preferences guide your AI stylist when generating outfit ideas.
      </p>

      <TagPicker
        label="My style"
        options={STYLE_OPTIONS}
        selected={prefs.stylePersonality}
        onChange={(v) => set("stylePersonality", v)}
        columns={3}
      />

      <TagPicker
        label="I dress for"
        options={OCCASION_OPTIONS}
        selected={prefs.occasions}
        onChange={(v) => set("occasions", v)}
        columns={2}
      />

      <TagPicker
        label="Colours I love"
        options={COLOR_OPTIONS}
        selected={prefs.preferredColors}
        onChange={(v) => set("preferredColors", v)}
        columns={4}
      />

      <TagPicker
        label="Colours I avoid"
        options={COLOR_OPTIONS}
        selected={prefs.avoidColors}
        onChange={(v) => set("avoidColors", v)}
        columns={4}
      />

      <div className="space-y-1.5">
        <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Fit notes (optional)
        </Label>
        <Textarea
          className="rounded-none border-border resize-none min-h-[80px] text-sm"
          placeholder="e.g. I prefer high-waisted bottoms, wide-leg trousers, oversized tops…"
          value={prefs.fitNotes}
          onChange={(e) => set("fitNotes", e.target.value)}
        />
      </div>

      <Button
        className="w-full h-11 rounded-none bg-foreground text-background hover:bg-foreground/90"
        onClick={handleSave}
        disabled={saving}
      >
        {saved ? (
          <><Check className="w-4 h-4 mr-2" /> Saved</>
        ) : saving ? (
          "Saving…"
        ) : (
          "Save preferences"
        )}
      </Button>
    </div>
  );
}

// ── Password change form ──────────────────────────────────────────────────────

function AccountTab() {
  const { user } = useUser();
  const { signOut } = useClerk();

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (next !== confirm) {
      setError("New passwords do not match.");
      return;
    }
    if (next.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      await user?.updatePassword({ currentPassword: current, newPassword: next });
      setSuccess(true);
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err: any) {
      setError(err?.errors?.[0]?.longMessage ?? err?.message ?? "Password change failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 pb-6">
      {/* Profile info */}
      <div className="flex items-center gap-4 p-4 border border-border bg-card">
        <div className="w-12 h-12 rounded-full bg-secondary overflow-hidden shrink-0">
          {user?.imageUrl ? (
            <img src={user.imageUrl} alt="Profile" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center font-serif text-xl text-muted-foreground">
              {user?.firstName?.charAt(0) ?? "U"}
            </div>
          )}
        </div>
        <div>
          <p className="font-medium text-foreground">
            {[user?.firstName, user?.lastName].filter(Boolean).join(" ") || "User"}
          </p>
          <p className="text-sm text-muted-foreground">
            {user?.primaryEmailAddress?.emailAddress}
          </p>
        </div>
      </div>

      {/* Change password */}
      <form onSubmit={handleChangePassword} className="space-y-4">
        <h3 className="text-sm font-medium text-foreground border-b border-border pb-2">
          Change password
        </h3>

        <div className="space-y-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Current password
          </Label>
          <div className="relative">
            <Input
              type={showCurrent ? "text" : "password"}
              className="rounded-none border-border h-10 pr-10"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setShowCurrent((s) => !s)}
            >
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            New password
          </Label>
          <div className="relative">
            <Input
              type={showNext ? "text" : "password"}
              className="rounded-none border-border h-10 pr-10"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              required
              autoComplete="new-password"
            />
            <button
              type="button"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setShowNext((s) => !s)}
            >
              {showNext ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Confirm new password
          </Label>
          <Input
            type="password"
            className="rounded-none border-border h-10"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            autoComplete="new-password"
          />
        </div>

        {error && (
          <p className="text-sm text-destructive border border-destructive/30 bg-destructive/5 px-3 py-2">
            {error}
          </p>
        )}
        {success && (
          <p className="text-sm text-green-700 border border-green-300 bg-green-50 px-3 py-2 flex items-center gap-2">
            <Check className="w-4 h-4" /> Password updated successfully.
          </p>
        )}

        <Button
          type="submit"
          className="w-full h-11 rounded-none bg-foreground text-background hover:bg-foreground/90"
          disabled={saving || !current || !next || !confirm}
        >
          {saving ? "Updating…" : "Update password"}
        </Button>
      </form>

      {/* Sign out */}
      <div className="border-t border-border pt-6">
        <Button
          variant="ghost"
          className="w-full h-11 rounded-none text-muted-foreground hover:text-foreground hover:bg-secondary"
          onClick={() => signOut({ redirectUrl: "/" })}
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sign out
        </Button>
      </div>
    </div>
  );
}

// ── Main sheet ────────────────────────────────────────────────────────────────

export function UserProfileSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md rounded-none border-l border-border bg-background p-0 flex flex-col"
      >
        <SheetHeader className="px-6 pt-6 pb-4 border-b border-border shrink-0">
          <SheetTitle className="font-serif text-xl font-normal text-foreground">
            Profile
          </SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          <Tabs defaultValue="preferences" className="flex flex-col h-full">
            <div className="px-6 pt-4 pb-0 shrink-0">
              <TabsList className="w-full grid grid-cols-2 h-11 bg-secondary/50 rounded-none p-1">
                <TabsTrigger
                  value="preferences"
                  className="rounded-none data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground text-muted-foreground font-medium"
                >
                  Preferences
                </TabsTrigger>
                <TabsTrigger
                  value="account"
                  className="rounded-none data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground text-muted-foreground font-medium"
                >
                  Account
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="preferences" className="flex-1 px-6 pt-6 mt-0">
              <PreferencesTab onClose={() => onOpenChange(false)} />
            </TabsContent>

            <TabsContent value="account" className="flex-1 px-6 pt-6 mt-0">
              <AccountTab />
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}
