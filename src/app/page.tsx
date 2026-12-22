export default function HomePage() {
  return (
    <main>
      <span className="badge">Twiggy Genie · Core + MCP v2</span>
      <h1>Twiggy Genie</h1>
      <p>
        Safety-guarded food-ordering commerce API and Streamable HTTP MCP server
        (8 typed tools, per-user bearer auth, deterministic allergen/diet/hours/₹2,000
        guards, and single-use order confirmations).
      </p>

      <h2>Endpoints</h2>
      <ul>
        <li>
          <code>GET /api/health</code> — server and database health check
        </li>
        <li>
          <code>POST /api/eval/token</code> — mint an isolated eval user + Bearer token
        </li>
        <li>
          <code>POST /mcp</code> — Streamable HTTP MCP server (Bearer token required)
        </li>
        <li>
          <code>GET /api/restaurants</code>, <code>GET /api/restaurants/[id]/menu</code>,{" "}
          <code>GET/POST/DELETE /api/cart</code>, <code>POST /api/orders/preview</code>,{" "}
          <code>GET/POST /api/orders</code>, <code>GET /api/orders/[id]</code>,{" "}
          <code>POST /api/orders/[id]/cancel</code>
        </li>
      </ul>

      <h2>Quick token check</h2>
      <pre>{`curl -X POST http://localhost:3000/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}'`}</pre>
    </main>
  );
}
