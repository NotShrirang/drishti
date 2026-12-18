import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "./stores/authStore";
import Layout from "./components/Layout";
import LandingPage from "./pages/LandingPage";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Projects from "./pages/Projects";
import Batches from "./pages/Batches";
import BatchDetail from "./pages/BatchDetail";
import AnnotateRoute from "./pages/AnnotateRoute";
import Users from "./pages/Users";
import MyWork from "./pages/MyWork";
import Models from "./pages/Models";
import Profile from "./pages/Profile";
import Analytics from "./pages/Analytics";
import Trash from "./pages/Trash";
import Training from "./pages/Training";
import TrainingJobForm from "./pages/TrainingJobForm";
import TrainingJob from "./pages/TrainingJob";
import TrainingRun from "./pages/TrainingRun";
import Downloads from "./pages/Downloads";
import AIAdmin from "./pages/AIAdmin";
import PublicShell from "./components/PublicShell";
import { lazy, Suspense } from "react";

// The Help pages bring a markdown renderer and all the help text. Load them only when opened.
const Docs = lazy(() => import("./pages/Docs"));

function PrivateRoute({ children, allowedRoles = [] }) {
  const { isAuthenticated, user } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/" />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user?.role)) {
    return <Navigate to="/dashboard" />;
  }

  return children;
}

function PublicRoute({ children }) {
  const { isAuthenticated } = useAuthStore();

  if (isAuthenticated) {
    return <Navigate to="/dashboard" />;
  }

  return children;
}

// Pages that work with or without a login (Downloads and Help). A new user needs them
// before the first sign-in. Logged-in users get the normal layout with the sidebar.
function OpenRoute() {
  const { isAuthenticated } = useAuthStore();
  return isAuthenticated ? <Layout /> : <PublicShell />;
}

function DocsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full min-h-[50vh]">
          <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
        </div>
      }
    >
      <Docs />
    </Suspense>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public routes - redirect to dashboard if logged in */}
        <Route
          path="/"
          element={
            <PublicRoute>
              <LandingPage />
            </PublicRoute>
          }
        />
        <Route
          path="/login"
          element={
            <PublicRoute>
              <Login />
            </PublicRoute>
          }
        />

        {/* Open routes - with or without a login */}
        <Route element={<OpenRoute />}>
          <Route path="/downloads" element={<Downloads />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/docs/:slug" element={<DocsPage />} />
        </Route>

        {/* Protected routes */}
        <Route
          element={
            <PrivateRoute>
              <Layout />
            </PrivateRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:projectId" element={<Batches />} />
          {/* The old batch list page. Batches are now listed inside their project. */}
          <Route path="/batches" element={<Navigate to="/projects" replace />} />
          <Route path="/batches/:id" element={<BatchDetail />} />
          <Route path="/annotate/:batchId" element={<AnnotateRoute />} />
          <Route path="/annotate/:batchId/:imageId" element={<AnnotateRoute />} />
          <Route path="/my-work" element={<MyWork />} />
          <Route path="/profile" element={<Profile />} />
          <Route
            path="/models"
            element={
              <PrivateRoute
                allowedRoles={["ml_engineer", "data_admin", "super_admin"]}
              >
                <Models />
              </PrivateRoute>
            }
          />
          <Route
            path="/users"
            element={
              <PrivateRoute
                allowedRoles={["ml_engineer", "data_admin", "super_admin"]}
              >
                <Users />
              </PrivateRoute>
            }
          />
          <Route
            path="/analytics"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "super_admin"]}>
                <Analytics />
              </PrivateRoute>
            }
          />
          <Route
            path="/training"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "super_admin"]}>
                <Training />
              </PrivateRoute>
            }
          />
          <Route
            path="/training/jobs/new"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "super_admin"]}>
                <TrainingJobForm />
              </PrivateRoute>
            }
          />
          <Route
            path="/training/jobs/:id"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "super_admin"]}>
                <TrainingJob />
              </PrivateRoute>
            }
          />
          <Route
            path="/training/jobs/:id/edit"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "super_admin"]}>
                <TrainingJobForm />
              </PrivateRoute>
            }
          />
          <Route
            path="/training/runs/:id"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "super_admin"]}>
                <TrainingRun />
              </PrivateRoute>
            }
          />
          <Route
            path="/ai-admin"
            element={
              <PrivateRoute
                allowedRoles={["ml_engineer", "data_admin", "super_admin"]}
              >
                <AIAdmin />
              </PrivateRoute>
            }
          />
          <Route
            path="/trash"
            element={
              <PrivateRoute
                allowedRoles={["ml_engineer", "data_admin", "super_admin"]}
              >
                <Trash />
              </PrivateRoute>
            }
          />
        </Route>

        {/* Catch-all: redirect unknown routes to landing */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
