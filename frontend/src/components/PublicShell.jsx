import { Outlet, NavLink, Link } from "react-router-dom";
import { BookOpen, Download, LogIn } from "lucide-react";

// Page frame for the pages that also work without a login (Downloads and Help).
// Logged-in users see the same pages inside the normal Layout with the sidebar.
export default function PublicShell() {
  const linkClass = ({ isActive }) =>
    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
      isActive ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800"
    }`;

  return (
    <div className="flex flex-col h-[100dvh] bg-slate-100">
      <header className="bg-slate-900 text-white flex items-center gap-2 px-4 h-16 flex-shrink-0">
        <Link to="/" className="flex items-center gap-2 mr-auto">
          <img src="/Drishti_logo.png" alt="Drishti Logo" className="w-7 h-7" />
          <span className="font-bold text-lg">Drishti</span>
        </Link>
        <NavLink to="/downloads" className={linkClass}>
          <Download className="w-4 h-4" />
          <span className="hidden sm:inline">Downloads</span>
        </NavLink>
        <NavLink to="/docs" className={linkClass}>
          <BookOpen className="w-4 h-4" />
          <span className="hidden sm:inline">Help</span>
        </NavLink>
        <Link
          to="/login"
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm bg-blue-600 hover:bg-blue-700 transition-colors"
        >
          <LogIn className="w-4 h-4" />
          <span>Sign In</span>
        </Link>
      </header>
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
