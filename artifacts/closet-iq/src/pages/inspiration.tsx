import { useState, useRef } from "react";
import {
  useListInspirations,
  useAnalyzeInspirationUrl,
  useAnalyzePinterestImage,
  useGetStyleProfile,
  useDeleteInspiration,
  PinterestAnalysisResult,
  InspirationReference,
  StyleConceptNode,
  UrlAnalysisResult,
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
  Link as LinkIcon,
  ShoppingBag,
  AlertCircle,
} from "lucide-react";
import { useUpload } from "@/hooks/use-upload";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListInspirationsQueryKey,
  getGetStyleProfileQueryKey,
} from "@workspace/api-client-react";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns a displayable src for an imageUrl (may be storage path OR absolute URL) */
function getImageSrc(imageUrl: string): string {
  if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) return imageUrl;
  return `/api/storage/objects/${imageUrl}`;
}

const SOURCE_LABELS: Record<string, string> = {
  upload: "Upload",
  pinterest_pin: "Pinterest",
  pinterest_board: "Pinterest Board",
  instagram: "Instagram",
  tiktok: "TikTok",
  shopping: "Shopping",
};

const SOURCE_COLORS: Record<string, string> = {
  upload: "bg-secondary text-secondary-foreground",
  pinterest_pin: "bg-red-50 text-red-700 border border-red-200",
  pinterest_board: "bg-red-50 text-red-700 border border-red-200",
  instagram: "bg-purple-50 text-purple-700 border border-purple-200",
  tiktok: "bg-slate-900 text-white",
  shopping: "bg-emerald-50 text-emerald-700 border border-emerald-200",
};

function SourceBadge({ sourceType }: { sourceType?: string }) {
  const type = sourceType ?? "upload";
  if (type === "upload") return null;
  return (
    <span
      className={`text-[9px] uppercase tracking-widest px-2 py-0.5 font-medium ${SOURCE_COLORS[type] ?? SOURCE_COLORS.upload}`}
    >
      {SOURCE_LABELS[type] ?? type}
    </span>
  );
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
      {node.exampleImages && node.exampleImages.length > 0 ? (
        <div className="aspect-[3/2] bg-secondary overflow-hidden">
          <img
            src={getImageSrc(node.exampleImages[0])}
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

// ── Inline analysis result panel (after upload or URL) ────────────────────────
function AnalysisResultPanel({
  result,
  imageUrl,
}: {
  result: PinterestAnalysisResult | UrlAnalysisResult;
  imageUrl: string;
}) {
  const styleDescriptors = result.styleDescriptors ?? [];
  const recreatedItems = result.recreatedItems ?? [];
  const missingPieces = result.missingPieces ?? [];
  const explanation = (result as any).explanation ?? "";
  const shoppingData = (result as UrlAnalysisResult).shoppingData;
  const boardSummary = (result as UrlAnalysisResult).boardSummary;
  const sourceType = (result as UrlAnalysisResult).sourceType;

  return (
    <div className="border border-border bg-card p-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center gap-2 mb-6">
        <CheckCircle2 className="w-4 h-4 text-foreground" />
        <h2 className="font-serif text-lg text-foreground">Analysis complete</h2>
        {sourceType && <SourceBadge sourceType={sourceType} />}
      </div>

      <div className="flex flex-col md:flex-row gap-6">
        <div className="md:w-1/3 aspect-[3/4] bg-secondary shrink-0 overflow-hidden border border-border">
          <img src={getImageSrc(imageUrl)} alt="Inspiration" className="w-full h-full object-cover" />
        </div>

        <div className="flex-1 space-y-6">
          {/* Style tags */}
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

          {/* Shopping analysis */}
          {shoppingData && (
            <div className="space-y-4">
              {(shoppingData.productName || shoppingData.brand) && (
                <div>
                  {shoppingData.brand && (
                    <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{shoppingData.brand}</p>
                  )}
                  {shoppingData.productName && (
                    <p className="text-sm font-medium text-foreground">{shoppingData.productName}</p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-secondary p-3 text-center">
                  <p className="text-xl font-serif text-foreground">{shoppingData.compatibilityScore}</p>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-0.5">Wardrobe fit</p>
                </div>
                <div className="bg-secondary p-3 text-center">
                  <p className="text-xl font-serif text-foreground">{shoppingData.newOutfitCount}</p>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-0.5">New outfits</p>
                </div>
                <div className="bg-secondary p-3 text-center">
                  <p className="text-xl font-serif text-foreground">{shoppingData.styleAlignmentScore}</p>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-0.5">Style match</p>
                </div>
              </div>
              {shoppingData.explanation && (
                <p className="text-sm text-muted-foreground italic leading-relaxed border-l-2 border-border pl-4">
                  "{shoppingData.explanation}"
                </p>
              )}
            </div>
          )}

          {/* Board summary */}
          {boardSummary && (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                {(boardSummary as any).savedCount != null && (
                  <div className="bg-foreground text-background px-4 py-2 text-center">
                    <p className="text-2xl font-serif leading-none">{(boardSummary as any).savedCount}</p>
                    <p className="text-[9px] uppercase tracking-wider mt-1 opacity-70">pins saved</p>
                  </div>
                )}
                <div className="text-xs text-muted-foreground space-y-0.5">
                  <p>{boardSummary.analysedCount} pins analysed from board</p>
                  <p>Each saved as an individual inspiration</p>
                </div>
              </div>
              {boardSummary.recurringConcepts.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs uppercase tracking-wider text-muted-foreground">Recurring themes</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {boardSummary.recurringConcepts.map((c) => (
                      <span key={c} className="px-2 py-0.5 bg-secondary text-xs text-foreground">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {boardSummary.explanation && (
                <p className="text-sm text-muted-foreground italic leading-relaxed border-l-2 border-border pl-4">
                  "{boardSummary.explanation}"
                </p>
              )}
            </div>
          )}

          {/* Outfit analysis */}
          {!shoppingData && !boardSummary && (
            <>
              {explanation && (
                <p className="text-sm text-muted-foreground leading-relaxed italic border-l-2 border-border pl-4">
                  "{explanation}"
                </p>
              )}
              {recreatedItems.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs uppercase tracking-wider text-muted-foreground">From your wardrobe</h3>
                  <div className="grid grid-cols-4 gap-2">
                    {recreatedItems.map((item, i) => (
                      <div key={i} className="aspect-square bg-secondary border border-border relative overflow-hidden group/thumb">
                        {(item as any).wardrobeItem?.imageUrl ? (
                          <>
                            <img
                              src={getImageSrc((item as any).wardrobeItem.imageUrl)}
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
                <div className="space-y-2">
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Saved inspiration card ────────────────────────────────────────────────────
function InspirationCard({
  ref: inspiration,
  onDelete,
}: {
  ref: InspirationReference & { recreatedItems?: Array<{ wardrobeItemId: number; role: string; wardrobeItem?: any }> };
  onDelete: (id: number) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const deleteMutation = useDeleteInspiration();

  const handleDelete = async () => {
    if (!confirm("Delete this inspiration?")) return;
    setDeleting(true);
    try {
      await deleteMutation.mutateAsync({ id: inspiration.id });
      onDelete(inspiration.id);
    } finally {
      setDeleting(false);
    }
  };

  const recreated = (inspiration as any).recreatedItems ?? [];
  const missing = inspiration.missingPieces ?? [];
  const shopping = inspiration.shoppingData as any;
  const board = inspiration.boardSummary as any;
  const isShoppingType = inspiration.sourceType === "shopping";
  const isBoardType = inspiration.sourceType === "pinterest_board";

  return (
    <div className="bg-card border border-border group">
      <div className="flex flex-col sm:flex-row gap-0">
        {/* Image */}
        <div className="sm:w-2/5 aspect-[3/4] bg-secondary relative shrink-0 overflow-hidden">
          <img
            src={getImageSrc(inspiration.imageUrl)}
            alt="Inspiration"
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
          {inspiration.sourceType && inspiration.sourceType !== "upload" && (
            <div className="absolute top-2 left-2">
              <SourceBadge sourceType={inspiration.sourceType} />
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 p-5 flex flex-col min-w-0">
          <div className="flex items-start justify-between mb-4">
            <div className="flex flex-wrap gap-1.5">
              {inspiration.styleDescriptors?.map((tag) => (
                <span key={tag} className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-secondary text-secondary-foreground">
                  {tag}
                </span>
              ))}
              {(!inspiration.styleDescriptors || inspiration.styleDescriptors.length === 0) && (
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

          {/* Shopping view */}
          {isShoppingType && shopping && (
            <div className="space-y-3">
              {(shopping.brand || shopping.productName) && (
                <div>
                  {shopping.brand && <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{shopping.brand}</p>}
                  {shopping.productName && <p className="text-xs font-medium text-foreground">{shopping.productName}</p>}
                </div>
              )}
              <div className="flex gap-4">
                <div className="text-center">
                  <p className="text-lg font-serif text-foreground leading-none">{shopping.compatibilityScore}</p>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-1">Fit</p>
                </div>
                <div className="text-center">
                  <p className="text-lg font-serif text-foreground leading-none">{shopping.newOutfitCount}</p>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-1">Outfits</p>
                </div>
                <div className="text-center">
                  <p className="text-lg font-serif text-foreground leading-none">{shopping.styleAlignmentScore}</p>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-1">Match</p>
                </div>
              </div>
              {shopping.explanation && (
                <p className="text-xs text-muted-foreground italic leading-relaxed line-clamp-3">"{shopping.explanation}"</p>
              )}
              {inspiration.sourceUrl && (
                <a
                  href={inspiration.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                >
                  <LinkIcon className="w-3 h-3" />
                  View product
                </a>
              )}
            </div>
          )}

          {/* Board view */}
          {isBoardType && board && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">{board.analysedCount} pins analysed</p>
              {board.recurringConcepts?.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {board.recurringConcepts.slice(0, 5).map((c: string) => (
                    <span key={c} className="text-[10px] px-2 py-0.5 bg-secondary text-foreground">
                      {c}
                    </span>
                  ))}
                </div>
              )}
              {board.explanation && (
                <p className="text-xs text-muted-foreground italic leading-relaxed line-clamp-3">"{board.explanation}"</p>
              )}
              {inspiration.sourceUrl && (
                <a
                  href={inspiration.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                >
                  <LinkIcon className="w-3 h-3" />
                  View board
                </a>
              )}
            </div>
          )}

          {/* Outfit view (upload / pin / instagram / tiktok) */}
          {!isShoppingType && !isBoardType && (
            <>
              {inspiration.analysisExplanation && (
                <p className="text-xs text-muted-foreground italic leading-relaxed mb-4 line-clamp-3">
                  "{inspiration.analysisExplanation}"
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
                            src={getImageSrc(item.wardrobeItem.imageUrl)}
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
              {recreated.length === 0 && missing.length === 0 && !inspiration.analysisExplanation && (
                <p className="text-xs text-muted-foreground mt-auto">Analysis pending…</p>
              )}
            </>
          )}

          <p className="text-[10px] text-muted-foreground mt-4 pt-4 border-t border-border/50">
            {new Date(inspiration.createdAt).toLocaleDateString("en-GB", {
              day: "numeric", month: "short", year: "numeric",
            })}
          </p>
        </div>
      </div>
    </div>
  );
}

// ── URL input bar ─────────────────────────────────────────────────────────────
function UrlInputBar({
  onResult,
  disabled,
}: {
  onResult: (result: UrlAnalysisResult) => void;
  disabled?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const analyzeMutation = useAnalyzeInspirationUrl();
  const qc = useQueryClient();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || isAnalyzing) return;
    setError(null);
    setIsAnalyzing(true);
    try {
      const result = await analyzeMutation.mutateAsync({ data: { url: url.trim() } });
      onResult(result);
      qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
      qc.invalidateQueries({ queryKey: getGetStyleProfileQueryKey() });
      setUrl("");
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ??
        err?.message ??
        "Could not analyse this URL. Please try another.";
      setError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-2">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <LinkIcon className="w-4 h-4 text-muted-foreground" />
          </div>
          <Input
            type="url"
            placeholder="Paste a Pinterest, Instagram, TikTok or shopping URL…"
            className="pl-9 rounded-none border-border bg-card h-11 text-sm"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setError(null); }}
            disabled={disabled || isAnalyzing}
          />
        </div>
        <Button
          type="submit"
          disabled={!url.trim() || isAnalyzing || disabled}
          className="h-11 px-5 rounded-none bg-foreground text-background hover:bg-foreground/90 shrink-0"
        >
          {isAnalyzing ? "Analysing…" : "Analyse"}
        </Button>
      </form>
      {error && (
        <div className="flex items-start gap-2 text-sm text-destructive bg-destructive/5 border border-destructive/20 px-3 py-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function InspirationPage() {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [latestResult, setLatestResult] = useState<PinterestAnalysisResult | UrlAnalysisResult | null>(null);
  const [latestImageUrl, setLatestImageUrl] = useState<string | null>(null);

  const { uploadFile, isUploading } = useUpload();
  const analyzeMutation = useAnalyzePinterestImage();
  const qc = useQueryClient();

  const { data: inspirations, isLoading } = useListInspirations();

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
      const result = await analyzeMutation.mutateAsync({ data: { imageObjectPath: path } });
      setLatestResult(result);
      qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
      qc.invalidateQueries({ queryKey: getGetStyleProfileQueryKey() });
    } catch (err) {
      console.error("Inspiration upload analysis failed:", err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleUrlResult = (result: UrlAnalysisResult) => {
    setLatestResult(result);
    setLatestImageUrl(result.imageUrl);
  };

  const handleDelete = (id: number) => {
    qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
  };

  const isBusy = isUploading || isAnalyzing;
  const hasHistory = !isLoading && inspirations && inspirations.length > 0;

  return (
    <div className="space-y-10 animate-in fade-in duration-500 pb-20">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-serif text-foreground">Inspiration.</h1>
        <p className="text-muted-foreground font-light">
          Upload looks or paste URLs — your style profile builds itself.
        </p>
      </div>

      {/* Add inspiration: image upload + URL input */}
      <div className="space-y-3">
        {/* Image upload zone */}
        <div className="relative border border-dashed border-border bg-card/50 overflow-hidden hover:bg-secondary/30 transition-colors group">
          <input
            type="file"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
            accept="image/*"
            onChange={handleUpload}
            disabled={isBusy}
          />
          <div className="flex flex-col items-center justify-center py-10 text-center px-4">
            <div
              className={`w-12 h-12 rounded-full bg-secondary flex items-center justify-center mb-3 transition-transform ${isBusy ? "" : "group-hover:scale-110"}`}
            >
              {isBusy ? (
                <Sparkles className="w-5 h-5 text-foreground animate-pulse" />
              ) : (
                <Upload className="w-5 h-5 text-foreground" />
              )}
            </div>
            <h3 className="font-medium text-foreground text-sm mb-1">
              {isUploading ? "Uploading…" : isAnalyzing ? "Analysing…" : "Drop an image"}
            </h3>
            <p className="text-muted-foreground font-light text-xs max-w-xs">
              {isBusy ? "Finding matches and updating your style profile…" : "Screenshot, editorial, or any outfit photo."}
            </p>
          </div>
        </div>

        {/* Divider */}
        <div className="flex items-center gap-3">
          <div className="flex-1 h-px bg-border" />
          <span className="text-xs text-muted-foreground uppercase tracking-wider">or paste a URL</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        {/* URL input */}
        <UrlInputBar onResult={handleUrlResult} disabled={isBusy} />

        <p className="text-[10px] text-muted-foreground">
          Supports: Pinterest pins & boards · Instagram posts · TikTok videos · Shopping links (ASOS, Zara, Net-a-Porter…)
        </p>
      </div>

      {/* Latest analysis result */}
      {latestResult && latestImageUrl && (
        <AnalysisResultPanel result={latestResult} imageUrl={latestImageUrl} />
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
              {inspirations?.map((ins) => (
                <InspirationCard
                  key={ins.id}
                  ref={ins as any}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {!isLoading && (!inspirations || inspirations.length === 0) && !latestResult && (
        <div className="text-center py-16 border border-border bg-card/30">
          <ImageIcon className="w-10 h-10 text-muted-foreground mx-auto mb-4" strokeWidth={1} />
          <p className="text-muted-foreground font-light">No inspiration added yet.</p>
          <p className="text-sm text-muted-foreground mt-1">
            Upload an image or paste a URL from Pinterest, Instagram, or TikTok.
          </p>
        </div>
      )}
    </div>
  );
}
