import { Outlet, NavLink, useNavigate, useLocation } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import { useState } from "react";
import NotificationBell from "./NotificationBell";
import {
  LayoutDashboard,
  FolderOpen,
  Users,
  ClipboardList,
  LogOut,
  Eye,
  Brain,
  Menu,
  X,
  User,
  ChevronLeft,
  BarChart3,
  Trash2,
  Download,
  BookOpen,
  Cpu,
  Bot,
} from "lucide-react";

export default function Layout() {
  const { user, logout, hasAdminAccess } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Check if we are on the annotation page
  const isAnnotatePage = location.pathname.startsWith("/annotate/");

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  const navItems = [
    { to: "/dashboard", icon: LayoutDashboard, label: "Dashboard" },
    { to: "/projects", icon: FolderOpen, label: "Projects" },
    { to: "/my-work", icon: ClipboardList, label: "My Work" },
  ];

  if (hasAdminAccess()) {
    navItems.push({ to: "/models", icon: Brain, label: "Models" });
    // Model training only for ML Engineers and Super Admins
    if (user?.role === "ml_engineer" || user?.role === "super_admin") {
      navItems.push({ to: "/training", icon: Cpu, label: "Training" });
    }
    // The AI admin: checks annotated images by itself.
    navItems.push({ to: "/ai-admin", icon: Bot, label: "AI Verification" });
    navItems.push({ to: "/users", icon: Users, label: "Users" });
  }

  // Trash for admins
  if (hasAdminAccess()) {
    navItems.push({ to: "/trash", icon: Trash2, label: "Trash" });
  }

  // Analytics only for ML Engineers and Super Admins
  if (user?.role === "ml_engineer" || user?.role === "super_admin") {
    navItems.push({ to: "/analytics", icon: BarChart3, label: "Analytics" });
  }

  // For everyone: the desktop and Android apps, and the help pages.
  navItems.push({ to: "/downloads", icon: Download, label: "Downloads" });
  navItems.push({ to: "/docs", icon: BookOpen, label: "Help" });

  return (
    <div className="flex h-[100dvh] bg-slate-100 overflow-hidden">
      {/* Mobile Header - Hide on Annotate Page for immersive experience */}
      {!isAnnotatePage && (
        <div className="md:hidden fixed top-0 left-0 right-0 bg-slate-900 text-white z-20 flex items-center justify-start gap-4 p-4 px-4 h-16">
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-1 hover:bg-slate-800 rounded"
          >
            {isSidebarOpen ? (
              <X className="w-6 h-6" />
            ) : (
              <Menu className="w-6 h-6" />
            )}
          </button>
          <div className="flex items-center gap-2">
            <img
              src="/Drishti_logo.png"
              alt="Drishti Logo"
              className="w-6 h-6"
            />
            <span className="font-bold text-lg">Drishti</span>
          </div>
        </div>
      )}

      {/* Sidebar Overlay for Mobile */}
      {isSidebarOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black bg-opacity-50 z-20 top-16"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
        fixed md:relative top-16 md:top-0 bottom-0 left-0 bg-slate-900 text-white flex flex-col z-30 transition-all duration-300 ease-in-out
        ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }
        ${isSidebarCollapsed ? "md:w-16 w-64" : "md:w-56 w-64"}
      `}
      >
        {/* Logo (Desktop only) */}
        <div className="hidden md:flex p-4 border-b border-slate-700 items-center gap-3">
          {!isSidebarCollapsed ? (
            <>
              <button
                onClick={() => setIsSidebarCollapsed(true)}
                className="p-1.5 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors flex-shrink-0"
                title="Collapse sidebar"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2">
                <img
                  src="/Drishti_logo.png"
                  alt="Drishti Logo"
                  className="w-8 h-8"
                />
                <div>
                  <h1 className="text-xl font-bold">Drishti</h1>
                </div>
              </div>
            </>
          ) : (
            <button
              onClick={() => setIsSidebarCollapsed(false)}
              className="w-full flex justify-center p-1.5 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
              title="Expand sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 overflow-y-auto">
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={() => setIsSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${
                      isActive
                        ? "bg-blue-600 text-white"
                        : "text-slate-300 hover:bg-slate-800"
                    } ${isSidebarCollapsed ? "justify-center" : ""}`
                  }
                  title={isSidebarCollapsed ? item.label : ""}
                >
                  <item.icon className="w-5 h-5" />
                  {!isSidebarCollapsed && <span>{item.label}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        {/* User info */}
        <div className="p-3 border-t border-slate-700">
          <NotificationBell collapsed={isSidebarCollapsed} isAdmin={hasAdminAccess()} />
          <NavLink
            to="/profile"
            onClick={() => setIsSidebarOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 w-full px-3 py-2.5 rounded-lg transition-colors mb-1 ${
                isActive
                  ? "bg-blue-600 text-white"
                  : "text-slate-300 hover:bg-slate-800"
              } ${isSidebarCollapsed ? "justify-center" : ""}`
            }
            title={isSidebarCollapsed ? user?.first_name || user?.username : ""}
          >
            <User className="w-5 h-5" />
            {!isSidebarCollapsed && (
              <p className="font-medium text-sm text-ellipsis overflow-hidden whitespace-nowrap">
                {user?.first_name || user?.username} {user?.last_name || ""}
              </p>
            )}
          </NavLink>
          <button
            onClick={handleLogout}
            className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors ${
              isSidebarCollapsed ? "justify-center" : ""
            }`}
            title={isSidebarCollapsed ? "Logout" : ""}
          >
            <LogOut className="w-5 h-5" />
            {!isSidebarCollapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main
        className={`flex-1 w-full ${
          isAnnotatePage
            ? "overflow-hidden pt-0 md:pt-0"
            : "overflow-auto pt-16 md:pt-0"
        }`}
      >
        <Outlet />
      </main>
    </div>
  );
}
