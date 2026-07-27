import { useState, useEffect } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  WardrobeItem,
  WardrobeItemInputCategory,
  useDeleteWardrobeItem,
  useUpdateWardrobeItem,
  useMatchPiece,
  useReprocessWardrobeImage,
  OutfitSuggestion,
} from "@workspace/api-client-react";
import { X, Trash2, Edit2, Sparkles, Check, RefreshCw, AlertTriangle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getListWardrobeItemsQueryKey, getGetWardrobeStatsQueryKey } from "@workspace/api-client-react";

// ── Option lists ─────────────────────────────────────────────────────────────

const COLOR_OPTIONS = [
  "black", "white", "grey", "cream", "beige", "brown", "camel", "navy",
  "blue", "light blue", "red", "burgundy", "wine", "green", "olive",
  "khaki", "yellow", "orange", "coral", "pink", "lilac", "purple",
  "teal", "mint", "gold", "silver",
];

const SILHOUETTE_OPTIONS = [
  "oversized", "relaxed", "regular", "slim", "tailored", "fitted",
  "boxy", "flared", "straight", "cropped",
];

const MATERIAL_OPTIONS = [
  "cotton", "linen", "silk", "wool", "cashmere", "polyester", "nylon",
  "denim", "leather", "suede", "velvet", "satin", "jersey", "knit",
  "tweed", "viscose", "blend",
];

const SLEEVE_OPTIONS = [
  "sleeveless", "cap", "short", "3/4", "long", "extra long",
];

const NECKLINE_OPTIONS = [
  "crew", "v-neck", "scoop", "square", "off-shoulder", "turtleneck",
  "mock-neck", "collared", "boat", "halter", "strapless", "deep-v", "keyhole",
];

const STYLE_TAG_OPTIONS = [
  "casual", "formal", "business", "business casual", "streetwear", "bohemian",
  "minimalist", "classic", "sporty", "romantic", "edgy", "preppy", "vintage",
  "workwear", "loungewear", "party", "evening", "resort",
];

const SEASON_OPTIONS = ["spring", "summer", "fall", "winter"];
const WARMTH_LABELS = ["", "Very Light", "Light", "Medium", "Warm", "Very Warm"];

// ── Small helpers ─────────────────────────────────────────────────────────────

/** Single-value native select */
function SelectField({
  label,
  value,
  options,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </Label>
      <select
        className="w-full h-9 px-3 bg-card border border-border text-sm text-foreground rounded-none focus:outline-none focus:ring-1 focus:ring-foreground appearance-none"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Multi-select tag grid */
function TagMultiSelect({
  label,
  selected,
  options,
  onChange,
  columns = 4,
}: {
  label: string;
  selected: string[];
  options: string[];
  onChange: (v: string[]) => void;
  columns?: number;
}) {
  const toggle = (opt: string) => {
    onChange(
      selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt],
    );
  };
  return (
    <div className="space-y-2">
      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </Label>
      <div className={`grid gap-1.5`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {options.map((opt) => {
          const active = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => toggle(opt)}
              className={`py-1.5 px-2 text-[10px] uppercase tracking-wide border transition-colors truncate ${
                active
                  ? "bg-foreground text-background border-foreground"
                  : "bg-card border-border text-muted-foreground hover:border-foreground"
              }`}
              title={opt}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── State types ───────────────────────────────────────────────────────────────

interface EditForm {
  category: string;
  colors: string[];
  silhouette: string;
  sleeveLength: string;
  neckline: string;
  material: string;
  seasons: string[];
  warmthLevel: number | null;
  styleDescriptors: string[];
}

function toEditForm(item: WardrobeItem): EditForm {
  return {
    category: item.category ?? "",
    colors: item.colors ?? [],
    silhouette: item.silhouette ?? "",
    sleeveLength: item.sleeveLength ?? "",
    neckline: item.neckline ?? "",
    material: item.material ?? "",
    seasons: item.seasons ?? [],
    warmthLevel: item.warmthLevel ?? null,
    styleDescriptors: item.styleDescriptors ?? [],
  };
}

// ── Main component ────────────────────────────────────────────────────────────

export function WardrobeItemDetail({
  item,
  open,
  onOpenChange,
}: {
  item: WardrobeItem | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const deleteMutation = useDeleteWardrobeItem();
  const updateMutation = useUpdateWardrobeItem();
  const matchMutation = useMatchPiece();
  const reprocessMutation = useReprocessWardrobeImage();
  const qc = useQueryClient();

  const [suggestions, setSuggestions] = useState<OutfitSuggestion[] | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [reprocessError, setReprocessError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm>({
    category: "",
    colors: [],
    silhouette: "",
    sleeveLength: "",
    neckline: "",
    material: "",
    seasons: [],
    warmthLevel: null,
    styleDescriptors: [],
  });

  useEffect(() => {
    if (item) {
      setEditForm(toEditForm(item));
      setIsEditing(false);
      setSuggestions(null);
      setReprocessError(null);
    }
  }, [item]);

  const handleReprocess = async () => {
    if (!item) return;
    setReprocessError(null);
    try {
      await reprocessMutation.mutateAsync({ id: item.id });
      qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
    } catch (err: any) {
      setReprocessError(
        err?.message ?? "Background removal failed. Please try again.",
      );
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    if (!confirm("Are you sure you want to delete this piece?")) return;
    await deleteMutation.mutateAsync({ id: item.id });
    qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetWardrobeStatsQueryKey() });
    onOpenChange(false);
  };

  const handleSaveEdit = async () => {
    if (!item) return;
    await updateMutation.mutateAsync({
      id: item.id,
      data: {
        category: editForm.category as any,
        colors: editForm.colors,
        silhouette: editForm.silhouette || null,
        sleeveLength: editForm.sleeveLength || null,
        neckline: editForm.neckline || null,
        material: editForm.material || null,
        seasons: editForm.seasons,
        warmthLevel: editForm.warmthLevel,
        styleDescriptors: editForm.styleDescriptors,
      },
    });
    qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
    setIsEditing(false);
  };

  const handleMatch = async () => {
    if (!item) return;
    const res = await matchMutation.mutateAsync({
      data: { wardrobeItemId: item.id, count: 2 },
    });
    setSuggestions(res.suggestions);
  };

  const set = <K extends keyof EditForm>(key: K, val: EditForm[K]) =>
    setEditForm((f) => ({ ...f, [key]: val }));

  const toggleSeason = (season: string) => {
    const cur = editForm.seasons;
    set("seasons", cur.includes(season) ? cur.filter((s) => s !== season) : [...cur, season]);
  };

  if (!item) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setSuggestions(null);
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-w-4xl p-0 gap-0 bg-background border-border rounded-none shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex justify-between items-center p-4 border-b border-border bg-card shrink-0">
          <h2 className="font-serif text-xl font-normal">Piece Details</h2>
          <Button variant="ghost" size="icon" onClick={() => onOpenChange(false)} className="rounded-none">
            <X className="w-5 h-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="flex flex-col md:flex-row gap-6 p-6">
            {/* Image */}
            <div className="w-full md:w-56 shrink-0 self-start space-y-2">
              <div className="aspect-[3/4] bg-secondary relative border border-border overflow-hidden">
                <img
                  src={`/api/storage/objects/${item.imageUrl}`}
                  className="w-full h-full object-cover"
                  alt="Clothing item"
                />
                {reprocessMutation.isPending && (
                  <div className="absolute inset-0 bg-background/70 flex flex-col items-center justify-center gap-2 backdrop-blur-sm">
                    <RefreshCw className="w-5 h-5 animate-spin text-foreground" />
                    <p className="text-xs text-foreground">Removing background…</p>
                  </div>
                )}
              </div>

              {/* Reprocess button — shown when original differs from processed */}
              {item.originalImageUrl && item.originalImageUrl !== item.imageUrl && !isEditing && (
                <button
                  onClick={handleReprocess}
                  disabled={reprocessMutation.isPending}
                  className="w-full flex items-center justify-center gap-1.5 py-2 text-[10px] uppercase tracking-wider border border-border text-muted-foreground hover:border-foreground hover:text-foreground transition-colors disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" />
                  Re-process background
                </button>
              )}

              {/* Reprocess error */}
              {reprocessError && (
                <div className="flex items-start gap-2 px-3 py-2 bg-destructive/5 border border-destructive/30">
                  <AlertTriangle className="w-3.5 h-3.5 text-destructive shrink-0 mt-0.5" />
                  <p className="text-[10px] text-destructive leading-relaxed">{reprocessError}</p>
                </div>
              )}

              {/* Notice when original = processed (bg removal originally failed) */}
              {item.originalImageUrl && item.originalImageUrl === item.imageUrl && !isEditing && (
                <div className="flex items-start gap-2 px-3 py-2 bg-amber-50 border border-amber-200">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[10px] text-amber-700 leading-relaxed">Background removal failed when added.</p>
                    <button
                      onClick={handleReprocess}
                      disabled={reprocessMutation.isPending}
                      className="text-[10px] text-amber-800 underline underline-offset-2 mt-0.5 hover:no-underline disabled:opacity-50"
                    >
                      Retry now
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Details */}
            <div className="flex-1 space-y-6 min-w-0">
              {/* Action row */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {item.category?.replace(/_/g, " ")}
                  </span>
                  {item.wornCount !== undefined && item.wornCount > 0 && (
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Worn {item.wornCount} time{item.wornCount !== 1 ? "s" : ""}
                    </p>
                  )}
                </div>
                <div className="flex gap-2 shrink-0">
                  {isEditing ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-none border-border"
                      onClick={handleSaveEdit}
                      disabled={updateMutation.isPending}
                    >
                      <Check className="w-3 h-3 mr-1.5" />
                      {updateMutation.isPending ? "Saving..." : "Save"}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-none border-border"
                      onClick={() => setIsEditing(true)}
                    >
                      <Edit2 className="w-3 h-3 mr-1.5" /> Edit
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-none border-border text-destructive hover:bg-destructive hover:text-destructive-foreground"
                    onClick={handleDelete}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 className="w-3 h-3 mr-1.5" /> Delete
                  </Button>
                </div>
              </div>

              {/* ── Edit mode ── */}
              {isEditing ? (
                <div className="space-y-5">
                  {/* Category */}
                  <SelectField
                    label="Category"
                    value={editForm.category}
                    options={Object.values(WardrobeItemInputCategory)}
                    onChange={(v) => set("category", v)}
                  />

                  {/* Colors */}
                  <TagMultiSelect
                    label="Colors"
                    selected={editForm.colors}
                    options={COLOR_OPTIONS}
                    onChange={(v) => set("colors", v)}
                    columns={5}
                  />

                  <div className="grid grid-cols-2 gap-4">
                    {/* Silhouette */}
                    <SelectField
                      label="Silhouette / Fit"
                      value={editForm.silhouette}
                      options={SILHOUETTE_OPTIONS}
                      onChange={(v) => set("silhouette", v)}
                      placeholder="—"
                    />

                    {/* Material */}
                    <SelectField
                      label="Material"
                      value={editForm.material}
                      options={MATERIAL_OPTIONS}
                      onChange={(v) => set("material", v)}
                      placeholder="—"
                    />

                    {/* Sleeve Length */}
                    <SelectField
                      label="Sleeve Length"
                      value={editForm.sleeveLength}
                      options={SLEEVE_OPTIONS}
                      onChange={(v) => set("sleeveLength", v)}
                      placeholder="—"
                    />

                    {/* Neckline */}
                    <SelectField
                      label="Neckline"
                      value={editForm.neckline}
                      options={NECKLINE_OPTIONS}
                      onChange={(v) => set("neckline", v)}
                      placeholder="—"
                    />
                  </div>

                  {/* Seasons */}
                  <div className="space-y-2">
                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Seasons
                    </Label>
                    <div className="flex gap-2">
                      {SEASON_OPTIONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => toggleSeason(s)}
                          className={`flex-1 py-2 text-xs uppercase tracking-wider border transition-colors ${
                            editForm.seasons.includes(s)
                              ? "bg-foreground text-background border-foreground"
                              : "bg-card border-border text-muted-foreground hover:border-foreground"
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Warmth */}
                  <div className="space-y-2">
                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Warmth Level
                    </Label>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          title={WARMTH_LABELS[n]}
                          onClick={() => set("warmthLevel", editForm.warmthLevel === n ? null : n)}
                          className={`flex-1 h-9 text-sm border transition-colors ${
                            editForm.warmthLevel === n
                              ? "bg-foreground text-background border-foreground"
                              : "bg-card border-border text-muted-foreground hover:border-foreground"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Style tags */}
                  <TagMultiSelect
                    label="Style Tags"
                    selected={editForm.styleDescriptors}
                    options={STYLE_TAG_OPTIONS}
                    onChange={(v) => set("styleDescriptors", v)}
                    columns={4}
                  />
                </div>
              ) : (
                /* ── View mode ── */
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-y-5 gap-x-4">
                    {/* Colors */}
                    <div>
                      <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Colors</h4>
                      <div className="flex flex-wrap gap-2 items-center">
                        {item.colors && item.colors.length > 0 ? (
                          <>
                            <div className="flex gap-1">
                              {item.colors.slice(0, 5).map((c) => (
                                <span
                                  key={c}
                                  className="w-4 h-4 rounded-full border border-border/60 inline-block"
                                  style={{ backgroundColor: c }}
                                  title={c}
                                />
                              ))}
                            </div>
                            <span className="text-sm text-foreground capitalize">
                              {item.colors.join(", ")}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </div>
                    </div>

                    {/* Material */}
                    <div>
                      <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Material</h4>
                      <p className="text-sm text-foreground capitalize">{item.material || "—"}</p>
                    </div>

                    {item.silhouette && (
                      <div>
                        <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Fit</h4>
                        <p className="text-sm text-foreground capitalize">{item.silhouette}</p>
                      </div>
                    )}

                    {item.sleeveLength && (
                      <div>
                        <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Sleeve</h4>
                        <p className="text-sm text-foreground capitalize">{item.sleeveLength}</p>
                      </div>
                    )}

                    {item.neckline && (
                      <div>
                        <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Neckline</h4>
                        <p className="text-sm text-foreground capitalize">{item.neckline}</p>
                      </div>
                    )}

                    {item.warmthLevel && (
                      <div>
                        <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Warmth</h4>
                        <div className="flex items-center gap-2">
                          <div className="flex gap-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <div
                                key={n}
                                className={`w-2 h-2 rounded-full ${n <= (item.warmthLevel ?? 0) ? "bg-foreground" : "bg-border"}`}
                              />
                            ))}
                          </div>
                          <span className="text-xs text-muted-foreground">{WARMTH_LABELS[item.warmthLevel]}</span>
                        </div>
                      </div>
                    )}

                    {item.seasons && item.seasons.length > 0 && (
                      <div className="col-span-2">
                        <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Seasons</h4>
                        <div className="flex flex-wrap gap-1.5">
                          {item.seasons.map((s) => (
                            <span key={s} className="px-2 py-0.5 bg-secondary text-xs uppercase tracking-wider text-secondary-foreground">
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {item.styleDescriptors && item.styleDescriptors.length > 0 && (
                      <div className="col-span-2">
                        <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Style</h4>
                        <div className="flex flex-wrap gap-1.5">
                          {item.styleDescriptors.map((s) => (
                            <span key={s} className="px-2 py-0.5 bg-secondary text-xs uppercase tracking-wider text-secondary-foreground">
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Match This Piece */}
              <div className="pt-4 border-t border-border">
                <Button
                  onClick={handleMatch}
                  disabled={matchMutation.isPending || isEditing}
                  className="w-full h-12 rounded-none bg-foreground text-background hover:bg-foreground/90 text-sm tracking-wide"
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  {matchMutation.isPending ? "Finding matches..." : "Match This Piece"}
                </Button>
              </div>

              {/* Match suggestions */}
              {suggestions && suggestions.length > 0 && (
                <div className="space-y-4 animate-in fade-in slide-in-from-top-4">
                  <h3 className="font-serif text-lg text-foreground border-b border-border pb-2">
                    Ways to wear it
                  </h3>
                  <div className="space-y-4">
                    {suggestions.map((s, idx) => (
                      <div key={idx} className="bg-card border border-border p-4 flex gap-4">
                        <div className="grid grid-cols-2 gap-0.5 w-20 shrink-0">
                          {s.items.slice(0, 4).map((it, i) => (
                            <div key={i} className="aspect-square bg-secondary relative">
                              {it.wardrobeItem?.imageUrl && (
                                <img
                                  src={`/api/storage/objects/${it.wardrobeItem.imageUrl}`}
                                  className="w-full h-full object-cover"
                                  alt="outfit piece"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                        <div className="flex-1">
                          <ul className="space-y-1">
                            {s.explanations.slice(0, 2).map((expl, i) => (
                              <li key={i} className="text-xs text-muted-foreground leading-relaxed flex items-start gap-2">
                                <span className="text-[8px] mt-1.5 shrink-0">•</span>
                                {expl}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
