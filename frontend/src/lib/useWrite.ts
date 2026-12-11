import { useState } from "react";
import type { Stage, Wallet } from "./genlayer";
import { explain, write } from "./genlayer";

export const STAGE_TEXT: Record<Stage, string> = {
  estimating: "Estimating the network fee",
  signing: "Waiting for your signature",
  deciding: "Validators are deciding",
  done: "Checking the result",
};

/** One transaction at a time, with its stage, error and success notice. */
export function useWrite(wallet: Wallet | null, onChanged: () => Promise<void> | void) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(success: string, fn: string, args: unknown[], value = 0n, recipients: `0x${string}`[] = []) {
    if (!wallet) return false;
    setError(null);
    setNotice(null);
    let ok = false;
    try {
      const res = await write(wallet, fn, args, value, setStage, recipients);
      if (!res.ok) setError(res.error ?? "The transaction failed.");
      else { setNotice(success); ok = true; }
      await onChanged();
    } catch (e) {
      setError(explain(e));
    } finally {
      setStage(null);
    }
    return ok;
  }

  return { run, stage, busy: stage !== null, error, setError, notice, setNotice };
}
