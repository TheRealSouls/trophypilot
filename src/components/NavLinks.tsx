"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { BookIcon, CalendarIcon, ChartIcon, ChatIcon, GamepadIcon, HomeIcon, UsersIcon } from "./icons";

const LINKS = [
  { href: "/games", label: "Games", Icon: GamepadIcon },
  { href: "/guides", label: "Guides", Icon: BookIcon },
  { href: "/forums", label: "Forums", Icon: ChatIcon },
  { href: "/community", label: "Community", short: "Social", Icon: UsersIcon },
  { href: "/leaderboards", label: "Leaderboards", short: "Boards", Icon: ChartIcon },
  { href: "/sessions", label: "Sessions", Icon: CalendarIcon },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="hidden h-full items-stretch lg:flex" aria-label="Main">
      {LINKS.map((l) => {
        // Clubs live under Community.
        const active = path === l.href || path.startsWith(`${l.href}/`) || (l.href === "/community" && path.startsWith("/clubs"));
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex items-center border-b-2 px-3 text-[15px] font-medium",
              active ? "border-accent text-text" : "border-transparent text-text/75 hover:text-text",
            )}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileNav() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Mobile">
      {[{ href: "/", label: "Home", short: undefined, Icon: HomeIcon }, ...LINKS].map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href) || (l.href === "/community" && path.startsWith("/clubs"));
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex min-w-0 flex-1 flex-col items-center gap-1 border-t-2 pb-2 pt-2.5 text-[10px] font-semibold sm:text-[11px]",
              active ? "border-accent text-text" : "border-transparent text-muted",
            )}
          >
            <l.Icon size={20} className={clsx("shrink-0", active && "text-accent-text")} />
            <span className="max-w-full truncate">{l.short ?? l.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
