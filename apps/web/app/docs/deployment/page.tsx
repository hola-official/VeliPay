import type { Metadata } from "next";
import { TESTNET } from "@veilpay/sdk/config";
import { C, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Deployment · VeilPay docs",
  description: "Where this VeilPay deployment lives on Stellar Testnet, and how to stand up your own.",
};

const contractId = process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId;
const explorer = TESTNET.explorerUrl;

export default function Deployment() {
  return (
    <>
      <DocHeader
        title="Deployment"
        lead="This console talks to a real contract on Stellar Testnet. Nothing here is simulated — every figure on the Overview came out of the contract, and every button writes a transaction you can open on an explorer."
      />

      <H2>This deployment</H2>
      <dl className="rows mt-5">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
          <dt className="w-28 text-sm text-mute">Network</dt>
          <dd className="text-[15px] text-fg">Stellar Testnet</dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
          <dt className="w-28 text-sm text-mute">Contract</dt>
          <dd className="min-w-0">
            <a
              href={`${explorer}/contract/${contractId}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-sm break-all text-fg underline underline-offset-4"
            >
              {contractId}
            </a>
          </dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
          <dt className="w-28 text-sm text-mute">RPC</dt>
          <dd className="font-mono text-sm text-fg">{TESTNET.rpcUrl}</dd>
        </div>
      </dl>

      <H2>Standing up your own</H2>
      <P>
        <C>node scripts/deploy-testnet.mjs</C> funds the identities, uploads and instantiates the contract, initializes
        it, sets a policy, deposits a treasury, makes a real payout, and then checks that the contract refuses the
        calls it should — an over-cap payout, a payout by a revoked operator. It writes every transaction hash to{" "}
        <C>DEPLOYMENTS.md</C> and rewrites the new contract id into the files that quote it.
      </P>
      <P>
        If a step fails with a network error the script retries it; if a <em>submission</em> is ambiguous it refuses to
        retry, because resubmitting a transaction that may already have landed is how you pay twice.
      </P>

      <DocNav slug="deployment" />
    </>
  );
}
