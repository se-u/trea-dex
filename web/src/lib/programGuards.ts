import { PublicKey, type Connection } from "@solana/web3.js";

const MISSING = (id: string) =>
  `Program ${id} is not deployed on this cluster. Deploy it, or point the app at the cluster that has it.`;
const NOT_EXECUTABLE = (id: string) =>
  `Account ${id} is not an executable program on this cluster.`;

/**
 * Returns a readable reason when any program id is missing or not executable on the
 * cluster `connection` points at, or `null` when every program is usable.
 *
 * The runtime rejects such a tx with `InvalidProgramForExecution`
 * ("This program may not be used for executing instructions") before invoking
 * anything, so no simulation logs exist to explain it.
 */
export async function describeUnexecutablePrograms(
  connection: Connection,
  programIds: string[]
): Promise<string | null> {
  for (const id of new Set(programIds)) {
    const info = await connection.getAccountInfo(new PublicKey(id), "confirmed").catch(() => null);
    if (!info) return MISSING(id);
    if (!info.executable) return NOT_EXECUTABLE(id);
  }
  return null;
}

export async function assertProgramsExecutable(
  connection: Connection,
  programIds: string[],
  context = "this transaction"
): Promise<void> {
  const reason = await describeUnexecutablePrograms(connection, programIds);
  if (reason) throw new Error(`${reason} Required by ${context}.`);
}
