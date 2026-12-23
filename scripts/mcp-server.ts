#!/usr/bin/env tsx
/**
 * Local stdio MCP server for Canada Spends.
 * Reads newline-delimited JSON-RPC 2.0 messages from stdin and writes
 * JSON-RPC responses to stdout using the exact same handler as POST /api/mcp.
 *
 * Usage:
 *   npx tsx scripts/mcp-server.ts
 */
import readline from "node:readline";
import { JSON_RPC_ERROR, handleMcpPayload } from "../src/lib/mcp/server";

async function main(): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;

    let payload: unknown;
    try {
      payload = JSON.parse(line);
    } catch {
      const parseError = {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: JSON_RPC_ERROR.PARSE_ERROR,
          message: "Parse error: invalid JSON line.",
        },
      };
      process.stdout.write(`${JSON.stringify(parseError)}\n`);
      continue;
    }

    try {
      const response = await handleMcpPayload(payload);
      if (response !== null) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Internal MCP server error.";
      const internalError = {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: JSON_RPC_ERROR.INTERNAL_ERROR,
          message,
        },
      };
      process.stderr.write(`[canadaspends-mcp] ${message}\n`);
      process.stdout.write(`${JSON.stringify(internalError)}\n`);
    }
  }
}

main().catch((err) => {
  process.stderr.write(
    `[canadaspends-mcp] Fatal error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
