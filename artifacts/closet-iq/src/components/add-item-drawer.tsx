import { useState } from "react";
import {
  useExtractClothingAttributes,
  useCreateWardrobeItem,
  useProcessWardrobeImage,
  ExtractedAttributes,
  WardrobeItemInputCategory,
} from "@workspace/api-client-react";
import { Upload, Loader2, Sparkles, Scissors, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUpload } from "@/hooks/use-upload";
import { useQueryClient } from "@tanstack/react-query";
import { getListWardrobeItemsQueryKey, getGetWardrobeStatsQueryKey } from "@workspace/api-client-react";

type Step = "upload" | "processing" | "analyzing" | "review";

const WARMTH_LABELS = ["", "Very Light", "Light", "Medium", "Warm", "Very Warm"];
const SEASON_OPTIONS = ["spring", "summer", "fall", "winter"];

export default function AddItemDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [step, setStep] = useState<Step>("upload");
  const [objectPath, setObjectPath] = useState<string | null>(null);
  const [originalObjectPath, setOriginalObjectPath] = useState<string | null>(null);
  const [uncorrectedObjectPath, setUncorrectedObjectPath] = useState<string | null>(null);
  const [attributes, setAttributes] = useState<ExtractedAttributes | null>(null);
  const [stepLabel, setStepLabel] = useState("");
  const [bgRemovalFailed, setBgRemovalFailed] = useState(false);
  const [previewMode, setPreviewMode] = useState<"corrected" | "original">("corrected");

  const { uploadFile, isUploading } = useUpload();
  const processMutation = useProcessWardrobeImage();
  const extractMutation = useExtractClothingAttributes();
  const createMutation = useCreateWardrobeItem();
  const qc = useQueryClient();

  const reset = () => {
    setStep("upload");
    setObjectPath(null);
    setOriginalObjectPath(null);
    setUncorrectedObjectPath(null);
    setAttributes(null);
    setStepLabel("");
    setBgRemovalFailed(false);
    setPreviewMode("corrected");
  };

  const handleOpenChange = (v: boolean) => {
    if (!v) reset();
    onOpenChange(v);
  };

  const onFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      // Step 1: Upload to GCS
      const uploadedPath = await uploadFile(file);
      setOriginalObjectPath(uploadedPath);

      // Step 2: Background removal + color correction
      setStep("processing");
      setStepLabel("Removing background...");
      let processedPath = uploadedPath;
      try {
        const result = await processMutation.mutateAsync({
          data: { objectPath: uploadedPath },
        });
        processedPath = result.processedObjectPath;
        if (result.uncorrectedObjectPath) {
          setUncorrectedObjectPath(result.uncorrectedObjectPath);
        }
      } catch (err) {
        // Background removal failed — continue with original image, flag the UI
        console.warn("Background removal failed, using original image:", err);
        processedPath = uploadedPath;
        setBgRemovalFailed(true);
      }
      setObjectPath(processedPath);

      // Step 3: AI attribute extraction
      setStep("analyzing");
      setStepLabel("Analyzing garment...");
      const result = await extractMutation.mutateAsync({
        data: { imageUrl: processedPath },
      });

      setAttributes(result);
      setStep("review");
    } catch (err) {
      console.error("Add item flow failed:", err);
      reset();
    }
  };

  const handleSave = async () => {
    if (!objectPath || !attributes || !attributes.category) return;

    await createMutation.mutateAsync({
      data: {
        imageUrl: objectPath,
        originalImageUrl: originalObjectPath ?? undefined,
        category: attributes.category as WardrobeItemInputCategory,
        colors: attributes.colors?.filter(Boolean),
        silhouette: attributes.silhouette,
        sleeveLength: attributes.sleeveLength,
        neckline: attributes.neckline,
        material: attributes.material,
        seasons: attributes.seasons?.filter(Boolean),
        warmthLevel: attributes.warmthLevel,
        styleDescriptors: attributes.styleDescriptors?.filter(Boolean),
      },
    });

    qc.invalidateQueries({ queryKey: getListWardrobeItemsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetWardrobeStatsQueryKey() });
    handleOpenChange(false);
  };

  const toggleSeason = (season: string) => {
    if (!attributes) return;
    const current = attributes.seasons ?? [];
    const next = current.includes(season)
      ? current.filter((s) => s !== season)
      : [...current, season];
    setAttributes({ ...attributes, seasons: next });
  };

  // The currently-shown image path in the review preview
  const previewImagePath =
    previewMode === "original" && uncorrectedObjectPath
      ? uncorrectedObjectPath
      : objectPath;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[540px] p-0 gap-0 bg-background border-border rounded-none shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <DialogHeader className="p-6 border-b border-border bg-card shrink-0">
          <DialogTitle className="font-serif text-2xl font-normal">Add a piece</DialogTitle>
        </DialogHeader>

        <div className="p-6 overflow-y-auto flex-1">
          {/* ── Upload ── */}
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

          {/* ── Processing (bg removal) ── */}
          {step === "processing" && (
            <div className="flex flex-col items-center justify-center py-20 space-y-6">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <div className="absolute inset-0 border-t-2 border-foreground rounded-full animate-spin" />
                <Scissors className="w-8 h-8 text-foreground" />
              </div>
              <div className="text-center">
                <p className="font-medium text-foreground">{stepLabel}</p>
                <p className="text-sm text-muted-foreground mt-1">Isolating the garment</p>
              </div>
            </div>
          )}

          {/* ── Analyzing (AI extraction) ── */}
          {step === "analyzing" && (
            <div className="flex flex-col items-center justify-center py-20 space-y-6">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <div className="absolute inset-0 border-t-2 border-foreground rounded-full animate-spin" />
                <Sparkles className="w-8 h-8 text-foreground animate-pulse" />
              </div>
              <div className="text-center">
                <p className="font-medium text-foreground">{stepLabel}</p>
                <p className="text-sm text-muted-foreground mt-1">Identifying style, colour & fit</p>
              </div>
            </div>
          )}

          {/* ── Review ── */}
          {step === "review" && attributes && objectPath && (
            <div className="space-y-6 animate-in slide-in-from-right-4">
              {/* Background removal failure notice */}
              {bgRemovalFailed && (
                <div className="flex items-start gap-3 px-4 py-3 bg-amber-50 border border-amber-200 text-amber-800">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <p className="text-xs leading-relaxed">
                    Background removal failed — your original image was saved. You can retry from the item detail screen after adding it to your wardrobe.
                  </p>
                </div>
              )}

              {/* Image preview */}
              <div className="flex gap-5">
                <div className="shrink-0 space-y-0">
                  {/* Image frame */}
                  <div className="w-28 aspect-[3/4] bg-secondary border border-border overflow-hidden relative">
                    {/* Checkerboard pattern visible through transparency */}
                    <div
                      className="absolute inset-0"
                      style={{
                        backgroundImage:
                          "repeating-conic-gradient(#e5e5e5 0% 25%, #f5f5f5 0% 50%)",
                        backgroundSize: "12px 12px",
                      }}
                    />
                    <img
                      key={previewImagePath ?? ""}
                      src={`/api/storage/objects/${previewImagePath}`}
                      className="relative w-full h-full object-cover"
                      alt="Uploaded piece"
                    />
                  </div>

                  {/* Before / After toggle — only shown when both paths exist */}
                  {uncorrectedObjectPath && !bgRemovalFailed && (
                    <div className="flex border border-border mt-2 text-[9px] uppercase tracking-wider overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setPreviewMode("original")}
                        className={`flex-1 py-1.5 transition-colors ${
                          previewMode === "original"
                            ? "bg-foreground text-background"
                            : "bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Before
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode("corrected")}
                        className={`flex-1 py-1.5 transition-colors ${
                          previewMode === "corrected"
                            ? "bg-foreground text-background"
                            : "bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        After
                      </button>
                    </div>
                  )}

                  {/* Label under toggle */}
                  {uncorrectedObjectPath && !bgRemovalFailed && (
                    <p className="text-[9px] text-muted-foreground text-center mt-1 leading-tight">
                      {previewMode === "corrected" ? "Color corrected" : "Raw isolated"}
                    </p>
                  )}
                </div>

                <div className="space-y-3 flex-1 min-w-0">
                  {/* Category */}
                  <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Category
                    </Label>
                    <select
                      className="w-full h-9 px-3 bg-card border border-border text-sm text-foreground rounded-none focus:outline-none focus:ring-1 focus:ring-foreground"
                      value={attributes.category ?? ""}
                      onChange={(e) =>
                        setAttributes({ ...attributes, category: e.target.value as any })
                      }
                    >
                      <option value="">Select category</option>
                      {Object.values(WardrobeItemInputCategory).map((v) => (
                        <option key={v} value={v}>
                          {v.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Colors */}
                  <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Colors
                    </Label>
                    <Input
                      className="rounded-none border-border h-9 text-sm"
                      placeholder="e.g. navy blue, white"
                      value={attributes.colors?.join(", ") ?? ""}
                      onChange={(e) =>
                        setAttributes({
                          ...attributes,
                          colors: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                        })
                      }
                    />
                  </div>

                  {/* Material */}
                  <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Material
                    </Label>
                    <Input
                      className="rounded-none border-border h-9 text-sm"
                      placeholder="e.g. cotton, linen, denim"
                      value={attributes.material ?? ""}
                      onChange={(e) =>
                        setAttributes({ ...attributes, material: e.target.value || null })
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Second row of fields */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Silhouette / Fit
                  </Label>
                  <Input
                    className="rounded-none border-border h-9 text-sm"
                    placeholder="e.g. slim fit, oversized"
                    value={attributes.silhouette ?? ""}
                    onChange={(e) =>
                      setAttributes({ ...attributes, silhouette: e.target.value || null })
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Sleeve Length
                  </Label>
                  <Input
                    className="rounded-none border-border h-9 text-sm"
                    placeholder="e.g. short sleeve"
                    value={attributes.sleeveLength ?? ""}
                    onChange={(e) =>
                      setAttributes({ ...attributes, sleeveLength: e.target.value || null })
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Neckline
                  </Label>
                  <Input
                    className="rounded-none border-border h-9 text-sm"
                    placeholder="e.g. crew neck, v-neck"
                    value={attributes.neckline ?? ""}
                    onChange={(e) =>
                      setAttributes({ ...attributes, neckline: e.target.value || null })
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Warmth (1–5)
                  </Label>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() =>
                          setAttributes({
                            ...attributes,
                            warmthLevel: attributes.warmthLevel === n ? null : n,
                          })
                        }
                        className={`flex-1 h-9 text-sm border transition-colors ${
                          attributes.warmthLevel === n
                            ? "bg-foreground text-background border-foreground"
                            : "bg-card border-border text-muted-foreground hover:border-foreground"
                        }`}
                        title={WARMTH_LABELS[n]}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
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
                        attributes.seasons?.includes(s)
                          ? "bg-foreground text-background border-foreground"
                          : "bg-card border-border text-muted-foreground hover:border-foreground"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Style descriptors */}
              <div className="space-y-1.5">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Style Tags
                </Label>
                <Input
                  className="rounded-none border-border h-9 text-sm"
                  placeholder="e.g. casual, minimal, preppy"
                  value={attributes.styleDescriptors?.join(", ") ?? ""}
                  onChange={(e) =>
                    setAttributes({
                      ...attributes,
                      styleDescriptors: e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>

              {/* Actions */}
              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <Button
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  className="rounded-none border-border"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleSave}
                  disabled={createMutation.isPending || !attributes.category}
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
