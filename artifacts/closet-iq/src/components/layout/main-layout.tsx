import { Link, useLocation } from "wouter";
import { Sparkles, Shirt, Image as ImageIcon, Bookmark, LogOut } from "lucide-react";
import { useClerk, useUser } from "@clerk/react";

interface MainLayoutProps {
  children: React.ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { user } = useUser();

  const navItems = [
    { href: "/today", label: "Today", icon: Sparkles },
    { href: "/wardrobe", label: "Wardrobe", icon: Shirt },
    { href: "/inspiration", label: "Inspiration", icon: ImageIcon },
    { href: "/saved", label: "Saved", icon: Bookmark },
  ];

  return (
    <div className="flex min-h-[100dvh] w-full bg-background flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col border-r border-border bg-card">
        <div className="p-6 flex items-center gap-3">
          <img src="/logo.svg" alt="ClosetIQ Logo" className="h-8" />
        </div>
        
        <nav className="flex-1 px-4 space-y-2 mt-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location === item.href;
            return (
              <Link 
                key={item.href} 
                href={item.href}
                className={`flex items-center gap-3 px-4 py-3 transition-colors ${isActive ? "bg-secondary text-foreground font-medium" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        
        <div className="p-4 border-t border-border">
          <div className="flex items-center gap-3 px-4 py-3 text-sm">
            <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center overflow-hidden shrink-0">
              {user?.imageUrl ? (
                <img src={user.imageUrl} alt="Profile" className="w-full h-full object-cover" />
              ) : (
                <span className="font-serif text-muted-foreground">{user?.firstName?.charAt(0) || 'U'}</span>
              )}
            </div>
            <div className="flex-1 truncate text-foreground font-medium">
              {user?.firstName || 'User'}
            </div>
            <button 
              onClick={() => signOut({ redirectUrl: "/" })}
              className="text-muted-foreground hover:text-foreground transition-colors p-2 -mr-2"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden pb-[70px] md:pb-0">
        {/* Mobile Header */}
        <header className="md:hidden flex items-center justify-between p-4 border-b border-border bg-card sticky top-0 z-10">
          <img src="/logo.svg" alt="ClosetIQ Logo" className="h-6" />
          <div className="w-8 h-8 rounded-full bg-secondary overflow-hidden" onClick={() => signOut({ redirectUrl: "/" })}>
             {user?.imageUrl ? (
                <img src={user.imageUrl} alt="Profile" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center font-serif text-muted-foreground">
                  {user?.firstName?.charAt(0) || 'U'}
                </div>
              )}
          </div>
        </header>

        <div className="flex-1 w-full max-w-5xl mx-auto p-4 md:p-8">
          {children}
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-[70px] bg-card border-t border-border flex items-center justify-around px-2 z-20 pb-safe">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = location === item.href;
          return (
            <Link 
              key={item.href} 
              href={item.href}
              className={`flex flex-col items-center justify-center w-full h-full space-y-1 ${isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              <Icon className="w-6 h-6" strokeWidth={isActive ? 2.5 : 2} />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}