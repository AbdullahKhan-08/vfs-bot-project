import React, { useState } from "react";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Applicants from "./pages/Applicants";
import Settings from "./pages/Settings";
import Logs from "./pages/Logs";
import Layout from "./components/Layout";
import api from "./apiClient";

function PrivateRoute({ isAuthenticated, children }) {
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const navigate = useNavigate();

  const handleLogin = async (username, password) => {
    if (!username || !password) {
      alert("Please enter username and password.");
      return;
    }
    try {
      const res = await api.post("/auth/login", { username, password });
      if (res.data?.ok) {
        setIsAuthenticated(true);
        navigate("/");
        return;
      }
      alert("Login failed. Invalid response from server.");
    } catch (err) {
      const status = err.response?.status;
      const serverMessage = err.response?.data?.error;
      let message = "Login failed.";
      if (status === 404) {
        message =
          "Login failed. The login endpoint was not found (404). Rebuild and restart the backend, then run: npx prisma migrate dev";
      } else if (status === 401) {
        message = serverMessage || "Invalid username or password.";
      } else if (serverMessage) {
        message = serverMessage;
      }
      alert(message);
    }
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    navigate("/login");
  };

  return (
    <Routes>
      <Route
        path="/login"
        element={<Login onLogin={handleLogin} isAuthenticated={isAuthenticated} />}
      />
      <Route
        path="/*"
        element={
          <PrivateRoute isAuthenticated={isAuthenticated}>
            <Layout onLogout={handleLogout}>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/applicants" element={<Applicants />} />
                <Route path="/logs" element={<Logs />} />
                <Route path="/settings" element={<Settings />} />
              </Routes>
            </Layout>
          </PrivateRoute>
        }
      />
    </Routes>
  );
}

