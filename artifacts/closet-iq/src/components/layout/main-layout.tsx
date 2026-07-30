import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Sparkles, Shirt, Image as ImageIcon, Bookmark, ChevronLeft, ChevronRight } from "lucide-react";
import { useUser } from "@clerk/react";
import { UserProfileSheet } from "@/components/user-profile-sheet";

interface MainLayoutProps {
  children: React.ReactNode;
}

const DEV_MODE = import.meta.env.DEV;

const INSPIRATION_SUB_ITEMS = [
  { hash: "styles", label: "Styles" },
  { hash: "saves", label: "Saves" },
  { hash: "pieces", label: "Pieces" },
  { hash: "add", label: "Add" },
] as const;

export default function MainLayout({ children }: MainLayoutProps) {
  const [location] = useLocation();
  const { user } = useUser();
  const [profileOpen, setProfileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const navItems = [
    { href: "/today", label: "Today", icon: Sparkles },
    { href: "/wardrobe", label: "Wardrobe", icon: Shirt },
    { href: "/inspiration", label: "Inspiration", icon: ImageIcon },
    { href: "/saved", label: "Saved", icon: Bookmark },
  ];

  const isOnInspiration = location === "/inspiration" || location.startsWith("/inspiration");

  // Determine which inspiration sub-tab is active from the hash
  const currentHash = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
  const activeInspirationHash = INSPIRATION_SUB_ITEMS.find((s) => s.hash === currentHash)?.hash ?? "styles";

  const Avatar = ({ size = "md" }: { size?: "sm" | "md" }) => {
    const cls = size === "sm" ? "w-8 h-8 text-sm" : "w-9 h-9 text-base";
    return (
      <div className={`${cls} rounded-full bg-secondary overflow-hidden shrink-0 cursor-pointer ring-1 ring-transparent hover:ring-foreground/30 transition-all`}>
        {user?.imageUrl ? (
          <img src={user.imageUrl} alt="Profile" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center font-serif text-muted-foreground">
            {DEV_MODE ? "D" : (user?.firstName?.charAt(0) ?? "U")}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-[100dvh] w-full bg-background flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col border-r border-border bg-card transition-all duration-200 ${collapsed ? "w-[68px]" : "w-64"}`}
      >
        {/* Logo + collapse toggle */}
        <div className={`flex items-center border-b border-border h-[68px] ${collapsed ? "justify-center px-0" : "px-6 justify-between"}`}>
          {!collapsed && <img src="/logo.svg" alt="ClosetIQ Logo" className="h-8" />}
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors rounded-none"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className={`flex-1 py-4 space-y-1 ${collapsed ? "px-2" : "px-4"}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location === item.href || (item.href === "/inspiration" && isOnInspiration);
            const isInspiration = item.href === "/inspiration";

            return (
              <div key={item.href}>
                <Link
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  className={`flex items-center gap-3 py-3 transition-colors ${collapsed ? "justify-center px-0" : "px-4"} ${isActive ? "bg-secondary text-foreground font-medium" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </Link>

                {/* Inspiration sub-items — only visible when not collapsed and on inspiration page */}
                {isInspiration && isOnInspiration && !collapsed && (
                  <div className="pl-11 space-y-0.5 pb-1">
                    {INSPIRATION_SUB_ITEMS.map((sub) => {
                      const isSubActive = activeInspirationHash === sub.hash;
                      return (
                        <a
                          key={sub.hash}
                          href={`/inspiration#${sub.hash}`}
                          onClick={(e) => {
                            e.preventDefault();
                            window.history.replaceState(null, "", `/inspiration#${sub.hash}`);
                            window.dispatchEvent(new HashChangeEvent("hashchange"));
                          }}
                          className={`block text-xs py-1.5 px-2 transition-colors ${
                            isSubActive
                              ? "text-foreground font-medium"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {sub.label}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* User row */}
        <div className={`border-t border-border ${collapsed ? "p-2" : "p-4"}`}>
          <button
            onClick={() => setProfileOpen(true)}
            title={collapsed ? (DEV_MODE ? "Dev mode" : (user?.firstName ?? "Profile")) : undefined}
            className={`w-full flex items-center py-3 text-sm hover:bg-secondary/50 transition-colors ${collapsed ? "justify-center px-0" : "gap-3 px-4"}`}
          >
            <Avatar size="sm" />
            {!collapsed && (
              <div className="flex-1 truncate text-left">
                <p className="font-medium text-foreground truncate">
                  {DEV_MODE ? "Dev mode" : (user?.firstName || "User")}
                </p>
                <p className="text-[10px] text-muted-foreground truncate">
                  Preferences & account
                </p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden pb-[70px] md:pb-0">
        {/* Mobile Header */}
        <header className="md:hidden flex items-center justify-between p-4 border-b border-border bg-card sticky top-0 z-10">
          <img src="/logo.svg" alt="ClosetIQ Logo" className="h-6" />
          <button onClick={() => setProfileOpen(true)}>
            <Avatar size="sm" />
          </button>
        </header>

        <div className="flex-1 w-full max-w-5xl mx-auto p-4 md:p-8">
          {children}
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-[70px] bg-card border-t border-border flex items-center justify-around px-2 z-20 pb-safe">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = location === item.href || (item.href === "/inspiration" && isOnInspiration);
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

      {/* Profile sheet */}
      <UserProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
    </div>
  );
}
