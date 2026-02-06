import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "./stores/authStore";
import Layout from "./components/Layout";
import LandingPage from "./pages/LandingPage";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Batches from "./pages/Batches";
import BatchDetail from "./pages/BatchDetail";
import Annotate from "./pages/Annotate";
import Users from "./pages/Users";
import MyWork from "./pages/MyWork";
import Models from "./pages/Models";
import Profile from "./pages/Profile";
import Analytics from "./pages/Analytics";
import Trash from "./pages/Trash";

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

        {/* Protected routes */}
        <Route
          element={
            <PrivateRoute>
              <Layout />
            </PrivateRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/batches" element={<Batches />} />
          <Route path="/batches/:id" element={<BatchDetail />} />
          <Route path="/annotate/:batchId" element={<Annotate />} />
          <Route path="/annotate/:batchId/:imageId" element={<Annotate />} />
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
