(function () {
  const LOGIN_PATH = "/index.html";
  const DASHBOARD_PATH = "/dashboard.html";
  const requiresAdmin = document.documentElement.dataset.requireAdmin === "true";
  let verificationId = 0;

  function redirect(path) {
    try {
      localStorage.removeItem("user");
      localStorage.removeItem("token");
    } catch (error) {
      console.error("Unable to clear cached auth data:", error);
    }
    window.location.replace(path);
  }

  function hasCachedUser() {
    try {
      const user = JSON.parse(localStorage.getItem("user") || "null");
      return Boolean(user && user.id && user.role);
    } catch (error) {
      console.error("Unable to read cached user:", error);
      return false;
    }
  }

  async function verifySession() {
    const currentVerification = ++verificationId;
    if (document.body) document.body.style.display = "none";

    try {
      const response = await fetch("/api/auth/session", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: { "Accept": "application/json" }
      });

      if (currentVerification !== verificationId) return;
      if (response.status === 401) {
        redirect(LOGIN_PATH);
        return;
      }
      if (!response.ok) throw new Error("Unable to verify your session");

      const user = await response.json();
      if (!user || !user.id || !user.role) throw new Error("Invalid session response");
      localStorage.setItem("user", JSON.stringify(user));

      if (requiresAdmin && user.role !== "admin") {
        window.location.replace(DASHBOARD_PATH);
        return;
      }

      const hideStyle = document.getElementById("auth-guard-style");
      if (hideStyle) hideStyle.remove();
      if (document.body) document.body.style.display = "";
      else document.addEventListener("DOMContentLoaded", () => {
        if (currentVerification === verificationId) document.body.style.display = "";
      }, { once: true });
    } catch (error) {
      if (currentVerification !== verificationId) return;
      console.error("Authentication check failed:", error);
      redirect(LOGIN_PATH);
    }
  }

  window.logout = async function () {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        cache: "no-store"
      });
      if (!response.ok) throw new Error("The server could not end this session.");
      localStorage.removeItem("user");
      localStorage.removeItem("token");
      window.location.replace(LOGIN_PATH);
    } catch (error) {
      console.error("Logout request failed:", error);
      window.alert("Logout failed. Please try again.");
    }
  };

  if (!hasCachedUser()) {
    redirect(LOGIN_PATH);
    return;
  }

  verifySession();
  window.addEventListener("pageshow", event => {
    if (event.persisted) verifySession();
  });
})();
