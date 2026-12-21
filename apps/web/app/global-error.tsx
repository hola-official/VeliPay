"use client";

// Replaces Next's unbranded default crash page. This route is prerendered at
// build time (/_global-error) and renders when the root layout itself fails, so
// it carries its own <html>/<body> and inline styles rather than relying on the
// app's stylesheet. Kept hook-free and context-free on purpose.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#090d16",
          color: "#e6e9f0",
          fontFamily: "'Schibsted Grotesk', ui-sans-serif, system-ui, sans-serif",
          padding: "2rem",
        }}
      >
        <main style={{ maxWidth: "32rem" }}>
          <p
            style={{
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              fontSize: "0.75rem",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#f59e0b",
              margin: "0 0 0.75rem",
            }}
          >
            VeilPay
          </p>
          <h1 style={{ fontSize: "1.5rem", lineHeight: 1.3, margin: "0 0 0.75rem", fontWeight: 600 }}>
            Something broke in the console.
          </h1>
          <p style={{ margin: "0 0 1.5rem", color: "#9aa3b5", lineHeight: 1.6 }}>
            No funds move from a failed page load: every payout is signed and settled by the Soroban
            contract, never by this UI. Reload to carry on.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              fontFamily: "inherit",
              fontSize: "0.9375rem",
              padding: "0.625rem 1.25rem",
              borderRadius: "0.5rem",
              border: "1px solid #2a3344",
              background: "#141a27",
              color: "#e6e9f0",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
