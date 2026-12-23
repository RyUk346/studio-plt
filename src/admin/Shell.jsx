import { useState } from "react";
import {
  PiArrowSquareOut,
  PiCalendarDots,
  PiList,
  PiSignOut,
  PiSquaresFour,
  PiTextAa,
  PiTrophy,
  PiUserCircle,
  PiUsers,
  PiX,
} from "react-icons/pi";
import { NavLink } from "react-router-dom";
import hyperglowLogo from "../assets/hyperglow-logo.png.webp";
import studioLogo from "../assets/Studio-PLT-Logo-grey.svg";

const PAGES = [
  { to: "/Admin", end: true, label: "Overview", icon: PiSquaresFour },
  { to: "/Admin/messages", label: "Messages", icon: PiTextAa },
  { to: "/Admin/leaderboard", label: "Leaderboard", icon: PiTrophy },
  { to: "/Admin/classes", label: "Classes", icon: PiCalendarDots },
];
const TEAM_PAGE = { to: "/Admin/team", label: "Team", icon: PiUsers };
const ACCOUNT_PAGE = { to: "/Admin/account", label: "Your account", icon: PiUserCircle };

const itemClass =
  "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-strong";
const idleClass = "text-muted hover:bg-raised hover:text-ink";

function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <img src={studioLogo} alt="Studio PLT" className="h-9 w-auto dark:brightness-0 dark:invert" />
      <span className="border-l border-line pl-2.5 text-[13px] font-medium text-muted">
        Screen admin
      </span>
    </span>
  );
}

function MenuLink({ to, end, label, icon: Icon, onClick }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) =>
        `${itemClass} ${isActive ? "bg-accent-soft text-accent-strong" : idleClass}`
      }
    >
      <Icon className="text-lg" aria-hidden="true" />
      {label}
    </NavLink>
  );
}

/* The side menu around every admin page. On narrow screens it slides in. */
const SCREEN_LINKS = { Layer1: "Open reception screen", Studio: "Open studio screen" };

export default function Shell({ user, onSignOut, children }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface px-3 py-2.5 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open the menu"
          aria-expanded={open}
          className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-xl text-ink hover:bg-raised"
        >
          <PiList aria-hidden="true" />
        </button>
        <Brand />
      </div>
      {open && <div onClick={close} className="fixed inset-0 z-40 bg-black/45 lg:hidden" />}

      <aside
        onKeyDown={(event) => event.key === "Escape" && close()}
        className={`inset-y-0 left-0 z-50 flex w-[270px] flex-col overflow-y-auto border-r border-line bg-surface px-3 py-5 transition-[translate,visibility] duration-300 max-lg:fixed lg:sticky lg:top-0 lg:h-dvh lg:w-auto ${
          open ? "" : "max-lg:invisible max-lg:-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-2.5 pb-6">
          <Brand />
          <button
            type="button"
            onClick={close}
            aria-label="Close the menu"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-lg text-muted hover:bg-raised lg:hidden"
          >
            <PiX aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Admin" className="flex flex-1 flex-col gap-0.5">
          {PAGES.map((page) => (
            <MenuLink key={page.to} {...page} onClick={close} />
          ))}
          <p className="px-2.5 pt-5 pb-1.5 text-xs font-semibold text-muted">People</p>
          {user.role === "master" && <MenuLink {...TEAM_PAGE} onClick={close} />}
          <MenuLink {...ACCOUNT_PAGE} onClick={close} />
        </nav>

        <div className="mt-4 flex flex-col gap-0.5 border-t border-line pt-3">
          <p className="px-2.5 pb-2">
            <span className="block truncate text-sm font-medium text-ink">{user.name}</span>
            <span className="block truncate text-xs text-muted">
              {user.role === "master" ? "Master admin" : "Staff"}, {user.email}
            </span>
          </p>
          {Object.entries(SCREEN_LINKS).map(([page, name]) => (
            <a
              key={page}
              href={`${import.meta.env.BASE_URL}${page}`}
              target="_blank"
              rel="noreferrer"
              className={`${itemClass} ${idleClass}`}
            >
              <PiArrowSquareOut className="text-lg" aria-hidden="true" />
              {name}
            </a>
          ))}
          <button type="button" onClick={onSignOut} className={`${itemClass} ${idleClass}`}>
            <PiSignOut className="text-lg" aria-hidden="true" />
            Sign out
          </button>
          <a
            href="https://hyperglow.co.uk"
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex items-center gap-2 px-2.5 text-xs text-muted"
          >
            Powered by
            <img
              src={hyperglowLogo}
              alt="HyperGlow"
              className="h-5 w-auto dark:brightness-0 dark:invert"
            />
          </a>
        </div>
      </aside>

      <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
