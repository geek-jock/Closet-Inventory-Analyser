import { useState } from "react";
import { useListSavedOutfits, useUpdateSavedOutfit } from "@workspace/api-client-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Bookmark, Calendar, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { getListSavedOutfitsQueryKey } from "@workspace/api-client-react";

export default function SavedPage() {
  const [tab, setTab] = useState<"saved" | "worn">("saved");
  
  const { data: outfits, isLoading } = useListSavedOutfits({ 
    worn: tab === "worn" 
  });
  
  const updateMutation = useUpdateSavedOutfit();
  const qc = useQueryClient();

  const handleMarkWorn = async (id: number) => {
    await updateMutation.mutateAsync({
      id,
      data: { isWorn: true, wornAt: new Date().toISOString() }
    });
    qc.invalidateQueries({ queryKey: getListSavedOutfitsQueryKey() });
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-serif text-foreground">Archive.</h1>
          <p className="text-muted-foreground font-light">
            Your saved looks and outfit history.
          </p>
        </div>
      </div>

      <div className="sticky top-[73px] md:top-0 z-10 bg-background/95 backdrop-blur-md pb-4 pt-2 -mx-4 px-4 md:mx-0 md:px-0">
        <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="w-full max-w-sm">
          <TabsList className="w-full grid grid-cols-2 h-12 bg-secondary/50 rounded-none p-1">
            <TabsTrigger value="saved" className="rounded-none data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground text-muted-foreground font-medium">
              Saved Looks
            </TabsTrigger>
            <TabsTrigger value="worn" className="rounded-none data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground text-muted-foreground font-medium">
              Previously Worn
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="border border-border p-4 space-y-4">
              <Skeleton className="h-6 w-1/2 rounded-none" />
              <div className="grid grid-cols-2 gap-2">
                <Skeleton className="aspect-square rounded-none" />
                <Skeleton className="aspect-square rounded-none" />
              </div>
            </div>
          ))}
        </div>
      ) : outfits?.length === 0 ? (
        <div className="text-center py-24 border border-dashed border-border">
          {tab === "saved" ? (
            <Bookmark className="w-10 h-10 text-muted-foreground mx-auto mb-4" strokeWidth={1} />
          ) : (
            <Calendar className="w-10 h-10 text-muted-foreground mx-auto mb-4" strokeWidth={1} />
          )}
          <h3 className="text-xl font-serif text-foreground mb-2">
            {tab === "saved" ? "No saved looks" : "No worn history"}
          </h3>
          <p className="text-muted-foreground font-light">
            {tab === "saved" 
              ? "Save outfits from your daily recommendations to build your archive." 
              : "Mark outfits as worn to track your style over time."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {outfits?.map(outfit => (
            <div key={outfit.id} className="group bg-card border border-border flex flex-col">
              <div className="p-4 border-b border-border flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-medium text-foreground">{outfit.name || outfit.occasion || "Outfit"}</h3>
                  <p className="text-xs text-muted-foreground mt-1">
                    {outfit.isWorn && outfit.wornAt 
                      ? `Worn ${new Date(outfit.wornAt).toLocaleDateString()}`
                      : `Saved ${new Date(outfit.createdAt).toLocaleDateString()}`}
                  </p>
                </div>
              </div>
              
              <div className="p-4 grid grid-cols-2 gap-2 bg-secondary/20 flex-1">
                {outfit.items.slice(0, 4).map((item, i) => (
                  <div key={i} className="aspect-square bg-secondary relative border border-border/50">
                    {item.wardrobeItem?.imageUrl ? (
                      <img src={`/api/storage${item.wardrobeItem.imageUrl}`} className="w-full h-full object-cover" alt="item" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] text-muted-foreground uppercase">{item.role}</div>
                    )}
                  </div>
                ))}
              </div>

              {!outfit.isWorn && (
                <div className="p-4 border-t border-border">
                  <Button 
                    variant="ghost" 
                    className="w-full text-foreground hover:bg-secondary rounded-none group-hover:bg-secondary"
                    onClick={() => handleMarkWorn(outfit.id)}
                    disabled={updateMutation.isPending}
                  >
                    <Check className="w-4 h-4 mr-2" /> Mark as Worn Today
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}