import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "./stores/authStore";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Batches from "./pages/Batches";
import BatchDetail from "./pages/BatchDetail";
import Annotate from "./pages/Annotate";
import Users from "./pages/Users";
import MyWork from "./pages/MyWork";
import Models from "./pages/Models";
import Profile from "./pages/Profile";

function PrivateRoute({ children, allowedRoles = [] }) {
  const { isAuthenticated, user } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/login" />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user?.role)) {
    return <Navigate to="/dashboard" />;
  }

  return children;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route
          path="/"
          element={
            <PrivateRoute>
              <Layout />
            </PrivateRoute>
          }
        >
          <Route index element={<Navigate to="/dashboard" />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="batches" element={<Batches />} />
          <Route path="batches/:id" element={<BatchDetail />} />
          <Route path="annotate/:batchId" element={<Annotate />} />
          <Route path="annotate/:batchId/:imageId" element={<Annotate />} />
          <Route path="my-work" element={<MyWork />} />
          <Route path="profile" element={<Profile />} />
          <Route
            path="models"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "data_admin", "super_admin"]}>
                <Models />
              </PrivateRoute>
            }
          />
          <Route
            path="users"
            element={
              <PrivateRoute allowedRoles={["ml_engineer", "data_admin", "super_admin"]}>
                <Users />
              </PrivateRoute>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
