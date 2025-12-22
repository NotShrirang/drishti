import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  LayoutDashboard,
  FolderOpen,
  Users,
  ClipboardList,
  LogOut,
  Eye,
  Brain,
} from 'lucide-react';

export default function Layout() {
  const { user, logout, hasAdminAccess } = useAuthStore();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navItems = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/batches', icon: FolderOpen, label: 'Batches' },
    { to: '/my-work', icon: ClipboardList, label: 'My Work' },
  ];

  if (hasAdminAccess()) {
    navItems.push({ to: '/models', icon: Brain, label: 'Models' });
    navItems.push({ to: '/users', icon: Users, label: 'Users' });
  }

  return (
    <div className="flex h-screen bg-slate-100">
      {/* Sidebar */}
      <aside className="w-56 bg-slate-900 text-white flex flex-col">
        {/* Logo */}
        <div className="p-4 border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Eye className="w-8 h-8 text-blue-400" />
            <div>
              <h1 className="text-xl font-bold">Drishti</h1>
              <p className="text-xs text-slate-400">YOLO Annotation Tool</p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3">
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`
                  }
                >
                  <item.icon className="w-5 h-5" />
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        {/* User info */}
        <div className="p-3 border-t border-slate-700">
          <div className="px-3 py-2 mb-2">
            <p className="font-medium text-sm">{user?.username}</p>
            <p className="text-xs text-slate-400 capitalize">
              {user?.role?.replace('_', ' ')}
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-5 h-5" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}

