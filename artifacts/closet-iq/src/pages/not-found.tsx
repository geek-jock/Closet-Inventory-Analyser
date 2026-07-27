import { Link } from "wouter";

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background px-4">
      <div className="text-center space-y-6">
        <h1 className="text-6xl font-serif text-foreground">404</h1>
        <p className="text-lg text-muted-foreground font-light max-w-md mx-auto">
          We couldn't find the page you're looking for. It might have been moved or deleted.
        </p>
        <Link href="/" className="inline-block mt-4">
          <span className="text-primary-foreground font-medium hover:underline cursor-pointer">
            Return home
          </span>
        </Link>
      </div>
    </div>
  );
}