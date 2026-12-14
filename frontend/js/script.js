
async function login() {
  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        username: username.value,
        password: password.value
      })
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Login failed");
      return;
    }

    const user = await res.json();
    localStorage.setItem("user", JSON.stringify(user));
    window.location.replace("/dashboard.html");
  } catch (error) {
    console.error("Login request failed:", error);
    alert("Unable to sign in. Please try again.");
  }
}
