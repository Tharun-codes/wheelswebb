(function () {
  const apiBaseUrl = "https://wheelsweb-mu.vercel.app";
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
