"use client";

import { useHits } from "react-instantsearch";
import Link from "next/link";
import { SearchResult } from "../types/search";
import { formatSignedCurrency } from "./search/insights";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/table";
import { Button } from "@/components/button";

// --- ResultsTable Component ---
export function ResultsTable() {
  const { hits } = useHits<SearchResult>();

  if (hits.length === 0) {
    return null;
  }

  return (
    <div className="border border-charcoal-200 rounded-md overflow-hidden mb-8">
      <Table className="table-fixed w-full">
        <TableHeader>
          <TableRow className="bg-linen-200/60 hover:bg-linen-200/60">
            <TableHead className="w-[40%] pl-4 pr-2 sm:pl-6 text-charcoal-1000">
              Recipient / Department
            </TableHead>
            <TableHead className="w-[27%] hidden md:table-cell px-2 text-charcoal-1000">
              Program
            </TableHead>
            <TableHead className="w-[8%] hidden sm:table-cell px-2 text-charcoal-1000">
              Fiscal Year
            </TableHead>
            <TableHead className="w-[15%] text-right px-2 text-charcoal-1000">
              Amount
            </TableHead>
            <TableHead className="w-[10%] text-center px-2 pr-4 sm:pr-6 text-charcoal-1000">
              Action
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {hits.map((hit) => {
            const typeSlug = hit.type?.split("/")[1] ?? "unknown";
            const href = `/search/${typeSlug}/${hit.key || hit.objectID}`;
            const displayRecipient = hit.vendor_name || hit.recipient;
            const formattedAmount = formatSignedCurrency(hit.amount);

            return (
              <TableRow key={hit.objectID} className="hover:bg-linen-50">
                <TableCell className="pl-4 pr-2 sm:pl-6">
                  <div className="max-w-md truncate">
                    <div
                      className="font-medium truncate text-charcoal-1000"
                      title={displayRecipient}
                    >
                      {displayRecipient}
                    </div>
                    <div
                      className="text-sm text-charcoal-700 truncate"
                      title={hit.payer}
                    >
                      {hit.payer}
                    </div>
                  </div>
                </TableCell>
                <TableCell
                  className="hidden md:table-cell max-w-[200px] truncate px-2 text-charcoal-900"
                  title={hit.program}
                >
                  {hit.program}
                </TableCell>
                <TableCell className="hidden sm:table-cell px-2 text-charcoal-900 tabular-nums">
                  {hit.fiscal_year}
                </TableCell>
                <TableCell className="text-right font-medium text-auburn-800 px-2 tabular-nums">
                  {formattedAmount}
                </TableCell>
                <TableCell className="text-center px-2 pr-4 sm:pr-6">
                  {/* TODO: Link aggregated records to internal detail page once API/ID issue is resolved */}
                  {!hit.is_aggregated ? (
                    <Link href={href} legacyBehavior={false}>
                      <Button variant="ghost" size="sm" className="h-8 px-2">
                        View
                      </Button>
                    </Link>
                  ) : hit.source_url ? (
                    <a
                      href={hit.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Button variant="ghost" size="sm" className="h-8 px-2">
                        View
                      </Button>
                    </a>
                  ) : (
                    <span className="text-charcoal-400 text-sm">N/A</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
