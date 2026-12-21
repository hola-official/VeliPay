import type { Metadata } from "next";
import { ERROR_CODES, ERROR_HINTS } from "@veilpay/sdk/errors";
import { C, DocHeader, DocNav, H2, P, Table } from "@/components/docs";

export const metadata: Metadata = {
  title: "Errors · VeilPay docs",
  description: "Every refusal the VeilPay contract can give, what it means, and whether retrying will help.",
};

export default function Errors() {
  const errors = Object.entries(ERROR_CODES) as [string, keyof typeof ERROR_HINTS][];
  return (
    <>
      <DocHeader
        title="Errors"
        lead="A refusal is the contract working, not failing. Each one says which rule stopped the call, so a client — or an agent — can tell the difference between a limit it must respect and a fault it should report."
      />

      <H2>Reading a refusal</H2>
      <P>
        Every refusal arrives as a <C>VeilPayError</C> with a numeric <C>code</C>, a <C>name</C>, a plain-language{" "}
        <C>hint</C> and a <C>retryable</C> flag. The MCP server passes all four to the agent, which is why an agent that
        hits a daily cap waits rather than hammering the contract.
      </P>
      <P>
        &ldquo;Retry: later&rdquo; means the same call can succeed once something outside it changes — budget frees up,
        a rate moves, a window closes. &ldquo;No&rdquo; means the call is wrong as written and repeating it will fail
        the same way.
      </P>

      <H2>Every code</H2>
      <Table
        headers={["#", "Name", "What to do", "Retry"]}
        rows={errors.map(([code, name]) => [
          code,
          <span key={name} className="font-mono text-[12.5px] text-fg">
            {name}
          </span>,
          ERROR_HINTS[name].hint,
          ERROR_HINTS[name].retryable ? "Later" : "No",
        ])}
        minWidth={580}
      />

      <DocNav slug="errors" />
    </>
  );
}
