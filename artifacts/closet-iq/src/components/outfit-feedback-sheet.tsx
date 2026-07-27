import { useState } from "react";
import {
  useSubmitOutfitFeedback,
  useRefineOutfit,
  OutfitFeedbackInputChangeType,
  OutfitSuggestion,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const FEEDBACK_OPTIONS: { label: string; value: OutfitFeedbackInputChangeType }[] = [
  { label: "Different Top", value: "different_top" },
  { label: "Different Bottom", value: "different_bottom" },
  { label: "Different Shoes", value: "different_shoes" },
  { label: "Different Colour", value: "different_colour" },
  { label: "Doesn't flatter me", value: "doesnt_flatter" },
  { label: "Doesn't feel like me", value: "doesnt_feel_like_me" },
  { label: "Too Formal", value: "too_formal" },
  { label: "Too Casual", value: "too_casual" },
  { label: "Too Hot", value: "too_hot" },
  { label: "Too Cold", value: "too_cold" },
];

export function OutfitFeedbackSheet({
  open,
  onOpenChange,
  suggestion,
  historyId,
  originalContext,
  onRefined,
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

  const handleClose = () => {
    onOpenChange(false);
    setSelectedType(null);
    setNote("");
  };

  const handleSubmit = async () => {
    if (!selectedType) return;

    // Record feedback (fire-and-forget)
    submitFeedback.mutate({
      data: {
        historyId,
        changeType: selectedType,
        note: note.trim() || undefined,
        wardrobeItemIds: suggestion.items.map((i) => i.wardrobeItemId),
      },
    });

    // Build a natural-language refinement request for the AI
    const labelMap: Record<OutfitFeedbackInputChangeType, string> = {
      different_top: "Replace the top with a different one",
      different_bottom: "Replace the bottom with a different one",
      different_shoes: "Replace the shoes with a different pair",
      different_colour: "Choose a different colour palette",
      doesnt_flatter: "Replace items with more flattering silhouettes",
      doesnt_feel_like_me: "Make it feel more true to my personal style",
      too_formal: "Make it more casual and relaxed",
      too_casual: "Make it smarter and more polished",
      too_hot: "Replace heavier items with lighter, cooler alternatives",
      too_cold: "Add a layer or swap to warmer pieces",
      accepted: "Keep this outfit as-is",
    };

    const refinementRequest = note.trim()
      ? `${labelMap[selectedType]}. Additional note: ${note.trim()}`
      : labelMap[selectedType];

    const refined = await refineOutfit.mutateAsync({
      data: {
        currentItems: suggestion.items,
        request: refinementRequest,
        originalContext,
        historyId,
      },
    });

    onRefined(refined);
    handleClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[480px] p-0 gap-0 bg-background border-border rounded-none shadow-xl">
        <DialogHeader className="p-6 border-b border-border bg-card">
          <DialogTitle className="font-serif text-2xl font-normal">Refine this look</DialogTitle>
          <p className="text-muted-foreground text-sm font-light mt-1">
            What isn't working for you?
          </p>
        </DialogHeader>

        <div className="p-6 space-y-6">
          <div className="grid grid-cols-2 gap-2">
            {FEEDBACK_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSelectedType(opt.value)}
                className={`py-2.5 px-3 text-sm border transition-colors text-left ${
                  selectedType === opt.value
                    ? "bg-foreground text-background border-foreground"
                    : "bg-card border-border text-foreground hover:border-foreground/50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Additional notes (optional)
            </label>
            <Textarea
              placeholder="E.g. I prefer something looser fitting…"
              className="resize-none rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground min-h-[80px] text-sm"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="p-4 border-t border-border bg-card gap-2">
          <Button
            variant="ghost"
            onClick={handleClose}
            className="rounded-none text-foreground hover:bg-secondary"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!selectedType || refineOutfit.isPending}
            className="rounded-none bg-foreground text-background hover:bg-foreground/90 px-8"
          >
            {refineOutfit.isPending ? "Updating…" : "Update look"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
