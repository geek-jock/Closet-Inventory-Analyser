import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function LandingPage() {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-background selection:bg-primary/30">
      <header className="absolute top-0 w-full p-6 flex items-center justify-between z-10">
        <img src="/logo.svg" alt="ClosetIQ" className="h-8 md:h-10" />
        <Link href="/sign-in">
          <Button variant="ghost" className="font-medium text-foreground hover:bg-secondary">
            Sign In
          </Button>
        </Link>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center text-center px-4 pt-20">
        <div className="max-w-3xl space-y-8">
          <h1 className="font-serif text-5xl md:text-7xl tracking-tight text-foreground leading-[1.1]">
            Your wardrobe,<br/>
            <span className="italic text-muted-foreground">curated.</span>
          </h1>
          
          <p className="text-lg md:text-xl text-muted-foreground max-w-xl mx-auto font-light leading-relaxed">
            Stop asking what to wear. ClosetIQ learns your wardrobe and acts as your personal AI stylist, delivering perfect outfits in seconds.
          </p>

          <div className="pt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link href="/sign-up">
              <Button size="lg" className="w-full sm:w-auto h-14 px-8 text-base bg-foreground text-background hover:bg-foreground/90 rounded-none">
                Meet your stylist
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}