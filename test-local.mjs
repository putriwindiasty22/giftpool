import { createHandler } from "./netlify/server/index.mjs";

function makeFakeStore() {
  const data = new Map();
  return {
    async get(key, options) {
      if (!data.has(key)) return null;
      const value = data.get(key);
      if (options && options.type === "json") {
        return JSON.parse(JSON.stringify(value));
      }
      return value;
    },
    async setJSON(key, value) {
      data.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

const handler = createHandler(makeFakeStore());
const BASE = "http://localhost";

function request(method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return new Request(BASE + path, init);
}

let failures = 0;
function check(name, condition, extra) {
  if (condition) {
    console.log("PASS: " + name);
  } else {
    failures += 1;
    console.log("FAIL: " + name + (extra ? " (" + extra + ")" : ""));
  }
}

async function main() {
  // 1. Create pool returns 201 with computed fields.
  let res = await handler(
    request("POST", "/api/pools", { recipient: "Maya", gift: "Pottery class", goal: 100, organizer: "Jordan" }),
    {}
  );
  let pool = await res.json();
  check("create pool returns 201", res.status === 201, "status " + res.status);
  check("create pool has id, total 0, remaining 100, funded false",
    typeof pool.id === "string" && pool.id.length === 10 && pool.total === 0 && pool.remaining === 100 && pool.funded === false);
  const id = pool.id;

  // 2. Get pool returns the same pool.
  res = await handler(request("GET", "/api/pools/" + id), {});
  pool = await res.json();
  check("get pool returns 200 with recipient", res.status === 200 && pool.recipient === "Maya");

  // 3. A normal pledge succeeds.
  res = await handler(
    request("POST", "/api/pools/" + id + "/pledges", { name: "Sam", amount: 40, note: "Happy birthday" }),
    {}
  );
  pool = await res.json();
  check("pledge ok returns 201 and total 40",
    res.status === 201 && pool.total === 40 && pool.remaining === 60 && pool.pledges.length === 1,
    "status " + res.status);

  // 4. A pledge over the remaining amount is rejected with 400.
  res = await handler(
    request("POST", "/api/pools/" + id + "/pledges", { name: "Sam", amount: 61 }),
    {}
  );
  const overBody = await res.json();
  check("pledge over remaining rejected with 400",
    res.status === 400 && typeof overBody.error === "string", "status " + res.status);

  // 5. A pledge that reaches the goal makes the pool funded.
  res = await handler(
    request("POST", "/api/pools/" + id + "/pledges", { name: "Alex", amount: 60 }),
    {}
  );
  pool = await res.json();
  check("pledge reaching goal returns 201 and funded true",
    res.status === 201 && pool.total === 100 && pool.remaining === 0 && pool.funded === true,
    "status " + res.status);

  // 6. A pledge after funding is rejected with 409.
  res = await handler(
    request("POST", "/api/pools/" + id + "/pledges", { name: "Late", amount: 5 }),
    {}
  );
  check("pledge after funded rejected with 409", res.status === 409, "status " + res.status);

  // 7. Getting a missing pool returns 404.
  res = await handler(request("GET", "/api/pools/doesnotexist"), {});
  const missingBody = await res.json();
  check("get missing pool returns 404", res.status === 404 && typeof missingBody.error === "string");

  // 8. An invalid create body returns 400.
  res = await handler(
    request("POST", "/api/pools", { recipient: "", gift: "x", goal: 0, organizer: "y" }),
    {}
  );
  check("invalid create body returns 400", res.status === 400, "status " + res.status);

  // 9. A non-JSON body on POST returns 400.
  res = await handler(request("POST", "/api/pools", "this is not json"), {});
  check("non-JSON body returns 400", res.status === 400, "status " + res.status);

  // 10. An unknown API path returns 404 JSON.
  res = await handler(request("GET", "/api/nope"), {});
  const nopeBody = await res.json();
  check("unknown api path returns 404", res.status === 404 && typeof nopeBody.error === "string");

  if (failures > 0) {
    console.log(failures + " test(s) failed");
    process.exit(1);
  }
  console.log("All tests passed");
}

main().catch((err) => {
  console.error("FAIL: test run crashed", err);
  process.exit(1);
});
