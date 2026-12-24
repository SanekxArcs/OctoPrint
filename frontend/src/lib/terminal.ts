const POLL = /^(N\d+\s*)?(M105|M27)\b/
const REPLY = /^(ok\s*$|(ok\s+)?[TBC]\d*:|wait\s*$|Not SD printing)/

/**
 * Status polling and bare acknowledgements, which drown everything else.
 * OctoPrint 2 prefixes lines with ">>>" / "<<<", older versions with "Send:" / "Recv:".
 */
export function isNoise(line: string): boolean {
  const m = /^(>>>|<<<|Send:|Recv:)\s*(.*)$/.exec(line)
  if (!m) return false
  return (m[1] === ">>>" || m[1] === "Send:" ? POLL : REPLY).test(m[2])
}
