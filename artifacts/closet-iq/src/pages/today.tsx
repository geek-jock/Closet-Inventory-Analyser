import { useState } from "react";
import { useGenerateOutfits, useSaveOutfit, OutfitSuggestion } from "@workspace/api-client-react";
import { Sparkles, RefreshCw, Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OutfitFeedbackSheet } from "@/components/outfit-feedback-sheet";
import { useToast } from "@/hooks/use-toast";

export default function TodayPage() {
  const [context, setContext] = useState("");
  const [hasPrompted, setHasPrompted] = useState(false);
  const [suggestions, setSuggestions] = useState<OutfitSuggestion[]>([]);
  const [historyId, setHistoryId] = useState<number | null>(null);
  
  const [refineIdx, setRefineIdx] = useState<number | null>(null);
  
  const generateOutfits = useGenerateOutfits();
  const saveOutfit = useSaveOutfit();
  const { toast } = useToast();

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!context.trim()) return;
    setHasPrompted(true);
    const res = await generateOutfits.mutateAsync({ data: { context, count: 3 } });
    setSuggestions(res.suggestions);
    setHistoryId(res.historyId);
  };

  const handleRefined = (idx: number, newSuggestion: OutfitSuggestion) => {
    const updated = [...suggestions];
    updated[idx] = newSuggestion;
    setSuggestions(updated);
  };

  const handleSave = async (suggestion: OutfitSuggestion) => {
    await saveOutfit.mutateAsync({
      data: {
        occasion: context,
        items: suggestion.items
      }
    });
    toast({
      title: "Look saved",
      description: "You can find it in your archive.",
    });
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="space-y-2">
        <h1 className="text-3xl font-serif text-foreground">Good morning.</h1>
        <p className="text-muted-foreground font-light text-lg">Let's find the perfect outfit for today.</p>
      </div>

      <form onSubmit={handleGenerate} className="relative group max-w-2xl">
        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
          <Sparkles className="h-5 w-5 text-muted-foreground group-focus-within:text-foreground transition-colors" />
        </div>
        <Input
          type="text"
          placeholder="Where are you going today? (e.g. casual office day then drinks)"
          className="pl-12 pr-24 h-16 text-lg border-border bg-card rounded-none shadow-sm focus-visible:ring-1 focus-visible:ring-foreground transition-all"
          value={context}
          onChange={(e) => setContext(e.target.value)}
          disabled={generateOutfits.isPending}
        />
        <div className="absolute inset-y-0 right-2 flex items-center">
          <Button 
            type="submit" 
            size="sm" 
            className="h-10 px-4 rounded-none bg-foreground text-background hover:bg-foreground/90"
            disabled={generateOutfits.isPending || !context.trim()}
          >
            {generateOutfits.isPending ? "Styling..." : "Style Me"}
          </Button>
        </div>
      </form>

      {!hasPrompted && (
        <div className="flex flex-col items-center justify-center py-20 text-center space-y-6">
          <div className="w-24 h-24 rounded-full bg-secondary flex items-center justify-center">
            <Sparkles className="w-10 h-10 text-muted-foreground" strokeWidth={1} />
          </div>
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl font-serif text-foreground">Awaiting your plans</h2>
            <p className="text-muted-foreground font-light">
              Tell me about your day—the weather, the occasion, or the vibe you're aiming for.
            </p>
          </div>
        </div>
      )}

      {hasPrompted && generateOutfits.isPending && (
        <div className="space-y-6 mt-12">
          <p className="text-muted-foreground font-medium animate-pulse">Curating looks from your wardrobe...</p>
          <div className="grid grid-cols-1 gap-8">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-64 bg-secondary/50 animate-pulse border border-border" />
            ))}
          </div>
        </div>
      )}

      {!generateOutfits.isPending && suggestions.length > 0 && (
        <div className="space-y-8 mt-12 animate-in slide-in-from-bottom-4 duration-700">
          <div className="grid grid-cols-1 gap-8">
            {suggestions.map((suggestion, idx) => (
              <div key={idx} className="bg-card border border-border flex flex-col md:flex-row gap-0 group">
                <div className="flex-1 p-6 md:p-8 flex flex-col border-b md:border-b-0 md:border-r border-border">
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-xs uppercase tracking-wider font-semibold text-muted-foreground">
                      Look 0{idx + 1} • {Math.round(suggestion.confidence * 100)}% Match
                    </span>
                    <div className="flex gap-2">
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="h-8 w-8 rounded-none text-muted-foreground hover:bg-secondary hover:text-foreground"
                        onClick={() => setRefineIdx(idx)}
                        title="Refine"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="h-8 w-8 rounded-none text-muted-foreground hover:bg-secondary hover:text-foreground"
                        onClick={() => handleSave(suggestion)}
                        title="Save to archive"
                        disabled={saveOutfit.isPending}
                      >
                        <Bookmark className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  
                  <ul className="space-y-4 flex-1">
                    {suggestion.explanations.map((expl, i) => (
                      <li key={i} className="text-foreground font-light flex items-start gap-3">
                        <span className="text-border mt-1.5 text-[8px]">•</span>
                        <span className="leading-relaxed">{expl}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                
                <div className="flex-1 grid grid-cols-2 gap-px bg-border">
                  {suggestion.items.map((item, i) => (
                    <div key={i} className="aspect-square bg-secondary relative overflow-hidden group/item">
                      {item.wardrobeItem?.imageUrl ? (
                        <>
                          <img src={`/api/storage${item.wardrobeItem.imageUrl}`} className="w-full h-full object-cover transition-transform duration-700 group-hover/item:scale-105" alt="clothing item" />
                          <div className="absolute bottom-2 right-2 px-2 py-1 bg-background/80 backdrop-blur-sm text-[10px] uppercase tracking-wider text-foreground font-medium opacity-0 group-hover/item:opacity-100 transition-opacity">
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
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {refineIdx !== null && historyId !== null && (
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