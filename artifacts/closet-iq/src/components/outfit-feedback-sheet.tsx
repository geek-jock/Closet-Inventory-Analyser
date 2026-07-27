import { useState } from "react";
import { useSubmitOutfitFeedback, useRefineOutfit, OutfitFeedbackInputChangeType, OutfitSuggestion } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const FEEDBACK_OPTIONS: { label: string; value: OutfitFeedbackInputChangeType }[] = [
  { label: "Change Top", value: "different_top" },
  { label: "Change Bottom", value: "different_bottom" },
  { label: "Change Shoes", value: "different_shoes" },
  { label: "Different Color Palette", value: "different_colour" },
  { label: "Too Formal", value: "too_formal" },
  { label: "Too Casual", value: "too_casual" },
  { label: "Too Hot for weather", value: "too_hot" },
  { label: "Too Cold for weather", value: "too_cold" },
  { label: "Doesn't feel like me", value: "doesnt_feel_like_me" },
];

export function OutfitFeedbackSheet({ 
  open, 
  onOpenChange, 
  suggestion, 
  historyId,
  originalContext,
  onRefined
}: { 
  open: boolean; 
  onOpenChange: (v: boolean) => void;
  suggestion: OutfitSuggestion;
  historyId: number;
  originalContext: string;
  onRefined: (newSuggestion: OutfitSuggestion) => void;
}) {
  const [selectedType, setSelectedType] = useState<OutfitFeedbackInputChangeType | null>(null);
  const [note, setNote] = useState("");
  
  const submitFeedback = useSubmitOutfitFeedback();
  const refineOutfit = useRefineOutfit();

  const handleSubmit = async () => {
    if (!selectedType) return;
    
    // Fire feedback asynchronously
    submitFeedback.mutate({
      data: {
        historyId,
        changeType: selectedType,
        note: note || undefined,
        wardrobeItemIds: suggestion.items.map(i => i.wardrobeItemId)
      }
    });

    // Fire refine request and wait for it
    const refined = await refineOutfit.mutateAsync({
      data: {
        currentItems: suggestion.items,
        request: `${selectedType} - ${note}`,
        originalContext,
        historyId
      }
    });
    
    onRefined(refined);
    onOpenChange(false);
    setSelectedType(null);
    setNote("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px] p-0 gap-0 bg-background border-border rounded-none shadow-xl">
        <DialogHeader className="p-6 border-b border-border bg-card">
          <DialogTitle className="font-serif text-2xl font-normal">Refine Look</DialogTitle>
          <p className="text-muted-foreground text-sm font-light">What isn't working for you?</p>
        </DialogHeader>
        
        <div className="p-6 space-y-6">
          <div className="flex flex-wrap gap-2">
            {FEEDBACK_OPTIONS.map(opt => (
              <Button
                key={opt.value}
                variant={selectedType === opt.value ? "default" : "outline"}
                className={`rounded-none border-border ${selectedType === opt.value ? 'bg-foreground text-background shadow-none' : 'bg-transparent text-foreground hover:bg-secondary'}`}
                onClick={() => setSelectedType(opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>

          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-muted-foreground font-medium">Notes (Optional)</label>
            <Textarea 
              placeholder="E.g. I prefer something looser fitting..." 
              className="resize-none rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground min-h-[100px]"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="p-4 border-t border-border bg-card">
          <Button 
            variant="ghost" 
            onClick={() => onOpenChange(false)}
            className="rounded-none text-foreground hover:bg-secondary"
          >
            Cancel
          </Button>
          <Button 
            onClick={handleSubmit} 
            disabled={!selectedType || refineOutfit.isPending}
            className="rounded-none bg-foreground text-background hover:bg-foreground/90 px-8"
          >
            {refineOutfit.isPending ? "Refining..." : "Update Outfit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}