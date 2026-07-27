import { useState, useEffect } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WardrobeItem, useDeleteWardrobeItem, useUpdateWardrobeItem, useMatchPiece, OutfitSuggestion } from "@workspace/api-client-react";
import { X, Trash2, Edit2, Sparkles, Check } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getListWardrobeItemsQueryKey, getGetWardrobeStatsQueryKey } from "@workspace/api-client-react";

export function WardrobeItemDetail({ 
  item, 
  open, 
  onOpenChange 
}: { 
  item: WardrobeItem | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const deleteMutation = useDeleteWardrobeItem();
  const updateMutation = useUpdateWardrobeItem();
  const matchMutation = useMatchPiece();
  const qc = useQueryClient();
  
  const [suggestions, setSuggestions] = useState<OutfitSuggestion[] | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<{
    category: string;
    colors: string;
    material: string;
    styleDescriptors: string;
  }>({
    category: "", colors: "", material: "", styleDescriptors: ""
  });

  useEffect(() => {
    if (item) {
      setEditForm({
        category: item.category || "",
        colors: item.colors?.join(", ") || "",
        material: item.material || "",
        styleDescriptors: item.styleDescriptors?.join(", ") || ""
      });
      setIsEditing(false);
      setSuggestions(null);
    }
  }, [item]);

  const handleDelete = async () => {
    if (!item) return;
    if (confirm("Are you sure you want to delete this piece?")) {
      await deleteMutation.mutateAsync({ id: item.id });
      qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
      qc.invalidateQueries({ queryKey: getGetWardrobeStatsQueryKey() });
      onOpenChange(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!item) return;
    await updateMutation.mutateAsync({
      id: item.id,
      data: {
        category: editForm.category as any,
        colors: editForm.colors.split(",").map(s => s.trim()).filter(Boolean),
        material: editForm.material,
        styleDescriptors: editForm.styleDescriptors.split(",").map(s => s.trim()).filter(Boolean)
      }
    });
    qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
    setIsEditing(false);
  };

  const handleMatch = async () => {
    if (!item) return;
    const res = await matchMutation.mutateAsync({
      data: { wardrobeItemId: item.id, count: 2 }
    });
    setSuggestions(res.suggestions);
  };

  if (!item) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setSuggestions(null); onOpenChange(v); }}>
      <DialogContent className="max-w-4xl p-0 gap-0 bg-background border-border rounded-none shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-center p-4 border-b border-border bg-card">
          <h2 className="font-serif text-xl font-normal">Piece Details</h2>
          <Button variant="ghost" size="icon" onClick={() => onOpenChange(false)} className="rounded-none">
            <X className="w-5 h-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="flex flex-col md:flex-row gap-6 p-6">
            <div className="w-full md:w-1/2 aspect-[3/4] bg-secondary relative border border-border shrink-0">
              <img src={`/api/storage${item.imageUrl}`} className="w-full h-full object-cover" alt="item" />
            </div>
            
            <div className="flex-1 space-y-8">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{item.category}</span>
                <div className="flex gap-2">
                  {isEditing ? (
                    <Button variant="outline" size="sm" className="h-8 rounded-none border-border" onClick={handleSaveEdit} disabled={updateMutation.isPending}>
                      <Check className="w-3 h-3 mr-2" /> Save
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" className="h-8 rounded-none border-border" onClick={() => setIsEditing(true)}>
                      <Edit2 className="w-3 h-3 mr-2" /> Edit
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="h-8 rounded-none border-border text-destructive hover:bg-destructive hover:text-destructive-foreground" onClick={handleDelete} disabled={deleteMutation.isPending}>
                    <Trash2 className="w-3 h-3 mr-2" /> Delete
                  </Button>
                </div>
              </div>

              {isEditing ? (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Category</Label>
                    <Input className="rounded-none border-border h-9" value={editForm.category} onChange={e => setEditForm({...editForm, category: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Colors</Label>
                    <Input className="rounded-none border-border h-9" value={editForm.colors} onChange={e => setEditForm({...editForm, colors: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Material</Label>
                    <Input className="rounded-none border-border h-9" value={editForm.material} onChange={e => setEditForm({...editForm, material: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Style</Label>
                    <Input className="rounded-none border-border h-9" value={editForm.styleDescriptors} onChange={e => setEditForm({...editForm, styleDescriptors: e.target.value})} />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-y-6 gap-x-4">
                  <div>
                    <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Colors</h4>
                    <div className="flex flex-wrap gap-2">
                      {item.colors?.map(c => (
                        <span key={c} className="text-sm text-foreground capitalize">{c}</span>
                      )) || "None"}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Material</h4>
                    <p className="text-sm text-foreground capitalize">{item.material || "Unknown"}</p>
                  </div>
                  <div className="col-span-2">
                    <h4 className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Style</h4>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {item.styleDescriptors?.map(s => (
                        <span key={s} className="px-2 py-1 bg-secondary text-xs uppercase tracking-wider text-secondary-foreground">
                          {s}
                        </span>
                      )) || "None"}
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-6 border-t border-border">
                <Button 
                  onClick={handleMatch} 
                  disabled={matchMutation.isPending || isEditing}
                  className="w-full h-12 rounded-none bg-foreground text-background hover:bg-foreground/90 text-sm tracking-wide"
                >
                  <Sparkles className="w-4 h-4 mr-2" /> 
                  {matchMutation.isPending ? "Finding matches..." : "Match This Piece"}
                </Button>
              </div>

              {suggestions && (
                <div className="space-y-4 pt-4 animate-in fade-in slide-in-from-top-4">
                  <h3 className="font-serif text-lg text-foreground border-b border-border pb-2">Ways to wear it</h3>
                  <div className="space-y-6">
                    {suggestions.map((s, idx) => (
                      <div key={idx} className="bg-card border border-border p-4 flex gap-4">
                        <div className="grid grid-cols-2 gap-1 w-24 shrink-0 bg-border p-px">
                           {s.items.map((it, i) => (
                             <div key={i} className="aspect-square bg-secondary relative">
                               {it.wardrobeItem?.imageUrl ? (
                                 <img src={`/api/storage${it.wardrobeItem.imageUrl}`} className="w-full h-full object-cover" />
                               ) : null}
                             </div>
                           ))}
                        </div>
                        <div className="flex-1">
                          <ul className="space-y-1">
                            {s.explanations.slice(0, 2).map((expl, i) => (
                              <li key={i} className="text-xs text-muted-foreground leading-relaxed flex items-start gap-2">
                                <span className="text-[8px] mt-1">•</span> {expl}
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