import { useState } from "react";
import {
  useGenerateOutfits,
  useSaveOutfit,
  useSubmitOutfitFeedback,
  OutfitSuggestion,
  useGetWardrobeStats,
} from "@workspace/api-client-react";
import { Sparkles, RefreshCw, Bookmark, Check, ShirtIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OutfitFeedbackSheet } from "@/components/outfit-feedback-sheet";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning.";
  if (h < 17) return "Good afternoon.";
  return "Good evening.";
}

export default function TodayPage() {
  const [context, setContext] = useState("");
  const [hasPrompted, setHasPrompted] = useState(false);
  const [suggestions, setSuggestions] = useState<OutfitSuggestion[]>([]);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [savedIdx, setSavedIdx] = useState<Set<number>>(new Set());
  const [refineIdx, setRefineIdx] = useState<number | null>(null);

  const generateOutfits = useGenerateOutfits();
  const saveOutfit = useSaveOutfit();
  const submitFeedback = useSubmitOutfitFeedback();
  const { data: stats } = useGetWardrobeStats();
  const { toast } = useToast();

  const itemCount = stats?.totalItems ?? 0;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!context.trim()) return;
    setHasPrompted(true);
    setSuggestions([]);
    setSavedIdx(new Set());

    try {
      const res = await generateOutfits.mutateAsync({ data: { context, count: 3 } });
      setSuggestions(res.suggestions);
      setHistoryId(res.historyId);
    } catch {
      toast({ title: "Something went wrong", description: "Couldn't generate outfits. Try again.", variant: "destructive" });
      setHasPrompted(false);
    }
  };

  const handleRefined = (idx: number, newSuggestion: OutfitSuggestion) => {
    setSuggestions((prev) => {
      const updated = [...prev];
      updated[idx] = newSuggestion;
      return updated;
    });
  };

  const handleSave = async (suggestion: OutfitSuggestion, idx: number) => {
    if (savedIdx.has(idx)) return;
    await saveOutfit.mutateAsync({
      data: { occasion: context || undefined, items: suggestion.items },
    });
    // Record acceptance feedback asynchronously
    if (historyId) {
      submitFeedback.mutate({
        data: {
          historyId,
          changeType: "accepted",
          wardrobeItemIds: suggestion.items.map((i) => i.wardrobeItemId),
        },
      });
    }
    setSavedIdx((prev) => new Set([...prev, idx]));
    toast({ title: "Look saved", description: "You can find it in your archive." });
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-serif text-foreground">{getGreeting()}</h1>
        <p className="text-muted-foreground font-light text-lg">
          Let's find the perfect outfit for today.
        </p>
      </div>

      {/* Context input */}
      <form onSubmit={handleGenerate} className="relative group max-w-2xl">
        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
          <Sparkles className="h-5 w-5 text-muted-foreground group-focus-within:text-foreground transition-colors" />
        </div>
        <Input
          type="text"
          placeholder="Where are you going today? (e.g. casual office day then drinks)"
          className="pl-12 pr-28 h-16 text-base border-border bg-card rounded-none shadow-sm focus-visible:ring-1 focus-visible:ring-foreground transition-all"
          value={context}
          onChange={(e) => setContext(e.target.value)}
          disabled={generateOutfits.isPending}
        />
        <div className="absolute inset-y-0 right-2 flex items-center">
          <Button
            type="submit"
            size="sm"
            className="h-10 px-5 rounded-none bg-foreground text-background hover:bg-foreground/90"
            disabled={generateOutfits.isPending || !context.trim()}
          >
            {generateOutfits.isPending ? "Styling…" : "Style me"}
          </Button>
        </div>
      </form>

      {/* ── Idle state ── */}
      {!hasPrompted && (
        <div className="flex flex-col items-center justify-center py-20 text-center space-y-6">
          <div className="w-24 h-24 rounded-full bg-secondary flex items-center justify-center">
            <Sparkles className="w-10 h-10 text-muted-foreground" strokeWidth={1} />
          </div>
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl font-serif text-foreground">Awaiting your plans</h2>
            <p className="text-muted-foreground font-light">
              Tell me about your day — the weather, the occasion, or the vibe you're aiming for.
            </p>
          </div>
        </div>
      )}

      {/* ── Loading skeletons ── */}
      {hasPrompted && generateOutfits.isPending && (
        <div className="space-y-6 mt-12">
          <p className="text-muted-foreground font-medium animate-pulse">
            Curating looks from your wardrobe…
          </p>
          <div className="grid grid-cols-1 gap-8">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-64 bg-secondary/50 animate-pulse border border-border" />
            ))}
          </div>
        </div>
      )}

      {/* ── Empty wardrobe state ── */}
      {!generateOutfits.isPending && hasPrompted && suggestions.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-center space-y-6 animate-in fade-in">
          <div className="w-24 h-24 rounded-full bg-secondary flex items-center justify-center">
            <ShirtIcon className="w-10 h-10 text-muted-foreground" strokeWidth={1} />
          </div>
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl font-serif text-foreground">Your wardrobe needs more pieces</h2>
            <p className="text-muted-foreground font-light">
              {itemCount < 5
                ? `You have ${itemCount} item${itemCount !== 1 ? "s" : ""} — add at least 5 to start generating outfits.`
                : "No outfits could be assembled from your current wardrobe for that context."}
            </p>
          </div>
          {itemCount < 5 && (
            <Link to="/wardrobe">
              <Button className="rounded-none bg-foreground text-background hover:bg-foreground/90 px-8">
                Add clothes
              </Button>
            </Link>
          )}
        </div>
      )}

      {/* ── Outfit suggestions ── */}
      {!generateOutfits.isPending && suggestions.length > 0 && (
        <div className="space-y-8 mt-4 animate-in slide-in-from-bottom-4 duration-500">
          <div className="grid grid-cols-1 gap-8">
            {suggestions.map((suggestion, idx) => (
              <div
                key={idx}
                className="bg-card border border-border flex flex-col md:flex-row gap-0 group"
              >
                {/* Left: explanation */}
                <div className="flex-1 p-6 md:p-8 flex flex-col border-b md:border-b-0 md:border-r border-border min-w-0">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <span className="text-xs uppercase tracking-wider font-semibold text-muted-foreground">
                        Look 0{idx + 1}
                      </span>
                      {suggestion.vibe && (
                        <span className="ml-2 text-xs text-muted-foreground">· {suggestion.vibe}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {/* Confidence dots */}
                      <div className="flex gap-0.5 mr-2">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <div
                            key={n}
                            className={`w-1.5 h-1.5 rounded-full ${
                              n <= Math.round(suggestion.confidence * 5)
                                ? "bg-foreground"
                                : "bg-border"
                            }`}
                          />
                        ))}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-none text-muted-foreground hover:bg-secondary hover:text-foreground"
                        onClick={() => setRefineIdx(idx)}
                        title="Refine this look"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className={`h-8 w-8 rounded-none transition-colors ${
                          savedIdx.has(idx)
                            ? "text-foreground bg-secondary"
                            : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                        }`}
                        onClick={() => handleSave(suggestion, idx)}
                        title="Save to archive"
                        disabled={saveOutfit.isPending}
                      >
                        {savedIdx.has(idx) ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Bookmark className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Explanation bullets */}
                  <ul className="space-y-3 flex-1">
                    {suggestion.explanations.map((expl, i) => (
                      <li key={i} className="text-foreground/80 font-light flex items-start gap-3 text-sm leading-relaxed">
                        <span className="text-border mt-1.5 text-[8px] shrink-0">•</span>
                        <span>{expl}</span>
                      </li>
                    ))}
                  </ul>

                  {/* Occasion / weather tags */}
                  {(suggestion.occasion || suggestion.weather) && (
                    <div className="mt-6 flex gap-2 flex-wrap">
                      {suggestion.occasion && (
                        <span className="text-[10px] uppercase tracking-wider px-2 py-1 bg-secondary text-secondary-foreground">
                          {suggestion.occasion}
                        </span>
                      )}
                      {suggestion.weather && (
                        <span className="text-[10px] uppercase tracking-wider px-2 py-1 bg-secondary text-secondary-foreground">
                          {suggestion.weather}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Right: item grid */}
                <div className="w-full md:w-64 lg:w-72 shrink-0 grid grid-cols-2 gap-px bg-border self-stretch">
                  {suggestion.items.slice(0, 4).map((item, i) => (
                    <div
                      key={i}
                      className="aspect-square bg-secondary relative overflow-hidden group/item"
                    >
                      {item.wardrobeItem?.imageUrl ? (
                        <>
                          <img
                            src={`/api/storage/objects/${item.wardrobeItem.imageUrl}`}
                            className="w-full h-full object-cover transition-transform duration-700 group-hover/item:scale-105"
                            alt={item.role}
                          />
                          <div className="absolute bottom-0 inset-x-0 px-2 py-1 bg-background/70 backdrop-blur-sm text-[9px] uppercase tracking-wider text-foreground font-medium opacity-0 group-hover/item:opacity-100 transition-opacity">
                            {item.role}
                          </div>
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-xs text-muted-foreground uppercase tracking-widest gap-2 bg-card">
                          <span className="text-border text-2xl font-serif">+</span>
                          {item.role}
                        </div>
                      )}
                    </div>
                  ))}
                  {/* Fill empty slots for visual consistency */}
                  {suggestion.items.length < 4 &&
                    Array.from({ length: 4 - suggestion.items.length }).map((_, i) => (
                      <div key={`empty-${i}`} className="aspect-square bg-card" />
                    ))}
                </div>
              </div>
            ))}
          </div>

          {/* Restyle CTA */}
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              className="rounded-none border-border h-11 px-8 text-sm"
              onClick={() => {
                setHasPrompted(false);
                setSuggestions([]);
                setContext("");
              }}
            >
              Start over
            </Button>
          </div>
        </div>
      )}

      {/* Refinement sheet */}
      {refineIdx !== null && historyId !== null && suggestions[refineIdx] && (
        <OutfitFeedbackSheet
          open={true}
          onOpenChange={(v) => !v && setRefineIdx(null)}
          suggestion={suggestions[refineIdx]}
          historyId={historyId}
          originalContext={context}
          onRefined={(s) => handleRefined(refineIdx, s)}
        />
      )}
    </div>
  );
}
