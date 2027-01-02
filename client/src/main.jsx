import React from "react";
import { BrowserRouter } from "react-router-dom";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import { AuthProvider } from "./features/auth/AuthContext.jsx";
import { ToastProvider } from "./features/toast/ToastContext.jsx";

import "./index.css";
import "./App.css";
import "./styles/theme-dark.css";
import "./styles/motion.css";
import { applyTheme, getStoredTheme } from "./utils/theme";
import { applySidebarCollapsed, getStoredSidebarCollapsed } from "./utils/sidebar";

applyTheme(getStoredTheme());
applySidebarCollapsed(getStoredSidebarCollapsed());

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  </React.StrictMode>
);
