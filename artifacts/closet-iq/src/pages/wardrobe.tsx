import { useState, useEffect, useRef } from "react";
import { useListWardrobeItems, useGetWardrobeStats, useGetWardrobeInsights, useSemanticSearchWardrobe, ListWardrobeItemsCategory, WardrobeItem, WardrobeItemListResponse } from "@workspace/api-client-react";
import { Search, Plus, Info, Sparkles, Shirt } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import AddItemDrawer from "@/components/add-item-drawer";
import { WardrobeItemDetail } from "@/components/wardrobe-item-detail";

const CATEGORIES: { label: string; value: ListWardrobeItemsCategory | "all" }[] = [
  { label: "All", value: "all" },
  { label: "Tops", value: "tops" },
  { label: "Bottoms", value: "bottoms" },
  { label: "Dresses", value: "dresses" },
  { label: "Outerwear", value: "outerwear" },
  { label: "Shoes", value: "shoes" },
  { label: "Accessories", value: "accessories" },
  { label: "Gym", value: "gym_wear" },
  { label: "Swim", value: "swimwear" },
];

// A query is "semantic" if it contains a space or is longer than 18 chars.
// Simple single-word/color queries still go through fast SQL LIKE matching.
function isSemanticQuery(q: string): boolean {
  return q.trim().length > 0 && (q.includes(" ") || q.trim().length > 18);
}

export default function WardrobePage() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<ListWardrobeItemsCategory | "all">("all");
  const [isAddDrawerOpen, setIsAddDrawerOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<WardrobeItem | null>(null);
  const [semanticResults, setSemanticResults] = useState<WardrobeItemListResponse | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const semantic = isSemanticQuery(search);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: itemsData, isLoading: isItemsLoading } = useListWardrobeItems(
    {
      search: !semantic ? (search || undefined) : undefined,
      category: category === "all" ? undefined : category,
    },
    { query: { enabled: !semantic } as any }
  );

  const { mutate: runSemanticSearch, isPending: isSemanticPending } = useSemanticSearchWardrobe();

  // Debounce the semantic search so we don't fire on every keystroke
  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    if (!semantic) {
      setSemanticResults(null);
      return;
    }
    debounceTimer.current = setTimeout(() => {
      runSemanticSearch(
        { data: { query: search.trim() } },
        {
          onSuccess: (data) => setSemanticResults(data),
          onError: () => setSemanticResults({ items: [], total: 0 }),
        }
      );
    }, 600);
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [search, semantic]);

  const activeData = semantic ? semanticResults : itemsData;
  const isLoading = semantic ? isSemanticPending && !semanticResults : isItemsLoading;

  const { data: stats } = useGetWardrobeStats();
  const { data: insights } = useGetWardrobeInsights();

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-serif text-foreground">Wardrobe.</h1>
          <p className="text-muted-foreground font-light">
            {stats ? `${stats.totalItems} items curated` : "Loading..."}
          </p>
        </div>
        <Button 
          onClick={() => setIsAddDrawerOpen(true)}
          className="rounded-none bg-foreground text-background hover:bg-foreground/90 w-full sm:w-auto"
        >
          <Plus className="w-4 h-4 mr-2" /> Add Piece
        </Button>
      </div>

      {/* Insights Strip */}
      {insights && (
        <div className="bg-secondary/40 border border-border p-4 md:p-6 flex flex-col md:flex-row gap-6">
          <div className="flex items-start gap-3 flex-1 cursor-pointer group" onClick={() => insights.forgottenTreasures[0] && setSelectedItem(insights.forgottenTreasures[0])}>
            <Sparkles className="w-5 h-5 mt-0.5 text-muted-foreground group-hover:text-foreground transition-colors" />
            <div>
              <h3 className="font-medium text-foreground">Forgotten Treasures</h3>
              <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                You have {insights.forgottenTreasures.length} pieces that haven't seen the light of day recently.
              </p>
            </div>
          </div>
          <div className="w-px bg-border hidden md:block" />
          <div className="flex items-start gap-3 flex-1 cursor-pointer group" onClick={() => insights.mostWornItems[0] && setSelectedItem(insights.mostWornItems[0])}>
            <Info className="w-5 h-5 mt-0.5 text-muted-foreground group-hover:text-foreground transition-colors" />
            <div>
              <h3 className="font-medium text-foreground">Most Worn</h3>
              <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                {insights.mostWornItems.length > 0 
                  ? "You have some clear favorites forming your core capsule." 
                  : "Wear some outfits to generate insights."}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="sticky top-[73px] md:top-0 z-10 bg-background/95 backdrop-blur-md pb-4 pt-2 -mx-4 px-4 md:mx-0 md:px-0">
        <div className="flex flex-col gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder={'Search by color, or ask: \u201ceffortless brunch look\u201d\u2026'}
              className="pl-10 rounded-none bg-card border-border h-12 focus-visible:ring-1 focus-visible:ring-foreground"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {semantic && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-xs text-muted-foreground">
                <Sparkles className="w-3 h-3" />
                <span className="hidden sm:inline">AI search</span>
              </div>
            )}
          </div>
          <Tabs value={category} onValueChange={(v) => setCategory(v as any)} className="w-full">
            <TabsList className="w-full justify-start overflow-x-auto h-auto p-0 bg-transparent border-b border-border rounded-none flex-nowrap hide-scrollbar">
              {CATEGORIES.map(cat => (
                <TabsTrigger 
                  key={cat.value} 
                  value={cat.value}
                  className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:shadow-none bg-transparent px-4 py-3 font-medium text-muted-foreground data-[state=active]:text-foreground"
                >
                  {cat.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="space-y-3">
              <Skeleton className="aspect-[3/4] w-full rounded-none" />
              <Skeleton className="h-4 w-2/3 rounded-none" />
              <Skeleton className="h-3 w-1/3 rounded-none" />
            </div>
          ))}
        </div>
      ) : activeData?.items.length === 0 ? (
        <div className="text-center py-24 px-4 border border-dashed border-border">
          <Shirt className="w-12 h-12 text-muted-foreground mx-auto mb-4" strokeWidth={1} />
          <h3 className="text-xl font-serif text-foreground mb-2">No pieces found</h3>
          <p className="text-muted-foreground">
            {search || category !== "all" 
              ? "Try adjusting your filters." 
              : "Your wardrobe is empty. Start curating your digital closet."}
          </p>
          {(!search && category === "all") && (
            <Button 
              variant="outline" 
              className="mt-6 rounded-none border-border"
              onClick={() => setIsAddDrawerOpen(true)}
            >
              Add your first piece
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
          {activeData?.items.map(item => (
            <div key={item.id} className="group cursor-pointer" onClick={() => setSelectedItem(item)}>
              <div className="aspect-[3/4] bg-secondary relative overflow-hidden mb-3 border border-border">
                <img 
                  src={`/api/storage/objects/${item.imageUrl}`} 
                  alt="Clothing item" 
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out" 
                />
              </div>
              <div className="flex items-center justify-between">
                <p className="font-medium text-foreground text-sm capitalize">{item.category}</p>
                <div className="flex gap-1">
                  {item.colors?.slice(0, 3).map((color, i) => (
                    <div 
                      key={i} 
                      className="w-3 h-3 rounded-full border border-border/50" 
                      style={{ backgroundColor: color }}
                      title={color}
                    />
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-1 truncate">
                {item.styleDescriptors?.join(", ") || "Unstyled"}
              </p>
            </div>
          ))}
        </div>
      )}

      <AddItemDrawer open={isAddDrawerOpen} onOpenChange={setIsAddDrawerOpen} />
      <WardrobeItemDetail item={selectedItem} open={!!selectedItem} onOpenChange={(v) => !v && setSelectedItem(null)} />
    </div>
  );
}