const express = require("express");

const path = require("path");

const cors = require("cors");
const crypto = require("crypto");
const { promisify } = require("util");

require("dotenv").config();



const pool = require("./db");



const app = express();
const isProduction = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
app.disable("x-powered-by");
app.set("trust proxy", 1);

const allowedOrigins = new Set([
  ...(process.env.CORS_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean),
  "https://wheelswebb-frontend.vercel.app",
  ...(isProduction ? [] : [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost:5500",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001",
    "http://127.0.0.1:5500"
  ])
]);

const cspHeader = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com",
  "font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com data:",
  "img-src 'self' data: https:",
  `connect-src 'self' https://wheelswebb-backend.vercel.app ${Array.from(allowedOrigins).join(" ")}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'"
].join("; ");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", cspHeader);
  if (isProduction) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-admin-id",
    "x-dealer-id",
    "x-user-id"
  ]
}));
app.use(express.json({ limit: "256kb" }));

const rateLimitStore = new Map();
function createRateLimiter({ windowMs, max, keyFn, message }) {
  return (req, res, next) => {
    const now = Date.now();
    if (rateLimitStore.size > 5000) {
      for (const [k, entry] of rateLimitStore.entries()) {
        if (entry.resetAt <= now) rateLimitStore.delete(k);
      }
    }
    const key = keyFn(req);
    const existing = rateLimitStore.get(key);
    if (!existing || existing.resetAt <= now) {
      rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (existing.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({ error: message || "Too many requests. Please try again later." });
    }
    existing.count += 1;
    next();
  };
}

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyFn: (req) => `login:${req.ip || "unknown"}`,
  message: "Too many login attempts. Please try again in 15 minutes."
});

const externalProxyRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyFn: (req) => `proxy:${req.authUser?.id || req.ip || "unknown"}`,
  message: "Rate limit exceeded. Please slow down."
});

const FRONTEND_PATH = path.join(__dirname, "../frontend");
const scryptAsync = promisify(crypto.scrypt);
const SESSION_COOKIE = "wheelsweb_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const SESSION_TABLE_READY = { promise: null };
const ADMIN_ONLY_PAGES = new Set([
  "/admin-users.html",
  "/assign-employees.html",
  "/bank-management.html",
  "/policy-management.html",
  "/tier-management.html"
]);

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getSessionToken(req) {
  const cookies = (req.headers.cookie || "").split(";");
  const cookie = cookies.map(value => value.trim())
    .find(value => value.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? cookie.slice(SESSION_COOKIE.length + 1) : null;
}

function setSessionCookie(req, res, token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
  const attributes = [
    `${SESSION_COOKIE}=${token || ""}`,
    "Path=/",
    "HttpOnly",
    `SameSite=${secure ? "None" : "Lax"}`,
    `Max-Age=${maxAgeSeconds}`
  ];
  if (secure) attributes.push("Secure");
  res.setHeader("Set-Cookie", attributes.join("; "));
}

function ensureSessionTable() {
  if (!SESSION_TABLE_READY.promise) {
    SESSION_TABLE_READY.promise = pool.query(`
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash CHAR(64) PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).then(() => pool.query(
      "CREATE INDEX IF NOT EXISTS auth_sessions_expires_at_idx ON auth_sessions (expires_at)"
    )).catch(error => {
      SESSION_TABLE_READY.promise = null;
      throw error;
    });
  }
  return SESSION_TABLE_READY.promise;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = await scryptAsync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `$scrypt$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedPassword) {
  if (typeof password !== "string" || typeof storedPassword !== "string" || password.length > 128) {
    return { valid: false, needsUpgrade: false };
  }
  const match = /^\$scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/i.exec(storedPassword);
  if (!match) {
    const a = Buffer.from(storedPassword, "utf8");
    const b = Buffer.from(password, "utf8");
    const valid = a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
    return { valid, needsUpgrade: true };
  }

  const salt = Buffer.from(match[1], "hex");
  const expected = Buffer.from(match[2], "hex");
  const actual = await scryptAsync(password, salt, expected.length, { N: 16384, r: 8, p: 1 });
  return { valid: crypto.timingSafeEqual(actual, expected), needsUpgrade: false };
}

function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return "Password must be between 8 and 128 characters";
  }
  return null;
}

async function getAuthenticatedUser(req) {
  const token = getSessionToken(req);
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return null;

  await ensureSessionTable();
  const { rows } = await pool.query(`
    SELECT u.id, u.username, u.role
    FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1
      AND s.expires_at > NOW()
      AND u.status = 'active'
      AND u.deleted_at IS NULL
  `, [hashSessionToken(token)]);
  if (!rows.length) return null;
  return { id: Number(rows[0].id), username: rows[0].username, role: rows[0].role };
}

async function canViewUserProfile(viewer, targetUserId) {
  if (viewer.role === "admin" || Number(viewer.id) === Number(targetUserId)) return true;
  if (viewer.role === "employee") {
    const { rows } = await pool.query(
      "SELECT 1 FROM employee_dealers WHERE employee_id = $1 AND dealer_id = $2 LIMIT 1",
      [viewer.id, targetUserId]
    );
    return rows.length > 0;
  }
  if (viewer.role === "manager") {
    const { rows } = await pool.query(`
      SELECT 1
      FROM manager_employees me
      WHERE me.manager_id = $1 AND me.employee_id = $2
      UNION
      SELECT 1
      FROM manager_employees me
      JOIN employee_dealers ed ON ed.employee_id = me.employee_id
      WHERE me.manager_id = $1 AND ed.dealer_id = $2
      LIMIT 1
    `, [viewer.id, targetUserId]);
    return rows.length > 0;
  }
  return false;
}

async function canAccessLead(viewer, lead) {
  if (viewer.role === "admin" || Number(lead.created_by) === Number(viewer.id)) return true;

  const leadData = typeof lead.data === "string"
    ? JSON.parse(lead.data || "{}")
    : (lead.data || {});
  if (String(leadData.assignedTo || "") === String(viewer.id)) return true;

  if (viewer.role === "employee") {
    const { rows } = await pool.query(
      "SELECT 1 FROM employee_dealers WHERE employee_id = $1 AND dealer_id = $2 LIMIT 1",
      [viewer.id, lead.created_by]
    );
    return rows.length > 0;
  }
  if (viewer.role === "manager") {
    const { rows } = await pool.query(`
      SELECT 1
      FROM manager_employees me
      WHERE me.manager_id = $1 AND me.employee_id = $2
      UNION
      SELECT 1
      FROM manager_employees me
      JOIN employee_dealers ed ON ed.employee_id = me.employee_id
      WHERE me.manager_id = $1 AND ed.dealer_id = $2
      LIMIT 1
    `, [viewer.id, lead.created_by]);
    return rows.length > 0;
  }
  return false;
}

function requiresAdmin(req) {
  const { method, path: requestPath } = req;
  if (requestPath.startsWith("/api/admin/")) return true;
  if (requestPath === "/api/khata/credit" || requestPath === "/api/khata/dealers") return true;
  if (requestPath === "/api/tiers" || requestPath.startsWith("/api/tiers/")) return true;
  if (/^\/api\/(?:policies|policy-fields)(?:\/|$)/.test(requestPath) &&
      method !== "GET") return true;
  if (requestPath === "/api/banks" || /^\/api\/banks\/\d+$/.test(requestPath)) {
    return method !== "GET";
  }
  if ((requestPath === "/api/users" || /^\/api\/users\/\d+$/.test(requestPath)) &&
      ["POST", "DELETE"].includes(method)) return true;
  if (requestPath === "/api/users" && method === "GET") return true;
  const userRecord = /^\/api\/users\/(\d+)$/.exec(requestPath);
  if (userRecord && method === "GET") {
    return false;
  }
  return false;
}

function isAllowedRequestOrigin(req, expectedOrigin) {
  const origin = req.get("origin");
  if (origin) {
    return origin === expectedOrigin || allowedOrigins.has(origin);
  }
  const referer = req.get("referer");
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      return refOrigin === expectedOrigin || allowedOrigins.has(refOrigin);
    } catch {
      return false;
    }
  }
  return !isProduction;
}

app.use(async (req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();

  res.setHeader("Cache-Control", "private, no-store");
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const protocol = req.protocol;
    const host = req.get("host");
    const expectedOrigin = `${protocol}://${host}`;
    if (req.path !== "/api/login" && !isAllowedRequestOrigin(req, expectedOrigin)) {
      return res.status(403).json({ error: "Request origin is not allowed" });
    }
  }
  if (req.path === "/api/login" || req.path === "/api/auth/logout") return next();

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: "Authentication required" });
    req.authUser = user;

    if (requiresAdmin(req) && user.role !== "admin") {
      return res.status(403).json({ error: "Admin access only" });
    }

    const userRecord = /^\/api\/users\/(\d+)$/.exec(req.path);
    if (userRecord && req.method === "GET" &&
        user.role !== "admin" && Number(userRecord[1]) !== user.id) {
      return res.status(403).json({ error: "You may only access your own account" });
    }

    const profileRoute = /^\/api\/user\/(?:manager|employee|dealer)-info\/(\d+)$/.exec(req.path);
    if (profileRoute && !(await canViewUserProfile(user, Number(profileRoute[1])))) {
      return res.status(403).json({ error: "You may not access this profile" });
    }
    next();
  } catch (error) {
    console.error("API authentication error:", error);
    res.status(503).json({ error: "Unable to verify authentication" });
  }
});

app.use(async (req, res, next) => {
  const requestedPage = req.path.toLowerCase();
  if (path.extname(requestedPage) !== ".html" || requestedPage === "/index.html") {
    return next();
  }

  try {
    res.setHeader("Cache-Control", "private, no-store");
    const user = await getAuthenticatedUser(req);
    if (!user) return res.redirect(302, "/index.html");
    if (ADMIN_ONLY_PAGES.has(requestedPage) && user.role !== "admin") {
      return res.redirect(302, "/dashboard.html");
    }
    req.authUser = user;
    next();
  } catch (error) {
    console.error("Protected page authentication error:", error);
    res.status(503).send("Unable to verify authentication");
  }
});

// Serve frontend files only after protected-page checks.
app.use(express.static(FRONTEND_PATH, { setHeaders: (res, filePath) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (path.extname(filePath).toLowerCase() === ".html" &&
      `/${path.basename(filePath).toLowerCase()}` !== "/index.html") {
    res.setHeader("Cache-Control", "private, no-store");
  }
} }));



// ----------------- Utilities -----------------



function generateDealerCode() {

  const random = Math.floor(100000 + Math.random() * 900000);

  return "DLR" + random;   // example: DLR483920

}



function generateLoanId() {

  return Date.now().toString(); // simple unique id

}



//viji 29/26



// ----------------- Dashboard -----------------

// app.get("/api/dashboard", async (req, res) => {

//   try {

//     const { rows } = await pool.query(`

//       SELECT

//         COUNT(*) FILTER (WHERE stage = 'Disbursed') AS disbursed_cases,

//         COALESCE(

//           SUM(NULLIF(data->>'disbursedSanctionLoanAmount', '')::numeric),

//           0

//         ) AS disbursed_amount

//       FROM leads

//       WHERE stage = 'Disbursed'

//     `);



//     res.json(rows[0] || { disbursed_cases: 0, disbursed_amount: 0 });

//   } catch (err) {

//     console.error("Dashboard error:", err);

//     res.status(500).json({ error: "Dashboard failed" });

//   }

// });

// ----------------- ROLE BASED DASHBOARD -----------------

app.get("/api/dashboard/:role/:userId", async (req, res) => {
  try {

    const { role, id: userId } = req.authUser;
    const { start, end, product } = req.query;

    const uid = Number(userId);

    let query = "";
    let params = [];
    let filterIndex = role === "admin" ? 1 : 2;
    // Common filters
    let filters = "";

    if (product) {
      filters += ` AND loan_type = $${filterIndex}`;
      params.push(product);
      filterIndex++;
    }

    if (start && end) {
      filters += ` AND created_at::date BETWEEN $${filterIndex} AND $${filterIndex + 1}`;
      params.push(start, end);
      filterIndex += 2;
    }

    /* ================= ADMIN ================= */

    if (role === "admin") {

      query = `
        SELECT
          COUNT(*) FILTER (WHERE stage = 'Disbursed') AS disbursed_cases,
          COALESCE(
            SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
            0
          ) AS disbursed_amount
        FROM leads
        WHERE stage = 'Disbursed'
        ${filters}
      `;

    }

    /* ================= MANAGER ================= */

    else if (role === "manager") {

      params = [uid, ...params];

      query = `
        SELECT
          COUNT(*) FILTER (WHERE stage = 'Disbursed') AS disbursed_cases,
          COALESCE(
            SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
            0
          ) AS disbursed_amount
        FROM leads
        WHERE stage = 'Disbursed'
        AND (
          created_by = $1
          OR created_by IN (
            SELECT employee_id FROM manager_employees WHERE manager_id = $1
          )
          OR created_by IN (
            SELECT dealer_id FROM employee_dealers
            WHERE employee_id IN (
              SELECT employee_id FROM manager_employees WHERE manager_id = $1
            )
          )
        )
        ${filters}
      `;

    }

    /* ================= EMPLOYEE ================= */

    else if (role === "employee") {

      params = [uid, ...params];

      query = `
        SELECT
          COUNT(*) FILTER (WHERE stage = 'Disbursed') AS disbursed_cases,
          COALESCE(
            SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
            0
          ) AS disbursed_amount
        FROM leads
        WHERE stage = 'Disbursed'
        AND (
          created_by = $1
          OR created_by IN (
            SELECT dealer_id FROM employee_dealers WHERE employee_id = $1
          )
        )
        ${filters}
      `;

    }

    /* ================= DEALER ================= */

    else if (role === "dealer") {

      params = [uid, ...params];

      query = `
        SELECT
          COUNT(*) FILTER (WHERE stage = 'Disbursed') AS disbursed_cases,
          COALESCE(
            SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
            0
          ) AS disbursed_amount
        FROM leads
        WHERE stage = 'Disbursed'
        AND created_by = $1
        ${filters}
      `;

    }
    else {
      return res.status(403).json({ error: "Unsupported account role" });
    }

    const { rows } = await pool.query(query, params);

    res.json(rows[0] || { disbursed_cases: 0, disbursed_amount: 0 });

  } catch (err) {

    console.error("ROLE DASHBOARD ERROR:", err);

    res.status(500).json({ error: "Dashboard failed" });

  }
});

app.get("/api/dashboard/:role/:userId/business-type", async (req, res) => {
  try {

    const { role, id: userId } = req.authUser;
    const { start, end, product } = req.query;

    let params = [];
    let accessFilter = "";
    if (role === "admin") {
      accessFilter = "";
    } else if (role === "manager") {
      params.push(userId);
      accessFilter = `AND (
        created_by = $1
        OR created_by IN (SELECT employee_id FROM manager_employees WHERE manager_id = $1)
        OR created_by IN (
          SELECT dealer_id FROM employee_dealers
          WHERE employee_id IN (SELECT employee_id FROM manager_employees WHERE manager_id = $1)
        )
      )`;
    } else if (role === "employee") {
      params.push(userId);
      accessFilter = `AND (
        created_by = $1
        OR created_by IN (SELECT dealer_id FROM employee_dealers WHERE employee_id = $1)
      )`;
    } else if (role === "dealer") {
      params.push(userId);
      accessFilter = "AND created_by = $1";
    } else {
      return res.status(403).json({ error: "Unsupported account role" });
    }

    let filters = "";
    if (product) {
      params.push(product);
      filters += `AND loan_type = $${params.length}`;
    }

    if (start && end) {
      params.push(start);
      params.push(end);
      filters += `AND created_at::date BETWEEN $${params.length - 1} AND $${params.length}`;
    }

    const { rows } = await pool.query(
      `
      SELECT loan_type, COUNT(*) AS count
      FROM leads
      WHERE stage='Disbursed' ${accessFilter}
      ${filters ? ` ${filters}` : ""}
      GROUP BY loan_type
      ORDER BY count DESC
      `,
      params
    );

    res.json(rows);

  } catch (err) {

    console.error("BUSINESS TYPE ERROR:", err);
    res.status(500).json([]);

  }
});

app.get("/api/dashboard/:role/:userId/best-employee", async (req, res) => {

  try {

    const { role, id: uid } = req.authUser;



    let scopeFilterSql = "";

    let params = [];



    if (role === "admin") {

      params = [];

      scopeFilterSql = "";

    } else if (role === "manager") {

      params = [uid];

      scopeFilterSql = "WHERE employee_id IN (SELECT employee_id FROM manager_employees WHERE manager_id = $1)";

    } else if (role === "employee") {

      params = [uid];

      scopeFilterSql = "WHERE employee_id = $1";

    } else {

      return res.status(403).json({ error: "Role not allowed" });

    }



    const { rows } = await pool.query(

      `WITH disbursed_leads AS (

         SELECT

           l.created_by,

           COALESCE(NULLIF(l.data->>'disbursedSanctionLoanAmount', ''), '0')::numeric AS amount

         FROM leads l

         WHERE l.stage = 'Disbursed'

       ), lead_owner AS (

         SELECT

           dl.amount,

           CASE

             WHEN u.role = 'employee' THEN u.id

             WHEN u.role = 'dealer' THEN (

               SELECT ed.employee_id FROM employee_dealers ed WHERE ed.dealer_id = u.id LIMIT 1

             )

             ELSE NULL

           END AS employee_id

         FROM disbursed_leads dl

         JOIN users u ON u.id = dl.created_by

         WHERE u.deleted_at IS NULL

       ), employee_agg AS (

         SELECT

           employee_id,

           SUM(amount) AS disbursed_amount,

           COUNT(*) AS total_cases

         FROM lead_owner

         WHERE employee_id IS NOT NULL

         GROUP BY employee_id

       )

       SELECT

         ea.employee_id,

         u.username AS name,

         ea.disbursed_amount,

         ea.total_cases

       FROM employee_agg ea

       JOIN users u ON u.id = ea.employee_id

       ${scopeFilterSql}

       ORDER BY ea.disbursed_amount DESC

       LIMIT 1;`,

      params

    );



    if (!rows.length) {

      return res.json(null);

    }



    res.json(rows[0]);

  } catch (err) {

    console.error("BEST EMPLOYEE ERROR:", err);

    res.status(500).json({ error: "Failed to fetch best employee" });

  }

});



//viji 29/26

// app.get("/api/dashboard/business-type", async (req, res) => {

//   try {

//     const { rows } = await pool.query(`

//       SELECT loan_type, COUNT(*) AS count

//       FROM leads

//       WHERE stage = 'Disbursed'

//       GROUP BY loan_type

//       ORDER BY count DESC

//     `);

//     res.json(rows);

//   } catch (err) {

//     console.error(err);

//     res.status(500).json([]);

//   }

// });





// app.get("/api/dashboard/:role/:userId", async (req, res) => {
//   try {

//     const { role, userId } = req.params;
//     const { start, end, product } = req.query;

//     const uid = Number(userId);

// let params = [];
// let filters = "";

// // PRODUCT FILTER
// if (product && product !== "") {
//   params.push(product);
//   filters += ` AND loan_type = $${params.length}::text`;
// }

// // DATE FILTER
// if (start && end) {
//   params.push(start);
//   params.push(end);
//   filters += ` AND created_at::date BETWEEN $${params.length - 1}::date AND $${params.length}::date`;
// }

//     // DATE FILTER
//     if (start && end) {
//       params.push(start);
//       params.push(end);
//       filters += ` AND created_at::date BETWEEN $${params.length - 1} AND $${params.length}`;
//     }

//     let query = "";

//     /* ================= ADMIN ================= */

//     if (role === "admin") {

//       query = `
//         SELECT
//           COUNT(*) FILTER (WHERE stage='Disbursed') AS disbursed_cases,
//           COALESCE(
//             SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
//             0
//           ) AS disbursed_amount
//         FROM leads
//         WHERE stage='Disbursed'
//         ${filters}
//       `;

//     }

//     /* ================= MANAGER ================= */

//     else if (role === "manager") {

//       params.unshift(uid);

//       query = `
//         SELECT
//           COUNT(*) FILTER (WHERE stage='Disbursed') AS disbursed_cases,
//           COALESCE(
//             SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
//             0
//           ) AS disbursed_amount
//         FROM leads
//         WHERE stage='Disbursed'
//         AND (
//           created_by = $1
//           OR created_by IN (
//             SELECT employee_id FROM manager_employees WHERE manager_id = $1
//           )
//           OR created_by IN (
//             SELECT dealer_id FROM employee_dealers
//             WHERE employee_id IN (
//               SELECT employee_id FROM manager_employees WHERE manager_id = $1
//             )
//           )
//         )
//         ${filters}
//       `;

//     }

//     /* ================= EMPLOYEE ================= */

//     else if (role === "employee") {

//       params.unshift(uid);

//       query = `
//         SELECT
//           COUNT(*) FILTER (WHERE stage='Disbursed') AS disbursed_cases,
//           COALESCE(
//             SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
//             0
//           ) AS disbursed_amount
//         FROM leads
//         WHERE stage='Disbursed'
//         AND (
//           created_by = $1
//           OR created_by IN (
//             SELECT dealer_id FROM employee_dealers WHERE employee_id = $1
//           )
//         )
//         ${filters}
//       `;

//     }

//     /* ================= DEALER ================= */

//     else if (role === "dealer") {

//       params.unshift(uid);

//       query = `
//         SELECT
//           COUNT(*) FILTER (WHERE stage='Disbursed') AS disbursed_cases,
//           COALESCE(
//             SUM(NULLIF(data->>'disbursedSanctionLoanAmount','')::numeric),
//             0
//           ) AS disbursed_amount
//         FROM leads
//         WHERE stage='Disbursed'
//         AND created_by = $1
//         ${filters}
//       `;

//     }

//     const { rows } = await pool.query(query, params);

//     res.json(rows[0] || { disbursed_cases: 0, disbursed_amount: 0 });

//   } catch (err) {

//     console.error("ROLE DASHBOARD ERROR:", err);
//     res.status(500).json({ error: "Dashboard failed" });

//   }
// });















app.get("/api/manager/stats", async (req, res) => {

  try {

    if (!["manager", "admin"].includes(req.authUser.role)) {
      return res.status(403).json({ error: "Manager access required" });
    }
    const managerId = req.authUser.role === "admin" && req.query.managerId
      ? Number(req.query.managerId)
      : req.authUser.id;



    const { rows } = await pool.query(`

      SELECT u.username, COUNT(l.loan_id) AS lead_count

      FROM users u

      LEFT JOIN leads l ON l.created_by = u.id

      WHERE u.id IN (

        SELECT child_id FROM manager_employees WHERE parent_id = $1

      )

      GROUP BY u.username

      ORDER BY lead_count DESC

    `, [managerId]);



    res.json(rows);

  } catch (err) {

    console.error(err);

    res.status(500).json([]);

  }

});











// ----------------- Authentication -----------------

app.post("/api/login", loginRateLimiter, async (req, res) => {

  try {

    const { username, password } = req.body || {};
    if (typeof username !== "string" || typeof password !== "string" ||
        !username.trim() || !password || password.length > 128) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    const { rows } = await pool.query(
      `SELECT id, username, role, password
       FROM users
       WHERE username = $1 AND status = 'active' AND deleted_at IS NULL`,
      [username.trim()]
    );
    if (!rows.length) return res.status(401).json({ error: "Invalid credentials or account disabled" });

    const passwordCheck = await verifyPassword(password, rows[0].password);
    if (!passwordCheck.valid) {
      return res.status(401).json({ error: "Invalid credentials or account disabled" });
    }

    if (passwordCheck.needsUpgrade) {
      const passwordHash = await hashPassword(password);
      await pool.query(
        "UPDATE users SET password = $1 WHERE id = $2 AND password = $3",
        [passwordHash, rows[0].id, rows[0].password]
      );
    }

    await pool.query("UPDATE users SET last_login = NOW() WHERE id = $1", [rows[0].id]);
    await ensureSessionTable();
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await pool.query(
      "INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
      [hashSessionToken(token), rows[0].id, expiresAt]
    );
    setSessionCookie(req, res, token, SESSION_TTL_MS / 1000);
    res.setHeader("Cache-Control", "no-store");
    res.json({ id: rows[0].id, username: rows[0].username, role: rows[0].role });

  } catch (err) {

    console.error("Login error:", err);

    res.status(500).json({ error: "Login failed" });

  }

});

app.get("/api/auth/session", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(req.authUser);
});

app.post("/api/auth/logout", async (req, res) => {
  try {
    const token = getSessionToken(req);
    if (token && /^[a-f0-9]{64}$/i.test(token)) {
      await ensureSessionTable();
      await pool.query("DELETE FROM auth_sessions WHERE token_hash = $1", [hashSessionToken(token)]);
    }
    setSessionCookie(req, res, "", 0);
    res.setHeader("Cache-Control", "no-store");
    res.json({ success: true });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({ error: "Logout failed" });
  }
});

// ----------------- Loan ID -----------------

app.get("/api/next-loan-id", (req, res) => {

  res.json({ loanId: generateLoanId() });

});



// ----------------- Users (public) -----------------

app.post("/api/users", async (req, res) => {

  try {

    const { username, password } = req.body || {};
    if (typeof username !== "string" || !username.trim() ||
        typeof password !== "string" || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }
    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }
    const passwordHash = await hashPassword(password);
    await pool.query(
      "INSERT INTO users (username, password, role) VALUES ($1,$2,'employee')",
      [username.trim(), passwordHash]
    );

    res.json({ success: true });

  } catch (err) {

    console.error("Create user error:", err);
    if (err.code === "23505") {
      return res.status(400).json({ error: "Username already exists" });
    }

    res.status(500).json({ error: "Failed to create user" });

  }

});



app.delete("/api/users/:id", async (req, res) => {

  try {
    const userId = parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: "Invalid user ID" });
    }
    if (userId === req.authUser.id) {
      return res.status(400).json({ error: "You cannot delete your own account" });
    }
    const userRes = await pool.query(
      "SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL",
      [userId]
    );
    if (!userRes.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }
    if (userRes.rows[0].role === "admin") {
      return res.status(403).json({ error: "Admin users cannot be deleted" });
    }

    await pool.query("UPDATE users SET deleted_at = NOW(), status = 'inactive' WHERE id=$1", [userId]);
    await ensureSessionTable();
    await pool.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
    res.json({ success: true });

  } catch (err) {

    console.error("Delete user error:", err);

    res.status(500).json({ error: "Failed to delete user" });

  }

});



// Register the specific dealer-list route before /api/users/:id.
app.get("/api/users/dealers", async (req, res) => {

  try {

    const role = (req.authUser.role || "").toLowerCase();
    if (!["admin", "manager", "employee", "rto_agent"].includes(role)) {
      return res.status(403).json({ error: "Access denied" });
    }

    const { rows } = await pool.query(
      `SELECT
         u.id,
         u.username,
         u.status,
         COALESCE(dp.dealer_name, u.username) AS display_name,
         dp.mobile_no
       FROM users u
       LEFT JOIN dealer_profiles dp ON dp.user_id = u.id
       WHERE u.role = 'dealer'
         AND u.deleted_at IS NULL
         AND (u.status IS NULL OR u.status <> 'inactive')
       ORDER BY COALESCE(dp.dealer_name, u.username)`
    );

    res.json(rows);
  } catch (err) {
    console.error("FETCH DEALERS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch dealers" });
  }
});

app.get("/api/users/:id", async (req, res) => {

  try {

    const userId = parseInt(req.params.id);

    if (!userId) return res.status(400).json({ error: "Invalid user ID" });



    const { rows } = await pool.query(`

      SELECT id, username, role, display_name, email, phone, status, created_at 

      FROM users 

      WHERE id = $1 AND deleted_at IS NULL

    `, [userId]);



    if (rows.length === 0) {

      return res.status(404).json({ error: "User not found" });

    }



    res.json(rows[0]);

  } catch (err) {

    console.error("Get user error:", err);

    res.status(500).json({ error: "Failed to fetch user" });

  }

});



// ----------------- Leads -----------------

function sanitizePlainObject(input) {
  const cleaned = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    cleaned[key] = value;
  }
  return cleaned;
}

app.post("/api/leads", async (req, res) => {

  try {

    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, error: "Lead details are required" });
    }
    if (typeof req.body.loanType !== "string" || !req.body.loanType.trim() || req.body.loanType.length > 64) {
      return res.status(400).json({ success: false, error: "Valid loanType is required" });
    }
    const stage = typeof req.body.loanStage === "string" && req.body.loanStage.trim()
      ? req.body.loanStage.trim().slice(0, 64)
      : "Lead";
    const userId = Number(req.authUser.id);
    const role = req.authUser.role;



    const loanId = generateLoanId();



    console.log("CREATING LEAD:", {

      loanId,
      userId,
      role,
      loanType: req.body.loanType,
      stage
    });



    // 🎯 DEALER LEAD ASSIGNMENT: Auto-assign dealer leads to employees/managers

    const sanitizedBody = sanitizePlainObject(req.body);
    let leadData = { ...sanitizedBody, loanStage: stage, userId, role };
    if (role !== "dealer" && role !== "admin") delete leadData.assignedTo;
    if (role === 'dealer') {

      try {

        console.log("🎯 Dealer lead detected, finding assignment...");



        // Find available employees/managers to assign the lead to

        // Strategy: Find any active employee or manager

        const assignmentResult = await pool.query(

          `SELECT id, role FROM users 

           WHERE role IN ('employee', 'manager') 

           AND status = 'active' 

           AND deleted_at IS NULL 

           ORDER BY role DESC, last_login DESC NULLS LAST

           LIMIT 1`,

          []

        );



        if (assignmentResult.rows.length > 0) {

          const assignedTo = assignmentResult.rows[0];

          leadData.assignedTo = assignedTo.id.toString();

          console.log(`✅ Dealer lead ${loanId} assigned to ${assignedTo.role} ID: ${assignedTo.id}`);

        } else {

          console.log("⚠️ No active employees/managers found for assignment");

        }

      } catch (assignErr) {

        console.error("❌ Dealer lead assignment error:", assignErr);

        // Continue without assignment if error occurs

      }

    }



    // Insert lead with proper created_by and assignment data

    await pool.query(

      `INSERT INTO leads (loan_id, loan_type, stage, data, created_by) 

       VALUES ($1, $2, $3, $4, $5)`,

      [

        loanId,

        req.body.loanType,

        req.body.loanStage || "Lead",

        leadData,  // Use modified leadData with assignment

        userId  // Always populated, never NULL

      ]

    );



    console.log("LEAD CREATED SUCCESSFULLY:", loanId);



    // NOTIFICATION SYSTEM: Create notifications for admins if creator is employee or manager

    // DEALER NOTIFICATION: Notify assigned employee/manager

    try {

      console.log(" Starting notification creation process...");



      // Get creator details

      const creatorResult = await pool.query(

        "SELECT username, role FROM users WHERE id = $1 AND deleted_at IS NULL",

        [userId]

      );



      console.log("Creator query result:", creatorResult.rows);



      if (creatorResult.rows.length > 0) {

        const creator = creatorResult.rows[0];

        console.log("Creator found:", creator);



        // DEALER LEAD NOTIFICATION: Notify assigned employee/manager

        if (creator.role === 'dealer' && leadData.assignedTo) {

          console.log(" Dealer lead with assignment, notifying assigned user...");



          const assignedUserResult = await pool.query(

            "SELECT username, role FROM users WHERE id = $1 AND deleted_at IS NULL",

            [leadData.assignedTo]

          );



          if (assignedUserResult.rows.length > 0) {

            const assignedUser = assignedUserResult.rows[0];

            const notificationMessage = `New dealer lead ${loanId} assigned to you from ${creator.username}`;



            await pool.query(

              `INSERT INTO notifications (user_id, message, is_read, created_at, type) 

               VALUES ($1, $2, false, NOW(), 'dealer_lead_assigned')`,

              [leadData.assignedTo, notificationMessage]

            );



            console.log(` Notified ${assignedUser.role} ${assignedUser.username}: ${notificationMessage}`);

          }

        }

        // Regular notification for employees and managers

        else if (creator.role === 'employee' || creator.role === 'manager') {

          console.log(" Creator is employee/manager, creating notifications...");



          // Get all admin users

          const adminsResult = await pool.query(

            "SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL"

          );



          console.log("Admin users found:", adminsResult.rows.length);



          if (adminsResult.rows.length > 0) {

            const notificationMessage = `${creator.username} (${creator.role}) created lead ${loanId}`;

            console.log("Notification message:", notificationMessage);



            // Insert notification for each admin

            for (const admin of adminsResult.rows) {

              console.log(`Creating notification for admin ${admin.id}`);

              await pool.query(

                `INSERT INTO notifications (user_id, message, is_read, created_at, type) 

                 VALUES ($1, $2, false, NOW(), 'lead_created')`,

                [admin.id, notificationMessage]

              );

            }



            console.log(` Created notifications for ${adminsResult.rows.length} admins: ${notificationMessage}`);

          } else {

            console.log(" No admin users found");

          }

        } else {

          console.log(` Creator is ${creator.role}, not creating notifications`);

        }

      } else {

        console.log(" Creator not found in database");

      }

    } catch (notificationErr) {

      console.error(" NOTIFICATION CREATION ERROR:", notificationErr);

      // Don't fail the lead creation if notification fails

    }



    res.status(201).json({ success: true, loanId });



  } catch (err) {

    console.error("LEAD CREATION ERROR:", err);

    res.status(500).json({

      success: false,

      error: "Failed to create lead"

    });

  }

});



app.get("/api/leads/:loanId", async (req, res) => {
  try {
    const { loanId } = req.params;
    const result = await pool.query("SELECT * FROM leads WHERE loan_id = $1", [loanId]);
    if (!result.rows.length) return res.status(404).json({ success: false });
    if (!(await canAccessLead(req.authUser, result.rows[0]))) {
      return res.status(404).json({ success: false });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error("Get lead error:", err);
    res.status(500).json({ success: false });
  }

});

// ----------------- RC Dedupe Check -----------------

app.get("/api/dedupe/rc", async (req, res) => {
  try {
    const { rcNo } = req.query;
    if (typeof rcNo !== "string" || rcNo.trim().length < 3 || rcNo.trim().length > 32) {
      return res.json({ matched: false, leads: [] });
    }

    const normalised = rcNo.trim().toUpperCase();

    // Search for all leads whose data->>'rcNo' matches (case-insensitive)
    const result = await pool.query(
      `SELECT
         l.loan_id,
         l.created_at,
         l.created_by,
         l.data,
         l.data->>'name'            AS applicant_name,
         l.data->>'loginExecutive'  AS login_executive,
         l.data->>'basicDealerName' AS dealer_name,
         l.data->>'basicCaseDealer' AS dealer_name_manual
       FROM leads l
       WHERE UPPER(l.data->>'rcNo') = $1
       ORDER BY l.created_at DESC
       LIMIT 25`,
      [normalised]
    );

    if (result.rows.length === 0) {
      return res.json({ matched: false, leads: [] });
    }

    const leads = await Promise.all(result.rows.map(async row => {
      const canAccess = await canAccessLead(req.authUser, row);
      return {
        loanId:         row.loan_id,
        loginDate:      row.created_at,
        applicantName:  canAccess ? (row.applicant_name || '-') : 'Restricted',
        loginExecutive: row.login_executive || '-',
        dealerName:     canAccess ? (row.dealer_name || row.dealer_name_manual || '-') : 'Restricted'
      };
    }));

    res.json({ matched: true, leads });
  } catch (err) {
    console.error("RC Dedupe error:", err);
    res.status(500).json({ error: "Dedupe check failed" });
  }
});

app.put("/api/leads/:loanId", async (req, res) => {

  try {

    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, error: "Lead details are required" });
    }
    const { loanId } = req.params;
    const existing = await pool.query("SELECT * FROM leads WHERE loan_id = $1", [loanId]);
    if (!existing.rows.length || !(await canAccessLead(req.authUser, existing.rows[0]))) {
      return res.status(404).json({ success: false, error: "Lead not found" });
    }
    const sanitizedBody = sanitizePlainObject(req.body);
    const stage = typeof sanitizedBody.loanStage === "string" && sanitizedBody.loanStage.trim()
      ? sanitizedBody.loanStage.trim().slice(0, 64)
      : (existing.rows[0].stage || "Lead");
    const leadData = {
      ...(existing.rows[0].data || {}),
      ...sanitizedBody,
      loanStage: stage,
      userId: existing.rows[0].created_by,
      role: (existing.rows[0].data || {}).role || req.authUser.role
    };
    if (req.authUser.role !== "admin") {
      if (existing.rows[0].data?.assignedTo) {
        leadData.assignedTo = existing.rows[0].data.assignedTo;
      } else {
        delete leadData.assignedTo;
      }
    }
    await pool.query(
      "UPDATE leads SET stage = $1, data = $2 WHERE loan_id = $3",
      [stage, leadData, loanId]
    );

    res.json({ success: true });

  } catch (err) {

    console.error("Update lead error:", err);

    res.status(500).json({ error: "Failed to update lead" });

  }

});



app.get("/api/leads", async (req, res) => {

  try {

    const userId = Number(req.authUser.id);
    const role = req.authUser.role;



    let query = "";

    let params = [];



    /* ================= ADMIN ================= */

    if (role === "admin") {

      query = `

SELECT 

 l.*,

 u.role as creator_role,



 -- manager of employee

 (SELECT manager_id FROM manager_employees WHERE employee_id = l.created_by LIMIT 1) as manager_id,



 -- employee of dealer

 (SELECT employee_id FROM employee_dealers WHERE dealer_id = l.created_by LIMIT 1) as employee_id



FROM leads l

LEFT JOIN users u ON u.id = l.created_by

WHERE ($1::INTEGER IS NULL OR l.created_by = $1)
ORDER BY l.created_at DESC

      `;
      const requestedUserId = req.query.viewUser;
      params = [requestedUserId && /^\d+$/.test(requestedUserId) ? Number(requestedUserId) : null];

    }



    /* ================= MANAGER ================= */

    else if (role === "manager") {

      query = `

    SELECT 

      l.*,

      u.role as creator_role,

      u.username as creator_name

    FROM leads l

    LEFT JOIN users u ON u.id = l.created_by

    WHERE

      l.created_by = $1



      OR l.created_by IN (

        SELECT employee_id

        FROM manager_employees

        WHERE manager_id = $1

      )



      OR l.created_by IN (
        SELECT dealer_id
        FROM employee_dealers

        WHERE employee_id IN (

          SELECT employee_id

          FROM manager_employees

          WHERE manager_id = $1
        )
      )
      OR l.data->>'assignedTo' = $1::text

    ORDER BY l.created_at DESC

  `;

      params = [userId];

    }





    /* ================= EMPLOYEE ================= */

    else if (role === "employee") {

      query = `

        SELECT *

        FROM leads

        WHERE

          -- own leads

          created_by = $1



          -- dealer leads assigned to employee

          OR created_by IN (
            SELECT dealer_id
            FROM employee_dealers
            WHERE employee_id = $1
          )
          OR data->>'assignedTo' = $1::text

        ORDER BY created_at DESC

      `;

      params = [userId];

    }



    /* ================= DEALER ================= */

    else if (role === "dealer") {

      query = `

    SELECT 

      l.*,

      u.role as creator_role,

      u.username as creator_name

    FROM leads l

    LEFT JOIN users u ON u.id = l.created_by

    WHERE l.created_by = $1

    ORDER BY l.created_at DESC

  `;

      params = [userId];
    }

    else {
      return res.status(403).json({ error: "Unsupported account role" });
    }

    const { rows } = await pool.query(query, params);

    res.json(rows);



  } catch (err) {

    console.error("Fetch leads error:", err);

    res.status(500).json({ error: "Failed to fetch leads" });

  }

});































app.delete("/api/leads/:loanId", async (req, res) => {

  try {

    const { loanId } = req.params;
    const existing = await pool.query("SELECT * FROM leads WHERE loan_id = $1", [loanId]);
    if (!existing.rows.length || !(await canAccessLead(req.authUser, existing.rows[0]))) {
      return res.status(404).json({ success: false, error: 'Not found' });
    }
    const result = await pool.query("DELETE FROM leads WHERE loan_id = $1", [loanId]);

    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Not found' });

    res.json({ success: true });

  } catch (err) {

    console.error('DELETE ERROR:', err);

    res.status(500).json({ success: false, error: 'Delete failed' });

  }

});



// ----------------- PINCODE validation -----------------

app.post("/api/validate-pincode", externalProxyRateLimiter, async (req, res) => {

  const { pincode, district } = req.body || {};
  const cleanPincode = typeof pincode === "string" ? pincode.trim() : String(pincode || "").trim();

  if (!/^\d{6}$/.test(cleanPincode)) {
    return res.status(400).json({ error: "Valid 6-digit pincode required" });
  }

  try {

    const r = await fetch(`https://api.postalpincode.in/pincode/${cleanPincode}`);

    const d = await r.json();

    if (d[0].Status !== "Success") return res.status(400).json({ error: "Invalid pincode" });

    const apiDistrict = d[0].PostOffice[0].District;

    if (district && apiDistrict.toLowerCase() !== district.toLowerCase()) {

      return res.status(400).json({ error: "PIN–District mismatch" });

    }

    res.json({ ok: true, district: apiDistrict });

  } catch (err) {

    console.error("Pincode validation error", err);

    res.status(500).json({ error: "Pincode validation failed" });

  }

});



// ----------------- Admin users -----------------

app.get("/api/admin/users", async (req, res) => {

  try {

    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Only admins may access this resource" });
    }



    const { rows } = await pool.query(`

SELECT

  u.id,

  u.username,

  u.role,

  u.status,

  u.last_login,



  mp.first_name,

  mp.last_name,

  mp.dob,

  mp.joining_date,

  mp.pan,

  mp.aadhar,

  mp.mobile,

  mp.father_mobile_no,

  mp.mother_mobile_no,

  mp.personal_email,

  mp.office_email,

  mp.location,

  mp.bank_name,

  mp.account_no,

  mp.ifsc,

  mp.bank_branch



FROM users u

LEFT JOIN manager_profiles mp ON mp.user_id = u.id

WHERE u.deleted_at IS NULL

ORDER BY u.id DESC;





    `);



    res.json(rows);

  } catch (err) {

    console.error("FETCH USERS ERROR:", err);

    res.status(500).json({ error: "Failed to fetch users" });

  }

});



//tharun

app.post("/api/admin/users", async (req, res) => {

  try {

    const { username, password, role, profile, employeeProfile, rtoProfile } = req.body;

    // Define allowed roles
    const allowed = ['admin', 'manager', 'employee', 'dealer'];

    if (!username || !password || !role) {

      return res.status(400).json({ error: "Missing fields" });

    }
    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }



    const roleNormalized = role.toLowerCase();


    if (!allowed.includes(roleNormalized)) {

      return res.status(400).json({ error: "Invalid role" });

    }



    // if (roleNormalized === "manager") {

    //   if (!profile) {

    //     return res.status(400).json({ error: "Manager profile required" });

    //   }

    //   if (!profile.firstName || !profile.mobile || !profile.email) {

    //     return res.status(400).json({ error: "Incomplete manager profile" });

    //   }

    // }

    if (roleNormalized === "manager") {

      if (

        !profile ||

        !profile.firstName ||

        !profile.mobile ||

        (!profile.personalEmail && !profile.officeEmail) ||

        !profile.bank ||

        !profile.bank.accountNo ||

        !profile.bank.ifsc ||

        !profile.bank.bankName

      ) {

        return res.status(400).json({ error: "Incomplete manager profile" });

      }

    }





    if (roleNormalized === "employee") {

      if (

        !employeeProfile ||

        !employeeProfile.employeeId ||

        !employeeProfile.firstName ||

        !employeeProfile.mobileNo ||

        !employeeProfile.bank ||

        !employeeProfile.bank.accountNo ||

        !employeeProfile.bank.ifsc

      ) {

        return res.status(400).json({ error: "Incomplete employee profile" });

      }

    }





    if (roleNormalized === "dealer") {

      if (

        !profile ||

        !profile.dealerName ||

        !profile.mobile ||

        !profile.bank ||

        !profile.bank.accountNo ||

        !profile.bank.ifsc ||

        !profile.bank.bankName

      ) {

        return res.status(400).json({ error: "Incomplete dealer profile" });

      }

    }



    // Insert user
    const passwordHash = await hashPassword(password);

    const userRes = await pool.query(

      `INSERT INTO users (username, password, role, status)

       VALUES ($1, $2, $3, 'active')

       RETURNING id`,

      [username, passwordHash, roleNormalized]

    );



    const userId = userRes.rows[0].id;



    // Insert manager KYC if manager

    if (roleNormalized === "manager") {

      await pool.query(

        `INSERT INTO manager_profiles

  (

    user_id,

    first_name,

    last_name,

    dob,

    joining_date,

    pan,

    aadhar,

    mobile,

    father_mobile_no,

    mother_mobile_no,

    personal_email,

    office_email,

    location,

    account_no,

    ifsc,

    bank_name,

    bank_branch

  )

  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,

        [

          userId,

          profile.firstName,

          profile.lastName,

          profile.dob || null,

          profile.joiningDate || null,

          profile.pan,

          profile.aadhar,

          profile.mobile,

          profile.fatherMobile,

          profile.motherMobile,

          profile.personalEmail,

          profile.officeEmail,

          profile.location,

          profile.bank.accountNo,

          profile.bank.ifsc,

          profile.bank.bankName,

          profile.bank.bankBranch

        ]

      );



    }

    console.log("EMPLOYEE PROFILE INSERT:", employeeProfile);





    if (roleNormalized === "employee") {

      const empRes = await pool.query(

        `INSERT INTO employee_profiles

    (user_id, employee_id, first_name, last_name,

     pan_no, aadhar_no, dob, joining_date,

     mobile_no, father_mobile_no, mother_mobile_no,

     personal_email, office_email, location)

    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)

    RETURNING id`,

        [

          userId,

          employeeProfile.employeeId,

          employeeProfile.firstName,

          employeeProfile.lastName,

          employeeProfile.panNo,

          employeeProfile.aadharNo,

          employeeProfile.dob && employeeProfile.dob !== "" ? employeeProfile.dob : null,

          employeeProfile.joiningDate && employeeProfile.joiningDate !== "" ? employeeProfile.joiningDate : null,

          employeeProfile.mobileNo,

          employeeProfile.fatherMobileNo,

          employeeProfile.motherMobileNo,

          employeeProfile.personalEmail,

          employeeProfile.officeEmail,

          employeeProfile.location

        ]

      );



      const employeeProfileId = empRes.rows[0].id;



      await pool.query(

        `INSERT INTO employee_bank_details

     (employee_profile_id, account_no, ifsc, bank_name, bank_branch)

     VALUES ($1,$2,$3,$4,$5)`,

        [

          employeeProfileId,

          employeeProfile.bank.accountNo,

          employeeProfile.bank.ifsc,

          employeeProfile.bank.bankName,

          employeeProfile.bank.bankBranch

        ]

      );

    }

    // INSERT DEALER

    // Insert dealer profile

    if (roleNormalized === "dealer") {



      const dealerCode = generateDealerCode();



      const dealerRes = await pool.query(

        `INSERT INTO dealer_profiles

    (user_id, dealer_code, dealer_name, pan_no, aadhar_no, dob,

     mobile_no, father_mobile_no, mother_mobile_no,

     email, location)

    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)

    RETURNING id`,

        [

          userId,

          dealerCode,

          profile.dealerName,

          profile.pan,

          profile.aadhar,

          profile.dob || null,

          profile.mobile,

          profile.fatherMobile,

          profile.motherMobile,

          profile.email,

          profile.location

        ]

      );



      const dealerProfileId = dealerRes.rows[0].id;



      // Insert bank details

      await pool.query(

        `INSERT INTO dealer_bank_details

    (dealer_profile_id, account_no, ifsc, bank_name, bank_branch)

    VALUES ($1,$2,$3,$4,$5)`,

        [

          dealerProfileId,

          profile.bank.accountNo,

          profile.bank.ifsc,

          profile.bank.bankName,

          profile.bank.bankBranch

        ]

      );



      console.log("✅ Dealer created with code:", dealerCode);

    }

    if (roleNormalized === "rto_agent") {

      if (
        !rtoProfile ||
        !rtoProfile.firstName ||
        !rtoProfile.mobile ||
        !rtoProfile.bank ||
        !rtoProfile.bank.accountNo
      ) {
        return res.status(400).json({ error: "Incomplete RTO profile" });
      }

      await pool.query(`
    INSERT INTO rto_agent_profiles
    (user_id, first_name, last_name,
     pan_no, aadhar_no, dob, joining_date,
     mobile_no, father_mobile_no, mother_mobile_no,
     personal_email, office_email, location,
     account_no, ifsc, bank_name, bank_branch)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
  `, [
        userId,
        rtoProfile.firstName,
        rtoProfile.lastName,
        rtoProfile.pan,
        rtoProfile.aadhar,
        rtoProfile.dob || null,
        rtoProfile.joiningDate || null,
        rtoProfile.mobile,
        rtoProfile.fatherMobile,
        rtoProfile.motherMobile,
        rtoProfile.personalEmail,
        rtoProfile.officeEmail,
        rtoProfile.location,
        rtoProfile.bank.accountNo,
        rtoProfile.bank.ifsc,
        rtoProfile.bank.bankName,
        rtoProfile.bank.bankBranch
      ]);

      console.log("✅ RTO agent profile created");
    }






    res.json({ success: true });



  } catch (err) {

    console.error("CREATE USER ERROR:", err);



    if (err.code === "23505") {

      return res.status(400).json({ error: "Username already exists" });

    }



    res.status(500).json({ error: "Failed to create user" });

  }



});









app.patch("/api/admin/users/:id", async (req, res) => {

  try {

    const userId = parseInt(req.params.id, 10);

    const { username, password, role, profile, employeeProfile, rtoProfile } = req.body;



    if (req.authUser.role !== "admin") return res.status(403).json({ error: 'Only admins may edit users' });

    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user ID' });

    if (!username) return res.status(400).json({ error: 'Username required' });



    const userRes = await pool.query("SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL", [userId]);

    if (!userRes.rows.length) return res.status(404).json({ error: 'User not found' });



    // Prevent editing admin users

    if (userRes.rows[0].role === 'admin') {

      return res.status(403).json({ error: 'Admin users cannot be edited' });

    }



    // Check if username already exists for another user

    if (username) {

      const existingUser = await pool.query(

        "SELECT id FROM users WHERE username = $1 AND id != $2 AND deleted_at IS NULL",

        [username, userId]

      );

      if (existingUser.rows.length > 0) {

        return res.status(400).json({ error: 'Username already exists' });

      }

    }



    // Update username, and password if provided

    if (password && password.trim()) {
      const passwordError = validatePasswordStrength(password.trim());
      if (passwordError) {
        return res.status(400).json({ error: passwordError });
      }
      const passwordHash = await hashPassword(password.trim());

      await pool.query(

        "UPDATE users SET username = $1, password = $2 WHERE id = $3",

        [username, passwordHash, userId]

      );

    } else {

      await pool.query(

        "UPDATE users SET username = $1 WHERE id = $2",

        [username, userId]

      );

    }
    if (password && password.trim()) {
      await ensureSessionTable();
      await pool.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
    }



    const targetRole = (role || userRes.rows[0].role).toLowerCase();



    // 1. Manager Profile Update

    if (targetRole === "manager" && profile) {

      const mgrCheck = await pool.query("SELECT id FROM manager_profiles WHERE user_id = $1", [userId]);

      if (mgrCheck.rows.length > 0) {

        await pool.query(

          `UPDATE manager_profiles SET

            first_name = $1,

            last_name = $2,

            dob = $3,

            joining_date = $4,

            pan = $5,

            aadhar = $6,

            mobile = $7,

            father_mobile_no = $8,

            mother_mobile_no = $9,

            personal_email = $10,

            office_email = $11,

            location = $12,

            account_no = $13,

            ifsc = $14,

            bank_name = $15,

            bank_branch = $16

          WHERE user_id = $17`,

          [

            profile.firstName,

            profile.lastName,

            profile.dob || null,

            profile.joiningDate || null,

            profile.pan,

            profile.aadhar,

            profile.mobile,

            profile.fatherMobile || null,

            profile.motherMobile || null,

            profile.personalEmail,

            profile.officeEmail,

            profile.location,

            profile.bank ? profile.bank.accountNo : null,

            profile.bank ? profile.bank.ifsc : null,

            profile.bank ? profile.bank.bankName : null,

            profile.bank ? profile.bank.bankBranch : null,

            userId

          ]

        );

      } else {

        await pool.query(

          `INSERT INTO manager_profiles

            (user_id, first_name, last_name, dob, joining_date, pan, aadhar, mobile, father_mobile_no, mother_mobile_no, personal_email, office_email, location, account_no, ifsc, bank_name, bank_branch)

           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,

          [

            userId,

            profile.firstName,

            profile.lastName,

            profile.dob || null,

            profile.joiningDate || null,

            profile.pan,

            profile.aadhar,

            profile.mobile,

            profile.fatherMobile || null,

            profile.motherMobile || null,

            profile.personalEmail,

            profile.officeEmail,

            profile.location,

            profile.bank ? profile.bank.accountNo : null,

            profile.bank ? profile.bank.ifsc : null,

            profile.bank ? profile.bank.bankName : null,

            profile.bank ? profile.bank.bankBranch : null

          ]

        );

      }

    }



    // 2. Employee Profile Update

    if (targetRole === "employee" && employeeProfile) {

      const empCheck = await pool.query("SELECT id FROM employee_profiles WHERE user_id = $1", [userId]);

      let employeeProfileId;

      if (empCheck.rows.length > 0) {

        employeeProfileId = empCheck.rows[0].id;

        await pool.query(

          `UPDATE employee_profiles SET

            employee_id = $1,

            first_name = $2,

            last_name = $3,

            pan_no = $4,

            aadhar_no = $5,

            dob = $6,

            joining_date = $7,

            mobile_no = $8,

            father_mobile_no = $9,

            mother_mobile_no = $10,

            personal_email = $11,

            office_email = $12,

            location = $13

          WHERE id = $14`,

          [

            employeeProfile.employeeId,

            employeeProfile.firstName,

            employeeProfile.lastName,

            employeeProfile.panNo,

            employeeProfile.aadharNo,

            employeeProfile.dob && employeeProfile.dob !== "" ? employeeProfile.dob : null,

            employeeProfile.joiningDate && employeeProfile.joiningDate !== "" ? employeeProfile.joiningDate : null,

            employeeProfile.mobileNo,

            employeeProfile.fatherMobileNo || null,

            employeeProfile.motherMobileNo || null,

            employeeProfile.personalEmail,

            employeeProfile.officeEmail,

            employeeProfile.location,

            employeeProfileId

          ]

        );

      } else {

        const empRes = await pool.query(

          `INSERT INTO employee_profiles

            (user_id, employee_id, first_name, last_name, pan_no, aadhar_no, dob, joining_date, mobile_no, father_mobile_no, mother_mobile_no, personal_email, office_email, location)

           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)

           RETURNING id`,

          [

            userId,

            employeeProfile.employeeId,

            employeeProfile.firstName,

            employeeProfile.lastName,

            employeeProfile.panNo,

            employeeProfile.aadharNo,

            employeeProfile.dob && employeeProfile.dob !== "" ? employeeProfile.dob : null,

            employeeProfile.joiningDate && employeeProfile.joiningDate !== "" ? employeeProfile.joiningDate : null,

            employeeProfile.mobileNo,

            employeeProfile.fatherMobileNo || null,

            employeeProfile.motherMobileNo || null,

            employeeProfile.personalEmail,

            employeeProfile.officeEmail,

            employeeProfile.location

          ]

        );

        employeeProfileId = empRes.rows[0].id;

      }



      if (employeeProfile.bank) {

        const bankCheck = await pool.query(

          "SELECT id FROM employee_bank_details WHERE employee_profile_id = $1",

          [employeeProfileId]

        );

        if (bankCheck.rows.length > 0) {

          await pool.query(

            `UPDATE employee_bank_details SET

              account_no = $1,

              ifsc = $2,

              bank_name = $3,

              bank_branch = $4

            WHERE employee_profile_id = $5`,

            [

              employeeProfile.bank.accountNo,

              employeeProfile.bank.ifsc,

              employeeProfile.bank.bankName,

              employeeProfile.bank.bankBranch,

              employeeProfileId

            ]

          );

        } else {

          await pool.query(

            `INSERT INTO employee_bank_details

              (employee_profile_id, account_no, ifsc, bank_name, bank_branch)

             VALUES ($1,$2,$3,$4,$5)`,

            [

              employeeProfileId,

              employeeProfile.bank.accountNo,

              employeeProfile.bank.ifsc,

              employeeProfile.bank.bankName,

              employeeProfile.bank.bankBranch

            ]

          );

        }

      }

    }



    // 3. Dealer Profile Update

    if (targetRole === "dealer" && profile) {

      const dealerCheck = await pool.query("SELECT id FROM dealer_profiles WHERE user_id = $1", [userId]);

      let dealerProfileId;

      if (dealerCheck.rows.length > 0) {

        dealerProfileId = dealerCheck.rows[0].id;

        await pool.query(

          `UPDATE dealer_profiles SET

            dealer_name = $1,

            pan_no = $2,

            aadhar_no = $3,

            dob = $4,

            mobile_no = $5,

            father_mobile_no = $6,

            mother_mobile_no = $7,

            email = $8,

            location = $9

          WHERE id = $10`,

          [

            profile.dealerName,

            profile.pan,

            profile.aadhar,

            profile.dob || null,

            profile.mobile,

            profile.fatherMobile || null,

            profile.motherMobile || null,

            profile.email,

            profile.location,

            dealerProfileId

          ]

        );

      } else {

        const dealerCode = generateDealerCode();

        const dealerRes = await pool.query(

          `INSERT INTO dealer_profiles

            (user_id, dealer_code, dealer_name, pan_no, aadhar_no, dob, mobile_no, father_mobile_no, mother_mobile_no, email, location)

           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)

           RETURNING id`,

          [

            userId,

            dealerCode,

            profile.dealerName,

            profile.pan,

            profile.aadhar,

            profile.dob || null,

            profile.mobile,

            profile.fatherMobile || null,

            profile.motherMobile || null,

            profile.email,

            profile.location

          ]

        );

        dealerProfileId = dealerRes.rows[0].id;

      }



      if (profile.bank) {

        const bankCheck = await pool.query(

          "SELECT id FROM dealer_bank_details WHERE dealer_profile_id = $1",

          [dealerProfileId]

        );

        if (bankCheck.rows.length > 0) {

          await pool.query(

            `UPDATE dealer_bank_details SET

              account_no = $1,

              ifsc = $2,

              bank_name = $3,

              bank_branch = $4

            WHERE dealer_profile_id = $5`,

            [

              profile.bank.accountNo,

              profile.bank.ifsc,

              profile.bank.bankName,

              profile.bank.bankBranch,

              dealerProfileId

            ]

          );

        } else {

          await pool.query(

            `INSERT INTO dealer_bank_details

              (dealer_profile_id, account_no, ifsc, bank_name, bank_branch)

             VALUES ($1,$2,$3,$4,$5)`,

            [

              dealerProfileId,

              profile.bank.accountNo,

              profile.bank.ifsc,

              profile.bank.bankName,

              profile.bank.bankBranch

            ]

          );

        }

      }

    }



    // 4. RTO Agent Profile Update

    if (targetRole === "rto_agent" && rtoProfile) {

      const rtoCheck = await pool.query("SELECT id FROM rto_agent_profiles WHERE user_id = $1", [userId]);

      if (rtoCheck.rows.length > 0) {

        await pool.query(

          `UPDATE rto_agent_profiles SET

            first_name = $1,

            last_name = $2,

            pan_no = $3,

            aadhar_no = $4,

            dob = $5,

            joining_date = $6,

            mobile_no = $7,

            father_mobile_no = $8,

            mother_mobile_no = $9,

            personal_email = $10,

            office_email = $11,

            location = $12,

            account_no = $13,

            ifsc = $14,

            bank_name = $15,

            bank_branch = $16

          WHERE user_id = $17`,

          [

            rtoProfile.firstName,

            rtoProfile.lastName,

            rtoProfile.pan,

            rtoProfile.aadhar,

            rtoProfile.dob || null,

            rtoProfile.joiningDate || null,

            rtoProfile.mobile,

            rtoProfile.fatherMobile || null,

            rtoProfile.motherMobile || null,

            rtoProfile.personalEmail,

            rtoProfile.officeEmail,

            rtoProfile.location,

            rtoProfile.bank ? rtoProfile.bank.accountNo : null,

            rtoProfile.bank ? rtoProfile.bank.ifsc : null,

            rtoProfile.bank ? rtoProfile.bank.bankName : null,

            rtoProfile.bank ? rtoProfile.bank.bankBranch : null,

            userId

          ]

        );

      } else {

        await pool.query(

          `INSERT INTO rto_agent_profiles

            (user_id, first_name, last_name, pan_no, aadhar_no, dob, joining_date, mobile_no, father_mobile_no, mother_mobile_no, personal_email, office_email, location, account_no, ifsc, bank_name, bank_branch)

           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,

          [

            userId,

            rtoProfile.firstName,

            rtoProfile.lastName,

            rtoProfile.pan,

            rtoProfile.aadhar,

            rtoProfile.dob || null,

            rtoProfile.joiningDate || null,

            rtoProfile.mobile,

            rtoProfile.fatherMobile || null,

            rtoProfile.motherMobile || null,

            rtoProfile.personalEmail,

            rtoProfile.officeEmail,

            rtoProfile.location,

            rtoProfile.bank ? rtoProfile.bank.accountNo : null,

            rtoProfile.bank ? rtoProfile.bank.ifsc : null,

            rtoProfile.bank ? rtoProfile.bank.bankName : null,

            rtoProfile.bank ? rtoProfile.bank.bankBranch : null

          ]

        );

      }

    }



    res.json({ success: true });



  } catch (err) {

    console.error('Edit user error:', err);

    res.status(500).json({ error: 'Failed to edit user' });

  }

});



app.get("/api/admin/employee-info/:userId", async (req, res) => {

  try {

    const { userId } = req.params;



    const { rows } = await pool.query(`

      SELECT

        u.username,

        ep.employee_id,

        ep.first_name,

        ep.last_name,

        ep.pan_no,

        ep.aadhar_no,

        ep.dob,

        ep.joining_date,

        ep.mobile_no,

        ep.father_mobile_no,

        ep.mother_mobile_no,

        ep.personal_email,

        ep.office_email,

        ep.location,



        eb.account_no,

        eb.ifsc,

        eb.bank_name,

        eb.bank_branch

      FROM users u

      JOIN employee_profiles ep ON ep.user_id = u.id

      LEFT JOIN employee_bank_details eb ON eb.employee_profile_id = ep.id

      WHERE u.id = $1

    `, [userId]);



    if (!rows.length) {

      return res.status(404).json({ error: "Employee info not found" });

    }



    res.json(rows[0]);

  } catch (err) {

    console.error("EMPLOYEE INFO ERROR:", err);

    res.status(500).json({ error: "Failed to fetch employee info" });

  }

});

app.get("/api/admin/dealer-info/:userId", async (req, res) => {

  try {

    const { userId } = req.params;



    const { rows } = await pool.query(`

      SELECT 

        u.username,

        dp.dealer_code,

        dp.dealer_name,

        dp.pan_no,

        dp.aadhar_no,

        dp.dob,

        dp.mobile_no,

        dp.father_mobile_no,

        dp.mother_mobile_no,

        dp.email,

        dp.location,



        db.account_no,

        db.ifsc,

        db.bank_name,

        db.bank_branch



      FROM users u

      JOIN dealer_profiles dp ON dp.user_id = u.id

      LEFT JOIN dealer_bank_details db 

        ON db.dealer_profile_id = dp.id

      WHERE u.id = $1

    `, [userId]);



    if (!rows.length) {

      return res.status(404).json({ error: "Dealer not found" });

    }



    res.json(rows[0]);



  } catch (err) {

    console.error("DEALER INFO ERROR:", err);

    res.status(500).json({ error: "Failed to fetch dealer info" });

  }

});

app.get("/api/admin/rto-info/:userId", async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: "Invalid user ID" });
    }

    const result = await pool.query(`
      SELECT
        u.username,
        r.id,
        r.user_id,
        r.first_name,
        r.last_name,
        r.pan_no,
        r.aadhar_no,
        r.dob,
        r.joining_date,
        r.mobile_no,
        r.father_mobile_no,
        r.mother_mobile_no,
        r.personal_email,
        r.office_email,
        r.location,
        r.account_no,
        r.ifsc,
        r.bank_name,
        r.bank_branch
      FROM users u
      LEFT JOIN rto_agent_profiles r ON u.id = r.user_id
      WHERE u.id = $1 AND u.deleted_at IS NULL
    `, [userId]);

    if (!result.rows.length) {
      return res.status(404).json({ error: "RTO info not found" });
    }
    res.json(result.rows[0]);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch RTO info" });
  }
});






app.delete("/api/admin/users/:id", async (req, res) => {

  try {

    const userId = parseInt(req.params.id, 10);

    const adminId = req.authUser.id;



    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Only admins can delete users" });
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: "Invalid user ID" });

    if (userId === adminId) return res.status(400).json({ error: "You cannot delete your own account" });



    const userRes = await pool.query("SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL", [userId]);

    if (!userRes.rows.length) return res.status(404).json({ error: "User not found" });

    const role = userRes.rows[0].role;



    // Prevent admin deleting another admin

    if (role === 'admin') {

      return res.status(403).json({ error: "Admin users cannot be deleted" });

    }



    // Soft delete the user

    await pool.query("UPDATE users SET deleted_at = NOW(), status = 'inactive' WHERE id = $1", [userId]);
    await ensureSessionTable();
    await pool.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
    res.json({ success: true });

  } catch (err) {

    console.error("Delete user error:", err);

    res.status(500).json({ error: "Failed to delete user" });

  }

});



app.patch("/api/admin/users/:id/status", async (req, res) => {

  try {

    const userId = parseInt(req.params.id, 10);

    const adminId = req.authUser.id;

    const { status } = req.body; // expected 'active' or 'inactive'



    if (req.authUser.role !== "admin") return res.status(403).json({ error: 'Only admins may change user status' });

    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Invalid user ID' });

    if (!['active', 'inactive'].includes(status)) return res.status(400).json({ error: 'Invalid status' });

    if (userId === adminId) return res.status(400).json({ error: 'You cannot change your own status' });



    const userRes = await pool.query("SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL", [userId]);

    if (!userRes.rows.length) return res.status(404).json({ error: 'User not found' });

    if (userRes.rows[0].role === 'admin') return res.status(403).json({ error: 'Admin cannot be disabled' });



    await pool.query("UPDATE users SET status = $1 WHERE id = $2", [status, userId]);
    if (status !== "active") {
      await ensureSessionTable();
      await pool.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
    }
    res.json({ success: true });

  } catch (err) {

    console.error('Status update error:', err);

    res.status(500).json({ error: 'Failed to update status' });

  }

});



app.post("/api/admin/assign-employee", async (req, res) => {

  try {

    const { parentId, childId, managerId, employeeId } = req.body;



    // Support both parameter naming conventions

    const finalManagerId = parentId || managerId;

    const finalEmployeeId = childId || employeeId;



    if (!finalManagerId || !finalEmployeeId) {

      return res.status(400).json({ error: "managerId & employeeId required" });

    }



    await pool.query(

      `INSERT INTO manager_employees (manager_id, employee_id)

        VALUES ($1, $2)

        ON CONFLICT (employee_id) DO UPDATE

        SET manager_id = EXCLUDED.manager_id;



`,

      [finalManagerId, finalEmployeeId]

    );



    res.json({ success: true });

  } catch (err) {

    console.error("Assign error:", err);

    res.status(500).json({ error: "Assignment failed" });

  }

});



app.get("/api/admin/manager-employees/:managerId", async (req, res) => {

  try {

    const { managerId } = req.params;



    const { rows } = await pool.query(

      "SELECT employee_id FROM manager_employees WHERE manager_id = $1",

      [managerId]

    );



    res.json(rows.map(r => r.employee_id));

  } catch (err) {

    console.error(err);

    res.status(500).json([]);

  }

});



































app.get("/api/admin/employee-dealers/:employeeId", async (req, res) => {

  try {

    const { employeeId } = req.params;



    const { rows } = await pool.query(`

      SELECT dealer_id

      FROM employee_dealers

      WHERE employee_id = $1

    `, [employeeId]);



    res.json(rows.map(r => r.dealer_id));

  } catch (err) {

    console.error(err);

    res.status(500).json([]);

  }

});

















































app.delete("/api/admin/unassign-employee", async (req, res) => {

  try {

    const { managerId, employeeId, parentId, childId } = req.body;



    // Support both parameter naming conventions

    const finalManagerId = managerId || parentId;

    const finalEmployeeId = employeeId || childId;



    console.log("Unassign request received:", { managerId: finalManagerId, employeeId: finalEmployeeId });



    // First check if the assignment exists

    const checkResult = await pool.query(

      "SELECT * FROM manager_employees WHERE manager_id = $1 AND employee_id = $2",

      [finalManagerId, finalEmployeeId]

    );



    console.log("Existing assignment check:", checkResult.rows);



    if (checkResult.rows.length === 0) {

      console.log("No assignment found to delete");

      return res.status(404).json({ error: "Assignment not found" });

    }



    const deleteResult = await pool.query(

      "DELETE FROM manager_employees WHERE manager_id = $1 AND employee_id = $2",

      [finalManagerId, finalEmployeeId]

    );



    console.log("Delete result:", deleteResult);



    res.json({ success: true, deleted: deleteResult.rowCount });

  } catch (err) {

    console.error("Unassign error:", err);

    res.status(500).json({ error: "Unassign failed" });

  }

});













app.post("/api/admin/assign-dealer", async (req, res) => {

  const { employeeId, dealerId } = req.body;



  if (!employeeId || !dealerId) {

    return res.status(400).json({ error: "Missing fields" });

  }



  await pool.query(

    `INSERT INTO employee_dealers (employee_id, dealer_id)

     VALUES ($1, $2)

     ON CONFLICT DO NOTHING`,

    [employeeId, dealerId]

  );



  res.json({ success: true });

});



app.delete("/api/admin/unassign-dealer", async (req, res) => {

  const { employeeId, dealerId } = req.body;



  await pool.query(

    `DELETE FROM employee_dealers

     WHERE employee_id = $1 AND dealer_id = $2`,

    [employeeId, dealerId]

  );



  res.json({ success: true });

});







// ----------------- Admin Notifications -----------------

app.get("/api/admin/notifications", async (req, res) => {

  try {

    const adminId = req.authUser.id;
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }



    // Get notifications ordered by newest first

    const notificationsResult = await pool.query(

      `SELECT id, message, is_read, created_at, type 

       FROM notifications 

       WHERE user_id = $1 

       ORDER BY created_at DESC`,

      [adminId]

    );



    res.json({

      notifications: notificationsResult.rows,

      unreadCount: notificationsResult.rows.filter(n => !n.is_read).length

    });



  } catch (err) {

    console.error("Get notifications error:", err);

    res.status(500).json({ error: "Failed to get notifications" });

  }

});



app.post("/api/admin/notifications/read", async (req, res) => {

  try {

    const adminId = req.authUser.id;
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }



    // Mark all notifications for this admin as read

    const result = await pool.query(

      `UPDATE notifications 

       SET is_read = true 

       WHERE user_id = $1 AND is_read = false`,

      [adminId]

    );



    res.json({

      success: true,

      markedAsRead: result.rowCount

    });



  } catch (err) {

    console.error("Mark notifications read error:", err);

    res.status(500).json({ error: "Failed to mark notifications as read" });

  }

});



// ----------------- KHATA SYSTEM -----------------



// Helper function to validate user role from database

async function validateUserRole(userId, requiredRole) {

  const result = await pool.query(

    "SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL",

    [userId]

  );



  if (!result.rows.length) return false;



  if (requiredRole === 'admin') return result.rows[0].role === 'admin';

  if (requiredRole === 'dealer') return result.rows[0].role === 'dealer';

  if (requiredRole === 'manager') return result.rows[0].role === 'manager';



  return false;

}



// POST /api/khata/credit - Admin gives points to dealer

app.post("/api/khata/credit", async (req, res) => {

  try {

    const { dealerId, points, reason } = req.body || {};

    const adminId = req.authUser.id;
    const parsedDealerId = Number(dealerId);
    const parsedPoints = Number(points);
    const cleanReason = typeof reason === "string" ? reason.trim() : "";



    // Strict validation

    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Only admins can credit points" });

    if (!Number.isInteger(parsedDealerId) || parsedDealerId <= 0 ||
        !Number.isInteger(parsedPoints) || parsedPoints <= 0 ||
        !cleanReason || cleanReason.length > 500) {

      return res.status(400).json({ error: "Valid dealerId, positive integer points, and reason required" });

    }



    // Verify dealer exists and is dealer role

    const dealerResult = await pool.query(

      "SELECT id, username FROM users WHERE id = $1 AND role = 'dealer' AND deleted_at IS NULL",

      [parsedDealerId]

    );

    if (!dealerResult.rows.length) return res.status(404).json({ error: "Dealer not found" });



    // Insert credit transaction

    const insertResult = await pool.query(

      `INSERT INTO dealer_khata (dealer_id, points, type, reason, created_by)

       VALUES ($1, $2, 'credit', $3, $4)

       RETURNING id, created_at`,

      [parsedDealerId, parsedPoints, cleanReason, adminId]

    );



    // Create notification for the dealer

    await pool.query(

      `INSERT INTO notifications (user_id, message, type)

       VALUES ($1, $2, $3)`,

      [

        parsedDealerId,

        `Admin credited ${parsedPoints} points to your account. Reason: ${cleanReason}`,

        'khata_credit'

      ]

    );



    console.log(`✅ Admin ${adminId} credited ${parsedPoints} points to dealer ${parsedDealerId} (${dealerResult.rows[0].username})`);

    console.log(`🔔 Notification sent to dealer ${parsedDealerId}`);



    res.json({

      success: true,

      transactionId: insertResult.rows[0].id,

      message: `Credited ${parsedPoints} points to ${dealerResult.rows[0].username}`

    });



  } catch (err) {

    console.error("KHATA CREDIT ERROR:", err);

    res.status(500).json({ error: "Failed to credit points" });

  }

});



// POST /api/khata/redeem - Dealer redeems their points

app.post("/api/khata/redeem", async (req, res) => {

  const client = await pool.connect();
  let txOpen = false;

  try {

    const { points, reason } = req.body || {};

    const dealerId = req.authUser.id;
    const parsedPoints = Number(points);
    const cleanReason = typeof reason === "string" ? reason.trim() : "";



    // Strict validation

    if (req.authUser.role !== "dealer") return res.status(403).json({ error: "Only dealers can redeem points" });

    if (!Number.isInteger(parsedPoints) || parsedPoints <= 0 ||
        !cleanReason || cleanReason.length > 500) {

      return res.status(400).json({ error: "Positive integer points and reason required" });

    }



    await client.query("BEGIN");
    txOpen = true;

    // Lock the dealer's user row to serialize concurrent redemptions and prevent double-spend.
    const dealerLock = await client.query(
      "SELECT id FROM users WHERE id = $1 AND role = 'dealer' AND status = 'active' AND deleted_at IS NULL FOR UPDATE",
      [dealerId]
    );
    if (!dealerLock.rows.length) {
      await client.query("ROLLBACK");
      txOpen = false;
      return res.status(403).json({ error: "Only active dealers can redeem points" });
    }



    // Check sufficient balance inside the transaction

    const balanceResult = await client.query(

      `SELECT 

        COALESCE(SUM(CASE WHEN type = 'credit' THEN points ELSE 0 END), 0) -

        COALESCE(SUM(CASE WHEN type = 'debit' THEN points ELSE 0 END), 0) AS balance

       FROM dealer_khata 

       WHERE dealer_id = $1`,

      [dealerId]

    );



    const currentBalance = parseInt(balanceResult.rows[0].balance, 10) || 0;

    if (currentBalance < parsedPoints) {
      await client.query("ROLLBACK");
      txOpen = false;

      return res.status(400).json({

        error: "Insufficient balance",

        currentBalance,

        requestedPoints: parsedPoints

      });

    }



    // Insert debit transaction

    const insertResult = await client.query(

      `INSERT INTO dealer_khata (dealer_id, points, type, reason, created_by)

       VALUES ($1, $2, 'debit', $3, $4)

       RETURNING id, created_at`,

      [dealerId, parsedPoints, cleanReason, dealerId]

    );

    await client.query("COMMIT");
    txOpen = false;



    console.log(`✅ Dealer ${dealerId} redeemed ${parsedPoints} points`);



    res.json({

      success: true,

      transactionId: insertResult.rows[0].id,

      pointsRedeemed: parsedPoints,

      remainingBalance: currentBalance - parsedPoints

    });



  } catch (err) {
    if (txOpen) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("KHATA REDEEM ERROR:", err);

    res.status(500).json({ error: "Failed to redeem points" });

  } finally {
    client.release();
  }

});



// GET /api/khata - View khata records

app.get("/api/khata", async (req, res) => {

  try {

    const userId = req.authUser.id;

    const actualRole = req.authUser.role;



    // Managers and employees are forbidden from khata routes

    if (actualRole === 'manager' || actualRole === 'employee') {

      return res.status(403).json({ error: "Managers and employees cannot access khata system" });

    }



    let query = "";

    let params = [];



    if (actualRole === 'admin') {

      // Admin sees all dealer khata records with dealer names

      query = `

        SELECT 

          dk.id,

          dk.dealer_id,

          u.username as dealer_username,

          dk.points,

          dk.type,

          dk.reason,

          dk.created_by,

          creator.username as created_by_name,

          dk.created_at

        FROM dealer_khata dk

        JOIN users u ON u.id = dk.dealer_id

        JOIN users creator ON creator.id = dk.created_by

        ORDER BY dk.created_at DESC

      `;

    } else if (actualRole === 'dealer') {

      // Dealer sees only their own records

      query = `

        SELECT 

          dk.id,

          dk.dealer_id,

          dk.points,

          dk.type,

          dk.reason,

          dk.created_by,

          creator.username as created_by_name,

          dk.created_at

        FROM dealer_khata dk

        JOIN users creator ON creator.id = dk.created_by

        WHERE dk.dealer_id = $1

        ORDER BY dk.created_at DESC

      `;

      params = [userId];

    } else {

      return res.status(403).json({ error: "Access denied" });

    }



    const { rows } = await pool.query(query, params);

    res.json(rows);



  } catch (err) {

    console.error("KHATA VIEW ERROR:", err);

    res.status(500).json({ error: "Failed to fetch khata records" });

  }

});



// GET /api/khata/balance - Get dealer balance

app.get("/api/khata/balance", async (req, res) => {

  try {

    const dealerId = req.authUser.id;
    if (req.authUser.role !== "dealer") return res.status(403).json({ error: "Only dealers can check balance" });



    // Calculate balance

    const balanceResult = await pool.query(

      `SELECT 

        COALESCE(SUM(CASE WHEN type = 'credit' THEN points ELSE 0 END), 0) -

        COALESCE(SUM(CASE WHEN type = 'debit' THEN points ELSE 0 END), 0) AS balance

       FROM dealer_khata 

       WHERE dealer_id = $1`,

      [dealerId]

    );



    const balance = parseInt(balanceResult.rows[0].balance) || 0;



    res.json({ balance });



  } catch (err) {

    console.error("KHATA BALANCE ERROR:", err);

    res.status(500).json({ error: "Failed to fetch balance" });

  }

});



// GET /api/khata/dealers - Get list of all dealers (for admin dropdown)

app.get("/api/khata/dealers", async (req, res) => {

  try {

    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Admin access required" });



    // Get all active dealers with their proper names

    const { rows } = await pool.query(

      `SELECT 

         u.id, 

         u.username,

         COALESCE(ep.first_name || ' ' || ep.last_name, u.username) as display_name

       FROM users u

       LEFT JOIN employee_profiles ep ON ep.user_id = u.id

       WHERE u.role = 'dealer' AND u.deleted_at IS NULL 

       ORDER BY COALESCE(ep.first_name || ' ' || ep.last_name, u.username)`

    );



    res.json(rows);



  } catch (err) {

    console.error("KHATA DEALERS ERROR:", err);

    res.status(500).json({ error: "Failed to fetch dealers" });

  }

});



// GET /api/dealer/notifications - Get dealer notifications

app.get("/api/dealer/notifications", async (req, res) => {

  try {

    const dealerId = req.authUser.id;
    if (req.authUser.role !== "dealer") return res.status(403).json({ error: "Dealer access required" });



    // Get notifications ordered by newest first

    const notificationsResult = await pool.query(

      `SELECT id, message, is_read, created_at, type 

       FROM notifications 

       WHERE user_id = $1 

       ORDER BY created_at DESC`,

      [dealerId]

    );



    res.json({

      notifications: notificationsResult.rows,

      unreadCount: notificationsResult.rows.filter(n => !n.is_read).length

    });



  } catch (err) {

    console.error("Get dealer notifications error:", err);

    res.status(500).json({ error: "Failed to get notifications" });

  }

});



// POST /api/dealer/notifications/read - Mark dealer notifications as read

app.post("/api/dealer/notifications/read", async (req, res) => {

  try {

    const dealerId = req.authUser.id;
    if (req.authUser.role !== "dealer") return res.status(403).json({ error: "Dealer access required" });



    // Mark all notifications for this dealer as read

    const result = await pool.query(

      `UPDATE notifications 

       SET is_read = true 

       WHERE user_id = $1 AND is_read = false`,

      [dealerId]

    );



    res.json({

      success: true,

      markedAsRead: result.rowCount

    });



  } catch (err) {

    console.error("Mark dealer notifications read error:", err);

    res.status(500).json({ error: "Failed to mark notifications as read" });

  }

});

app.get("/api/all-users", async (req, res) => {

  try {

    const { rows } = await pool.query(`

      SELECT
        u.id,
        u.username,
        u.role,
        COALESCE(dp.dealer_name, u.username) AS display_name
      FROM users u
      LEFT JOIN dealer_profiles dp ON dp.user_id = u.id
      WHERE u.deleted_at IS NULL AND u.status = 'active'
        AND ($1 = 'admin' OR u.role = 'dealer')
      ORDER BY u.username

    `, [req.authUser.role]);



    res.json(rows);

  } catch (err) {

    console.error("ALL USERS ERROR:", err);

    res.status(500).json({ error: "Failed to fetch all users" });

  }

});



// ================= USER PROFILE ENDPOINTS =================

app.get("/api/user/manager-info/:userId", async (req, res) => {

  try {

    const { userId } = req.params;



    const { rows } = await pool.query(`

      SELECT

        u.username,

        mp.first_name,

        mp.last_name,

        mp.dob,

        mp.joining_date,

        mp.pan,

        mp.aadhar,

        mp.mobile,

        mp.father_mobile_no,

        mp.mother_mobile_no,

        mp.personal_email,

        mp.office_email,

        mp.location,

        mp.account_no,

        mp.ifsc,

        mp.bank_name,

        mp.bank_branch

      FROM users u

      LEFT JOIN manager_profiles mp ON mp.user_id = u.id

      WHERE u.id = $1

    `, [userId]);



    if (!rows.length) {

      return res.status(404).json({ error: "Manager not found" });

    }



    res.json(rows[0]);



  } catch (err) {

    console.error("MANAGER PROFILE ERROR:", err);

    res.status(500).json({ error: "Failed to fetch manager profile" });

  }

});





app.get("/api/user/dealer-info/:userId", async (req, res) => {

  try {

    const { userId } = req.params;



    const { rows } = await pool.query(`

      SELECT 

        u.username,

        dp.dealer_code,

        dp.dealer_name,

        dp.pan_no,

        dp.aadhar_no,

        dp.dob,

        dp.mobile_no,

        dp.father_mobile_no,

        dp.mother_mobile_no,

        dp.email,

        dp.location,



        db.account_no,

        db.ifsc,

        db.bank_name,

        db.bank_branch



      FROM users u

      JOIN dealer_profiles dp ON dp.user_id = u.id

      LEFT JOIN dealer_bank_details db 

        ON db.dealer_profile_id = dp.id

      WHERE u.id = $1

    `, [userId]);



    if (!rows.length) {

      return res.status(404).json({ error: "Dealer not found" });

    }



    res.json(rows[0]);



  } catch (err) {

    console.error("DEALER INFO ERROR:", err);

    res.status(500).json({ error: "Failed to fetch dealer info" });

  }

});









// EMPLOYEE PROFILE

app.get("/api/user/employee-info/:id", async (req, res) => {

  try {

    const { id } = req.params;



    const { rows } = await pool.query(`

      SELECT

        ep.employee_id,

        ep.first_name,

        ep.last_name,

        ep.pan_no,

        ep.aadhar_no,

        ep.dob,

        ep.joining_date,

        ep.mobile_no,

        ep.father_mobile_no,

        ep.mother_mobile_no,

        ep.personal_email,

        ep.office_email,

        ep.location,

        eb.account_no,

        eb.ifsc,

        eb.bank_name,

        eb.bank_branch

      FROM employee_profiles ep

      LEFT JOIN employee_bank_details eb 

        ON eb.employee_profile_id = ep.id

      WHERE ep.user_id = $1

    `, [id]);



    if (!rows.length) return res.status(404).json({ error: "Employee not found" });



    res.json(rows[0]);

  } catch (err) {

    console.error(err);

    res.status(500).json({ error: "Server error" });

  }

});







// ==================== MESSAGING SYSTEM ====================

// Get user conversations
app.get("/api/messages", async (req, res) => {
  try {
    const userId = req.authUser.id;

    // Get conversations where user is either sender or receiver
    const { rows } = await pool.query(`
      SELECT DISTINCT 
        m.id,
        m.sender_id,
        m.receiver_ids,
        m.message,
        m.type,
        m.timestamp,
        CASE 
          WHEN m.sender_id = $1 THEN (
            SELECT json_agg(u.username) 
            FROM jsonb_array_elements_text(m.receiver_ids) AS rid
            JOIN users u ON u.id::text = rid
          )
          ELSE (
            SELECT u.username
            FROM users u 
            WHERE u.id = m.sender_id
          )
        END as participant_name,
        CASE 
          WHEN m.sender_id = $1 THEN (
            SELECT json_agg(u.id) 
            FROM jsonb_array_elements_text(m.receiver_ids) AS rid
            JOIN users u ON u.id::text = rid
          )
          ELSE m.sender_id::text
        END as participant_id
      FROM messages m
      WHERE m.sender_id = $1 OR $1 = ANY(m.receiver_ids)
      ORDER BY m.timestamp DESC
    `, [userId]);

    res.json(rows);
  } catch (err) {
    console.error("Error getting conversations:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Send new message
app.post("/api/messages", async (req, res) => {
  try {
    const { receiverIds, message, type } = req.body || {};
    const senderId = req.authUser.id;

    if (!Array.isArray(receiverIds) || !receiverIds.length ||
        receiverIds.some(id => !Number.isInteger(Number(id)) || Number(id) <= 0) ||
        typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Missing required fields" });
    }
    const normalizedReceiverIds = [...new Set(receiverIds.map(Number))];
    const activeReceivers = await pool.query(
      "SELECT id FROM users WHERE id = ANY($1::integer[]) AND status = 'active' AND deleted_at IS NULL",
      [normalizedReceiverIds]
    );
    if (activeReceivers.rows.length !== normalizedReceiverIds.length) {
      return res.status(400).json({ error: "One or more recipients are unavailable" });
    }

    // Insert message into database
    const { rows } = await pool.query(`
      INSERT INTO messages (sender_id, receiver_ids, message, type)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [senderId, JSON.stringify(normalizedReceiverIds), message.trim(), type || 'individual']);

    // Create read receipts for sender
    for (const receiverId of normalizedReceiverIds) {
      await pool.query(`
        INSERT INTO message_reads (message_id, user_id)
        VALUES ($1, $2)
        ON CONFLICT (message_id, user_id) DO NOTHING
      `, [rows[0].id, receiverId]);
    }

    console.log("📤 Message sent successfully:", {
      senderId,
      receiverIds,
      message,
      type: type || 'individual'
    });

    res.status(201).json({
      success: true,
      message: "Message sent successfully",
      data: rows[0]
    });

  } catch (err) {
    console.error("Error sending message:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Get conversation between two users
app.get("/api/conversations/:userId1/:userId2", async (req, res) => {
  try {
    const { userId1, userId2 } = req.params;
    const authenticatedId = String(req.authUser.id);
    if (userId1 !== authenticatedId && userId2 !== authenticatedId) {
      return res.status(403).json({ error: "You may only access your own conversations" });
    }

    const { rows } = await pool.query(`
      SELECT 
        m.id,
        m.sender_id,
        m.receiver_ids,
        m.message,
        m.type,
        m.timestamp
      FROM messages m
      WHERE (m.sender_id = $1 AND $2 = ANY(m.receiver_ids))
         OR (m.sender_id = $2 AND $1 = ANY(m.receiver_ids))
      ORDER BY m.timestamp ASC
    `, [userId1, userId2]);

    res.json(rows);
  } catch (err) {
    console.error("Error getting conversation:", err);
    res.status(500).json({ error: "Server error" });
  }
});
// ==========================================
// BANK MANAGEMENT MODULE APIs
// ==========================================

// Get all banks
app.get("/api/banks", async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM banks ORDER BY bank_name ASC");
    res.json(rows);
  } catch (err) {
    console.error("GET /api/banks error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Get specific bank and its branches
app.get("/api/banks/:id", async (req, res) => {
  try {
    const bankId = parseInt(req.params.id, 10);
    if (isNaN(bankId)) return res.status(400).json({ error: "Invalid bank ID" });

    const bankRes = await pool.query("SELECT * FROM banks WHERE id = $1", [bankId]);
    if (!bankRes.rows.length) return res.status(404).json({ error: "Bank not found" });

    const branchesRes = await pool.query("SELECT * FROM branches WHERE bank_id = $1 ORDER BY branch_name ASC", [bankId]);

    res.json({
      ...bankRes.rows[0],
      branches: branchesRes.rows
    });
  } catch (err) {
    console.error("GET /api/banks/:id error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Create new bank with branches
app.post("/api/banks", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Admin access only" });

    const { bankName, branches } = req.body;

    // Validate bankName
    if (!bankName || typeof bankName !== 'string' || !bankName.trim()) {
      return res.status(400).json({ error: "Bank Name is required" });
    }

    // Validate branches
    if (!branches || !Array.isArray(branches)) {
      return res.status(400).json({ error: "Branches list must be an array" });
    }

    for (let i = 0; i < branches.length; i++) {
      const br = branches[i];
      if (!br.branchName || typeof br.branchName !== 'string' || !br.branchName.trim()) {
        return res.status(400).json({ error: `Branch Name is required at index ${i + 1}` });
      }
      const limit = Number(br.geoLimit);
      if (isNaN(limit) || limit <= 0) {
        return res.status(400).json({ error: `GEO Limit must be a number greater than zero at index ${i + 1}` });
      }
    }

    // Check if bank name already exists (case-insensitive)
    const duplicateCheck = await pool.query(
      "SELECT id FROM banks WHERE LOWER(bank_name) = LOWER($1)",
      [bankName.trim()]
    );
    if (duplicateCheck.rows.length) {
      return res.status(400).json({ error: "Bank already exists" });
    }

    // Start database transaction
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const insertBankRes = await client.query(
        "INSERT INTO banks (bank_name) VALUES ($1) RETURNING id",
        [bankName.trim()]
      );
      const bankId = insertBankRes.rows[0].id;

      for (const br of branches) {
        await client.query(
          "INSERT INTO branches (bank_id, branch_name, geo_limit, loan_assigned) VALUES ($1, $2, $3, $4)",
          [bankId, br.branchName.trim(), Number(br.geoLimit), br.loanAssigned ? br.loanAssigned.trim() : null]
        );
      }

      await client.query("COMMIT");
      res.status(201).json({ success: true, bankId, message: "Bank created successfully" });
    } catch (txErr) {
      await client.query("ROLLBACK");
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("POST /api/banks error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Update bank and its branches
app.put("/api/banks/:id", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Admin access only" });

    const bankId = parseInt(req.params.id);
    if (isNaN(bankId)) return res.status(400).json({ error: "Invalid bank ID" });

    const { bankName, branches } = req.body;

    // Validate bankName
    if (!bankName || typeof bankName !== 'string' || !bankName.trim()) {
      return res.status(400).json({ error: "Bank Name is required" });
    }

    // Validate branches
    if (!branches || !Array.isArray(branches)) {
      return res.status(400).json({ error: "Branches list must be an array" });
    }

    for (let i = 0; i < branches.length; i++) {
      const br = branches[i];
      if (!br.branchName || typeof br.branchName !== 'string' || !br.branchName.trim()) {
        return res.status(400).json({ error: `Branch Name is required at index ${i + 1}` });
      }
      const limit = Number(br.geoLimit);
      if (isNaN(limit) || limit <= 0) {
        return res.status(400).json({ error: `GEO Limit must be a number greater than zero at index ${i + 1}` });
      }
    }

    // Check if bank exists
    const bankCheck = await pool.query("SELECT id FROM banks WHERE id = $1", [bankId]);
    if (!bankCheck.rows.length) {
      return res.status(404).json({ error: "Bank not found" });
    }

    // Check duplicate bank name (excluding current ID)
    const duplicateCheck = await pool.query(
      "SELECT id FROM banks WHERE LOWER(bank_name) = LOWER($1) AND id <> $2",
      [bankName.trim(), bankId]
    );
    if (duplicateCheck.rows.length) {
      return res.status(400).json({ error: "Bank name already exists" });
    }

    // Start database transaction
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Update bank name
      await client.query("UPDATE banks SET bank_name = $1 WHERE id = $2", [bankName.trim(), bankId]);

      // Delete current branches
      await client.query("DELETE FROM branches WHERE bank_id = $1", [bankId]);

      // Insert new branches
      for (const br of branches) {
        await client.query(
          "INSERT INTO branches (bank_id, branch_name, geo_limit, loan_assigned) VALUES ($1, $2, $3, $4)",
          [bankId, br.branchName.trim(), Number(br.geoLimit), br.loanAssigned ? br.loanAssigned.trim() : null]
        );
      }

      await client.query("COMMIT");
      res.json({ success: true, message: "Bank updated successfully" });
    } catch (txErr) {
      await client.query("ROLLBACK");
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("PUT /api/banks/:id error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Delete bank and its branches
app.delete("/api/banks/:id", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Admin access only" });

    const bankId = parseInt(req.params.id);
    if (isNaN(bankId)) return res.status(400).json({ error: "Invalid bank ID" });

    // Check if bank exists
    const bankCheck = await pool.query("SELECT id FROM banks WHERE id = $1", [bankId]);
    if (!bankCheck.rows.length) {
      return res.status(404).json({ error: "Bank not found" });
    }

    // Start database transaction
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Delete branches
      await client.query("DELETE FROM branches WHERE bank_id = $1", [bankId]);

      // Delete bank
      await client.query("DELETE FROM banks WHERE id = $1", [bankId]);

      await client.query("COMMIT");
      res.json({ success: true, message: "Bank deleted successfully" });
    } catch (txErr) {
      await client.query("ROLLBACK");
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("DELETE /api/banks/:id error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ==========================================
// Indian Blue Book (IBB) API Proxy endpoints
// ==========================================
const https = require("https");
let ibbSessionCookies = null;

function parseIbbCookies(cookieHeaders) {
  if (!cookieHeaders) return {};
  const cookies = {};
  cookieHeaders.forEach(header => {
    const parts = header.split(";")[0].split("=");
    const name = parts[0].trim();
    const value = parts.slice(1).join("=").trim();
    if (name) cookies[name] = value;
  });
  return cookies;
}

function stringifyIbbCookies(cookies) {
  return Object.keys(cookies).map(name => `${name}=${cookies[name]}`).join("; ");
}

function loginToIbb() {
  return new Promise((resolve, reject) => {
    const email = process.env.IBB_EMAIL;
    const password = process.env.IBB_PASSWORD;
    if (!email || !password) {
      return reject(new Error("IBB integration credentials are not configured"));
    }

    const postData = JSON.stringify({ email, password });

    const reqOptions = {
      hostname: "partner.indianbluebook.com",
      port: 443,
      path: "/api/auth/login",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(postData),
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      }
    };

    const req = https.request(reqOptions, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        try {
          const body = JSON.parse(data);
          if (res.statusCode === 200 && body.success) {
            console.log("Logged in to IBB successfully");
            const cookies = parseIbbCookies(res.headers["set-cookie"]);
            ibbSessionCookies = cookies;
            resolve(cookies);
          } else {
            reject(new Error(body.error || `Login failed with status ${res.statusCode}`));
          }
        } catch (err) {
          reject(new Error(`Failed to parse login response: ${err.message}`));
        }
      });
    });

    req.on("error", reject);
    req.write(postData);
    req.end();
  });
}

function requestIbbApi(postData, cookies) {
  const payload = JSON.stringify(postData);
  const options = {
    hostname: "partner.indianbluebook.com",
    port: 443,
    path: "/api/partner",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload),
      "Cookie": stringifyIbbCookies(cookies),
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  };

  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        try {
          resolve({
            statusCode: res.statusCode,
            data: JSON.parse(body)
          });
        } catch (e) {
          reject(new Error("Invalid JSON response from IBB API"));
        }
      });
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function requestIbbCities(cookies) {
  const options = {
    hostname: "partner.indianbluebook.com",
    port: 443,
    path: "/api/dealer/cities",
    method: "GET",
    headers: {
      "Cookie": stringifyIbbCookies(cookies),
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  };

  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        try {
          resolve({
            statusCode: res.statusCode,
            data: JSON.parse(body)
          });
        } catch (e) {
          reject(new Error("Invalid JSON response from IBB API"));
        }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function callIbbApiWithRetry(postData) {
  let cookies = ibbSessionCookies;
  if (!cookies) {
    cookies = await loginToIbb();
  }
  try {
    let result = await requestIbbApi(postData, cookies);
    const isUnauthorized = result.statusCode === 401 || (result.data && result.data.status === 401);
    if (isUnauthorized) {
      console.log("IBB API returned 401 Unauthorized status, retrying login...");
      ibbSessionCookies = null;
      cookies = await loginToIbb();
      result = await requestIbbApi(postData, cookies);
    }
    return result.data;
  } catch (err) {
    console.log("Error in IBB API request, retrying login...", err);
    ibbSessionCookies = null;
    cookies = await loginToIbb();
    const result = await requestIbbApi(postData, cookies);
    return result.data;
  }
}

app.get("/api/ibb/makes", externalProxyRateLimiter, async (req, res) => {
  try {
    const year = parseInt(req.query.year, 10);
    const month = parseInt(req.query.month, 10);
    if (!Number.isInteger(year) || year < 1990 || year > 2035 ||
        !Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ error: "Valid year and month are required" });
    }
    const result = await callIbbApiWithRetry({
      for: "make",
      year,
      month
    });
    if (result.status === 200 || result.status === "success") {
      res.json({ success: true, makes: result.make || [] });
    } else {
      res.status(result.status === 422 ? 422 : 500).json({ error: result.message || "Failed to fetch makes" });
    }
  } catch (err) {
    console.error("GET /api/ibb/makes error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get("/api/ibb/models", externalProxyRateLimiter, async (req, res) => {
  try {
    const year = parseInt(req.query.year, 10);
    const month = parseInt(req.query.month, 10);
    const make = typeof req.query.make === "string" ? req.query.make.trim() : "";
    if (!Number.isInteger(year) || year < 1990 || year > 2035 ||
        !Number.isInteger(month) || month < 1 || month > 12 ||
        !make || make.length > 100) {
      return res.status(400).json({ error: "Valid year, month, and make are required" });
    }
    const result = await callIbbApiWithRetry({
      for: "model",
      year,
      month,
      make
    });
    if (result.status === 200 || result.status === "success") {
      res.json({ success: true, models: result.model || [] });
    } else {
      res.status(result.status === 422 ? 422 : 500).json({ error: result.message || "Failed to fetch models" });
    }
  } catch (err) {
    console.error("GET /api/ibb/models error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get("/api/ibb/variants", externalProxyRateLimiter, async (req, res) => {
  try {
    const year = parseInt(req.query.year, 10);
    const month = parseInt(req.query.month, 10);
    const make = typeof req.query.make === "string" ? req.query.make.trim() : "";
    const model = typeof req.query.model === "string" ? req.query.model.trim() : "";
    if (!Number.isInteger(year) || year < 1990 || year > 2035 ||
        !Number.isInteger(month) || month < 1 || month > 12 ||
        !make || make.length > 100 || !model || model.length > 100) {
      return res.status(400).json({ error: "Valid year, month, make, and model are required" });
    }
    const result = await callIbbApiWithRetry({
      for: "variant",
      year,
      month,
      make,
      model
    });
    if (result.status === 200 || result.status === "success") {
      res.json({ success: true, variants: result.variant || [] });
    } else {
      res.status(result.status === 422 ? 422 : 500).json({ error: result.message || "Failed to fetch variants" });
    }
  } catch (err) {
    console.error("GET /api/ibb/variants error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get("/api/ibb/colors", externalProxyRateLimiter, async (req, res) => {
  try {
    const result = await callIbbApiWithRetry({
      for: "color"
    });
    if (result.status === 200 || result.status === "success") {
      res.json({ success: true, colors: result.color || [] });
    } else {
      res.status(500).json({ error: result.message || "Failed to fetch colors" });
    }
  } catch (err) {
    console.error("GET /api/ibb/colors error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get("/api/ibb/cities", externalProxyRateLimiter, async (req, res) => {
  try {
    let cookies = ibbSessionCookies;
    if (!cookies) {
      cookies = await loginToIbb();
    }
    let result;
    try {
      result = await requestIbbCities(cookies);
      if (result.statusCode === 401 || (result.data && result.data.status === 401)) {
        console.log("IBB cities API returned 401, retrying login...");
        ibbSessionCookies = null;
        cookies = await loginToIbb();
        result = await requestIbbCities(cookies);
      }
    } catch (err) {
      console.log("Error fetching IBB cities, retrying login...", err);
      ibbSessionCookies = null;
      cookies = await loginToIbb();
      result = await requestIbbCities(cookies);
    }
    
    if (result && result.data && (result.data.status === 200 || result.data.message === "success")) {
      res.json({ success: true, cities: result.data.city || [] });
    } else {
      res.status(500).json({ error: result?.data?.message || "Failed to fetch cities" });
    }
  } catch (err) {
    console.error("GET /api/ibb/cities error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get("/api/ibb/price", externalProxyRateLimiter, async (req, res) => {
  try {
    const year = parseInt(req.query.year, 10);
    const month = parseInt(req.query.month, 10);
    const owner = parseInt(req.query.owner, 10);
    const kms = parseInt(req.query.kms, 10);
    const make = typeof req.query.make === "string" ? req.query.make.trim() : "";
    const model = typeof req.query.model === "string" ? req.query.model.trim() : "";
    const variant = typeof req.query.variant === "string" ? req.query.variant.trim() : "";
    const color = typeof req.query.color === "string" ? req.query.color.trim() : "";
    const location = typeof req.query.location === "string" ? req.query.location.trim() : "";
    if (!Number.isInteger(year) || year < 1990 || year > 2035 ||
        !Number.isInteger(month) || month < 1 || month > 12 ||
        !Number.isInteger(owner) || owner < 1 || owner > 20 ||
        !Number.isInteger(kms) || kms < 0 || kms > 5000000 ||
        !make || make.length > 100 || !model || model.length > 100 ||
        !variant || variant.length > 120 || !color || color.length > 60 ||
        location.length > 80) {
      return res.status(400).json({ error: "All parameters must be valid (year, month, make, model, variant, color, kms, owner)" });
    }

    const loc = location ? location.toUpperCase() : "KOTTAYAM";

    const result = await callIbbApiWithRetry({
      for: "comprehensivePrice",
      year,
      month,
      make,
      model,
      variant,
      location: loc,
      color,
      owner,
      kilometer: kms,
      customer_ip: ""
    });

    if (result && (result.status === 200 || result.status === "success")) {
      const valuation = {
        tradeIn: result.ForTradeinPrice ? {
          fair: result.ForTradeinPrice[0] || null,
          market: result.ForTradeinPrice[1] || null,
          best: result.ForTradeinPrice[2] || null
        } : null,
        private: result.ForPrivatePrice ? {
          fair: result.ForPrivatePrice[0] || null,
          market: result.ForPrivatePrice[1] || null,
          best: result.ForPrivatePrice[2] || null
        } : null,
        retail: result.ForRetailPrice ? {
          fair: result.ForRetailPrice[0] || null,
          market: result.ForRetailPrice[1] || null,
          best: result.ForRetailPrice[2] || null
        } : null,
        cpo: result.ForCPOPrice ? {
          fair: result.ForCPOPrice[0] || null,
          market: result.ForCPOPrice[1] || null,
          best: result.ForCPOPrice[2] || null
        } : null
      };

      res.json({ success: true, valuation });
    } else {
      res.status(500).json({ error: result?.message || "Failed to calculate comprehensive price" });
    }
  } catch (err) {
    console.error("GET /api/ibb/price error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ==================== POLICY MANAGEMENT APIs ====================

// ==================== POLICY MANAGEMENT APIs ====================

// Setup tables on startup
(async () => {
  try {
    // Main policies table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS loan_policies (
        id SERIAL PRIMARY KEY,
        bank_id INTEGER NOT NULL,
        bank_name TEXT NOT NULL,
        product_type TEXT NOT NULL,
        scheme_name TEXT NOT NULL,
        loan_amt NUMERIC NOT NULL,
        tenure INTEGER NOT NULL,
        bt_tenure INTEGER,
        vehicle_age_months INTEGER,
        ohp TEXT NOT NULL,
        os_no TEXT NOT NULL DEFAULT '',
        income_profiles JSONB NOT NULL DEFAULT '[]',
        pan_aadhar TEXT NOT NULL,
        min_age INTEGER NOT NULL,
        max_age INTEGER NOT NULL,
        applicant TEXT NOT NULL,
        abb NUMERIC NOT NULL,
        ltv NUMERIC NOT NULL,
        cibil INTEGER NOT NULL,
        cibil_details JSONB NOT NULL DEFAULT '{}',
        custom_field_values JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      ALTER TABLE loan_policies ADD COLUMN IF NOT EXISTS bt_tenure INTEGER
    `);
    await pool.query(`
      ALTER TABLE loan_policies ADD COLUMN IF NOT EXISTS vehicle_age_months INTEGER
    `);
    await pool.query(`
      ALTER TABLE loan_policies ADD COLUMN IF NOT EXISTS os_no TEXT NOT NULL DEFAULT ''
    `);
    await pool.query(`
      ALTER TABLE loan_policies ADD COLUMN IF NOT EXISTS cibil_details JSONB NOT NULL DEFAULT '{}'
    `);
    // Add custom_field_values column if it doesn't exist (migration)
    await pool.query(`
      ALTER TABLE loan_policies ADD COLUMN IF NOT EXISTS custom_field_values JSONB NOT NULL DEFAULT '{}'
    `);

    // Custom field definitions table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS policy_field_schemas (
        id SERIAL PRIMARY KEY,
        bank_id INTEGER NOT NULL,
        product_type TEXT NOT NULL,
        field_label TEXT NOT NULL,
        field_type TEXT NOT NULL DEFAULT 'text',
        field_options JSONB DEFAULT '[]',
        is_required BOOLEAN DEFAULT false,
        sort_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS bank_vehicle_tiers (
        id SERIAL PRIMARY KEY,
        bank_id INTEGER NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
        bank_name TEXT NOT NULL,
        tier_name TEXT NOT NULL CHECK (tier_name IN ('Tier 1', 'Tier 2', 'Tier 3', 'Tier 4', 'Stopped Models')),
        mfg_year INTEGER NOT NULL CHECK (mfg_year BETWEEN 2010 AND 2030),
        mfg_month INTEGER NOT NULL CHECK (mfg_month BETWEEN 1 AND 12),
        make TEXT NOT NULL,
        model TEXT NOT NULL,
        variant TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE (bank_id, tier_name, mfg_year, mfg_month, make, model, variant)
      )
    `);
    await pool.query(`
      ALTER TABLE bank_vehicle_tiers
      ADD COLUMN IF NOT EXISTS ltv_amount NUMERIC(12, 2),
      ADD COLUMN IF NOT EXISTS tenure INTEGER
    `);

    console.log("✅ loan_policies table ready");
    console.log("✅ policy_field_schemas table ready");
    console.log("✅ bank_vehicle_tiers table ready");
  } catch (err) {
    console.error("❌ Policy table setup error:", err.message);
  }
})();

// ── GET /api/tiers?bankId=X ─────────────────────────────────────
app.get("/api/tiers", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access only" });
    }

    const bankId = parseInt(req.query.bankId, 10);
    if (!bankId) return res.status(400).json({ error: "bankId is required" });

    const { rows } = await pool.query(
      "SELECT * FROM bank_vehicle_tiers WHERE bank_id = $1 ORDER BY tier_name, make, model, variant",
      [bankId]
    );
    res.json(rows);
  } catch (err) {
    console.error("GET /api/tiers error:", err);
    res.status(500).json({ error: "Failed to load tier vehicles" });
  }
});

// ── POST /api/tiers ─────────────────────────────────────────────
app.post("/api/tiers", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access only" });
    }

    const { bankId, tierName, mfgYear, mfgMonth, make, model, variant, vehicles } = req.body;
    const parsedBankId = Number(bankId);
    const parsedYear = Number(mfgYear);
    const parsedMonth = Number(mfgMonth);
    const validTiers = ["Tier 1", "Tier 2", "Tier 3", "Tier 4", "Stopped Models"];
    const vehicleEntries = Array.isArray(vehicles)
      ? vehicles
      : (typeof model === "string" && typeof variant === "string" ? [{ model, variant }] : []);

    if (!Number.isInteger(parsedBankId) || parsedBankId <= 0 ||
        !validTiers.includes(tierName) ||
        !Number.isInteger(parsedYear) || parsedYear < 2010 || parsedYear > 2030 ||
        !Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12 ||
        typeof make !== "string" || !make.trim() ||
        !vehicleEntries.length ||
        !vehicleEntries.every(entry =>
          typeof entry.model === "string" && entry.model.trim() &&
          typeof entry.variant === "string" && entry.variant.trim()
        )) {
      return res.status(400).json({ error: "Valid bank, tier, manufacturing date, make, model and variant are required" });
    }

    const client = await pool.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;

      const bankResult = await client.query(
        "SELECT bank_name FROM banks WHERE id = $1 FOR UPDATE",
        [parsedBankId]
      );
      if (!bankResult.rows.length) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return res.status(404).json({ error: "Bank not found" });
      }

      const insertedVehicles = [];
      for (const vehicle of vehicleEntries) {
        const vehicleModel = vehicle.model.trim();
        const vehicleVariant = vehicle.variant.trim();

        const existingModel = await client.query(`
          SELECT tier_name
          FROM bank_vehicle_tiers
          WHERE bank_id = $1
            AND LOWER(make) = LOWER($2) AND LOWER(model) = LOWER($3)
            AND tier_name <> $4
          LIMIT 1
        `, [parsedBankId, make.trim(), vehicleModel, tierName]);
        if (existingModel.rows.length) {
          await client.query("ROLLBACK");
          transactionOpen = false;
          return res.status(409).json({
            error: `This model is already assigned to ${existingModel.rows[0].tier_name}`
          });
        }

        const existingVariant = await client.query(`
          SELECT id
          FROM bank_vehicle_tiers
          WHERE bank_id = $1
            AND LOWER(make) = LOWER($2) AND LOWER(model) = LOWER($3)
            AND LOWER(variant) = LOWER($4)
          LIMIT 1
        `, [parsedBankId, make.trim(), vehicleModel, vehicleVariant]);
        if (existingVariant.rows.length) {
          await client.query("ROLLBACK");
          transactionOpen = false;
          return res.status(409).json({ error: "This vehicle is already assigned to a tier" });
        }

        const { rows } = await client.query(`
          INSERT INTO bank_vehicle_tiers
            (bank_id, bank_name, tier_name, mfg_year, mfg_month, make, model, variant)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          RETURNING *
        `, [
          parsedBankId, bankResult.rows[0].bank_name, tierName, parsedYear, parsedMonth,
          make.trim(), vehicleModel, vehicleVariant
        ]);
        insertedVehicles.push(rows[0]);
      }

      await client.query("COMMIT");
      transactionOpen = false;
      res.status(201).json({
        success: true,
        tier: insertedVehicles[0],
        tiers: insertedVehicles
      });
    } catch (err) {
      if (transactionOpen) {
        await client.query("ROLLBACK");
        transactionOpen = false;
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("POST /api/tiers error:", err);
    res.status(500).json({ error: "Failed to save tier vehicle" });
  }
});

app.put("/api/tiers", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access only" });
    }

    const bankId = Number(req.body.bankId);
    const { tierName } = req.body;
    const validTiers = ["Tier 1", "Tier 2", "Tier 3", "Tier 4", "Stopped Models"];
    const updates = [];
    const values = [bankId, tierName];

    if (!Number.isInteger(bankId) || bankId <= 0 || !validTiers.includes(tierName)) {
      return res.status(400).json({ error: "Valid bank and tier are required" });
    }
    if (req.body.ltv !== undefined && req.body.ltv !== "") {
      const ltv = Number(req.body.ltv);
      if (!Number.isFinite(ltv) || ltv < 0 || ltv > 100) {
        return res.status(400).json({ error: "LTV must be between 0 and 100%" });
      }
      values.push(ltv);
      updates.push(`ltv_amount = $${values.length}`);
    }
    if (req.body.tenure !== undefined && req.body.tenure !== "") {
      const tenure = Number(req.body.tenure);
      if (!Number.isInteger(tenure) || tenure <= 0) {
        return res.status(400).json({ error: "Tenure must be a positive whole number" });
      }
      values.push(tenure);
      updates.push(`tenure = $${values.length}`);
    }
    if (!updates.length) {
      return res.status(400).json({ error: "Enter an LTV amount or tenure to apply" });
    }

    const result = await pool.query(
      `UPDATE bank_vehicle_tiers SET ${updates.join(", ")} WHERE bank_id = $1 AND tier_name = $2`,
      values
    );
    res.json({ success: true, updated: result.rowCount });
  } catch (err) {
    console.error("PUT /api/tiers error:", err);
    res.status(500).json({ error: "Failed to apply values to tier vehicles" });
  }
});

app.put("/api/tiers/:id", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access only" });
    }

    const id = Number(req.params.id);
    const bankId = Number(req.body.bankId);
    const { ltv, tenure } = req.body;
    const validLtv = ltv === null || (typeof ltv === "number" && Number.isFinite(ltv) && ltv >= 0 && ltv <= 100);
    const validTenure = tenure === null || (Number.isInteger(tenure) && tenure > 0);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(bankId) || bankId <= 0 ||
        !validLtv || !validTenure) {
      return res.status(400).json({ error: "Enter an LTV from 0 to 100% and positive whole-number tenure" });
    }

    const result = await pool.query(
      "UPDATE bank_vehicle_tiers SET ltv_amount = $1, tenure = $2 WHERE id = $3 AND bank_id = $4",
      [ltv, tenure, id, bankId]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Tier vehicle not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("PUT /api/tiers/:id error:", err);
    res.status(500).json({ error: "Failed to update tier vehicle values" });
  }
});

// ── DELETE /api/tiers/:id ───────────────────────────────────────
app.delete("/api/tiers/:id", async (req, res) => {
  try {
    if (req.authUser.role !== "admin") {
      return res.status(403).json({ error: "Admin access only" });
    }

    const id = parseInt(req.params.id, 10);
    const bankId = parseInt(req.query.bankId, 10);
    if (!id || !bankId) return res.status(400).json({ error: "Valid tier and bank IDs are required" });

    const { rowCount } = await pool.query(
      "DELETE FROM bank_vehicle_tiers WHERE id = $1 AND bank_id = $2",
      [id, bankId]
    );
    if (!rowCount) return res.status(404).json({ error: "Tier vehicle not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/tiers/:id error:", err);
    res.status(500).json({ error: "Failed to remove tier vehicle" });
  }
});

// ── GET /api/policies?bankId=X ──────────────────────────────────
app.get("/api/policies", async (req, res) => {
  try {
    const { bankId } = req.query;
    if (!bankId) return res.status(400).json({ error: "bankId is required" });
    const { rows } = await pool.query(
      "SELECT * FROM loan_policies WHERE bank_id = $1 ORDER BY created_at DESC",
      [bankId]
    );
    res.json(rows);
  } catch (err) {
    console.error("GET /api/policies error:", err);
    res.status(500).json({ error: "Failed to load policies" });
  }
});

// ── POST /api/policies ──────────────────────────────────────────
app.post("/api/policies", async (req, res) => {
  try {
    const {
      bankId, bankName, productType, schemeName, loanAmt,
      tenure, btTenure, vehicleAgeMonths, ohp, osNo, incomeProfiles, panAadhar,
      minAge, maxAge, applicant, ltv, cibil,
      cibilDetails, customFieldValues
    } = req.body;

    if (!bankId || !productType || !schemeName) {
      return res.status(400).json({ error: "bankId, productType and schemeName are required" });
    }
    const btTenureValue = btTenure == null || String(btTenure).trim() === ""
      ? null
      : Number(btTenure);
    if ((btTenureValue !== null &&
      (!Number.isInteger(btTenureValue) || btTenureValue < 1 || btTenureValue > 96)) ||
      (productType === "BT Topup" && btTenureValue === null)) {
      return res.status(400).json({ error: "BT Tenure must be between 1 and 96 months for BT Topup policies" });
    }
    const vehicleAgeMonthsValue = vehicleAgeMonths == null || String(vehicleAgeMonths).trim() === ""
      ? null
      : Number(vehicleAgeMonths);
    if (vehicleAgeMonthsValue !== null &&
      (!Number.isInteger(vehicleAgeMonthsValue) || vehicleAgeMonthsValue < 0)) {
      return res.status(400).json({ error: "Vehicle age must be a non-negative whole number of months" });
    }

    const { rows } = await pool.query(`
      INSERT INTO loan_policies
        (bank_id, bank_name, product_type, scheme_name, loan_amt, tenure, bt_tenure, vehicle_age_months, ohp, os_no,
         income_profiles, pan_aadhar, min_age, max_age, applicant, abb, ltv, cibil,
         cibil_details, custom_field_values)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
      RETURNING *
    `, [
      bankId, bankName, productType, schemeName, loanAmt,
      tenure, btTenureValue, vehicleAgeMonthsValue, ohp, osNo || "", JSON.stringify(incomeProfiles || []),
      panAadhar, minAge, maxAge, applicant, 0, ltv, cibil,
      JSON.stringify(cibilDetails || {}),
      JSON.stringify(customFieldValues || {})
    ]);

    res.status(201).json({ success: true, policy: rows[0] });
  } catch (err) {
    console.error("POST /api/policies error:", err);
    res.status(500).json({ error: "Failed to save policy" });
  }
});

// ── GET /api/policies/all ── returns all policies across all banks for matching
app.get("/api/policies/all", async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM loan_policies ORDER BY bank_name, created_at DESC"
    );
    res.json({ success: true, policies: rows });
  } catch (err) {
    console.error("GET /api/policies/all error:", err);
    res.status(500).json({ error: "Failed to load policies" });
  }
});


app.delete("/api/policies/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { rowCount } = await pool.query("DELETE FROM loan_policies WHERE id = $1", [id]);
    if (rowCount === 0) return res.status(404).json({ error: "Policy not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/policies error:", err);
    res.status(500).json({ error: "Failed to delete policy" });
  }
});

// ── PUT /api/policies/:id ───────────────────────────────────────
app.put("/api/policies/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const {
      productType, schemeName, loanAmt, tenure, btTenure, vehicleAgeMonths, ohp, osNo, incomeProfiles, panAadhar,
      minAge, maxAge, applicant, ltv, cibil,
      cibilDetails, customFieldValues
    } = req.body;

    if (!schemeName) {
      return res.status(400).json({ error: "schemeName is required" });
    }
    const btTenureValue = btTenure == null || String(btTenure).trim() === ""
      ? null
      : Number(btTenure);
    if ((btTenureValue !== null &&
      (!Number.isInteger(btTenureValue) || btTenureValue < 1 || btTenureValue > 96)) ||
      (productType === "BT Topup" && btTenureValue === null)) {
      return res.status(400).json({ error: "BT Tenure must be between 1 and 96 months for BT Topup policies" });
    }
    const vehicleAgeMonthsValue = vehicleAgeMonths == null || String(vehicleAgeMonths).trim() === ""
      ? null
      : Number(vehicleAgeMonths);
    if (vehicleAgeMonthsValue !== null &&
      (!Number.isInteger(vehicleAgeMonthsValue) || vehicleAgeMonthsValue < 0)) {
      return res.status(400).json({ error: "Vehicle age must be a non-negative whole number of months" });
    }

    const { rowCount, rows } = await pool.query(`
      UPDATE loan_policies
      SET scheme_name = $1, loan_amt = $2, tenure = $3, bt_tenure = $4, vehicle_age_months = $5, ohp = $6,
          os_no = $7, income_profiles = $8, pan_aadhar = $9, min_age = $10, max_age = $11,
          applicant = $12, abb = $13, ltv = $14, cibil = $15,
          cibil_details = $16, custom_field_values = $17
      WHERE id = $18
      RETURNING *
    `, [
      schemeName, loanAmt, tenure, btTenureValue, vehicleAgeMonthsValue, ohp,
      osNo || "", JSON.stringify(incomeProfiles || []), panAadhar, minAge, maxAge,
      applicant, 0, ltv, cibil,
      JSON.stringify(cibilDetails || {}),
      JSON.stringify(customFieldValues || {}),
      id
    ]);

    if (rowCount === 0) return res.status(404).json({ error: "Policy not found" });
    res.json({ success: true, policy: rows[0] });
  } catch (err) {
    console.error("PUT /api/policies error:", err);
    res.status(500).json({ error: "Failed to update policy" });
  }
});

// ── GET /api/policy-fields?bankId=X&productType=Y ───────────────
app.get("/api/policy-fields", async (req, res) => {
  try {
    const { bankId, productType } = req.query;
    if (!bankId || !productType) {
      return res.status(400).json({ error: "bankId and productType are required" });
    }
    const { rows } = await pool.query(
      "SELECT * FROM policy_field_schemas WHERE bank_id=$1 AND product_type=$2 ORDER BY sort_order ASC, created_at ASC",
      [bankId, productType]
    );
    res.json(rows);
  } catch (err) {
    console.error("GET /api/policy-fields error:", err);
    res.status(500).json({ error: "Failed to load custom fields" });
  }
});

// ── POST /api/policy-fields ─────────────────────────────────────
app.post("/api/policy-fields", async (req, res) => {
  try {
    const { bankId, productType, fieldLabel, fieldType, fieldOptions, isRequired, sortOrder } = req.body;
    if (!bankId || !productType || !fieldLabel) {
      return res.status(400).json({ error: "bankId, productType and fieldLabel are required" });
    }
    const { rows } = await pool.query(`
      INSERT INTO policy_field_schemas (bank_id, product_type, field_label, field_type, field_options, is_required, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [bankId, productType, fieldLabel, fieldType || "text", JSON.stringify(fieldOptions || []), !!isRequired, sortOrder || 0]);
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error("POST /api/policy-fields error:", err);
    res.status(500).json({ error: "Failed to create custom field" });
  }
});

// ── DELETE /api/policy-fields/:id ──────────────────────────────
app.delete("/api/policy-fields/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { rowCount } = await pool.query("DELETE FROM policy_field_schemas WHERE id = $1", [id]);
    if (rowCount === 0) return res.status(404).json({ error: "Field not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/policy-fields error:", err);
    res.status(500).json({ error: "Failed to delete field" });
  }
});


// Start server in non-production; also export app for tests

const PORT = process.env.PORT || 3001;

if (process.env.NODE_ENV !== "production") {

  app.listen(PORT, () => console.log(`🚀 Running locally on http://localhost:${PORT}`));

}





module.exports = app;

// ... (rest of the code remains the same)