import { createServer } from "node:http";

// Synthetic test fixture, not a product UI. Loopback only; no customers/payments.
createServer((request, response) => {
  if (request.url !== "/buggy" && request.url !== "/fixed") { response.writeHead(404).end(); return; }
  const buggy = request.url === "/buggy";
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Synthetic checkout fixture</title>
    <h1>ReproRelay test checkout</h1><p>Local synthetic data. No payment is processed.</p>
    <button data-testid="add-ticket">Add ticket</button><button data-testid="apply-discount">Apply $20 discount</button>
    <p data-testid="total">$0</p>
    <script>let quantity=0;let discount=false;const total=document.querySelector('[data-testid="total"]');
    function render(){total.textContent='$'+Math.max(0,quantity*49-(discount?${buggy ? "quantity*20" : "20"}:0));}
    document.querySelector('[data-testid="add-ticket"]').onclick=()=>{quantity++;render()};
    document.querySelector('[data-testid="apply-discount"]').onclick=()=>{discount=true;render()};</script>
    </html>`);
}).listen(3100, "127.0.0.1", () => console.log("Synthetic fixture: http://127.0.0.1:3100 (loopback only)"));
