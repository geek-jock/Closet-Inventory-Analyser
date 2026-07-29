import { useState } from "react";
import {
  useListPinterestReferences,
  useAnalyzePinterestImage,
  useGetStyleProfile,
  PinterestAnalysisResult,
  PinterestReference,
  StyleConceptNode,
} from "@workspace/api-client-react";
import {
  Upload,
  Sparkles,
  Image as ImageIcon,
  Trash2,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Minus,
} from "lucide-react";
import { useUpload } from "@/hooks/use-upload";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { getListPinterestReferencesQueryKey, getGetStyleProfileQueryKey } from "@workspace/api-client-react";

async function deletePinterestRef(id: number) {
  await fetch(`/api/pinterest/${id}`, { method: "DELETE" });
}

// ── Trend icon ────────────────────────────────────────────────────────────────
function TrendIcon({ trend }: { trend: string }) {
  if (trend === "growing") return <TrendingUp className="w-3 h-3 text-emerald-500" />;
  if (trend === "declining") return <TrendingDown className="w-3 h-3 text-muted-foreground/50" />;
  return <Minus className="w-3 h-3 text-muted-foreground/40" />;
}

// ── Concept card ──────────────────────────────────────────────────────────────
function ConceptCard({ node }: { node: StyleConceptNode }) {
  return (
    <div className="flex flex-col bg-card border border-border min-w-[140px] max-w-[160px] shrink-0 overflow-hidden">
      {/* Example image thumbnails */}
      {node.exampleImages && node.exampleImages.length > 0 ? (
        <div className="aspect-[3/2] bg-secondary overflow-hidden">
          <img
            src={`/api/storage/objects/${node.exampleImages[0]}`}
            alt={node.name}
            className="w-full h-full object-cover"
          />
        </div>
      ) : (
        <div className="aspect-[3/2] bg-secondary flex items-center justify-center">
          <Sparkles className="w-5 h-5 text-muted-foreground/30" strokeWidth={1} />
        </div>
      )}
      <div className="p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <p className="text-xs font-medium text-foreground leading-tight truncate">{node.name}</p>
          <TrendIcon trend={node.trend} />
        </div>
        <p className="text-[10px] text-muted-foreground">
          {node.occurrenceCount} {node.occurrenceCount === 1 ? "save" : "saves"}
        </p>
      </div>
    </div>
  );
}

// ── My Style section ──────────────────────────────────────────────────────────
function MyStyleSection() {
  const { data: profile, isLoading } = useGetStyleProfile();

  const hasConcepts = profile && profile.concepts.length > 0;
  const hasContexts = profile && profile.contexts.length > 0;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-serif text-foreground">My Style</h2>
        <div className="flex gap-3 overflow-x-auto pb-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="min-w-[140px] border border-border">
              <Skeleton className="aspect-[3/2] rounded-none" />
              <div className="p-3 space-y-1.5">
                <Skeleton className="h-3 w-20 rounded-none" />
                <Skeleton className="h-2 w-10 rounded-none" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!hasConcepts && !hasContexts) return null;

  return (
    <div className="space-y-6">
      {hasConcepts && (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xl font-serif text-foreground">My Style</h2>
            <p className="text-xs text-muted-foreground">Derived from your inspirations</p>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 md:mx-0 md:px-0">
            {profile.concepts.map((node) => (
              <ConceptCard key={node.id} node={node} />
            ))}
          </div>
        </div>
      )}

      {hasContexts && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-foreground uppercase tracking-wider">Occasions</h3>
          <div className="flex flex-wrap gap-2">
            {profile.contexts.map((node) => (
              <div
                key={node.id}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-secondary border border-border/50"
              >
                <span className="text-xs text-foreground">{node.name}</span>
                <TrendIcon trend={node.trend} />
                <span className="text-[10px] text-muted-foreground">{node.occurrenceCount}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Analysis result (shown immediately after upload) ──────────────────────────
function AnalysisResult({ result }: { result: PinterestAnalysisResult }) {
  const { styleDescriptors, recreatedItems, missingPieces, explanation } = result;
  return (
    <div className="mt-8 animate-in slide-in-from-bottom-4 duration-500 space-y-8">
      {styleDescriptors.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs uppercase tracking-wider text-muted-foreground">Aesthetic</h3>
          <div className="flex flex-wrap gap-2">
            {styleDescriptors.map((tag) => (
              <span key={tag} className="px-3 py-1 bg-foreground text-background text-xs uppercase tracking-wider">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {explanation && (
        <p className="text-sm text-muted-foreground leading-relaxed italic border-l-2 border-border pl-4">
          "{explanation}"
        </p>
      )}

      {recreatedItems && recreatedItems.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs uppercase tracking-wider text-muted-foreground">From your wardrobe</h3>
          <div className="grid grid-cols-4 gap-2">
            {recreatedItems.map((item, i) => (
              <div key={i} className="aspect-square bg-secondary border border-border relative overflow-hidden group/thumb">
                {(item as any).wardrobeItem?.imageUrl ? (
                  <>
                    <img
                      src={`/api/storage/objects/${(item as any).wardrobeItem.imageUrl}`}
                      className="w-full h-full object-cover"
                      alt={item.role}
                    />
                    <div className="absolute bottom-0 inset-x-0 py-1 px-1 bg-background/70 text-[8px] uppercase tracking-wider text-foreground text-center opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                      {item.role}
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[9px] text-muted-foreground uppercase tracking-wider gap-1">
                    <span className="text-border text-lg font-serif">+</span>
                    {item.role}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {missingPieces.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs uppercase tracking-wider text-muted-foreground">To complete the look</h3>
          <ul className="space-y-2">
            {missingPieces.map((piece, i) => (
              <li key={i} className="text-sm text-muted-foreground flex items-start gap-3">
                <span className="w-1 h-1 rounded-full bg-border mt-2 shrink-0" />
                {piece}
              </li>
            ))}
          </ul>
        </div>
      )}

      {recreatedItems?.length === 0 && missingPieces.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No matching items found. Add more pieces to your wardrobe to recreate this look.
        </p>
      )}
    </div>
  );
}

// ── Saved reference card ──────────────────────────────────────────────────────
function ReferenceCard({
  ref,
  onDelete,
}: {
  ref: PinterestReference & { recreatedItems?: Array<{ wardrobeItemId: number; role: string; wardrobeItem?: any }> };
  onDelete: (id: number) => void;
}) {
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (!confirm("Delete this inspiration?")) return;
    setDeleting(true);
    await onDelete(ref.id);
  };

  const recreated = (ref as any).recreatedItems ?? [];
  const missing = ref.missingPieces ?? [];

  return (
    <div className="bg-card border border-border group">
      <div className="flex flex-col sm:flex-row gap-0">
        <div className="sm:w-2/5 aspect-[3/4] bg-secondary relative shrink-0 overflow-hidden">
          <img
            src={`/api/storage/objects/${ref.imageUrl}`}
            alt="Inspiration"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex-1 p-5 flex flex-col min-w-0">
          <div className="flex items-start justify-between mb-4">
            <div className="flex flex-wrap gap-1.5">
              {ref.styleDescriptors?.map((tag) => (
                <span key={tag} className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-secondary text-secondary-foreground">
                  {tag}
                </span>
              ))}
              {(!ref.styleDescriptors || ref.styleDescriptors.length === 0) && (
                <span className="text-xs text-muted-foreground">Analysing…</span>
              )}
            </div>
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="shrink-0 ml-2 w-6 h-6 flex items-center justify-center text-muted-foreground hover:text-destructive transition-colors opacity-0 group-hover:opacity-100"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>

          {ref.analysisExplanation && (
            <p className="text-xs text-muted-foreground italic leading-relaxed mb-4 line-clamp-3">
              "{ref.analysisExplanation}"
            </p>
          )}

          {recreated.length > 0 && (
            <div className="mb-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">From your wardrobe</p>
              <div className="grid grid-cols-4 gap-1">
                {recreated.slice(0, 4).map((item: any, i: number) => (
                  <div key={i} className="aspect-square bg-secondary border border-border/50 overflow-hidden">
                    {item.wardrobeItem?.imageUrl ? (
                      <img
                        src={`/api/storage/objects/${item.wardrobeItem.imageUrl}`}
                        className="w-full h-full object-cover"
                        alt={item.role}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[8px] text-muted-foreground uppercase">
                        {item.role}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {missing.length > 0 && (
            <div className="mt-auto border-t border-border pt-4">
              <h4 className="text-[10px] uppercase tracking-wider text-foreground mb-2">To complete the look</h4>
              <ul className="space-y-1.5">
                {missing.slice(0, 3).map((piece: string, i: number) => (
                  <li key={i} className="text-xs text-muted-foreground flex items-start gap-2">
                    <div className="w-1 h-1 rounded-full bg-border mt-1.5 shrink-0" />
                    {piece}
                  </li>
                ))}
                {missing.length > 3 && (
                  <li className="text-xs text-muted-foreground pl-3">+{missing.length - 3} more</li>
                )}
              </ul>
            </div>
          )}

          {recreated.length === 0 && missing.length === 0 && !ref.analysisExplanation && (
            <p className="text-xs text-muted-foreground mt-auto">Analysis pending…</p>
          )}

          <p className="text-[10px] text-muted-foreground mt-4">
            {new Date(ref.createdAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function InspirationPage() {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [latestResult, setLatestResult] = useState<PinterestAnalysisResult | null>(null);
  const [latestImageUrl, setLatestImageUrl] = useState<string | null>(null);

  const { uploadFile, isUploading } = useUpload();
  const analyzeMutation = useAnalyzePinterestImage();
  const qc = useQueryClient();

  const { data: references, isLoading } = useListPinterestReferences();

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    setLatestResult(null);
    setLatestImageUrl(null);

    try {
      setIsAnalyzing(true);
      const path = await uploadFile(file);
      setLatestImageUrl(path);

      const result = await analyzeMutation.mutateAsync({
        data: { imageObjectPath: path },
      });
      setLatestResult(result);
      qc.invalidateQueries({ queryKey: getListPinterestReferencesQueryKey() });
      qc.invalidateQueries({ queryKey: getGetStyleProfileQueryKey() });
    } catch (err) {
      console.error("Inspiration analysis failed:", err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDelete = async (id: number) => {
    await deletePinterestRef(id);
    qc.invalidateQueries({ queryKey: getListPinterestReferencesQueryKey() });
  };

  const isBusy = isUploading || isAnalyzing;
  const hasHistory = !isLoading && references && references.length > 0;

  return (
    <div className="space-y-10 animate-in fade-in duration-500 pb-20">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-serif text-foreground">Inspiration.</h1>
        <p className="text-muted-foreground font-light">
          Upload looks you love — your style profile builds itself.
        </p>
      </div>

      {/* Upload zone */}
      <div className="relative border border-dashed border-border bg-card/50 overflow-hidden hover:bg-secondary/30 transition-colors group">
        <input
          type="file"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          accept="image/*"
          onChange={handleUpload}
          disabled={isBusy}
        />
        <div className="flex flex-col items-center justify-center py-14 text-center px-4">
          <div
            className={`w-14 h-14 rounded-full bg-secondary flex items-center justify-center mb-4 transition-transform ${
              isBusy ? "" : "group-hover:scale-110"
            }`}
          >
            {isBusy ? (
              <Sparkles className="w-5 h-5 text-foreground animate-pulse" />
            ) : (
              <Upload className="w-5 h-5 text-foreground" />
            )}
          </div>
          <h3 className="font-medium text-foreground text-base mb-1">
            {isUploading ? "Uploading…" : isAnalyzing ? "Analysing aesthetic…" : "Drop an inspiration image"}
          </h3>
          <p className="text-muted-foreground font-light text-sm max-w-sm">
            {isBusy
              ? "Finding matching pieces and updating your style profile…"
              : "Pinterest screenshot, editorial, or any outfit you love."}
          </p>
        </div>
      </div>

      {/* Latest analysis result */}
      {latestResult && latestImageUrl && (
        <div className="border border-border bg-card p-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex items-center gap-2 mb-6">
            <CheckCircle2 className="w-4 h-4 text-foreground" />
            <h2 className="font-serif text-lg text-foreground">Analysis complete</h2>
          </div>
          <div className="flex flex-col md:flex-row gap-6">
            <div className="md:w-1/3 aspect-[3/4] bg-secondary shrink-0 overflow-hidden border border-border">
              <img
                src={`/api/storage/objects/${latestImageUrl}`}
                alt="Uploaded inspiration"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex-1">
              <AnalysisResult result={latestResult} />
            </div>
          </div>
        </div>
      )}

      {/* My Style — concepts + contexts strip */}
      <MyStyleSection />

      {/* Saved inspirations */}
      {(hasHistory || isLoading) && (
        <div className="space-y-6">
          <h2 className="text-xl font-serif text-foreground border-b border-border pb-2">
            Saved Inspirations
          </h2>

          {isLoading ? (
            <div className="space-y-6">
              {[1, 2].map((i) => (
                <div key={i} className="border border-border bg-card flex gap-0">
                  <Skeleton className="w-2/5 aspect-[3/4] rounded-none" />
                  <div className="flex-1 p-5 space-y-3">
                    <Skeleton className="h-4 w-1/2 rounded-none" />
                    <Skeleton className="h-3 w-full rounded-none" />
                    <Skeleton className="h-3 w-4/5 rounded-none" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {references?.map((ref) => (
                <ReferenceCard
                  key={ref.id}
                  ref={ref as any}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {!isLoading && (!references || references.length === 0) && !latestResult && (
        <div className="text-center py-16 border border-border bg-card/30">
          <ImageIcon className="w-10 h-10 text-muted-foreground mx-auto mb-4" strokeWidth={1} />
          <p className="text-muted-foreground font-light">No inspiration added yet.</p>
          <p className="text-sm text-muted-foreground mt-1">
            Upload a Pinterest screenshot, editorial photo, or outfit you love.
          </p>
        </div>
      )}
    </div>
  );
}
