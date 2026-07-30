import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  useListInspirations,
  useAnalyzeInspirationUrl,
  useAnalyzePinterestImage,
  useGetStyleProfile,
  useDeleteInspiration,
  useRepairInspirationImages,
  useListImportFailures,
  useRetryImportFailure,
  useRetryAllImportFailures,
  useDeleteImportFailure,
  getListImportFailuresQueryKey,
  PinterestAnalysisResult,
  InspirationReference,
  StyleConceptNode,
  UrlAnalysisResult,
  ImportFailure,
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
  ExternalLink,
  X,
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

function getImageSrc(imageUrl: string): string {
  if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) return imageUrl;
  return `/api/storage/objects/${imageUrl}`;
}

const SOURCE_LABELS: Record<string, string> = {
  upload: "Upload",
  pinterest_pin: "Pinterest",
  pinterest_board: "Board",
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
    <span className={`text-[9px] uppercase tracking-widest px-2 py-0.5 font-medium ${SOURCE_COLORS[type] ?? SOURCE_COLORS.upload}`}>
      {SOURCE_LABELS[type] ?? type}
    </span>
  );
}

function TrendIcon({ trend }: { trend: string }) {
  if (trend === "growing") return <TrendingUp className="w-3 h-3 text-emerald-500" />;
  if (trend === "declining") return <TrendingDown className="w-3 h-3 text-muted-foreground/50" />;
  return <Minus className="w-3 h-3 text-muted-foreground/40" />;
}

// ── RetryImage ────────────────────────────────────────────────────────────────
// Retries loading a failed image up to 3 times with exponential backoff.

interface RetryImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  fallback?: React.ReactNode;
}

function RetryImage({ src, alt, className, fallback, ...props }: RetryImageProps) {
  const [attempt, setAttempt] = useState(0);
  const [buster, setBuster] = useState("");
  const [failed, setFailed] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const MAX_RETRIES = 3;

  // Reset when src changes
  useEffect(() => {
    setAttempt(0);
    setBuster("");
    setFailed(false);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [src]);

  const handleError = useCallback(() => {
    if (attempt >= MAX_RETRIES) {
      setFailed(true);
      return;
    }
    const delay = 800 * Math.pow(2, attempt); // 800 ms, 1.6 s, 3.2 s
    timerRef.current = setTimeout(() => {
      setAttempt((a) => a + 1);
      setBuster(`?_r=${attempt + 1}`);
    }, delay);
  }, [attempt]);

  if (failed) {
    return (
      <div className={`${className ?? ""} flex items-center justify-center bg-secondary`}>
        {fallback ?? <ImageIcon className="w-6 h-6 text-muted-foreground/30" strokeWidth={1} />}
      </div>
    );
  }

  const resolvedSrc = src + buster;

  return (
    <img
      {...props}
      src={resolvedSrc}
      alt={alt}
      className={className}
      onError={handleError}
      referrerPolicy="no-referrer"
    />
  );
}

// ── Concept card ──────────────────────────────────────────────────────────────
function ConceptCard({ node }: { node: StyleConceptNode }) {
  return (
    <div className="flex flex-col bg-card border border-border min-w-[140px] max-w-[160px] shrink-0 overflow-hidden">
      {node.exampleImages && node.exampleImages.length > 0 ? (
        <div className="aspect-[3/2] bg-secondary overflow-hidden">
          <RetryImage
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
              <div key={node.id} className="flex items-center gap-1.5 px-3 py-1.5 bg-secondary border border-border/50">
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

// ── Analysis result panel ─────────────────────────────────────────────────────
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
          <RetryImage src={getImageSrc(imageUrl)} alt="Inspiration" className="w-full h-full object-cover" />
        </div>

        <div className="flex-1 space-y-6">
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
                      <span key={c} className="px-2 py-0.5 bg-secondary text-xs text-foreground">{c}</span>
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
                            <RetryImage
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

// ── Inspiration detail modal ───────────────────────────────────────────────────
type InspirationItem = InspirationReference & {
  recreatedItems?: Array<{ wardrobeItemId: number; role: string; wardrobeItem?: any }>;
};

function InspirationDetailModal({
  inspiration,
  onClose,
  onDelete,
}: {
  inspiration: InspirationItem;
  onClose: () => void;
  onDelete: (id: number) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const deleteMutation = useDeleteInspiration();

  const recreated = (inspiration as any).recreatedItems ?? [];
  const missing = inspiration.missingPieces ?? [];
  const shopping = inspiration.shoppingData as any;
  const board = inspiration.boardSummary as any;
  const isShoppingType = inspiration.sourceType === "shopping";

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Lock scroll
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const handleDelete = async () => {
    if (!confirm("Delete this inspiration?")) return;
    setDeleting(true);
    try {
      await deleteMutation.mutateAsync({ id: inspiration.id });
      onDelete(inspiration.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      aria-modal="true"
      role="dialog"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-background/80 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="relative z-10 w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[85dvh] overflow-y-auto bg-card border border-border shadow-2xl animate-in fade-in slide-in-from-bottom-4 sm:slide-in-from-bottom-0 sm:zoom-in-95 duration-200">
        {/* Close + actions bar */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-3 border-b border-border bg-card">
          <div className="flex items-center gap-2">
            <SourceBadge sourceType={inspiration.sourceType} />
            <span className="text-[10px] text-muted-foreground">
              {new Date(inspiration.createdAt).toLocaleDateString("en-GB", {
                day: "numeric", month: "short", year: "numeric",
              })}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {inspiration.sourceUrl && (
              <a
                href={inspiration.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                title="Open source"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-destructive transition-colors"
              title="Delete"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-col sm:flex-row gap-0">
          {/* Image */}
          <div className="sm:w-2/5 shrink-0">
            <div className="aspect-[3/4] bg-secondary overflow-hidden">
              {inspiration.imageBroken ? (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-secondary text-muted-foreground/40 px-4 text-center">
                  <AlertCircle className="w-8 h-8 shrink-0" strokeWidth={1} />
                  <p className="text-xs text-muted-foreground/60 leading-snug">
                    Image could not be loaded.<br />
                    {inspiration.sourceUrl && (
                      <span>Try opening the original source.</span>
                    )}
                  </p>
                </div>
              ) : (
                <RetryImage
                  src={getImageSrc(inspiration.imageUrl)}
                  alt="Inspiration"
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          </div>

          {/* Details */}
          <div className="flex-1 p-5 space-y-5 min-w-0">
            {/* Style tags */}
            {inspiration.styleDescriptors && inspiration.styleDescriptors.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[10px] uppercase tracking-wider text-muted-foreground">Aesthetic</h3>
                <div className="flex flex-wrap gap-1.5">
                  {inspiration.styleDescriptors.map((tag) => (
                    <span key={tag} className="px-2.5 py-0.5 bg-foreground text-background text-[10px] uppercase tracking-wider">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Shopping */}
            {isShoppingType && shopping && (
              <div className="space-y-3">
                {(shopping.brand || shopping.productName) && (
                  <div>
                    {shopping.brand && <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{shopping.brand}</p>}
                    {shopping.productName && <p className="text-sm font-medium text-foreground">{shopping.productName}</p>}
                  </div>
                )}
                <div className="flex gap-4">
                  <div className="text-center">
                    <p className="text-xl font-serif text-foreground leading-none">{shopping.compatibilityScore}</p>
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-1">Wardrobe fit</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xl font-serif text-foreground leading-none">{shopping.newOutfitCount}</p>
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-1">New outfits</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xl font-serif text-foreground leading-none">{shopping.styleAlignmentScore}</p>
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground mt-1">Style match</p>
                  </div>
                </div>
                {shopping.explanation && (
                  <p className="text-sm text-muted-foreground italic leading-relaxed border-l-2 border-border pl-3">
                    "{shopping.explanation}"
                  </p>
                )}
              </div>
            )}

            {/* Board */}
            {board && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">{board.analysedCount} pins analysed from board</p>
                {board.recurringConcepts?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {board.recurringConcepts.map((c: string) => (
                      <span key={c} className="text-[10px] px-2 py-0.5 bg-secondary text-foreground">{c}</span>
                    ))}
                  </div>
                )}
                {board.explanation && (
                  <p className="text-sm text-muted-foreground italic leading-relaxed border-l-2 border-border pl-3">
                    "{board.explanation}"
                  </p>
                )}
              </div>
            )}

            {/* Outfit */}
            {!isShoppingType && !board && (
              <>
                {inspiration.analysisExplanation && (
                  <p className="text-sm text-muted-foreground italic leading-relaxed border-l-2 border-border pl-3">
                    "{inspiration.analysisExplanation}"
                  </p>
                )}
                {recreated.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[10px] uppercase tracking-wider text-muted-foreground">From your wardrobe</h3>
                    <div className="grid grid-cols-4 gap-1.5">
                      {recreated.map((item: any, i: number) => (
                        <div key={i} className="aspect-square bg-secondary border border-border/50 overflow-hidden relative group/thumb">
                          {item.wardrobeItem?.imageUrl ? (
                            <>
                              <RetryImage
                                src={getImageSrc(item.wardrobeItem.imageUrl)}
                                className="w-full h-full object-cover"
                                alt={item.role}
                              />
                              <div className="absolute bottom-0 inset-x-0 py-1 bg-background/70 text-[8px] uppercase tracking-wider text-foreground text-center opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                                {item.role}
                              </div>
                            </>
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-[8px] text-muted-foreground uppercase gap-1">
                              <span className="text-border text-base font-serif">+</span>
                              {item.role}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {missing.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[10px] uppercase tracking-wider text-muted-foreground">To complete the look</h3>
                    <ul className="space-y-1.5">
                      {missing.map((piece: string, i: number) => (
                        <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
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
    </div>,
    document.body
  );
}

// ── Inspiration tile (small grid item) ────────────────────────────────────────
function InspirationTile({
  inspiration,
  onClick,
}: {
  inspiration: InspirationItem;
  onClick: () => void;
}) {
  return (
    <div className="group relative aspect-[3/4] bg-secondary overflow-hidden cursor-pointer border border-border/40 hover:border-border transition-colors">
      {/* Image */}
      {inspiration.imageBroken ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-secondary text-muted-foreground/40 px-3 text-center" onClick={onClick}>
          <AlertCircle className="w-5 h-5 shrink-0" strokeWidth={1.5} />
          <span className="text-[9px] uppercase tracking-widest leading-tight">Image unavailable</span>
        </div>
      ) : (
        <RetryImage
          src={getImageSrc(inspiration.imageUrl)}
          alt="Inspiration"
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          onClick={onClick}
        />
      )}

      {/* Source badge — top left */}
      {inspiration.sourceType && inspiration.sourceType !== "upload" && (
        <div className="absolute top-2 left-2 pointer-events-none">
          <SourceBadge sourceType={inspiration.sourceType} />
        </div>
      )}

      {/* External link — top right (only when sourceUrl present) */}
      {inspiration.sourceUrl && (
        <a
          href={inspiration.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="absolute top-2 right-2 w-6 h-6 bg-background/80 backdrop-blur-sm flex items-center justify-center text-foreground opacity-0 group-hover:opacity-100 transition-opacity hover:bg-background"
          title="Open source"
        >
          <ExternalLink className="w-3 h-3" />
        </a>
      )}

      {/* Style tags — bottom overlay on hover */}
      {inspiration.styleDescriptors && inspiration.styleDescriptors.length > 0 && (
        <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-background/90 to-transparent px-2 pt-6 pb-2 translate-y-1 opacity-0 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 pointer-events-none">
          <div className="flex flex-wrap gap-1">
            {inspiration.styleDescriptors.slice(0, 3).map((tag) => (
              <span key={tag} className="text-[8px] uppercase tracking-wider text-foreground/80">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Click target overlay */}
      <button
        className="absolute inset-0 w-full h-full"
        onClick={onClick}
        aria-label="View inspiration details"
      />
    </div>
  );
}

// ── Failed imports section ────────────────────────────────────────────────────
function FailedImportsSection() {
  const qc = useQueryClient();
  const { data: failures, isLoading } = useListImportFailures();
  const retryOneMutation = useRetryImportFailure();
  const retryAllMutation = useRetryAllImportFailures();
  const dismissMutation = useDeleteImportFailure();

  if (isLoading || !failures || failures.length === 0) return null;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: getListImportFailuresQueryKey() });
    qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
  };

  const handleRetryOne = async (failure: ImportFailure) => {
    try {
      await retryOneMutation.mutateAsync({ id: failure.id });
      invalidate();
    } catch { /* error shown via retrying state */ }
  };

  const handleDismiss = async (id: number) => {
    await dismissMutation.mutateAsync({ id });
    qc.invalidateQueries({ queryKey: getListImportFailuresQueryKey() });
  };

  const handleRetryAll = async () => {
    await retryAllMutation.mutateAsync();
    invalidate();
  };

  return (
    <div className="space-y-3 border border-amber-200 bg-amber-50/50 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
          <p className="text-sm font-medium text-amber-800">
            {failures.length} pin{failures.length !== 1 ? "s" : ""} failed to import
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="text-xs h-7 border-amber-300 text-amber-700 hover:bg-amber-100 shrink-0"
          disabled={retryAllMutation.isPending}
          onClick={handleRetryAll}
        >
          {retryAllMutation.isPending ? "Retrying…" : `Retry all ${failures.length}`}
        </Button>
      </div>

      <div className="space-y-2">
        {failures.map((failure) => (
          <div
            key={failure.id}
            className="flex items-center gap-3 bg-white border border-amber-100 px-3 py-2"
          >
            {/* Thumbnail */}
            <div className="w-8 h-10 bg-secondary shrink-0 overflow-hidden border border-border/40">
              <RetryImage
                src={failure.imageUrl}
                alt="Failed pin"
                className="w-full h-full object-cover"
              />
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <p className="text-xs text-foreground truncate">
                {failure.pinUrl
                  ? failure.pinUrl.replace("https://www.pinterest.com/pin/", "Pin ")
                  : "Pinterest pin"}
              </p>
              {failure.failureReason && (
                <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                  {failure.failureReason}
                </p>
              )}
            </div>

            {/* Source link */}
            {(failure.pinUrl ?? failure.boardUrl) && (
              <a
                href={failure.pinUrl ?? failure.boardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                title="Open original"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            {/* Retry */}
            <Button
              size="sm"
              variant="ghost"
              className="text-xs h-7 px-2 shrink-0 text-amber-700 hover:bg-amber-100"
              disabled={retryOneMutation.isPending}
              onClick={() => handleRetryOne(failure)}
            >
              Retry
            </Button>

            {/* Dismiss */}
            <button
              className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
              title="Dismiss"
              onClick={() => handleDismiss(failure.id)}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Board import progress bar ────────────────────────────────────────────────
interface BoardJobState {
  jobId: string;
  boardUrl: string;
  firstImageUrl: string;
  total: number;
  processed: number;
  saved: number;
  skipped: number;
  done: boolean;
}

function BoardImportProgress({
  job,
  onDone,
  onRetry,
}: {
  job: BoardJobState;
  onDone: () => void;
  onRetry: (boardUrl: string) => void;
}) {
  const pct = job.total > 0 ? Math.round((job.processed / job.total) * 100) : 0;
  const isDone = job.done;
  const hasSkipped = isDone && job.skipped > 0;
  const allSaved = isDone && job.skipped === 0;

  // Auto-dismiss only when everything was saved — hold open if there were failures
  useEffect(() => {
    if (!allSaved) return;
    const t = setTimeout(onDone, 2000);
    return () => clearTimeout(t);
  }, [allSaved, onDone]);

  return (
    <div className={`border bg-card p-5 animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-4 ${hasSkipped ? "border-amber-300" : "border-border"}`}>
      <div className="flex items-center gap-3">
        {job.firstImageUrl && (
          <div className="w-12 h-16 bg-secondary shrink-0 overflow-hidden border border-border">
            <RetryImage
              src={getImageSrc(job.firstImageUrl)}
              alt="Board"
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <p className={`text-sm font-medium ${hasSkipped ? "text-amber-700" : "text-foreground"}`}>
              {!isDone && "Importing pins from board…"}
              {allSaved && `Done — ${job.saved} pin${job.saved !== 1 ? "s" : ""} saved`}
              {hasSkipped && `${job.saved} saved · ${job.skipped} failed`}
            </p>
            <span className="text-xs text-muted-foreground tabular-nums">
              {job.processed}/{job.total}
            </span>
          </div>

          {/* Progress bar */}
          <div className="h-1 bg-secondary w-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${hasSkipped ? "bg-amber-400" : "bg-foreground"}`}
              style={{ width: `${isDone ? 100 : pct}%` }}
            />
          </div>

          {!isDone && (
            <p className="text-[10px] text-muted-foreground mt-1.5">
              Each pin is analysed individually — this may take a minute.
            </p>
          )}

          {hasSkipped && (
            <p className="text-[10px] text-amber-600 mt-1.5">
              Some pins couldn't be analysed. Retry to attempt them again — already-saved pins won't be duplicated.
            </p>
          )}
        </div>
      </div>

      {/* QC action row */}
      {isDone && (
        <div className="flex items-center gap-2 pt-1">
          {hasSkipped && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-7 border-amber-300 text-amber-700 hover:bg-amber-50"
              onClick={() => onRetry(job.boardUrl)}
            >
              Retry {job.skipped} failed pin{job.skipped !== 1 ? "s" : ""}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-xs h-7 text-muted-foreground ml-auto"
            onClick={onDone}
          >
            Dismiss
          </Button>
        </div>
      )}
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
  const [selectedInspiration, setSelectedInspiration] = useState<InspirationItem | null>(null);
  const [boardJob, setBoardJob] = useState<BoardJobState | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { uploadFile, isUploading } = useUpload();
  const analyzeMutation = useAnalyzePinterestImage();
  const urlAnalyzeMutation = useAnalyzeInspirationUrl();
  const repairMutation = useRepairInspirationImages();
  const qc = useQueryClient();

  const { data: inspirations, isLoading } = useListInspirations();

  const brokenCount = inspirations?.filter((i) => i.imageBroken).length ?? 0;

  // Silently repair broken images shortly after the list loads — no user action needed.
  // Guard with isPending/isSuccess so we only fire once per page load.
  useEffect(() => {
    if (brokenCount === 0 || repairMutation.isPending || repairMutation.isSuccess) return;
    const t = setTimeout(() => {
      repairMutation.mutate(undefined, {
        onSuccess: () => qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() }),
      });
    }, 1500);
    return () => clearTimeout(t);
  // repairMutation.mutate is stable; brokenCount drives re-evaluation
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokenCount]);

  // ── Board job polling ──────────────────────────────────────────────────────
  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const startPolling = useCallback((jobId: string) => {
    stopPolling();
    pollRef.current = setInterval(async () => {
      try {
        const r = await fetch(`/api/inspiration/board-status/${jobId}`);
        if (!r.ok) { stopPolling(); return; }
        const data = await r.json() as {
          status: string; total: number; processed: number;
          saved: number; skipped: number; done: boolean;
          firstImageUrl: string; boardUrl: string;
        };
        setBoardJob((prev) => prev ? { ...prev, ...data } : null);
        if (data.done) {
          stopPolling();
          qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetStyleProfileQueryKey() });
        }
      } catch { stopPolling(); }
    }, 2000);
  }, [stopPolling, qc]);

  useEffect(() => () => stopPolling(), [stopPolling]);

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

  const handleRetryBoard = useCallback(async (boardUrl: string) => {
    setBoardJob(null);
    try {
      const result = await urlAnalyzeMutation.mutateAsync({ data: { url: boardUrl } });
      handleUrlResult(result);
    } catch (err) {
      console.error("Board retry failed:", err);
    }
  // handleUrlResult is stable (defined below in same scope; no deps change it)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlAnalyzeMutation]);

  const handleUrlResult = (result: UrlAnalysisResult) => {
    if ((result as any).jobId) {
      // Board import — show progress bar and start polling
      const jobId = (result as any).jobId as string;
      setBoardJob({
        jobId,
        boardUrl: result.sourceUrl ?? "",
        firstImageUrl: result.imageUrl ?? "",
        total: result.boardSummary?.pinCount ?? 0,
        processed: 0,
        saved: 0,
        skipped: 0,
        done: false,
      });
      startPolling(jobId);
    } else {
      setLatestResult(result);
      setLatestImageUrl(result.imageUrl);
    }
  };

  const handleDelete = (_id: number) => {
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

      {/* Add inspiration */}
      <div className="space-y-3">
        <div className="relative border border-dashed border-border bg-card/50 overflow-hidden hover:bg-secondary/30 transition-colors group">
          <input
            type="file"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
            accept="image/*"
            onChange={handleUpload}
            disabled={isBusy}
          />
          <div className="flex flex-col items-center justify-center py-10 text-center px-4">
            <div className={`w-12 h-12 rounded-full bg-secondary flex items-center justify-center mb-3 transition-transform ${isBusy ? "" : "group-hover:scale-110"}`}>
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

        <div className="flex items-center gap-3">
          <div className="flex-1 h-px bg-border" />
          <span className="text-xs text-muted-foreground uppercase tracking-wider">or paste a URL</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        <UrlInputBar onResult={handleUrlResult} disabled={isBusy} />

        <p className="text-[10px] text-muted-foreground">
          Supports: Pinterest pins & boards · Instagram posts · TikTok videos · Shopping links (ASOS, Zara, Net-a-Porter…)
        </p>
      </div>

      {/* Failed import pins — persistent across sessions */}
      <FailedImportsSection />

      {/* Board import progress */}
      {boardJob && (
        <BoardImportProgress
          job={boardJob}
          onDone={() => setBoardJob(null)}
          onRetry={handleRetryBoard}
        />
      )}

      {/* Latest analysis result (single pins / uploads / shopping) */}
      {latestResult && latestImageUrl && (
        <AnalysisResultPanel result={latestResult} imageUrl={latestImageUrl} />
      )}

      {/* My Style */}
      <MyStyleSection />

      {/* Saved inspirations — tile grid */}
      {(hasHistory || isLoading) && (
        <div className="space-y-4">
          <h2 className="text-xl font-serif text-foreground border-b border-border pb-2">
            Saved Inspirations
          </h2>

          {isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <Skeleton key={i} className="aspect-[3/4] rounded-none" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {inspirations?.map((ins) => (
                <InspirationTile
                  key={ins.id}
                  inspiration={ins as InspirationItem}
                  onClick={() => setSelectedInspiration(ins as InspirationItem)}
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

      {/* Detail modal */}
      {selectedInspiration && (
        <InspirationDetailModal
          inspiration={selectedInspiration}
          onClose={() => setSelectedInspiration(null)}
          onDelete={(id) => {
            handleDelete(id);
            setSelectedInspiration(null);
          }}
        />
      )}
    </div>
  );
}
