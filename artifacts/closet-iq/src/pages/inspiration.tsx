import { useState, useRef, useEffect, useCallback, useMemo } from "react";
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
  useListPieceCategoryOverrides,
  useSetPieceCategoryOverride,
  getListPieceCategoryOverridesQueryKey,
  useGetPinterestAuthStatus,
  useDisconnectPinterest,
  getGetPinterestAuthStatusQueryKey,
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
  ArrowLeft,
  Plus,
  RotateCcw,
  ChevronDown,
  PencilLine,
  SlidersHorizontal,
  Check,
  Loader2,
} from "lucide-react";
import { useUpload } from "@/hooks/use-upload";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { cropPiece, generatePieceConcept, resetCropPiece } from "@workspace/api-client-react";
import {
  getListInspirationsQueryKey,
  getGetStyleProfileQueryKey,
} from "@workspace/api-client-react";

// ── Types ─────────────────────────────────────────────────────────────────────
function getImageSrc(imageUrl: string): string {
  if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) return imageUrl;
  if (imageUrl.startsWith("data:")) return imageUrl;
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

// ── ConceptCollage ─────────────────────────────────────────────────────────────
function ConceptCollage({
  images,
  name,
  className,
}: {
  images: string[];
  name: string;
  className?: string;
}) {
  const imgs = images.slice(0, 4);

  if (imgs.length >= 3) {
    // 2×2 collage (use up to 4 images)
    const cells = imgs.length === 4 ? imgs : [...imgs, imgs[0]];
    return (
      <div className={`grid grid-cols-2 grid-rows-2 gap-px bg-border ${className ?? ""}`}>
        {cells.slice(0, 4).map((src, i) => (
          <RetryImage
            key={i}
            src={getImageSrc(src)}
            alt={`${name} ${i + 1}`}
            className="w-full h-full object-cover"
          />
        ))}
      </div>
    );
  }

  if (imgs.length === 2) {
    // 1 large left + 1 right
    return (
      <div className={`grid grid-cols-2 gap-px bg-border ${className ?? ""}`}>
        {imgs.map((src, i) => (
          <RetryImage
            key={i}
            src={getImageSrc(src)}
            alt={`${name} ${i + 1}`}
            className="w-full h-full object-cover"
          />
        ))}
      </div>
    );
  }

  if (imgs.length === 1) {
    return (
      <RetryImage
        src={getImageSrc(imgs[0])}
        alt={name}
        className={`w-full h-full object-cover ${className ?? ""}`}
      />
    );
  }

  return (
    <div className={`flex items-center justify-center bg-secondary ${className ?? ""}`}>
      <Sparkles className="w-5 h-5 text-muted-foreground/30" strokeWidth={1} />
    </div>
  );
}

// ── StyleStrengthBar ───────────────────────────────────────────────────────────
function StyleStrengthBar({ proportion }: { proportion: number }) {
  const pct = Math.max(0, Math.min(1, proportion)) * 100;
  return (
    <div className="h-[2px] w-full bg-border">
      <div
        className="h-full bg-primary transition-all duration-700"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ── derive a short tagline from the concept name ───────────────────────────────
function deriveTagline(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("minimal")) return "Less is everything.";
  if (lower.includes("casual")) return "Effortless every day.";
  if (lower.includes("street")) return "The city as runway.";
  if (lower.includes("romantic")) return "Soft details, strong feeling.";
  if (lower.includes("classic") || lower.includes("timeless")) return "Enduring over trending.";
  if (lower.includes("bold") || lower.includes("avant")) return "Dressing as declaration.";
  if (lower.includes("bohemian") || lower.includes("boho")) return "Free spirit, layered stories.";
  if (lower.includes("sport") || lower.includes("athlet")) return "Movement as aesthetic.";
  if (lower.includes("luxe") || lower.includes("luxury")) return "Quality speaks first.";
  if (lower.includes("dark") || lower.includes("goth") || lower.includes("edge")) return "Intention in every shadow.";
  if (lower.includes("coastal") || lower.includes("beach")) return "Salt air, easy living.";
  if (lower.includes("vintage") || lower.includes("retro")) return "History worn forward.";
  return "A signature all your own.";
}

// ── RetryImage ────────────────────────────────────────────────────────────────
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
    const delay = 800 * Math.pow(2, attempt);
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

  return (
    <img
      {...props}
      src={src + buster}
      alt={alt}
      className={className}
      onError={handleError}
      referrerPolicy="no-referrer"
    />
  );
}
function ConceptCard({
  node,
  onClick,
  proportion,
  animationDelay,
}: {
  node: StyleConceptNode;
  onClick: () => void;
  proportion: number;
  animationDelay?: number;
}) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col bg-card border border-border overflow-hidden text-left hover:border-foreground/30 transition-colors group animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both"
      style={{ animationDelay: animationDelay !== undefined ? `${animationDelay}ms` : undefined }}
    >
      <div className="aspect-[3/2] bg-secondary overflow-hidden">
        <ConceptCollage
          images={node.exampleImages ?? []}
          name={node.name}
          className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
      <div className="p-3 space-y-1.5 flex-1">
        <div className="flex items-center justify-between gap-1">
          <p className="text-xs font-medium text-foreground leading-tight">{node.name}</p>
          <TrendIcon trend={node.trend} />
        </div>
        <p className="text-[10px] text-muted-foreground">
          {node.occurrenceCount} {node.occurrenceCount === 1 ? "save" : "saves"}
        </p>
      </div>
      <StyleStrengthBar proportion={proportion} />
    </button>
  );
}

function HeroConceptCard({
  node,
  onClick,
  proportion,
}: {
  node: StyleConceptNode;
  onClick: () => void;
  proportion: number;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex flex-col bg-card border border-border overflow-hidden text-left hover:border-foreground/30 transition-colors group animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both"
    >
      <div className="aspect-video w-full bg-secondary overflow-hidden relative">
        <ConceptCollage
          images={node.exampleImages ?? []}
          name={node.name}
          className="w-full h-full transition-transform duration-500 group-hover:scale-[1.02]"
        />
        {/* gradient scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-5">
          <div className="flex items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-widest text-white/60">Top style</p>
              <h2 className="text-2xl font-serif text-white leading-tight">{node.name}</h2>
              <p className="text-xs text-white/70 italic">{deriveTagline(node.name)}</p>
            </div>
            <div className="shrink-0 flex items-center gap-1 pb-0.5">
              <TrendIcon trend={node.trend} />
            </div>
          </div>
        </div>
      </div>
      <div className="px-5 py-3 flex items-center justify-between gap-4">
        <p className="text-[10px] text-muted-foreground">
          {node.occurrenceCount} {node.occurrenceCount === 1 ? "save" : "saves"}
        </p>
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Your dominant style</p>
      </div>
      <StyleStrengthBar proportion={proportion} />
    </button>
  );
}

function StyleDetailView({
  node,
  inspirations,
  onBack,
}: {
  node: StyleConceptNode;
  inspirations: InspirationItem[];
  onBack: () => void;
}) {
  const [selectedInspiration, setSelectedInspiration] = useState<InspirationItem | null>(null);
  const qc = useQueryClient();

  // Filter pins whose styleDescriptors include this concept's name (case-insensitive)
  const matchingPins = inspirations.filter((ins) =>
    ins.styleDescriptors?.some(
      (d) => d.toLowerCase() === node.name.toLowerCase()
    )
  );

  const handleDelete = () => {
    qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
  };

  const headerImage = node.exampleImages?.[0];
  const filmstripImages = node.exampleImages?.slice(1) ?? [];

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      {/* Back button */}
      <button
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        All styles
      </button>

      {/* Full-bleed header */}
      <div className="relative w-full aspect-video bg-secondary overflow-hidden border border-border">
        {headerImage ? (
          <RetryImage
            src={getImageSrc(headerImage)}
            alt={node.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Sparkles className="w-10 h-10 text-muted-foreground/30" strokeWidth={1} />
          </div>
        )}
        {/* gradient scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-5 space-y-1">
          <div className="flex items-end gap-2">
            <h2 className="text-2xl font-serif text-white leading-tight">{node.name}</h2>
            <div className="pb-0.5"><TrendIcon trend={node.trend} /></div>
          </div>
          <p className="text-xs text-white/60">
            {node.occurrenceCount} {node.occurrenceCount === 1 ? "save" : "saves"}
          </p>
        </div>
      </div>

      {/* Filmstrip of remaining example images */}
      {filmstripImages.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
          {filmstripImages.map((src, i) => (
            <div key={i} className="aspect-square w-16 shrink-0 bg-secondary overflow-hidden border border-border">
              <RetryImage
                src={getImageSrc(src)}
                alt={`${node.name} ${i + 2}`}
                className="w-full h-full object-cover"
              />
            </div>
          ))}
        </div>
      )}

      {/* Pins for this style */}
      <div className="space-y-3">
        <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
          Saved pins with this style
        </h3>
        {matchingPins.length === 0 ? (
          <div className="py-10 text-center border border-border bg-card/30">
            <Sparkles className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" strokeWidth={1} />
            <p className="text-sm text-muted-foreground">No saved pins matched to this style yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
            {matchingPins.map((ins) => (
              <InspirationTile
                key={ins.id}
                inspiration={ins}
                onClick={() => setSelectedInspiration(ins)}
              />
            ))}
          </div>
        )}
      </div>

      {selectedInspiration && (
        <InspirationDetailModal
          inspiration={selectedInspiration}
          onClose={() => setSelectedInspiration(null)}
          onDelete={(id) => {
            handleDelete();
            setSelectedInspiration(null);
          }}
        />
      )}
    </div>
  );
}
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
type InspirationItem = InspirationReference & {
  imageBroken?: boolean;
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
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
          <div className="sm:w-2/5 shrink-0">
            <div className="aspect-[3/4] bg-secondary overflow-hidden">
              {inspiration.imageBroken ? (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-secondary text-muted-foreground/40 px-4 text-center">
                  <AlertCircle className="w-8 h-8 shrink-0" strokeWidth={1} />
                  <p className="text-xs text-muted-foreground/60 leading-snug">
                    Image could not be loaded.<br />
                    {inspiration.sourceUrl && <span>Try opening the original source.</span>}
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

          <div className="flex-1 p-5 space-y-5 min-w-0">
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

// ── Inspiration tile ───────────────────────────────────────────────────────────
function InspirationTile({
  inspiration,
  onClick,
}: {
  inspiration: InspirationItem;
  onClick: () => void;
}) {
  return (
    <div className="group relative aspect-[3/4] bg-secondary overflow-hidden cursor-pointer border border-border/40 hover:border-border transition-colors">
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

      {inspiration.sourceType && inspiration.sourceType !== "upload" && (
        <div className="absolute top-2 left-2 pointer-events-none">
          <SourceBadge sourceType={inspiration.sourceType} />
        </div>
      )}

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
  currentBatch: number;
  totalBatches: number;
}

/** Renders a tqdm-style block-character progress bar, e.g. ████████░░░░░░░░░░░░ */
function TqdmBar({ value, max, width = 20 }: { value: number; max: number; width?: number }) {
  const filled = max > 0 ? Math.round((value / max) * width) : 0;
  return (
    <span className="font-mono text-[11px] tracking-tighter select-none">
      <span className="text-foreground">{"█".repeat(filled)}</span>
      <span className="text-foreground/20">{"░".repeat(width - filled)}</span>
    </span>
  );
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
  const isDone = job.done;
  const hasSkipped = isDone && job.skipped > 0;
  const allSaved = isDone && job.skipped === 0;

  // Auto-dismiss when everything succeeded
  useEffect(() => {
    if (!allSaved) return;
    const t = setTimeout(onDone, 3000);
    return () => clearTimeout(t);
  }, [allSaved, onDone]);

  const batchLabel = job.totalBatches > 0
    ? `Batch ${Math.min(job.currentBatch, job.totalBatches)}/${job.totalBatches}`
    : null;

  return (
    <div className={`border bg-card p-5 animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-3 ${hasSkipped ? "border-amber-300" : "border-border"}`}>
      <div className="flex items-start gap-3">
        {job.firstImageUrl && (
          <div className="w-10 h-14 bg-secondary shrink-0 overflow-hidden border border-border mt-0.5">
            <RetryImage src={getImageSrc(job.firstImageUrl)} alt="Board" className="w-full h-full object-cover" />
          </div>
        )}
        <div className="flex-1 min-w-0 space-y-2">
          {/* Status line */}
          <p className={`text-sm font-medium leading-tight ${hasSkipped ? "text-amber-700" : "text-foreground"}`}>
            {!isDone && "Importing pins…"}
            {allSaved && `Done — ${job.saved} pin${job.saved !== 1 ? "s" : ""} saved`}
            {hasSkipped && `${job.saved} saved · ${job.skipped} couldn't be analysed`}
          </p>

          {/* tqdm bar */}
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <TqdmBar value={job.processed} max={job.total} width={24} />
              <span className="text-[10px] text-muted-foreground tabular-nums whitespace-nowrap">
                {job.processed}/{job.total}
                {batchLabel && !isDone && (
                  <span className="ml-1.5 opacity-60">[{batchLabel}]</span>
                )}
              </span>
            </div>
            {/* Saved / failed counters */}
            {!isDone && job.processed > 0 && (
              <p className="text-[10px] text-muted-foreground tabular-nums">
                {job.saved} saved
                {job.skipped > 0 && <span className="text-amber-500 ml-2">{job.skipped} failed</span>}
              </p>
            )}
          </div>

          {!isDone && (
            <p className="text-[10px] text-muted-foreground">
              Processing {job.totalBatches > 0 ? `in ${job.totalBatches} batches of 25` : "pins"} — this may take a few minutes.
            </p>
          )}
          {hasSkipped && (
            <p className="text-[10px] text-amber-600">
              Retry to re-attempt failures — saved pins won't be duplicated.
            </p>
          )}
        </div>
      </div>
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

// ── Pinterest connect banner ──────────────────────────────────────────────────
function PinterestConnectBanner() {
  const qc = useQueryClient();
  const { data: status, isLoading } = useGetPinterestAuthStatus();
  const disconnectMutation = useDisconnectPinterest();
  const [flashMsg, setFlashMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Handle OAuth callback URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("pinterest_connected");
    const error = params.get("pinterest_error");
    if (connected === "1") {
      setFlashMsg({ type: "success", text: "Pinterest connected! Board imports will now fetch all pins." });
      qc.invalidateQueries({ queryKey: getGetPinterestAuthStatusQueryKey() });
      // Remove the query param without reloading
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState(null, "", cleanUrl);
    } else if (error) {
      const msgs: Record<string, string> = {
        access_denied: "Pinterest access was denied. You can try again.",
        token_exchange: "Could not exchange the Pinterest token. Please try again.",
        network: "Network error during Pinterest login. Please try again.",
        no_token: "Pinterest did not return a valid token. Please try again.",
      };
      setFlashMsg({ type: "error", text: msgs[error] ?? "Pinterest connection failed. Please try again." });
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState(null, "", cleanUrl);
    }
  }, [qc]);

  const handleConnect = () => {
    // Full browser navigation — Pinterest OAuth requires a real redirect.
    // returnPath is "/inspiration#add": the server splits on "#" so the query
    // param lands in window.location.search (not inside the fragment).
    window.location.href =
      "/api/pinterest-auth/connect?returnPath=" + encodeURIComponent("/inspiration#add");
  };

  const handleDisconnect = async () => {
    await disconnectMutation.mutateAsync();
    qc.invalidateQueries({ queryKey: getGetPinterestAuthStatusQueryKey() });
  };

  if (isLoading) return null;

  return (
    <div className="space-y-2">
      {flashMsg && (
        <div className={`flex items-start gap-2 text-xs px-3 py-2 border ${
          flashMsg.type === "success"
            ? "bg-green-50 text-green-700 border-green-200"
            : "bg-destructive/5 text-destructive border-destructive/20"
        }`}>
          {flashMsg.type === "success" ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <p>{flashMsg.text}</p>
          <button className="ml-auto shrink-0 opacity-60 hover:opacity-100" onClick={() => setFlashMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {status?.connected ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground border border-border bg-card px-3 py-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-green-600 shrink-0" />
          <span className="flex-1">
            Pinterest connected{status.username ? <> as <span className="font-medium text-foreground">@{status.username}</span></> : ""}
            {" "}— boards import all pins
          </span>
          <button
            className="text-muted-foreground hover:text-destructive transition-colors shrink-0"
            onClick={handleDisconnect}
            disabled={disconnectMutation.isPending}
          >
            {disconnectMutation.isPending ? "…" : "Disconnect"}
          </button>
        </div>
      ) : (
        <button
          onClick={handleConnect}
          className="w-full flex items-center gap-2.5 border border-border bg-card hover:bg-secondary/40 transition-colors px-3 py-2.5 text-left group"
        >
          <div className="w-7 h-7 rounded-full bg-red-100 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-red-600" aria-hidden>
              <path d="M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738a.36.36 0 0 1 .083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.632-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-foreground leading-tight">Connect Pinterest</p>
            <p className="text-[10px] text-muted-foreground leading-tight">Import all pins from large boards (100+)</p>
          </div>
          <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
        </button>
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
export default function InspirationPage() {
  // ── Tab state with hash sync ───────────────────────────────────────────────
  const getTabFromHash = (): TabId => {
    const hash = window.location.hash.replace("#", "");
    return (["styles", "saves", "pieces", "add"] as TabId[]).includes(hash as TabId)
      ? (hash as TabId)
      : "styles";
  };

  const [activeTab, setActiveTab] = useState<TabId>(getTabFromHash);
  // ID of an inspiration to auto-open when navigating from the Pieces tab
  const [preOpenSaveId, setPreOpenSaveId] = useState<number | undefined>();

  // Sync hash → state
  useEffect(() => {
    const onHashChange = () => setActiveTab(getTabFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Sync state → hash
  useEffect(() => {
    const current = window.location.hash.replace("#", "");
    if (current !== activeTab) {
      window.history.replaceState(null, "", `#${activeTab}`);
    }
  }, [activeTab]);

  const handleTabChange = (tab: TabId) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `#${tab}`);
  };

  // ── Scroll position memory ─────────────────────────────────────────────────
  const scrollPositions = useRef<Partial<Record<TabId, number>>>({});
  const prevTabRef = useRef<TabId>(activeTab);

  useEffect(() => {
    const prev = prevTabRef.current;
    if (prev !== activeTab) {
      const scrollEl = document.querySelector("main");
      if (scrollEl) scrollPositions.current[prev] = scrollEl.scrollTop;
      prevTabRef.current = activeTab;
      const saved = scrollPositions.current[activeTab] ?? 0;
      const scrollEl2 = document.querySelector("main");
      if (scrollEl2) scrollEl2.scrollTop = saved;
    }
  }, [activeTab]);

  // ── Data fetching ──────────────────────────────────────────────────────────
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [latestResult, setLatestResult] = useState<PinterestAnalysisResult | UrlAnalysisResult | null>(null);
  const [latestImageUrl, setLatestImageUrl] = useState<string | null>(null);
  const [boardJob, setBoardJob] = useState<BoardJobState | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { uploadFile, isUploading } = useUpload();
  const analyzeMutation = useAnalyzePinterestImage();
  const urlAnalyzeMutation = useAnalyzeInspirationUrl();
  const repairMutation = useRepairInspirationImages();
  const qc = useQueryClient();

  const { data: inspirations, isLoading } = useListInspirations();

  // ── Silently repair broken images after load ───────────────────────────────
  const brokenCount = inspirations?.filter((i) => (i as InspirationItem).imageBroken).length ?? 0;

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

  // ── Board polling ──────────────────────────────────────────────────────────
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
          currentBatch: number; totalBatches: number;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlAnalyzeMutation]);

  const handleUrlResult = (result: UrlAnalysisResult) => {
    if ((result as any).jobId) {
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
        currentBatch: 0,
        totalBatches: 0,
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
  const inspirationItems = (inspirations ?? []) as InspirationItem[];

  return (
    <div className="animate-in fade-in duration-500 pb-20">
      {/* Header */}
      <div className="space-y-1 mb-4">
        <h1 className="text-3xl font-serif text-foreground">Inspiration.</h1>
        <p className="text-muted-foreground font-light">
          Upload looks or paste URLs — your style profile builds itself.
        </p>
      </div>

      {/* Tab bar */}
      <TabBar active={activeTab} onChange={handleTabChange} />

      {/* Tab content */}
      <div className="mt-6">
        {activeTab === "styles" && (
          <StylesTab inspirations={inspirationItems} />
        )}

        {activeTab === "saves" && (
          <SavesTab
            inspirations={inspirationItems}
            isLoading={isLoading}
            onDelete={handleDelete}
            initialOpenId={preOpenSaveId}
          />
        )}

        {activeTab === "pieces" && (
          <PiecesTab
            inspirations={inspirationItems}
            isLoading={isLoading}
            onViewOutfit={(id) => {
              setPreOpenSaveId(id);
              handleTabChange("saves");
            }}
          />
        )}

        {activeTab === "add" && (
          <div className="space-y-6">
            {/* Failed import pins — shown first so users can retry before adding more */}
            <FailedImportsSection />
            <AddTab
              isBusy={isBusy}
              isUploading={isUploading}
              isAnalyzing={isAnalyzing}
              onUpload={handleUpload}
              onUrlResult={handleUrlResult}
              boardJob={boardJob}
              onBoardDone={() => setBoardJob(null)}
              onBoardRetry={handleRetryBoard}
              latestResult={latestResult}
              latestImageUrl={latestImageUrl}
            />
          </div>
        )}
      </div>

      {/* Floating + button (visible on all tabs except Add) */}
      {activeTab !== "add" && (
        <button
          onClick={() => handleTabChange("add")}
          className="fixed bottom-24 right-6 md:bottom-8 md:right-8 w-12 h-12 bg-foreground text-background flex items-center justify-center shadow-lg hover:bg-foreground/90 transition-colors z-30"
          title="Add inspiration"
          aria-label="Add inspiration"
        >
          <Plus className="w-5 h-5" />
        </button>
      )}
    </div>
  );
}

type TabId = "styles" | "saves" | "pieces" | "add";

function PieceDetailModal({
  piece,
  sourceInspirations,
  onClose,
  onReject,
  onViewOutfit,
}: {
  piece: PieceEntry;
  sourceInspirations: InspirationItem[];
  onClose: () => void;
  onReject: () => void;
  onViewOutfit: (id: number) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Use AI-extracted image as hero (served from cache — same key as PieceTile)
  const cleanImage = piece.inWardrobe && piece.wardrobeImageUrl ? piece.wardrobeImageUrl : null;
  const needsCrop = !cleanImage && piece.sourceImageUrls.length > 0;
  const cropSourceUrl = piece.sourceImageUrls[0] ?? "";
  const cropQuery = useQuery({
    queryKey: ["piece-crop", cropSourceUrl, piece.label.toLowerCase()],
    queryFn: () => cropPiece({ imageUrl: cropSourceUrl, pieceLabel: piece.label }),
    enabled: needsCrop,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const heroImage = cleanImage ?? cropQuery.data?.dataUrl ?? (piece.sourceImageUrls[0] ?? null);

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-8 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-sm max-h-[96dvh] overflow-y-auto animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-250"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hero image — AI-extracted product shot (served from cache) */}
        <div className="relative aspect-[4/5] bg-[#f5f5f5] overflow-hidden">
          {heroImage ? (
            <RetryImage
              src={getImageSrc(heroImage)}
              alt={piece.label}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : cropQuery.isLoading && cropSourceUrl ? (
            <img
              src={cropSourceUrl}
              alt=""
              aria-hidden
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-sm brightness-75"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-7xl font-serif text-black/10 uppercase select-none">
                {piece.label.charAt(0)}
              </span>
            </div>
          )}

          {/* Status badge — top left */}
          <div className="absolute top-0 left-0">
            <span className="block text-[9px] font-semibold uppercase tracking-[0.18em] px-3 py-2 bg-[#1a1a1a] text-white">
              {piece.inWardrobe ? "In wardrobe" : "Want list"}
            </span>
          </div>

          {/* Close button — top right */}
          <button
            onClick={onClose}
            className="absolute top-0 right-0 w-10 h-10 bg-[#1a1a1a] flex items-center justify-center text-white hover:bg-black transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Details */}
        <div className="px-5 pt-4 pb-6 space-y-4 bg-white">
          <div className="border-b border-black/8 pb-3">
            <h2 className="text-base font-medium text-black capitalize leading-snug tracking-wide">
              {piece.label}
            </h2>
            {piece.sourceCount > 0 && (
              <p className="text-[10px] text-black/40 uppercase tracking-widest mt-1">
                Spotted in {piece.sourceCount} look{piece.sourceCount !== 1 ? "s" : ""}
              </p>
            )}
          </div>

          {/* Source outfits — tapping navigates to the Saves tab and opens that outfit */}
          {sourceInspirations.length > 0 && (
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-black/40 mb-2">
                Seen in
              </p>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {sourceInspirations.slice(0, 8).map((ins) => (
                  <button
                    key={ins.id}
                    onClick={() => { onClose(); onViewOutfit(ins.id); }}
                    className="w-16 h-16 shrink-0 bg-[#f5f5f5] overflow-hidden relative group/thumb"
                    title="Open outfit"
                  >
                    <RetryImage
                      src={getImageSrc(ins.imageUrl)}
                      alt="Source outfit"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover/thumb:scale-105"
                    />
                    {/* Overlay hint */}
                    <div className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/20 transition-colors flex items-center justify-center">
                      <ArrowLeft className="w-3 h-3 text-white opacity-0 group-hover/thumb:opacity-100 rotate-180 transition-opacity" />
                    </div>
                  </button>
                ))}
              </div>
              <p className="text-[8px] text-black/30 mt-1.5 tracking-wider">Tap to open outfit</p>
            </div>
          )}

          {/* Wardrobe confirmation */}
          {piece.inWardrobe && piece.wardrobeImageUrl && (
            <div className="flex items-center gap-3 bg-[#f9f9f9] px-3 py-2.5">
              <div className="w-10 h-10 bg-[#efefef] overflow-hidden shrink-0">
                <RetryImage
                  src={getImageSrc(piece.wardrobeImageUrl)}
                  alt={piece.label}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-black/60 capitalize truncate">
                  {piece.label}
                </p>
                <p className="text-[9px] text-black/40 uppercase tracking-widest">In your wardrobe</p>
              </div>
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            </div>
          )}

          {/* Not for me */}
          <button
            onClick={onReject}
            className="w-full flex items-center justify-center gap-2 py-2.5 border border-black/10 text-[10px] font-semibold uppercase tracking-widest text-black/40 hover:text-black hover:border-black/30 transition-colors"
          >
            <X className="w-3 h-3" />
            Not for me
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function TabBar({
  active,
  onChange,
}: {
  active: TabId;
  onChange: (tab: TabId) => void;
}) {
  return (
    <div className="flex border-b border-border">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`relative px-4 py-3 text-sm font-medium transition-colors ${
            active === tab.id
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {tab.label}
          {active === tab.id && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground" />
          )}
        </button>
      ))}
    </div>
  );
}

const TABS: { id: TabId; label: string }[] = [
  { id: "styles", label: "Styles" },
  { id: "saves", label: "Saves" },
  { id: "pieces", label: "Pieces" },
  { id: "add", label: "Add" },
];

function AddTab({
  isBusy,
  isUploading,
  isAnalyzing,
  onUpload,
  onUrlResult,
  boardJob,
  onBoardDone,
  onBoardRetry,
  latestResult,
  latestImageUrl,
}: {
  isBusy: boolean;
  isUploading: boolean;
  isAnalyzing: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onUrlResult: (result: UrlAnalysisResult) => void;
  boardJob: BoardJobState | null;
  onBoardDone: () => void;
  onBoardRetry: (boardUrl: string) => void;
  latestResult: PinterestAnalysisResult | UrlAnalysisResult | null;
  latestImageUrl: string | null;
}) {
  return (
    <div className="space-y-6">
      {/* Upload zone */}
      <div className="relative border border-dashed border-border bg-card/50 overflow-hidden hover:bg-secondary/30 transition-colors group">
        <input
          type="file"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          accept="image/*"
          onChange={onUpload}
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

      <UrlInputBar onResult={onUrlResult} disabled={isBusy} />

      <PinterestConnectBanner />

      <p className="text-[10px] text-muted-foreground">
        Supports: Pinterest pins &amp; boards · Instagram posts · TikTok videos · Shopping links (ASOS, Zara, Net-a-Porter…)
      </p>

      {/* Board import progress */}
      {boardJob && (
        <BoardImportProgress
          job={boardJob}
          onDone={onBoardDone}
          onRetry={onBoardRetry}
        />
      )}

      {/* Latest analysis result */}
      {latestResult && latestImageUrl && (
        <AnalysisResultPanel result={latestResult} imageUrl={latestImageUrl} />
      )}
    </div>
  );
}

function StylesTab({
  inspirations,
}: {
  inspirations: InspirationItem[];
}) {
  const { data: profile, isLoading } = useGetStyleProfile();
  const [selectedConcept, setSelectedConcept] = useState<StyleConceptNode | null>(null);
  const [selectedContext, setSelectedContext] = useState<string | null>(null);

  if (selectedConcept) {
    return (
      <StyleDetailView
        node={selectedConcept}
        inspirations={inspirations}
        onBack={() => setSelectedConcept(null)}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="w-full aspect-video rounded-none" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="border border-border">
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

  const allConcepts = profile?.concepts ?? [];
  const contexts = profile?.contexts ?? [];

  if (allConcepts.length === 0 && contexts.length === 0) {
    return (
      <div className="py-16 text-center border border-border bg-card/30">
        <Sparkles className="w-10 h-10 text-muted-foreground/30 mx-auto mb-4" strokeWidth={1} />
        <p className="text-muted-foreground font-light">No style concepts yet.</p>
        <p className="text-sm text-muted-foreground mt-1">
          Add inspirations and your style profile will build itself.
        </p>
      </div>
    );
  }

  // Sort concepts by occurrenceCount descending
  const sortedConcepts = [...allConcepts].sort((a, b) => b.occurrenceCount - a.occurrenceCount);
  const heroConcept = sortedConcepts[0];
  const restConcepts = sortedConcepts.slice(1);

  // Compute total saves for proportion bars
  const totalSaves = allConcepts.reduce((sum, c) => sum + c.occurrenceCount, 0) || 1;

  // Filter concepts by selected occasion context
  // We fall back to showing all if no context overlap data
  const filteredRest = selectedContext
    ? restConcepts.filter((c) => {
        const pins = inspirations.filter((ins) =>
          ins.styleDescriptors?.some((d) => d.toLowerCase() === c.name.toLowerCase())
        );
        return pins.some((ins) =>
          ins.styleDescriptors?.some((d) => d.toLowerCase() === selectedContext.toLowerCase())
        );
      })
    : restConcepts;

  // If filter yields nothing, show all (graceful fallback)
  const displayRest = filteredRest.length > 0 ? filteredRest : (selectedContext ? restConcepts : restConcepts);

  return (
    <div className="space-y-8">
      {/* Occasions chip strip */}
      {contexts.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Occasions</h3>
          <div className="relative">
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
              {/* "All" chip */}
              <button
                onClick={() => setSelectedContext(null)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 border transition-colors text-xs ${
                  selectedContext === null
                    ? "bg-foreground text-background border-foreground"
                    : "bg-secondary border-border/50 text-foreground hover:border-foreground/30"
                }`}
              >
                All
              </button>
              {contexts.map((node) => (
                <button
                  key={node.id}
                  onClick={() => setSelectedContext(selectedContext === node.name ? null : node.name)}
                  className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 border transition-colors ${
                    selectedContext === node.name
                      ? "bg-foreground text-background border-foreground"
                      : "bg-secondary border-border/50 text-foreground hover:border-foreground/30"
                  }`}
                >
                  <span className="text-xs">{node.name}</span>
                  <TrendIcon trend={node.trend} />
                  <span className="text-[10px] opacity-60">{node.occurrenceCount}</span>
                </button>
              ))}
            </div>
            {/* right-edge fade */}
            <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-background to-transparent" />
          </div>
        </div>
      )}

      {/* Concepts editorial layout */}
      {sortedConcepts.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Derived from your inspirations — tap a style to explore it.</p>

          {/* Hero card — always shown, not affected by occasion filter */}
          {heroConcept && (
            <HeroConceptCard
              node={heroConcept}
              onClick={() => setSelectedConcept(heroConcept)}
              proportion={heroConcept.occurrenceCount / totalSaves}
            />
          )}

          {/* Editorial grid for the rest */}
          {displayRest.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {displayRest.map((node, index) => (
                <ConceptCard
                  key={node.id}
                  node={node}
                  onClick={() => setSelectedConcept(node)}
                  proportion={node.occurrenceCount / totalSaves}
                  animationDelay={(index + 1) * 40}
                />
              ))}
            </div>
          )}

          {displayRest.length === 0 && selectedContext && restConcepts.length > 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">No other styles match this occasion.</p>
          )}
        </div>
      )}
    </div>
  );
}

const REJECTED_PIECES_KEY = "closet-iq-rejected-pieces";

function loadRejected(): Set<string> {
  try {
    const raw = localStorage.getItem(REJECTED_PIECES_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function saveRejected(set: Set<string>) {
  try {
    localStorage.setItem(REJECTED_PIECES_KEY, JSON.stringify([...set]));
  } catch { /* ignore */ }
}

// ── Filter drawer components ──────────────────────────────────────────────────

function FilterDrawer({
  isOpen,
  onClose,
  title,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!isOpen) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 w-72 max-w-[85vw] h-full bg-background border-l border-border flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <h2 className="text-[11px] font-medium uppercase tracking-widest text-foreground">{title}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {children}
        </div>
        <div className="px-5 py-4 border-t border-border shrink-0">
          <button
            onClick={onClose}
            className="w-full py-2.5 text-[11px] font-medium uppercase tracking-widest bg-foreground text-background hover:bg-foreground/90 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h3 className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">{title}</h3>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function FilterToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button onClick={onChange} className="flex items-center gap-2.5 w-full text-left">
      <div
        className={`w-4 h-4 border shrink-0 flex items-center justify-center transition-colors ${
          checked ? "bg-foreground border-foreground" : "border-border/60"
        }`}
      >
        {checked && <Check className="w-2.5 h-2.5 text-background" strokeWidth={3} />}
      </div>
      <span
        className={`text-[11px] capitalize transition-colors ${
          checked ? "text-foreground font-medium" : "text-muted-foreground"
        }`}
      >
        {label}
      </span>
    </button>
  );
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 text-[9px] font-medium uppercase tracking-widest bg-foreground text-background">
      {label}
      <button
        onClick={onRemove}
        className="hover:opacity-70 transition-opacity ml-0.5"
        aria-label={`Remove filter: ${label}`}
      >
        <X className="w-2.5 h-2.5" />
      </button>
    </span>
  );
}

function PiecesTab({
  inspirations,
  isLoading,
  onViewOutfit,
}: {
  inspirations: InspirationItem[];
  isLoading: boolean;
  onViewOutfit: (id: number) => void;
}) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<PieceEntry | null>(null);
  const [rejectedLabels, setRejectedLabels] = useState<Set<string>>(loadRejected);
  const [showRejected, setShowRejected] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterCategories, setFilterCategories] = useState<Set<PieceCategory>>(new Set());
  const [filterStatus, setFilterStatus] = useState<"all" | "in-wardrobe" | "missing">("all");
  const [filterSourceTypes, setFilterSourceTypes] = useState<Set<string>>(new Set());

  // Piece category overrides (persisted per user+label)
  const overridesQuery = useListPieceCategoryOverrides();
  const setCategoryMutation = useSetPieceCategoryOverride();

  const overridesMap = useMemo(() => {
    const m = new Map<string, PieceCategory>();
    for (const o of overridesQuery.data ?? []) {
      m.set(o.pieceLabel, o.category as PieceCategory);
    }
    return m;
  }, [overridesQuery.data]);

  const handleCategoryChange = (label: string, newCat: PieceCategory) => {
    const normalised = label.toLowerCase().trim();
    setCategoryMutation.mutate(
      { data: { label: normalised, category: newCat } },
      { onSuccess: () => qc.invalidateQueries({ queryKey: getListPieceCategoryOverridesQueryKey() }) },
    );
  };

  // Pre-compute inspiration→sourceType map and unique source types for the source filter
  const inspirationTypeMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const ins of inspirations) m.set(ins.id, ins.sourceType);
    return m;
  }, [inspirations]);

  const availablePieceSourceTypes = useMemo(() => {
    const types = new Set<string>();
    for (const ins of inspirations) types.add(ins.sourceType);
    return [...types];
  }, [inspirations]);

  const hasActivePiecesFilters =
    filterCategories.size > 0 || filterStatus !== "all" || filterSourceTypes.size > 0;

  const rejectPiece = (label: string) => {
    setRejectedLabels((prev) => {
      const next = new Set(prev);
      next.add(label.toLowerCase().trim());
      saveRejected(next);
      return next;
    });
    setSelected(null);
  };

  const restorePiece = (label: string) => {
    setRejectedLabels((prev) => {
      const next = new Set(prev);
      next.delete(label.toLowerCase().trim());
      saveRejected(next);
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <Skeleton key={i} className="aspect-[3/4] rounded-none" />
        ))}
      </div>
    );
  }

  // ── Aggregate pieces from all inspirations ──────────────────────────────────
  const piecesMap = new Map<string, PieceEntry>();

  for (const ins of inspirations) {
    // Shopping URLs: the imageUrl IS the product shot (e.g. shoes on white bg).
    // Missing pieces on that pin are *complementary* items — they don't appear in
    // the product photo, so we must NOT use it as their extraction source.
    const isShopping = ins.sourceType === "shopping";
    const pinImageUrl = isShopping ? null : ins.imageUrl;
    const insId = ins.id;

    // Missing pieces — use the lifestyle/outfit photo as backdrop for AI extraction.
    // Shopping product shots are excluded (isShopping check above sets pinImageUrl=null)
    // so only real outfit photos are passed. Most extractions are correct; incorrect
    // ones can be dismissed with the × reject button on the tile.
    for (const piece of ins.missingPieces ?? []) {
      const key = piece.toLowerCase().trim();
      const existing = piecesMap.get(key);
      if (!existing) {
        piecesMap.set(key, {
          label: piece,
          inWardrobe: false,
          sourceImageUrls: pinImageUrl ? [pinImageUrl] : [],
          sourceInspirationIds: [insId],
          sourceCount: 1,
        });
      } else {
        existing.sourceCount++;
        if (pinImageUrl && !existing.sourceImageUrls.includes(pinImageUrl)) {
          existing.sourceImageUrls.push(pinImageUrl);
        }
        if (!existing.sourceInspirationIds.includes(insId)) {
          existing.sourceInspirationIds.push(insId);
        }
      }
    }

    // Recreated items — prefer wardrobe image; pin image used as context backdrop
    const recreated = (ins as any).recreatedItems ?? [];
    for (const item of recreated) {
      const label = (item.role ?? "Item") as string;
      const key = label.toLowerCase().trim();
      const existing = piecesMap.get(key);
      const wardrobeImg = item.wardrobeItem?.imageUrl as string | undefined;
      // For recreated items we can still use the pin image (it shows the actual outfit)
      const contextImg = ins.imageUrl;

      if (!existing) {
        piecesMap.set(key, {
          label,
          inWardrobe: true,
          wardrobeImageUrl: wardrobeImg,
          role: item.role,
          sourceImageUrls: contextImg ? [contextImg] : [],
          sourceInspirationIds: [insId],
          sourceCount: 1,
        });
      } else {
        existing.sourceCount++;
        if (contextImg && !existing.sourceImageUrls.includes(contextImg)) {
          existing.sourceImageUrls.push(contextImg);
        }
        if (!existing.sourceInspirationIds.includes(insId)) {
          existing.sourceInspirationIds.push(insId);
        }
        // Upgrade to "in wardrobe" if we now have a match
        if (!existing.inWardrobe) {
          existing.inWardrobe = true;
          existing.wardrobeImageUrl = wardrobeImg;
          existing.role = item.role;
        } else if (!existing.wardrobeImageUrl && wardrobeImg) {
          existing.wardrobeImageUrl = wardrobeImg;
        }
      }
    }
  }

  const allPieces = Array.from(piecesMap.values());

  if (allPieces.length === 0) {
    return (
      <div className="py-16 text-center border border-border bg-card/30">
        <Sparkles className="w-10 h-10 text-muted-foreground/30 mx-auto mb-4" strokeWidth={1} />
        <p className="text-muted-foreground font-light">No pieces aggregated yet.</p>
        <p className="text-sm text-muted-foreground mt-1">
          Once you analyse inspirations, missing pieces and wardrobe matches appear here.
        </p>
      </div>
    );
  }

  // Filter out rejected pieces (unless "show rejected" is toggled on)
  const filteredPieces = showRejected
    ? allPieces
    : allPieces.filter((p) => !rejectedLabels.has(p.label.toLowerCase().trim()));
  const hiddenCount = allPieces.length - filteredPieces.filter((p) => !rejectedLabels.has(p.label.toLowerCase().trim())).length;

  // Apply user-selected filters on top of the rejected filter
  let displayPieces = filteredPieces;
  if (filterCategories.size > 0) {
    displayPieces = displayPieces.filter((p) => {
      const cat = overridesMap.get(p.label.toLowerCase().trim()) ?? detectPieceCategory(p.label);
      return filterCategories.has(cat);
    });
  }
  if (filterStatus === "in-wardrobe") {
    displayPieces = displayPieces.filter((p) => p.inWardrobe);
  } else if (filterStatus === "missing") {
    displayPieces = displayPieces.filter((p) => !p.inWardrobe);
  }
  if (filterSourceTypes.size > 0) {
    displayPieces = displayPieces.filter((p) =>
      p.sourceInspirationIds.some((id) => filterSourceTypes.has(inspirationTypeMap.get(id) ?? ""))
    );
  }

  // Cluster filtered set by category — prefer DB override over auto-detection
  const byCategory = new Map<PieceCategory, PieceEntry[]>();
  for (const p of displayPieces) {
    const override = overridesMap.get(p.label.toLowerCase().trim());
    const cat = override ?? detectPieceCategory(p.label);
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat)!.push(p);
  }
  for (const [, items] of byCategory) {
    items.sort((a, b) => {
      if (a.inWardrobe !== b.inWardrobe) return a.inWardrobe ? -1 : 1;
      return b.sourceCount - a.sourceCount;
    });
  }

  const visibleCategories = PIECE_CATEGORY_ORDER.filter((c) => byCategory.has(c));

  // Colour-variant clusters (Tops tank/crop + Bottoms pant/jean only)
  const variantClusters = buildVariantClusters(byCategory, overridesMap);

  return (
    <>
      {/* Filter header — chips + filter button */}
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-1.5">
          {filterStatus !== "all" && (
            <FilterChip
              label={filterStatus === "in-wardrobe" ? "In wardrobe" : "Missing"}
              onRemove={() => setFilterStatus("all")}
            />
          )}
          {[...filterCategories].map((cat) => (
            <FilterChip
              key={cat}
              label={cat}
              onRemove={() =>
                setFilterCategories((prev) => { const n = new Set(prev); n.delete(cat); return n; })
              }
            />
          ))}
          {[...filterSourceTypes].map((src) => (
            <FilterChip
              key={src}
              label={SOURCE_LABELS[src] ?? src}
              onRemove={() =>
                setFilterSourceTypes((prev) => { const n = new Set(prev); n.delete(src); return n; })
              }
            />
          ))}
          {hasActivePiecesFilters && (
            <button
              onClick={() => { setFilterCategories(new Set()); setFilterStatus("all"); setFilterSourceTypes(new Set()); }}
              className="text-[9px] uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors px-1 py-1"
            >
              Clear all
            </button>
          )}
        </div>
        <button
          onClick={() => setFilterOpen(true)}
          className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 border transition-colors text-[10px] uppercase tracking-widest ${
            hasActivePiecesFilters
              ? "border-foreground bg-foreground text-background"
              : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
          }`}
        >
          <SlidersHorizontal className="w-3 h-3" />
          Filter{hasActivePiecesFilters
            ? ` (${filterCategories.size + (filterStatus !== "all" ? 1 : 0) + filterSourceTypes.size})`
            : ""}
        </button>
      </div>

      {/* Rejected pill */}
      {rejectedLabels.size > 0 && (
        <div className="flex items-center justify-end mb-2">
          <button
            onClick={() => setShowRejected((v) => !v)}
            className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors"
          >
            {showRejected ? "Hide rejected" : `${rejectedLabels.size} hidden — show`}
          </button>
        </div>
      )}

      <div className="space-y-8">
        {visibleCategories.map((cat) => {
          const items = byCategory.get(cat)!;
          return (
            <div key={cat} className="space-y-3">
              <div className="flex items-center gap-3">
                <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-widest">
                  {CATEGORY_DISPLAY_LABELS[cat] ?? cat}
                </h3>
                <div className="flex-1 h-px bg-border" />
                <span className="text-[10px] text-muted-foreground">{items.length}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {items
                  .filter((piece) => !variantClusters.isNonPrimary(piece))
                  .map((piece, i) => {
                    const cluster = variantClusters.getCluster(piece);
                    if (cluster) {
                      return (
                        <ClusteredPieceTile
                          key={piece.label}
                          cluster={cluster}
                          cat={cat}
                          overridesMap={overridesMap}
                          rejectedLabels={rejectedLabels}
                          onReject={rejectPiece}
                          onRestore={restorePiece}
                          onCategoryChange={handleCategoryChange}
                          onClick={setSelected}
                        />
                      );
                    }
                    return (
                      <PieceTile
                        key={i}
                        piece={piece}
                        currentCategory={cat}
                        isOverridden={overridesMap.has(piece.label.toLowerCase().trim())}
                        isRejected={rejectedLabels.has(piece.label.toLowerCase().trim())}
                        onCategoryChange={(newCat) => handleCategoryChange(piece.label, newCat)}
                        onReject={() => rejectPiece(piece.label)}
                        onRestore={() => restorePiece(piece.label)}
                        onClick={() => setSelected(piece)}
                      />
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>

      {displayPieces.length === 0 && hasActivePiecesFilters && (
        <div className="py-16 text-center border border-border bg-card/30">
          <SlidersHorizontal className="w-10 h-10 text-muted-foreground/30 mx-auto mb-4" strokeWidth={1} />
          <p className="text-muted-foreground font-light">No pieces match your filters.</p>
          <button
            onClick={() => { setFilterCategories(new Set()); setFilterStatus("all"); setFilterSourceTypes(new Set()); }}
            className="text-sm text-muted-foreground underline mt-2 hover:text-foreground transition-colors"
          >
            Clear filters
          </button>
        </div>
      )}

      {selected && (
        <PieceDetailModal
          piece={selected}
          sourceInspirations={inspirations.filter((ins) =>
            selected.sourceInspirationIds.includes(ins.id)
          )}
          onClose={() => setSelected(null)}
          onReject={() => rejectPiece(selected.label)}
          onViewOutfit={onViewOutfit}
        />
      )}

      <FilterDrawer isOpen={filterOpen} onClose={() => setFilterOpen(false)} title="Filter pieces">
        <FilterSection title="Category">
          {PIECE_CATEGORY_ORDER.map((cat) => (
            <FilterToggle
              key={cat}
              label={cat}
              checked={filterCategories.has(cat)}
              onChange={() =>
                setFilterCategories((prev) => {
                  const n = new Set(prev);
                  if (n.has(cat)) n.delete(cat); else n.add(cat);
                  return n;
                })
              }
            />
          ))}
        </FilterSection>

        <FilterSection title="Status">
          {(["all", "in-wardrobe", "missing"] as const).map((s) => (
            <FilterToggle
              key={s}
              label={s === "all" ? "All pieces" : s === "in-wardrobe" ? "In wardrobe" : "Missing / want list"}
              checked={filterStatus === s}
              onChange={() => setFilterStatus(s)}
            />
          ))}
        </FilterSection>

        {availablePieceSourceTypes.length > 1 && (
          <FilterSection title="Source">
            {availablePieceSourceTypes.map((src) => (
              <FilterToggle
                key={src}
                label={SOURCE_LABELS[src] ?? src}
                checked={filterSourceTypes.has(src)}
                onChange={() =>
                  setFilterSourceTypes((prev) => {
                    const n = new Set(prev);
                    if (n.has(src)) n.delete(src); else n.add(src);
                    return n;
                  })
                }
              />
            ))}
          </FilterSection>
        )}
      </FilterDrawer>
    </>
  );
}

interface PieceEntry {
  label: string;
  inWardrobe: boolean;
  wardrobeImageUrl?: string;
  role?: string;
  /** Inspiration-pin images that mentioned this piece (lifestyle photos — used for AI extraction) */
  sourceImageUrls: string[];
  /** IDs of the InspirationItems that mention this piece — for in-app "view outfit" navigation */
  sourceInspirationIds: number[];
  /** Total number of pin mentions */
  sourceCount: number;
}

type PieceCategory = "Tops" | "Bottoms" | "Dresses" | "Outerwear" | "Footwear" | "Bags" | "Accessories" | "Gym" | "Swimwear" | "Other";

function SavesTab({
  inspirations,
  isLoading,
  onDelete,
  initialOpenId,
}: {
  inspirations: InspirationItem[];
  isLoading: boolean;
  onDelete: (id: number) => void;
  initialOpenId?: number;
}) {
  const qc = useQueryClient();
  const [selectedInspiration, setSelectedInspiration] = useState<InspirationItem | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterSourceTypes, setFilterSourceTypes] = useState<Set<string>>(new Set());
  const [filterTags, setFilterTags] = useState<Set<string>>(new Set());
  const [dedupState, setDedupState] = useState<"idle" | "scanning" | "done">("idle");

  const handleDedup = async () => {
    if (dedupState === "scanning") return;
    setDedupState("scanning");
    try {
      await fetch("/api/inspiration/deduplicate-visual", { method: "POST" });
      // Give the background scan ~8 s then refresh — it's async server-side
      setTimeout(() => {
        qc.invalidateQueries({ queryKey: getListInspirationsQueryKey() });
        setDedupState("done");
        setTimeout(() => setDedupState("idle"), 3000);
      }, 8000);
    } catch {
      setDedupState("idle");
    }
  };

  const availableSaveSourceTypes = useMemo(() => {
    const types = new Set<string>();
    for (const ins of inspirations) types.add(ins.sourceType);
    return [...types];
  }, [inspirations]);

  const availableTags = useMemo(() => {
    const tags = new Set<string>();
    for (const ins of inspirations) {
      for (const d of ins.styleDescriptors ?? []) tags.add(d);
    }
    return [...tags].sort();
  }, [inspirations]);

  // Auto-open the outfit that was navigated to from the Pieces tab
  useEffect(() => {
    if (!initialOpenId || inspirations.length === 0) return;
    const match = inspirations.find((ins) => ins.id === initialOpenId);
    if (match) setSelectedInspiration(match);
  }, [initialOpenId, inspirations]);

  const hasActiveSavesFilters = filterSourceTypes.size > 0 || filterTags.size > 0;

  let displayInspirations = inspirations;
  if (filterSourceTypes.size > 0) {
    displayInspirations = displayInspirations.filter((ins) => filterSourceTypes.has(ins.sourceType));
  }
  if (filterTags.size > 0) {
    displayInspirations = displayInspirations.filter((ins) =>
      [...filterTags].some((tag) =>
        ins.styleDescriptors?.some((d) => d.toLowerCase() === tag.toLowerCase())
      )
    );
  }

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <Skeleton key={i} className="aspect-[3/4] rounded-none" />
        ))}
      </div>
    );
  }

  if (inspirations.length === 0) {
    return (
      <div className="py-16 text-center border border-border bg-card/30">
        <ImageIcon className="w-10 h-10 text-muted-foreground/30 mx-auto mb-4" strokeWidth={1} />
        <p className="text-muted-foreground font-light">No inspirations saved yet.</p>
        <p className="text-sm text-muted-foreground mt-1">
          Switch to the Add tab to upload an image or paste a URL.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Filter header — chips + filter button */}
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-1.5">
          {[...filterSourceTypes].map((src) => (
            <FilterChip
              key={src}
              label={SOURCE_LABELS[src] ?? src}
              onRemove={() =>
                setFilterSourceTypes((prev) => { const n = new Set(prev); n.delete(src); return n; })
              }
            />
          ))}
          {[...filterTags].map((tag) => (
            <FilterChip
              key={tag}
              label={tag}
              onRemove={() =>
                setFilterTags((prev) => { const n = new Set(prev); n.delete(tag); return n; })
              }
            />
          ))}
          {hasActiveSavesFilters && (
            <button
              onClick={() => { setFilterSourceTypes(new Set()); setFilterTags(new Set()); }}
              className="text-[9px] uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors px-1 py-1"
            >
              Clear all
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {/* Clean up duplicates */}
          <button
            onClick={handleDedup}
            disabled={dedupState === "scanning"}
            className={`flex items-center gap-1.5 px-3 py-1.5 border transition-colors text-[10px] uppercase tracking-widest ${
              dedupState === "done"
                ? "border-foreground/30 text-foreground/50"
                : dedupState === "scanning"
                ? "border-border text-muted-foreground cursor-wait"
                : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
            }`}
            title="Scan all saves for visually identical images and remove duplicates"
          >
            {dedupState === "scanning" ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : dedupState === "done" ? (
              <Check className="w-3 h-3" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            {dedupState === "scanning" ? "Scanning…" : dedupState === "done" ? "Done" : "Dedup"}
          </button>

          <button
            onClick={() => setFilterOpen(true)}
            className={`flex items-center gap-1.5 px-3 py-1.5 border transition-colors text-[10px] uppercase tracking-widest ${
              hasActiveSavesFilters
                ? "border-foreground bg-foreground text-background"
                : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            Filter{hasActiveSavesFilters ? ` (${filterSourceTypes.size + filterTags.size})` : ""}
          </button>
        </div>
      </div>

      {displayInspirations.length === 0 && hasActiveSavesFilters ? (
        <div className="py-16 text-center border border-border bg-card/30">
          <SlidersHorizontal className="w-10 h-10 text-muted-foreground/30 mx-auto mb-4" strokeWidth={1} />
          <p className="text-muted-foreground font-light">No saves match your filters.</p>
          <button
            onClick={() => { setFilterSourceTypes(new Set()); setFilterTags(new Set()); }}
            className="text-sm text-muted-foreground underline mt-2 hover:text-foreground transition-colors"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {displayInspirations.map((ins) => (
            <InspirationTile
              key={ins.id}
              inspiration={ins}
              onClick={() => setSelectedInspiration(ins)}
            />
          ))}
        </div>
      )}

      {selectedInspiration && (
        <InspirationDetailModal
          inspiration={selectedInspiration}
          onClose={() => setSelectedInspiration(null)}
          onDelete={(id) => {
            onDelete(id);
            setSelectedInspiration(null);
          }}
        />
      )}

      <FilterDrawer isOpen={filterOpen} onClose={() => setFilterOpen(false)} title="Filter saves">
        {availableSaveSourceTypes.length > 1 && (
          <FilterSection title="Source">
            {availableSaveSourceTypes.map((src) => (
              <FilterToggle
                key={src}
                label={SOURCE_LABELS[src] ?? src}
                checked={filterSourceTypes.has(src)}
                onChange={() =>
                  setFilterSourceTypes((prev) => {
                    const n = new Set(prev);
                    if (n.has(src)) n.delete(src); else n.add(src);
                    return n;
                  })
                }
              />
            ))}
          </FilterSection>
        )}

        {availableTags.length > 0 && (
          <FilterSection title="Style tags">
            {availableTags.slice(0, 30).map((tag) => (
              <FilterToggle
                key={tag}
                label={tag}
                checked={filterTags.has(tag)}
                onChange={() =>
                  setFilterTags((prev) => {
                    const n = new Set(prev);
                    if (n.has(tag)) n.delete(tag); else n.add(tag);
                    return n;
                  })
                }
              />
            ))}
          </FilterSection>
        )}
      </FilterDrawer>
    </>
  );
}

function detectPieceCategory(label: string): PieceCategory {
  const l = label.toLowerCase();

  // Swimwear — before Bottoms because "boardshort" contains "short"
  if (/swim|bikini|swimsuit|one.piece|boardshort|wetsuit/.test(l)) return "Swimwear";

  // Gym — before Tops (sports bra overlap) and Bottoms (legging overlap)
  if (/\bgym\b|sports?\s*bra|activewear|athletic|workout|legging/.test(l)) return "Gym";

  // Dresses — before Tops so "sundress" / "maxi dress" don't fall through
  // "maxi" alone is too broad (matches "maxi skirt") — require "maxi dress" / "maxi gown"
  if (/\bdress\b|gown|romper|jumpsuit|playsuit|sundress|slip.dress|shift.dress|maxi.dress|mini.dress/.test(l)) return "Dresses";

  // Outerwear — before Tops because jacket / blazer / coat all overlap
  if (/coat|trench|puffer|parka|anorak|outerwear|overcoat|\bjacket\b|\bblazer\b/.test(l)) return "Outerwear";

  // Tops — jacket, blazer, coat removed (caught above)
  if (/shirt|blouse|top|sweater|turtleneck|crop|cardigan|hoodie|vest|pullover|tank|tee|t-shirt|jumper|knitwear/.test(l)) return "Tops";

  // Bottoms — legging removed (caught by Gym above)
  if (/pant|jean|trouser|skirt|short|culotte|jogger|palazzo|wide.leg|flare|cargo|denim/.test(l)) return "Bottoms";

  if (/shoe|boot|sneaker|heel|loafer|sandal|mule|pump|flat|wedge|stiletto|oxford|platform|slipper/.test(l)) return "Footwear";
  if (/bag|purse|tote|clutch|backpack|handbag|satchel|crossbody|minaudière/.test(l)) return "Bags";
  if (/belt|scarf|hat|cap|beret|jewelry|jewellery|necklace|earring|bracelet|watch|sunglass|glove|ring|brooch|cuff|headband/.test(l)) return "Accessories";
  return "Other";
}

function PieceTile({
  piece,
  currentCategory,
  isOverridden,
  isRejected,
  onCategoryChange,
  onReject,
  onRestore,
  onClick,
}: {
  piece: PieceEntry;
  currentCategory: PieceCategory;
  isOverridden: boolean;
  isRejected: boolean;
  onCategoryChange: (cat: PieceCategory) => void;
  onReject: () => void;
  onRestore: () => void;
  onClick: () => void;
}) {
  const qc = useQueryClient();
  const [regenerating, setRegenerating] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!dropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [dropdownOpen]);

  // Wardrobe items use their stored image directly; all others go through AI extraction
  const cleanImage = piece.inWardrobe && piece.wardrobeImageUrl ? piece.wardrobeImageUrl : null;
  const needsCrop = !cleanImage && piece.sourceImageUrls.length > 0;
  const cropSourceUrl = piece.sourceImageUrls[0] ?? "";

  const cropQuery = useQuery({
    queryKey: ["piece-crop", cropSourceUrl, piece.label.toLowerCase()],
    queryFn: () => cropPiece({ imageUrl: cropSourceUrl, pieceLabel: piece.label }),
    enabled: needsCrop,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const aiDataUrl = cropQuery.data?.dataUrl ?? null;
  const cropLoading = cropQuery.isLoading || regenerating;
  const displayImage = cleanImage ?? aiDataUrl;

  // Regenerate — generate a concept image from the label text only (no source photo),
  // then update the React Query cache in-place so the tile shows it immediately.
  const handleRegenerate = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!cropSourceUrl || regenerating) return;
    setRegenerating(true);
    try {
      const result = await generatePieceConcept({ imageUrl: cropSourceUrl, pieceLabel: piece.label });
      qc.setQueryData(["piece-crop", cropSourceUrl, piece.label.toLowerCase()], result);
    } finally {
      setRegenerating(false);
    }
  };

  const canRegenerate = !cleanImage && needsCrop && !isRejected;

  return (
    <div className={`group relative bg-white ${isRejected ? "opacity-40" : ""}`}>
      {/* Image area — clickable button */}
      <button
        onClick={onClick}
        className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground"
      >
        {/* Image / placeholder — 4:5 portrait */}
        <div className="relative aspect-[4/5] overflow-hidden bg-[#f2f2f2]">
          {regenerating ? (
            /* Blur the source image while regeneration is in flight */
            <>
              {cropSourceUrl ? (
                <img
                  src={getImageSrc(cropSourceUrl)}
                  alt=""
                  aria-hidden
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover scale-105 blur-sm brightness-50"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-r from-[#f2f2f2] via-[#e8e8e8] to-[#f2f2f2] animate-pulse" />
              )}
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-white/90 animate-spin drop-shadow-sm" />
              </div>
            </>
          ) : displayImage ? (
            <RetryImage
              key={displayImage}
              src={getImageSrc(displayImage)}
              alt={piece.label}
              className="absolute inset-0 w-full h-full object-cover animate-in fade-in duration-500 group-hover:scale-105"
            />
          ) : cropLoading && cropSourceUrl ? (
            <img
              src={getImageSrc(cropSourceUrl)}
              alt=""
              aria-hidden
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover scale-105 blur-sm brightness-75"
            />
          ) : cropLoading ? (
            <div className="absolute inset-0 bg-gradient-to-r from-[#f2f2f2] via-[#e8e8e8] to-[#f2f2f2] animate-pulse" />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 transition-colors group-hover:bg-[#ebebeb]">
              <span className="text-[36px] font-serif text-black/10 uppercase select-none leading-none">
                {piece.label.charAt(0)}
              </span>
              <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-black/25 text-center leading-relaxed line-clamp-3">
                {piece.label}
              </p>
            </div>
          )}

          {/* Status badge — top-left */}
          <div className="absolute top-0 left-0">
            <span className="block text-[8px] font-semibold uppercase tracking-[0.18em] px-2 py-1.5 bg-[#1a1a1a] text-white leading-none">
              {piece.inWardrobe ? "In wardrobe" : "Want list"}
            </span>
          </div>

          {/* Source count — top-right (hidden when action buttons are visible) */}
          {piece.sourceCount > 1 && (
            <div className="absolute top-0 right-0 group-hover:opacity-0 transition-opacity">
              <span className="block text-[8px] font-medium px-2 py-1.5 bg-[#1a1a1a]/70 text-white/80 leading-none">
                ×{piece.sourceCount}
              </span>
            </div>
          )}

          {/* Regenerate button — bottom-right, visible on hover when image shown */}
          {canRegenerate && displayImage && (
            <button
              onClick={handleRegenerate}
              disabled={regenerating}
              className="absolute bottom-1.5 right-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 hover:bg-black transition-all z-10 disabled:cursor-not-allowed"
              aria-label="Regenerate image"
              title="Regenerate image"
            >
              <RotateCcw className={`w-3 h-3 ${regenerating ? "animate-spin" : ""}`} />
            </button>
          )}
        </div>
      </button>

      {/* Label + category badge — outside image button so dropdown doesn't nest inside <button> */}
      <div className="px-2 pt-2 pb-2.5 cursor-pointer" onClick={onClick}>
        <p className="text-[11px] font-medium text-foreground capitalize leading-snug line-clamp-2 tracking-wide">
          {piece.label}
        </p>

        {/* Category badge with inline dropdown */}
        <div
          ref={dropdownRef}
          className="relative mt-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => setDropdownOpen((v) => !v)}
            className="flex items-center gap-0.5 text-[9px] uppercase tracking-widest text-muted-foreground/60 hover:text-muted-foreground transition-colors"
            aria-label="Change category"
            title="Change category"
          >
            <span>{currentCategory}</span>
            {isOverridden && <PencilLine className="w-2 h-2 ml-0.5 text-foreground/40" />}
            <ChevronDown className="w-2.5 h-2.5 ml-0.5" />
          </button>

          {dropdownOpen && (
            <div className="absolute bottom-full left-0 z-50 bg-white border border-border shadow-lg py-1 min-w-[140px]">
              {PIECE_CATEGORY_ORDER.map((cat) => (
                <button
                  key={cat}
                  className={`w-full text-left px-3 py-1.5 text-[10px] uppercase tracking-wide transition-colors hover:bg-muted/50 ${
                    cat === currentCategory
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground"
                  }`}
                  onClick={() => {
                    onCategoryChange(cat);
                    setDropdownOpen(false);
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Reject / restore button — appears on hover, top-right corner */}
      {isRejected ? (
        <button
          onClick={(e) => { e.stopPropagation(); onRestore(); }}
          className="absolute top-0 right-0 w-7 h-7 flex items-center justify-center bg-white/90 border border-black/10 text-black/60 hover:text-black hover:bg-white transition-colors text-[9px] font-bold z-10"
          aria-label="Restore piece"
          title="Restore"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      ) : (
        <button
          onClick={(e) => { e.stopPropagation(); onReject(); }}
          className="absolute top-0 right-0 w-7 h-7 flex items-center justify-center bg-white/90 border border-black/10 text-black/30 hover:text-black hover:bg-white opacity-0 group-hover:opacity-100 transition-all z-10"
          aria-label="Not for me"
          title="Not for me"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

const PIECE_CATEGORY_ORDER: PieceCategory[] = [
  "Tops", "Bottoms", "Dresses", "Outerwear", "Footwear", "Bags", "Accessories", "Gym", "Swimwear", "Other",
];

/** Human-readable section header labels that differ from the internal category key */
const CATEGORY_DISPLAY_LABELS: Partial<Record<PieceCategory, string>> = {
  Outerwear: "Outerwear & Coats",
  Gym: "Gym Wear",
};

// ── Colour-variant clustering ─────────────────────────────────────────────────

/** Colour words stripped before computing a piece's "shape key". */
const COLOUR_STRIP_RE =
  /\b(white|black|gr[ae]y|beige|cream|ivory|ecru|nude|navy|blue|red|green|brown|tan|camel|caramel|rust|terracotta|sage|mint|blush|mauve|purple|lilac|lavender|yellow|orange|gold|silver|teal|olive|burgundy|wine|cobalt|coral|peach|taupe|khaki|charcoal|warm|cool|light|dark|bright|pale|deep|rich|muted|off)\b/gi;

const SHAPE_KEY_STOP_WORDS = new Set([
  "or","and","the","a","an","in","to","with","of","for","at","by","on","its",
  "this","that","from","define","balance","volume","look","style","sleek",
  "fitted","relaxed","oversized","structured",
]);

/** Jaccard threshold above which two pieces are treated as colour variants. */
const VARIANT_CLUSTER_THRESHOLD = 0.45;

const CLUSTERABLE_TOPS_RE = /tank|crop|sleeveless|bralette|cami|bodysuit/;
const CLUSTERABLE_BOTTOMS_RE = /pant|trouser|jean|culotte|palazzo|legging/;

function computeShapeKey(label: string): string[] {
  return label
    .toLowerCase()
    .replace(COLOUR_STRIP_RE, " ")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !SHAPE_KEY_STOP_WORDS.has(w));
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const w of setA) if (setB.has(w)) inter++;
  return inter / (setA.size + setB.size - inter);
}

function isVariantClusterable(cat: PieceCategory, label: string): boolean {
  const l = label.toLowerCase();
  if (cat === "Tops") return CLUSTERABLE_TOPS_RE.test(l);
  if (cat === "Bottoms") return CLUSTERABLE_BOTTOMS_RE.test(l);
  return false;
}

interface VariantCluster {
  primary: PieceEntry;
  variants: PieceEntry[]; // all pieces incl. primary, sorted by sourceCount desc
}

interface VariantClusterMap {
  /** Returns cluster if piece is the designated primary; undefined otherwise. */
  getCluster(piece: PieceEntry): VariantCluster | undefined;
  /** Returns true if this piece is a non-primary variant (skip in main grid). */
  isNonPrimary(piece: PieceEntry): boolean;
}

function buildVariantClusters(
  byCategory: Map<PieceCategory, PieceEntry[]>,
  overridesMap: Map<string, PieceCategory>,
): VariantClusterMap {
  const clusterOf = new Map<string, VariantCluster>();
  const nonPrimaryKeys = new Set<string>();

  for (const cat of ["Tops", "Bottoms"] as const) {
    const items = byCategory.get(cat) ?? [];
    const eligible = items.filter((p) => {
      const key = p.label.toLowerCase().trim();
      const effectiveCat = overridesMap.get(key) ?? cat;
      return effectiveCat === cat && isVariantClusterable(cat, p.label);
    });
    const keys = eligible.map((p) => computeShapeKey(p.label));

    const visited = new Set<number>();
    for (let i = 0; i < eligible.length; i++) {
      if (visited.has(i)) continue;
      const group: PieceEntry[] = [eligible[i]];
      visited.add(i);
      for (let j = i + 1; j < eligible.length; j++) {
        if (visited.has(j)) continue;
        if (jaccardSimilarity(keys[i], keys[j]) >= VARIANT_CLUSTER_THRESHOLD) {
          group.push(eligible[j]);
          visited.add(j);
        }
      }
      if (group.length < 2) continue;

      group.sort((a, b) => b.sourceCount - a.sourceCount);
      const cluster: VariantCluster = { primary: group[0], variants: group };
      for (let k = 0; k < group.length; k++) {
        const key = group[k].label.toLowerCase().trim();
        clusterOf.set(key, cluster);
        if (k > 0) nonPrimaryKeys.add(key);
      }
    }
  }

  return {
    getCluster: (p) => {
      const key = p.label.toLowerCase().trim();
      return nonPrimaryKeys.has(key) ? undefined : clusterOf.get(key);
    },
    isNonPrimary: (p) => nonPrimaryKeys.has(p.label.toLowerCase().trim()),
  };
}

// ── Variant mini-tile (shown in expanded strip) ───────────────────────────────

function VariantMiniTile({
  piece,
  isPrimary,
  onClick,
}: {
  piece: PieceEntry;
  isPrimary: boolean;
  onClick: () => void;
}) {
  const cropSourceUrl = piece.sourceImageUrls[0] ?? "";
  const needsCrop = !piece.wardrobeImageUrl && cropSourceUrl !== "";

  const cropQuery = useQuery({
    queryKey: ["piece-crop", cropSourceUrl, piece.label.toLowerCase()],
    queryFn: () => cropPiece({ imageUrl: cropSourceUrl, pieceLabel: piece.label }),
    enabled: needsCrop,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const displayImage = piece.wardrobeImageUrl
    ? getImageSrc(piece.wardrobeImageUrl)
    : (cropQuery.data?.dataUrl ?? (cropSourceUrl ? getImageSrc(cropSourceUrl) : null));

  return (
    <button
      onClick={onClick}
      className={`shrink-0 flex flex-col gap-1 transition-opacity ${
        isPrimary ? "ring-1 ring-foreground ring-offset-1" : "opacity-65 hover:opacity-100"
      }`}
      title={piece.label}
    >
      <div className="w-14 aspect-[4/5] bg-[#f2f2f2] overflow-hidden relative">
        {displayImage ? (
          <img src={displayImage} alt={piece.label} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-secondary" />
        )}
        {piece.inWardrobe && (
          <div className="absolute bottom-0 inset-x-0 bg-foreground/80 text-background text-[7px] text-center py-0.5 leading-none">
            ✓
          </div>
        )}
      </div>
    </button>
  );
}

// ── Clustered piece tile (stacked card + inline expand) ───────────────────────

function ClusteredPieceTile({
  cluster,
  cat,
  overridesMap,
  rejectedLabels,
  onReject,
  onRestore,
  onCategoryChange,
  onClick,
}: {
  cluster: VariantCluster;
  cat: PieceCategory;
  overridesMap: Map<string, PieceCategory>;
  rejectedLabels: Set<string>;
  onReject: (label: string) => void;
  onRestore: (label: string) => void;
  onCategoryChange: (label: string, cat: PieceCategory) => void;
  onClick: (piece: PieceEntry) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { primary, variants } = cluster;
  const overrideKey = primary.label.toLowerCase().trim();
  const currentCategory = overridesMap.get(overrideKey) ?? cat;

  return (
    <div className="flex flex-col gap-0">
      {/* Stacked card visual + primary tile */}
      <div className="relative overflow-visible">
        {/* Ghost layers — rendered before primary so they sit behind it */}
        {variants.length >= 3 && (
          <div
            className="absolute bg-[#c4c4c4]"
            style={{ top: "6px", left: "6px", right: "-6px", bottom: "-6px" }}
          />
        )}
        {variants.length >= 2 && (
          <div
            className="absolute bg-[#dcdcdc]"
            style={{ top: "3px", left: "3px", right: "-3px", bottom: "-3px" }}
          />
        )}

        <div className="relative" style={{ zIndex: 1 }}>
          <PieceTile
            piece={primary}
            currentCategory={currentCategory}
            isOverridden={overridesMap.has(overrideKey)}
            isRejected={rejectedLabels.has(overrideKey)}
            onCategoryChange={(newCat) => onCategoryChange(primary.label, newCat)}
            onReject={() => onReject(primary.label)}
            onRestore={() => onRestore(primary.label)}
            onClick={() => setExpanded((v) => !v)}
          />
        </div>

        {/* +N badge — hidden when expanded so it doesn't overlap the strip */}
        {!expanded && (
          <div
            className="absolute top-2 left-2 bg-foreground/90 text-background text-[9px] font-medium px-1.5 py-0.5 tracking-widest pointer-events-none"
            style={{ zIndex: 2 }}
          >
            +{variants.length - 1}
          </div>
        )}
      </div>

      {/* Inline expanded variant strip */}
      {expanded && (
        <div className="mt-2 overflow-x-auto scrollbar-none">
          <p className="text-[9px] text-muted-foreground uppercase tracking-widest mb-1.5">
            {variants.length} variants — tap to view
          </p>
          <div className="flex gap-1.5 pb-1">
            {variants.map((piece) => (
              <VariantMiniTile
                key={piece.label}
                piece={piece}
                isPrimary={piece.label === primary.label}
                onClick={() => onClick(piece)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
