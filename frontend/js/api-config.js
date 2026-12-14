(function () {
  const { hostname, port } = window.location;
  const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";
  const isStaticDevPort = isLocalHost && (port === "5500" || port === "3000");
  const isLocalBackend = isLocalHost && !isStaticDevPort;
  const isSeparateFrontend = hostname === "wheelswebb-frontend.vercel.app";

  const apiBaseUrl = isLocalBackend
    ? ""
    : (isStaticDevPort
      ? "http://localhost:3001"
      : (isSeparateFrontend ? "https://wheelswebb-backend.vercel.app" : ""));
  const originalFetch = window.fetch.bind(window);

  window.API_BASE_URL = apiBaseUrl;
  window.fetch = function (input, init) {
    if (typeof input === "string" && input.startsWith("/api/")) {
      return originalFetch(`${apiBaseUrl}${input}`, {
        ...init,
        credentials: "include"
      });
    }
    return originalFetch(input, init);
  };
})();
