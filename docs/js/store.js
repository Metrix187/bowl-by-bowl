// The demo ledger. It lives in this browser only (localStorage), because the
// demo has no server and moves no money. If storage is blocked it falls back to
// memory so the page still works.
const KEY = "bowl-by-bowl.demo.v1";
const blank = () => ({ pledges: [], pool: 500, clicks: [] });
let memory = null;

function read() {
  if (memory) return memory;
  try {
    const raw = window.localStorage.getItem(KEY);
    const data = raw ? { ...blank(), ...JSON.parse(raw) } : blank();
    if (!Array.isArray(data.pledges)) data.pledges = [];
    return data;
  } catch {
    memory = blank();
    return memory;
  }
}

function write(data) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    memory = data;
  }
}

export const store = {
  pledgesFor(id) {
    return read().pledges.filter((p) => p.id === id);
  },
  allPledges() {
    return read().pledges;
  },
  pool() {
    return read().pool;
  },
  setPool(v) {
    const d = read();
    d.pool = Math.min(1000000, Math.max(0, Math.round(Number(v) || 0)));
    write(d);
  },
  /** Demo stand-in for a payment provider's velocity check: 6 pledges per 10 minutes. */
  rateLimited(now = Date.now()) {
    return read().pledges.filter((p) => now - p.ts < 10 * 60 * 1000).length >= 6;
  },
  addPledge(p) {
    const d = read();
    d.pledges.push(p);
    write(d);
  },
  reset() {
    memory = null;
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      memory = blank();
    }
  },
};

// Campaign links carry the whole profile, so a rescuer's campaign needs no database.
export function encodeCampaign(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCampaign(text) {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    return obj && typeof obj === "object" && obj.p ? obj : null;
  } catch {
    return null;
  }
}

export function shortId(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return "c" + (h >>> 0).toString(36);
}
