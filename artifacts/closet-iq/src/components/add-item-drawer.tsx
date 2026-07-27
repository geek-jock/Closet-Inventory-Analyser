import { useState } from "react";
import { useExtractClothingAttributes, useCreateWardrobeItem, ExtractedAttributes } from "@workspace/api-client-react";
import { Upload, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUpload } from "@/hooks/use-upload";
import { useQueryClient } from "@tanstack/react-query";
import { getListWardrobeItemsQueryKey, getGetWardrobeStatsQueryKey } from "@workspace/api-client-react";

export default function AddItemDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [step, setStep] = useState<"upload" | "analyzing" | "review">("upload");
  const [objectPath, setObjectPath] = useState<string | null>(null);
  const [attributes, setAttributes] = useState<ExtractedAttributes | null>(null);
  
  const { uploadFile, isUploading } = useUpload();
  const extractMutation = useExtractClothingAttributes();
  const createMutation = useCreateWardrobeItem();
  const qc = useQueryClient();

  const reset = () => {
    setStep("upload");
    setObjectPath(null);
    setAttributes(null);
  };

  const handleOpenChange = (v: boolean) => {
    if (!v) reset();
    onOpenChange(v);
  };

  const onFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      // 1. Upload file
      const path = await uploadFile(file);
      setObjectPath(path);
      setStep("analyzing");

      // 2. Extract attributes
      // Assuming path is like `/objects/...`, the API expects a public URL or object path
      const result = await extractMutation.mutateAsync({
        data: { imageUrl: path }
      });
      
      setAttributes(result);
      setStep("review");
    } catch (err) {
      console.error(err);
      setStep("upload"); // fallback
    }
  };

  const handleSave = async () => {
    if (!objectPath || !attributes || !attributes.category) return;
    
    await createMutation.mutateAsync({
      data: {
        imageUrl: objectPath,
        category: attributes.category as any,
        colors: attributes.colors,
        silhouette: attributes.silhouette,
        material: attributes.material,
        seasons: attributes.seasons,
        styleDescriptors: attributes.styleDescriptors
      }
    });

    qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetWardrobeStatsQueryKey() });
    handleOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px] p-0 gap-0 bg-background border-border rounded-none shadow-xl overflow-hidden">
        <DialogHeader className="p-6 border-b border-border bg-card">
          <DialogTitle className="font-serif text-2xl font-normal">Add a piece</DialogTitle>
        </DialogHeader>

        <div className="p-6">
          {step === "upload" && (
            <div className="flex flex-col items-center justify-center py-12 border-2 border-dashed border-border bg-card hover:bg-secondary/50 transition-colors cursor-pointer relative">
              <input 
                type="file" 
                className="absolute inset-0 opacity-0 cursor-pointer" 
                accept="image/*"
                onChange={onFileSelect}
                disabled={isUploading}
              />
              <Upload className="w-10 h-10 text-muted-foreground mb-4" strokeWidth={1} />
              <h3 className="font-medium text-foreground">Upload a photo</h3>
              <p className="text-sm text-muted-foreground mt-1">Tap to select or drag and drop</p>
              {isUploading && (
                <div className="absolute inset-0 bg-background/80 flex items-center justify-center backdrop-blur-sm">
                  <Loader2 className="w-6 h-6 animate-spin text-foreground" />
                </div>
              )}
            </div>
          )}

          {step === "analyzing" && (
            <div className="flex flex-col items-center justify-center py-20 space-y-6">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <div className="absolute inset-0 border-t-2 border-foreground rounded-full animate-spin"></div>
                <Sparkles className="w-8 h-8 text-foreground animate-pulse" />
              </div>
              <p className="font-medium text-foreground animate-pulse">Analyzing garment...</p>
            </div>
          )}

          {step === "review" && attributes && objectPath && (
            <div className="space-y-6 animate-in slide-in-from-right-4">
              <div className="flex gap-6">
                <div className="w-32 aspect-[3/4] bg-secondary border border-border shrink-0">
                   <img src={`/api/storage/objects/${objectPath}`} className="w-full h-full object-cover" alt="Uploaded piece" />
                </div>
                <div className="space-y-4 flex-1">
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Category</Label>
                    <Input 
                      className="rounded-none border-border h-9" 
                      value={attributes.category || ""} 
                      onChange={(e) => setAttributes({...attributes, category: e.target.value as any})}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Colors</Label>
                    <Input 
                      className="rounded-none border-border h-9" 
                      value={attributes.colors?.join(", ") || ""} 
                      onChange={(e) => setAttributes({...attributes, colors: e.target.value.split(",").map(s => s.trim())})}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Style</Label>
                    <Input 
                      className="rounded-none border-border h-9" 
                      value={attributes.styleDescriptors?.join(", ") || ""} 
                      onChange={(e) => setAttributes({...attributes, styleDescriptors: e.target.value.split(",").map(s => s.trim())})}
                    />
                  </div>
                </div>
              </div>
              
              <div className="flex justify-end pt-4 border-t border-border">
                <Button 
                  onClick={handleSave}
                  disabled={createMutation.isPending}
                  className="rounded-none bg-foreground text-background hover:bg-foreground/90 px-8"
                >
                  {createMutation.isPending ? "Saving..." : "Add to Wardrobe"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}