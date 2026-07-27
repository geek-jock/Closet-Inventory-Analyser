import { useState } from "react";
import { useListPinterestReferences, useAnalyzePinterestImage } from "@workspace/api-client-react";
import { Upload, Sparkles, Image as ImageIcon } from "lucide-react";
import { useUpload } from "@/hooks/use-upload";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { getListPinterestReferencesQueryKey } from "@workspace/api-client-react";

export default function InspirationPage() {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const { uploadFile, isUploading } = useUpload();
  const analyzeMutation = useAnalyzePinterestImage();
  const qc = useQueryClient();

  const { data: references, isLoading } = useListPinterestReferences();

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsAnalyzing(true);
      const path = await uploadFile(file);
      
      await analyzeMutation.mutateAsync({
        data: { imageObjectPath: path }
      });
      
      qc.invalidateQueries({ queryKey: getListPinterestReferencesQueryKey() });
    } catch (err) {
      console.error(err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-serif text-foreground">Inspiration.</h1>
          <p className="text-muted-foreground font-light">
            Upload looks you love. I'll recreate them with your clothes.
          </p>
        </div>
      </div>

      <div className="relative border border-dashed border-border bg-card/50 overflow-hidden hover:bg-secondary/30 transition-colors group">
        <input 
          type="file" 
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
          accept="image/*"
          onChange={handleUpload}
          disabled={isUploading || isAnalyzing}
        />
        <div className="flex flex-col items-center justify-center py-16 text-center px-4">
          <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
            {(isUploading || isAnalyzing) ? (
              <Sparkles className="w-6 h-6 text-foreground animate-pulse" />
            ) : (
              <Upload className="w-6 h-6 text-foreground" />
            )}
          </div>
          <h3 className="font-medium text-foreground text-lg mb-1">
            {(isUploading || isAnalyzing) ? "Analyzing aesthetic..." : "Drop a Pinterest screenshot"}
          </h3>
          <p className="text-muted-foreground font-light text-sm max-w-sm">
            {(isUploading || isAnalyzing) 
              ? "Finding matching pieces in your wardrobe..." 
              : "Upload an outfit image to find out how to style it using pieces you already own."}
          </p>
        </div>
      </div>

      <div className="space-y-6 pt-4">
        <h2 className="text-xl font-serif text-foreground border-b border-border pb-2">Past Analyses</h2>
        
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {[1, 2].map(i => (
              <div key={i} className="flex gap-4">
                <Skeleton className="w-1/3 aspect-[3/4] rounded-none" />
                <div className="w-2/3 space-y-4 py-2">
                  <Skeleton className="h-6 w-1/2 rounded-none" />
                  <Skeleton className="h-4 w-full rounded-none" />
                  <Skeleton className="h-4 w-4/5 rounded-none" />
                </div>
              </div>
            ))}
          </div>
        ) : references?.length === 0 ? (
          <div className="text-center py-16 border border-border bg-card/30">
            <ImageIcon className="w-10 h-10 text-muted-foreground mx-auto mb-4" strokeWidth={1} />
            <p className="text-muted-foreground font-light">No inspiration added yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {references?.map(ref => (
              <div key={ref.id} className="flex flex-col sm:flex-row gap-6 bg-card border border-border p-4">
                <div className="w-full sm:w-2/5 aspect-[3/4] bg-secondary relative shrink-0">
                  <img src={`/api/storage${ref.imageUrl}`} alt="Reference" className="w-full h-full object-cover" />
                </div>
                <div className="w-full sm:w-3/5 flex flex-col pt-2">
                  <div className="flex flex-wrap gap-2 mb-4">
                    {ref.styleDescriptors?.map(tag => (
                      <span key={tag} className="text-[10px] uppercase tracking-wider px-2 py-1 bg-secondary text-secondary-foreground">
                        {tag}
                      </span>
                    ))}
                  </div>
                  
                  {ref.analysisExplanation && (
                    <p className="text-sm text-muted-foreground mb-6 flex-1 italic leading-relaxed">
                      "{ref.analysisExplanation}"
                    </p>
                  )}
                  
                  {ref.missingPieces && ref.missingPieces.length > 0 && (
                    <div className="mt-auto border-t border-border pt-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground mb-2">To complete the look</h4>
                      <ul className="space-y-1">
                        {ref.missingPieces.map((piece, i) => (
                          <li key={i} className="text-sm text-muted-foreground flex items-center gap-2">
                            <div className="w-1 h-1 rounded-full bg-border" />
                            {piece}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}