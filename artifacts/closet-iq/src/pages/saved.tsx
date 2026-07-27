import { useState } from "react";
import {
  useListSavedOutfits,
  useUpdateSavedOutfit,
  useDeleteSavedOutfit,
  SavedOutfit,
} from "@workspace/api-client-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Bookmark, Calendar, Check, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { getListSavedOutfitsQueryKey } from "@workspace/api-client-react";

function OutfitCard({
  outfit,
  onMarkWorn,
  onDelete,
  isUpdating,
  isDeleting,
}: {
  outfit: SavedOutfit;
  onMarkWorn: (id: number) => void;
  onDelete: (id: number) => void;
  isUpdating: boolean;
  isDeleting: boolean;
}) {
  const label = outfit.name || outfit.occasion || "Saved look";
  const dateLabel = outfit.isWorn && outfit.wornAt
    ? `Worn ${new Date(outfit.wornAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
    : `Saved ${new Date(outfit.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="group bg-card border border-border flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-border flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-medium text-foreground truncate">{label}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{dateLabel}</p>
        </div>
        <button
          onClick={() => onDelete(outfit.id)}
          disabled={isDeleting}
          className="shrink-0 w-7 h-7 flex items-center justify-center text-muted-foreground hover:text-destructive transition-colors opacity-0 group-hover:opacity-100"
          title="Delete"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Item grid */}
      <div className="grid grid-cols-2 gap-px bg-border flex-1">
        {outfit.items.slice(0, 4).map((item, i) => (
          <div key={i} className="aspect-square bg-secondary relative overflow-hidden">
            {item.wardrobeItem?.imageUrl ? (
              <img
                src={`/api/storage/objects/${item.wardrobeItem.imageUrl}`}
                className="w-full h-full object-cover"
                alt={item.role}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[9px] text-muted-foreground uppercase tracking-wider">
                {item.role}
              </div>
            )}
          </div>
        ))}
        {/* Fill empty slots */}
        {outfit.items.length < 4 &&
          Array.from({ length: 4 - Math.min(outfit.items.length, 4) }).map((_, i) => (
            <div key={`empty-${i}`} className="aspect-square bg-card" />
          ))}
      </div>

      {/* Footer action */}
      {!outfit.isWorn && (
        <div className="p-3 border-t border-border">
          <Button
            variant="ghost"
            className="w-full h-9 text-sm text-foreground hover:bg-secondary rounded-none"
            onClick={() => onMarkWorn(outfit.id)}
            disabled={isUpdating}
          >
            <Check className="w-3.5 h-3.5 mr-2" />
            Mark as worn today
          </Button>
        </div>
      )}

      {outfit.isWorn && (
        <div className="p-3 border-t border-border flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Check className="w-3 h-3" />
          Worn
        </div>
      )}
    </div>
  );
}

export default function SavedPage() {
  const [tab, setTab] = useState<"saved" | "worn">("saved");

  const { data: outfits, isLoading } = useListSavedOutfits({
    worn: tab === "worn",
  });

  const updateMutation = useUpdateSavedOutfit();
  const deleteMutation = useDeleteSavedOutfit();
  const qc = useQueryClient();

  const handleMarkWorn = async (id: number) => {
    await updateMutation.mutateAsync({
      id,
      data: { isWorn: true, wornAt: new Date().toISOString() },
    });
    qc.invalidateQueries({ queryKey: getListSavedOutfitsQueryKey() });
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this saved look?")) return;
    await deleteMutation.mutateAsync({ id });
    qc.invalidateQueries({ queryKey: getListSavedOutfitsQueryKey() });
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-serif text-foreground">Archive.</h1>
        <p className="text-muted-foreground font-light">
          {outfits ? `${outfits.length} look${outfits.length !== 1 ? "s" : ""}` : "Your saved looks and outfit history."}
        </p>
      </div>

      {/* Tabs */}
      <div className="sticky top-[73px] md:top-0 z-10 bg-background/95 backdrop-blur-md pb-4 pt-2 -mx-4 px-4 md:mx-0 md:px-0">
        <Tabs value={tab} onValueChange={(v) => setTab(v as "saved" | "worn")} className="w-full max-w-sm">
          <TabsList className="w-full grid grid-cols-2 h-12 bg-secondary/50 rounded-none p-1">
            <TabsTrigger
              value="saved"
              className="rounded-none data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground text-muted-foreground font-medium"
            >
              <Bookmark className="w-3.5 h-3.5 mr-2" />
              Saved
            </TabsTrigger>
            <TabsTrigger
              value="worn"
              className="rounded-none data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground text-muted-foreground font-medium"
            >
              <Calendar className="w-3.5 h-3.5 mr-2" />
              Worn
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="border border-border space-y-0">
              <div className="p-4 border-b border-border">
                <Skeleton className="h-5 w-2/3 rounded-none mb-2" />
                <Skeleton className="h-3 w-1/3 rounded-none" />
              </div>
              <div className="grid grid-cols-2 gap-px bg-border">
                {[1, 2, 3, 4].map((j) => (
                  <Skeleton key={j} className="aspect-square rounded-none" />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : outfits?.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 border border-dashed border-border text-center space-y-4">
          {tab === "saved" ? (
            <Bookmark className="w-10 h-10 text-muted-foreground" strokeWidth={1} />
          ) : (
            <Calendar className="w-10 h-10 text-muted-foreground" strokeWidth={1} />
          )}
          <div className="space-y-1">
            <h3 className="text-xl font-serif text-foreground">
              {tab === "saved" ? "No saved looks" : "No worn history"}
            </h3>
            <p className="text-muted-foreground font-light text-sm max-w-xs">
              {tab === "saved"
                ? "Save outfits from your daily recommendations to build your archive."
                : "Mark outfits as worn to track your style over time."}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {outfits?.map((outfit) => (
            <OutfitCard
              key={outfit.id}
              outfit={outfit}
              onMarkWorn={handleMarkWorn}
              onDelete={handleDelete}
              isUpdating={updateMutation.isPending}
              isDeleting={deleteMutation.isPending}
            />
          ))}
        </div>
      )}
    </div>
  );
}
